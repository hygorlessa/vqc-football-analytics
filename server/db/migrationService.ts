/**
 * VQC v6.2 — Safe Firestore Schema Migration & Backfill Service
 * Backfills existing GameRecord, ClipRecord, and SnapMaster documents to the v6.2
 * Field-Level Evidence & Explicit Media State schema without fabricating any football values.
 */

import { GCPConfig } from '../config/gcpConfig';
import { FirestoreRepository } from './firestoreRepository';
import {
  buildClassificationEvidenceMap,
  ClipRecord,
  GameRecord,
  QCReview,
  RawObservation,
  SnapMaster,
  TacticalAnalysis
} from '../types/football';
import { SemanticValidator } from '../ai/semanticValidator';

export interface MigrationReport {
  dryRun: boolean;
  executedAt: string;
  gamesInspected: number;
  gamesUpdated: number;
  clipsInspected: number;
  clipsUpdated: number;
  snapsInspected: number;
  snapsUpdated: number;
  semanticWarningsFound: { snapId: string; warnings: string[] }[];
  gameCountReconciliations: {
    gameId: string;
    before: { totalClips: number; totalSnaps: number; validatedSnaps: number; pendingQCSnaps: number };
    after: { totalClips: number; totalSnaps: number; validatedSnaps: number; pendingQCSnaps: number };
  }[];
}

export class MigrationService {
  /**
   * Pure deterministic backfill of a single SnapMaster record in memory.
   * Exposed for unit testing (#45).
   * P1-MIG-02: Never infers AI_READY from qcStatus alone when stage artifacts are missing.
   */
  public static backfillSnapRecord(
    snap: SnapMaster,
    observations: RawObservation[] = [],
    tacticalAnalyses: TacticalAnalysis[] = [],
    qcReviews: QCReview[] = []
  ): { updatedSnap: SnapMaster; changed: boolean; semanticWarnings: string[] } {
    let changed = false;
    const next: SnapMaster = { ...snap };

    if (typeof next.evidenceVersion !== 'number' || next.evidenceVersion < 1) {
      next.evidenceVersion = 1;
      changed = true;
    }

    const hasFrames = Array.isArray(next.extractedFrames) && next.extractedFrames.length > 0;
    const hasSubClip = Boolean(next.snapClipGcsUri || next.snapClipObjectPath);

    const existingRunId =
      next.currentAnalysisRunId && !next.currentAnalysisRunId.startsWith('RUN-V622-')
        ? next.currentAnalysisRunId
        : null;

    const hasModernTaggerObs = Boolean(
      existingRunId &&
        observations.some(
          (o) =>
            o.source === 'AI_FILM_TAGGER' &&
            o.analysisRunId === existingRunId &&
            (o.evidenceVersion || 1) === next.evidenceVersion
        )
    );
    const hasModernTactical = Boolean(
      existingRunId &&
        tacticalAnalyses.some(
          (t) =>
            t.source === 'AI_TACTICAL_ANALYST' &&
            t.analysisRunId === existingRunId &&
            (t.evidenceVersion || 1) === next.evidenceVersion &&
            Array.isArray(t.supportingObservationIds) &&
            t.supportingObservationIds.length > 0
        )
    );
    const hasModernQc = Boolean(
      existingRunId &&
        qcReviews.some(
          (q) =>
            q.source === 'AI_QC_VALIDATOR' &&
            q.analysisRunId === existingRunId &&
            Boolean(q.upstreamAnalysisId) &&
            (q.evidenceVersion || 1) === next.evidenceVersion
        )
    );
    const allFourModernStagesVerified =
      hasFrames && hasSubClip && hasModernTaggerObs && hasModernTactical && hasModernQc;

    const hasLegacyArtifacts =
      !allFourModernStagesVerified &&
      (observations.length > 0 || tacticalAnalyses.length > 0 || qcReviews.length > 0);

    if (!next.mediaProcessingStatus) {
      next.mediaProcessingStatus =
        hasFrames && hasSubClip
          ? 'MEDIA_READY'
          : next.frameExtractionStatus === 'FAILED'
          ? 'MEDIA_PROCESSING_FAILED'
          : 'UPLOADED';
      changed = true;
    }

    // P1-MIG-02 & P0-03: Only mark AI_READY if all 4 modern stage artifacts actually exist with genuine analysisRunId
    if (
      !next.aiAnalysisStatus ||
      (next.aiAnalysisStatus === 'AI_READY' && !allFourModernStagesVerified)
    ) {
      const targetAiStatus = allFourModernStagesVerified ? 'AI_READY' : 'AI_PENDING';
      if (next.aiAnalysisStatus !== targetAiStatus) {
        next.aiAnalysisStatus = targetAiStatus;
        changed = true;
      }
    }

    if (allFourModernStagesVerified) {
      if (
        !next.auditVerified ||
        next.auditCompletionSource !== 'AI_PIPELINE_AUDITED' ||
        next.legacyEvidenceUnverified !== false
      ) {
        next.auditVerified = true;
        next.legacyEvidenceUnverified = false;
        next.auditCompletionSource = 'AI_PIPELINE_AUDITED';
        changed = true;
      }
    } else {
      // P0-03 & v7.0.0 Item 3: Never invent synthetic RUN-V622-* or mark legacy records without genuine analysisRunId as AI_PIPELINE_AUDITED
      if (next.currentAnalysisRunId && next.currentAnalysisRunId.startsWith('RUN-V622-')) {
        next.currentAnalysisRunId = null;
        changed = true;
      }
      const isCoachManual = Boolean(
        next.lastModifiedBy && !next.lastModifiedBy.toUpperCase().includes('AI')
      );
      const targetSource = isCoachManual
        ? 'COACH_VALIDATED_MANUAL'
        : hasLegacyArtifacts
        ? 'LEGACY_UNVERIFIED'
        : 'INCOMPLETE';
      const targetLegacyFlag = targetSource === 'LEGACY_UNVERIFIED';
      if (
        next.auditVerified !== false ||
        next.auditCompletionSource !== targetSource ||
        next.legacyEvidenceUnverified !== targetLegacyFlag
      ) {
        next.auditVerified = false;
        next.legacyEvidenceUnverified = targetLegacyFlag;
        next.auditCompletionSource = targetSource;
        changed = true;
      }
    }

    if (Array.isArray(next.extractedFrames)) {
      const upgradedFrames = next.extractedFrames.map((f) => {
        if (
          f.requestedRelativeOffset === undefined ||
          f.actualTimestamp === undefined ||
          f.clamped === undefined ||
          f.phaseLabel === undefined ||
          f.evidenceVersion !== next.evidenceVersion
        ) {
          changed = true;
          const expectedTs = Number((next.snapMomentSeconds + f.offsetFromSnapSeconds).toFixed(3));
          const isClamped = Math.abs(f.timestampSeconds - expectedTs) > 0.005;
          return {
            ...f,
            requestedRelativeOffset: f.offsetFromSnapSeconds,
            actualTimestamp: f.timestampSeconds,
            clamped: isClamped,
            phaseLabel: f.phase,
            evidenceVersion: next.evidenceVersion
          };
        }
        return f;
      });
      next.extractedFrames = upgradedFrames;
    }

    if (!next.classificationEvidence || Object.keys(next.classificationEvidence).length < 15) {
      const map = buildClassificationEvidenceMap(
        next,
        'LEGACY_UNVERIFIED',
        next.classificationEvidence
      );
      next.classificationEvidence = map;
      changed = true;
    }

    const sem = SemanticValidator.validateSnapClassifications(next, next.classificationEvidence);
    if (sem.warnings.length > 0) {
      Object.assign(next, sem.normalizedUpdates);
      if (sem.adjustedEvidence) {
        next.classificationEvidence = sem.adjustedEvidence;
      }
      changed = true;
    }

    return {
      updatedSnap: next,
      changed,
      semanticWarnings: sem.warnings
    };
  }

  /**
   * Runs schema migration & counter reconciliation across all documents in Firestore (or for a specific ownerId).
   * P1-MIG-01: Defaults to dryRun = true unless explicitly passed dryRun: false.
   */
  public static async runFirestoreMigration(options: {
    ownerId?: string;
    dryRun?: boolean;
  } = {}): Promise<MigrationReport> {
    const dryRun = options.dryRun ?? true;
    const db = GCPConfig.getFirestore();

    const report: MigrationReport = {
      dryRun,
      executedAt: new Date().toISOString(),
      gamesInspected: 0,
      gamesUpdated: 0,
      clipsInspected: 0,
      clipsUpdated: 0,
      snapsInspected: 0,
      snapsUpdated: 0,
      semanticWarningsFound: [],
      gameCountReconciliations: []
    };

    // 1. Fetch games
    let gamesQuery: FirebaseFirestore.Query = db.collection('games');
    if (options.ownerId) {
      gamesQuery = gamesQuery.where('ownerId', '==', options.ownerId);
    }
    const gamesSnap = await gamesQuery.get();
    const games = gamesSnap.docs.map((d) => d.data() as GameRecord);
    report.gamesInspected = games.length;

    // 2. Fetch clips
    let clipsQuery: FirebaseFirestore.Query = db.collection('clips');
    if (options.ownerId) {
      clipsQuery = clipsQuery.where('ownerId', '==', options.ownerId);
    }
    const clipsSnap = await clipsQuery.get();
    const clips = clipsSnap.docs.map((d) => d.data() as ClipRecord);
    report.clipsInspected = clips.length;

    for (const clip of clips) {
      let clipChanged = false;
      const nextClip: ClipRecord = { ...clip };
      if (!nextClip.mediaProcessingStatus) {
        if (nextClip.analysisStatus === 'READY' || nextClip.analysisStatus === 'COMPLETE') {
          nextClip.mediaProcessingStatus = 'MEDIA_READY';
        } else if (nextClip.analysisStatus === 'FAILED') {
          nextClip.mediaProcessingStatus = 'MEDIA_PROCESSING_FAILED';
        } else {
          nextClip.mediaProcessingStatus = 'UPLOADED';
        }
        clipChanged = true;
      }
      if (clipChanged) {
        report.clipsUpdated++;
        if (!dryRun) {
          await db.collection('clips').doc(clip.clipId).set(nextClip, { merge: true });
        }
      }
    }

    // 3. Fetch snaps, observations, tacticalAnalyses, and qcReviews
    let snapsQuery: FirebaseFirestore.Query = db.collection('snaps');
    if (options.ownerId) {
      snapsQuery = snapsQuery.where('ownerId', '==', options.ownerId);
    }
    const snapsSnap = await snapsQuery.get();
    const snaps = snapsSnap.docs.map((d) => d.data() as SnapMaster);
    report.snapsInspected = snaps.length;

    let obsQuery: FirebaseFirestore.Query = db.collection('observations');
    let tacQuery: FirebaseFirestore.Query = db.collection('tacticalAnalyses');
    let qcQuery: FirebaseFirestore.Query = db.collection('qcReviews');
    if (options.ownerId) {
      obsQuery = obsQuery.where('ownerId', '==', options.ownerId);
      tacQuery = tacQuery.where('ownerId', '==', options.ownerId);
      qcQuery = qcQuery.where('ownerId', '==', options.ownerId);
    }
    const [obsSnap, tacSnap, qcSnap] = await Promise.all([
      obsQuery.get(),
      tacQuery.get(),
      qcQuery.get()
    ]);

    const allObs = obsSnap.docs.map((d) => d.data() as RawObservation);
    const allTac = tacSnap.docs.map((d) => d.data() as TacticalAnalysis);
    const allQc = qcSnap.docs.map((d) => d.data() as QCReview);

    const obsBySnap = new Map<string, RawObservation[]>();
    for (const o of allObs) {
      const arr = obsBySnap.get(o.snapId) || [];
      arr.push(o);
      obsBySnap.set(o.snapId, arr);
    }
    const tacBySnap = new Map<string, TacticalAnalysis[]>();
    for (const t of allTac) {
      const arr = tacBySnap.get(t.snapId) || [];
      arr.push(t);
      tacBySnap.set(t.snapId, arr);
    }
    const qcBySnap = new Map<string, QCReview[]>();
    for (const q of allQc) {
      const arr = qcBySnap.get(q.snapId) || [];
      arr.push(q);
      qcBySnap.set(q.snapId, arr);
    }

    // 3b. Deduplicate snaps created for the exact same clipId + snapMomentSeconds
    const snapsByClipKey = new Map<string, SnapMaster[]>();
    for (const s of snaps) {
      if (!s.clipId) continue;
      const key = `${s.gameId}::${s.clipId}::${s.snapMomentSeconds ?? 0}`;
      const list = snapsByClipKey.get(key) || [];
      list.push(s);
      snapsByClipKey.set(key, list);
    }

    const duplicateSnapIdsToRemove = new Set<string>();
    for (const [, group] of snapsByClipKey.entries()) {
      if (group.length > 1) {
        group.sort((a, b) => {
          const score = (x: SnapMaster) =>
            (x.qcStatus === 'VALIDATED' ? 100 : x.qcStatus !== 'UPLOADED' ? 50 : 0) +
            (x.snapId === `SNAP-${x.clipId}` ? 10 : 0) +
            (Array.isArray(x.extractedFrames) ? x.extractedFrames.length : 0);
          return score(b) - score(a);
        });
        for (let i = 1; i < group.length; i++) {
          duplicateSnapIdsToRemove.add(group[i].snapId);
        }
      }
    }

    const updatedSnapsList: SnapMaster[] = [];
    for (const snap of snaps) {
      if (duplicateSnapIdsToRemove.has(snap.snapId)) {
        if (!dryRun) {
          // P1-MIG-03: Cascade delete orphaned child artifacts when removing duplicate snaps
          await FirestoreRepository.deleteSnapChildArtifacts(
            snap.ownerId || options.ownerId || '',
            snap.snapId
          );
          await db.collection('snaps').doc(snap.snapId).delete();
        }
        continue;
      }

      const snapObs = obsBySnap.get(snap.snapId) || [];
      const snapTac = tacBySnap.get(snap.snapId) || [];
      const snapQc = qcBySnap.get(snap.snapId) || [];

      const { updatedSnap, changed, semanticWarnings } = this.backfillSnapRecord(
        snap,
        snapObs,
        snapTac,
        snapQc
      );
      updatedSnapsList.push(updatedSnap);

      if (semanticWarnings.length > 0) {
        report.semanticWarningsFound.push({
          snapId: snap.snapId,
          warnings: semanticWarnings
        });
      }

      if (changed) {
        report.snapsUpdated++;
        if (!dryRun) {
          await db.collection('snaps').doc(snap.snapId).set(updatedSnap, { merge: true });
        }
      }
    }

    // 4. Reconcile GameRecord counters
    for (const game of games) {
      const gameClips = clips.filter((c) => c.gameId === game.gameId && c.ownerId === game.ownerId);
      const gameSnaps = updatedSnapsList.filter(
        (s) => s.gameId === game.gameId && s.ownerId === game.ownerId
      );
      const computed = FirestoreRepository.calculateGameCountsFromRecords(gameClips, gameSnaps);

      const before = {
        totalClips: game.totalClips || 0,
        totalSnaps: game.totalSnaps || 0,
        validatedSnaps: game.validatedSnaps || 0,
        pendingQCSnaps: game.pendingQCSnaps || 0
      };

      const drifted =
        before.totalClips !== computed.totalClips ||
        before.totalSnaps !== computed.totalSnaps ||
        before.validatedSnaps !== computed.validatedSnaps ||
        before.pendingQCSnaps !== computed.pendingQCSnaps;

      if (drifted) {
        report.gamesUpdated++;
        report.gameCountReconciliations.push({
          gameId: game.gameId,
          before,
          after: computed
        });
        if (!dryRun) {
          await db.collection('games').doc(game.gameId).set(computed, { merge: true });
        }
      }
    }

    return report;
  }
}
