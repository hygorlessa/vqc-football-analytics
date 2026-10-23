/**
 * Offline-only adapter contracts for generation-pinned streaming verification and
 * deny-by-default physical deletion. No Google SDK import, network or credentials.
 */
import { createHash } from 'crypto';

export interface GcsMetadata {
  generation: string;
  sizeBytes: number;
  contentType: string;
}
export interface PinnedGcsProvider {
  getMetadata(bucket: string, objectPath: string): Promise<GcsMetadata>;
  streamGeneration(bucket: string, objectPath: string, generation: string): AsyncIterable<Uint8Array>;
  deleteGeneration(bucket: string, objectPath: string, generation: string): Promise<void>;
}
export interface GcsVerifiedObject {
  bucket: string;
  objectPath: string;
  generation: string;
  sizeBytes: number;
  sha256: string;
  contentType: string;
}
export class S3GcsSafetyError extends Error {
  readonly code:
    | 'FORBIDDEN_NAMESPACE' | 'INVALID_OBJECT' | 'GENERATION_CHANGED'
    | 'HASH_MISMATCH' | 'SIZE_MISMATCH' | 'OVERSIZE'
    | 'DELETE_DISABLED' | 'OBJECT_REFERENCED' | 'GOLD_PROTECTED'
  ;
  constructor(code: S3GcsSafetyError['code'], message: string) {
    super(message); this.code = code; this.name = 'S3GcsSafetyError';
  }
}

const validPart = (v: string) => /^[A-Za-z0-9_-]{1,128}$/.test(v);
export function assertOwnedGcsPath(ownerUid: string, objectPath: string): void {
  if (!validPart(ownerUid) || !objectPath || objectPath.length > 1024 ||
    /\\|%2f|%5c|%2e|\0|[\x00-\x1F]|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/i.test(objectPath) ||
    ![`vqc-film/users/${ownerUid}/`, `users/${ownerUid}/`, `coaches/${ownerUid}/`, `staging/${ownerUid}/`, `staging/users/${ownerUid}/`]
      .some(prefix => objectPath.startsWith(prefix))) {
    throw new S3GcsSafetyError('FORBIDDEN_NAMESPACE', 'Object path outside the authenticated owner namespace');
  }
}

export interface VerifyOptions {
  ownerUid: string;
  bucket: string;
  objectPath: string;
  declaredSha256: string;
  expectedGeneration?: string;
  maxBytes: number;
}
/**
 * Reads only the generation supplied to the provider, computes SHA-256 by chunk,
 * checks latest-generation consistency before accepting reference. A real adapter
 * must enforce generation on the read request, not just return the latest bytes.
 */
export async function verifyPinnedGcsObject(
  provider: PinnedGcsProvider,
  options: VerifyOptions,
): Promise<GcsVerifiedObject> {
  assertOwnedGcsPath(options.ownerUid, options.objectPath);
  if (!/^[a-f0-9]{64}$/i.test(options.declaredSha256)
      || !Number.isSafeInteger(options.maxBytes) || options.maxBytes <= 0) {
    throw new S3GcsSafetyError('INVALID_OBJECT', 'Invalid checksum or maximum size');
  }
  const before = await provider.getMetadata(options.bucket, options.objectPath);
  if (options.expectedGeneration && before.generation !== options.expectedGeneration) {
    throw new S3GcsSafetyError('GENERATION_CHANGED', 'Generation differs from requested generation');
  }
  if (!Number.isSafeInteger(before.sizeBytes) || before.sizeBytes < 1) {
    throw new S3GcsSafetyError('INVALID_OBJECT', 'Empty or invalid object');
  }
  if (before.sizeBytes > options.maxBytes) throw new S3GcsSafetyError('OVERSIZE', 'Object exceeds verification budget');
  const digest = createHash('sha256');
  let count = 0;
  for await (const chunk of provider.streamGeneration(options.bucket, options.objectPath, before.generation)) {
    count += chunk.byteLength;
    if (count > options.maxBytes) throw new S3GcsSafetyError('OVERSIZE', 'Stream exceeds verification budget');
    digest.update(chunk);
  }
  const actualHash = digest.digest('hex');
  if (count !== before.sizeBytes) throw new S3GcsSafetyError('SIZE_MISMATCH', 'Streamed bytes do not match metadata size');
  if (actualHash !== options.declaredSha256.toLowerCase()) {
    throw new S3GcsSafetyError('HASH_MISMATCH', 'Object digest does not match claim');
  }
  const after = await provider.getMetadata(options.bucket, options.objectPath);
  if (after.generation !== before.generation || after.sizeBytes !== count) {
    throw new S3GcsSafetyError('GENERATION_CHANGED', 'Object changed during verification');
  }
  return { bucket: options.bucket, objectPath: options.objectPath,
    generation: before.generation, sizeBytes: count, sha256: actualHash, contentType: before.contentType };
}

export interface ReferenceLease {
  active: number;
  pending: number;
  archived: number;
  isGold: boolean;
  isHoldout: boolean;
  deletionStatus: 'ACTIVE' | 'DELETE_RESERVED' | 'DELETED';
}
/**
 * Must be implemented with Firestore runTransaction on an object+generation lock.
 * A count-only lookup outside a transaction is NOT concurrency-safe.
 */
export interface ObjectReferenceLockStore {
  reserveDeletion(key: string): Promise<'RESERVED' | 'REFERENCED' | 'PROTECTED'>;
  getReferenceLease(key: string): Promise<ReferenceLease>;
}
export function gcsObjectLockKey(bucket: string, path: string, generation: string): string {
  return createHash('sha256').update(JSON.stringify([bucket, path, generation])).digest('hex');
}

export interface SafeDeleteOptions {
  projectId: string;
  ownerUid: string;
  bucket: string;
  objectPath: string;
  expectedGeneration: string;
  /** Explicitly disabled unless a separate operator-authorized staging gate exists. */
  operatorConfirmation?: string;
}
/** DENY by default, including in tests unless the caller explicitly injects authorization. */
export async function deleteGcsGenerationSafely(
  provider: PinnedGcsProvider,
  lockStore: ObjectReferenceLockStore,
  options: SafeDeleteOptions,
): Promise<'DELETED'> {
  assertOwnedGcsPath(options.ownerUid, options.objectPath);
  if (options.projectId !== 'analise-de-videos-vqc-staging'
      || options.operatorConfirmation !== 'I_AUTHORIZE_S3_STAGING_GENERATION_DELETE'
      || process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED !== 'I_AUTHORIZE_S3_STAGING_GENERATION_DELETE') {
    throw new S3GcsSafetyError('DELETE_DISABLED', 'Physical deletion requires separate staging-only human authorization');
  }
  const key = gcsObjectLockKey(options.bucket, options.objectPath, options.expectedGeneration);
  const reserved = await lockStore.reserveDeletion(key);
  if (reserved === 'REFERENCED') throw new S3GcsSafetyError('OBJECT_REFERENCED', 'Object has active or pending references');
  if (reserved === 'PROTECTED') throw new S3GcsSafetyError('GOLD_PROTECTED', 'Preserved GOLD or HOLDOUT object');
  // Provider MUST issue ifGenerationMatch on exact generation. Never delete current/latest without precondition.
  await provider.deleteGeneration(options.bucket, options.objectPath, options.expectedGeneration);
  return 'DELETED';
}
