import crypto from 'crypto';
import { GCPConfig } from '../config/gcpConfig';
import { CloudStorageService } from './cloudStorageService';
import { FirestoreRepository } from '../db/firestoreRepository';
import {
  GcsArtifactReferenceRecord,
  GcsCleanupSummary,
  HybridArtifactReviewStatus,
  HybridArtifactType,
  HybridLifecycleStatus,
  SnapMaster,
  ClipRecord
} from '../types/football';
import { CANONICAL_SCHEMA_VERSION } from '../schemas/s3PersistenceSchemas';
import { VerifyAndCommitArtifactInput } from '../schemas/mutationDtoSchemas';
import {
  PinnedGcsProvider,
  GcsMetadata,
  GcsVerifiedObject,
  ObjectReferenceLockStore,
  ReferenceLease,
  VerifyOptions,
  SafeDeleteOptions,
  S3GcsSafetyError,
  assertOwnedGcsPath,
  verifyPinnedGcsObject,
  deleteGcsGenerationSafely,
  gcsObjectLockKey
} from './s3GcsIntegrityGate';

export {
  assertOwnedGcsPath,
  verifyPinnedGcsObject,
  deleteGcsGenerationSafely,
  gcsObjectLockKey,
  S3GcsSafetyError
};

export type {
  PinnedGcsProvider,
  GcsMetadata,
  GcsVerifiedObject,
  ObjectReferenceLockStore,
  ReferenceLease,
  VerifyOptions,
  SafeDeleteOptions
};

/**
 * Pluggable GCS storage provider interface for real and offline testing environments.
 */
export interface IGcsStorageProvider {
  objectExists(bucket: string, objectPath: string): Promise<boolean>;
  getObjectMetadata(
    bucket: string,
    objectPath: string
  ): Promise<{
    sizeBytes: number;
    contentType: string;
    generation: string;
    metageneration?: string;
    md5Hash?: string;
    crc32c?: string;
  }>;
  readObjectContent(bucket: string, objectPath: string): Promise<Buffer>;
  deleteObject(
    bucket: string,
    objectPath: string,
    options?: { ifGenerationMatch?: string }
  ): Promise<boolean>;
}

/**
 * Default production GCS provider using @google-cloud/storage.
 */
class DefaultGcsStorageProvider implements IGcsStorageProvider {
  public async objectExists(bucket: string, objectPath: string): Promise<boolean> {
    const storage = GCPConfig.getStorage();
    const file = storage.bucket(bucket).file(objectPath);
    const [exists] = await file.exists();
    return exists;
  }

  public async getObjectMetadata(
    bucket: string,
    objectPath: string
  ): Promise<{
    sizeBytes: number;
    contentType: string;
    generation: string;
    metageneration?: string;
    md5Hash?: string;
    crc32c?: string;
  }> {
    const storage = GCPConfig.getStorage();
    const file = storage.bucket(bucket).file(objectPath);
    const [meta] = await file.getMetadata();
    return {
      sizeBytes: Number(meta.size || 0),
      contentType: (meta.contentType as string) || 'application/octet-stream',
      generation: String(meta.generation || '1'),
      metageneration: String(meta.metageneration || '1'),
      md5Hash: meta.md5Hash as string | undefined,
      crc32c: meta.crc32c as string | undefined
    };
  }

  public async readObjectContent(bucket: string, objectPath: string): Promise<Buffer> {
    const storage = GCPConfig.getStorage();
    const file = storage.bucket(bucket).file(objectPath);
    const [content] = await file.download();
    return content;
  }

  public async deleteObject(
    bucket: string,
    objectPath: string,
    options?: { ifGenerationMatch?: string }
  ): Promise<boolean> {
    const storage = GCPConfig.getStorage();
    const file = storage.bucket(bucket).file(objectPath);
    const delOptions: any = { ignoreNotFound: true };
    if (options?.ifGenerationMatch) {
      delOptions.ifGenerationMatch = options.ifGenerationMatch;
    }
    await file.delete(delOptions);
    return true;
  }
}

/**
 * High-integrity in-memory GCS provider for offline testing and verification.
 */
export class MockGcsStorageProvider implements IGcsStorageProvider {
  private objects = new Map<
    string,
    {
      buffer: Buffer;
      contentType: string;
      generation: string;
      metageneration: string;
    }
  >();

  private key(bucket: string, objectPath: string): string {
    return `${bucket}::${objectPath}`;
  }

  public setMockObject(
    bucket: string,
    objectPath: string,
    content: Buffer | string,
    options?: { contentType?: string; generation?: string }
  ) {
    const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf-8');
    this.objects.set(this.key(bucket, objectPath), {
      buffer,
      contentType: options?.contentType || 'application/json',
      generation: options?.generation || '1',
      metageneration: '1'
    });
  }

  public async objectExists(bucket: string, objectPath: string): Promise<boolean> {
    return this.objects.has(this.key(bucket, objectPath));
  }

  public async getObjectMetadata(
    bucket: string,
    objectPath: string
  ): Promise<{
    sizeBytes: number;
    contentType: string;
    generation: string;
    metageneration?: string;
  }> {
    const item = this.objects.get(this.key(bucket, objectPath));
    if (!item) {
      throw new Error(`Mock GCS object not found: gs://${bucket}/${objectPath}`);
    }
    return {
      sizeBytes: item.buffer.length,
      contentType: item.contentType,
      generation: item.generation,
      metageneration: item.metageneration
    };
  }

  public async readObjectContent(bucket: string, objectPath: string): Promise<Buffer> {
    const item = this.objects.get(this.key(bucket, objectPath));
    if (!item) {
      throw new Error(`Mock GCS object not found: gs://${bucket}/${objectPath}`);
    }
    return item.buffer;
  }

  public async deleteObject(
    bucket: string,
    objectPath: string,
    options?: { ifGenerationMatch?: string }
  ): Promise<boolean> {
    const k = this.key(bucket, objectPath);
    const item = this.objects.get(k);
    if (!item) return true; // idempotent ignoreNotFound
    if (options?.ifGenerationMatch && item.generation !== options.ifGenerationMatch) {
      const err: any = new Error(
        `GCS Precondition Failed: generation mismatch. Current: ${item.generation}, Expected: ${options.ifGenerationMatch}`
      );
      err.code = 412;
      throw err;
    }
    this.objects.delete(k);
    return true;
  }

  public clear() {
    this.objects.clear();
  }
}

/**
 * Pinned GCS adapter adhering to S3.4 PinnedGcsProvider interface with chunked streaming.
 */
export class PinnedGcsStorageAdapter implements PinnedGcsProvider {
  constructor(private gcsProvider: IGcsStorageProvider) {}

  public async getMetadata(bucket: string, objectPath: string): Promise<GcsMetadata> {
    const meta = await this.gcsProvider.getObjectMetadata(bucket, objectPath);
    return {
      generation: meta.generation,
      sizeBytes: meta.sizeBytes,
      contentType: meta.contentType
    };
  }

  public async *streamGeneration(
    bucket: string,
    objectPath: string,
    generation: string
  ): AsyncIterable<Uint8Array> {
    const meta = await this.gcsProvider.getObjectMetadata(bucket, objectPath);
    if (meta.generation !== generation) {
      throw new S3GcsSafetyError('GENERATION_CHANGED', 'Generation differs from requested generation');
    }
    const buf = await this.gcsProvider.readObjectContent(bucket, objectPath);
    const chunkSize = 64 * 1024;
    for (let offset = 0; offset < buf.length; offset += chunkSize) {
      yield new Uint8Array(buf.subarray(offset, Math.min(offset + chunkSize, buf.length)));
    }
  }

  public async deleteGeneration(bucket: string, objectPath: string, generation: string): Promise<void> {
    await this.gcsProvider.deleteObject(bucket, objectPath, { ifGenerationMatch: generation });
  }
}

/**
 * In-memory reference lease lock store for S3.4 testing and offline verification.
 */
export class InMemoryObjectReferenceLockStore implements ObjectReferenceLockStore {
  private leases = new Map<string, ReferenceLease>();

  public setLease(key: string, lease: Partial<ReferenceLease>): void {
    const existing = this.leases.get(key) || {
      active: 0,
      pending: 0,
      archived: 0,
      isGold: false,
      isHoldout: false,
      deletionStatus: 'ACTIVE'
    };
    this.leases.set(key, { ...existing, ...lease });
  }

  public async reserveDeletion(key: string): Promise<'RESERVED' | 'REFERENCED' | 'PROTECTED'> {
    const lease = this.leases.get(key) || {
      active: 0,
      pending: 0,
      archived: 0,
      isGold: false,
      isHoldout: false,
      deletionStatus: 'ACTIVE'
    };
    if (lease.isGold || lease.isHoldout) return 'PROTECTED';
    if (lease.active > 0 || lease.pending > 0) return 'REFERENCED';
    lease.deletionStatus = 'DELETE_RESERVED';
    this.leases.set(key, lease);
    return 'RESERVED';
  }

  public async getReferenceLease(key: string): Promise<ReferenceLease> {
    return (
      this.leases.get(key) || {
        active: 0,
        pending: 0,
        archived: 0,
        isGold: false,
        isHoldout: false,
        deletionStatus: 'ACTIVE'
      }
    );
  }
}

/**
 * Distributed Firestore reference lock store for multi-instance coordination (S3.5).
 * Uses Firestore transactions and collection 'gcsObjectLocks' to prevent race conditions
 * between physical deletion reservations and concurrent reference attachments.
 */
export class FirestoreObjectReferenceLockStore implements ObjectReferenceLockStore {
  constructor(private db: any) {}

  private getDocRef(key: string) {
    const safeKey = key.includes('/') ? key.replace(/\//g, '__') : key;
    return this.db.collection('gcsObjectLocks').doc(safeKey);
  }

  public async reserveDeletion(key: string): Promise<'RESERVED' | 'REFERENCED' | 'PROTECTED'> {
    return this.db.runTransaction(async (tx: any) => {
      const lockRef = this.getDocRef(key);
      const doc = await tx.get(lockRef);
      const currentLease: ReferenceLease = doc.exists
        ? (doc.data() as ReferenceLease)
        : {
            active: 0,
            pending: 0,
            archived: 0,
            isGold: false,
            isHoldout: false,
            deletionStatus: 'ACTIVE'
          };

      if (currentLease.isGold || currentLease.isHoldout) return 'PROTECTED';
      if (currentLease.active > 0 || currentLease.pending > 0) return 'REFERENCED';

      const nextLease: ReferenceLease = {
        ...currentLease,
        deletionStatus: 'DELETE_RESERVED'
      };
      tx.set(lockRef, nextLease, { merge: true });
      return 'RESERVED';
    });
  }

  public async getReferenceLease(key: string): Promise<ReferenceLease> {
    const doc = await this.getDocRef(key).get();
    if (!doc.exists) {
      return {
        active: 0,
        pending: 0,
        archived: 0,
        isGold: false,
        isHoldout: false,
        deletionStatus: 'ACTIVE'
      };
    }
    return doc.data() as ReferenceLease;
  }

  public async acquireReference(key: string, isGold: boolean = false, isHoldout: boolean = false): Promise<void> {
    return this.db.runTransaction(async (tx: any) => {
      const lockRef = this.getDocRef(key);
      const doc = await tx.get(lockRef);
      const currentLease: ReferenceLease = doc.exists
        ? (doc.data() as ReferenceLease)
        : {
            active: 0,
            pending: 0,
            archived: 0,
            isGold,
            isHoldout,
            deletionStatus: 'ACTIVE'
          };

      if (currentLease.deletionStatus === 'DELETE_RESERVED') {
        const err: any = new Error(`Lock ${key} is reserved for physical deletion`);
        err.httpStatus = 409;
        err.code = 'CONCURRENCY_CONFLICT';
        throw err;
      }

      const nextLease: ReferenceLease = {
        ...currentLease,
        active: currentLease.active + 1,
        isGold: currentLease.isGold || isGold,
        isHoldout: currentLease.isHoldout || isHoldout,
        deletionStatus: 'ACTIVE'
      };
      tx.set(lockRef, nextLease, { merge: true });
    });
  }

  public async releaseReference(key: string): Promise<void> {
    return this.db.runTransaction(async (tx: any) => {
      const lockRef = this.getDocRef(key);
      const doc = await tx.get(lockRef);
      if (!doc.exists) return;
      const currentLease = doc.data() as ReferenceLease;
      const nextLease: ReferenceLease = {
        ...currentLease,
        active: Math.max(0, currentLease.active - 1),
        archived: currentLease.archived + 1
      };
      tx.set(lockRef, nextLease, { merge: true });
    });
  }
}

/**
 * VQC 7.3 S3.3 / S3.4 — Hybrid Persistence & Visual Evidence Integrity Service.
 * Implements strict tenant namespace boundaries, independent SHA-256 verification,
 * object generation precondition checks, failure recovery lifecycle, and safe physical deletion.
 */
export class HybridStorageService {
  private static provider: IGcsStorageProvider = new DefaultGcsStorageProvider();

  public static getProvider(): IGcsStorageProvider {
    return this.provider;
  }

  public static setMockProviderForTesting(provider: IGcsStorageProvider | null) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SECURITY VIOLATION: Mock GCS provider is strictly forbidden in production');
    }
    this.provider = provider || new DefaultGcsStorageProvider();
  }

  public static async verifyPinnedObject(options: VerifyOptions): Promise<GcsVerifiedObject> {
    const adapter = new PinnedGcsStorageAdapter(this.provider);
    return verifyPinnedGcsObject(adapter, options);
  }

  public static async deleteGenerationSafely(
    lockStore: ObjectReferenceLockStore,
    options: SafeDeleteOptions
  ): Promise<'DELETED'> {
    const adapter = new PinnedGcsStorageAdapter(this.provider);
    return deleteGcsGenerationSafely(adapter, lockStore, options);
  }

  /**
   * Validates that an object path is strictly within the owner's namespace with zero path traversal.
   */
  public static validateObjectPathAndNamespace(params: {
    storageObjectPath: string;
    ownerId: string;
    gameId?: string;
    snapId?: string;
  }): { valid: boolean; error?: string } {
    const raw = params.storageObjectPath;
    if (!raw || typeof raw !== 'string') {
      return { valid: false, error: 'storageObjectPath is required' };
    }

    // Traversal and malformed path checks
    if (
      raw.includes('..') ||
      raw.includes('\\') ||
      raw.startsWith('/') ||
      raw.includes('://') ||
      raw.includes('\0')
    ) {
      return { valid: false, error: 'Path traversal or invalid path characters detected' };
    }

    const cleanUser = (params.ownerId || '').replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!cleanUser) {
      return { valid: false, error: 'Invalid owner ID' };
    }

    // Supported owner prefixes
    const authorizedPrefixes = [
      `vqc-film/users/${cleanUser}/`,
      `users/${cleanUser}/`,
      `staging/${cleanUser}/`
    ];

    const hasValidPrefix = authorizedPrefixes.some((p) => raw.startsWith(p));
    if (!hasValidPrefix) {
      return {
        valid: false,
        error: `Object path is outside the authenticated owner's namespace (${cleanUser})`
      };
    }

    // If gameId is specified and path includes /games/, verify it matches
    if (params.gameId && raw.includes('/games/')) {
      const cleanGame = params.gameId.replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!raw.includes(`/games/${cleanGame}/`)) {
        return {
          valid: false,
          error: `Object path does not match the specified gameId (${params.gameId})`
        };
      }
    }

    // If snapId is specified and path includes /snaps/, verify it matches
    if (params.snapId && raw.includes('/snaps/')) {
      const cleanSnap = params.snapId.replace(/[^a-zA-Z0-9._-]/g, '_');
      if (!raw.includes(`/snaps/${cleanSnap}/`)) {
        return {
          valid: false,
          error: `Object path does not match the specified snapId (${params.snapId})`
        };
      }
    }

    return { valid: true };
  }

  /**
   * Computes SHA-256 hex digest of a buffer.
   */
  public static computeSha256(buffer: Buffer): string {
    return crypto.createHash('sha256').update(buffer).digest('hex');
  }

  /**
   * Verifies effective object integrity in GCS and commits a lightweight reference document in Firestore.
   */
  public static async verifyAndCommitArtifactReference(params: {
    ownerId: string;
    gameId: string;
    snapId?: string;
    clipId?: string;
    input: VerifyAndCommitArtifactInput;
    objectContentBuffer?: Buffer;
  }): Promise<GcsArtifactReferenceRecord> {
    const { ownerId, gameId, snapId, clipId, input } = params;

    // 1. Strict Namespace & Traversal Check
    const pathValidation = this.validateObjectPathAndNamespace({
      storageObjectPath: input.storageObjectPath,
      ownerId,
      gameId,
      snapId
    });
    if (!pathValidation.valid) {
      const err: any = new Error(`FORBIDDEN_NAMESPACE: ${pathValidation.error}`);
      err.httpStatus = 403;
      err.code = 'FORBIDDEN_NAMESPACE';
      throw err;
    }

    // 2. Validate GCS URI consistency
    const expectedUri = `gs://${input.storageBucket}/${input.storageObjectPath}`;
    if (input.gcsUri !== expectedUri) {
      const err: any = new Error(
        `GCS_URI_MISMATCH: Declared URI "${input.gcsUri}" does not match bucket/path "${expectedUri}"`
      );
      err.httpStatus = 400;
      err.code = 'GCS_URI_MISMATCH';
      throw err;
    }

    // 3. Inspect Object in GCS
    const exists = await this.provider.objectExists(input.storageBucket, input.storageObjectPath);
    if (!exists) {
      const err: any = new Error(
        `GCS_OBJECT_NOT_FOUND: Object does not exist in Google Cloud Storage at ${expectedUri}`
      );
      err.httpStatus = 404;
      err.code = 'GCS_OBJECT_NOT_FOUND';
      throw err;
    }

    const metadata = await this.provider.getObjectMetadata(
      input.storageBucket,
      input.storageObjectPath
    );

    // Size validation
    if (metadata.sizeBytes <= 0) {
      const err: any = new Error(`GCS_OBJECT_EMPTY: Object at ${expectedUri} has 0 bytes`);
      err.httpStatus = 422;
      err.code = 'GCS_OBJECT_EMPTY';
      throw err;
    }

    if (input.sizeBytes !== undefined && input.sizeBytes !== metadata.sizeBytes) {
      const err: any = new Error(
        `SIZE_MISMATCH: Declared size ${input.sizeBytes} bytes diverges from actual GCS size ${metadata.sizeBytes} bytes`
      );
      err.httpStatus = 422;
      err.code = 'SIZE_MISMATCH';
      throw err;
    }

    // Generation precondition check
    if (input.expectedGeneration && metadata.generation !== input.expectedGeneration) {
      const err: any = new Error(
        `CONCURRENCY_CONFLICT: Object generation mismatch. Found ${metadata.generation}, expected ${input.expectedGeneration}`
      );
      err.httpStatus = 409;
      err.code = 'CONCURRENCY_CONFLICT';
      throw err;
    }

    // 4. Independent Content SHA-256 Calculation & Verification
    let contentBuffer = params.objectContentBuffer;
    if (!contentBuffer) {
      contentBuffer = await this.provider.readObjectContent(
        input.storageBucket,
        input.storageObjectPath
      );
    }
    const actualSha256 = this.computeSha256(contentBuffer);
    if (actualSha256.toLowerCase() !== input.sha256.toLowerCase()) {
      const err: any = new Error(
        `SHA256_MISMATCH: Object content SHA-256 (${actualSha256}) diverges from client declared hash (${input.sha256})`
      );
      err.httpStatus = 422;
      err.code = 'SHA256_MISMATCH';
      throw err;
    }

    // 5. Invariant: Never auto-promote DRAFT to GOLD, canUseInTacticalAnalysis strictly false
    const reviewStatus: HybridArtifactReviewStatus = input.reviewStatus;
    const now = new Date().toISOString();
    const referenceId = `ART-${crypto.randomUUID()}`;

    const record: GcsArtifactReferenceRecord = {
      referenceId,
      ownerId,
      gameId,
      clipId,
      snapId,
      artifactType: input.artifactType,
      storageBucket: input.storageBucket,
      storageObjectPath: input.storageObjectPath,
      gcsUri: expectedUri,
      objectGeneration: metadata.generation,
      sizeBytes: metadata.sizeBytes,
      sha256: actualSha256,
      contentType: metadata.contentType || input.contentType || 'application/json',
      schemaVersion: CANONICAL_SCHEMA_VERSION,
      contractVersion: input.contractVersion,
      evidenceVersion: input.evidenceVersion,
      analysisRunId: input.analysisRunId,
      sourceVideoSha256: input.sourceVideoSha256,
      reviewStatus,
      canUseInTacticalAnalysis: false,
      lifecycleStatus: 'REFERENCE_COMMITTED',
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now
    };

    // 6. Transactional Firestore Commit
    return await FirestoreRepository.createArtifactReference(ownerId, record, {
      idempotencyKey: input.idempotencyKey
    });
  }

  /**
   * Executes safe physical GCS deletion of all non-shared, non-GOLD objects scheduled by a cascade deletion plan.
   */
  public static async executePhysicalCascadeCleanup(
    ownerId: string,
    planId: string,
    options?: { simulateFailureAtCount?: number }
  ): Promise<GcsCleanupSummary> {
    const plan = await FirestoreRepository.getDeletionPlanById(ownerId, planId);
    if (!plan) {
      const err: any = new Error(`Deletion plan ${planId} not found or not accessible`);
      err.httpStatus = 404;
      throw err;
    }

    if (plan.ownerId !== ownerId) {
      const err: any = new Error(`Forbidden: plan belongs to another coach`);
      err.httpStatus = 403;
      throw err;
    }

    const candidates: Array<{
      bucket: string;
      path: string;
      isGold: boolean;
      entityId: string;
      generation?: string;
    }> = [];

    if (plan.targetStorageObjects && plan.targetStorageObjects.length > 0) {
      candidates.push(...plan.targetStorageObjects);
    } else {
      // Gather candidate objects from live Firestore records linked to this game as fallback
      const [clips, snaps, artifactRefs, trajRefs] = await Promise.all([
        FirestoreRepository.getClips(ownerId, plan.gameId),
        FirestoreRepository.getSnaps(ownerId, plan.gameId),
        FirestoreRepository.getArtifactReferencesByGame(ownerId, plan.gameId),
        FirestoreRepository.getTrajectoryReferencesByGame(ownerId, plan.gameId)
      ]);

      // Clips
      for (const c of clips) {
        if (c.storageBucket && c.storageObjectPath) {
          candidates.push({
            bucket: c.storageBucket,
            path: c.storageObjectPath,
            isGold: false,
            entityId: c.clipId
          });
        }
      }

      // Snaps (subclips & frames)
      for (const s of snaps) {
        if (s.snapClipObjectPath) {
          candidates.push({
            bucket: CloudStorageService.getBucketName() || 'default-bucket',
            path: s.snapClipObjectPath,
            isGold: false,
            entityId: s.snapId
          });
        }
        if (Array.isArray(s.extractedFrames)) {
          for (const f of s.extractedFrames) {
            if (f.storageObjectPath) {
              candidates.push({
                bucket: f.storageBucket || CloudStorageService.getBucketName() || 'default-bucket',
                path: f.storageObjectPath,
                isGold: false,
                entityId: `${s.snapId}_f${f.index}`
              });
            }
          }
        }
      }

      // Trajectory references
      for (const tr of trajRefs) {
        const isGold =
          tr.contractVersion.includes('GOLD') ||
          tr.contractVersion.includes('HOLDOUT') ||
          (tr.reviewStatus === 'HUMAN_CONFIRMED' && tr.contractVersion.includes('GOLD'));
        candidates.push({
          bucket: tr.storageBucket,
          path: tr.storageObjectPath,
          isGold: Boolean(isGold),
          entityId: tr.trajectoryRefId,
          generation: tr.objectGeneration
        });
      }

      // Artifact references
      for (const a of artifactRefs) {
        const isGold =
          a.reviewStatus === 'GOLD' ||
          a.reviewStatus === 'HOLDOUT' ||
          a.contractVersion.includes('GOLD') ||
          a.contractVersion.includes('HOLDOUT');
        candidates.push({
          bucket: a.storageBucket,
          path: a.storageObjectPath,
          isGold: Boolean(isGold),
          entityId: a.referenceId,
          generation: a.objectGeneration
        });
      }
    }

    let deletedObjects = 0;
    let skippedSharedObjects = 0;
    let preservedGoldObjects = 0;
    let failedObjects = 0;

    const seenPaths = new Set<string>();

    for (let i = 0; i < candidates.length; i++) {
      const item = candidates[i];
      if (seenPaths.has(item.path)) continue;
      seenPaths.add(item.path);

      // 1. Strict GOLD / HOLDOUT Preservation
      if (item.isGold) {
        preservedGoldObjects++;
        continue;
      }

      // 2. Simulated failure test hook
      if (
        options?.simulateFailureAtCount !== undefined &&
        deletedObjects >= options.simulateFailureAtCount
      ) {
        failedObjects++;
        continue;
      }

      // 3. Shared Reference Check: is this path referenced by any other active Game?
      const isShared = await FirestoreRepository.isStoragePathShared(
        ownerId,
        item.path,
        plan.gameId
      );
      if (isShared) {
        skippedSharedObjects++;
        continue;
      }

      // 4. Namespace Validation
      const pathValid = this.validateObjectPathAndNamespace({
        storageObjectPath: item.path,
        ownerId
      });
      if (!pathValid.valid) {
        failedObjects++;
        continue;
      }

      // 5. Physical Deletion in GCS with generation precondition
      try {
        const ok = await this.provider.deleteObject(item.bucket, item.path, {
          ifGenerationMatch: item.generation
        });
        if (ok) deletedObjects++;
        else failedObjects++;
      } catch (delErr: any) {
        failedObjects++;
      }
    }

    const summary: GcsCleanupSummary = {
      totalObjects: seenPaths.size,
      deletedObjects,
      skippedSharedObjects,
      preservedGoldObjects,
      failedObjects,
      status: failedObjects > 0 ? 'FAILED_RECOVERABLE' : 'CLEANUP_COMPLETE'
    };

    // Update plan with cleanup results
    await FirestoreRepository.updateDeletionPlanCleanupSummary(ownerId, planId, summary);

    return summary;
  }
}
