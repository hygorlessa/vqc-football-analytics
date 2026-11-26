import crypto from 'crypto';
import { GCPConfig } from '../config/gcpConfig';
import { VQC_CARBON_MODEL, VQC_FLAGSHIP_MODEL, VQC_HYDROGEN_MODEL, VQC_PREVIOUS_FLAGSHIP_MODEL } from '../config/flagshipModelPricing';
import { LEGACY_FAST_AND_VIDEO_MODELS, VQC_FAST_MODEL, VQC_VIDEO_MODEL } from './engineConfig';
import { isSafeOpponentId } from './opponentId';
import {
  GameRecord,
  OpponentRecord,
  SnapMaster,
  RawObservation,
  TacticalAnalysis,
  QCReview,
  RevisionLogEntry,
  PlayerProfile,
  STSnapRecord,
  EngineConfig,
  RuleLibraryEntry,
  TendencyRecord,
  VulnerabilityRecord,
  ClipRecord,
  AnalysisRunRecord,
  createUnanalyzedSnap,
  buildClassificationEvidenceMap,
  mapSnapFieldToDimensionKey,
  AIExecutionLineage,
  GameAuditJob,
  TERMINAL_AUDITED_STATUSES,
  isFailedSnapRecord,
  isInconsistentSnapRecord,
  isTerminalAuditedSnapRecord,
  isPendingAuditSnapRecord,
  Team,
  TeamMembership,
  TeamInvitation,
  TeamOwnershipTransfer,
  TeamStaffRole,
  TeamPlaybook,
  PlaybookCall,
  FormationCounterRule,
  FormationCounterCard,
  ScoutPacket
} from '../types/football';
import { sortCalendar, type CalendarGame } from '../calendar/calendarGame';
import { DEFAULT_ENGINE_CONFIG } from './engineConfig';
import { INITIAL_RULE_LIBRARY } from './ruleLibrarySeed';
import { TendencyEngine } from '../analytics/tendencyEngine';
import {deriveOptionalSnapSituation,type OptionalDownDistanceCoachInput} from '../football/optionalSnapSituationP7G1016';
import type {CoachFieldLayout,CoachFieldLayoutInput} from '../football/coachFieldLayout';
import { VulnerabilityEngine } from '../analytics/vulnerabilityEngine';
import { StorageCleanupService } from '../services/storageCleanupService';
import type { CoachFormationReference } from '../analytics/coachFormationReference';
import {assessFormationOntologySubmission,type StoredFormationOntologyAnnotation} from '../football/formationOntologySubmissionP7G104';
import {assessDevelopmentPartitionAttestation} from '../football/formationDatasetGateP7G106Audit';
import {loadAndEvaluateDevelopmentCohortP7G1044} from '../football/scoutDevelopmentFirestoreReadP7G1044';
import {inspectScoutDevelopmentReadinessP7G1045} from '../football/scoutDevelopmentReadinessP7G1045';
import type { CoachTacticalReference } from '../analytics/tacticalSchemeBenchmark';
import type { SingleFrameBenchmarkRecord } from '../analytics/singleFrameBenchmark';
import {validateLeaseOwner,type SnapLeaseFence} from '../football/snapLeaseFenceP7G1021';
import {findConflictingSnapFields,pickSnapAtomicPatch} from '../football/snapAtomicPatchP7G1022';
import {prepareAtomicAuditStageWrites,type AuditStageArtifactBundle} from '../football/atomicAuditStageP7G1023';
import {planCoachRevisionRecords} from '../football/coachRevisionAtomicP7G1024';
import type { FormationTemplate, PlayDiagram, PlayInstall } from '../playbooks/playDiagram';
import { CAMERA_ANGLE_FILM_MAP } from '../analytics/filmIngestContext';
import { DEFAULT_COST_SETTINGS, VQC_STARTER_FINANCIAL_PROFILE, type AiUsageEvent, type StoredCostSettings, type CostSettingsInput } from '../analytics/costIntelligence';

export class FirestoreRepository {
  private static get db() {
    return GCPConfig.getFirestore();
  }

  private static snapCreationLocks = new Map<string, Promise<{ snap: SnapMaster; created: boolean }>>();

  /**
   * Verifies that writing to collection/docId will never overwrite a document owned by another tenant (P0-INT-06).
   */
  private static async assertCanWriteDoc(
    collection: string,
    docId: string,
    ownerId: string
  ): Promise<void> {
    const existing = await this.db.collection(collection).doc(docId).get();
    if (existing.exists) {
      const data = existing.data() as { ownerId?: string } | undefined;
      if (!data || data.ownerId !== ownerId) {
        const err: any = new Error(
          `Cross-tenant document ID collision prevented for ${collection}/${docId}`
        );
        err.httpStatus = 403;
        throw err;
      }
    }
  }

  // ---------------- GAMES ----------------
  public static async getGames(ownerId: string): Promise<GameRecord[]> {
    const snap = await this.db
      .collection('games')
      .where('ownerId', '==', ownerId)
      .get();
    const games = snap.docs.map((d) => d.data() as GameRecord);
    return games.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  public static async getGameById(ownerId: string, gameId: string): Promise<GameRecord | null> {
    const doc = await this.db.collection('games').doc(gameId).get();
    if (!doc.exists) return null;
    const data = doc.data() as GameRecord | undefined;
    if (!data || data.ownerId !== ownerId) return null;
    return data;
  }

  public static async createGame(ownerId: string, game: GameRecord): Promise<GameRecord> {
    const gameId = game.gameId || `GAME-${crypto.randomUUID()}`;
    await this.assertCanWriteDoc('games', gameId, ownerId);
    const record: GameRecord = {
      ...game,
      gameId,
      ownerId,
      teamId: game.teamId || `team_${ownerId}`,
      totalClips: 0,
      mappedClips: 0,
      unmappedClips: 0,
      unmappedClipIds: [],
      totalSnaps: 0,
      auditedSnaps: 0,
      validatedSnaps: 0,
      reclassifiedSnaps: 0,
      limitedSnaps: 0,
      contestedSnaps: 0,
      excludedSnaps: 0,
      manualOverrideSnaps: 0,
      attentionSnaps: 0,
      pendingQCSnaps: 0,
      failedSnaps: 0,
      inconsistentSnaps: 0,
      fullyVerified: false,
      createdAt: game.createdAt || new Date().toISOString()
    };
    await this.db.collection('games').doc(record.gameId).set(record);
    return record;
  }

  public static async updateGame(
    ownerId: string,
    gameId: string,
    updates: Partial<GameRecord>
  ): Promise<GameRecord | null> {
    const existing = await this.getGameById(ownerId, gameId);
    if (!existing) return null;
    const updated: GameRecord = { ...existing, ...updates, gameId, ownerId };
    await this.db.collection('games').doc(gameId).set(updated, { merge: true });
    return updated;
  }

  /**
   * Pure deterministic counter calculation given actual clip and snap documents.
   * Separates terminal audit completion (auditedSnaps) from full-weight VALIDATED status (validatedSnaps).
   * Enforces exact partition: auditedSnaps + failedSnaps + pendingQCSnaps === totalSnaps.
   */
  public static calculateGameCountsFromRecords(
    clips: ClipRecord[],
    snaps: SnapMaster[]
  ): {
    totalClips: number;
    mappedClips: number;
    unmappedClips: number;
    unmappedClipIds: string[];
    totalSnaps: number;
    auditedSnaps: number;
    validatedSnaps: number;
    reclassifiedSnaps: number;
    limitedSnaps: number;
    contestedSnaps: number;
    excludedSnaps: number;
    manualOverrideSnaps: number;
    attentionSnaps: number;
    pendingQCSnaps: number;
    failedSnaps: number;
    inconsistentSnaps: number;
    fullyVerified: boolean;
  } {
    const activeClips = clips.filter((c) => c.uploadStatus !== 'FAILED');
    const snapClipIds = new Set(snaps.map((s) => s.clipId).filter(Boolean));
    const unmappedClipIds = activeClips
      .filter((c) => !snapClipIds.has(c.clipId))
      .map((c) => c.clipId);
    const mappedClips = activeClips.length - unmappedClipIds.length;

    const auditedSnapsList = snaps.filter((s) => isTerminalAuditedSnapRecord(s));
    const auditedSnaps = auditedSnapsList.length;

    const validatedSnaps = auditedSnapsList.filter(
      (s) => s.qcStatus === 'VALIDATED' || s.qcStatus === 'RECLASSIFIED'
    ).length;
    const reclassifiedSnaps = auditedSnapsList.filter(
      (s) => s.qcStatus === 'RECLASSIFIED'
    ).length;
    const limitedSnaps = auditedSnapsList.filter((s) => s.qcStatus === 'LIMITED').length;
    const contestedSnaps = auditedSnapsList.filter((s) => s.qcStatus === 'CONTESTED').length;
    const excludedSnaps = auditedSnapsList.filter((s) => s.qcStatus === 'EXCLUDED').length;

    const manualOverrideSnaps = snaps.filter(
      (s) => s.auditCompletionSource === 'COACH_VALIDATED_MANUAL' && !isFailedSnapRecord(s)
    ).length;
    const attentionSnaps = contestedSnaps + limitedSnaps;

    const failedSnaps = snaps.filter((s) => isFailedSnapRecord(s)).length;
    const inconsistentSnaps = snaps.filter((s) => isInconsistentSnapRecord(s)).length;
    const pendingQCSnaps = snaps.filter((s) => isPendingAuditSnapRecord(s)).length;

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
      fullyVerified
    };
  }

  /**
   * Authoritative single owner of GameRecord counters.
   * Recomputes totalClips, totalSnaps, auditedSnaps, validatedSnaps, and pendingQCSnaps directly from Firestore documents.
   */
  public static async recomputeGameCounts(ownerId: string, gameId: string): Promise<GameRecord | null> {
    const game = await this.getGameById(ownerId, gameId);
    if (!game) return null;

    const [clips, snaps] = await Promise.all([
      this.getClips(ownerId, gameId),
      this.getSnaps(ownerId, gameId)
    ]);

    const counts = this.calculateGameCountsFromRecords(clips, snaps);
    return this.updateGame(ownerId, gameId, counts);
  }

  /**
   * Repairs and reconciles counters across all games owned by a user.
   */
  public static async recomputeAllGameCounts(ownerId: string): Promise<GameRecord[]> {
    const games = await this.getGames(ownerId);
    const results: GameRecord[] = [];
    for (const g of games) {
      const updated = await this.recomputeGameCounts(ownerId, g.gameId);
      if (updated) results.push(updated);
    }
    return results;
  }

  // ---------------- GAME AUDIT JOBS & TRANSACTIONAL GAME LOCK (v6.2.2) ----------------
  public static async createGameAuditJob(ownerId: string, job: GameAuditJob): Promise<GameAuditJob> {
    await this.assertCanWriteDoc('gameAuditJobs', job.jobId, ownerId);
    const record: GameAuditJob = { ...job, ownerId };
    await this.db.collection('gameAuditJobs').doc(record.jobId).set(record);
    return record;
  }

  /**
   * Authoritative Firestore transaction ensuring at most ONE active RUNNING audit job per ownerId + gameId.
   * Lock document ID is scoped by ownerId (`LOCK_${ownerId}_${gameId}`) to prevent cross-tenant contention (P1-09).
   */
  public static async acquireOrCreateGameAuditJob(
    ownerId: string,
    gameId: string,
    requestedJobId: string | undefined,
    buildNewJob: () => GameAuditJob
  ): Promise<{ job: GameAuditJob; reusedExisting: boolean }> {
    const lockDocId = `LOCK_${ownerId}_${gameId}`;
    const lockRef = this.db.collection('gameAuditJobs').doc(lockDocId);
    const JOB_LEASE_TTL_MS = 20 * 60 * 1000; // 20 minutes

    if (requestedJobId) {
      const existingById = await this.getGameAuditJob(ownerId, requestedJobId);
      if (existingById) {
        return { job: existingById, reusedExisting: true };
      }
    }

    return this.db.runTransaction(async (tx) => {
      const lockDoc = await tx.get(lockRef);
      const nowMs = Date.now();

      if (lockDoc.exists) {
        const lockData = lockDoc.data() as {
          ownerId?: string;
          activeJobId?: string;
          expiresAt?: string;
        };
        if (
          lockData.ownerId === ownerId &&
          lockData.activeJobId &&
          lockData.expiresAt &&
          new Date(lockData.expiresAt).getTime() > nowMs
        ) {
          const activeJobRef = this.db.collection('gameAuditJobs').doc(lockData.activeJobId);
          const activeJobSnap = await tx.get(activeJobRef);
          if (activeJobSnap.exists) {
            const activeJob = activeJobSnap.data() as GameAuditJob;
            if (activeJob.ownerId === ownerId && activeJob.status === 'RUNNING') {
              return { job: activeJob, reusedExisting: true };
            }
          }
        }
      }

      const newJob = { ...buildNewJob(), ownerId };
      const newJobRef = this.db.collection('gameAuditJobs').doc(newJob.jobId);
      // The job id can come from the client (resume by id). A new job must never take over a document of another owner,
      // including another owner's LOCK_ document: the same check createGameAuditJob makes through assertCanWriteDoc.
      const targetDoc = await tx.get(newJobRef);
      if (targetDoc.exists && (targetDoc.data() as { ownerId?: string }).ownerId !== ownerId) {
        throw Object.assign(
          new Error(`Cross-tenant document ID collision prevented for gameAuditJobs/${newJob.jobId}`),
          { httpStatus: 403 }
        );
      }
      tx.set(newJobRef, newJob);

      if (newJob.status === 'RUNNING') {
        tx.set(lockRef, {
          jobId: lockDocId,
          gameId,
          ownerId,
          activeJobId: newJob.jobId,
          mode: newJob.mode,
          status: 'RUNNING',
          startedAt: newJob.startedAt,
          updatedAt: new Date(nowMs).toISOString(),
          expiresAt: new Date(nowMs + JOB_LEASE_TTL_MS).toISOString()
        });
      }

      return { job: newJob, reusedExisting: false };
    });
  }

  public static async updateGameAuditJob(
    ownerId: string,
    jobId: string,
    updates: Partial<GameAuditJob>
  ): Promise<GameAuditJob | null> {
    const docRef = this.db.collection('gameAuditJobs').doc(jobId);
    const snap = await docRef.get();
    if (!snap.exists) return null;
    const existing = snap.data() as GameAuditJob | undefined;
    if (!existing || existing.ownerId !== ownerId) return null;
    const nowIso = new Date().toISOString();
    const updated: GameAuditJob = {
      ...existing,
      ...updates,
      jobId,
      ownerId,
      updatedAt: nowIso
    };
    await docRef.set(updated, { merge: true });

    const lockDocId = `LOCK_${ownerId}_${existing.gameId}`;
    const lockRef = this.db.collection('gameAuditJobs').doc(lockDocId);
    if (updated.status === 'RUNNING') {
      await lockRef.set(
        {
          ownerId,
          gameId: existing.gameId,
          activeJobId: jobId,
          updatedAt: nowIso,
          expiresAt: new Date(Date.now() + 20 * 60 * 1000).toISOString()
        },
        { merge: true }
      );
    } else {
      await lockRef.set(
        {
          ownerId,
          gameId: existing.gameId,
          activeJobId: null,
          status: updated.status,
          updatedAt: nowIso
        },
        { merge: true }
      );
    }

    return updated;
  }

  public static async getGameAuditJob(ownerId: string, jobId: string): Promise<GameAuditJob | null> {
    if (jobId.startsWith('LOCK_')) return null;
    const snap = await this.db.collection('gameAuditJobs').doc(jobId).get();
    if (!snap.exists) return null;
    const data = snap.data() as GameAuditJob | undefined;
    if (!data || data.ownerId !== ownerId) return null;
    return data;
  }

  public static async getLatestGameAuditJobForGame(
    ownerId: string,
    gameId: string
  ): Promise<GameAuditJob | null> {
    const snap = await this.db
      .collection('gameAuditJobs')
      .where('ownerId', '==', ownerId)
      .where('gameId', '==', gameId)
      .get();
    if (snap.empty) return null;
    const jobs = snap.docs
      .map((d) => d.data() as GameAuditJob)
      .filter((j) => j.jobId && !j.jobId.startsWith('LOCK_'));
    if (jobs.length === 0) return null;
    jobs.sort((a, b) => (b.startedAt || '').localeCompare(a.startedAt || ''));
    return jobs[0];
  }

  // ---------------- OPPONENTS ----------------
  public static async getOpponents(ownerId: string): Promise<OpponentRecord[]> {
    const snap = await this.db
      .collection('opponents')
      .where('ownerId', '==', ownerId)
      .get();
    return snap.docs.map((d) => d.data() as OpponentRecord);
  }

  public static async createOpponent(ownerId: string, opp: OpponentRecord): Promise<OpponentRecord> {
    const opponentId = opp.opponentId || `OPP-${crypto.randomUUID()}`;
    if (!isSafeOpponentId(opponentId)) {
      throw Object.assign(new Error('Invalid opponentId'), { httpStatus: 400 });
    }
    await this.assertCanWriteDoc('opponents', opponentId, ownerId);
    const record: OpponentRecord = {
      ...opp,
      opponentId,
      ownerId,
      teamId: opp.teamId || `team_${ownerId}`
    };
    await this.db.collection('opponents').doc(record.opponentId).set(record);
    return record;
  }

  // ---------------- TEAM CALENDAR (typed schedule, separate from film Games) ----------------
  public static async getCalendarGames(ownerId: string): Promise<CalendarGame[]> {
    const snap = await this.db.collection('calendarGames').where('ownerId', '==', ownerId).get();
    return sortCalendar(snap.docs.map((d) => d.data() as CalendarGame));
  }

  public static async getCalendarGame(ownerId: string, id: string): Promise<CalendarGame | null> {
    const doc = await this.db.collection('calendarGames').doc(id).get();
    if (!doc.exists) return null;
    const data = doc.data() as CalendarGame | undefined;
    return data && data.ownerId === ownerId ? data : null;
  }

  public static async createCalendarGame(ownerId: string, game: CalendarGame): Promise<CalendarGame> {
    await this.assertCanWriteDoc('calendarGames', game.calendarGameId, ownerId);
    const record: CalendarGame = { ...game, ownerId, teamId: game.teamId || `team_${ownerId}` };
    await this.db.collection('calendarGames').doc(record.calendarGameId).set(record);
    return record;
  }

  /** `updated` is the full merged record (the route merges and validates it); a full set lets cleared fields disappear. */
  public static async replaceCalendarGame(ownerId: string, updated: CalendarGame): Promise<CalendarGame | null> {
    const existing = await this.getCalendarGame(ownerId, updated.calendarGameId);
    if (!existing) return null;
    const record: CalendarGame = { ...updated, ownerId, calendarGameId: existing.calendarGameId, createdAt: existing.createdAt };
    await this.db.collection('calendarGames').doc(record.calendarGameId).set(record);
    return record;
  }

  public static async deleteCalendarGame(ownerId: string, id: string): Promise<boolean> {
    const existing = await this.getCalendarGame(ownerId, id);
    if (!existing) return false;
    await this.db.collection('calendarGames').doc(id).delete();
    return true;
  }

  // ---------------- CLIPS ----------------
  public static async getClips(ownerId: string, gameId?: string): Promise<ClipRecord[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection('clips')
      .where('ownerId', '==', ownerId);
    if (gameId) {
      query = query.where('gameId', '==', gameId);
    }
    const snap = await query.get();
    const clips = snap.docs.map((d) => d.data() as ClipRecord);
    return clips.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }

  public static async getClipById(ownerId: string, clipId: string): Promise<ClipRecord | null> {
    const doc = await this.db.collection('clips').doc(clipId).get();
    if (!doc.exists) return null;
    const data = doc.data() as ClipRecord | undefined;
    if (!data || data.ownerId !== ownerId) return null;
    return data;
  }

  public static async getClipWithAccessCheck(
    ownerId: string,
    clipId: string
  ): Promise<{ status: 'FOUND'; clip: ClipRecord } | { status: 'FORBIDDEN' } | { status: 'NOT_FOUND' }> {
    const doc = await this.db.collection('clips').doc(clipId).get();
    if (!doc.exists) return { status: 'NOT_FOUND' };
    const data = doc.data() as ClipRecord | undefined;
    if (!data) return { status: 'NOT_FOUND' };
    if (data.ownerId !== ownerId) return { status: 'FORBIDDEN' };
    return { status: 'FOUND', clip: data };
  }

  public static async createClip(ownerId: string, clip: ClipRecord): Promise<ClipRecord> {
    await this.assertCanWriteDoc('clips', clip.clipId, ownerId);
    const record: ClipRecord = {
      ...clip,
      ownerId,
      teamId: clip.teamId || `team_${ownerId}`
    };
    await this.db.collection('clips').doc(record.clipId).set(record);
    await this.recomputeGameCounts(ownerId, record.gameId);
    return record;
  }

  public static async updateClip(
    ownerId: string,
    clipId: string,
    updates: Partial<ClipRecord>
  ): Promise<ClipRecord | null> {
    const existing = await this.getClipById(ownerId, clipId);
    if (!existing) return null;
    const updated: ClipRecord = {
      ...existing,
      ...updates,
      clipId,
      ownerId,
      updatedAt: new Date().toISOString()
    };
    await this.db.collection('clips').doc(clipId).set(updated, { merge: true });
    if (updates.uploadStatus && updates.uploadStatus !== existing.uploadStatus) {
      await this.recomputeGameCounts(ownerId, existing.gameId);
    }
    return updated;
  }

  public static async deleteClip(ownerId: string, clipId: string): Promise<boolean> {
    const existing = await this.getClipById(ownerId, clipId);
    if (!existing) return false;

    // Cascade delete any snaps associated with this clip and their child artifacts (P1-06)
    const gameSnaps = await this.getSnaps(ownerId, existing.gameId);
    const linkedSnaps = gameSnaps.filter((s) => s.clipId === clipId);
    for (const linkedSnap of linkedSnaps) {
      await this.deleteSnap(ownerId, linkedSnap.snapId);
    }

    await StorageCleanupService.deleteClipArtifacts(existing);
    await this.db.collection('clips').doc(clipId).delete();
    await this.recomputeGameCounts(ownerId, existing.gameId);
    return true;
  }

  /**
   * Deletes a whole game (a "Film Room") with everything that belongs to it: its clips, their snaps and every snap's
   * artifacts and media files, the audit jobs and the audit lock. Scoped to the owner. The game document goes LAST, so a failure
   * half-way leaves the game visible and the delete can simply be repeated. Returns how many clips and snaps it held, or null when
   * the game does not exist for this owner.
   */
  public static async deleteGame(ownerId: string, gameId: string): Promise<{ clips: number; snaps: number } | null> {
    const game = await this.getGameById(ownerId, gameId);
    if (!game) return null;

    const [clips, snapsBefore] = await Promise.all([this.getClips(ownerId, gameId), this.getSnaps(ownerId, gameId)]);
    for (const clip of clips) {
      await this.deleteClip(ownerId, clip.clipId); // also removes the snaps linked to the clip
    }
    for (const snap of await this.getSnaps(ownerId, gameId)) {
      await this.deleteSnap(ownerId, snap.snapId); // snaps that had no clip
    }

    const jobs = await this.db.collection('gameAuditJobs').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get();
    const batch = this.db.batch();
    jobs.docs.forEach((d) => batch.delete(d.ref));
    const lockRef = this.db.collection('gameAuditJobs').doc(`LOCK_${ownerId}_${gameId}`);
    const lock = await lockRef.get();
    if (lock.exists && (lock.data() as { ownerId?: string }).ownerId === ownerId) batch.delete(lockRef);
    batch.delete(this.db.collection('games').doc(gameId));
    await batch.commit();
    return { clips: clips.length, snaps: snapsBefore.length };
  }

  // ---------------- SNAPS ----------------
  public static async getSnaps(ownerId: string, gameId?: string): Promise<SnapMaster[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection('snaps')
      .where('ownerId', '==', ownerId);
    if (gameId) {
      query = query.where('gameId', '==', gameId);
    }
    const snap = await query.get();
    const list = snap.docs.map((d) => d.data() as SnapMaster);
    return list.sort((a, b) => (a.snapId || '').localeCompare(b.snapId || ''));
  }

  public static async getSnapById(ownerId: string, snapId: string): Promise<SnapMaster | null> {
    const doc = await this.db.collection('snaps').doc(snapId).get();
    if (!doc.exists) return null;
    const data = doc.data() as SnapMaster | undefined;
    if (!data || data.ownerId !== ownerId) return null;
    return data;
  }

  public static async getSnapWithAccessCheck(
    ownerId: string,
    snapId: string
  ): Promise<{ status: 'FOUND'; snap: SnapMaster } | { status: 'FORBIDDEN' } | { status: 'NOT_FOUND' }> {
    const doc = await this.db.collection('snaps').doc(snapId).get();
    if (!doc.exists) return { status: 'NOT_FOUND' };
    const data = doc.data() as SnapMaster | undefined;
    if (!data) return { status: 'NOT_FOUND' };
    if (data.ownerId !== ownerId) return { status: 'FORBIDDEN' };
    return { status: 'FOUND', snap: data };
  }

  public static async createSnap(ownerId: string, snap: SnapMaster): Promise<SnapMaster> {
    await this.assertCanWriteDoc('snaps', snap.snapId, ownerId);
    const record: SnapMaster = {
      ...snap,
      ownerId,
      teamId: snap.teamId || `team_${ownerId}`,
      evidenceVersion:
        typeof snap.evidenceVersion === 'number' && snap.evidenceVersion >= 1
          ? snap.evidenceVersion
          : 1,
      currentAnalysisRunId: snap.currentAnalysisRunId ?? null,
      segmentationStatus: snap.segmentationStatus || 'UNCONFIRMED',
      snapMomentSource: snap.snapMomentSource || 'DEFAULT_ESTIMATE',
      mediaVerificationLevel: snap.mediaVerificationLevel || 'MEDIA_METADATA_VERIFIED',
      classificationEvidence:
        snap.classificationEvidence || buildClassificationEvidenceMap(snap, 'UNANALYZED'),
      createdAt: snap.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    await this.db.collection('snaps').doc(record.snapId).set(record);
    await this.recomputeGameCounts(ownerId, record.gameId);
    return record;
  }

  /**
   * Idempotent, cross-instance transaction-safe Snap creation for upload finalization.
   * Uses a deterministic snapId derived from clipId (`SNAP-${clip.clipId}`) inside a Firestore transaction,
   * while remaining backward-compatible if an existing snap in that game already maps to `clip.clipId`.
   */
  public static async ensureInitialSnapForClip(params: {
    ownerId: string;
    clip: ClipRecord;
    opponent: string;
    targetUnit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  }): Promise<{ snap: SnapMaster; created: boolean }> {
    const lockKey = `${params.ownerId}:${params.clip.clipId}`;
    const activeLock = this.snapCreationLocks.get(lockKey);
    if (activeLock) {
      return activeLock;
    }

    const task = (async () => {
      // 1. Check if any existing snap in this game already maps to clip.clipId (including legacy GAME-Sxxx IDs)
      const existingSnaps = await this.getSnaps(params.ownerId, params.clip.gameId);
      const found = existingSnaps.find((s) => s.clipId === params.clip.clipId);
      if (found) {
        return { snap: found, created: false };
      }

      // 2. Deterministic ID derived from clipId: eliminates cross-instance race on sequence numbers
      const candidateId = `SNAP-${params.clip.clipId}`;
      const docRef = this.db.collection('snaps').doc(candidateId);
      const playbackUrl = `/api/clips/${params.clip.clipId}/stream`;

      const unanalyzedSnap = createUnanalyzedSnap({
        snapId: candidateId,
        gameId: params.clip.gameId,
        clipId: params.clip.clipId,
        ownerId: params.ownerId,
        teamId: params.clip.teamId || `team_${params.ownerId}`,
        clipFile: params.clip.originalFilename,
        videoUrl: playbackUrl,
        opponent: params.opponent,
        targetUnit: params.targetUnit,
        clipStartSeconds: 0,
        snapMomentSeconds: 3.0,
        clipEndSeconds: 10.0,
        segmentationStatus: 'UNCONFIRMED',
        snapMomentSource: 'DEFAULT_ESTIMATE',
        ...(params.clip.filmIngestContext?{
          filmIngestContext:params.clip.filmIngestContext,
          filmAngle:CAMERA_ANGLE_FILM_MAP[params.clip.filmIngestContext.cameraAngle]
        }:{}),
        notes: `Direct Cloud Storage film clip: ${params.clip.originalFilename}`
      });

      const txResult = await this.db.runTransaction(async (tx) => {
        const snapDoc = await tx.get(docRef);
        if (snapDoc.exists) {
          const existingData = snapDoc.data() as SnapMaster;
          if (existingData.ownerId && existingData.ownerId !== params.ownerId) {
            throw new Error(`Cross-tenant snapId collision for ${candidateId}`);
          }
          return { snap: existingData, created: false };
        }
        tx.set(docRef, unanalyzedSnap);
        return { snap: unanalyzedSnap, created: true };
      });

      if (txResult.created) {
        await this.recomputeGameCounts(params.ownerId, params.clip.gameId);
      }
      return txResult;
    })();

    this.snapCreationLocks.set(lockKey, task);
    try {
      return await task;
    } finally {
      this.snapCreationLocks.delete(lockKey);
    }
  }

  /**
   * Coach-marked field layout (player positions on one extracted frame). Independent of AI/QC
   * evidence: never bumps evidenceVersion, never triggers inference. The transaction checks the
   * owner, the layout revision (stale tab -> CONFLICT), that the evidence the coach saw is still
   * current, and that the frame belongs to this snap.
   */
  public static async updateCoachFieldLayout(
    ownerId: string, snapId: string, input: CoachFieldLayoutInput
  ): Promise<{ status: 'UPDATED'; snap: SnapMaster } | { status: 'NOT_FOUND' } |
    { status: 'CONFLICT' } | { status: 'STALE_EVIDENCE' } | { status: 'FRAME_NOT_FOUND' } | { status: 'CANDIDATE_NOT_CURRENT' }> {
    const ref = this.db.collection('snaps').doc(snapId);
    return this.db.runTransaction(async tx => {
      const doc = await tx.get(ref);
      if (!doc.exists) return { status: 'NOT_FOUND' as const };
      const current = doc.data() as SnapMaster;
      if (!current || current.ownerId !== ownerId) return { status: 'NOT_FOUND' as const };
      const revision = Number.isSafeInteger(current.fieldLayoutRevision) && (current.fieldLayoutRevision ?? 0) >= 0
        ? (current.fieldLayoutRevision ?? 0) : 0;
      if (revision !== input.expectedRevision) return { status: 'CONFLICT' as const };
      const evidenceVersion = current.evidenceVersion ?? 1;
      if (evidenceVersion !== input.expectedEvidenceVersion ||
          Math.abs(current.snapMomentSeconds - input.expectedSnapMomentSeconds) > 0.01) {
        return { status: 'STALE_EVIDENCE' as const };
      }
      if (!(current.extractedFrames || []).some(f => f.index === input.frameIndex)) {
        return { status: 'FRAME_NOT_FOUND' as const };
      }
      const currentCandidateIds = new Set<string>();
      if(current.offenseCensus?.analysisRunId===current.currentAnalysisRunId&&current.offenseCensus?.evidenceVersion===evidenceVersion) {
        for(const p of current.offenseCensus.players||[]) if(p.frameIndex===input.frameIndex&&p.candidateId) currentCandidateIds.add(p.candidateId);
      }
      const activeAlignment=current.defensiveAlignment?.analysisRunId===current.currentAnalysisRunId&&current.defensiveAlignment?.evidenceVersion===evidenceVersion?current.defensiveAlignment:null;
      for(const p of activeAlignment?.dl||[]) if(p.frameIndex===input.frameIndex&&p.candidateId) currentCandidateIds.add(p.candidateId);
      for(const p of activeAlignment?.linebackers||[]) if(p.frameIndex===input.frameIndex&&p.candidateId) currentCandidateIds.add(p.candidateId);
      for(const p of activeAlignment?.secondary||[]) if(p.frameIndex===input.frameIndex&&p.candidateId) currentCandidateIds.add(p.candidateId);
      if (input.players.some(p => p.candidateId && (!current.currentAnalysisRunId || !p.candidateId.startsWith(`${current.currentAnalysisRunId}:`) || !currentCandidateIds.has(p.candidateId)))) {
        return { status: 'CANDIDATE_NOT_CURRENT' as const };
      }
      const now = new Date().toISOString();
      const coachFieldLayout: CoachFieldLayout = {
        version: 1, source: 'COACH_MANUAL', frameIndex: input.frameIndex,
        evidenceVersion, snapMomentSeconds: current.snapMomentSeconds,
        calibration: input.calibration, players: input.players,
        editedBy: ownerId, editedAt: now
      };
      const patch = { coachFieldLayout, fieldLayoutRevision: revision + 1, updatedAt: now };
      tx.update(ref, patch);
      return { status: 'UPDATED' as const, snap: { ...current, ...patch } };
    });
  }

  /**
   * P7-G10.16: independent, OPTIONAL coach-provided situation metadata.
   * Firestore transaction prevents cross-tenant edits and stale overwrite of
   * AI/film/QC fields; never increments evidenceVersion or triggers inference.
   * Stale coach tabs receive CONFLICT rather than silently discarding edits.
   */
  public static async updateOptionalSnapSituation(
    ownerId:string,snapId:string,
    input:OptionalDownDistanceCoachInput
  ):Promise<{status:'UPDATED';snap:SnapMaster}|
    {status:'NOT_FOUND'}|{status:'CONFLICT'}>{
    const ref=this.db.collection('snaps').doc(snapId);
    return this.db.runTransaction(async tx=>{
      const doc=await tx.get(ref);
      if(!doc.exists)return {status:'NOT_FOUND' as const};
      const current=doc.data() as SnapMaster;
      if(!current||current.ownerId!==ownerId)return {status:'NOT_FOUND' as const};
      const revision=Number.isSafeInteger(current.situationRevision)
        &&(current.situationRevision??0)>=0?(current.situationRevision??0):0;
      if(revision!==input.expectedSituationRevision)
        return {status:'CONFLICT' as const};
      const now=new Date().toISOString();
      const situation=deriveOptionalSnapSituation({
        down:input.down,distance:input.distance
      });
      const patch={
        ...situation,
        situationRevision:revision+1,
        manualSituation:{source:'COACH_MANUAL' as const,editedBy:ownerId,editedAt:now},
        updatedAt:now
      };
      tx.update(ref,patch);
      return {status:'UPDATED' as const,snap:{...current,...patch}};
    });
  }

  public static async updateSnap(
    ownerId: string,
    snapId: string,
    updates: Partial<SnapMaster>,
    reasonForChange?: string,
    reviewer: string = 'Coach Staff',
    leaseFence?: SnapLeaseFence,
    artifactBundle?: AuditStageArtifactBundle
  ): Promise<SnapMaster | null> {
    const oldSnap = await this.getSnapById(ownerId, snapId);
    if (!oldSnap) return null;

    const now = new Date().toISOString();

    // Generate immutable IDs once, but never publish coach history until
    // the corresponding guarded SnapMaster transaction commits.
    const revisionFields=(reasonForChange?.trim()
      ? (['coverage','front'] as const):[])
      .filter(field => typeof updates[field]==='string' &&
        updates[field]!==oldSnap[field]);
    if(revisionFields.length>0&&!updates.qcStatus)
      updates.qcStatus='RECLASSIFIED';
    const revisionIds:Partial<Record<'coverage'|'front',string>>={};
    for(const field of revisionFields)
      revisionIds[field]=`REV-${crypto.randomUUID()}`;

    const oldEvidenceVersion =
      typeof oldSnap.evidenceVersion === 'number' && oldSnap.evidenceVersion >= 1
        ? oldSnap.evidenceVersion
        : 1;

    // Detect if clipStartSeconds, snapMomentSeconds, or clipEndSeconds changed (P0-INT-03)
    const startChanged =
      typeof updates.clipStartSeconds === 'number' &&
      Math.abs(updates.clipStartSeconds - oldSnap.clipStartSeconds) > 0.01;
    const momentChanged =
      typeof updates.snapMomentSeconds === 'number' &&
      Math.abs(updates.snapMomentSeconds - oldSnap.snapMomentSeconds) > 0.01;
    const endChanged =
      typeof updates.clipEndSeconds === 'number' &&
      Math.abs(updates.clipEndSeconds - oldSnap.clipEndSeconds) > 0.01;

    // Note: initial ffprobe duration clamping on a brand-new unanalyzed snap (MEDIA_READY transition with no prior analysis)
    // is part of initial media extraction, whereas any subsequent window/moment change increments evidenceVersion and invalidates downstream stages.
    const isInitialMediaExtractionClamp =
      reviewer === 'AI_PIPELINE' &&
      updates.mediaProcessingStatus === 'MEDIA_READY' &&
      !startChanged &&
      !momentChanged &&
      !oldSnap.currentAnalysisRunId &&
      oldSnap.qcStatus === 'UPLOADED';

    if ((startChanged || momentChanged || endChanged) && !isInitialMediaExtractionClamp) {
      const nextEvidenceVersion = oldEvidenceVersion + 1;
      const prevHistory: AIExecutionLineage[] = Array.isArray(oldSnap.aiLineageHistory)
        ? [...oldSnap.aiLineageHistory]
        : [];
      if (oldSnap.aiLineage) {
        for (const entry of Object.values(oldSnap.aiLineage)) {
          if (entry) {
            prevHistory.push({
              ...entry,
              supersededByTimestampChange: true
            });
          }
        }
      }
      updates.evidenceVersion = nextEvidenceVersion;
      updates.currentAnalysisRunId = null;
      updates.aiLineage = {};
      updates.aiLineageHistory = prevHistory;
      updates.aiAnalysisStatus = 'AI_PENDING';
      updates.auditVerified = false;
      updates.auditCompletionSource = 'INCOMPLETE';
      updates.isInconsistent = false;
      updates.inconsistencyReason = undefined;
      updates.firstMissingStage = 'MEDIA';
      updates.qcStatus = 'UPLOADED';
      updates.useInAnalytics = 'NO';
      updates.analyticsWeight = 0;

      if (momentChanged && reviewer !== 'AI_PIPELINE') {
        updates.snapMomentSource = updates.snapMomentSource || 'COACH';
        updates.segmentationStatus = updates.segmentationStatus || 'COACH_CONFIRMED';
      }
    }

    const effectiveEvidenceVersion =
      typeof updates.evidenceVersion === 'number' ? updates.evidenceVersion : oldEvidenceVersion;

    // Stamp evidenceVersion on extractedFrames when media extraction completes
    if (Array.isArray(updates.extractedFrames) && updates.extractedFrames.length > 0) {
      updates.extractedFrames = updates.extractedFrames.map((f) => ({
        ...f,
        evidenceVersion: effectiveEvidenceVersion
      }));
    }

    // If a coach manually updates qcStatus to a terminal value without 4-stage AI audit verification,
    // record COACH_VALIDATED_MANUAL so it is never counted as 4-stage AI auditVerified (P0-INT-01 / P0-5)
    if (
      reviewer !== 'AI_PIPELINE' &&
      updates.qcStatus &&
      TERMINAL_AUDITED_STATUSES.includes(updates.qcStatus) &&
      oldSnap.auditVerified !== true
    ) {
      updates.auditVerified = false;
      updates.auditCompletionSource = 'COACH_VALIDATED_MANUAL';
    }

    const mergedSnap: SnapMaster = {
      ...oldSnap,
      ...updates,
      evidenceVersion: effectiveEvidenceVersion,
      snapId,
      ownerId,
      updatedAt: now
    };

    // Update field-level classificationEvidence if not already explicitly provided in updates
    if (!updates.classificationEvidence) {
      const existingMap = oldSnap.classificationEvidence || {};
      const nextMap = buildClassificationEvidenceMap(mergedSnap, 'BACKFILLED', existingMap);

      // If coach manually edited any classification fields, mark those specific fields as COACH_OVERRIDE + CONFIRMED
      if (reasonForChange || reviewer !== 'AI_PIPELINE') {
        for (const [k, v] of Object.entries(updates)) {
          const dimKey = mapSnapFieldToDimensionKey(k);
          if (
            dimKey &&
            v !== undefined &&
            v !== (oldSnap as any)[k] &&
            String(v).toUpperCase() !== 'UNKNOWN'
          ) {
            nextMap[dimKey] = {
              value: String(v),
              confidence: 'CONFIRMED',
              sourceObservationIds: existingMap[dimKey]?.sourceObservationIds || [],
              provenance: 'COACH_OVERRIDE',
              updatedAt: now
            };
          }
        }
      }
      mergedSnap.classificationEvidence = nextMap;
    }

    // Only patch the fields explicitly changed by this caller. The old
    // spread-merged document used to overwrite unrelated same-evidence coach
    // changes (including player/football edits made during a long AI job).
    const context=updates.down===undefined&&updates.distance===undefined?
      null:deriveOptionalSnapSituation({
        down:updates.down===undefined?oldSnap.down:updates.down,
        distance:updates.distance===undefined?oldSnap.distance:updates.distance
      });
    const persisted=pickSnapAtomicPatch(
      updates as Record<string,unknown>,
      mergedSnap.classificationEvidence,
      effectiveEvidenceVersion,now,context
    ) as Partial<SnapMaster>;
    // Never permit child artifacts without a verified, unexpired snap lease.
    // The transaction below checks the lease AGAIN at its commit snapshot.
    if(artifactBundle&&!leaseFence)
      throw new Error('VQC_ATOMIC_STAGE_LEASE_REQUIRED');
    const artifactWrites=artifactBundle?
      prepareAtomicAuditStageWrites(ownerId,snapId,oldSnap.gameId,
        oldEvidenceVersion,updates,artifactBundle):[];
    const ref=this.db.collection('snaps').doc(snapId);
    let persistedResult:SnapMaster|null=null;
    await this.db.runTransaction(async tx=>{
      const latest=await tx.get(ref);
      if(!latest.exists)throw new Error('VQC_SNAP_DELETED_DURING_UPDATE');
      const data=latest.data() as SnapMaster;
      if(data.ownerId!==ownerId)throw new Error('VQC_SNAP_OWNER_CHANGED');
      if((data.evidenceVersion??1)!==oldEvidenceVersion)
        throw new Error('VQC_SNAP_EVIDENCE_CHANGED');
      if(leaseFence&&!validateLeaseOwner(data,ownerId,leaseFence,Date.now()))
        throw new Error('VQC_SNAP_LEASE_LOST');
      const conflicts=findConflictingSnapFields(
        oldSnap as unknown as Record<string,unknown>,
        data as unknown as Record<string,unknown>,
        persisted as Record<string,unknown>
      );
      if(conflicts.length)
        throw new Error('VQC_SNAP_CONCURRENT_FIELD_EDIT');
      // The same Firestore transaction creates review history, optional AI
      // child documents and the updated snap; a failed CAS rolls them all back.
      const coachRevisionPlan=planCoachRevisionRecords({
        ownerId,snapId,before:data,updates,reasonForChange,reviewer,at:now,
        revisionIds
      });
      for(const revision of coachRevisionPlan.records)
        tx.create(this.db.collection('revisions').doc(revision.revisionId),revision);
      // create() is create-only: any existing artifact ID (even owned by
      // the same tenant) aborts the WHOLE transaction, never overwrites.
      // All reads and owner/fence checks above happen before any writes.
      for(const artifact of artifactWrites)
        tx.create(this.db.collection(artifact.collection).doc(artifact.id),
          artifact.data);
      tx.update(ref,persisted);
      persistedResult={...data,...persisted,ownerId,snapId} as SnapMaster;
    });
    const finalSnap=persistedResult as SnapMaster|null;
    if(!finalSnap)throw new Error('VQC_SNAP_COMMIT_NOT_CONFIRMED');
    await this.recomputeGameCounts(ownerId,finalSnap.gameId);
    return finalSnap;
  }

  /**
   * Cascade-deletes all child artifacts belonging to a snap (observations, tacticalAnalyses, qcReviews, revisions, analysisRuns, stSnaps).
   */
  public static async deleteSnapChildArtifacts(ownerId: string, snapId: string): Promise<void> {
    const childCollections = [
      'observations',
      'tacticalAnalyses',
      'qcReviews',
      'revisions',
      'analysisRuns',
      'stSnaps'
    ];
    for (const col of childCollections) {
      const snap = await this.db
        .collection(col)
        .where('ownerId', '==', ownerId)
        .where('snapId', '==', snapId)
        .get();
      if (!snap.empty) {
        const batch = this.db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
  }

  public static async deleteSnap(ownerId: string, snapId: string): Promise<boolean> {
    const existing = await this.getSnapById(ownerId, snapId);
    if (!existing) return false;
    await this.deleteSnapChildArtifacts(ownerId, snapId);
    await StorageCleanupService.deleteSnapArtifacts(existing);
    await this.db.collection('snaps').doc(snapId).delete();
    await this.recomputeGameCounts(ownerId, existing.gameId);
    return true;
  }

  // ---------------- OBSERVATIONS ----------------
  public static async getObservations(
    ownerId: string,
    snapId?: string,
    gameId?: string
  ): Promise<RawObservation[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection('observations')
      .where('ownerId', '==', ownerId);
    if (snapId) {
      query = query.where('snapId', '==', snapId);
    } else if (gameId) {
      query = query.where('gameId', '==', gameId);
    }
    const snap = await query.get();
    const list = snap.docs.map((d) => d.data() as RawObservation);
    return list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }

  public static async addObservations(ownerId: string, observations: RawObservation[]): Promise<void> {
    if (observations.length === 0) return;
    const batch = this.db.batch();
    for (const obs of observations) {
      const obsId = obs.observationId || `OBS-${crypto.randomUUID()}`;
      await this.assertCanWriteDoc('observations', obsId, ownerId);
      const record: RawObservation = {
        ...obs,
        observationId: obsId,
        ownerId
      };
      batch.set(this.db.collection('observations').doc(record.observationId), record);
    }
    await batch.commit();
  }

  public static async replaceSnapObservations(
    ownerId: string,
    snapId: string,
    observations: RawObservation[]
  ): Promise<void> {
    const existing = await this.getObservations(ownerId, snapId);
    const batch = this.db.batch();
    for (const old of existing) {
      if (old.source !== 'COACH_OBSERVATION') {
        batch.delete(this.db.collection('observations').doc(old.observationId));
      }
    }
    for (const obs of observations) {
      const obsId = obs.observationId || `OBS-${crypto.randomUUID()}`;
      const record: RawObservation = { ...obs, observationId: obsId, ownerId, snapId };
      batch.set(this.db.collection('observations').doc(record.observationId), record);
    }
    await batch.commit();
  }

  // ---------------- TACTICAL ANALYSES ----------------
  public static async getTacticalAnalyses(
    ownerId: string,
    snapId?: string,
    gameId?: string
  ): Promise<TacticalAnalysis[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection('tacticalAnalyses')
      .where('ownerId', '==', ownerId);
    if (snapId) {
      query = query.where('snapId', '==', snapId);
    } else if (gameId) {
      query = query.where('gameId', '==', gameId);
    }
    const snap = await query.get();
    const list = snap.docs.map((d) => d.data() as TacticalAnalysis);
    return list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }

  public static async addTacticalAnalysis(
    ownerId: string,
    analysis: TacticalAnalysis
  ): Promise<TacticalAnalysis> {
    const analysisId = analysis.analysisId || `TAC-${crypto.randomUUID()}`;
    await this.assertCanWriteDoc('tacticalAnalyses', analysisId, ownerId);
    const record: TacticalAnalysis = { ...analysis, analysisId, ownerId };
    await this.db.collection('tacticalAnalyses').doc(record.analysisId).set(record);
    return record;
  }

  // ---------------- QC REVIEWS ----------------
  public static async getQCReviews(
    ownerId: string,
    snapId?: string,
    gameId?: string
  ): Promise<QCReview[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection('qcReviews')
      .where('ownerId', '==', ownerId);
    if (snapId) {
      query = query.where('snapId', '==', snapId);
    } else if (gameId) {
      query = query.where('gameId', '==', gameId);
    }
    const snap = await query.get();
    const list = snap.docs.map((d) => d.data() as QCReview);
    return list.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  }

  public static async addQCReview(ownerId: string, qc: QCReview): Promise<QCReview> {
    const reviewId = qc.reviewId || `QC-${crypto.randomUUID()}`;
    await this.assertCanWriteDoc('qcReviews', reviewId, ownerId);
    const record: QCReview = { ...qc, reviewId, ownerId };
    await this.db.collection('qcReviews').doc(record.reviewId).set(record);
    return record;
  }

  // ---------------- ANALYSIS RUNS (P1-AI-02) ----------------
  public static async addAnalysisRun(
    ownerId: string,
    run: AnalysisRunRecord
  ): Promise<AnalysisRunRecord> {
    const runId = run.runId || `RUN-${crypto.randomUUID()}`;
    await this.assertCanWriteDoc('analysisRuns', runId, ownerId);
    const record: AnalysisRunRecord = { ...run, runId, ownerId };
    await this.db.collection('analysisRuns').doc(record.runId).set(record);
    return record;
  }

  public static async getAnalysisRuns(
    ownerId: string,
    snapId?: string
  ): Promise<AnalysisRunRecord[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection('analysisRuns')
      .where('ownerId', '==', ownerId);
    if (snapId) {
      query = query.where('snapId', '==', snapId);
    }
    const snap = await query.get();
    const list = snap.docs.map((d) => d.data() as AnalysisRunRecord);
    return list.sort((a, b) => (a.executedAt || '').localeCompare(b.executedAt || ''));
  }

  // ---------------- OWNER-SCOPED AI COST REPORTING ----------------
  public static async getCostSettings(ownerId:string):Promise<CostSettingsInput>{
    const doc=await this.db.collection('aiCostSettings').doc(ownerId).get();
    if(!doc.exists){
      await this.setCostSettings(ownerId,VQC_STARTER_FINANCIAL_PROFILE);
      return VQC_STARTER_FINANCIAL_PROFILE;
    }
    const d=doc.data() as StoredCostSettings|undefined;
    return d&&d.ownerId===ownerId?{
      currency:d.currency,monthlyBudgetBrl:d.monthlyBudgetBrl,
      creditsRemainingBrl:d.creditsRemainingBrl,creditsExpiryDate:d.creditsExpiryDate,
      alertAtPercent:d.alertAtPercent,rates:d.rates
    }:DEFAULT_COST_SETTINGS;
  }
  public static async setCostSettings(ownerId:string,config:CostSettingsInput):Promise<CostSettingsInput>{
    await this.db.collection('aiCostSettings').doc(ownerId).set({
      ...config,ownerId,updatedAt:new Date().toISOString()
    } as StoredCostSettings);
    return config;
  }
  public static async getAiUsageEvents(ownerId:string):Promise<AiUsageEvent[]>{
    const found=await this.db.collection('aiUsageEvents').where('ownerId','==',ownerId).get();
    return found.docs.map(doc=>doc.data() as AiUsageEvent);
  }

  // Separate append-only benchmark evidence; never changes snap QC or agent outputs.
  public static async getSingleFrameBenchmarks(ownerId:string,snapId:string):Promise<SingleFrameBenchmarkRecord[]>{
    const list=await this.db.collection('singleFrameBenchmarks')
      .where('ownerId','==',ownerId).where('snapId','==',snapId).get();
    return list.docs.map(d=>d.data() as SingleFrameBenchmarkRecord)
      .sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  }
  public static async addSingleFrameBenchmark(ownerId:string,record:SingleFrameBenchmarkRecord):Promise<void>{
    if(record.ownerId!==ownerId)throw new Error('Owner mismatch');
    const snapDoc=this.db.collection('snaps').doc(record.snapId);
    const benchDoc=this.db.collection('singleFrameBenchmarks').doc(record.benchmarkId);
    await this.db.runTransaction(async tx=>{
      const current=await tx.get(snapDoc);
      const snap=current.data() as SnapMaster|undefined;
      if(!snap||snap.ownerId!==ownerId||snap.gameId!==record.gameId||
          snap.segmentationStatus!=='COACH_CONFIRMED'||
          (snap.evidenceVersion??1)!==record.evidenceVersion||
          Math.abs((snap.snapMomentSeconds??-999)-record.snapMomentSeconds)>0.01){
        const error:any=new Error('Evidence changed during benchmark; retry only after reviewing T=0');
        error.httpStatus=409;throw error;
      }
      tx.create(benchDoc,record);
    });
  }

  // Human references are append-only; never overwrite AI artifacts or analytics flags.
  public static async getAllCoachTacticalReferences(ownerId:string):Promise<CoachTacticalReference[]>{
    const result=await this.db.collection('coachTacticalReferences').where('ownerId','==',ownerId).get();
    return result.docs.map(d=>d.data() as CoachTacticalReference);
  }
  public static async getCoachTacticalReferences(ownerId:string,snapId:string):Promise<CoachTacticalReference[]>{
    const result=await this.db.collection('coachTacticalReferences').where('ownerId','==',ownerId).where('snapId','==',snapId).get();
    return result.docs.map(d=>d.data() as CoachTacticalReference);
  }
  public static async addCoachTacticalReference(ownerId:string,reference:CoachTacticalReference):Promise<CoachTacticalReference>{
    if(reference.ownerId!==ownerId)throw new Error('Owner mismatch');
    const docId=`ref_tac_${reference.snapId}_${crypto.randomUUID()}`;
    await this.db.collection('coachTacticalReferences').doc(docId).set(reference);
    return reference;
  }

  public static async getAllCoachFormationReferences(ownerId:string):Promise<CoachFormationReference[]>{
    const result=await this.db.collection('coachFormationReferences').where('ownerId','==',ownerId).get();
    return result.docs.map(d=>d.data() as CoachFormationReference);
  }
  public static async getCoachFormationReferences(ownerId:string,snapId:string):Promise<CoachFormationReference[]>{
    const result=await this.db.collection('coachFormationReferences').where('ownerId','==',ownerId).where('snapId','==',snapId).get();
    return result.docs.map(d=>d.data() as CoachFormationReference).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  }
  public static async addCoachFormationReference(ownerId:string,reference:CoachFormationReference):Promise<CoachFormationReference>{
    if(reference.ownerId!==ownerId)throw new Error('Owner mismatch');
    const snapDoc=this.db.collection('snaps').doc(reference.snapId);
    const target=this.db.collection('coachFormationReferences').doc(reference.referenceId);
    return this.db.runTransaction(async tx=>{
      const persisted=await tx.get(snapDoc);
      const snap=persisted.data() as SnapMaster|undefined;
      if(!snap||snap.ownerId!==ownerId||snap.gameId!==reference.gameId){
        const err:any=new Error('Snap inaccessible');
        err.httpStatus=404;throw err;
      }
      if(snap.segmentationStatus!=='COACH_CONFIRMED'||
         (snap.evidenceVersion??1)!==reference.evidenceVersion||
         !Number.isFinite(snap.snapMomentSeconds)||
         Math.abs(snap.snapMomentSeconds-reference.snapMomentSeconds)>0.01){
        const err:any=new Error('Snap changed while saving: review again.');
        err.httpStatus=409;throw err;
      }
      tx.create(target,reference);
      return reference;
    });
  }
  /** P7-G10.45: capped, owner-only read-only discovery.
   * Feature admission and authenticated UID are enforced by the API.
   */
  public static async inspectScoutDevelopmentReadinessP7G1045(ownerId:string){
    return inspectScoutDevelopmentReadinessP7G1045({
      db:this.db,uid:ownerId
    });
  }

  /** P7-G10.44: fixed-document read-only owned scout cohort.
   * Controller must first check staging-only feature admission.
   * This method never grants permission, writes data or sends video to AI.
   */
  public static async evaluateReadOnlyDevelopmentScoutCohortP7G1044(
    ownerId:string,snapIds:readonly string[]
  ){
    return loadAndEvaluateDevelopmentCohortP7G1044({
      db:this.db,uid:ownerId,snapIds
    });
  }

  // P7-G10.4: separate append-only developmental annotations, never legacy GOLD/AI.
  public static async getFormationOntologyDevelopmentAnnotations(
    ownerId:string,snapId:string
  ):Promise<StoredFormationOntologyAnnotation[]>{
    const docs=await this.db.collection('formationOntologyDevelopmentAnnotations')
      .where('ownerId','==',ownerId).where('snapId','==',snapId).get();
    return docs.docs.map(d=>d.data() as StoredFormationOntologyAnnotation)
      .sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  }
  public static async addFormationOntologyDevelopmentAnnotation(
    ownerId:string,record:StoredFormationOntologyAnnotation
  ):Promise<StoredFormationOntologyAnnotation>{
    if(!ownerId||record.ownerId!==ownerId||record.reviewerUid!==ownerId)
      throw new Error('ONTOLOGY_OWNER_MISMATCH');
    const snapDoc=this.db.collection('snaps').doc(record.snapId);
    // Server-administered registry; no user-writable endpoint and no fallback.
    const partitionDoc=this.db.collection('formationDatasetAttestations').doc(record.snapId);
    const annotationDoc=this.db.collection('formationOntologyDevelopmentAnnotations').doc(record.annotationId);
    return this.db.runTransaction(async tx=>{
      const snapshot=await tx.get(snapDoc);
      const datasetSnapshot=await tx.get(partitionDoc);
      const snap=snapshot.data() as SnapMaster|undefined;
      if(!snap||snap.ownerId!==ownerId||snap.gameId!==record.gameId){
        const err:any=new Error('ONTOLOGY_SNAP_NOT_FOUND');err.httpStatus=404;throw err;
      }
      const datasetGate=assessDevelopmentPartitionAttestation(snap,ownerId,record.reviewerUid,datasetSnapshot.data());
      if(!datasetGate.ok){
        const err:any=new Error(datasetGate.code);err.httpStatus=422;throw err;
      }
      if((snap.evidenceVersion??1)!==record.evidenceVersion){
        const err:any=new Error('ONTOLOGY_STALE_EVIDENCE');err.httpStatus=409;throw err;
      }
      const verdict=assessFormationOntologySubmission(snap,{
        expectedSnapMomentSeconds:record.snapMomentSeconds,annotation:record.data
      });
      if(!verdict.ok){
        const err:any=new Error(verdict.code);err.httpStatus=verdict.status;throw err;
      }
      tx.create(annotationDoc,record);
      return record;
    });
  }
  // ---------------- REVISIONS ----------------
  public static async getRevisionLog(
    ownerId: string,
    snapId?: string
  ): Promise<RevisionLogEntry[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection('revisions')
      .where('ownerId', '==', ownerId);
    if (snapId) {
      query = query.where('snapId', '==', snapId);
    }
    const snap = await query.get();
    const list = snap.docs.map((d) => d.data() as RevisionLogEntry);
    return list.sort((a, b) => (b.revisionDate || '').localeCompare(a.revisionDate || ''));
  }

  public static async addRevision(ownerId: string, rev: RevisionLogEntry): Promise<RevisionLogEntry> {
    const revisionId = rev.revisionId || `REV-${crypto.randomUUID()}`;
    await this.assertCanWriteDoc('revisions', revisionId, ownerId);
    const record: RevisionLogEntry = { ...rev, revisionId, ownerId };
    await this.db.collection('revisions').doc(record.revisionId).set(record);
    return record;
  }

  // ---------------- PLAYERS & SPECIAL TEAMS ----------------
  public static async getPlayers(ownerId: string, team?: string): Promise<PlayerProfile[]> {
    let query: FirebaseFirestore.Query = this.db
      .collection('players')
      .where('ownerId', '==', ownerId);
    if (team) {
      query = query.where('team', '==', team);
    }
    const snap = await query.get();
    return snap.docs.map((d) => d.data() as PlayerProfile);
  }

  public static async updatePlayer(
    ownerId: string,
    playerKey: string,
    updates: Partial<PlayerProfile>
  ): Promise<PlayerProfile | null> {
    const docId = `${ownerId}_${playerKey}`;
    const doc = await this.db.collection('players').doc(docId).get();
    if (!doc.exists) return null;
    const existing = doc.data() as PlayerProfile | undefined;
    if (!existing || existing.ownerId !== ownerId) return null;
    const updated: PlayerProfile = { ...existing, ...updates, ownerId };
    await this.db.collection('players').doc(docId).set(updated, { merge: true });
    return updated;
  }

  public static async getSTSnaps(ownerId: string): Promise<STSnapRecord[]> {
    const snap = await this.db
      .collection('stSnaps')
      .where('ownerId', '==', ownerId)
      .get();
    return snap.docs.map((d) => d.data() as STSnapRecord);
  }

  public static async createSTSnap(ownerId: string, st: STSnapRecord): Promise<STSnapRecord> {
    const stRecordId = st.stRecordId || `ST-${crypto.randomUUID()}`;
    await this.assertCanWriteDoc('stSnaps', stRecordId, ownerId);
    const record: STSnapRecord = {
      ...st,
      stRecordId,
      ownerId,
      teamId: st.teamId || `team_${ownerId}`
    };
    await this.db.collection('stSnaps').doc(record.stRecordId).set(record);
    return record;
  }

  public static async updateSTSnap(
    ownerId: string,
    stRecordId: string,
    updates: Partial<STSnapRecord>
  ): Promise<STSnapRecord | null> {
    const doc = await this.db.collection('stSnaps').doc(stRecordId).get();
    if (!doc.exists) return null;
    const existing = doc.data() as STSnapRecord | undefined;
    if (!existing || existing.ownerId !== ownerId) return null;
    const updated: STSnapRecord = { ...existing, ...updates, stRecordId, ownerId };
    await this.db.collection('stSnaps').doc(stRecordId).set(updated, { merge: true });
    return updated;
  }

  // ---------------- ENGINE CONFIG & RULE LIBRARY ----------------
  public static async getEngineConfig(ownerId: string): Promise<EngineConfig> {
    const doc = await this.db.collection('engineConfigs').doc(ownerId).get();
    if (!doc.exists) {
      const initial = { ...DEFAULT_ENGINE_CONFIG };
      await this.db.collection('engineConfigs').doc(ownerId).set(initial);
      return initial;
    }
    const existing = doc.data() as EngineConfig;
    // One-time migration of the prior defaults. Do not clobber explicit nondefault models.
    const patch: Partial<EngineConfig> = {};
    // The deep model is whatever the paid gates accept (chosen at deploy time): any managed model name follows it.
    if (['gemini-2.5-pro', VQC_PREVIOUS_FLAGSHIP_MODEL, VQC_CARBON_MODEL, VQC_HYDROGEN_MODEL, 'claude-sonnet-5', 'gemini-3.8-flash'].includes(existing.geminiDeepModel) && existing.geminiDeepModel !== VQC_FLAGSHIP_MODEL) {
      patch.geminiDeepModel = VQC_FLAGSHIP_MODEL;
    }
    if (LEGACY_FAST_AND_VIDEO_MODELS.includes(existing.geminiFastModel)) patch.geminiFastModel = VQC_FAST_MODEL;
    if (LEGACY_FAST_AND_VIDEO_MODELS.includes(existing.geminiVideoModel)) patch.geminiVideoModel = VQC_VIDEO_MODEL;
    if (Object.keys(patch).length > 0) {
      await this.db.collection('engineConfigs').doc(ownerId).set(patch, { merge: true });
      return { ...existing, ...patch };
    }
    return existing;
  }

  public static async updateEngineConfig(
    ownerId: string,
    updates: Partial<EngineConfig>
  ): Promise<EngineConfig> {
    const current = await this.getEngineConfig(ownerId);
    const updated: EngineConfig = { ...current, ...updates };
    await this.db.collection('engineConfigs').doc(ownerId).set(updated, { merge: true });
    return updated;
  }

  public static async getRuleLibrary(ownerId: string): Promise<RuleLibraryEntry[]> {
    const snap = await this.db
      .collection('ruleLibrary')
      .where('ownerId', '==', ownerId)
      .get();
    if (snap.empty) {
      // Seed canonical tactical rule library for this user
      const batch = this.db.batch();
      const seeded: RuleLibraryEntry[] = [];
      for (const r of INITIAL_RULE_LIBRARY) {
        const record: RuleLibraryEntry = { ...r, ownerId };
        batch.set(this.db.collection('ruleLibrary').doc(`${ownerId}_${r.ruleId}`), record);
        seeded.push(record);
      }
      await batch.commit();
      return seeded;
    }
    return snap.docs.map((d) => d.data() as RuleLibraryEntry);
  }

  public static async updateRule(
    ownerId: string,
    ruleId: string,
    updates: Partial<RuleLibraryEntry>
  ): Promise<RuleLibraryEntry | null> {
    const docId = `${ownerId}_${ruleId}`;
    const doc = await this.db.collection('ruleLibrary').doc(docId).get();
    if (!doc.exists) return null;
    const existing = doc.data() as RuleLibraryEntry | undefined;
    if (!existing || existing.ownerId !== ownerId) return null;
    const updated: RuleLibraryEntry = { ...existing, ...updates, ruleId, ownerId };
    await this.db.collection('ruleLibrary').doc(docId).set(updated, { merge: true });
    return updated;
  }

  // ---------------- DETERMINISTIC TENDENCIES & VULNERABILITIES ----------------
  public static async getTendencies(ownerId: string): Promise<TendencyRecord[]> {
    const snap = await this.db
      .collection('tendencies')
      .where('ownerId', '==', ownerId)
      .get();
    const list = snap.docs.map((d) => d.data() as TendencyRecord);
    return list.sort((a, b) => b.score - a.score);
  }

  public static async getVulnerabilities(ownerId: string): Promise<VulnerabilityRecord[]> {
    const snap = await this.db
      .collection('vulnerabilities')
      .where('ownerId', '==', ownerId)
      .get();
    const list = snap.docs.map((d) => d.data() as VulnerabilityRecord);
    return list.sort((a, b) => b.vps - a.vps);
  }

  public static async recomputeAnalytics(ownerId: string, filterOpponent?: string): Promise<{
    tendencies: TendencyRecord[];
    vulnerabilities: VulnerabilityRecord[];
  }> {
    const [snaps, ruleLibrary, engineConfig, observations, players] = await Promise.all([
      this.getSnaps(ownerId),
      this.getRuleLibrary(ownerId),
      this.getEngineConfig(ownerId),
      this.getObservations(ownerId),
      this.getPlayers(ownerId)
    ]);

    const includeLimited = engineConfig.includeExploratoryMedium ?? true;
    const tendencies = TendencyEngine.computeTendencies(
      snaps,
      ruleLibrary,
      engineConfig,
      filterOpponent,
      includeLimited
    ).map((t) => ({ ...t, ownerId }));

    const vulnerabilities = VulnerabilityEngine.generateVulnerabilities(
      snaps,
      tendencies,
      ruleLibrary,
      filterOpponent
    ).map((v) => ({ ...v, ownerId }));

    // Replace existing tendencies and vulnerabilities for this owner in Firestore
    const [oldTendSnap, oldVulnSnap] = await Promise.all([
      this.db.collection('tendencies').where('ownerId', '==', ownerId).get(),
      this.db.collection('vulnerabilities').where('ownerId', '==', ownerId).get()
    ]);

    const deleteBatch = this.db.batch();
    oldTendSnap.docs.forEach((d) => deleteBatch.delete(d.ref));
    oldVulnSnap.docs.forEach((d) => deleteBatch.delete(d.ref));
    await deleteBatch.commit();

    const writeBatch = this.db.batch();
    for (const t of tendencies) {
      writeBatch.set(this.db.collection('tendencies').doc(`${ownerId}_${t.tendencyId}`), t);
    }
    for (const v of vulnerabilities) {
      writeBatch.set(this.db.collection('vulnerabilities').doc(`${ownerId}_${v.vulnerabilityId}`), v);
    }
    for (const p of players) {
      const updatedPlayer = TendencyEngine.computePlayerDenominators(p, snaps, observations);
      writeBatch.set(
        this.db.collection('players').doc(`${ownerId}_${p.playerKey}`),
        { ...updatedPlayer, ownerId },
        { merge: true }
      );
    }
    await writeBatch.commit();

    return { tendencies, vulnerabilities };
  }

  public static async getAllData(ownerId: string) {
    const [
      opponents,
      games,
      snaps,
      rawObservations,
      tacticalAnalyses,
      qcReviews,
      revisionLog,
      players,
      stSnaps,
      engineConfig,
      ruleLibrary,
      tendencies,
      vulnerabilities,
      clips
    ] = await Promise.all([
      this.getOpponents(ownerId),
      this.getGames(ownerId),
      this.getSnaps(ownerId),
      this.getObservations(ownerId),
      this.getTacticalAnalyses(ownerId),
      this.getQCReviews(ownerId),
      this.getRevisionLog(ownerId),
      this.getPlayers(ownerId),
      this.getSTSnaps(ownerId),
      this.getEngineConfig(ownerId),
      this.getRuleLibrary(ownerId),
      this.getTendencies(ownerId),
      this.getVulnerabilities(ownerId),
      this.getClips(ownerId)
    ]);

    return {
      opponents,
      games,
      snaps,
      rawObservations,
      tacticalAnalyses,
      qcReviews,
      revisionLog,
      players,
      stSnaps,
      engineConfig,
      ruleLibrary,
      tendencies,
      vulnerabilities,
      clips
    };
  }

  public static async clearOwnerData(ownerId: string): Promise<void> {
    const collections = [
      'opponents',
      'calendarGames',
      'games',
      'clips',
      'snaps',
      'observations',
      'tacticalAnalyses',
      'qcReviews',
      'revisions',
      'players',
      'stSnaps',
      'tendencies',
      'vulnerabilities',
      'gameAuditJobs',
      'analysisRuns'
    ];

    for (const col of collections) {
      const snap = await this.db.collection(col).where('ownerId', '==', ownerId).get();
      if (!snap.empty) {
        const batch = this.db.batch();
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Multi-Tenant & Team Playbook Methods
  // ---------------------------------------------------------------------------

  static async getSnapsByTeamAndOpponent(
    teamId: string,
    opponent: string
  ): Promise<SnapMaster[]> {
    const snapshot = await this.db
      .collection('snaps')
      .where('teamId', '==', teamId)
      .get();
    let list = snapshot.docs.map((d) => d.data() as SnapMaster);
    if (opponent && opponent.trim() !== '') {
      list = list.filter(
        (s) => s.opponent?.toLowerCase() === opponent.toLowerCase() || s.defenseTeam?.toLowerCase() === opponent.toLowerCase() || s.offenseTeam?.toLowerCase() === opponent.toLowerCase()
      );
    }
    return list.sort((a, b) => (a.snapId || '').localeCompare(b.snapId || ''));
  }

  static async getTeam(teamId: string): Promise<Team | null> {
    const doc = await this.db.collection('teams').doc(teamId).get();
    if (!doc.exists) return null;
    return doc.data() as Team;
  }

  static async createTeam(team: Team): Promise<Team> {
    await this.db.collection('teams').doc(team.teamId).set(team);
    return team;
  }

  static async createTeamWithMaster(team: Team, membership: TeamMembership): Promise<Team> {
    const teamRef = this.db.collection('teams').doc(team.teamId);
    const membershipRef = teamRef.collection('memberships').doc(membership.userId);
    await this.db.runTransaction(async (tx) => {
      const [teamDoc, membershipDoc] = await Promise.all([tx.get(teamRef), tx.get(membershipRef)]);
      if (teamDoc.exists || membershipDoc.exists || team.masterUserId !== membership.userId || membership.role !== 'HEAD_COACH') {
        throw Object.assign(new Error('Team already exists or master membership is invalid.'), { httpStatus: 409 });
      }
      tx.create(teamRef, team);
      tx.create(membershipRef, membership);
    });
    return team;
  }

  static async listTeamMembershipsForUser(userId: string): Promise<TeamMembership[]> {
    const snapshot = await this.db.collectionGroup('memberships').where('userId', '==', userId).get();
    return snapshot.docs.map((doc) => doc.data() as TeamMembership).filter((membership) => membership.status === 'ACTIVE');
  }

  static async claimTeamMaster(teamId: string, userId: string): Promise<Team | null> {
    const teamRef = this.db.collection('teams').doc(teamId);
    const membershipRef = teamRef.collection('memberships').doc(userId);
    return this.db.runTransaction(async (tx) => {
      const [teamDoc, membershipDoc] = await Promise.all([tx.get(teamRef), tx.get(membershipRef)]);
      const team = teamDoc.exists ? teamDoc.data() as Team : await this.getTeam(teamId);
      const membership = membershipDoc.exists ? membershipDoc.data() as TeamMembership : null;
      if (!team || team.masterUserId || membership?.status !== 'ACTIVE' || membership.role !== 'HEAD_COACH') return null;
      const claimed = { ...team, masterUserId: userId };
      tx.set(teamRef, claimed);
      return claimed;
    });
  }

  static async updateTeamIdentity(teamId: string, updates: {
    name?: string;
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
    /** A data URL sets the logo; null removes it. */
    logoDataUrl?: string | null;
  }, masterUserId: string): Promise<Team | null> {
    const teamRef = this.db.collection('teams').doc(teamId);
    return this.db.runTransaction(async (tx) => {
      const teamDoc = await tx.get(teamRef);
      if (!teamDoc.exists || (teamDoc.data() as Team).masterUserId !== masterUserId) {
        throw Object.assign(new Error('Only the current team master may update identity.'), { httpStatus: 403 });
      }
      const { logoDataUrl, ...identity } = updates;
      const team: Team = { ...teamDoc.data() as Team, ...identity };
      if (logoDataUrl === null) delete team.logoDataUrl;
      else if (logoDataUrl !== undefined) team.logoDataUrl = logoDataUrl;
      tx.set(teamRef, team);
      return team;
    });
  }

  static async createTeamInvitation(invitation: TeamInvitation, masterUserId: string): Promise<void> {
    const invitationsRef = this.db.collection('teamInvitations');
    const activeForTeam = invitationsRef.where('teamId', '==', invitation.teamId);
    await this.db.runTransaction(async (tx) => {
      const [existing, teamDoc] = await Promise.all([
        tx.get(activeForTeam),
        tx.get(this.db.collection('teams').doc(invitation.teamId))
      ]);
      if (!teamDoc.exists || (teamDoc.data() as Team).masterUserId !== masterUserId) {
        throw Object.assign(new Error('Only the current team master may manage invitations.'), { httpStatus: 403 });
      }
      for (const doc of existing.docs) {
        if (!doc.data().revokedAt) tx.update(doc.ref, { revokedAt: invitation.createdAt });
      }
      tx.create(invitationsRef.doc(invitation.tokenHash), invitation);
    });
  }

  static async getTeamInvitationByTokenHash(tokenHash: string): Promise<TeamInvitation | null> {
    const doc = await this.db.collection('teamInvitations').doc(tokenHash).get();
    return doc.exists ? doc.data() as TeamInvitation : null;
  }

  static async getActiveTeamInvitation(teamId: string, masterUserId: string): Promise<TeamInvitation | null> {
    const query = this.db.collection('teamInvitations').where('teamId', '==', teamId);
    return this.db.runTransaction(async (tx) => {
      const [teamDoc, snapshot] = await Promise.all([tx.get(this.db.collection('teams').doc(teamId)), tx.get(query)]);
      if (!teamDoc.exists || (teamDoc.data() as Team).masterUserId !== masterUserId) {
        throw Object.assign(new Error('Only the current team master may inspect invitations.'), { httpStatus: 403 });
      }
      const active = snapshot.docs
        .map((doc) => doc.data() as TeamInvitation)
        .filter((invite) => !invite.revokedAt && Date.parse(invite.expiresAt) > Date.now())
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return active[0] ?? null;
    });
  }

  static async revokeTeamInvitation(teamId: string, masterUserId: string, now: Date): Promise<void> {
    const query = this.db.collection('teamInvitations').where('teamId', '==', teamId);
    await this.db.runTransaction(async (tx) => {
      const [teamDoc, snapshot] = await Promise.all([tx.get(this.db.collection('teams').doc(teamId)), tx.get(query)]);
      if (!teamDoc.exists || (teamDoc.data() as Team).masterUserId !== masterUserId) {
        throw Object.assign(new Error('Only the current team master may manage invitations.'), { httpStatus: 403 });
      }
      for (const doc of snapshot.docs) {
        if (!doc.data().revokedAt) tx.update(doc.ref, { revokedAt: now.toISOString() });
      }
    });
  }

  static async acceptTeamInvitation(tokenHash: string, candidate: TeamMembership, now: Date): Promise<TeamMembership> {
    const inviteRef = this.db.collection('teamInvitations').doc(tokenHash);
    return this.db.runTransaction(async (tx) => {
      const inviteDoc = await tx.get(inviteRef);
      const invite = inviteDoc.exists ? inviteDoc.data() as TeamInvitation : null;
      if (!invite || invite.revokedAt || Date.parse(invite.expiresAt) <= now.getTime()) {
        throw Object.assign(new Error('Invitation is invalid, expired, or revoked.'), { httpStatus: 404 });
      }
      const teamRef = this.db.collection('teams').doc(invite.teamId);
      const membershipRef = teamRef.collection('memberships').doc(candidate.userId);
      const [teamDoc, memberDoc] = await Promise.all([tx.get(teamRef), tx.get(membershipRef)]);
      if (!teamDoc.exists) throw Object.assign(new Error('Invitation is invalid, expired, or revoked.'), { httpStatus: 404 });
      if (memberDoc.exists) {
        const existing = memberDoc.data() as TeamMembership;
        if (existing.status === 'SUSPENDED') throw Object.assign(new Error('Suspended team members cannot rejoin through an invitation.'), { httpStatus: 403 });
        const member = existing.status === 'INVITED' ? { ...existing, status: 'ACTIVE' as const } : existing;
        tx.set(membershipRef, member);
        tx.update(inviteRef, { useCount: (invite.useCount || 0) + 1 });
        return member;
      }
      const member: TeamMembership = {
        ...candidate,
        membershipId: candidate.membershipId || `MEM-${invite.teamId}-${candidate.userId}`,
        teamId: invite.teamId,
        role: 'COORDINATOR',
        status: 'ACTIVE',
        joinedAt: now.toISOString()
      };
      tx.create(membershipRef, member);
      tx.update(inviteRef, { useCount: (invite.useCount || 0) + 1 });
      return member;
    });
  }

  static async createOwnershipTransfer(transfer: TeamOwnershipTransfer): Promise<void> {
    const teamRef = this.db.collection('teams').doc(transfer.teamId);
    const targetRef = teamRef.collection('memberships').doc(transfer.toUserId);
    const transferRef = this.db.collection('teamOwnershipTransfers').doc(transfer.transferId);
    await this.db.runTransaction(async (tx) => {
      const [teamDoc, targetDoc, existingTransfer] = await Promise.all([tx.get(teamRef), tx.get(targetRef), tx.get(transferRef)]);
      const team = teamDoc.exists ? teamDoc.data() as Team : null;
      const target = targetDoc.exists ? targetDoc.data() as TeamMembership : null;
      if (!team || team.masterUserId !== transfer.fromUserId || transfer.toUserId === transfer.fromUserId ||
          !target || target.status !== 'ACTIVE' || existingTransfer.exists) {
        throw Object.assign(new Error('Ownership transfer is not valid.'), { httpStatus: 403 });
      }
      tx.create(transferRef, transfer);
    });
  }

  static async getOwnershipTransfersForUser(userId: string): Promise<TeamOwnershipTransfer[]> {
    const snapshot = await this.db.collection('teamOwnershipTransfers').where('toUserId', '==', userId).get();
    return snapshot.docs.map((doc) => doc.data() as TeamOwnershipTransfer)
      .filter((transfer) => !transfer.acceptedAt && !transfer.revokedAt && Date.parse(transfer.expiresAt) > Date.now());
  }

  static async acceptOwnershipTransfer(transferId: string, userId: string, now: Date): Promise<Team | null> {
    const transferRef = this.db.collection('teamOwnershipTransfers').doc(transferId);
    return this.db.runTransaction(async (tx) => {
      const transferDoc = await tx.get(transferRef);
      const transfer = transferDoc.exists ? transferDoc.data() as TeamOwnershipTransfer : null;
      if (!transfer || transfer.toUserId !== userId || transfer.revokedAt || Date.parse(transfer.expiresAt) <= now.getTime()) return null;
      const teamRef = this.db.collection('teams').doc(transfer.teamId);
      const fromRef = teamRef.collection('memberships').doc(transfer.fromUserId);
      const toRef = teamRef.collection('memberships').doc(transfer.toUserId);
      const [teamDoc, fromDoc, toDoc, invitations, pendingTransfers] = await Promise.all([
        tx.get(teamRef),
        tx.get(fromRef),
        tx.get(toRef),
        tx.get(this.db.collection('teamInvitations').where('teamId', '==', transfer.teamId)),
        tx.get(this.db.collection('teamOwnershipTransfers').where('teamId', '==', transfer.teamId))
      ]);
      if (!teamDoc.exists) return null;
      const team = teamDoc.data() as Team;
      // An accepted transfer is terminal: only a repeat by the CURRENT master is an idempotent success. Without this, a former master who was
      // handed the team back could replay the old transfer and retake ownership while its fromUserId happened to be master again.
      if (transfer.acceptedAt) return team.masterUserId === userId ? team : null;
      if (team.masterUserId !== transfer.fromUserId || !fromDoc.exists || !toDoc.exists) return null;
      const fromMember = fromDoc.data() as TeamMembership;
      const toMember = toDoc.data() as TeamMembership;
      if (fromMember.status !== 'ACTIVE' || toMember.status !== 'ACTIVE') return null;
      const transferred = { ...team, masterUserId: userId };
      tx.set(teamRef, transferred);
      tx.set(fromRef, { ...fromMember, role: 'COORDINATOR' });
      tx.set(toRef, { ...toMember, role: 'HEAD_COACH' });
      tx.update(transferRef, { acceptedAt: now.toISOString() });
      for (const invitation of invitations.docs) {
        if (!invitation.data().revokedAt) tx.update(invitation.ref, { revokedAt: now.toISOString() });
      }
      for (const pendingTransfer of pendingTransfers.docs) {
        const data = pendingTransfer.data();
        if (pendingTransfer.id !== transferId && !data.acceptedAt && !data.revokedAt) {
          tx.update(pendingTransfer.ref, { revokedAt: now.toISOString() });
        }
      }
      return transferred;
    });
  }

  static async updateTeamMembershipRole(input: {
    teamId: string;
    targetUserId: string;
    role: Exclude<TeamMembership['role'], 'HEAD_COACH'>;
    unit?: TeamMembership['unit'];
    masterUserId: string;
  }): Promise<TeamMembership | null> {
    const teamRef = this.db.collection('teams').doc(input.teamId);
    const memberRef = teamRef.collection('memberships').doc(input.targetUserId);
    return this.db.runTransaction(async (tx) => {
      const [teamDoc, memberDoc] = await Promise.all([tx.get(teamRef), tx.get(memberRef)]);
      if (!teamDoc.exists || (teamDoc.data() as Team).masterUserId !== input.masterUserId) {
        throw Object.assign(new Error('Only the current team master may manage memberships.'), { httpStatus: 403 });
      }
      if (!memberDoc.exists) return null;
      const membership = memberDoc.data() as TeamMembership;
      if (membership.status !== 'ACTIVE') return null;
      const updated = { ...membership, role: input.role, ...(input.unit ? { unit: input.unit } : {}) };
      tx.set(memberRef, updated);
      return updated;
    });
  }

  static async getTeamMemberships(teamId: string): Promise<TeamMembership[]> {
    const snapshot = await this.db
      .collection('teams')
      .doc(teamId)
      .collection('memberships')
      .get();
    return snapshot.docs.map((d) => d.data() as TeamMembership);
  }

  static async getTeamMembership(
    teamId: string,
    userId: string
  ): Promise<TeamMembership | null> {
    const doc = await this.db
      .collection('teams')
      .doc(teamId)
      .collection('memberships')
      .doc(userId)
      .get();
    if (!doc.exists) return null;
    return doc.data() as TeamMembership;
  }

  static async saveTeamMembership(
    membership: TeamMembership
  ): Promise<TeamMembership> {
    await this.db
      .collection('teams')
      .doc(membership.teamId)
      .collection('memberships')
      .doc(membership.userId)
      .set(membership);
    return membership;
  }

  static async getPlaybooks(
    teamId: string,
    unit?: 'OFFENSE' | 'DEFENSE'
  ): Promise<TeamPlaybook[]> {
    const snapshot = await this.db
      .collection('teams')
      .doc(teamId)
      .collection('playbooks')
      .get();
    let list = snapshot.docs.map((d) => d.data() as TeamPlaybook);
    if (unit) {
      list = list.filter((p) => p.unit === unit);
    }
    return list;
  }

  static async getPlaybookById(
    teamId: string,
    playbookId: string
  ): Promise<TeamPlaybook | null> {
    const doc = await this.db
      .collection('teams')
      .doc(teamId)
      .collection('playbooks')
      .doc(playbookId)
      .get();
    if (!doc.exists) return null;
    return doc.data() as TeamPlaybook;
  }

  static async savePlaybook(playbook: TeamPlaybook): Promise<TeamPlaybook> {
    await this.db
      .collection('teams')
      .doc(playbook.teamId)
      .collection('playbooks')
      .doc(playbook.playbookId)
      .set(playbook);
    return playbook;
  }

  static async listPlayDiagrams(teamId: string): Promise<PlayDiagram[]> {
    const snapshot = await this.db.collection('teams').doc(teamId).collection('playDiagrams').get();
    return snapshot.docs.map((doc) => doc.data() as PlayDiagram);
  }

  static async getPlayDiagram(teamId: string, diagramId: string): Promise<PlayDiagram | null> {
    const doc = await this.db.collection('teams').doc(teamId).collection('playDiagrams').doc(diagramId).get();
    return doc.exists ? doc.data() as PlayDiagram : null;
  }

  static async getPlayDiagramRevision(teamId: string, diagramId: string, revision: number): Promise<PlayDiagram | null> {
    const doc = await this.db.collection('teams').doc(teamId).collection('playDiagrams')
      .doc(diagramId).collection('revisions').doc(String(revision)).get();
    return doc.exists ? doc.data() as PlayDiagram : null;
  }

  static async listFormationTemplates(teamId: string): Promise<FormationTemplate[]> {
    const snapshot = await this.db.collection('teams').doc(teamId).collection('formationTemplates').get();
    return snapshot.docs.map((doc) => doc.data() as FormationTemplate);
  }

  static async getFormationTemplate(teamId: string, templateId: string): Promise<FormationTemplate | null> {
    const doc = await this.db.collection('teams').doc(teamId).collection('formationTemplates').doc(templateId).get();
    return doc.exists ? doc.data() as FormationTemplate : null;
  }

  static async listPlayInstalls(teamId: string): Promise<PlayInstall[]> {
    const snapshot = await this.db.collection('teams').doc(teamId).collection('playInstalls').get();
    return snapshot.docs.map((doc) => doc.data() as PlayInstall);
  }

  static async getPlayInstall(teamId: string, installId: string): Promise<PlayInstall | null> {
    const doc = await this.db.collection('teams').doc(teamId).collection('playInstalls').doc(installId).get();
    return doc.exists ? doc.data() as PlayInstall : null;
  }

  static async savePlaybookStudioRecord<
    T extends { teamId: string; revision: number; createdAt?: string; updatedAt?: string; authorId?: string }
  >(
    teamId: string,
    collection: 'playDiagrams' | 'formationTemplates' | 'playInstalls',
    recordId: string,
    record: T,
    expectedRevision: number,
    authorId: string
  ): Promise<T> {
    if (record.teamId !== teamId) {
      const error: any = new Error('Team mismatch in playbook studio record.');
      error.httpStatus = 400;
      throw error;
    }
    const ref = this.db.collection('teams').doc(teamId).collection(collection).doc(recordId);
    return this.db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const existing = snapshot.exists ? snapshot.data() as T : null;
      const currentRevision = existing?.revision ?? 0;
      if (expectedRevision !== currentRevision) {
        const error: any = new Error('This item changed in another session. Reload the latest revision before saving.');
        error.httpStatus = 409;
        error.errorCode = 'STALE_PLAYBOOK_REVISION';
        throw error;
      }
      const now = new Date().toISOString();
      const saved = {
        ...record,
        authorId: existing?.authorId ?? authorId,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        revision: currentRevision + 1
      };
      transaction.set(ref, saved);
      if (collection === 'playDiagrams') {
        transaction.set(ref.collection('revisions').doc(String(saved.revision)), saved);
      }
      return saved;
    });
  }

  static async getFormationCounterRules(
    teamId: string,
    playbookId?: string
  ): Promise<FormationCounterRule[]> {
    if (playbookId) {
      const pb = await this.getPlaybookById(teamId, playbookId);
      return pb ? pb.counterRules : [];
    }
    const playbooks = await this.getPlaybooks(teamId);
    return playbooks.flatMap((p) => p.counterRules);
  }

  static async saveFormationCounterRules(
    teamId: string,
    playbookId: string,
    rules: FormationCounterRule[]
  ): Promise<FormationCounterRule[]> {
    let pb = await this.getPlaybookById(teamId, playbookId);
    if (!pb) {
      pb = {
        playbookId,
        teamId,
        name: 'Defensive System',
        unit: 'DEFENSE',
        isDefault: true,
        calls: [],
        counterRules: rules,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
    } else {
      pb.counterRules = rules;
      pb.updatedAt = new Date().toISOString();
    }
    await this.savePlaybook(pb);
    return rules;
  }
}
