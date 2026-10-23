import crypto from 'crypto';
import type { Firestore } from '@google-cloud/firestore';
import { GCPConfig } from '../config/gcpConfig';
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
  TrajectoryReferenceRecord,
  CascadeDeletionStatus,
  DeletionPlanRecord,
  IdempotencyRecord,
  GcsArtifactReferenceRecord,
  GcsCleanupSummary,
  StorageDeletionCandidate
} from '../types/football';
import { CANONICAL_SCHEMA_VERSION } from '../schemas/s3PersistenceSchemas';
import {
  DEFAULT_ENGINE_CONFIG,
  SEED_OPPONENTS,
  SEED_GAMES,
  SEED_SNAPS,
  SEED_RAW_OBSERVATIONS,
  SEED_TACTICAL_ANALYSES,
  SEED_QC_REVIEWS,
  SEED_REVISIONS,
  SEED_PLAYERS,
  SEED_ST_SNAPS
} from './seedData';
import { INITIAL_RULE_LIBRARY } from './ruleLibrarySeed';
import { TendencyEngine } from '../analytics/tendencyEngine';
import { VulnerabilityEngine } from '../analytics/vulnerabilityEngine';
import { StorageCleanupService } from '../services/storageCleanupService';
import type { CoachFormationReference } from '../analytics/coachFormationReference';
import type { SingleFrameBenchmarkRecord } from '../analytics/singleFrameBenchmark';
import { CAMERA_ANGLE_FILM_MAP } from '../analytics/filmIngestContext';
import { DEFAULT_COST_SETTINGS, VQC_STARTER_FINANCIAL_PROFILE, type AiUsageEvent, type StoredCostSettings, type CostSettingsInput } from '../analytics/costIntelligence';
import {
  changeSnapTemporalWindow,
  TemporalStore,
  TemporalTransaction,
  TemporalSnap,
  TemporalArchive,
  TemporalInvalidationEvent,
  TemporalOutcome,
  TemporalIdempotencyRecord,
  TemporalChangeRequest,
  S3TemporalError
} from '../services/s3TemporalLineage';
import {
  filterCurrentVerifiedSnaps,
  filterCurrentVerifiedEvidence
} from '../services/s3EvidenceReadGate';

export {
  changeSnapTemporalWindow,
  S3TemporalError,
  filterCurrentVerifiedSnaps,
  filterCurrentVerifiedEvidence
};

export type {
  TemporalStore,
  TemporalTransaction,
  TemporalSnap,
  TemporalArchive,
  TemporalInvalidationEvent,
  TemporalOutcome,
  TemporalIdempotencyRecord,
  TemporalChangeRequest
};

export class FirestoreTemporalStore implements TemporalStore {
  constructor(private db: any) {}

  public async runTransaction<T>(callback: (tx: TemporalTransaction) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async (fTx: any) => {
      const stagedWrites: Array<() => void> = [];

      const tx: TemporalTransaction = {
        readSnap: async (snapId: string): Promise<TemporalSnap | null> => {
          const snapRef = this.db.collection('snaps').doc(snapId);
          const doc = await fTx.get(snapRef);
          if (!doc.exists) return null;
          const data = doc.data() as SnapMaster;
          return FirestoreRepository.mapSnapMasterToTemporalSnap(data);
        },
        readIdempotency: async (id: string): Promise<TemporalIdempotencyRecord | null> => {
          const ref = this.db.collection('temporalIdempotency').doc(id);
          const doc = await fTx.get(ref);
          if (!doc.exists) return null;
          return doc.data() as TemporalIdempotencyRecord;
        },
        writeSnap: (temporalSnap: TemporalSnap): void => {
          const snapRef = this.db.collection('snaps').doc(temporalSnap.snapId);
          stagedWrites.push(() => {
            const updates = FirestoreRepository.mapTemporalSnapToSnapUpdates(temporalSnap);
            fTx.set(snapRef, updates, { merge: true });
          });
        },
        createArchive: (archive: TemporalArchive): void => {
          const archiveRef = this.db.collection('temporalArchives').doc(archive.archiveId);
          stagedWrites.push(() => {
            fTx.set(archiveRef, archive);
          });
        },
        createInvalidation: (event: TemporalInvalidationEvent): void => {
          const eventRef = this.db.collection('temporalOutbox').doc(event.eventId);
          stagedWrites.push(() => {
            fTx.set(eventRef, event);
          });
        },
        createIdempotency: (record: TemporalIdempotencyRecord): void => {
          const idempRef = this.db.collection('temporalIdempotency').doc(record.id);
          stagedWrites.push(() => {
            fTx.set(idempRef, record);
          });
        }
      };

      const result = await callback(tx);
      for (const write of stagedWrites) {
        write();
      }
      return result;
    });
  }
}

export class FirestoreRepository {
  private static mockDb: Firestore | null = null;

  public static setMockDbForTesting(db: Firestore | null): void {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: setMockDbForTesting is strictly forbidden in production');
    }
    this.mockDb = db;
  }

  public static get db(): Firestore {
    return this.mockDb || GCPConfig.getFirestore();
  }

  public static computePayloadSha256(payload: any): string {
    const canonical = JSON.stringify(payload, Object.keys(payload || {}).sort());
    return crypto.createHash('sha256').update(canonical).digest('hex');
  }

  public static buildIdempotencyDocId(ownerId: string, operation: string, idempotencyKey: string): string {
    const normalizedKey = (idempotencyKey || '').trim();
    if (!normalizedKey || normalizedKey.length > 256) {
      throw new Error('Invalid idempotency key: must be non-empty and at most 256 characters');
    }
    return crypto.createHash('sha256').update(`${ownerId}::${operation}::${normalizedKey}`).digest('hex');
  }

  private static snapCreationLocks = new Map<string, Promise<{ snap: SnapMaster; created: boolean }>>();

  /**
   * Verifies that writing to collection/docId will never overwrite a document owned by another tenant (P0-INT-06).
   */
  public static async assertCanWriteDoc(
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
    const games = snap.docs
      .map((d) => d.data() as GameRecord)
      .filter((g) => g.deletionStatus !== 'DELETED');
    return games.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  public static async getGameById(ownerId: string, gameId: string): Promise<GameRecord | null> {
    const doc = await this.db.collection('games').doc(gameId).get();
    if (!doc.exists) return null;
    const data = doc.data() as GameRecord | undefined;
    if (!data) return null;
    if (data.ownerId && data.ownerId !== ownerId) return null;
    if (data.deletionStatus === 'DELETED') return null;
    return data;
  }

  public static async createGame(
    ownerId: string,
    game: GameRecord,
    options?: { idempotencyKey?: string }
  ): Promise<GameRecord> {
    const gameId = game.gameId || `GAME-${crypto.randomUUID()}`;
    const idempKey = options?.idempotencyKey;
    const requestPayload = { ...game, gameId };
    const requestSha256 = this.computePayloadSha256(requestPayload);

    return this.db.runTransaction(async (tx) => {
      const idempRef = idempKey
        ? this.db.collection('idempotencyKeys').doc(this.buildIdempotencyDocId(ownerId, 'createGame', idempKey))
        : null;
      if (idempRef) {
        const idempDoc = await tx.get(idempRef);
        if (idempDoc.exists) {
          const stored = idempDoc.data() as IdempotencyRecord;
          if (stored.ownerId !== ownerId || stored.operation !== 'createGame') {
            const err: any = new Error('Unauthorized idempotency key access');
            err.httpStatus = 403;
            throw err;
          }
          if (Date.now() <= new Date(stored.expiresAt).getTime()) {
            if (stored.requestSha256 === requestSha256) {
              return stored.responsePayload as GameRecord;
            }
            const err: any = new Error(`Idempotency key ${idempKey} already used with different payload`);
            err.httpStatus = 409;
            err.code = 'IDEMPOTENCY_PAYLOAD_MISMATCH';
            throw err;
          }
        }
      }

      const gameRef = this.db.collection('games').doc(gameId);
      const gameDoc = await tx.get(gameRef);
      if (gameDoc.exists) {
        const existingData = gameDoc.data() as GameRecord | undefined;
        if (!existingData || (existingData.ownerId && existingData.ownerId !== ownerId)) {
          const err: any = new Error(
            `Cross-tenant document ID collision prevented for games/${gameId}`
          );
          err.httpStatus = 403;
          throw err;
        }
        return existingData;
      }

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
        recordVersion: 1,
        deletionStatus: 'ACTIVE',
        createdAt: game.createdAt || new Date().toISOString()
      };

      tx.set(gameRef, record);

      if (idempRef) {
        const idempRecord: IdempotencyRecord = {
          idempotencyKey: idempKey!,
          ownerId,
          operation: 'createGame',
          requestSha256,
          responsePayload: record,
          statusCode: 201,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        };
        tx.set(idempRef, idempRecord);
      }

      return record;
    });
  }

  public static async updateGame(
    ownerId: string,
    gameId: string,
    updates: Partial<GameRecord>,
    options?: { expectedRecordVersion?: number; idempotencyKey?: string }
  ): Promise<GameRecord | null> {
    const idempKey = options?.idempotencyKey;
    const requestPayload = { updates, expectedRecordVersion: options?.expectedRecordVersion };
    const requestSha256 = this.computePayloadSha256(requestPayload);

    return this.db.runTransaction(async (tx) => {
      const idempRef = idempKey
        ? this.db.collection('idempotencyKeys').doc(this.buildIdempotencyDocId(ownerId, 'updateGame', idempKey))
        : null;
      if (idempRef) {
        const idempDoc = await tx.get(idempRef);
        if (idempDoc.exists) {
          const stored = idempDoc.data() as IdempotencyRecord;
          if (stored.ownerId !== ownerId || stored.operation !== 'updateGame') {
            const err: any = new Error('Unauthorized idempotency key access');
            err.httpStatus = 403;
            throw err;
          }
          if (Date.now() <= new Date(stored.expiresAt).getTime()) {
            if (stored.requestSha256 === requestSha256) {
              return stored.responsePayload as GameRecord;
            }
            const err: any = new Error(`Idempotency key ${idempKey} already used with different payload`);
            err.httpStatus = 409;
            err.code = 'IDEMPOTENCY_PAYLOAD_MISMATCH';
            throw err;
          }
        }
      }

      const gameRef = this.db.collection('games').doc(gameId);
      const gameDoc = await tx.get(gameRef);
      if (!gameDoc.exists) return null;
      const existing = gameDoc.data() as GameRecord | undefined;
      if (!existing || (existing.ownerId && existing.ownerId !== ownerId)) return null;

      if (existing.deletionStatus && existing.deletionStatus !== 'ACTIVE') {
        const err: any = new Error(`Game ${gameId} is currently undergoing deletion (${existing.deletionStatus})`);
        err.httpStatus = 409;
        err.code = 'GAME_IS_DELETING';
        throw err;
      }

      const currentVersion = existing.recordVersion ?? 1;
      if (
        options?.expectedRecordVersion !== undefined &&
        options.expectedRecordVersion !== currentVersion
      ) {
        const err: any = new Error(
          `CONCURRENCY_CONFLICT: Game recordVersion mismatch. Current: ${currentVersion}, Expected: ${options.expectedRecordVersion}`
        );
        err.httpStatus = 409;
        err.code = 'CONCURRENCY_CONFLICT';
        throw err;
      }

      const nextVersion = currentVersion + 1;
      const updated: GameRecord = {
        ...existing,
        ...updates,
        gameId,
        ownerId,
        recordVersion: nextVersion
      };

      tx.set(gameRef, updated, { merge: true });

      if (idempRef) {
        const idempRecord: IdempotencyRecord = {
          idempotencyKey: idempKey!,
          ownerId,
          operation: 'updateGame',
          requestSha256,
          responsePayload: updated,
          statusCode: 200,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        };
        tx.set(idempRef, idempRecord);
      }

      return updated;
    });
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
    const game = await this.getGameById(ownerId, clip.gameId);
    if (!game) {
      const err: any = new Error(`Parent game ${clip.gameId} not found or not owned by ${ownerId}`);
      err.httpStatus = 404;
      throw err;
    }
    if (game.deletionStatus && game.deletionStatus !== 'ACTIVE') {
      const err: any = new Error(`Game ${clip.gameId} is currently undergoing deletion (${game.deletionStatus})`);
      err.httpStatus = 409;
      err.code = 'GAME_IS_DELETING';
      throw err;
    }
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
    if (!data) return null;
    if (data.ownerId && data.ownerId !== ownerId) return null;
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
    if (data.ownerId && data.ownerId !== ownerId) return { status: 'FORBIDDEN' };
    return { status: 'FOUND', snap: data };
  }

  public static async createSnap(
    ownerId: string,
    snap: SnapMaster,
    options?: { idempotencyKey?: string }
  ): Promise<SnapMaster> {
    const snapId = snap.snapId || `SNAP-${crypto.randomUUID()}`;
    const idempKey = options?.idempotencyKey;
    const requestPayload = { ...snap, snapId };
    const requestSha256 = this.computePayloadSha256(requestPayload);

    return this.db.runTransaction(async (tx) => {
      const idempRef = idempKey
        ? this.db.collection('idempotencyKeys').doc(this.buildIdempotencyDocId(ownerId, 'createSnap', idempKey))
        : null;
      if (idempRef) {
        const idempDoc = await tx.get(idempRef);
        if (idempDoc.exists) {
          const stored = idempDoc.data() as IdempotencyRecord;
          if (stored.ownerId !== ownerId || stored.operation !== 'createSnap') {
            const err: any = new Error('Unauthorized idempotency key access');
            err.httpStatus = 403;
            throw err;
          }
          if (Date.now() <= new Date(stored.expiresAt).getTime()) {
            if (stored.requestSha256 === requestSha256) {
              return stored.responsePayload as SnapMaster;
            }
            const err: any = new Error(`Idempotency key ${idempKey} already used with different payload`);
            err.httpStatus = 409;
            err.code = 'IDEMPOTENCY_PAYLOAD_MISMATCH';
            throw err;
          }
        }
      }

      const gameRef = this.db.collection('games').doc(snap.gameId);
      const gameDoc = await tx.get(gameRef);
      if (!gameDoc.exists) {
        const err: any = new Error(`Parent game ${snap.gameId} does not exist or is not owned by ${ownerId}`);
        err.httpStatus = 404;
        throw err;
      }
      const parentGame = gameDoc.data() as GameRecord;
      if (parentGame.ownerId && parentGame.ownerId !== ownerId) {
        const err: any = new Error(`Parent game ${snap.gameId} does not exist or is not owned by ${ownerId}`);
        err.httpStatus = 404;
        throw err;
      }
      if (parentGame.deletionStatus && parentGame.deletionStatus !== 'ACTIVE') {
        const err: any = new Error(`Game ${snap.gameId} is currently undergoing deletion (${parentGame.deletionStatus})`);
        err.httpStatus = 409;
        err.code = 'GAME_IS_DELETING';
        throw err;
      }

      if (snap.clipId) {
        const clipRef = this.db.collection('clips').doc(snap.clipId);
        const clipDoc = await tx.get(clipRef);
        if (!clipDoc.exists) {
          const err: any = new Error(`Clip ${snap.clipId} does not exist in game ${snap.gameId} or is not owned by ${ownerId}`);
          err.httpStatus = 404;
          throw err;
        }
        const parentClip = clipDoc.data() as ClipRecord;
        if ((parentClip.ownerId && parentClip.ownerId !== ownerId) || parentClip.gameId !== snap.gameId) {
          const err: any = new Error(`Clip ${snap.clipId} does not exist in game ${snap.gameId} or is not owned by ${ownerId}`);
          err.httpStatus = 404;
          throw err;
        }
      }

      const snapRef = this.db.collection('snaps').doc(snapId);
      const snapDoc = await tx.get(snapRef);
      if (snapDoc.exists) {
        const existingData = snapDoc.data() as SnapMaster | undefined;
        if (!existingData || (existingData.ownerId && existingData.ownerId !== ownerId)) {
          const err: any = new Error(`Cross-tenant document ID collision prevented for snaps/${snapId}`);
          err.httpStatus = 403;
          throw err;
        }
        return existingData;
      }

      const record: SnapMaster = {
        ...snap,
        snapId,
        ownerId,
        teamId: snap.teamId || `team_${ownerId}`,
        evidenceVersion:
          typeof snap.evidenceVersion === 'number' && snap.evidenceVersion >= 1
            ? snap.evidenceVersion
            : 1,
        recordVersion: 1,
        currentAnalysisRunId: snap.currentAnalysisRunId ?? null,
        segmentationStatus: snap.segmentationStatus || 'UNCONFIRMED',
        snapMomentSource: snap.snapMomentSource || 'DEFAULT_ESTIMATE',
        mediaVerificationLevel: snap.mediaVerificationLevel || 'MEDIA_METADATA_VERIFIED',
        classificationEvidence:
          snap.classificationEvidence || buildClassificationEvidenceMap(snap, 'UNANALYZED'),
        createdAt: snap.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      tx.set(snapRef, record);

      const newTotalSnaps = (parentGame.totalSnaps || 0) + 1;
      const isPending = isPendingAuditSnapRecord(record);
      const isTerminal = isTerminalAuditedSnapRecord(record);
      const isFailed = isFailedSnapRecord(record);
      const newPending = (parentGame.pendingQCSnaps || 0) + (isPending ? 1 : 0);
      const newAudited = (parentGame.auditedSnaps || 0) + (isTerminal ? 1 : 0);
      const newFailed = (parentGame.failedSnaps || 0) + (isFailed ? 1 : 0);
      const nextGameVersion = (parentGame.recordVersion || 1) + 1;

      tx.set(
        gameRef,
        {
          totalSnaps: newTotalSnaps,
          pendingQCSnaps: newPending,
          auditedSnaps: newAudited,
          failedSnaps: newFailed,
          recordVersion: nextGameVersion
        },
        { merge: true }
      );

      if (idempRef) {
        const idempRecord: IdempotencyRecord = {
          idempotencyKey: idempKey!,
          ownerId,
          operation: 'createSnap',
          requestSha256,
          responsePayload: record,
          statusCode: 201,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        };
        tx.set(idempRef, idempRecord);
      }

      return record;
    });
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
        ...(params.clip.filmIngestContext
          ? {
              filmIngestContext: params.clip.filmIngestContext,
              filmAngle: CAMERA_ANGLE_FILM_MAP[params.clip.filmIngestContext.cameraAngle]
            }
          : {}),
        notes: `Direct Cloud Storage film clip: ${params.clip.originalFilename}`
      });

      unanalyzedSnap.recordVersion = 1;

      const txResult = await this.db.runTransaction(async (tx) => {
        // Read parent game within transaction
        const gameRef = this.db.collection('games').doc(params.clip.gameId);
        const gameDoc = await tx.get(gameRef);
        if (gameDoc.exists) {
          const gameData = gameDoc.data() as GameRecord;
          if (gameData.deletionStatus && gameData.deletionStatus !== 'ACTIVE') {
            const err: any = new Error(`Game ${params.clip.gameId} is currently undergoing deletion (${gameData.deletionStatus})`);
            err.httpStatus = 409;
            err.code = 'GAME_IS_DELETING';
            throw err;
          }
        }

        const snapDoc = await tx.get(docRef);
        if (snapDoc.exists) {
          const existingData = snapDoc.data() as SnapMaster;
          if (existingData.ownerId && existingData.ownerId !== params.ownerId) {
            throw new Error(`Cross-tenant snapId collision for ${candidateId}`);
          }
          return { snap: existingData, created: false };
        }

        tx.set(docRef, unanalyzedSnap);

        if (gameDoc.exists) {
          const gameData = gameDoc.data() as GameRecord;
          tx.set(
            gameRef,
            {
              totalSnaps: (gameData.totalSnaps || 0) + 1,
              pendingQCSnaps: (gameData.pendingQCSnaps || 0) + 1,
              recordVersion: (gameData.recordVersion || 1) + 1
            },
            { merge: true }
          );
        }

        return { snap: unanalyzedSnap, created: true };
      });

      return txResult;
    })();

    this.snapCreationLocks.set(lockKey, task);
    try {
      return await task;
    } finally {
      this.snapCreationLocks.delete(lockKey);
    }
  }

  public static async updateSnap(
    ownerId: string,
    snapId: string,
    updates: Partial<SnapMaster>,
    reasonForChange?: string,
    reviewer: string = 'Coach Staff',
    options?: { expectedRecordVersion?: number; idempotencyKey?: string }
  ): Promise<SnapMaster | null> {
    const idempKey = options?.idempotencyKey;
    const requestPayload = { updates, reasonForChange, reviewer, expectedRecordVersion: options?.expectedRecordVersion };
    const requestSha256 = this.computePayloadSha256(requestPayload);

    return this.db.runTransaction(async (tx) => {
      const idempRef = idempKey
        ? this.db.collection('idempotencyKeys').doc(this.buildIdempotencyDocId(ownerId, 'updateSnap', idempKey))
        : null;
      if (idempRef) {
        const idempDoc = await tx.get(idempRef);
        if (idempDoc.exists) {
          const stored = idempDoc.data() as IdempotencyRecord;
          if (stored.ownerId !== ownerId || stored.operation !== 'updateSnap') {
            const err: any = new Error('Unauthorized idempotency key access');
            err.httpStatus = 403;
            throw err;
          }
          if (Date.now() <= new Date(stored.expiresAt).getTime()) {
            if (stored.requestSha256 === requestSha256) {
              return stored.responsePayload as SnapMaster;
            }
            const err: any = new Error(`Idempotency key ${idempKey} already used with different payload`);
            err.httpStatus = 409;
            err.code = 'IDEMPOTENCY_PAYLOAD_MISMATCH';
            throw err;
          }
        }
      }

      const snapRef = this.db.collection('snaps').doc(snapId);
      const snapDoc = await tx.get(snapRef);
      if (!snapDoc.exists) return null;
      const oldSnap = snapDoc.data() as SnapMaster | undefined;
      if (!oldSnap || (oldSnap.ownerId && oldSnap.ownerId !== ownerId)) return null;

      const gameRef = this.db.collection('games').doc(oldSnap.gameId);
      const gameDoc = await tx.get(gameRef);
      let parentGame: GameRecord | null = null;
      if (gameDoc.exists) {
        parentGame = gameDoc.data() as GameRecord;
        if (parentGame.deletionStatus && parentGame.deletionStatus !== 'ACTIVE') {
          const err: any = new Error(`Game ${oldSnap.gameId} is currently undergoing deletion (${parentGame.deletionStatus})`);
          err.httpStatus = 409;
          err.code = 'GAME_IS_DELETING';
          throw err;
        }
      }

      // Optimistic concurrency check
      const currentVersion = oldSnap.recordVersion ?? 1;
      if (
        options?.expectedRecordVersion !== undefined &&
        options.expectedRecordVersion !== currentVersion
      ) {
        const err: any = new Error(
          `CONCURRENCY_CONFLICT: Snap recordVersion mismatch. Current: ${currentVersion}, Expected: ${options.expectedRecordVersion}`
        );
        err.httpStatus = 409;
        err.code = 'CONCURRENCY_CONFLICT';
        throw err;
      }

      // Critical change protection for human-reviewed snaps
      const isAlreadyHumanReviewed =
        oldSnap.qcStatus === 'VALIDATED' ||
        oldSnap.auditCompletionSource === 'COACH_VALIDATED_MANUAL';

      const isOverwritingHumanReview =
        isAlreadyHumanReviewed &&
        ((updates.coverage !== undefined && updates.coverage !== oldSnap.coverage) ||
          (updates.front !== undefined && updates.front !== oldSnap.front) ||
          (updates.qcStatus !== undefined && updates.qcStatus !== oldSnap.qcStatus));

      const isOverwritingConfirmedTimeline =
        oldSnap.segmentationStatus === 'COACH_CONFIRMED' &&
        oldSnap.snapMomentSource === 'COACH' &&
        updates.snapMomentSeconds !== undefined &&
        Math.abs(updates.snapMomentSeconds - (oldSnap.snapMomentSeconds ?? 3)) > 0.01;

      if (
        options?.expectedRecordVersion === undefined &&
        (isOverwritingHumanReview || isOverwritingConfirmedTimeline) &&
        reviewer !== 'AI_PIPELINE'
      ) {
        const err: any = new Error(
          `CONCURRENCY_CONFLICT: expectedRecordVersion is required when mutating human-confirmed snap tactical/timeline fields to prevent silent overwrite.`
        );
        err.httpStatus = 409;
        err.code = 'CONCURRENCY_CONFLICT';
        throw err;
      }

      const now = new Date().toISOString();
      const revisionsToWrite: RevisionLogEntry[] = [];

      if (reasonForChange && updates.coverage && updates.coverage !== oldSnap.coverage) {
        const rev: RevisionLogEntry = {
          revisionId: `REV-${crypto.randomUUID()}`,
          snapId,
          gameId: oldSnap.gameId,
          ownerId,
          fieldName: 'coverage',
          oldValue: oldSnap.coverage,
          newValue: updates.coverage,
          oldConfidence: oldSnap.tacticalConfidence,
          newConfidence: updates.tacticalConfidence || 'CONFIRMED',
          reason: reasonForChange,
          reviewer,
          revisionDate: now
        };
        revisionsToWrite.push(rev);
        if (!updates.qcStatus) updates.qcStatus = 'RECLASSIFIED';
      }

      if (reasonForChange && updates.front && updates.front !== oldSnap.front) {
        const rev: RevisionLogEntry = {
          revisionId: `REV-${crypto.randomUUID()}`,
          snapId,
          gameId: oldSnap.gameId,
          ownerId,
          fieldName: 'front',
          oldValue: oldSnap.front,
          newValue: updates.front,
          oldConfidence: oldSnap.tacticalConfidence,
          newConfidence: updates.tacticalConfidence || 'CONFIRMED',
          reason: reasonForChange,
          reviewer,
          revisionDate: now
        };
        revisionsToWrite.push(rev);
        if (!updates.qcStatus) updates.qcStatus = 'RECLASSIFIED';
      }

      const oldEvidenceVersion =
        typeof oldSnap.evidenceVersion === 'number' && oldSnap.evidenceVersion >= 1
          ? oldSnap.evidenceVersion
          : 1;

      const startChanged =
        typeof updates.clipStartSeconds === 'number' &&
        Math.abs(updates.clipStartSeconds - oldSnap.clipStartSeconds) > 0.01;
      const momentChanged =
        typeof updates.snapMomentSeconds === 'number' &&
        Math.abs(updates.snapMomentSeconds - oldSnap.snapMomentSeconds) > 0.01;
      const endChanged =
        typeof updates.clipEndSeconds === 'number' &&
        Math.abs(updates.clipEndSeconds - oldSnap.clipEndSeconds) > 0.01;

      const isInitialMediaExtractionClamp =
        reviewer === 'AI_PIPELINE' &&
        updates.mediaProcessingStatus === 'MEDIA_READY' &&
        !startChanged &&
        !momentChanged &&
        !oldSnap.currentAnalysisRunId &&
        oldSnap.qcStatus === 'UPLOADED';

      const isTemporalEdit = (startChanged || momentChanged || endChanged) && !isInitialMediaExtractionClamp;

      if (isTemporalEdit) {
        if (options?.expectedRecordVersion === undefined) {
          const err: any = new Error(
            'VERSION_REQUIRED: A valid expectedRecordVersion is mandatory for temporal edits'
          );
          err.httpStatus = 409;
          err.code = 'VERSION_REQUIRED';
          throw err;
        }
        if (options.expectedRecordVersion !== currentVersion) {
          const err: any = new Error(
            `CONCURRENCY_CONFLICT: Snap recordVersion mismatch. Current: ${currentVersion}, Expected: ${options.expectedRecordVersion}`
          );
          err.httpStatus = 409;
          err.code = 'CONCURRENCY_CONFLICT';
          throw err;
        }

        const candidateWindow = {
          clipStartSeconds: updates.clipStartSeconds ?? oldSnap.clipStartSeconds,
          snapMomentSeconds: updates.snapMomentSeconds ?? oldSnap.snapMomentSeconds,
          clipEndSeconds: updates.clipEndSeconds ?? oldSnap.clipEndSeconds
        };
        if (
          candidateWindow.clipStartSeconds < 0 ||
          candidateWindow.snapMomentSeconds < candidateWindow.clipStartSeconds ||
          candidateWindow.clipEndSeconds < candidateWindow.snapMomentSeconds ||
          !Number.isFinite(candidateWindow.clipStartSeconds) ||
          !Number.isFinite(candidateWindow.snapMomentSeconds) ||
          !Number.isFinite(candidateWindow.clipEndSeconds)
        ) {
          const err: any = new Error(
            'INVALID_WINDOW: Temporal window must be finite, non-negative and ordered'
          );
          err.httpStatus = 400;
          err.code = 'INVALID_WINDOW';
          throw err;
        }

        const nextEvidenceVersion = oldEvidenceVersion + 1;
        const archiveId = `TEMP_HISTORY_${crypto.createHash('sha256').update(JSON.stringify([ownerId, snapId, String(nextEvidenceVersion)])).digest('hex')}`;
        const eventId = `TEMP_EVENT_${crypto.createHash('sha256').update(JSON.stringify([ownerId, snapId, String(nextEvidenceVersion)])).digest('hex')}`;

        const tacticalFields: Record<string, unknown> = {};
        for (const k of [
          'coverage', 'front', 'offensivePersonnel', 'defensivePersonnel',
          'motion', 'pressureType', 'formation', 'playType', 'runFamily',
          'passConcept', 'protection', 'boxCount', 'shellPre', 'rotation'
        ]) {
          tacticalFields[k] = (oldSnap as any)[k] ?? 'UNKNOWN';
        }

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

        const archiveRecord: TemporalArchive = {
          archiveId,
          snapId,
          gameId: oldSnap.gameId,
          ownerId,
          priorEvidenceVersion: oldEvidenceVersion,
          reason: (reasonForChange || 'Temporal window adjustment').trim(),
          actorUid: ownerId,
          supersededAt: now,
          previousWindow: {
            clipStartSeconds: oldSnap.clipStartSeconds,
            snapMomentSeconds: oldSnap.snapMomentSeconds,
            clipEndSeconds: oldSnap.clipEndSeconds
          },
          previousAiLineage: (oldSnap.aiLineage as any) || null,
          previousClassificationEvidence: (oldSnap.classificationEvidence as any) || null,
          previousVisualEvidenceLineage: (oldSnap.visualEvidenceLineage as any) || null,
          previousTacticalFields: tacticalFields,
          previousAnalysisRunId: oldSnap.currentAnalysisRunId || null,
          previousAuditVerified: Boolean(oldSnap.auditVerified),
          previousQcStatus: oldSnap.qcStatus,
          humanRevisionCount: revisionsToWrite.length
        };

        const changedFields: ('clipStartSeconds' | 'snapMomentSeconds' | 'clipEndSeconds')[] = [];
        if (startChanged) changedFields.push('clipStartSeconds');
        if (momentChanged) changedFields.push('snapMomentSeconds');
        if (endChanged) changedFields.push('clipEndSeconds');

        const invalidationEvent: TemporalInvalidationEvent = {
          eventId,
          snapId,
          gameId: oldSnap.gameId,
          ownerId,
          fromEvidenceVersion: oldEvidenceVersion,
          toEvidenceVersion: nextEvidenceVersion,
          createdAt: now,
          status: 'PENDING',
          domains: [
            'FRAMES', 'DETECTIONS', 'TRACKING', 'TRAJECTORIES', 'FORMATION', 'MOTION',
            'FRONT', 'COVERAGE', 'PRESSURE', 'RUN_PASS', 'TENDENCIES',
            'VULNERABILITIES', 'GAME_PLAN', 'EXPORTS'
          ],
          changedFields
        };

        const archiveRef = this.db.collection('temporalArchives').doc(archiveId);
        const outboxRef = this.db.collection('temporalOutbox').doc(eventId);
        tx.set(archiveRef, archiveRecord);
        tx.set(outboxRef, invalidationEvent);

        updates.evidenceVersion = nextEvidenceVersion;
        updates.currentAnalysisRunId = null;
        updates.aiLineage = {};
        updates.aiLineageHistory = prevHistory;
        updates.classificationEvidence = undefined;
        updates.visualEvidenceLineage = undefined;
        updates.aiAnalysisStatus = 'AI_PENDING';
        updates.auditVerified = false;
        updates.auditCompletionSource = 'INCOMPLETE';
        updates.isInconsistent = false;
        updates.inconsistencyReason = undefined;
        updates.firstMissingStage = 'MEDIA';
        updates.qcStatus = 'REVIEW_REQUIRED';
        updates.useInAnalytics = 'NO';
        updates.analyticsWeight = 0;
        updates.coverage = 'UNKNOWN';
        updates.front = 'UNKNOWN';
        updates.formation = 'UNKNOWN';
        updates.motion = 'UNKNOWN';

        if (momentChanged && reviewer !== 'AI_PIPELINE') {
          updates.snapMomentSource = updates.snapMomentSource || 'COACH';
          updates.segmentationStatus = updates.segmentationStatus || 'COACH_CONFIRMED';
        }
      }

      const effectiveEvidenceVersion =
        typeof updates.evidenceVersion === 'number' ? updates.evidenceVersion : oldEvidenceVersion;

      if (Array.isArray(updates.extractedFrames) && updates.extractedFrames.length > 0) {
        updates.extractedFrames = updates.extractedFrames.map((f) => ({
          ...f,
          evidenceVersion: effectiveEvidenceVersion
        }));
      }

      if (
        reviewer !== 'AI_PIPELINE' &&
        updates.qcStatus &&
        TERMINAL_AUDITED_STATUSES.includes(updates.qcStatus) &&
        oldSnap.auditVerified !== true
      ) {
        updates.auditVerified = false;
        updates.auditCompletionSource = 'COACH_VALIDATED_MANUAL';
      }

      const nextRecordVersion = currentVersion + 1;
      const mergedSnap: SnapMaster = {
        ...oldSnap,
        ...updates,
        evidenceVersion: effectiveEvidenceVersion,
        recordVersion: nextRecordVersion,
        snapId,
        ownerId,
        updatedAt: now
      };

      if (isTemporalEdit) {
        mergedSnap.classificationEvidence = undefined;
        mergedSnap.visualEvidenceLineage = undefined;
      } else if (!updates.classificationEvidence) {
        const existingMap = oldSnap.classificationEvidence || {};
        const nextMap = buildClassificationEvidenceMap(mergedSnap, 'BACKFILLED', existingMap);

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

      tx.set(snapRef, mergedSnap, { merge: true });

      for (const rev of revisionsToWrite) {
        const revRef = this.db.collection('revisions').doc(rev.revisionId);
        tx.set(revRef, rev);
      }

      // Update parent game counters if qcStatus changed
      if (parentGame && gameRef) {
        const oldPending = isPendingAuditSnapRecord(oldSnap) ? 1 : 0;
        const newPending = isPendingAuditSnapRecord(mergedSnap) ? 1 : 0;
        const oldAudited = isTerminalAuditedSnapRecord(oldSnap) ? 1 : 0;
        const newAudited = isTerminalAuditedSnapRecord(mergedSnap) ? 1 : 0;
        const oldValidated = (oldSnap.qcStatus === 'VALIDATED' || oldSnap.qcStatus === 'RECLASSIFIED') ? 1 : 0;
        const newValidated = (mergedSnap.qcStatus === 'VALIDATED' || mergedSnap.qcStatus === 'RECLASSIFIED') ? 1 : 0;
        const oldFailed = isFailedSnapRecord(oldSnap) ? 1 : 0;
        const newFailed = isFailedSnapRecord(mergedSnap) ? 1 : 0;

        const deltaPending = newPending - oldPending;
        const deltaAudited = newAudited - oldAudited;
        const deltaValidated = newValidated - oldValidated;
        const deltaFailed = newFailed - oldFailed;

        if (deltaPending !== 0 || deltaAudited !== 0 || deltaValidated !== 0 || deltaFailed !== 0) {
          tx.set(
            gameRef,
            {
              pendingQCSnaps: Math.max(0, (parentGame.pendingQCSnaps || 0) + deltaPending),
              auditedSnaps: Math.max(0, (parentGame.auditedSnaps || 0) + deltaAudited),
              validatedSnaps: Math.max(0, (parentGame.validatedSnaps || 0) + deltaValidated),
              failedSnaps: Math.max(0, (parentGame.failedSnaps || 0) + deltaFailed),
              recordVersion: (parentGame.recordVersion || 1) + 1
            },
            { merge: true }
          );
        }
      }

      if (idempRef) {
        const idempRecord: IdempotencyRecord = {
          idempotencyKey: idempKey!,
          ownerId,
          operation: 'updateSnap',
          requestSha256,
          responsePayload: mergedSnap,
          statusCode: 200,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        };
        tx.set(idempRef, idempRecord);
      }

      return mergedSnap;
    });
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

  // ---------------- SAFE CASCADE DELETION STATE MACHINE (S3.2 & S3.3) ----------------
  public static async getDeletionPlan(
    ownerId: string,
    gameId: string
  ): Promise<DeletionPlanRecord | null> {
    const planId = `DEL-PLAN-${gameId}`;
    return this.getDeletionPlanById(ownerId, planId);
  }

  public static async getDeletionPlanById(
    ownerId: string,
    planId: string
  ): Promise<DeletionPlanRecord | null> {
    const doc = await this.db.collection('deletionPlans').doc(planId).get();
    if (!doc.exists) return null;
    const plan = doc.data() as DeletionPlanRecord | undefined;
    if (!plan || (plan.ownerId && plan.ownerId !== ownerId)) return null;
    return plan;
  }

  public static async updateDeletionPlanCleanupSummary(
    ownerId: string,
    planId: string,
    summary: GcsCleanupSummary
  ): Promise<void> {
    const doc = await this.db.collection('deletionPlans').doc(planId).get();
    if (!doc.exists) return;
    const plan = doc.data() as DeletionPlanRecord;
    if (plan.ownerId !== ownerId) return;

    await this.db.collection('deletionPlans').doc(planId).set(
      {
        gcsCleanupSummary: summary,
        storageCleanupScheduled: summary.status !== 'CLEANUP_COMPLETE',
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
  }

  public static async requestGameDeletion(
    ownerId: string,
    gameId: string,
    idempotencyKey?: string
  ): Promise<{ plan: DeletionPlanRecord; game: GameRecord }> {
    const planId = `DEL-PLAN-${gameId}`;
    const idempKey = idempotencyKey;
    const requestSha256 = this.computePayloadSha256({ gameId, operation: 'requestGameDeletion' });

    // Step 1: Run transaction on games/${gameId} to lock state and set DELETE_REQUESTED
    const game = await this.db.runTransaction(async (tx) => {
      const idempRef = idempKey
        ? this.db.collection('idempotencyKeys').doc(this.buildIdempotencyDocId(ownerId, 'requestGameDeletion', idempKey))
        : null;
      if (idempRef) {
        const idempDoc = await tx.get(idempRef);
        if (idempDoc.exists) {
          const stored = idempDoc.data() as IdempotencyRecord;
          if (stored.ownerId !== ownerId || stored.operation !== 'requestGameDeletion') {
            const err: any = new Error('Unauthorized idempotency key access');
            err.httpStatus = 403;
            throw err;
          }
          if (Date.now() <= new Date(stored.expiresAt).getTime()) {
            if (stored.requestSha256 === requestSha256) {
              return stored.responsePayload as GameRecord;
            }
            const err: any = new Error(`Idempotency key ${idempKey} already used with different payload`);
            err.httpStatus = 409;
            err.code = 'IDEMPOTENCY_PAYLOAD_MISMATCH';
            throw err;
          }
        }
      }

      const gameRef = this.db.collection('games').doc(gameId);
      const gameDoc = await tx.get(gameRef);
      if (!gameDoc.exists) {
        const err: any = new Error(`Game ${gameId} not found`);
        err.httpStatus = 404;
        throw err;
      }
      const existing = gameDoc.data() as GameRecord;
      if (existing.ownerId && existing.ownerId !== ownerId) {
        const err: any = new Error(`Game ${gameId} is not owned by ${ownerId}`);
        err.httpStatus = 403;
        throw err;
      }

      if (existing.deletionStatus === 'DELETED') {
        return existing;
      }

      const updatedGame: GameRecord = {
        ...existing,
        deletionStatus: 'DELETE_REQUESTED',
        recordVersion: (existing.recordVersion || 1) + 1
      };
      tx.set(gameRef, updatedGame, { merge: true });

      if (idempRef) {
        const idempRecord: IdempotencyRecord = {
          idempotencyKey: idempKey!,
          ownerId,
          operation: 'requestGameDeletion',
          requestSha256,
          responsePayload: updatedGame,
          statusCode: 200,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        };
        tx.set(idempRef, idempRecord);
      }

      return updatedGame;
    });

    // Step 2: Check if deletion plan already exists
    const existingPlan = await this.getDeletionPlan(ownerId, gameId);
    if (existingPlan) {
      return { plan: existingPlan, game };
    }

    // Step 3: Discover all child entities belonging to this owner and game
    const [
      clipsSnap,
      snapsSnap,
      obsSnap,
      tacSnap,
      qcSnap,
      revSnap,
      trajSnap,
      artsSnap
    ] = await Promise.all([
      this.db.collection('clips').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get(),
      this.db.collection('snaps').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get(),
      this.db.collection('observations').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get(),
      this.db.collection('tacticalAnalyses').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get(),
      this.db.collection('qcReviews').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get(),
      this.db.collection('revisions').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get(),
      this.db.collection('trajectoryReferences').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get(),
      this.db.collection('gcsArtifactReferences').where('ownerId', '==', ownerId).where('gameId', '==', gameId).get()
    ]);

    // Safety Invariant: NEVER include GOLD or HOLDOUT items in deletion plans.
    // Archive them safely so they do not become orphans when game is deleted.
    const goldTrajectoryRefs = trajSnap.docs
      .map((d) => d.data() as TrajectoryReferenceRecord)
      .filter((tr) => tr.contractVersion.includes('GOLD') || tr.contractVersion.includes('HOLDOUT'));

    for (const goldRef of goldTrajectoryRefs) {
      await this.db.collection('trajectoryReferences').doc(goldRef.trajectoryRefId).set(
        {
          isArchived: true,
          archivedGameId: gameId,
          archivedSnapId: goldRef.snapId,
          archivedAt: new Date().toISOString()
        },
        { merge: true }
      );
    }

    const safeTrajectoryRefIds = trajSnap.docs
      .map((d) => d.data() as TrajectoryReferenceRecord)
      .filter((tr) => !tr.contractVersion.includes('GOLD') && !tr.contractVersion.includes('HOLDOUT'))
      .map((tr) => tr.trajectoryRefId);

    // Collect all candidate physical storage objects before Firestore metadata is deleted
    const targetStorageObjects: StorageDeletionCandidate[] = [];
    const seenStoragePaths = new Set<string>();

    for (const d of clipsSnap.docs) {
      const c = d.data() as ClipRecord;
      if (c.storageBucket && c.storageObjectPath && !seenStoragePaths.has(c.storageObjectPath)) {
        seenStoragePaths.add(c.storageObjectPath);
        targetStorageObjects.push({
          bucket: c.storageBucket,
          path: c.storageObjectPath,
          isGold: false,
          entityId: c.clipId
        });
      }
    }

    for (const d of snapsSnap.docs) {
      const s = d.data() as SnapMaster;
      if (s.snapClipObjectPath && !seenStoragePaths.has(s.snapClipObjectPath)) {
        seenStoragePaths.add(s.snapClipObjectPath);
        targetStorageObjects.push({
          bucket: GCPConfig.getBucketName() || 'analise-de-videos-vqc',
          path: s.snapClipObjectPath,
          isGold: false,
          entityId: s.snapId
        });
      }
      if (Array.isArray(s.extractedFrames)) {
        for (const f of s.extractedFrames) {
          if (f.storageObjectPath && !seenStoragePaths.has(f.storageObjectPath)) {
            seenStoragePaths.add(f.storageObjectPath);
            targetStorageObjects.push({
              bucket: f.storageBucket || GCPConfig.getBucketName() || 'analise-de-videos-vqc',
              path: f.storageObjectPath,
              isGold: false,
              entityId: `${s.snapId}_f${f.index}`
            });
          }
        }
      }
    }

    for (const d of trajSnap.docs) {
      const tr = d.data() as TrajectoryReferenceRecord;
      if (tr.storageBucket && tr.storageObjectPath && !seenStoragePaths.has(tr.storageObjectPath)) {
        seenStoragePaths.add(tr.storageObjectPath);
        const isGold =
          tr.contractVersion.includes('GOLD') ||
          tr.contractVersion.includes('HOLDOUT') ||
          (tr.reviewStatus === 'HUMAN_CONFIRMED' && tr.contractVersion.includes('GOLD'));
        targetStorageObjects.push({
          bucket: tr.storageBucket,
          path: tr.storageObjectPath,
          isGold: Boolean(isGold),
          entityId: tr.trajectoryRefId,
          generation: tr.objectGeneration
        });
      }
    }

    for (const d of artsSnap.docs) {
      const a = d.data() as GcsArtifactReferenceRecord;
      if (a.storageBucket && a.storageObjectPath && !seenStoragePaths.has(a.storageObjectPath)) {
        seenStoragePaths.add(a.storageObjectPath);
        const isGold =
          a.reviewStatus === 'GOLD' ||
          a.reviewStatus === 'HOLDOUT' ||
          a.contractVersion.includes('GOLD') ||
          a.contractVersion.includes('HOLDOUT');
        targetStorageObjects.push({
          bucket: a.storageBucket,
          path: a.storageObjectPath,
          isGold: Boolean(isGold),
          entityId: a.referenceId,
          generation: a.objectGeneration
        });
      }
    }

    const plan: DeletionPlanRecord = {
      planId,
      gameId,
      ownerId,
      status: 'DELETE_REQUESTED',
      targetEntities: {
        clipIds: clipsSnap.docs.map((d) => d.id),
        snapIds: snapsSnap.docs.map((d) => d.id),
        observationIds: obsSnap.docs.map((d) => d.id),
        tacticalAnalysisIds: tacSnap.docs.map((d) => d.id),
        qcReviewIds: qcSnap.docs.map((d) => d.id),
        revisionIds: revSnap.docs.map((d) => d.id),
        trajectoryRefIds: safeTrajectoryRefIds
      },
      deletedCounts: {
        snaps: 0,
        clips: 0,
        observations: 0,
        tacticalAnalyses: 0,
        qcReviews: 0,
        revisions: 0,
        trajectoryRefs: 0
      },
      failedEntities: [],
      storageCleanupScheduled: true, // S3.3 integrated physical cleanup
      targetStorageObjects,
      schemaVersion: CANONICAL_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    await this.db.collection('deletionPlans').doc(planId).set(plan);
    return { plan, game };
  }

  public static async executeCascadeDeletionPlan(
    ownerId: string,
    planId: string,
    options?: { simulateFailureAtCount?: number }
  ): Promise<DeletionPlanRecord> {
    const planRef = this.db.collection('deletionPlans').doc(planId);
    const planDoc = await planRef.get();
    if (!planDoc.exists) {
      const err: any = new Error(`Deletion plan ${planId} not found`);
      err.httpStatus = 404;
      throw err;
    }
    const plan = planDoc.data() as DeletionPlanRecord;
    if (plan.ownerId !== ownerId) {
      const err: any = new Error(`Deletion plan ${planId} is not owned by ${ownerId}`);
      err.httpStatus = 403;
      throw err;
    }

    if (plan.status === 'DELETED') {
      return plan;
    }

    // Transition to DELETING
    plan.status = 'DELETING';
    plan.updatedAt = new Date().toISOString();
    await planRef.set(plan, { merge: true });
    await this.db.collection('games').doc(plan.gameId).set({ deletionStatus: 'DELETING' }, { merge: true });

    let processedCount = 0;
    const failThreshold = options?.simulateFailureAtCount;

    const deleteGroup = async (
      collectionName: string,
      ids: string[],
      countKey: keyof typeof plan.deletedCounts,
      entityType: string
    ) => {
      for (const id of ids) {
        if (failThreshold !== undefined && processedCount >= failThreshold) {
          plan.failedEntities.push({
            entityType,
            entityId: id,
            error: 'Simulated pipeline failure during cascade batch deletion'
          });
          continue;
        }

        try {
          const docRef = this.db.collection(collectionName).doc(id);
          const docSnap = await docRef.get();
          if (docSnap.exists) {
            const data = docSnap.data() as { ownerId?: string };
            if (data && data.ownerId && data.ownerId !== ownerId) {
              plan.failedEntities.push({
                entityType,
                entityId: id,
                error: `Cross-tenant deletion prohibited for ${collectionName}/${id}`
              });
              continue;
            }
            await docRef.delete();
            plan.deletedCounts[countKey] = (plan.deletedCounts[countKey] || 0) + 1;
            processedCount++;
          }
        } catch (e: any) {
          plan.failedEntities.push({
            entityType,
            entityId: id,
            error: e.message || 'Unknown deletion error'
          });
        }
      }
    };

    // Process leaf collections first
    await deleteGroup('observations', plan.targetEntities.observationIds, 'observations', 'RawObservation');
    await deleteGroup('tacticalAnalyses', plan.targetEntities.tacticalAnalysisIds, 'tacticalAnalyses', 'TacticalAnalysis');
    await deleteGroup('qcReviews', plan.targetEntities.qcReviewIds, 'qcReviews', 'QCReview');
    await deleteGroup('revisions', plan.targetEntities.revisionIds, 'revisions', 'RevisionLogEntry');
    await deleteGroup('trajectoryReferences', plan.targetEntities.trajectoryRefIds, 'trajectoryRefs', 'TrajectoryReferenceRecord');
    await deleteGroup('snaps', plan.targetEntities.snapIds, 'snaps', 'SnapMaster');
    await deleteGroup('clips', plan.targetEntities.clipIds, 'clips', 'ClipRecord');

    // Check if any failures occurred
    if (plan.failedEntities.length > 0) {
      plan.status = 'DELETE_PARTIAL';
      plan.updatedAt = new Date().toISOString();
      await planRef.set(plan);
      await this.db.collection('games').doc(plan.gameId).set({ deletionStatus: 'DELETE_PARTIAL' }, { merge: true });
      return plan;
    }

    // Complete deletion
    plan.status = 'DELETED';
    plan.completedAt = new Date().toISOString();
    plan.updatedAt = new Date().toISOString();
    await planRef.set(plan);

    // Transition game to DELETED
    await this.db.collection('games').doc(plan.gameId).set(
      {
        deletionStatus: 'DELETED',
        recordVersion: 999999,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );

    return plan;
  }

  public static async resumeGameDeletion(
    ownerId: string,
    gameId: string
  ): Promise<DeletionPlanRecord> {
    const plan = await this.getDeletionPlan(ownerId, gameId);
    if (!plan) {
      const err: any = new Error(`No deletion plan found for game ${gameId}`);
      err.httpStatus = 404;
      throw err;
    }
    if (plan.status === 'DELETED') {
      return plan;
    }
    // Clear failed entities list to retry failed ones
    plan.failedEntities = [];
    await this.db.collection('deletionPlans').doc(plan.planId).set(plan);
    return this.executeCascadeDeletionPlan(ownerId, plan.planId);
  }

  public static async deleteGame(ownerId: string, gameId: string): Promise<boolean> {
    const result = await this.requestGameDeletion(ownerId, gameId);
    const completedPlan = await this.executeCascadeDeletionPlan(ownerId, result.plan.planId);
    return completedPlan.status === 'DELETED';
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
  // ---------------- TRAJECTORY REFERENCES (S3.1 & S3.2) ----------------
  public static async createTrajectoryReference(
    ownerId: string,
    record: TrajectoryReferenceRecord,
    options?: { idempotencyKey?: string }
  ): Promise<TrajectoryReferenceRecord> {
    const idempKey = options?.idempotencyKey;
    const requestPayload = record;
    const requestSha256 = this.computePayloadSha256(requestPayload);

    return this.db.runTransaction(async (tx) => {
      const idempRef = idempKey
        ? this.db.collection('idempotencyKeys').doc(this.buildIdempotencyDocId(ownerId, 'createTrajectoryReference', idempKey))
        : null;
      if (idempRef) {
        const idempDoc = await tx.get(idempRef);
        if (idempDoc.exists) {
          const stored = idempDoc.data() as IdempotencyRecord;
          if (stored.ownerId !== ownerId || stored.operation !== 'createTrajectoryReference') {
            const err: any = new Error('Unauthorized idempotency key access');
            err.httpStatus = 403;
            throw err;
          }
          if (Date.now() <= new Date(stored.expiresAt).getTime()) {
            if (stored.requestSha256 === requestSha256) {
              return stored.responsePayload as TrajectoryReferenceRecord;
            }
            const err: any = new Error(`Idempotency key ${idempKey} already used with different payload`);
            err.httpStatus = 409;
            err.code = 'IDEMPOTENCY_PAYLOAD_MISMATCH';
            throw err;
          }
        }
      }

      // If parent snap exists, verify ownership
      const snapRef = this.db.collection('snaps').doc(record.snapId);
      const snapDoc = await tx.get(snapRef);
      if (snapDoc.exists) {
        const snapData = snapDoc.data() as SnapMaster;
        if (snapData.ownerId && snapData.ownerId !== ownerId) {
          const err: any = new Error(`Snap ${record.snapId} is not owned by ${ownerId}`);
          err.httpStatus = 403;
          throw err;
        }
      }

      // If parent game exists, verify ownership and non-deleting status
      if (record.gameId) {
        const gameRef = this.db.collection('games').doc(record.gameId);
        const gameDoc = await tx.get(gameRef);
        if (gameDoc.exists) {
          const gameData = gameDoc.data() as GameRecord;
          if (gameData.ownerId && gameData.ownerId !== ownerId) {
            const err: any = new Error(`Game ${record.gameId} is not owned by ${ownerId}`);
            err.httpStatus = 403;
            throw err;
          }
          if (gameData.deletionStatus && gameData.deletionStatus !== 'ACTIVE') {
            const err: any = new Error(`Game ${record.gameId} is currently undergoing deletion (${gameData.deletionStatus})`);
            err.httpStatus = 409;
            err.code = 'GAME_IS_DELETING';
            throw err;
          }
        }
      }

      const trajRef = this.db.collection('trajectoryReferences').doc(record.trajectoryRefId);
      const existingTraj = await tx.get(trajRef);
      if (existingTraj.exists) {
        const existingData = existingTraj.data() as TrajectoryReferenceRecord;
        if (existingData.ownerId && existingData.ownerId !== ownerId) {
          const err: any = new Error(
            `Cross-tenant document collision for trajectoryReferences/${record.trajectoryRefId}`
          );
          err.httpStatus = 403;
          throw err;
        }
        return existingData;
      }

      // Safety Invariant: uncertified trajectory references always have canUseInTacticalAnalysis: false
      const safeRecord: TrajectoryReferenceRecord = {
        ...record,
        ownerId,
        canUseInTacticalAnalysis: false
      };

      tx.set(trajRef, safeRecord);

      // Attach reference to snap if it exists
      if (snapDoc.exists) {
        tx.set(
          snapRef,
          {
            trajectoryReference: safeRecord,
            updatedAt: new Date().toISOString()
          },
          { merge: true }
        );
      }

      if (idempRef) {
        const idempRecord: IdempotencyRecord = {
          idempotencyKey: idempKey!,
          ownerId,
          operation: 'createTrajectoryReference',
          requestSha256,
          responsePayload: safeRecord,
          statusCode: 201,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
        };
        tx.set(idempRef, idempRecord);
      }

      return safeRecord;
    });
  }

  public static async getTrajectoryReferences(
    ownerId: string,
    snapId: string
  ): Promise<TrajectoryReferenceRecord[]> {
    const snap = await this.db
      .collection('trajectoryReferences')
      .where('ownerId', '==', ownerId)
      .where('snapId', '==', snapId)
      .get();
    return snap.docs.map((d) => d.data() as TrajectoryReferenceRecord);
  }

  public static async getTrajectoryReferenceById(
    ownerId: string,
    refId: string
  ): Promise<TrajectoryReferenceRecord | null> {
    const doc = await this.db.collection('trajectoryReferences').doc(refId).get();
    if (!doc.exists) return null;
    const data = doc.data() as TrajectoryReferenceRecord | undefined;
    if (!data || data.ownerId !== ownerId) return null;
    return data;
  }

  public static async getTrajectoryReferencesByGame(
    ownerId: string,
    gameId: string
  ): Promise<TrajectoryReferenceRecord[]> {
    const snap = await this.db
      .collection('trajectoryReferences')
      .where('ownerId', '==', ownerId)
      .where('gameId', '==', gameId)
      .get();
    return snap.docs.map((d) => d.data() as TrajectoryReferenceRecord);
  }

  // ---------------- HYBRID GCS ARTIFACT REFERENCES (S3.3) ----------------
  public static async isStoragePathShared(
    ownerId: string,
    storageObjectPath: string,
    excludeGameId: string
  ): Promise<boolean> {
    const clipsQuery = await this.db
      .collection('clips')
      .where('ownerId', '==', ownerId)
      .where('storageObjectPath', '==', storageObjectPath)
      .get();
    for (const d of clipsQuery.docs) {
      const c = d.data() as ClipRecord;
      if (c.gameId !== excludeGameId) return true;
    }

    const snapsSubclip = await this.db
      .collection('snaps')
      .where('ownerId', '==', ownerId)
      .where('snapClipObjectPath', '==', storageObjectPath)
      .get();
    for (const d of snapsSubclip.docs) {
      const s = d.data() as SnapMaster;
      if (s.gameId !== excludeGameId) return true;
    }

    const artsQuery = await this.db
      .collection('gcsArtifactReferences')
      .where('ownerId', '==', ownerId)
      .where('storageObjectPath', '==', storageObjectPath)
      .get();
    for (const d of artsQuery.docs) {
      const a = d.data() as GcsArtifactReferenceRecord;
      if (a.gameId !== excludeGameId) return true;
    }

    const trajQuery = await this.db
      .collection('trajectoryReferences')
      .where('ownerId', '==', ownerId)
      .where('storageObjectPath', '==', storageObjectPath)
      .get();
    for (const d of trajQuery.docs) {
      const t = d.data() as TrajectoryReferenceRecord;
      if (t.gameId !== excludeGameId) return true;
    }

    return false;
  }

  public static async createArtifactReference(
    ownerId: string,
    record: GcsArtifactReferenceRecord,
    options?: { idempotencyKey?: string }
  ): Promise<GcsArtifactReferenceRecord> {
    const idempKey = options?.idempotencyKey;
    const requestSha256 = this.computePayloadSha256(record);

    return this.db.runTransaction(async (tx) => {
      const idempRef = idempKey
        ? this.db.collection('idempotencyKeys').doc(this.buildIdempotencyDocId(ownerId, 'createArtifactReference', idempKey))
        : null;
      if (idempRef) {
        const idempDoc = await tx.get(idempRef);
        if (idempDoc.exists) {
          const stored = idempDoc.data() as IdempotencyRecord;
          if (stored.ownerId !== ownerId || stored.operation !== 'createArtifactReference') {
            const err: any = new Error('Unauthorized idempotency access');
            err.httpStatus = 403;
            throw err;
          }
          if (Date.now() <= new Date(stored.expiresAt).getTime()) {
            if (stored.requestSha256 === requestSha256) {
              return stored.responsePayload as GcsArtifactReferenceRecord;
            }
            const err: any = new Error(`Idempotency key ${idempKey} already used with different payload`);
            err.httpStatus = 409;
            err.code = 'IDEMPOTENCY_PAYLOAD_MISMATCH';
            throw err;
          }
        }
      }

      // Check parent game
      const gameRef = this.db.collection('games').doc(record.gameId);
      const gameDoc = await tx.get(gameRef);
      if (!gameDoc.exists) {
        const err: any = new Error(`Game ${record.gameId} not found`);
        err.httpStatus = 404;
        throw err;
      }
      const gameData = gameDoc.data() as GameRecord;
      if (gameData.ownerId && gameData.ownerId !== ownerId) {
        const err: any = new Error(`Game ${record.gameId} not accessible`);
        err.httpStatus = 403;
        throw err;
      }
      if (gameData.deletionStatus && gameData.deletionStatus !== 'ACTIVE') {
        const err: any = new Error(`Game ${record.gameId} is currently undergoing deletion (${gameData.deletionStatus})`);
        err.httpStatus = 409;
        err.code = 'GAME_IS_DELETING';
        throw err;
      }

      // Check snap if specified
      if (record.snapId) {
        const snapRef = this.db.collection('snaps').doc(record.snapId);
        const snapDoc = await tx.get(snapRef);
        if (snapDoc.exists) {
          const snapData = snapDoc.data() as SnapMaster;
          if (snapData.ownerId && snapData.ownerId !== ownerId) {
            const err: any = new Error(`Snap ${record.snapId} not accessible`);
            err.httpStatus = 403;
            throw err;
          }
        }
      }

      // Check document collision
      const artRef = this.db.collection('gcsArtifactReferences').doc(record.referenceId);
      const existingDoc = await tx.get(artRef);
      if (existingDoc.exists) {
        const existingData = existingDoc.data() as GcsArtifactReferenceRecord;
        if (existingData.ownerId && existingData.ownerId !== ownerId) {
          const err: any = new Error('Cross-tenant document collision');
          err.httpStatus = 403;
          throw err;
        }
        return existingData;
      }

      tx.set(artRef, record);

      if (idempRef) {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
        const idempRecord: IdempotencyRecord = {
          idempotencyKey: idempKey!,
          ownerId,
          operation: 'createArtifactReference',
          requestSha256,
          responsePayload: JSON.parse(JSON.stringify(record)),
          statusCode: 201,
          createdAt: now.toISOString(),
          expiresAt
        };
        tx.set(idempRef, idempRecord);
      }

      return record;
    });
  }

  public static async getArtifactReferenceById(ownerId: string, referenceId: string): Promise<GcsArtifactReferenceRecord | null> {
    const doc = await this.db.collection('gcsArtifactReferences').doc(referenceId).get();
    if (!doc.exists) return null;
    const data = doc.data() as GcsArtifactReferenceRecord | undefined;
    if (!data || data.ownerId !== ownerId) return null;
    return data;
  }

  public static async getArtifactReferencesByGame(ownerId: string, gameId: string): Promise<GcsArtifactReferenceRecord[]> {
    const snap = await this.db
      .collection('gcsArtifactReferences')
      .where('ownerId', '==', ownerId)
      .where('gameId', '==', gameId)
      .get();
    return snap.docs.map((d) => d.data() as GcsArtifactReferenceRecord);
  }

  public static async getArtifactReferencesBySnap(ownerId: string, snapId: string): Promise<GcsArtifactReferenceRecord[]> {
    const snap = await this.db
      .collection('gcsArtifactReferences')
      .where('ownerId', '==', ownerId)
      .where('snapId', '==', snapId)
      .get();
    return snap.docs.map((d) => d.data() as GcsArtifactReferenceRecord);
  }

  // ---------------- S3.4 TEMPORAL LINEAGE & TIMELINE AUDIT ----------------
  public static mapSnapMasterToTemporalSnap(snap: SnapMaster): TemporalSnap {
    const tacticalFields: Record<string, unknown> = {};
    for (const k of [
      'coverage', 'front', 'offensivePersonnel', 'defensivePersonnel',
      'motion', 'pressureType', 'formation', 'playType', 'runFamily',
      'passConcept', 'protection', 'boxCount', 'shellPre', 'rotation'
    ]) {
      tacticalFields[k] = (snap as any)[k] ?? 'UNKNOWN';
    }

    return {
      snapId: snap.snapId,
      gameId: snap.gameId || '',
      ownerId: snap.ownerId ?? null,
      clipStartSeconds: snap.clipStartSeconds,
      snapMomentSeconds: snap.snapMomentSeconds,
      clipEndSeconds: snap.clipEndSeconds,
      recordVersion: snap.recordVersion ?? 1,
      evidenceVersion: snap.evidenceVersion ?? 1,
      qcStatus: snap.qcStatus,
      auditVerified: Boolean(snap.auditVerified),
      auditCompletionSource: snap.auditCompletionSource ?? 'INCOMPLETE',
      aiAnalysisStatus: snap.aiAnalysisStatus || 'AI_PENDING',
      aiLineage: (snap.aiLineage as any) ?? null,
      aiLineageHistory: (snap.aiLineageHistory as any) ?? [],
      currentAnalysisRunId: snap.currentAnalysisRunId ?? null,
      classificationEvidence: (snap.classificationEvidence as any) ?? null,
      visualEvidenceLineage: (snap.visualEvidenceLineage as any) ?? null,
      tacticalFields,
      revisions: [],
      updatedAt: snap.updatedAt || new Date().toISOString()
    };
  }

  public static mapTemporalSnapToSnapUpdates(temporalSnap: TemporalSnap): Partial<SnapMaster> {
    const updates: any = {
      clipStartSeconds: temporalSnap.clipStartSeconds,
      snapMomentSeconds: temporalSnap.snapMomentSeconds,
      clipEndSeconds: temporalSnap.clipEndSeconds,
      recordVersion: temporalSnap.recordVersion,
      evidenceVersion: temporalSnap.evidenceVersion,
      qcStatus: temporalSnap.qcStatus,
      auditVerified: temporalSnap.auditVerified,
      auditCompletionSource: temporalSnap.auditCompletionSource,
      aiAnalysisStatus: temporalSnap.aiAnalysisStatus,
      aiLineage: temporalSnap.aiLineage,
      currentAnalysisRunId: temporalSnap.currentAnalysisRunId,
      classificationEvidence: temporalSnap.classificationEvidence,
      visualEvidenceLineage: temporalSnap.visualEvidenceLineage,
      useInAnalytics: 'NO',
      analyticsWeight: 0,
      updatedAt: temporalSnap.updatedAt
    };
    for (const [k, v] of Object.entries(temporalSnap.tacticalFields)) {
      updates[k] = v;
    }
    return updates;
  }

  public static async changeSnapTemporalWindow(
    ownerId: string,
    req: TemporalChangeRequest
  ): Promise<TemporalOutcome> {
    if (req.actorUid !== ownerId) {
      throw new S3TemporalError('UNAUTHORIZED', 'Actor UID mismatch');
    }
    const store = new FirestoreTemporalStore(this.db);
    return changeSnapTemporalWindow(store, req);
  }

  public static async getTemporalArchives(
    ownerId: string,
    snapId: string
  ): Promise<TemporalArchive[]> {
    const snap = await this.db
      .collection('temporalArchives')
      .where('ownerId', '==', ownerId)
      .where('snapId', '==', snapId)
      .get();
    return snap.docs.map((d: any) => d.data() as TemporalArchive);
  }

  public static async getTemporalOutbox(
    ownerId: string,
    snapId?: string
  ): Promise<TemporalInvalidationEvent[]> {
    let q = this.db.collection('temporalOutbox').where('ownerId', '==', ownerId);
    if (snapId) {
      q = q.where('snapId', '==', snapId);
    }
    const snap = await q.get();
    return snap.docs.map((d: any) => d.data() as TemporalInvalidationEvent);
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
    // One-time migration of the prior default. Do not clobber explicit nondefault models.
    if (existing.geminiDeepModel === 'gemini-2.5-pro') {
      const migrated = {...existing,geminiDeepModel:'gemini-3.1-pro-preview'};
      await this.db.collection('engineConfigs').doc(ownerId).set({
        geminiDeepModel:'gemini-3.1-pro-preview'
      },{merge:true});
      return migrated;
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

    const eligibleSnaps = filterCurrentVerifiedSnaps(snaps);
    const includeLimited = engineConfig.includeExploratoryMedium ?? true;
    const tendencies = TendencyEngine.computeTendencies(
      eligibleSnaps,
      ruleLibrary,
      engineConfig,
      filterOpponent,
      includeLimited
    ).map((t) => ({ ...t, ownerId }));

    const vulnerabilities = VulnerabilityEngine.generateVulnerabilities(
      eligibleSnaps,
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
      const updatedPlayer = TendencyEngine.computePlayerDenominators(p, eligibleSnaps, observations);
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

  /**
   * Explicit opt-in reference demo dataset loader (never auto-invoked on startup).
   */
  public static async seedDemoDataForOwner(ownerId: string): Promise<void> {
    await this.clearOwnerData(ownerId);

    const batch = this.db.batch();

    for (const opp of SEED_OPPONENTS) {
      const id = `${ownerId}_${opp.opponentId}`;
      batch.set(this.db.collection('opponents').doc(id), { ...opp, opponentId: id, ownerId });
    }

    for (const g of SEED_GAMES) {
      const id = `${ownerId}_${g.gameId}`;
      batch.set(this.db.collection('games').doc(id), { ...g, gameId: id, ownerId });
    }

    for (const s of SEED_SNAPS) {
      const snapId = `${ownerId}_${s.snapId}`;
      const gameId = `${ownerId}_${s.gameId}`;
      const runId = `RUN-SEED-${snapId}`;
      batch.set(this.db.collection('snaps').doc(snapId), {
        ...s,
        snapId,
        gameId,
        ownerId,
        auditVerified: true,
        evidenceVersion: 1,
        recordVersion: 1,
        currentAnalysisRunId: runId
      });
    }

    for (const o of SEED_RAW_OBSERVATIONS) {
      const obsId = `${ownerId}_${o.observationId}`;
      const snapId = `${ownerId}_${o.snapId}`;
      batch.set(this.db.collection('observations').doc(obsId), {
        ...o,
        observationId: obsId,
        snapId,
        ownerId,
        source: 'AI_FILM_TAGGER',
        evidenceVersion: 1,
        analysisRunId: `RUN-SEED-${snapId}`
      });
    }

    for (const t of SEED_TACTICAL_ANALYSES) {
      const analysisId = `${ownerId}_${t.analysisId}`;
      const snapId = `${ownerId}_${t.snapId}`;
      batch.set(this.db.collection('tacticalAnalyses').doc(analysisId), {
        ...t,
        analysisId,
        snapId,
        ownerId,
        source: 'AI_TACTICAL_ANALYST',
        evidenceVersion: 1,
        analysisRunId: `RUN-SEED-${snapId}`
      });
    }

    for (const q of SEED_QC_REVIEWS) {
      const reviewId = `${ownerId}_${q.reviewId}`;
      const snapId = `${ownerId}_${q.snapId}`;
      const matchingTac = SEED_TACTICAL_ANALYSES.find((t) => t.snapId === q.snapId);
      batch.set(this.db.collection('qcReviews').doc(reviewId), {
        ...q,
        reviewId,
        snapId,
        ownerId,
        source: 'AI_QC_VALIDATOR',
        evidenceVersion: 1,
        analysisRunId: `RUN-SEED-${snapId}`,
        upstreamAnalysisId: matchingTac ? `${ownerId}_${matchingTac.analysisId}` : undefined
      });
    }

    for (const r of SEED_REVISIONS) {
      const revisionId = `${ownerId}_${r.revisionId}`;
      const snapId = `${ownerId}_${r.snapId}`;
      batch.set(this.db.collection('revisions').doc(revisionId), {
        ...r,
        revisionId,
        snapId,
        ownerId
      });
    }

    for (const p of SEED_PLAYERS) {
      const docId = `${ownerId}_${p.playerKey}`;
      batch.set(this.db.collection('players').doc(docId), { ...p, ownerId });
    }

    for (const st of SEED_ST_SNAPS) {
      const stId = `${ownerId}_${st.stRecordId}`;
      const snapId = `${ownerId}_${st.snapId}`;
      batch.set(this.db.collection('stSnaps').doc(stId), {
        ...st,
        stRecordId: stId,
        snapId,
        ownerId
      });
    }

    await batch.commit();
    await this.recomputeAnalytics(ownerId);
  }

  public static async clearOwnerData(ownerId: string): Promise<void> {
    const collections = [
      'opponents',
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
}

