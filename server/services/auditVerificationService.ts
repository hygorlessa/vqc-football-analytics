/**
 * VQC v6.2.1 — Evidence-Verified Audit Completion Service
 *
 * Implements:
 * - Separation of terminal audit completion (auditedSnaps) from full-weight VALIDATED status
 * - Artifact-based reconciliation for Media -> Film Tagger -> Tactical Analyst -> QC Validator
 * - Safe resume from the first missing pipeline stage
 * - Per-snap Firestore processing locks & retry diagnostics
 * - Explicit clip-to-snap Film Coverage (ensuring uploaded clips without snaps are materialized)
 * - Durable gameAuditJobs with small-batch continuation
 * - Truthful fullyVerified semantics (never forcing QC to VALIDATED; preserving UNKNOWN)
 */

import crypto from 'crypto';
import { GCPConfig } from '../config/gcpConfig';
import { FirestoreRepository } from '../db/firestoreRepository';
import { GeminiAIService } from '../ai/geminiClient';
import { VideoProcessingService } from './videoProcessingService';
import {planLeaseAcquisition,validateLeaseOwner,type SnapLeaseFence} from '../football/snapLeaseFenceP7G1021';
import {
  AuditCompletionSource,
  AuditPipelineStage,
  ClipRecord,
  GameAuditJob,
  GameAuditJobMode,
  GameAuditJobStatus,
  GameAuditVerificationSummary,
  QCReview,
  QCStatus,
  RawObservation,
  SnapMaster,
  SnapStageVerification,
  TacticalAnalysis,
  TERMINAL_AUDITED_STATUSES
} from '../types/football';

// 20 minutes: safely above the 15-minute (900s) Cloud Run request timeout (P1-8)
const LOCK_TTL_MS = 20 * 60 * 1000;

export class AuditVerificationService {
  /**
   * Returns true if the given QCStatus is one of the 5 terminal audited outcomes:
   * VALIDATED, RECLASSIFIED, LIMITED, CONTESTED, EXCLUDED.
   * FAILED and pending pipeline stages never count as audited.
   */
  public static isTerminalAuditedStatus(status?: QCStatus): boolean {
    if (!status) return false;
    return TERMINAL_AUDITED_STATUSES.includes(status);
  }

  /**
   * Maps a QCReview recommendedAction to its truthful terminal QCStatus, useInAnalytics, and analyticsWeight.
   * Never forces VALIDATED when QC recommended LOWER_CONFIDENCE, RECLASSIFY, or EXCLUDE.
   */
  public static deriveTerminalOutcomeFromQCReview(qcReview: QCReview): {
    qcStatus: QCStatus;
    useInAnalytics: 'YES' | 'LIMITED' | 'NO';
    analyticsWeight: number;
  } {
    switch (qcReview.recommendedAction) {
      case 'VALIDATE':
        return { qcStatus: 'VALIDATED', useInAnalytics: 'YES', analyticsWeight: 1.0 };
      case 'LOWER_CONFIDENCE':
        return { qcStatus: 'LIMITED', useInAnalytics: 'LIMITED', analyticsWeight: 0.5 };
      case 'RECLASSIFY':
        return { qcStatus: 'CONTESTED', useInAnalytics: 'LIMITED', analyticsWeight: 0.5 };
      case 'EXCLUDE':
        return { qcStatus: 'EXCLUDED', useInAnalytics: 'NO', analyticsWeight: 0.0 };
      default:
        return { qcStatus: 'LIMITED', useInAnalytics: 'LIMITED', analyticsWeight: 0.5 };
    }
  }

  /**
   * Pure deterministic evaluation of a single Snap's 4-stage artifact lineage and terminal audit state.
   * P0-4: Requires actual persisted RawObservation, TacticalAnalysis, and QCReview documents —
   *       AI lineage timestamps alone are never accepted as a substitute for missing artifacts.
   * P0-5: Manual coach overrides are labeled COACH_VALIDATED_MANUAL and never counted as "All 4 Stages Verified"
   *       unless all 4 real stage artifacts exist.
   * P0-INT-02: Manual coach observations (source === 'COACH_OBSERVATION') never satisfy Film Tagger stage.
   * P0-INT-03: Artifacts from an older evidenceVersion are invalidated when clip window changes.
   * P0-INT-04: Downstream artifacts must match the active analysisRunId and upstream artifact IDs.
   */
  public static evaluateSnapAuditState(params: {
    snap: SnapMaster;
    clip?: ClipRecord;
    observations: RawObservation[];
    tacticalAnalyses: TacticalAnalysis[];
    qcReviews: QCReview[];
  }): SnapStageVerification {
    const { snap, clip, observations, tacticalAnalyses, qcReviews } = params;

    const expectedEvidenceVersion = snap.evidenceVersion || 1;
    const hasExtractedFrames =
      Array.isArray(snap.extractedFrames) && snap.extractedFrames.length > 0;
    const framesMatchVersion =
      hasExtractedFrames &&
      (expectedEvidenceVersion === 1 ||
        snap.extractedFrames!.every((f) => (f.evidenceVersion || 1) === expectedEvidenceVersion));
    const hasVideoSource = Boolean(
      snap.snapClipGcsUri || snap.snapClipObjectPath || clip?.gcsUri
    );
    const mediaFailed =
      snap.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED' ||
      snap.mediaProcessingStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER' ||
      snap.frameExtractionStatus === 'FAILED';

    const mediaComplete = !mediaFailed && framesMatchVersion && hasVideoSource;

    const activeRunId = snap.currentAnalysisRunId ? String(snap.currentAnalysisRunId).trim() : '';

    const isAiObservation = (o: RawObservation): boolean => {
      if (o.source === 'COACH_OBSERVATION') return false;
      if (!o.source && o.analyst) {
        const upper = o.analyst.toUpperCase();
        if (!upper.includes('AI') && !upper.includes('FILM TAGGER')) return false;
      }
      return (o.evidenceVersion || 1) === expectedEvidenceVersion;
    };

    const validAiObservations = observations.filter(
      (o) => isAiObservation(o) && Boolean(activeRunId) && o.analysisRunId === activeRunId
    );
    const formationVerification = snap.formationVerification;
    const formationVerifierComplete = Boolean(
      formationVerification &&
      activeRunId &&
      formationVerification.analysisRunId === activeRunId &&
      formationVerification.evidenceVersion === expectedEvidenceVersion &&
      formationVerification.status !== 'UNVERIFIED'
    );
    // VQC 7.1 folds the independent Formation Verifier into the Film Tagger stage.
    // Old tagger-only artifacts are intentionally incomplete and must be re-audited.
    const filmTaggerComplete = validAiObservations.length > 0 && formationVerifierComplete;

    const validAiObsIdSet = new Set(validAiObservations.map((o) => o.observationId));

    const validTacticalAnalyses = tacticalAnalyses.filter((t) => {
      if (t.source === 'COACH_MANUAL') return false;
      const tacVersion = t.evidenceVersion || 1;
      if (tacVersion !== expectedEvidenceVersion) return false;
      if (!activeRunId || t.analysisRunId !== activeRunId) return false;
      if (
        !Array.isArray(t.supportingObservationIds) ||
        t.supportingObservationIds.length === 0 ||
        !t.supportingObservationIds.some((id) => validAiObsIdSet.has(id))
      ) {
        return false;
      }
      return true;
    });
    const tacticalAnalystComplete = filmTaggerComplete && validTacticalAnalyses.length > 0;
    const validTacticalIdSet = new Set(validTacticalAnalyses.map((t) => t.analysisId));

    const validQcReviews = qcReviews.filter((q) => {
      if (q.source === 'COACH_MANUAL') return false;
      const qcVersion = q.evidenceVersion || 1;
      if (qcVersion !== expectedEvidenceVersion) return false;
      if (!activeRunId || q.analysisRunId !== activeRunId) return false;
      if (!q.upstreamAnalysisId || !validTacticalIdSet.has(q.upstreamAnalysisId)) {
        return false;
      }
      return true;
    });
    const qcValidatorComplete = tacticalAnalystComplete && validQcReviews.length > 0;

    const allFourStagesVerified =
      mediaComplete && filmTaggerComplete && tacticalAnalystComplete && qcValidatorComplete;

    // Detect legacy pre-v6.2.3 artifacts that exist for all stages but lack modern analysisRunId/upstreamAnalysisId lineage
    const legacyAiObsCount = observations.filter(isAiObservation).length;
    const legacyTacCount = tacticalAnalyses.filter(
      (t) => t.source !== 'COACH_MANUAL' && (t.evidenceVersion || 1) === expectedEvidenceVersion
    ).length;
    const legacyQcCount = qcReviews.filter(
      (q) => q.source !== 'COACH_MANUAL' && (q.evidenceVersion || 1) === expectedEvidenceVersion
    ).length;
    const hasCompleteLegacyArtifacts =
      mediaComplete &&
      legacyAiObsCount > 0 &&
      legacyTacCount > 0 &&
      legacyQcCount > 0 &&
      !allFourStagesVerified;

    let firstMissingStage: AuditPipelineStage = 'COMPLETE';
    if (!mediaComplete) {
      firstMissingStage = 'MEDIA';
    } else if (!filmTaggerComplete) {
      firstMissingStage = 'FILM_TAGGER';
    } else if (!tacticalAnalystComplete) {
      firstMissingStage = 'TACTICAL_ANALYST';
    } else if (!qcValidatorComplete) {
      firstMissingStage = 'QC_VALIDATOR';
    }

    const isFailed =
      mediaFailed ||
      snap.aiAnalysisStatus === 'AI_FAILED' ||
      snap.qcStatus === 'FAILED';

    const isTerminalStatus = !isFailed && this.isTerminalAuditedStatus(snap.qcStatus);

    const coachOverridden = Boolean(
      snap.lastModifiedBy &&
        !snap.lastModifiedBy.toUpperCase().includes('AI') &&
        isTerminalStatus
    );

    let auditCompletionSource: AuditCompletionSource = 'INCOMPLETE';
    if (!isFailed && isTerminalStatus && allFourStagesVerified) {
      auditCompletionSource = 'AI_PIPELINE_AUDITED';
    } else if (!isFailed && isTerminalStatus && coachOverridden && !allFourStagesVerified) {
      auditCompletionSource = 'COACH_VALIDATED_MANUAL';
    } else if (
      !isFailed &&
      isTerminalStatus &&
      !allFourStagesVerified &&
      (hasCompleteLegacyArtifacts || snap.auditCompletionSource === 'LEGACY_UNVERIFIED')
    ) {
      auditCompletionSource = 'LEGACY_UNVERIFIED';
    }

    let isInconsistent = false;
    let inconsistencyReason: string | undefined;

    if (
      isTerminalStatus &&
      !allFourStagesVerified &&
      !coachOverridden &&
      auditCompletionSource !== 'LEGACY_UNVERIFIED'
    ) {
      isInconsistent = true;
      inconsistencyReason = `Snap has terminal status "${snap.qcStatus}" but is missing "${firstMissingStage}" persisted artifact for active analysisRunId.`;
    } else if (!isTerminalStatus && !isFailed && allFourStagesVerified) {
      isInconsistent = true;
      inconsistencyReason = `Snap has all 4 stage artifacts completed but qcStatus is non-terminal ("${snap.qcStatus}").`;
    }

    const isEvidenceVerifiedAudited =
      allFourStagesVerified &&
      firstMissingStage === 'COMPLETE' &&
      isTerminalStatus &&
      !isFailed &&
      !isInconsistent &&
      auditCompletionSource === 'AI_PIPELINE_AUDITED';

    const legacyEvidenceUnverified =
      auditCompletionSource === 'LEGACY_UNVERIFIED' ||
      Boolean(snap.legacyEvidenceUnverified && !allFourStagesVerified);

    return {
      snapId: snap.snapId,
      clipId: snap.clipId,
      clipFile: snap.clipFile,
      mediaComplete,
      filmTaggerComplete,
      formationVerifierComplete,
      tacticalAnalystComplete,
      qcValidatorComplete,
      allFourStagesVerified,
      coachOverridden,
      legacyEvidenceUnverified,
      auditCompletionSource,
      isTerminalStatus,
      isEvidenceVerifiedAudited,
      isFailed,
      isInconsistent,
      inconsistencyReason,
      firstMissingStage,
      qcStatus: snap.qcStatus,
      mediaProcessingStatus: snap.mediaProcessingStatus,
      aiAnalysisStatus: snap.aiAnalysisStatus,
      lastError: snap.mediaError?.errorMessage || snap.retryDiagnostics?.lastError
    };
  }

  /**
   * Pure deterministic calculation of Game-level audit verification summary from records.
   * Guarantees exact partition: auditedSnaps + failedSnaps + pendingQCSnaps === totalSnaps.
   */
  public static computeGameAuditSummary(params: {
    gameId: string;
    clips: ClipRecord[];
    snaps: SnapMaster[];
    observations: RawObservation[];
    tacticalAnalyses: TacticalAnalysis[];
    qcReviews: QCReview[];
  }): GameAuditVerificationSummary {
    const { gameId, clips, snaps, observations, tacticalAnalyses, qcReviews } = params;

    const activeClips = clips.filter((c) => c.uploadStatus !== 'FAILED');
    const clipById = new Map<string, ClipRecord>();
    for (const c of activeClips) {
      clipById.set(c.clipId, c);
    }

    const mappedClipIdSet = new Set(snaps.map((s) => s.clipId).filter(Boolean));
    const unmappedClipIds = activeClips
      .filter((c) => !mappedClipIdSet.has(c.clipId))
      .map((c) => c.clipId);
    const mappedClips = activeClips.length - unmappedClipIds.length;

    const obsBySnap = new Map<string, RawObservation[]>();
    for (const o of observations) {
      const list = obsBySnap.get(o.snapId) || [];
      list.push(o);
      obsBySnap.set(o.snapId, list);
    }

    const tacBySnap = new Map<string, TacticalAnalysis[]>();
    for (const t of tacticalAnalyses) {
      const list = tacBySnap.get(t.snapId) || [];
      list.push(t);
      tacBySnap.set(t.snapId, list);
    }

    const qcBySnap = new Map<string, QCReview[]>();
    for (const q of qcReviews) {
      const list = qcBySnap.get(q.snapId) || [];
      list.push(q);
      qcBySnap.set(q.snapId, list);
    }

    const snapVerifications: SnapStageVerification[] = snaps.map((snap) =>
      this.evaluateSnapAuditState({
        snap,
        clip: snap.clipId ? clipById.get(snap.clipId) : undefined,
        observations: obsBySnap.get(snap.snapId) || [],
        tacticalAnalyses: tacBySnap.get(snap.snapId) || [],
        qcReviews: qcBySnap.get(snap.snapId) || []
      })
    );

    const auditedSnaps = snapVerifications.filter((v) => v.isEvidenceVerifiedAudited).length;
    const validatedSnaps = snapVerifications.filter(
      (v) =>
        v.isEvidenceVerifiedAudited &&
        (v.qcStatus === 'VALIDATED' || v.qcStatus === 'RECLASSIFIED')
    ).length;
    const reclassifiedSnaps = snapVerifications.filter(
      (v) => v.isEvidenceVerifiedAudited && v.qcStatus === 'RECLASSIFIED'
    ).length;
    const limitedSnaps = snapVerifications.filter(
      (v) => v.isEvidenceVerifiedAudited && v.qcStatus === 'LIMITED'
    ).length;
    const contestedSnaps = snapVerifications.filter(
      (v) => v.isEvidenceVerifiedAudited && v.qcStatus === 'CONTESTED'
    ).length;
    const excludedSnaps = snapVerifications.filter(
      (v) => v.isEvidenceVerifiedAudited && v.qcStatus === 'EXCLUDED'
    ).length;
    const manualOverrideSnaps = snapVerifications.filter(
      (v) => v.auditCompletionSource === 'COACH_VALIDATED_MANUAL' && !v.isFailed
    ).length;
    const attentionSnaps = contestedSnaps + limitedSnaps;

    const failedSnaps = snapVerifications.filter((v) => v.isFailed).length;
    const inconsistentSnaps = snapVerifications.filter((v) => v.isInconsistent).length;
    // Exact v7.0.0 partition: auditedSnaps (verified) + manualOverrideSnaps (manual) + failedSnaps + pendingQCSnaps === totalSnaps
    const pendingQCSnaps = snapVerifications.filter(
      (v) =>
        !v.isEvidenceVerifiedAudited &&
        !v.isFailed &&
        v.auditCompletionSource !== 'COACH_VALIDATED_MANUAL'
    ).length;

    const fullyVerified =
      activeClips.length > 0 &&
      unmappedClipIds.length === 0 &&
      snaps.length > 0 &&
      auditedSnaps === snaps.length &&
      failedSnaps === 0 &&
      pendingQCSnaps === 0 &&
      inconsistentSnaps === 0 &&
      manualOverrideSnaps === 0;

    return {
      gameId,
      verifiedAt: new Date().toISOString(),
      totalClips: activeClips.length,
      mappedClips,
      unmappedClips: unmappedClipIds.length,
      unmappedClipIds,
      totalSnaps: snaps.length,
      auditedSnaps,
      validatedSnaps,
      reclassifiedSnaps,
      limitedSnaps,
      contestedSnaps,
      excludedSnaps,
      manualOverrideSnaps,
      attentionSnaps,
      pendingQCSnaps,
      failedSnaps,
      inconsistentSnaps,
      fullyVerified,
      snapVerifications
    };
  }

  /**
   * Acquire new fence, or renew only with the exact original token & epoch.
   * Different workers (even with identical display names) cannot renew.
   */
  public static async acquireSnapLock(
    ownerId:string,snapId:string,stage:AuditPipelineStage,lockedBy:string,
    previous?:SnapLeaseFence
  ):Promise<SnapLeaseFence|null>{
    const db=GCPConfig.getFirestore(),ref=db.collection('snaps').doc(snapId);
    const token=crypto.randomUUID();
    return db.runTransaction(async tx=>{
      const doc=await tx.get(ref);
      if(!doc.exists)return null;
      const current=doc.data() as SnapMaster;
      const now=Date.now();
      const proposed=planLeaseAcquisition(current,ownerId,lockedBy,now,previous);
      if(!proposed.accepted)return null;
      const fence=proposed.renewal?proposed.fence:{...proposed.fence,leaseToken:token};
      tx.update(ref,{
        processingLock:{
          lockedBy:fence.lockedBy,leaseToken:fence.leaseToken,
          fenceEpoch:fence.fenceEpoch,
          stage,lockedAt:new Date(now).toISOString(),
          expiresAt:new Date(now+LOCK_TTL_MS).toISOString()
        },
        processingLeaseEpoch:fence.fenceEpoch
      });
      return fence;
    });
  }

  /** Never release a successor's lease or recreate a deleted snap. */
  public static async releaseSnapLock(
    ownerId:string,snapId:string,fence:SnapLeaseFence
  ):Promise<boolean>{
    const db=GCPConfig.getFirestore(),ref=db.collection('snaps').doc(snapId);
    return db.runTransaction(async tx=>{
      const doc=await tx.get(ref);
      if(!doc.exists||!validateLeaseOwner(doc.data() as SnapMaster,ownerId,fence,Date.now()))
        return false;
      tx.update(ref,{processingLock:null});
      return true;
    });
  }

  /** Check owned and unexpired lease before writing derived child artifacts. */
  public static async assertSnapLease(
    ownerId:string,snapId:string,fence:SnapLeaseFence
  ):Promise<void>{
    const snap=await GCPConfig.getFirestore().collection('snaps').doc(snapId).get();
    if(!snap.exists||
      !validateLeaseOwner(snap.data() as SnapMaster,ownerId,fence,Date.now()))
      throw new Error('VQC_SNAP_LEASE_LOST');
  }

  /**
   * Reconciles clip-to-snap coverage and artifact-backed stage status across all snaps in a Game.
   * P1-5: By default (and in VERIFY_ONLY mode), materializeUnmappedClips is false so Verify Audit
   *       never mutates clip-to-snap structure unless COMPLETE_AUDIT explicitly requests it.
   */
  public static async verifyAndReconcileGameAudit(
    ownerId: string,
    gameId: string,
    options: { materializeUnmappedClips?: boolean } = { materializeUnmappedClips: false }
  ): Promise<{
    summary: GameAuditVerificationSummary;
    unmappedClipsCreated: number;
    reconciledSnapIds: string[];
  }> {
    const game = await FirestoreRepository.getGameById(ownerId, gameId);
    if (!game) {
      throw new Error(`Game ${gameId} not found`);
    }

    const clips = await FirestoreRepository.getClips(ownerId, gameId);
    let snaps = await FirestoreRepository.getSnaps(ownerId, gameId);

    // 1. Materialize initial Snap records ONLY when explicitly requested (e.g. COMPLETE_AUDIT)
    let unmappedClipsCreated = 0;
    if (options.materializeUnmappedClips === true) {
      const mappedClipIds = new Set(snaps.map((s) => s.clipId).filter(Boolean));
      for (const clip of clips) {
        if (clip.uploadStatus === 'UPLOADED' && !mappedClipIds.has(clip.clipId)) {
          const { created } = await FirestoreRepository.ensureInitialSnapForClip({
            ownerId,
            clip,
            opponent: game.opponent,
            targetUnit: game.targetUnit
          });
          if (created) unmappedClipsCreated++;
        }
      }
      if (unmappedClipsCreated > 0) {
        snaps = await FirestoreRepository.getSnaps(ownerId, gameId);
      }
    }

    const [allObs, allTac, allQc] = await Promise.all([
      FirestoreRepository.getObservations(ownerId),
      FirestoreRepository.getTacticalAnalyses(ownerId),
      FirestoreRepository.getQCReviews(ownerId)
    ]);

    const snapIdSet = new Set(snaps.map((s) => s.snapId));
    const gameObs = allObs.filter((o) => snapIdSet.has(o.snapId));
    const gameTac = allTac.filter((t) => snapIdSet.has(t.snapId));
    const gameQc = allQc.filter((q) => snapIdSet.has(q.snapId));

    const clipById = new Map(clips.map((c) => [c.clipId, c]));
    const obsBySnap = new Map<string, RawObservation[]>();
    for (const o of gameObs) {
      const arr = obsBySnap.get(o.snapId) || [];
      arr.push(o);
      obsBySnap.set(o.snapId, arr);
    }
    const tacBySnap = new Map<string, TacticalAnalysis[]>();
    for (const t of gameTac) {
      const arr = tacBySnap.get(t.snapId) || [];
      arr.push(t);
      tacBySnap.set(t.snapId, arr);
    }
    const qcBySnap = new Map<string, QCReview[]>();
    for (const q of gameQc) {
      const arr = qcBySnap.get(q.snapId) || [];
      arr.push(q);
      qcBySnap.set(q.snapId, arr);
    }

    const reconciledSnapIds: string[] = [];

    for (let i = 0; i < snaps.length; i++) {
      const snap = snaps[i];
      const clip = snap.clipId ? clipById.get(snap.clipId) : undefined;
      const sObs = obsBySnap.get(snap.snapId) || [];
      const sTac = tacBySnap.get(snap.snapId) || [];
      const sQc = qcBySnap.get(snap.snapId) || [];

      const state = this.evaluateSnapAuditState({
        snap,
        clip,
        observations: sObs,
        tacticalAnalyses: sTac,
        qcReviews: sQc
      });

      const updates: Partial<SnapMaster> = {};
      let needsUpdate = false;

      // Reconcile mediaProcessingStatus if frames + video exist
      if (state.mediaComplete && snap.mediaProcessingStatus !== 'MEDIA_READY') {
        updates.mediaProcessingStatus = 'MEDIA_READY';
        updates.frameExtractionStatus = 'COMPLETED';
        needsUpdate = true;
      }

      // Case A: All 4 stage artifacts exist (including QCReview), but qcStatus was left non-terminal
      if (state.allFourStagesVerified && !state.isTerminalStatus && sQc.length > 0) {
        const latestQc = sQc[sQc.length - 1];
        const derived = this.deriveTerminalOutcomeFromQCReview(latestQc);
        updates.qcStatus = derived.qcStatus;
        updates.useInAnalytics = derived.useInAnalytics;
        updates.analyticsWeight = derived.analyticsWeight;
        updates.aiAnalysisStatus = 'AI_READY';
        updates.auditVerified = true;
        updates.auditCompletionSource = 'AI_PIPELINE_AUDITED';
        updates.isInconsistent = false;
        updates.inconsistencyReason = undefined;
        updates.firstMissingStage = 'COMPLETE';
        needsUpdate = true;
      }
      // Case B: Terminal label exists without required stage artifacts (and not coach overridden)
      else if (state.isTerminalStatus && !state.allFourStagesVerified && !state.coachOverridden) {
        if (state.firstMissingStage === 'QC_VALIDATOR') {
          updates.qcStatus = 'TACTICAL_ANALYSIS_COMPLETE';
        } else if (state.firstMissingStage === 'TACTICAL_ANALYST') {
          updates.qcStatus = 'TAGGED';
        } else {
          updates.qcStatus = 'UPLOADED';
        }
        updates.auditVerified = false;
        updates.auditCompletionSource = 'INCOMPLETE';
        updates.isInconsistent = false;
        updates.inconsistencyReason = undefined;
        updates.firstMissingStage = state.firstMissingStage;
        needsUpdate = true;
      } else {
        const verified = state.isEvidenceVerifiedAudited;
        if (
          snap.auditVerified !== verified ||
          snap.firstMissingStage !== state.firstMissingStage ||
          snap.auditCompletionSource !== state.auditCompletionSource ||
          snap.isInconsistent !== state.isInconsistent
        ) {
          updates.auditVerified = verified;
          updates.auditCompletionSource = state.auditCompletionSource;
          updates.isInconsistent = state.isInconsistent;
          updates.inconsistencyReason = state.inconsistencyReason;
          updates.firstMissingStage = state.firstMissingStage;
          needsUpdate = true;
        }
      }

      if (needsUpdate) {
        const updated = await FirestoreRepository.updateSnap(ownerId, snap.snapId, updates);
        if (updated) {
          snaps[i] = updated;
          reconciledSnapIds.push(snap.snapId);
        }
      }
    }

    const summary = this.computeGameAuditSummary({
      gameId,
      clips,
      snaps,
      observations: gameObs,
      tacticalAnalyses: gameTac,
      qcReviews: gameQc
    });

    await FirestoreRepository.updateGame(ownerId, gameId, {
      totalClips: summary.totalClips,
      mappedClips: summary.mappedClips,
      unmappedClips: summary.unmappedClips,
      unmappedClipIds: summary.unmappedClipIds,
      totalSnaps: summary.totalSnaps,
      auditedSnaps: summary.auditedSnaps,
      validatedSnaps: summary.validatedSnaps,
      reclassifiedSnaps: summary.reclassifiedSnaps,
      limitedSnaps: summary.limitedSnaps,
      contestedSnaps: summary.contestedSnaps,
      excludedSnaps: summary.excludedSnaps,
      manualOverrideSnaps: summary.manualOverrideSnaps,
      attentionSnaps: summary.attentionSnaps,
      pendingQCSnaps: summary.pendingQCSnaps,
      failedSnaps: summary.failedSnaps,
      inconsistentSnaps: summary.inconsistentSnaps,
      fullyVerified: summary.fullyVerified,
      lastAuditVerifiedAt: summary.verifiedAt
    });

    return {
      summary,
      unmappedClipsCreated,
      reconciledSnapIds
    };
  }

  /**
   * Safely resumes a Snap from its first missing pipeline stage (MEDIA -> FILM_TAGGER -> TACTICAL_ANALYST -> QC_VALIDATOR)
   * without re-running already-verified stages.
   */
  public static async resumeSnapFromFirstMissingStage(
    ownerId: string,
    snapId: string,
    lockOwner: string = `worker_${crypto.randomUUID()}`
  ): Promise<{
    snap: SnapMaster;
    resumedFromStage: AuditPipelineStage;
    verification: SnapStageVerification;
  }> {
    const fetchedSnap = await FirestoreRepository.getSnapById(ownerId, snapId);
    if (!fetchedSnap) {
      throw new Error(`Snap ${snapId} not found`);
    }
    let snap: SnapMaster = fetchedSnap;

    const clip = snap.clipId
      ? (await FirestoreRepository.getClipById(ownerId, snap.clipId)) || undefined
      : undefined;
    let observations = await FirestoreRepository.getObservations(ownerId, snapId);
    let tacticalAnalyses = await FirestoreRepository.getTacticalAnalyses(ownerId, snapId);
    let qcReviews = await FirestoreRepository.getQCReviews(ownerId, snapId);

    const initialCheck = this.evaluateSnapAuditState({
      snap,
      clip,
      observations,
      tacticalAnalyses,
      qcReviews
    });

    // If all 4 artifacts exist and only qcStatus reconciliation is needed
    if (initialCheck.allFourStagesVerified && initialCheck.firstMissingStage === 'COMPLETE') {
      if (!initialCheck.isTerminalStatus && qcReviews.length > 0) {
        const derived = this.deriveTerminalOutcomeFromQCReview(qcReviews[qcReviews.length - 1]);
        snap = (await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            qcStatus: derived.qcStatus,
            useInAnalytics: derived.useInAnalytics,
            analyticsWeight: derived.analyticsWeight,
            aiAnalysisStatus: 'AI_READY',
            auditVerified: false,
            auditCompletionSource: 'INCOMPLETE',
            isInconsistent: false,
            inconsistencyReason: undefined,
            firstMissingStage: 'COMPLETE'
          },
          undefined,
          'AI_PIPELINE'
        ))!;
      } else if (!snap.auditVerified || snap.auditCompletionSource !== 'AI_PIPELINE_AUDITED') {
        snap = (await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            auditVerified: true,
            auditCompletionSource: 'AI_PIPELINE_AUDITED',
            isInconsistent: false,
            inconsistencyReason: undefined,
            firstMissingStage: 'COMPLETE'
          },
          undefined,
          'AI_PIPELINE'
        ))!;
      }
      const finalVerification = this.evaluateSnapAuditState({
        snap,
        clip,
        observations,
        tacticalAnalyses,
        qcReviews
      });
      await FirestoreRepository.recomputeGameCounts(ownerId, snap.gameId);
      return {
        snap,
        resumedFromStage: 'COMPLETE',
        verification: finalVerification
      };
    }

    const resumedFromStage = initialCheck.firstMissingStage;
    let fence = await this.acquireSnapLock(ownerId, snapId, resumedFromStage, lockOwner);
    if (!fence) {
      throw new Error(`Snap ${snapId} is currently locked by another active audit process.`);
    }

    const prevRetries = snap.retryDiagnostics?.retryCount || 0;
    let currentStage: AuditPipelineStage = resumedFromStage;

    try {
      const currentEvidenceVersion = snap.evidenceVersion || 1;
      let forceDownstreamRun = false;

      // STAGE 1: MEDIA
      if (!initialCheck.mediaComplete) {
        currentStage = 'MEDIA';
        forceDownstreamRun = true;
        const nextMEDIAFence = await this.acquireSnapLock(ownerId, snapId, 'MEDIA', lockOwner, fence);
        if(!nextMEDIAFence)throw new Error('VQC_SNAP_LEASE_LOST');
        fence=nextMEDIAFence;
        if (!clip) {
          throw new Error(`Snap ${snapId} has no source ClipRecord for media extraction.`);
        }
        await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            mediaProcessingStatus: 'PROCESSING_MEDIA',
            frameExtractionStatus: 'PROCESSING',
            mediaError: null
          },
          undefined,
          'AI_PIPELINE',
        fence
        );

        const mediaResult = await VideoProcessingService.processSnapMedia({
          userId: ownerId,
          clip,
          snap
        });

        const versionedFrames = mediaResult.extractedFrames.map((f) => ({
          ...f,
          evidenceVersion: currentEvidenceVersion
        }));

        snap = (await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            snapClipGcsUri: mediaResult.snapClipGcsUri,
            snapClipObjectPath: mediaResult.snapClipObjectPath,
            frameExtractionStatus: 'COMPLETED',
            mediaProcessingStatus: 'MEDIA_READY',
            aiAnalysisStatus: 'AI_PENDING',
            mediaError: null,
            extractedFrames: versionedFrames,
            extractedFrameTimestamps: versionedFrames.map((f) => f.timestampSeconds),
            visualEvidenceLineage: GeminiAIService.buildVisualEvidenceLineage(
              {
                ...snap,
                snapClipGcsUri: mediaResult.snapClipGcsUri,
                extractedFrames: versionedFrames
              },
              clip
            )
          },
          undefined,
          'AI_PIPELINE',
        fence
        ))!;
      }

      // STAGE 2: FILM TAGGER
      if (!initialCheck.filmTaggerComplete || forceDownstreamRun) {
        currentStage = 'FILM_TAGGER';
        forceDownstreamRun = true;
        const nextFILMTAGGERFence = await this.acquireSnapLock(ownerId, snapId, 'FILM_TAGGER', lockOwner, fence);
        if(!nextFILMTAGGERFence)throw new Error('VQC_SNAP_LEASE_LOST');
        fence=nextFILMTAGGERFence;
        await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            aiAnalysisStatus: 'AI_PROCESSING'
          },
          undefined,
          'AI_PIPELINE',
        fence
        );
        const newRunId = `RUN-${crypto.randomUUID()}`;
        const tagResult = await GeminiAIService.runFilmTagger(snap, clip, {
          analysisRunId: newRunId
        });
        // Publication happens atomically with the SnapMaster stage
        // transition below. Never publish child observations/run records
        // before the lease-guarded Firestore transaction commits.
        await this.assertSnapLease(ownerId,snapId,fence);

        const nextAiLineage = {
          ...(snap.aiLineage || {}),
          FILM_TAGGER: tagResult.aiLineage,
          FORMATION_VERIFIER: tagResult.formationVerifierLineage
        };
        const nextHistory = [
          ...(snap.aiLineageHistory || []),
          tagResult.aiLineage,
          tagResult.formationVerifierLineage
        ];

        snap = (await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            ...tagResult.snapUpdates,
            currentAnalysisRunId: newRunId,
            firstMissingStage: 'TACTICAL_ANALYST',
            auditVerified: false,
            auditCompletionSource: 'INCOMPLETE',
            aiLineage: nextAiLineage,
            aiLineageHistory: nextHistory
          },
          undefined,
          'AI_PIPELINE',
          fence,
          {
            stage:'FILM_TAGGER',
            analysisRunId:newRunId,
            observations:tagResult.observations,
            analysisRuns:[tagResult.analysisRunRecord,tagResult.formationVerifierRunRecord]
          }
        ))!;
        observations = [
          ...observations.filter((o)=>o.source==='COACH_OBSERVATION'),
          ...tagResult.observations
        ];
      }

      const activeAiObservations = observations.filter(
        (o) =>
          o.source !== 'COACH_OBSERVATION' &&
          o.source !== 'LEGACY' &&
          o.evidenceVersion === (snap.evidenceVersion || 1) &&
          Boolean(snap.currentAnalysisRunId) &&
          o.analysisRunId === snap.currentAnalysisRunId
      );

      // STAGE 3: TACTICAL ANALYST
      if (!initialCheck.tacticalAnalystComplete || forceDownstreamRun) {
        currentStage = 'TACTICAL_ANALYST';
        forceDownstreamRun = true;
        const nextTACTICALANALYSTFence = await this.acquireSnapLock(ownerId, snapId, 'TACTICAL_ANALYST', lockOwner, fence);
        if(!nextTACTICALANALYSTFence)throw new Error('VQC_SNAP_LEASE_LOST');
        fence=nextTACTICALANALYSTFence;
        await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            aiAnalysisStatus: 'AI_PROCESSING'
          },
          undefined,
          'AI_PIPELINE',
        fence
        );
        if (activeAiObservations.length === 0) {
          throw new Error(
            `Cannot run TACTICAL_ANALYST on Snap ${snapId}: no valid AI Film Tagger observations exist for evidenceVersion=${snap.evidenceVersion || 1}.`
          );
        }
        const activeRunId =
          snap.currentAnalysisRunId ||
          activeAiObservations[activeAiObservations.length - 1]?.analysisRunId ||
          `RUN-${crypto.randomUUID()}`;
        const tacResult = await GeminiAIService.runTacticalAnalyst(snap, activeAiObservations, {
          analysisRunId: activeRunId
        });
        await this.assertSnapLease(ownerId,snapId,fence);

        const nextAiLineage = {
          ...(snap.aiLineage || {}),
          TACTICAL_ANALYST: tacResult.aiLineage
        };
        const nextHistory = [...(snap.aiLineageHistory || []), tacResult.aiLineage];

        snap = (await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            ...tacResult.snapUpdates,
            currentAnalysisRunId: activeRunId,
            firstMissingStage: 'QC_VALIDATOR',
            auditVerified: false,
            auditCompletionSource: 'INCOMPLETE',
            aiLineage: nextAiLineage,
            aiLineageHistory: nextHistory
          },
          undefined,
          'AI_PIPELINE',
          fence,
          {
            stage:'TACTICAL_ANALYST',
            analysisRunId:activeRunId,
            tacticalAnalysis:tacResult.tacticalAnalysis,
            analysisRuns:[tacResult.analysisRunRecord]
          }
        ))!;
        tacticalAnalyses = [...tacticalAnalyses,tacResult.tacticalAnalysis];
      }

      // STAGE 4: QC VALIDATOR
      if (
        !initialCheck.qcValidatorComplete ||
        forceDownstreamRun ||
        !this.isTerminalAuditedStatus(snap.qcStatus)
      ) {
        currentStage = 'QC_VALIDATOR';
        const nextQCVALIDATORFence = await this.acquireSnapLock(ownerId, snapId, 'QC_VALIDATOR', lockOwner, fence);
        if(!nextQCVALIDATORFence)throw new Error('VQC_SNAP_LEASE_LOST');
        fence=nextQCVALIDATORFence;
        await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            aiAnalysisStatus: 'AI_PROCESSING'
          },
          undefined,
          'AI_PIPELINE',
        fence
        );

        const validTacticalCandidates = tacticalAnalyses.filter(
          (t) =>
            t.source !== 'COACH_MANUAL' &&
            t.evidenceVersion === (snap.evidenceVersion || 1) &&
            Boolean(snap.currentAnalysisRunId) &&
            t.analysisRunId === snap.currentAnalysisRunId
        );
        const latestTactical =
          validTacticalCandidates.length > 0
            ? validTacticalCandidates[validTacticalCandidates.length - 1]
            : undefined;

        // P0-INT-05: Never fabricate a TAC-FALLBACK object; require a real persisted TacticalAnalysis artifact
        if (!latestTactical) {
          throw new Error(
            `Cannot run QC_VALIDATOR on Snap ${snapId}: missing valid persisted TacticalAnalysis artifact for current evidenceVersion/run.`
          );
        }

        const activeRunId =
          snap.currentAnalysisRunId ||
          latestTactical.analysisRunId ||
          `RUN-${crypto.randomUUID()}`;
        const qcResult = await GeminiAIService.runQCValidator(
          snap,
          latestTactical,
          activeAiObservations,
          clip,
          { analysisRunId: activeRunId }
        );
        await this.assertSnapLease(ownerId,snapId,fence);

        const nextAiLineage = {
          ...(snap.aiLineage || {}),
          QC_VALIDATOR: qcResult.aiLineage
        };
        const nextHistory = [...(snap.aiLineageHistory || []), qcResult.aiLineage];

        snap = (await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            ...qcResult.snapUpdates,
            currentAnalysisRunId: activeRunId,
            aiAnalysisStatus: 'AI_READY',
            auditVerified: true,
            auditCompletionSource: 'AI_PIPELINE_AUDITED',
            isInconsistent: false,
            inconsistencyReason: undefined,
            firstMissingStage: 'COMPLETE',
            aiLineage: nextAiLineage,
            aiLineageHistory: nextHistory,
            retryDiagnostics: {
              retryCount: prevRetries + (resumedFromStage !== 'FILM_TAGGER' ? 1 : 0),
              lastAttemptStage: currentStage,
              lastAttemptAt: new Date().toISOString(),
              resumedFromStage
            }
          },
          undefined,
          'AI_PIPELINE',
          fence,
          {
            stage:'QC_VALIDATOR',
            analysisRunId:activeRunId,
            qcReview:qcResult.qcReview,
            analysisRuns:[qcResult.analysisRunRecord]
          }
        ))!;
        qcReviews = [...qcReviews,qcResult.qcReview];
      }


      let finalVerification = this.evaluateSnapAuditState({
        snap,
        clip,
        observations,
        tacticalAnalyses,
        qcReviews
      });

      // VQC 7.1: auditVerified is a consequence of strict artifact/run verification,
      // never an optimistic flag written merely because QC returned.
      if (finalVerification.isEvidenceVerifiedAudited) {
        snap = (await FirestoreRepository.updateSnap(
          ownerId,
          snapId,
          {
            auditVerified: true,
            auditCompletionSource: 'AI_PIPELINE_AUDITED',
            firstMissingStage: 'COMPLETE',
            isInconsistent: false,
            inconsistencyReason: undefined
          },
          undefined,
          'AI_PIPELINE',
        fence
        ))!;
        finalVerification = this.evaluateSnapAuditState({ snap, clip, observations, tacticalAnalyses, qcReviews });
      }

      if(!await this.releaseSnapLock(ownerId,snapId,fence))
        throw new Error('VQC_SNAP_LEASE_LOST');
      await FirestoreRepository.recomputeGameCounts(ownerId,snap.gameId);
      return {
        snap,
        resumedFromStage,
        verification: finalVerification
      };
    } catch (err: any) {
      const errorMsg = err?.errorCode === 'VERTEX_QUOTA_EXHAUSTED'
        ? 'Vertex AI quota exhausted; resume manually when capacity is available.'
        : err.message || String(err);
      // A stale worker must not erase a successor lock nor overwrite status.
      // Conditional pipeline update refuses if the lease was lost.
      try {
        await FirestoreRepository.updateSnap(
          ownerId,snapId,{
            aiAnalysisStatus: currentStage==='MEDIA'?snap.aiAnalysisStatus:
              err?.errorCode==='VERTEX_QUOTA_EXHAUSTED'?'AI_PENDING':'AI_FAILED',
            mediaProcessingStatus:currentStage==='MEDIA'?'MEDIA_PROCESSING_FAILED':
              snap.mediaProcessingStatus,
            auditVerified:false,auditCompletionSource:'INCOMPLETE',
            firstMissingStage: currentStage,
            retryDiagnostics:{
              retryCount:prevRetries+1,lastAttemptStage:currentStage,
              lastAttemptAt:new Date().toISOString(),
              lastError:errorMsg,resumedFromStage
            }
          },undefined,'AI_PIPELINE',fence
        );
        await this.releaseSnapLock(ownerId,snapId,fence);
      }catch(leaseError){
        if(!(leaseError instanceof Error)||
           leaseError.message!=='VQC_SNAP_LEASE_LOST')throw leaseError;
      }
      await FirestoreRepository.recomputeGameCounts(ownerId, snap.gameId);
      throw err;
    }
  }

  /**
   * Pure deterministic helper to select the next batch of snaps for a job without starving later snaps
   * when earlier snaps failed in previous batches (P0-1).
   */
  public static selectNextBatchTargets(params: {
    mode: GameAuditJobMode;
    snapVerifications: SnapStageVerification[];
    alreadyProcessedSnapIds: string[];
    alreadyFailedSnapIds: string[];
    batchSize: number;
  }): {
    eligibleTargets: SnapStageVerification[];
    batchTargets: SnapStageVerification[];
  } {
    const {
      mode,
      snapVerifications,
      alreadyProcessedSnapIds,
      alreadyFailedSnapIds,
      batchSize
    } = params;

    const attemptedInThisJob = new Set([
      ...alreadyProcessedSnapIds,
      ...alreadyFailedSnapIds
    ]);

    const eligibleTargets = snapVerifications.filter((v) => {
      if (v.isEvidenceVerifiedAudited) return false;
      if (attemptedInThisJob.has(v.snapId)) return false;

      if (mode === 'RETRY_FAILED') {
        return v.isFailed || v.isInconsistent || v.firstMissingStage !== 'COMPLETE';
      }
      // COMPLETE_AUDIT: skip snaps that already failed in an earlier run unless they haven't been attempted in this job,
      // and do not overwrite deliberate Coach Manual Overrides (COACH_VALIDATED_MANUAL)
      if (v.coachOverridden && v.auditCompletionSource === 'COACH_VALIDATED_MANUAL') {
        return false;
      }
      return !v.isEvidenceVerifiedAudited;
    });

    return {
      eligibleTargets,
      batchTargets: eligibleTargets.slice(0, batchSize)
    };
  }

  /**
   * Executes a durable GameAuditJob step with small-batch continuation.
   * Modes:
   * - VERIFY_ONLY: Reconciles stage status from existing artifacts WITHOUT creating new snaps or running AI (P1-5).
   *   It still persists one new, already COMPLETED job document on every call (see docs/VQC_AUDIT_JOBS.md).
   * - COMPLETE_AUDIT: Materializes missing snaps, acquires game-level lock (P0-3), skips already-failed snaps in the active job (P0-1)
   * - RETRY_FAILED: Retries failed/inconsistent snaps from their first missing stage
   */
  public static async runGameAuditJobStep(
    ownerId: string,
    gameId: string,
    options: {
      mode: GameAuditJobMode;
      batchSize?: number;
      jobId?: string;
    }
  ): Promise<{
    job: GameAuditJob;
    summary: GameAuditVerificationSummary;
    hasMore: boolean;
    processedInBatch: string[];
  }> {
    const batchSize = Math.max(1, Math.min(options.batchSize || 3, 10));

    // P1-5: VERIFY_ONLY must never materialize unmapped clips; only COMPLETE_AUDIT materializes missing initial snaps
    const reconciled = await this.verifyAndReconcileGameAudit(ownerId, gameId, {
      materializeUnmappedClips: options.mode === 'COMPLETE_AUDIT'
    });

    if (options.mode === 'VERIFY_ONLY') {
      const now = new Date().toISOString();
      const failedIds = reconciled.summary.snapVerifications
        .filter((v) => v.isFailed)
        .map((v) => v.snapId);
      const job: GameAuditJob = {
        jobId: options.jobId || `AUDIT-JOB-${gameId}-${crypto.randomUUID()}`,
        gameId,
        ownerId,
        mode: 'VERIFY_ONLY',
        status: failedIds.length > 0 ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED',
        batchSize,
        totalClips: reconciled.summary.totalClips,
        mappedClips: reconciled.summary.mappedClips,
        unmappedClipsCreated: 0,
        totalTargetSnaps: 0,
        processedSnapIds: reconciled.reconciledSnapIds,
        remainingSnapIds: reconciled.summary.snapVerifications
          .filter((v) => !v.isEvidenceVerifiedAudited && !v.isFailed)
          .map((v) => v.snapId),
        failedSnapIds: failedIds,
        currentSnapId: null,
        currentStage: 'COMPLETE',
        startedAt: now,
        updatedAt: now,
        completedAt: now,
        verificationSummary: reconciled.summary
      };
      await FirestoreRepository.createGameAuditJob(ownerId, job);
      return {
        job,
        summary: reconciled.summary,
        hasMore: false,
        processedInBatch: reconciled.reconciledSnapIds
      };
    }

    const initialTargets = reconciled.summary.snapVerifications.filter((v) => {
      if (options.mode === 'RETRY_FAILED') {
        return v.isFailed || v.isInconsistent || v.firstMissingStage !== 'COMPLETE';
      }
      return !v.isEvidenceVerifiedAudited;
    });
    const initialTargetIds = initialTargets.map((v) => v.snapId);
    const now = new Date().toISOString();

    // P0-3: Acquire or reuse the single authoritative RUNNING job for this ownerId + gameId
    const { job: acquiredJob } = await FirestoreRepository.acquireOrCreateGameAuditJob(
      ownerId,
      gameId,
      options.jobId,
      () => ({
        jobId: options.jobId || `AUDIT-JOB-${gameId}-${crypto.randomUUID()}`,
        gameId,
        ownerId,
        mode: options.mode,
        status: initialTargetIds.length === 0 ? 'COMPLETED' : 'RUNNING',
        batchSize,
        totalClips: reconciled.summary.totalClips,
        mappedClips: reconciled.summary.mappedClips,
        unmappedClipsCreated: reconciled.unmappedClipsCreated,
        totalTargetSnaps: initialTargetIds.length,
        processedSnapIds: [],
        remainingSnapIds: initialTargetIds,
        failedSnapIds: [],
        currentSnapId: initialTargetIds[0] || null,
        currentStage: initialTargets[0]?.firstMissingStage || 'COMPLETE',
        startedAt: now,
        updatedAt: now,
        completedAt: initialTargetIds.length === 0 ? now : undefined,
        verificationSummary: reconciled.summary
      })
    );

    let job = acquiredJob;

    // P0-1: Exclude snaps already processed or failed in this job so early failures never starve later snaps!
    const { batchTargets } = this.selectNextBatchTargets({
      mode: options.mode,
      snapVerifications: reconciled.summary.snapVerifications,
      alreadyProcessedSnapIds: job.processedSnapIds || [],
      alreadyFailedSnapIds: job.failedSnapIds || [],
      batchSize
    });

    if (batchTargets.length === 0) {
      const doneStatus: GameAuditJobStatus =
        job.failedSnapIds.length === 0
          ? 'COMPLETED'
          : job.processedSnapIds.length > 0 || reconciled.summary.auditedSnaps > 0
          ? 'COMPLETED_WITH_ERRORS'
          : 'FAILED';

      if (job.status === 'RUNNING') {
        job = (await FirestoreRepository.updateGameAuditJob(ownerId, job.jobId, {
          status: doneStatus,
          remainingSnapIds: [],
          currentSnapId: null,
          currentStage: 'COMPLETE',
          completedAt: now,
          verificationSummary: reconciled.summary
        }))!;
      }

      return {
        job,
        summary: reconciled.summary,
        hasMore: false,
        processedInBatch: []
      };
    }

    const processedInBatch: string[] = [];
    const failedInBatch: string[] = [];

    for (const target of batchTargets) {
      await FirestoreRepository.updateGameAuditJob(ownerId, job.jobId, {
        currentSnapId: target.snapId,
        currentStage: target.firstMissingStage,
        status: 'RUNNING'
      });

      try {
        await this.resumeSnapFromFirstMissingStage(ownerId, target.snapId, job.jobId);
        processedInBatch.push(target.snapId);
      } catch (err: any) {
        failedInBatch.push(target.snapId);
        await FirestoreRepository.updateGameAuditJob(ownerId, job.jobId, {
          lastError: `Snap ${target.snapId} failed at ${target.firstMissingStage}: ${err.message || String(err)}`
        });
      }
    }

    // Re-verify game state after batch
    const postBatch = await this.verifyAndReconcileGameAudit(ownerId, gameId, {
      materializeUnmappedClips: false
    });

    const nextProcessed = Array.from(new Set([...job.processedSnapIds, ...processedInBatch]));
    const nextFailed = Array.from(new Set([...job.failedSnapIds, ...failedInBatch]));

    const { eligibleTargets: nextRemainingTargets } = this.selectNextBatchTargets({
      mode: options.mode,
      snapVerifications: postBatch.summary.snapVerifications,
      alreadyProcessedSnapIds: nextProcessed,
      alreadyFailedSnapIds: nextFailed,
      batchSize
    });

    const stillRemaining = nextRemainingTargets.map((v) => v.snapId);
    const hasMore = stillRemaining.length > 0;

    // P1-7: Distinguish COMPLETED, COMPLETED_WITH_ERRORS, and FAILED
    const finalStatus: GameAuditJobStatus = hasMore
      ? 'RUNNING'
      : nextFailed.length === 0
      ? 'COMPLETED'
      : nextProcessed.length > 0 || postBatch.summary.auditedSnaps > 0
      ? 'COMPLETED_WITH_ERRORS'
      : 'FAILED';

    if (!hasMore) {
      await FirestoreRepository.recomputeAnalytics(ownerId);
    }

    job = (await FirestoreRepository.updateGameAuditJob(ownerId, job.jobId, {
      status: finalStatus,
      processedSnapIds: nextProcessed,
      remainingSnapIds: stillRemaining,
      failedSnapIds: nextFailed,
      currentSnapId: stillRemaining[0] || null,
      currentStage: hasMore ? nextRemainingTargets[0]?.firstMissingStage || 'FILM_TAGGER' : 'COMPLETE',
      completedAt: hasMore ? undefined : new Date().toISOString(),
      verificationSummary: postBatch.summary
    }))!;

    return {
      job,
      summary: postBatch.summary,
      hasMore,
      processedInBatch
    };
  }
}
