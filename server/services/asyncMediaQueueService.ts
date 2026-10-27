import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import os from 'os';
import {
  MediaJobRecord,
  MediaJobState,
  MediaJobStage,
  EnqueueMediaJobParams,
  MediaJobArtifacts,
  JobCommitPreconditions
} from '../types/mediaJob';
import { FirestoreRepository } from '../db/firestoreRepository';

export interface JobCommitEntityUpdates {
  clipUpdate?: {
    ownerId: string;
    clipId: string;
    data: Record<string, any>;
  };
  snapUpdate?: {
    ownerId: string;
    gameId?: string;
    snapId: string;
    data: Record<string, any>;
  };
  onCommitSuccess?: () => Promise<void>;
}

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
  commitJobCompletion(
    jobId: string,
    preconditions: JobCommitPreconditions,
    artifacts: MediaJobArtifacts,
    entityUpdates?: JobCommitEntityUpdates,
    now?: Date
  ): Promise<MediaJobRecord>;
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
          fencingToken: (job.fencingToken || 0) + 1,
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

  async commitJobCompletion(
    jobId: string,
    preconditions: JobCommitPreconditions,
    artifacts: MediaJobArtifacts,
    entityUpdates?: JobCommitEntityUpdates,
    now: Date = new Date()
  ): Promise<MediaJobRecord> {
    const job = this.jobs.get(jobId);
    if (!job) {
      const err: any = new Error(`Job ${jobId} not found`);
      err.errorCode = 'JOB_NOT_FOUND';
      throw err;
    }
    if (job.state === 'COMPLETED') {
      const err: any = new Error(`Job ${jobId} is already completed`);
      err.errorCode = 'JOB_ALREADY_COMPLETED';
      throw err;
    }
    if (job.state === 'CANCELLED') {
      const err: any = new Error(`Job ${jobId} was CANCELLED by coach`);
      err.errorCode = 'JOB_CANCELLED_BY_COACH';
      throw err;
    }
    if (job.state === 'STALE') {
      const err: any = new Error(`Job ${jobId} is STALE`);
      err.errorCode = 'JOB_STALE';
      throw err;
    }
    if (job.state !== 'CLAIMED' && job.state !== 'PROCESSING') {
      const err: any = new Error(`Job ${jobId} is in invalid state: ${job.state}`);
      err.errorCode = 'INVALID_JOB_STATE';
      throw err;
    }
    if (job.leaseWorkerId !== preconditions.workerId) {
      const err: any = new Error(
        `Worker ${preconditions.workerId} does not hold active lease on job ${jobId} (held by ${job.leaseWorkerId || 'none'})`
      );
      err.errorCode = 'LEASE_LOST';
      throw err;
    }
    if (preconditions.fencingToken !== undefined && job.fencingToken !== preconditions.fencingToken) {
      const err: any = new Error(
        `Fencing token mismatch on job ${jobId}: expected ${preconditions.fencingToken}, current ${job.fencingToken}`
      );
      err.errorCode = 'FENCING_TOKEN_MISMATCH';
      throw err;
    }
    if (job.leaseExpiresAt && new Date(job.leaseExpiresAt).getTime() < now.getTime()) {
      const err: any = new Error(`Lease on job ${jobId} expired at ${job.leaseExpiresAt}`);
      err.errorCode = 'LEASE_EXPIRED';
      throw err;
    }
    if (preconditions.evidenceVersion !== undefined && job.evidenceVersion !== preconditions.evidenceVersion) {
      const err: any = new Error(
        `Evidence version changed from ${preconditions.evidenceVersion} to ${job.evidenceVersion}`
      );
      err.errorCode = 'EVIDENCE_VERSION_CHANGED';
      throw err;
    }
    if (
      preconditions.sourceGeneration !== undefined &&
      job.sourceObject.generation &&
      job.sourceObject.generation !== preconditions.sourceGeneration
    ) {
      const err: any = new Error(
        `Source object generation changed from ${preconditions.sourceGeneration} to ${job.sourceObject.generation}`
      );
      err.errorCode = 'SOURCE_OBJECT_GENERATION_MISMATCH';
      throw err;
    }
    if (
      preconditions.temporalLineageHash !== undefined &&
      job.timeWindow?.temporalLineageHash &&
      job.timeWindow.temporalLineageHash !== preconditions.temporalLineageHash
    ) {
      const err: any = new Error(
        `Temporal lineage hash changed from ${preconditions.temporalLineageHash} to ${job.timeWindow.temporalLineageHash}`
      );
      err.errorCode = 'TEMPORAL_LINEAGE_MISMATCH';
      throw err;
    }

    const nowIso = now.toISOString();
    const updated: MediaJobRecord = {
      ...job,
      state: 'COMPLETED',
      stage: 'COMPLETED',
      completedAt: nowIso,
      artifacts,
      leaseWorkerId: undefined,
      leaseExpiresAt: undefined,
      errorCode: undefined,
      errorMessage: undefined,
      updatedAt: nowIso
    };

    this.jobs.set(jobId, updated);

    if (entityUpdates?.clipUpdate) {
      await FirestoreRepository.updateClip(
        entityUpdates.clipUpdate.ownerId,
        entityUpdates.clipUpdate.clipId,
        entityUpdates.clipUpdate.data
      ).catch(() => {});
    }
    if (entityUpdates?.snapUpdate) {
      await FirestoreRepository.updateSnap(
        entityUpdates.snapUpdate.ownerId,
        entityUpdates.snapUpdate.snapId,
        entityUpdates.snapUpdate.data,
        undefined,
        'AI_PIPELINE'
      ).catch(() => {});
    }

    if (entityUpdates?.onCommitSuccess) {
      await entityUpdates.onCommitSuccess();
    }

    return { ...updated };
  }

  clear() {
    this.jobs.clear();
  }
}

/**
 * File-backed durable store for cross-process concurrency and recovery tests.
 * Survives full Node.js process restarts and provides atomic file locking.
 */
export class FileMediaJobStore implements IMediaJobStore {
  public readonly baseDir: string;
  private lockFile: string;

  constructor(baseDir?: string) {
    this.baseDir = baseDir || path.join(os.tmpdir(), 'vqc-media-job-store');
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
    this.lockFile = path.join(this.baseDir, '.store.lock');
  }

  private async withLock<T>(fn: () => T | Promise<T>): Promise<T> {
    const maxWaitMs = 8000;
    const start = Date.now();
    let fd: number | null = null;

    while (Date.now() - start < maxWaitMs) {
      try {
        fd = fs.openSync(this.lockFile, 'wx');
        break;
      } catch (err: any) {
        if (err.code === 'EEXIST') {
          try {
            const stat = fs.statSync(this.lockFile);
            if (Date.now() - stat.mtimeMs > 10000) {
              fs.unlinkSync(this.lockFile);
            }
          } catch {}
          const sleepMs = 5 + Math.floor(Math.random() * 15);
          await new Promise((r) => setTimeout(r, sleepMs));
        } else {
          throw err;
        }
      }
    }

    if (fd === null) {
      throw new Error(`Timeout acquiring FileMediaJobStore lock after ${maxWaitMs}ms`);
    }

    try {
      return await fn();
    } finally {
      try {
        fs.closeSync(fd);
        fs.unlinkSync(this.lockFile);
      } catch {}
    }
  }

  private getJobFilePath(jobId: string): string {
    const safeJobId = jobId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.baseDir, `${safeJobId}.json`);
  }

  private readAllJobsSync(): MediaJobRecord[] {
    if (!fs.existsSync(this.baseDir)) return [];
    const files = fs.readdirSync(this.baseDir);
    const jobs: MediaJobRecord[] = [];
    for (const f of files) {
      if (!f.endsWith('.json') || f.startsWith('.')) continue;
      try {
        const fullPath = path.join(this.baseDir, f);
        const content = fs.readFileSync(fullPath, 'utf8');
        jobs.push(JSON.parse(content));
      } catch {}
    }
    return jobs;
  }

  private writeJobSync(job: MediaJobRecord): void {
    const target = this.getJobFilePath(job.jobId);
    const tmp = `${target}.${Date.now()}.${Math.random().toString(36).substring(2, 6)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(job, null, 2), 'utf8');
    fs.renameSync(tmp, target);
  }

  async createJob(job: MediaJobRecord): Promise<MediaJobRecord> {
    return this.withLock(() => {
      const existing = this.readAllJobsSync().find(
        (j) =>
          j.idempotencyKey === job.idempotencyKey &&
          (j.state === 'QUEUED' || j.state === 'CLAIMED' || j.state === 'PROCESSING')
      );
      if (existing) {
        return existing;
      }
      this.writeJobSync(job);
      return { ...job };
    });
  }

  async getJob(jobId: string): Promise<MediaJobRecord | null> {
    const filePath = this.getJobFilePath(jobId);
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  async findActiveJobByIdempotencyKey(key: string): Promise<MediaJobRecord | null> {
    return this.withLock(() => {
      const jobs = this.readAllJobsSync();
      const match = jobs.find(
        (j) =>
          j.idempotencyKey === key &&
          (j.state === 'QUEUED' || j.state === 'CLAIMED' || j.state === 'PROCESSING')
      );
      return match || null;
    });
  }

  async queryJobs(filter: {
    ownerId?: string;
    clipId?: string;
    snapId?: string;
    state?: MediaJobState;
    limit?: number;
  }): Promise<MediaJobRecord[]> {
    return this.withLock(() => {
      let list = this.readAllJobsSync();
      if (filter.ownerId) list = list.filter((j) => j.ownerId === filter.ownerId);
      if (filter.clipId) list = list.filter((j) => j.clipId === filter.clipId);
      if (filter.snapId) list = list.filter((j) => j.snapId === filter.snapId);
      if (filter.state) list = list.filter((j) => j.state === filter.state);
      if (filter.limit && filter.limit > 0) list = list.slice(0, filter.limit);
      return list;
    });
  }

  async claimEligibleJob(
    workerId: string,
    now: Date,
    leaseDurationMs: number,
    ownerId?: string
  ): Promise<MediaJobRecord | null> {
    return this.withLock(() => {
      const nowIso = now.toISOString();
      const jobs = this.readAllJobsSync();

      for (const job of jobs) {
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
            fencingToken: (job.fencingToken || 0) + 1,
            claimedAt: nowIso,
            attempt: job.attempt + 1,
            updatedAt: nowIso
          };
          this.writeJobSync(updated);
          return updated;
        }
      }
      return null;
    });
  }

  async updateJob(jobId: string, updates: Partial<MediaJobRecord>): Promise<MediaJobRecord | null> {
    return this.withLock(() => {
      const filePath = this.getJobFilePath(jobId);
      if (!fs.existsSync(filePath)) return null;
      let existing: MediaJobRecord;
      try {
        existing = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      } catch {
        return null;
      }
      const merged: MediaJobRecord = {
        ...existing,
        ...updates,
        updatedAt: new Date().toISOString()
      };
      this.writeJobSync(merged);
      return merged;
    });
  }

  async commitJobCompletion(
    jobId: string,
    preconditions: JobCommitPreconditions,
    artifacts: MediaJobArtifacts,
    entityUpdates?: JobCommitEntityUpdates,
    now: Date = new Date()
  ): Promise<MediaJobRecord> {
    return this.withLock(async () => {
      const existing = this.getJobFileSync(jobId);
      if (!existing) {
        const err: any = new Error(`Job ${jobId} not found`);
        err.errorCode = 'JOB_NOT_FOUND';
        throw err;
      }
      if (existing.state === 'COMPLETED') {
        const err: any = new Error(`Job ${jobId} is already completed`);
        err.errorCode = 'JOB_ALREADY_COMPLETED';
        throw err;
      }
      if (existing.state === 'CANCELLED') {
        const err: any = new Error(`Job ${jobId} was CANCELLED by coach`);
        err.errorCode = 'JOB_CANCELLED_BY_COACH';
        throw err;
      }
      if (existing.state === 'STALE') {
        const err: any = new Error(`Job ${jobId} is STALE`);
        err.errorCode = 'JOB_STALE';
        throw err;
      }
      if (existing.state !== 'CLAIMED' && existing.state !== 'PROCESSING') {
        const err: any = new Error(`Job ${jobId} is in invalid state: ${existing.state}`);
        err.errorCode = 'INVALID_JOB_STATE';
        throw err;
      }
      if (existing.leaseWorkerId !== preconditions.workerId) {
        const err: any = new Error(
          `Worker ${preconditions.workerId} does not hold active lease on job ${jobId} (held by ${existing.leaseWorkerId || 'none'})`
        );
        err.errorCode = 'LEASE_LOST';
        throw err;
      }
      if (preconditions.fencingToken !== undefined && existing.fencingToken !== preconditions.fencingToken) {
        const err: any = new Error(
          `Fencing token mismatch on job ${jobId}: expected ${preconditions.fencingToken}, current ${existing.fencingToken}`
        );
        err.errorCode = 'FENCING_TOKEN_MISMATCH';
        throw err;
      }
      if (existing.leaseExpiresAt && new Date(existing.leaseExpiresAt).getTime() < now.getTime()) {
        const err: any = new Error(`Lease on job ${jobId} expired at ${existing.leaseExpiresAt}`);
        err.errorCode = 'LEASE_EXPIRED';
        throw err;
      }
      if (preconditions.evidenceVersion !== undefined && existing.evidenceVersion !== preconditions.evidenceVersion) {
        const err: any = new Error(
          `Evidence version changed from ${preconditions.evidenceVersion} to ${existing.evidenceVersion}`
        );
        err.errorCode = 'EVIDENCE_VERSION_CHANGED';
        throw err;
      }
      if (
        preconditions.sourceGeneration !== undefined &&
        existing.sourceObject.generation &&
        existing.sourceObject.generation !== preconditions.sourceGeneration
      ) {
        const err: any = new Error(
          `Source object generation changed from ${preconditions.sourceGeneration} to ${existing.sourceObject.generation}`
        );
        err.errorCode = 'SOURCE_OBJECT_GENERATION_MISMATCH';
        throw err;
      }
      if (
        preconditions.temporalLineageHash !== undefined &&
        existing.timeWindow?.temporalLineageHash &&
        existing.timeWindow.temporalLineageHash !== preconditions.temporalLineageHash
      ) {
        const err: any = new Error(
          `Temporal lineage hash changed from ${preconditions.temporalLineageHash} to ${existing.timeWindow.temporalLineageHash}`
        );
        err.errorCode = 'TEMPORAL_LINEAGE_MISMATCH';
        throw err;
      }

      const nowIso = now.toISOString();
      const updated: MediaJobRecord = {
        ...existing,
        state: 'COMPLETED',
        stage: 'COMPLETED',
        completedAt: nowIso,
        artifacts,
        leaseWorkerId: undefined,
        leaseExpiresAt: undefined,
        errorCode: undefined,
        errorMessage: undefined,
        updatedAt: nowIso
      };

      this.writeJobSync(updated);

      if (entityUpdates?.clipUpdate) {
        await FirestoreRepository.updateClip(
          entityUpdates.clipUpdate.ownerId,
          entityUpdates.clipUpdate.clipId,
          entityUpdates.clipUpdate.data
        ).catch(() => {});
      }
      if (entityUpdates?.snapUpdate) {
        await FirestoreRepository.updateSnap(
          entityUpdates.snapUpdate.ownerId,
          entityUpdates.snapUpdate.snapId,
          entityUpdates.snapUpdate.data,
          undefined,
          'AI_PIPELINE'
        ).catch(() => {});
      }

      if (entityUpdates?.onCommitSuccess) {
        await entityUpdates.onCommitSuccess();
      }

      return updated;
    });
  }

  private getJobFileSync(jobId: string): MediaJobRecord | null {
    const filePath = this.getJobFilePath(jobId);
    if (!fs.existsSync(filePath)) return null;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  clear() {
    if (fs.existsSync(this.baseDir)) {
      const files = fs.readdirSync(this.baseDir);
      for (const f of files) {
        try {
          fs.unlinkSync(path.join(this.baseDir, f));
        } catch {}
      }
    }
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
            fencingToken: ((freshData.fencingToken as number) || 0) + 1,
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

  async commitJobCompletion(
    jobId: string,
    preconditions: JobCommitPreconditions,
    artifacts: MediaJobArtifacts,
    entityUpdates?: JobCommitEntityUpdates,
    now: Date = new Date()
  ): Promise<MediaJobRecord> {
    const db = FirestoreRepository.db as any;
    const docRef = this.getCollection().doc(jobId);
    const nowIso = now.toISOString();

    const committed = await db.runTransaction(async (transaction: any) => {
      const freshDoc = await transaction.get(docRef);
      if (!freshDoc.exists) {
        const err: any = new Error(`Job ${jobId} not found`);
        err.errorCode = 'JOB_NOT_FOUND';
        throw err;
      }
      const data = freshDoc.data() as MediaJobRecord;

      if (data.state === 'COMPLETED') {
        const err: any = new Error(`Job ${jobId} is already completed`);
        err.errorCode = 'JOB_ALREADY_COMPLETED';
        throw err;
      }
      if (data.state === 'CANCELLED') {
        const err: any = new Error(`Job ${jobId} was CANCELLED by coach`);
        err.errorCode = 'JOB_CANCELLED_BY_COACH';
        throw err;
      }
      if (data.state === 'STALE') {
        const err: any = new Error(`Job ${jobId} is STALE`);
        err.errorCode = 'JOB_STALE';
        throw err;
      }
      if (data.state !== 'CLAIMED' && data.state !== 'PROCESSING') {
        const err: any = new Error(`Job ${jobId} is in invalid state: ${data.state}`);
        err.errorCode = 'INVALID_JOB_STATE';
        throw err;
      }
      if (data.leaseWorkerId !== preconditions.workerId) {
        const err: any = new Error(
          `Worker ${preconditions.workerId} does not hold active lease on job ${jobId} (held by ${data.leaseWorkerId || 'none'})`
        );
        err.errorCode = 'LEASE_LOST';
        throw err;
      }
      if (preconditions.fencingToken !== undefined && data.fencingToken !== preconditions.fencingToken) {
        const err: any = new Error(
          `Fencing token mismatch on job ${jobId}: expected ${preconditions.fencingToken}, current ${data.fencingToken}`
        );
        err.errorCode = 'FENCING_TOKEN_MISMATCH';
        throw err;
      }
      if (data.leaseExpiresAt && new Date(data.leaseExpiresAt).getTime() < now.getTime()) {
        const err: any = new Error(`Lease on job ${jobId} expired at ${data.leaseExpiresAt}`);
        err.errorCode = 'LEASE_EXPIRED';
        throw err;
      }
      if (preconditions.evidenceVersion !== undefined && data.evidenceVersion !== preconditions.evidenceVersion) {
        const err: any = new Error(
          `Evidence version changed from ${preconditions.evidenceVersion} to ${data.evidenceVersion}`
        );
        err.errorCode = 'EVIDENCE_VERSION_CHANGED';
        throw err;
      }
      if (
        preconditions.sourceGeneration !== undefined &&
        data.sourceObject.generation &&
        data.sourceObject.generation !== preconditions.sourceGeneration
      ) {
        const err: any = new Error(
          `Source object generation changed from ${preconditions.sourceGeneration} to ${data.sourceObject.generation}`
        );
        err.errorCode = 'SOURCE_OBJECT_GENERATION_MISMATCH';
        throw err;
      }
      if (
        preconditions.temporalLineageHash !== undefined &&
        data.timeWindow?.temporalLineageHash &&
        data.timeWindow.temporalLineageHash !== preconditions.temporalLineageHash
      ) {
        const err: any = new Error(
          `Temporal lineage hash changed from ${preconditions.temporalLineageHash} to ${data.timeWindow.temporalLineageHash}`
        );
        err.errorCode = 'TEMPORAL_LINEAGE_MISMATCH';
        throw err;
      }

      const updates: Partial<MediaJobRecord> = {
        state: 'COMPLETED',
        stage: 'COMPLETED',
        completedAt: nowIso,
        artifacts,
        leaseWorkerId: undefined,
        leaseExpiresAt: undefined,
        errorCode: undefined,
        errorMessage: undefined,
        updatedAt: nowIso
      };

      if (entityUpdates?.clipUpdate) {
        const clipRef = db
          .collection('users')
          .doc(entityUpdates.clipUpdate.ownerId)
          .collection('clips')
          .doc(entityUpdates.clipUpdate.clipId);
        transaction.update(clipRef, entityUpdates.clipUpdate.data);
      }

      if (entityUpdates?.snapUpdate) {
        const gameId = entityUpdates.snapUpdate.gameId || data.gameId;
        const snapRef = db
          .collection('users')
          .doc(entityUpdates.snapUpdate.ownerId)
          .collection('games')
          .doc(gameId)
          .collection('snaps')
          .doc(entityUpdates.snapUpdate.snapId);
        transaction.update(snapRef, entityUpdates.snapUpdate.data);
      }

      transaction.update(docRef, updates);
      return { ...data, ...updates } as MediaJobRecord;
    });

    if (entityUpdates?.onCommitSuccess) {
      await entityUpdates.onCommitSuccess();
    }

    return committed;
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
   * Atomically commits completion of a media job protected by strict compare-and-swap preconditions.
   */
  public static async commitJobCompletion(
    jobId: string,
    preconditions: JobCommitPreconditions,
    artifacts: MediaJobArtifacts,
    entityUpdates?: JobCommitEntityUpdates,
    now: Date = new Date()
  ): Promise<MediaJobRecord> {
    return this.store.commitJobCompletion(jobId, preconditions, artifacts, entityUpdates, now);
  }

  /**
   * Completes a job successfully with generated artifacts.
   * Delegates atomically to commitJobCompletion.
   */
  public static async completeJob(
    jobId: string,
    workerId: string,
    artifacts: MediaJobArtifacts,
    expectedFencingToken?: number
  ): Promise<MediaJobRecord> {
    return this.commitJobCompletion(
      jobId,
      {
        workerId,
        fencingToken: expectedFencingToken
      },
      artifacts
    );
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
