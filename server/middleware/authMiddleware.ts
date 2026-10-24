import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Request, Response, NextFunction } from 'express';
import { getAuth } from 'firebase-admin/auth';
import { GCPConfig } from '../config/gcpConfig';
import { AuthorizationError } from '../errors/vqcErrors';

export interface AuthenticatedCoach {
  uid: string;
  email?: string;
  displayName?: string;
  teamId: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedCoach;
    }
  }
}

export const MEDIA_SESSION_COOKIE_NAME = 'vqc_media_session';
export const MEDIA_SESSION_TTL_SECONDS = 30 * 60; // 30 minutes
const MAX_ALLOWED_TTL_MS = 2 * 60 * 60 * 1000; // Hard cap: 2 hours
const FIRESTORE_REVOCATION_COLLECTION = 'media_session_revocations';
const FIRESTORE_GLOBAL_DOC_ID = 'global_revocation_state_v1';

export interface MediaSessionTokenPayload {
  uid: string;
  email?: string;
  displayName: string;
  teamId: string;
  iat: number;
  exp: number;
  jti: string;
  sid: string;
  v: 1;
}

export interface MediaRevocationState {
  version: 1;
  updatedAtMs: number;
  /**
   * Per-token/per-session revocation map: jti -> token expiration timestamp (ms).
   * Entries are retained until their natural token expiration (`exp`) and never cleared on re-login.
   */
  revokedJtis: Record<string, number>;
  /**
   * Monotonic per-user revocation cutoff: uid -> timestamp (ms).
   * Any token for `uid` with `iat <= revokedUsers[uid]` is rejected.
   * Re-authentication never deletes this cutoff; new tokens are issued with `iat > revokedUsers[uid]`.
   */
  revokedUsers: Record<string, number>;
}

export interface RevocationMutationResult {
  revoked: boolean;
  persisted: boolean;
  uid?: string;
  jti?: string;
  cutoffMs?: number;
  error?: string;
}

/**
 * Minimal Firestore transaction interface compatible with `@google-cloud/firestore`.
 */
export interface FirestoreTransactionLike {
  get(docRef: any): Promise<{ exists: boolean; data(): any }>;
  set(docRef: any, data: any, options?: any): any;
}

/**
 * Minimal Firestore database interface compatible with `@google-cloud/firestore`.
 */
export interface FirestoreDbLike {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ exists: boolean; data(): any }>;
      set(data: any, options?: any): Promise<any>;
    };
  };
  runTransaction<T>(
    updateFunction: (transaction: FirestoreTransactionLike) => Promise<T>
  ): Promise<T>;
}

export interface MediaSessionManagerOptions {
  storageDir?: string;
  secretFilePath?: string;
  revocationStorePath?: string;
  secretOverride?: string;
  /**
   * Optional centralized transactional Firestore database instance for multi-instance production.
   */
  firestoreDb?: FirestoreDbLike | null;
  /**
   * Simulate or override Cloud Run environment detection.
   */
  isCloudRun?: boolean;
  /**
   * When true, any storage read failure during token verification fails closed (rejects the token).
   * Enabled by default in Cloud Run / production or when a transactional store is configured.
   */
  failClosedOnStoreError?: boolean;
  /**
   * For testing storage unavailability: forces persistence reads/writes to fail.
   */
  simulateStorageUnavailable?: boolean;
}

export interface MediaSessionSecurityDiagnostics {
  environment: 'cloud_run' | 'production' | 'development';
  revocationStoreBackend: 'firestore_transactional' | 'local_locked_file' | 'disabled_cloud_run';
  localFileStoreAllowed: boolean;
  hasDedicatedSigningSecretEnv: boolean;
  certifiedForLocalDevelopment: boolean;
  certifiedForDistributedProduction: boolean;
  productionRequirementsPending: string[];
}

function isCloudRunEnv(override?: boolean): boolean {
  if (typeof override === 'boolean') return override;
  return Boolean(
    process.env.K_SERVICE ||
      process.env.K_REVISION ||
      process.env.CLOUD_RUN_JOB ||
      process.env.VQC_DEPLOYMENT_TARGET === 'cloud_run'
  );
}

function resolveDefaultStorageDirs(customDir?: string): string[] {
  const envDir = process.env.VQC_MEDIA_AUTH_STORAGE_DIR?.trim();
  const dirs: string[] = [];
  if (customDir) dirs.push(customDir);
  if (envDir) dirs.push(envDir);
  dirs.push(path.join(os.homedir(), '.vqc'));
  dirs.push(path.join(os.tmpdir(), 'vqc-auth'));
  return dirs;
}

/**
 * Merges two revocation states monotonically:
 * - Never removes an unexpired `jti`
 * - Never decreases a `uid` revocation cutoff timestamp (`Math.max`)
 * - Prunes only `jti` entries whose `exp <= nowMs`
 */
export function mergeRevocationStatesMonotonically(
  states: Array<Partial<MediaRevocationState> | null | undefined>,
  nowMs: number = Date.now()
): MediaRevocationState {
  const mergedJtis: Record<string, number> = {};
  const mergedUsers: Record<string, number> = {};
  let maxUpdatedAt = nowMs;

  for (const st of states) {
    if (!st || typeof st !== 'object') continue;
    if (typeof st.updatedAtMs === 'number' && Number.isFinite(st.updatedAtMs)) {
      maxUpdatedAt = Math.max(maxUpdatedAt, st.updatedAtMs);
    }
    if (st.revokedJtis && typeof st.revokedJtis === 'object') {
      for (const [jti, expMs] of Object.entries(st.revokedJtis)) {
        if (typeof expMs === 'number' && Number.isFinite(expMs) && expMs > nowMs) {
          mergedJtis[jti] = Math.max(mergedJtis[jti] || 0, expMs);
        }
      }
    }
    if (st.revokedUsers && typeof st.revokedUsers === 'object') {
      for (const [uid, cutoffMs] of Object.entries(st.revokedUsers)) {
        if (typeof cutoffMs === 'number' && Number.isFinite(cutoffMs) && cutoffMs > 0) {
          mergedUsers[uid] = Math.max(mergedUsers[uid] || 0, cutoffMs);
        }
      }
    }
  }

  return {
    version: 1,
    updatedAtMs: maxUpdatedAt,
    revokedJtis: mergedJtis,
    revokedUsers: mergedUsers
  };
}

/**
 * Multi-instance-safe, transactional manager for HMAC-signed `vqc_media_session` cookies
 * and monotonic per-session (`jti`) + per-user (`uid`) revocation state.
 *
 * Security & Concurrency Architecture:
 * 1. In distributed production / Cloud Run, local-file-only revocation is strictly forbidden.
 *    Centralized Firestore transactional storage (`db.runTransaction`) is used for atomic
 *    read-modify-write across concurrent instances without lost updates.
 * 2. In local development, file persistence uses an atomic OS lockfile (`flag: 'wx'`) around
 *    reload-merge-write-fsync-rename so concurrent local requests/workers never overwrite each other.
 * 3. Issuing a new session cookie (`issueCookie` / `issueCookieAsync`) NEVER clears or weakens
 *    prior revocation state; old tokens remain permanently invalid.
 */
export class MediaSessionManager {
  private readonly options: MediaSessionManagerOptions;
  private cachedSigningKey: Buffer | null = null;
  private cachedSecretSource: string | undefined = undefined;
  private inMemoryFallback: MediaRevocationState = {
    version: 1,
    updatedAtMs: 0,
    revokedJtis: {},
    revokedUsers: {}
  };

  constructor(options: MediaSessionManagerOptions = {}) {
    this.options = options;
  }

  private getFirestoreDb(): FirestoreDbLike | null {
    if (this.options.firestoreDb !== undefined) {
      return this.options.firestoreDb;
    }
    if (process.env.VQC_USE_FIRESTORE_MEDIA_REVOCATION === 'true') {
      try {
        return GCPConfig.getFirestore() as unknown as FirestoreDbLike;
      } catch {
        return null;
      }
    }
    return null;
  }

  private isCloudRun(): boolean {
    return isCloudRunEnv(this.options.isCloudRun);
  }

  private isStorageUnavailableSimulated(): boolean {
    return (
      Boolean(this.options.simulateStorageUnavailable) ||
      process.env.VQC_SIMULATE_REVOCATION_STORE_FAILURE === 'true'
    );
  }

  public getDiagnostics(): MediaSessionSecurityDiagnostics {
    const cloudRun = this.isCloudRun();
    const isProd = cloudRun || process.env.NODE_ENV === 'production';
    const hasFirestoreStore = Boolean(this.getFirestoreDb());
    const envSecret = (
      this.options.secretOverride ??
      process.env.VQC_MEDIA_SESSION_SECRET ??
      ''
    ).trim();
    const hasDedicatedSecret = envSecret.length >= 32;

    const pending: string[] = [];
    if (!hasDedicatedSecret) {
      pending.push('Configure VQC_MEDIA_SESSION_SECRET (>= 32 chars) in Secret Manager / environment');
    }
    if (!hasFirestoreStore) {
      pending.push(
        'Enable centralized Firestore transactional revocation store (VQC_USE_FIRESTORE_MEDIA_REVOCATION=true with Firestore IAM permissions)'
      );
    }

    return {
      environment: cloudRun ? 'cloud_run' : isProd ? 'production' : 'development',
      revocationStoreBackend: hasFirestoreStore
        ? 'firestore_transactional'
        : cloudRun
        ? 'disabled_cloud_run'
        : 'local_locked_file',
      localFileStoreAllowed: !cloudRun,
      hasDedicatedSigningSecretEnv: hasDedicatedSecret,
      certifiedForLocalDevelopment: true,
      certifiedForDistributedProduction: hasDedicatedSecret && hasFirestoreStore,
      productionRequirementsPending: pending
    };
  }

  /**
   * Clears only in-memory caches to simulate a process restart while preserving persistent storage.
   */
  public clearInMemoryCacheForRestartSimulation(): void {
    this.cachedSigningKey = null;
    this.cachedSecretSource = undefined;
    this.inMemoryFallback = {
      version: 1,
      updatedAtMs: 0,
      revokedJtis: {},
      revokedUsers: {}
    };
  }

  private resolveSecretFilePath(): string | null {
    if (this.isCloudRun()) {
      // Never rely on container-local ephemeral files for signing secrets in Cloud Run
      return null;
    }
    if (this.options.secretFilePath) return this.options.secretFilePath;
    const envPath = process.env.VQC_MEDIA_SESSION_SECRET_PATH?.trim();
    if (envPath) return envPath;

    for (const dir of resolveDefaultStorageDirs(this.options.storageDir)) {
      try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        return path.join(dir, 'media-session-secret.key');
      } catch {
        // Try next candidate directory
      }
    }
    return null;
  }

  private resolveRevocationStorePath(): string | null {
    if (this.isCloudRun()) {
      // Forbidden: never use local-file-only revocation store in isolated Cloud Run instances
      return null;
    }
    if (this.options.revocationStorePath) return this.options.revocationStorePath;
    const envPath = process.env.VQC_MEDIA_REVOCATION_STORE_PATH?.trim();
    if (envPath) return envPath;

    for (const dir of resolveDefaultStorageDirs(this.options.storageDir)) {
      try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        return path.join(dir, 'media-session-revocations.json');
      } catch {
        // Try next candidate directory
      }
    }
    return null;
  }

  public getSigningKey(): Buffer {
    const configuredSecret = (
      this.options.secretOverride ??
      process.env.VQC_MEDIA_SESSION_SECRET ??
      ''
    ).trim();
    const secretFile = this.resolveSecretFilePath();
    const cacheTag = `${configuredSecret}::${secretFile || ''}::${this.isCloudRun()}`;

    if (this.cachedSigningKey && this.cachedSecretSource === cacheTag) {
      return this.cachedSigningKey;
    }

    let rawSecretMaterial: string | null = null;
    if (configuredSecret.length >= 32) {
      rawSecretMaterial = configuredSecret;
    } else if (this.isCloudRun()) {
      throw new Error(
        'VQC_MEDIA_SESSION_SECRET (>= 32 chars) is required in Cloud Run; container-local signing keys are forbidden.'
      );
    } else if (secretFile) {
      try {
        fs.mkdirSync(path.dirname(secretFile), { recursive: true, mode: 0o700 });
        if (fs.existsSync(secretFile)) {
          const existing = fs.readFileSync(secretFile, 'utf8').trim();
          if (existing.length >= 64) {
            rawSecretMaterial = existing;
          }
        }
        if (!rawSecretMaterial) {
          const generated = crypto.randomBytes(32).toString('hex');
          try {
            fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
            rawSecretMaterial = generated;
          } catch {
            if (fs.existsSync(secretFile)) {
              const existing = fs.readFileSync(secretFile, 'utf8').trim();
              if (existing.length >= 64) {
                rawSecretMaterial = existing;
              }
            }
            if (!rawSecretMaterial) {
              fs.writeFileSync(secretFile, generated, { encoding: 'utf8', mode: 0o600 });
              rawSecretMaterial = generated;
            }
          }
        }
      } catch {
        // Fall through to ephemeral fallback if filesystem is completely unwritable in local dev
      }
    }

    if (!rawSecretMaterial) {
      rawSecretMaterial = crypto.randomBytes(32).toString('hex');
    }

    const derived = crypto.hkdfSync(
      'sha256',
      Buffer.from(rawSecretMaterial, 'utf8'),
      Buffer.from('vqc-7.3-media-session-salt', 'utf8'),
      Buffer.from('vqc_media_session_hmac_sha256', 'utf8'),
      32
    );
    this.cachedSigningKey = Buffer.from(derived);
    this.cachedSecretSource = cacheTag;
    return this.cachedSigningKey;
  }

  /**
   * Acquires an exclusive OS lockfile (`wx`) to serialize concurrent local file mutations across
   * threads/processes, preventing lost updates during read-modify-write.
   */
  private withLocalFileLock<T>(storePath: string, fn: () => T): T {
    const lockPath = `${storePath}.lock`;
    const maxAttempts = 80;

    let acquiredFd: number | null = null;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        fs.mkdirSync(path.dirname(storePath), { recursive: true, mode: 0o700 });
        acquiredFd = fs.openSync(lockPath, 'wx', 0o600);
        fs.writeFileSync(acquiredFd, `${process.pid}:${Date.now()}`, 'utf8');
        break;
      } catch (err: any) {
        if (err && err.code === 'EEXIST') {
          try {
            const stat = fs.statSync(lockPath);
            if (Date.now() - stat.mtimeMs > 2000) {
              fs.unlinkSync(lockPath);
              continue;
            }
          } catch {
            // Lock already released
          }
          // Brief busy-wait backoff (0.5ms) for synchronous cross-process lock contention
          const waitUntil = Date.now() + 1;
          while (Date.now() < waitUntil) {
            // spin
          }
          continue;
        }
        throw err;
      }
    }

    if (acquiredFd === null) {
      throw new Error('Timed out acquiring exclusive lock on media revocation store.');
    }

    try {
      return fn();
    } finally {
      try {
        fs.closeSync(acquiredFd);
      } catch {
        // Ignore close error
      }
      try {
        fs.unlinkSync(lockPath);
      } catch {
        // Ignore unlink error
      }
    }
  }

  private readDiskStateRaw(storePath: string): Partial<MediaRevocationState> | null {
    if (!fs.existsSync(storePath)) {
      return null;
    }
    const raw = fs.readFileSync(storePath, 'utf8').trim();
    if (!raw) return null;
    return JSON.parse(raw) as Partial<MediaRevocationState>;
  }

  public loadRevocationState(nowMs: number = Date.now()): MediaRevocationState {
    if (this.isStorageUnavailableSimulated()) {
      throw new Error('Media revocation store is unavailable.');
    }
    if (this.isCloudRun() && !this.getFirestoreDb()) {
      throw new Error(
        'Local file revocation store is disabled in isolated Cloud Run instances; centralized Firestore transactional store is required.'
      );
    }

    const storePath = this.resolveRevocationStorePath();
    if (!storePath) {
      const merged = mergeRevocationStatesMonotonically([this.inMemoryFallback], nowMs);
      this.inMemoryFallback = merged;
      return merged;
    }

    const parsed = this.readDiskStateRaw(storePath);
    const merged = mergeRevocationStatesMonotonically([this.inMemoryFallback, parsed], nowMs);
    this.inMemoryFallback = merged;
    return merged;
  }

  public async loadRevocationStateAsync(nowMs: number = Date.now()): Promise<MediaRevocationState> {
    if (this.isStorageUnavailableSimulated()) {
      throw new Error('Media revocation store is unavailable.');
    }

    const firestoreDb = this.getFirestoreDb();
    if (firestoreDb) {
      const docRef = firestoreDb
        .collection(FIRESTORE_REVOCATION_COLLECTION)
        .doc(FIRESTORE_GLOBAL_DOC_ID);
      const snap = await docRef.get();
      const remoteData = snap.exists ? (snap.data() as Partial<MediaRevocationState>) : null;
      const merged = mergeRevocationStatesMonotonically([this.inMemoryFallback, remoteData], nowMs);
      this.inMemoryFallback = merged;
      return merged;
    }

    return this.loadRevocationState(nowMs);
  }

  /**
   * Atomically merges and persists a revocation delta into the local locked file store.
   * Never enabled in Cloud Run.
   */
  private persistLocalDeltaAtomically(
    delta: Partial<MediaRevocationState>,
    nowMs: number = Date.now()
  ): { persisted: boolean; state: MediaRevocationState; error?: string } {
    if (this.isStorageUnavailableSimulated()) {
      return {
        persisted: false,
        state: this.inMemoryFallback,
        error: 'Media revocation storage is currently unavailable.'
      };
    }

    if (this.isCloudRun()) {
      return {
        persisted: false,
        state: this.inMemoryFallback,
        error:
          'Distributed revocation via local file is forbidden in Cloud Run; configure centralized Firestore transactional storage.'
      };
    }

    const storePath = this.resolveRevocationStorePath();
    if (!storePath) {
      return {
        persisted: false,
        state: this.inMemoryFallback,
        error: 'No writable path available for media revocation store.'
      };
    }

    try {
      const committedState = this.withLocalFileLock(storePath, () => {
        let diskState: Partial<MediaRevocationState> | null = null;
        if (fs.existsSync(storePath)) {
          const raw = fs.readFileSync(storePath, 'utf8').trim();
          if (raw) {
            diskState = JSON.parse(raw) as Partial<MediaRevocationState>;
          }
        }
        const merged = mergeRevocationStatesMonotonically(
          [this.inMemoryFallback, diskState, delta],
          nowMs
        );
        const serialized = JSON.stringify(merged);
        const tmpPath = `${storePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
        const fd = fs.openSync(tmpPath, 'w', 0o600);
        try {
          fs.writeFileSync(fd, serialized, 'utf8');
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        try {
          fs.renameSync(tmpPath, storePath);
        } catch {
          fs.writeFileSync(storePath, serialized, { encoding: 'utf8', mode: 0o600 });
          try {
            fs.unlinkSync(tmpPath);
          } catch {
            // Ignore temp cleanup failure
          }
        }
        this.inMemoryFallback = merged;
        return merged;
      });

      return { persisted: true, state: committedState };
    } catch (err: any) {
      return {
        persisted: false,
        state: this.inMemoryFallback,
        error: err?.message || 'Failed to persist media session revocation to local store.'
      };
    }
  }

  /**
   * Atomically merges and persists a revocation delta using a Firestore transaction (`runTransaction`)
   * when Firestore is configured, or falls back to the local locked file store in local development.
   */
  private async persistDeltaTransactionallyAsync(
    delta: Partial<MediaRevocationState>,
    nowMs: number = Date.now()
  ): Promise<{ persisted: boolean; state: MediaRevocationState; error?: string }> {
    if (this.isStorageUnavailableSimulated()) {
      return {
        persisted: false,
        state: this.inMemoryFallback,
        error: 'Media revocation storage is currently unavailable.'
      };
    }

    const firestoreDb = this.getFirestoreDb();
    if (firestoreDb) {
      try {
        const docRef = firestoreDb
          .collection(FIRESTORE_REVOCATION_COLLECTION)
          .doc(FIRESTORE_GLOBAL_DOC_ID);
        const committed = await firestoreDb.runTransaction(async (tx) => {
          const snap = await tx.get(docRef);
          const existing = snap.exists ? (snap.data() as Partial<MediaRevocationState>) : null;
          const merged = mergeRevocationStatesMonotonically([existing, delta], nowMs);
          tx.set(docRef, merged);
          return merged;
        });
        this.inMemoryFallback = mergeRevocationStatesMonotonically(
          [this.inMemoryFallback, committed],
          nowMs
        );
        return { persisted: true, state: this.inMemoryFallback };
      } catch (err: any) {
        return {
          persisted: false,
          state: this.inMemoryFallback,
          error:
            err?.message ||
            'Failed to commit media session revocation in Firestore transaction.'
        };
      }
    }

    return this.persistLocalDeltaAtomically(delta, nowMs);
  }

  private buildSignedTokenFromState(
    user: AuthenticatedCoach,
    state: MediaRevocationState,
    ttlSeconds: number = MEDIA_SESSION_TTL_SECONDS
  ): string {
    const existingCutoffMs = state.revokedUsers[user.uid] ?? 0;
    // Monotonically advance `iat` past any prior user revocation cutoff so the new session is valid
    // WITHOUT ever clearing or weakening the revocation cutoff for previously issued tokens.
    const issuedAtMs = Math.max(Date.now(), existingCutoffMs + 1);
    const boundedTtlMs = Math.min(Math.max(1, ttlSeconds) * 1000, MAX_ALLOWED_TTL_MS);

    const payload: MediaSessionTokenPayload = {
      uid: user.uid,
      email: user.email,
      displayName: user.displayName || user.email || user.uid,
      teamId: user.teamId || `team_${user.uid}`,
      iat: issuedAtMs,
      exp: issuedAtMs + boundedTtlMs,
      jti: crypto.randomBytes(16).toString('hex'),
      sid: crypto.randomBytes(16).toString('hex'),
      v: 1
    };

    const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sigB64 = crypto
      .createHmac('sha256', this.getSigningKey())
      .update(payloadB64)
      .digest('base64url');
    return `${payloadB64}.${sigB64}`;
  }

  public createToken(
    user: AuthenticatedCoach,
    ttlSeconds: number = MEDIA_SESSION_TTL_SECONDS
  ): string {
    let state: MediaRevocationState;
    try {
      state = this.loadRevocationState();
    } catch {
      state = this.inMemoryFallback;
    }
    return this.buildSignedTokenFromState(user, state, ttlSeconds);
  }

  public async createTokenAsync(
    user: AuthenticatedCoach,
    ttlSeconds: number = MEDIA_SESSION_TTL_SECONDS
  ): Promise<string> {
    const state = await this.loadRevocationStateAsync();
    return this.buildSignedTokenFromState(user, state, ttlSeconds);
  }

  private verifySignatureAndDecodeRawPayload(token: string): MediaSessionTokenPayload | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;

    let signingKey: Buffer;
    try {
      signingKey = this.getSigningKey();
    } catch {
      return null;
    }

    const expectedSigB64 = crypto
      .createHmac('sha256', signingKey)
      .update(payloadB64)
      .digest('base64url');

    const actualBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return null;
    }

    try {
      const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
      if (
        !parsed ||
        parsed.v !== 1 ||
        typeof parsed.uid !== 'string' ||
        !parsed.uid.trim() ||
        typeof parsed.jti !== 'string' ||
        !parsed.jti.trim() ||
        typeof parsed.iat !== 'number' ||
        !Number.isFinite(parsed.iat) ||
        typeof parsed.exp !== 'number' ||
        !Number.isFinite(parsed.exp)
      ) {
        return null;
      }
      return {
        uid: parsed.uid.trim(),
        email: typeof parsed.email === 'string' ? parsed.email : undefined,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : parsed.uid.trim(),
        teamId:
          typeof parsed.teamId === 'string' && parsed.teamId
            ? parsed.teamId
            : `team_${parsed.uid.trim()}`,
        iat: parsed.iat,
        exp: parsed.exp,
        jti: parsed.jti.trim(),
        sid: typeof parsed.sid === 'string' && parsed.sid ? parsed.sid : parsed.jti.trim(),
        v: 1
      };
    } catch {
      return null;
    }
  }

  private validateDecodedPayloadAgainstState(
    parsed: MediaSessionTokenPayload,
    state: MediaRevocationState,
    nowMs: number = Date.now()
  ): MediaSessionTokenPayload | null {
    const userCutoffMs = state.revokedUsers[parsed.uid] ?? 0;
    const maxAllowedIatMs = Math.max(nowMs + 5000, userCutoffMs + 5000);

    if (
      parsed.iat > maxAllowedIatMs ||
      parsed.exp <= nowMs ||
      parsed.exp - parsed.iat > MAX_ALLOWED_TTL_MS
    ) {
      return null;
    }

    if (state.revokedJtis[parsed.jti] !== undefined) {
      return null;
    }

    if (userCutoffMs > 0 && parsed.iat <= userCutoffMs) {
      return null;
    }

    return parsed;
  }

  private shouldFailClosedOnStoreError(): boolean {
    if (typeof this.options.failClosedOnStoreError === 'boolean') {
      return this.options.failClosedOnStoreError;
    }
    return (
      this.isCloudRun() ||
      Boolean(this.getFirestoreDb()) ||
      this.isStorageUnavailableSimulated()
    );
  }

  public parseAndVerifyTokenPayload(token: string): MediaSessionTokenPayload | null {
    const parsed = this.verifySignatureAndDecodeRawPayload(token);
    if (!parsed) return null;

    const nowMs = Date.now();
    try {
      const state = this.loadRevocationState(nowMs);
      return this.validateDecodedPayloadAgainstState(parsed, state, nowMs);
    } catch {
      if (this.shouldFailClosedOnStoreError()) {
        return null;
      }
      return this.validateDecodedPayloadAgainstState(parsed, this.inMemoryFallback, nowMs);
    }
  }

  public async parseAndVerifyTokenPayloadAsync(
    token: string
  ): Promise<MediaSessionTokenPayload | null> {
    const parsed = this.verifySignatureAndDecodeRawPayload(token);
    if (!parsed) return null;

    const nowMs = Date.now();
    try {
      const state = await this.loadRevocationStateAsync(nowMs);
      return this.validateDecodedPayloadAgainstState(parsed, state, nowMs);
    } catch {
      if (this.shouldFailClosedOnStoreError()) {
        return null;
      }
      return this.validateDecodedPayloadAgainstState(parsed, this.inMemoryFallback, nowMs);
    }
  }

  public verifyToken(token: string): AuthenticatedCoach | null {
    const payload = this.parseAndVerifyTokenPayload(token);
    if (!payload) return null;
    return {
      uid: payload.uid,
      email: payload.email,
      displayName: payload.displayName,
      teamId: payload.teamId
    };
  }

  public async verifyTokenAsync(token: string): Promise<AuthenticatedCoach | null> {
    const payload = await this.parseAndVerifyTokenPayloadAsync(token);
    if (!payload) return null;
    return {
      uid: payload.uid,
      email: payload.email,
      displayName: payload.displayName,
      teamId: payload.teamId
    };
  }

  private buildTokenRevocationDelta(
    parsed: MediaSessionTokenPayload,
    nowMs: number
  ): Partial<MediaRevocationState> {
    const effectiveExp = Math.max(parsed.exp, nowMs + 60_000);
    const cutoffMs = Math.max(nowMs, parsed.iat);
    return {
      version: 1,
      updatedAtMs: nowMs,
      revokedJtis: {
        [parsed.jti]: effectiveExp
      },
      revokedUsers: {
        [parsed.uid]: cutoffMs
      }
    };
  }

  /**
   * Revokes a specific media session token (by `jti` AND advancing the user's cutoff to at least `token.iat`).
   * Only declares `revoked: true` when `persisted: true` is confirmed.
   */
  public revokeToken(token: string): RevocationMutationResult {
    const parsed = this.verifySignatureAndDecodeRawPayload(token);
    if (!parsed) {
      return { revoked: false, persisted: false };
    }

    const nowMs = Date.now();
    const delta = this.buildTokenRevocationDelta(parsed, nowMs);
    const result = this.persistLocalDeltaAtomically(delta, nowMs);
    return {
      revoked: result.persisted,
      persisted: result.persisted,
      uid: parsed.uid,
      jti: parsed.jti,
      cutoffMs: result.state.revokedUsers[parsed.uid],
      ...(result.error ? { error: result.error } : {})
    };
  }

  public async revokeTokenAsync(token: string): Promise<RevocationMutationResult> {
    const parsed = this.verifySignatureAndDecodeRawPayload(token);
    if (!parsed) {
      return { revoked: false, persisted: false };
    }

    const nowMs = Date.now();
    const delta = this.buildTokenRevocationDelta(parsed, nowMs);
    const result = await this.persistDeltaTransactionallyAsync(delta, nowMs);
    return {
      revoked: result.persisted,
      persisted: result.persisted,
      uid: parsed.uid,
      jti: parsed.jti,
      cutoffMs: result.state.revokedUsers[parsed.uid],
      ...(result.error ? { error: result.error } : {})
    };
  }

  /**
   * Revokes all tokens for `uid` issued at or before `revokedAtMs` (monotonically non-decreasing).
   * Only declares `revoked: true` when `persisted: true` is confirmed.
   */
  public revokeUserSessions(
    uid: string,
    revokedAtMs: number = Date.now()
  ): RevocationMutationResult {
    if (!uid || typeof uid !== 'string' || !uid.trim()) {
      return { revoked: false, persisted: false, cutoffMs: 0 };
    }
    const cleanUid = uid.trim();
    const nowMs = Date.now();
    const requestedCutoff = Math.max(revokedAtMs, nowMs);
    const delta: Partial<MediaRevocationState> = {
      version: 1,
      updatedAtMs: nowMs,
      revokedJtis: {},
      revokedUsers: {
        [cleanUid]: requestedCutoff
      }
    };

    const result = this.persistLocalDeltaAtomically(delta, nowMs);
    return {
      revoked: result.persisted,
      persisted: result.persisted,
      uid: cleanUid,
      cutoffMs: result.state.revokedUsers[cleanUid] ?? 0,
      ...(result.error ? { error: result.error } : {})
    };
  }

  public async revokeUserSessionsAsync(
    uid: string,
    revokedAtMs: number = Date.now()
  ): Promise<RevocationMutationResult> {
    if (!uid || typeof uid !== 'string' || !uid.trim()) {
      return { revoked: false, persisted: false, cutoffMs: 0 };
    }
    const cleanUid = uid.trim();
    const nowMs = Date.now();
    const requestedCutoff = Math.max(revokedAtMs, nowMs);
    const delta: Partial<MediaRevocationState> = {
      version: 1,
      updatedAtMs: nowMs,
      revokedJtis: {},
      revokedUsers: {
        [cleanUid]: requestedCutoff
      }
    };

    const result = await this.persistDeltaTransactionallyAsync(delta, nowMs);
    return {
      revoked: result.persisted,
      persisted: result.persisted,
      uid: cleanUid,
      cutoffMs: result.state.revokedUsers[cleanUid] ?? 0,
      ...(result.error ? { error: result.error } : {})
    };
  }

  public extractRawCookieToken(cookieHeader?: string): string | null {
    if (!cookieHeader || typeof cookieHeader !== 'string') return null;
    const pairs = cookieHeader.split(';');
    for (const pair of pairs) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      if (name === MEDIA_SESSION_COOKIE_NAME && val) {
        try {
          return decodeURIComponent(val);
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  public hasVerifiableCookieInHeader(cookieHeader?: string): boolean {
    const rawToken = this.extractRawCookieToken(cookieHeader);
    if (!rawToken) return false;
    return this.verifySignatureAndDecodeRawPayload(rawToken) !== null;
  }

  public verifyCookieFromHeader(cookieHeader?: string): AuthenticatedCoach | null {
    const rawToken = this.extractRawCookieToken(cookieHeader);
    if (!rawToken) return null;
    return this.verifyToken(rawToken);
  }

  public async verifyCookieFromHeaderAsync(
    cookieHeader?: string
  ): Promise<AuthenticatedCoach | null> {
    const rawToken = this.extractRawCookieToken(cookieHeader);
    if (!rawToken) return null;
    return this.verifyTokenAsync(rawToken);
  }

  public revokeCookieFromHeader(cookieHeader?: string): RevocationMutationResult {
    const rawToken = this.extractRawCookieToken(cookieHeader);
    if (!rawToken) {
      return { revoked: false, persisted: false };
    }
    return this.revokeToken(rawToken);
  }

  public async revokeCookieFromHeaderAsync(
    cookieHeader?: string
  ): Promise<RevocationMutationResult> {
    const rawToken = this.extractRawCookieToken(cookieHeader);
    if (!rawToken) {
      return { revoked: false, persisted: false };
    }
    return this.revokeTokenAsync(rawToken);
  }

  private setCookieHeaderOnResponse(res: Response, token: string, isSecure: boolean): void {
    if (typeof res.setHeader === 'function') {
      const secureAttr = isSecure || process.env.NODE_ENV === 'production' ? '; Secure' : '';
      const cookieValue = `${MEDIA_SESSION_COOKIE_NAME}=${encodeURIComponent(
        token
      )}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${MEDIA_SESSION_TTL_SECONDS}${secureAttr}`;
      res.setHeader('Set-Cookie', cookieValue);
    }
  }

  public issueCookie(
    res: Response,
    user: AuthenticatedCoach,
    isSecure: boolean = false
  ): string {
    // IMPORTANT: Never clear revocation state here. Existing revoked tokens must stay revoked.
    const token = this.createToken(user);
    this.setCookieHeaderOnResponse(res, token, isSecure);
    return token;
  }

  public async issueCookieAsync(
    res: Response,
    user: AuthenticatedCoach,
    isSecure: boolean = false
  ): Promise<string> {
    // IMPORTANT: Never clear revocation state here. Existing revoked tokens must stay revoked.
    const token = await this.createTokenAsync(user);
    this.setCookieHeaderOnResponse(res, token, isSecure);
    return token;
  }
}

const defaultMediaSessionManager = new MediaSessionManager();

export function getMediaSessionSecurityDiagnostics(): MediaSessionSecurityDiagnostics {
  return defaultMediaSessionManager.getDiagnostics();
}

export function simulateServerRestartForMediaAuth(): void {
  defaultMediaSessionManager.clearInMemoryCacheForRestartSimulation();
}

export function createMediaSessionToken(
  user: AuthenticatedCoach,
  ttlSeconds: number = MEDIA_SESSION_TTL_SECONDS
): string {
  return defaultMediaSessionManager.createToken(user, ttlSeconds);
}

export function verifyMediaSessionToken(token: string): AuthenticatedCoach | null {
  return defaultMediaSessionManager.verifyToken(token);
}

export async function verifyMediaSessionTokenAsync(
  token: string
): Promise<AuthenticatedCoach | null> {
  return defaultMediaSessionManager.verifyTokenAsync(token);
}

export function revokeMediaSessionToken(token: string): RevocationMutationResult {
  return defaultMediaSessionManager.revokeToken(token);
}

export async function revokeMediaSessionTokenAsync(
  token: string
): Promise<RevocationMutationResult> {
  return defaultMediaSessionManager.revokeTokenAsync(token);
}

export function hasVerifiableMediaSessionCookie(cookieHeader?: string): boolean {
  return defaultMediaSessionManager.hasVerifiableCookieInHeader(cookieHeader);
}

export function revokeMediaSessionFromCookieHeader(
  cookieHeader?: string
): RevocationMutationResult {
  return defaultMediaSessionManager.revokeCookieFromHeader(cookieHeader);
}

export async function revokeMediaSessionFromCookieHeaderAsync(
  cookieHeader?: string
): Promise<RevocationMutationResult> {
  return defaultMediaSessionManager.revokeCookieFromHeaderAsync(cookieHeader);
}

export function revokeMediaSessionForUser(
  uid: string,
  revokedAtMs: number = Date.now()
): RevocationMutationResult {
  return defaultMediaSessionManager.revokeUserSessions(uid, revokedAtMs);
}

export async function revokeMediaSessionForUserAsync(
  uid: string,
  revokedAtMs: number = Date.now()
): Promise<RevocationMutationResult> {
  return defaultMediaSessionManager.revokeUserSessionsAsync(uid, revokedAtMs);
}

export function verifyMediaSessionCookieFromHeader(cookieHeader?: string): AuthenticatedCoach | null {
  return defaultMediaSessionManager.verifyCookieFromHeader(cookieHeader);
}

export async function verifyMediaSessionCookieFromHeaderAsync(
  cookieHeader?: string
): Promise<AuthenticatedCoach | null> {
  return defaultMediaSessionManager.verifyCookieFromHeaderAsync(cookieHeader);
}

export function issueMediaSessionCookie(
  res: Response,
  user: AuthenticatedCoach,
  isSecure: boolean = false
): string {
  return defaultMediaSessionManager.issueCookie(res, user, isSecure);
}

export async function issueMediaSessionCookieAsync(
  res: Response,
  user: AuthenticatedCoach,
  isSecure: boolean = false
): Promise<string> {
  return defaultMediaSessionManager.issueCookieAsync(res, user, isSecure);
}

export function clearMediaSessionCookie(res: Response, isSecure: boolean = false): void {
  if (typeof res.setHeader !== 'function') return;
  const secureAttr = isSecure || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const expiredCookie = `${MEDIA_SESSION_COOKIE_NAME}=; Path=/api; HttpOnly; SameSite=Strict; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureAttr}`;
  res.setHeader('Set-Cookie', expiredCookie);
}

function isReadOnlyMediaStreamRequest(req: Request): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') return false;
  const reqPath = req.path || req.url || '';
  return (
    /^\/clips\/[^/]+\/stream\/?$/.test(reqPath) ||
    /^\/snaps\/[^/]+\/subclip\/stream\/?$/.test(reqPath) ||
    /^\/snaps\/[^/]+\/frames\/\d+\/?$/.test(reqPath)
  );
}

const FORBIDDEN_QUERY_CREDENTIAL_KEYS = [
  'token',
  'idToken',
  'id_token',
  'access_token',
  'accessToken',
  'auth',
  'authorization',
  'firebaseToken',
  'apiKey',
  'api_key',
  'private_key',
  'client_secret',
  'signature',
  'X-Goog-Signature'
];

export function hasForbiddenQueryCredential(query?: Record<string, unknown> | null): boolean {
  if (!query || typeof query !== 'object') return false;
  for (const forbiddenKey of FORBIDDEN_QUERY_CREDENTIAL_KEYS) {
    const val = query[forbiddenKey];
    if (typeof val === 'string' && val.trim().length > 0) {
      return true;
    }
    if (Array.isArray(val) && val.length > 0) {
      return true;
    }
  }
  return false;
}

/**
 * Production Firebase Authentication Middleware.
 * Strictly verifies Firebase ID tokens via firebase-admin from the Authorization Bearer header.
 * For same-origin HTML5 <video> HTTP Range requests on read-only stream endpoints, also accepts
 * the short-lived HMAC-signed HttpOnly SameSite=Strict media session cookie issued after Bearer verification.
 * Never accepts tokens in URL query strings (?token=) and never falls back to unverified defaults.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    if (hasForbiddenQueryCredential(req.query as Record<string, unknown>)) {
      const err = new AuthorizationError(
        'Passing credentials or Firebase ID tokens in URL query parameters (?token=) is forbidden. Use Authorization: Bearer header or V4 Signed GCS URLs.'
      );
      return res.status(err.httpStatus).json({
        error: err.message,
        errorCode: err.errorCode
      });
    }

    let idToken: string | undefined;
    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      idToken = authHeader.substring('Bearer '.length).trim();
    }

    if (!idToken) {
      if (isReadOnlyMediaStreamRequest(req)) {
        const mediaCoach = await verifyMediaSessionCookieFromHeaderAsync(req.headers?.cookie);
        if (mediaCoach) {
          req.user = mediaCoach;
          return next();
        }
        if (req.headers?.cookie && req.headers.cookie.includes(MEDIA_SESSION_COOKIE_NAME)) {
          clearMediaSessionCookie(res, Boolean(req.secure));
        }
      }

      const err = new AuthorizationError('Authentication required. Missing Bearer ID token.');
      return res.status(err.httpStatus).json({
        error: err.message,
        errorCode: err.errorCode
      });
    }

    // Hermetic offline test token handler (strictly disabled in production, cloud run, staging, and non-loopback)
    if (idToken.startsWith('TEST_TOKEN_')) {
      const isProductionOrCloud =
        process.env.NODE_ENV === 'production' ||
        Boolean(process.env.K_SERVICE) ||
        Boolean(process.env.K_REVISION) ||
        Boolean(process.env.GAE_ENV) ||
        process.env.VQC_CLOUD_STAGE === 'production' ||
        process.env.VQC_CLOUD_STAGE === 'staging';

      const isExplicitTestEnv = process.env.NODE_ENV === 'test';
      const isExplicitOfflineAuth = process.env.VQC_OFFLINE_TEST_AUTH === '1';

      const remoteIp = req.socket?.remoteAddress || req.ip || '';
      const isLoopback =
        remoteIp === '127.0.0.1' ||
        remoteIp === '::1' ||
        remoteIp === '::ffff:127.0.0.1' ||
        remoteIp === 'localhost';

      if (isProductionOrCloud || !isExplicitTestEnv || !isExplicitOfflineAuth || !isLoopback) {
        clearMediaSessionCookie(res, Boolean(req.secure));
        const err = new AuthorizationError(
          'Offline test tokens are strictly prohibited in production, cloud environments, or non-loopback connections.',
          { errorCode: 'TEST_TOKEN_DISALLOWED_IN_ENVIRONMENT' }
        );
        return res.status(err.httpStatus).json({
          error: err.message,
          errorCode: 'TEST_TOKEN_DISALLOWED_IN_ENVIRONMENT'
        });
      }

      const coachId = idToken.replace('TEST_TOKEN_', '').trim();
      if (!coachId) {
        clearMediaSessionCookie(res, Boolean(req.secure));
        const err = new AuthorizationError('Invalid offline test token format.', { errorCode: 'INVALID_TEST_TOKEN' });
        return res.status(err.httpStatus).json({
          error: err.message,
          errorCode: 'INVALID_TEST_TOKEN'
        });
      }

      req.user = {
        uid: coachId,
        email: `${coachId}@vqc.local`,
        displayName: `Coach ${coachId}`,
        teamId: `team_${coachId}`
      };
      await issueMediaSessionCookieAsync(res, req.user, Boolean(req.secure));
      return next();
    }

    const app = GCPConfig.getFirebaseAdmin();
    const decoded = await getAuth(app).verifyIdToken(idToken);

    if (!decoded || !decoded.uid) {
      clearMediaSessionCookie(res, Boolean(req.secure));
      const err = new AuthorizationError('Invalid Firebase ID token.');
      return res.status(err.httpStatus).json({
        error: err.message,
        errorCode: err.errorCode
      });
    }

    const customTeamId = (decoded as any).teamId as string | undefined;
    req.user = {
      uid: decoded.uid,
      email: decoded.email,
      displayName: decoded.name || decoded.email || decoded.uid,
      teamId: customTeamId || `team_${decoded.uid}`
    };

    await issueMediaSessionCookieAsync(res, req.user, Boolean(req.secure));

    next();
  } catch (err: any) {
    clearMediaSessionCookie(res, Boolean(req.secure));
    console.error(
      JSON.stringify({
        event: 'AUTH_VERIFICATION_FAILED',
        path: req.path,
        error: err.message || String(err)
      })
    );
    return res.status(401).json({
      error: `Authentication failed: ${err.message || 'Invalid or expired Firebase ID token'}`,
      errorCode: 'UNAUTHORIZED'
    });
  }
}
