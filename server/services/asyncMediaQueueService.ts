import crypto from 'crypto';
import {
  MediaJobRecord,
  MediaJobState,
  MediaJobStage,
  EnqueueMediaJobParams,
  MediaJobArtifacts
} from '../types/mediaJob';
import { FirestoreRepository } from '../db/firestoreRepository';

export interface IMediaJobStore {
  createJob(job: MediaJobRecord): Promise<MediaJobRecord>;
  getJob(jobId: string): Promise<MediaJobRecord | null>;
  findActiveJobByIdempotencyKey(key: string): Promise<MediaJobRecord | null>;
  queryJobs(filter: {
    ownerId?: string;
    clipId?: string;
    snapId?: string;
    state?: MediaJobState;
    limit?: number;
  }): Promise<MediaJobRecord[]>;
  claimEligibleJob(workerId: string, now: Date, leaseDurationMs: number, ownerId?: string): Promise<MediaJobRecord | null>;
  updateJob(jobId: string, updates: Partial<MediaJobRecord>): Promise<MediaJobRecord | null>;
}

/**
 * In-memory store for offline tests, mock environments, and hermetic verification.
 */
export class MemoryMediaJobStore implements IMediaJobStore {
  private jobs = new Map<string, MediaJobRecord>();

  async createJob(job: MediaJobRecord): Promise<MediaJobRecord> {
    this.jobs.set(job.jobId, { ...job });
    return { ...job };
  }

  async getJob(jobId: string): Promise<MediaJobRecord | null> {
    const job = this.jobs.get(jobId);
    return job ? { ...job } : null;
  }

  async findActiveJobByIdempotencyKey(key: string): Promise<MediaJobRecord | null> {
    for (const job of this.jobs.values()) {
      if (
        job.idempotencyKey === key &&
        (job.state === 'QUEUED' || job.state === 'CLAIMED' || job.state === 'PROCESSING')
      ) {
        return { ...job };
      }
    }
    return null;
  }

  async queryJobs(filter: {
    ownerId?: string;
    clipId?: string;
    snapId?: string;
    state?: MediaJobState;
    limit?: number;
  }): Promise<MediaJobRecord[]> {
    let list = Array.from(this.jobs.values());
    if (filter.ownerId) list = list.filter((j) => j.ownerId === filter.ownerId);
    if (filter.clipId) list = list.filter((j) => j.clipId === filter.clipId);
    if (filter.snapId) list = list.filter((j) => j.snapId === filter.snapId);
    if (filter.state) list = list.filter((j) => j.state === filter.state);
    if (filter.limit && filter.limit > 0) list = list.slice(0, filter.limit);
    return list.map((j) => ({ ...j }));
  }

  async claimEligibleJob(
    workerId: string,
    now: Date,
    leaseDurationMs: number,
    ownerId?: string
  ): Promise<MediaJobRecord | null> {
    const nowIso = now.toISOString();

    for (const job of this.jobs.values()) {
      if (ownerId && job.ownerId !== ownerId) continue;

      const isQueued = job.state === 'QUEUED';
      const isRetryReady =
        job.state === 'FAILED_RETRYABLE' &&
        job.nextAttemptAfter &&
        job.nextAttemptAfter <= nowIso;
      const isAbandoned =
        (job.state === 'CLAIMED' || job.state === 'PROCESSING') &&
        job.leaseExpiresAt &&
        job.leaseExpiresAt < nowIso;

      if (isQueued || isRetryReady || isAbandoned) {
        const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs).toISOString();
        const updated: MediaJobRecord = {
          ...job,
          state: 'CLAIMED',
          stage: 'CLAIMED',
          leaseWorkerId: workerId,
          leaseExpiresAt,
          claimedAt: nowIso,
          attempt: job.attempt + 1,
          updatedAt: nowIso
        };
        this.jobs.set(job.jobId, updated);
        return { ...updated };
      }
    }
    return null;
  }

  async updateJob(jobId: string, updates: Partial<MediaJobRecord>): Promise<MediaJobRecord | null> {
    const existing = this.jobs.get(jobId);
    if (!existing) return null;
    const merged: MediaJobRecord = {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString()
    };
    this.jobs.set(jobId, merged);
    return { ...merged };
  }

  clear() {
    this.jobs.clear();
  }
}

/**
 * Firestore-backed store for production and emulator integration.
 */
export class FirestoreMediaJobStore implements IMediaJobStore {
  private collectionName = 'mediaJobs';

  private getCollection() {
    const db = FirestoreRepository.db as any;
    if (!db || typeof db.collection !== 'function') {
      throw new Error('Firestore database is not initialized');
    }
    return db.collection(this.collectionName);
  }

  async createJob(job: MediaJobRecord): Promise<MediaJobRecord> {
    await this.getCollection().doc(job.jobId).set(job);
    return job;
  }

  async getJob(jobId: string): Promise<MediaJobRecord | null> {
    const doc = await this.getCollection().doc(jobId).get();
    if (!doc.exists) return null;
    return doc.data() as MediaJobRecord;
  }

  async findActiveJobByIdempotencyKey(key: string): Promise<MediaJobRecord | null> {
    const snap = await this.getCollection()
      .where('idempotencyKey', '==', key)
      .where('state', 'in', ['QUEUED', 'CLAIMED', 'PROCESSING'])
      .limit(1)
      .get();

    if (snap.empty) return null;
    return snap.docs[0].data() as MediaJobRecord;
  }

  async queryJobs(filter: {
    ownerId?: string;
    clipId?: string;
    snapId?: string;
    state?: MediaJobState;
    limit?: number;
  }): Promise<MediaJobRecord[]> {
    let q: any = this.getCollection();
    if (filter.ownerId) q = q.where('ownerId', '==', filter.ownerId);
    if (filter.clipId) q = q.where('clipId', '==', filter.clipId);
    if (filter.snapId) q = q.where('snapId', '==', filter.snapId);
    if (filter.state) q = q.where('state', '==', filter.state);
    if (filter.limit) q = q.limit(filter.limit);

    const snap = await q.get();
    return snap.docs.map((d: any) => d.data() as MediaJobRecord);
  }

  async claimEligibleJob(
    workerId: string,
    now: Date,
    leaseDurationMs: number,
    ownerId?: string
  ): Promise<MediaJobRecord | null> {
    const db = FirestoreRepository.db as any;
    const nowIso = now.toISOString();

    // Query candidates
    let candidatesQuery: any = this.getCollection().where('state', 'in', [
      'QUEUED',
      'FAILED_RETRYABLE',
      'CLAIMED',
      'PROCESSING'
    ]);
    if (ownerId) candidatesQuery = candidatesQuery.where('ownerId', '==', ownerId);

    const snap = await candidatesQuery.limit(10).get();
    if (snap.empty) return null;

    for (const doc of snap.docs) {
      const data = doc.data() as MediaJobRecord;
      const isQueued = data.state === 'QUEUED';
      const isRetryReady =
        data.state === 'FAILED_RETRYABLE' &&
        data.nextAttemptAfter &&
        data.nextAttemptAfter <= nowIso;
      const isAbandoned =
        (data.state === 'CLAIMED' || data.state === 'PROCESSING') &&
        data.leaseExpiresAt &&
        data.leaseExpiresAt < nowIso;

      if (!isQueued && !isRetryReady && !isAbandoned) continue;

      // Attempt atomic claim in a Firestore transaction
      try {
        const claimed = await db.runTransaction(async (transaction: any) => {
          const freshDoc = await transaction.get(doc.ref);
          if (!freshDoc.exists) return null;
          const freshData = freshDoc.data() as MediaJobRecord;

          // Double check eligibility inside transaction
          const freshQueued = freshData.state === 'QUEUED';
          const freshRetry =
            freshData.state === 'FAILED_RETRYABLE' &&
            freshData.nextAttemptAfter &&
            freshData.nextAttemptAfter <= nowIso;
          const freshAbandoned =
            (freshData.state === 'CLAIMED' || freshData.state === 'PROCESSING') &&
            freshData.leaseExpiresAt &&
            freshData.leaseExpiresAt < nowIso;

          if (!freshQueued && !freshRetry && !freshAbandoned) return null;

          const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs).toISOString();
          const updates = {
            state: 'CLAIMED',
            stage: 'CLAIMED',
            leaseWorkerId: workerId,
            leaseExpiresAt,
            claimedAt: nowIso,
            attempt: (freshData.attempt || 0) + 1,
            updatedAt: nowIso
          };

          transaction.update(doc.ref, updates);
          return { ...freshData, ...updates };
        });

        if (claimed) return claimed;
      } catch {
        // Concurrency contention; continue to next candidate
        continue;
      }
    }
    return null;
  }

  async updateJob(jobId: string, updates: Partial<MediaJobRecord>): Promise<MediaJobRecord | null> {
    const docRef = this.getCollection().doc(jobId);
    const now = new Date().toISOString();
    await docRef.update({ ...updates, updatedAt: now });
    const fresh = await docRef.get();
    return fresh.exists ? (fresh.data() as MediaJobRecord) : null;
  }
}

/**
 * Singleton service orchestrating durable Media Job queue operations.
 */
export class AsyncMediaQueueService {
  private static store: IMediaJobStore = new MemoryMediaJobStore();
  private static isConfigured = true;

  public static setStore(store: IMediaJobStore) {
    this.store = store;
  }

  public static getStore(): IMediaJobStore {
    return this.store;
  }

  public static setConfigured(configured: boolean) {
    this.isConfigured = configured;
  }

  public static isQueueAvailable(): boolean {
    return this.isConfigured;
  }

  /**
   * Generates a deterministic idempotency key for deduplication.
   */
  public static computeIdempotencyKey(params: {
    ownerId: string;
    clipId: string;
    snapId?: string;
    startSeconds?: number;
    endSeconds?: number;
    evidenceVersion?: number;
  }): string {
    const snapPart = params.snapId || 'master';
    const windowPart = `${params.startSeconds ?? 0}_${params.endSeconds ?? 0}`;
    const verPart = params.evidenceVersion ?? 1;
    return `${params.ownerId}:${params.clipId}:${snapPart}:${windowPart}:${verPart}`;
  }

  /**
   * Enqueues a media processing job with deduplication and durable persistence.
   */
  public static async enqueueJob(params: EnqueueMediaJobParams): Promise<{
    job: MediaJobRecord;
    isDuplicate: boolean;
  }> {
    if (!this.isConfigured) {
      throw new Error('Async media queue backend is unavailable.');
    }

    const idempotencyKey = this.computeIdempotencyKey({
      ownerId: params.ownerId,
      clipId: params.clipId,
      snapId: params.snapId,
      startSeconds: params.timeWindow?.startSeconds,
      endSeconds: params.timeWindow?.endSeconds,
      evidenceVersion: params.evidenceVersion
    });

    // Deduplication check: return existing active job if already enqueued or processing
    const existingActive = await this.store.findActiveJobByIdempotencyKey(idempotencyKey);
    if (existingActive) {
      return { job: existingActive, isDuplicate: true };
    }

    const now = new Date().toISOString();
    const jobId = `JOB-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    const newJob: MediaJobRecord = {
      jobId,
      idempotencyKey,
      ownerId: params.ownerId,
      gameId: params.gameId,
      clipId: params.clipId,
      snapId: params.snapId,
      evidenceVersion: params.evidenceVersion || 1,
      analysisRunId: params.analysisRunId,
      jobType: params.jobType || (params.snapId ? 'SNAP_MEDIA_EXTRACTION' : 'MASTER_METADATA_PROBE'),
      state: 'QUEUED',
      stage: 'ENQUEUED',
      attempt: 0,
      maxAttempts: params.maxAttempts || 3,
      timeWindow: params.timeWindow,
      sourceObject: params.sourceObject,
      createdAt: now,
      updatedAt: now
    };

    const saved = await this.store.createJob(newJob);

    // Update snap status in Firestore if snapId is provided
    if (params.snapId) {
      try {
        await FirestoreRepository.updateSnap(
          params.ownerId,
          params.snapId,
          {
            mediaProcessingStatus: 'PROCESSING_QUEUED',
            frameExtractionStatus: 'PROCESSING'
          },
          undefined,
          'AI_PIPELINE'
        );
      } catch (err: any) {
        console.warn(`[AsyncMediaQueueService] Snap update warning for ${params.snapId}:`, err?.message);
      }
    }

    return { job: saved, isDuplicate: false };
  }

  /**
   * Claims the next eligible job atomically.
   */
  public static async claimNextJob(
    workerId: string,
    options?: { ownerId?: string; leaseDurationMs?: number }
  ): Promise<MediaJobRecord | null> {
    const leaseDurationMs = options?.leaseDurationMs || 60000; // default 60s
    return this.store.claimEligibleJob(workerId, new Date(), leaseDurationMs, options?.ownerId);
  }

  /**
   * Heartbeat to extend lease expiration for long-running jobs.
   */
  public static async renewLease(
    jobId: string,
    workerId: string,
    extendMs = 60000
  ): Promise<boolean> {
    const job = await this.store.getJob(jobId);
    if (!job || job.leaseWorkerId !== workerId) return false;
    if (job.state !== 'CLAIMED' && job.state !== 'PROCESSING') return false;

    const newExpiry = new Date(Date.now() + extendMs).toISOString();
    await this.store.updateJob(jobId, { leaseExpiresAt: newExpiry });
    return true;
  }

  /**
   * Updates stage of an active job.
   */
  public static async updateJobStage(
    jobId: string,
    workerId: string,
    stage: MediaJobStage,
    updates?: Partial<MediaJobRecord>
  ): Promise<MediaJobRecord> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job ${jobId} not found`);
    if (job.leaseWorkerId !== workerId) {
      throw new Error(`Worker ${workerId} does not hold active lease on job ${jobId}`);
    }

    const state: MediaJobState = stage === 'COMPLETED' ? 'COMPLETED' : 'PROCESSING';
    const updated = await this.store.updateJob(jobId, {
      ...updates,
      state,
      stage
    });
    return updated!;
  }

  /**
   * Completes a job successfully with generated artifacts.
   */
  public static async completeJob(
    jobId: string,
    workerId: string,
    artifacts: MediaJobArtifacts
  ): Promise<MediaJobRecord> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job ${jobId} not found`);
    if (job.leaseWorkerId !== workerId) {
      throw new Error(`Worker ${workerId} does not hold active lease on job ${jobId}`);
    }

    const now = new Date().toISOString();
    const completed = await this.store.updateJob(jobId, {
      state: 'COMPLETED',
      stage: 'COMPLETED',
      completedAt: now,
      artifacts,
      leaseWorkerId: undefined,
      leaseExpiresAt: undefined,
      errorCode: undefined,
      errorMessage: undefined
    });

    return completed!;
  }

  /**
   * Handles failure with retry logic and exponential backoff.
   */
  public static async failJob(
    jobId: string,
    workerId: string,
    error: { errorCode: string; errorMessage: string; retryable?: boolean }
  ): Promise<MediaJobRecord> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job ${jobId} not found`);
    if (job.leaseWorkerId !== workerId) {
      throw new Error(`Worker ${workerId} does not hold active lease on job ${jobId}`);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const canRetry = error.retryable !== false && job.attempt < job.maxAttempts;

    if (canRetry) {
      // Exponential backoff with jitter: 1s, 2s, 4s... capped at 5 minutes
      const baseMs = 1000 * Math.pow(2, job.attempt - 1);
      const jitterMs = Math.floor(Math.random() * 500);
      const backoffMs = Math.min(300000, baseMs + jitterMs);
      const nextAttemptAfter = new Date(now.getTime() + backoffMs).toISOString();

      const retryableJob = await this.store.updateJob(jobId, {
        state: 'FAILED_RETRYABLE',
        stage: 'FAILED',
        errorCode: error.errorCode,
        errorMessage: error.errorMessage,
        nextAttemptAfter,
        leaseWorkerId: undefined,
        leaseExpiresAt: undefined
      });
      return retryableJob!;
    }

    // Permanent failure
    const permanentJob = await this.store.updateJob(jobId, {
      state: 'FAILED_PERMANENT',
      stage: 'FAILED',
      failedAt: nowIso,
      errorCode: error.errorCode,
      errorMessage: error.errorMessage,
      leaseWorkerId: undefined,
      leaseExpiresAt: undefined
    });

    // Update snap status to MEDIA_PROCESSING_FAILED
    if (job.snapId) {
      try {
        await FirestoreRepository.updateSnap(
          job.ownerId,
          job.snapId,
          {
            mediaProcessingStatus: 'MEDIA_PROCESSING_FAILED',
            frameExtractionStatus: 'FAILED',
            mediaError: {
              errorCode: error.errorCode,
              errorMessage: error.errorMessage,
              failedStage: job.stage,
              retryable: false,
              failedAt: nowIso
            }
          },
          undefined,
          'AI_PIPELINE'
        );
      } catch (err: any) {
        console.warn(`[AsyncMediaQueueService] Snap failure update warning for ${job.snapId}:`, err?.message);
      }
    }

    return permanentJob!;
  }

  /**
   * Safely cancels a job.
   */
  public static async cancelJob(jobId: string, ownerId: string): Promise<MediaJobRecord> {
    const job = await this.store.getJob(jobId);
    if (!job) throw new Error(`Job ${jobId} not found`);
    if (job.ownerId !== ownerId) throw new Error('Unauthorized to cancel job');
    if (job.state === 'COMPLETED') throw new Error('Cannot cancel a completed job');

    const cancelled = await this.store.updateJob(jobId, {
      state: 'CANCELLED',
      stage: 'FAILED',
      errorCode: 'JOB_CANCELLED_BY_COACH',
      errorMessage: 'Job was cancelled by coach request.',
      leaseWorkerId: undefined,
      leaseExpiresAt: undefined
    });

    return cancelled!;
  }

  /**
   * Invalidates existing jobs for a snap when evidenceVersion or timeWindow changes.
   */
  public static async invalidateJobsForSnap(
    snapId: string,
    ownerId: string,
    newEvidenceVersion: number
  ): Promise<number> {
    const jobs = await this.store.queryJobs({ snapId, ownerId });
    let count = 0;
    for (const job of jobs) {
      if (
        job.evidenceVersion < newEvidenceVersion &&
        job.state !== 'COMPLETED' &&
        job.state !== 'CANCELLED' &&
        job.state !== 'STALE'
      ) {
        await this.store.updateJob(job.jobId, {
          state: 'STALE',
          stage: 'FAILED',
          errorCode: 'EVIDENCE_VERSION_SUPERSEDED',
          errorMessage: `Superseded by evidenceVersion ${newEvidenceVersion}`,
          leaseWorkerId: undefined,
          leaseExpiresAt: undefined
        });
        count++;
      }
    }
    return count;
  }

  /**
   * Get job by ID with multitenant ownership check.
   */
  public static async getJobById(jobId: string, ownerId?: string): Promise<MediaJobRecord | null> {
    const job = await this.store.getJob(jobId);
    if (!job) return null;
    if (ownerId && job.ownerId !== ownerId) return null;
    return job;
  }

  /**
   * Query jobs with filters.
   */
  public static async listJobs(filter: {
    ownerId?: string;
    clipId?: string;
    snapId?: string;
    state?: MediaJobState;
    limit?: number;
  }): Promise<MediaJobRecord[]> {
    return this.store.queryJobs(filter);
  }
}
