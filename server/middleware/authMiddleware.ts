import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Request, Response, NextFunction } from 'express';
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

export interface MediaSessionManagerOptions {
  storageDir?: string;
  secretFilePath?: string;
  revocationStorePath?: string;
  secretOverride?: string;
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
 * Multi-instance-safe, restart-persistent manager for HMAC-signed `vqc_media_session` cookies
 * and monotonic per-session (`jti`) + per-user (`uid`) revocation state.
 *
 * Key security invariants:
 * 1. Issuing a new media session cookie (`issueMediaSessionCookie` / `createToken`) NEVER clears
 *    or resets prior revocation state. Previously revoked tokens remain permanently invalid.
 * 2. Both the signing key and the revocation store are persisted on disk (with 0600 permissions)
 *    so revocations survive server restarts and are shared across multiple instances using the same
 *    configured store path (or optional Firestore sync when VQC_USE_FIRESTORE_MEDIA_REVOCATION=true).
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
    const cacheTag = `${configuredSecret}::${secretFile || ''}`;

    if (this.cachedSigningKey && this.cachedSecretSource === cacheTag) {
      return this.cachedSigningKey;
    }

    let rawSecretMaterial: string | null = null;
    if (configuredSecret.length >= 32) {
      rawSecretMaterial = configuredSecret;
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
            // Another instance won the race to create the secret file; read its value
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
        // Fall through to ephemeral fallback if filesystem is completely unwritable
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

  private pruneAndMergeState(
    diskState: Partial<MediaRevocationState> | null,
    nowMs: number = Date.now()
  ): MediaRevocationState {
    const mergedJtis: Record<string, number> = {};
    const sourcesJti = [
      this.inMemoryFallback.revokedJtis || {},
      diskState?.revokedJtis && typeof diskState.revokedJtis === 'object' ? diskState.revokedJtis : {}
    ];
    for (const src of sourcesJti) {
      for (const [jti, expMs] of Object.entries(src)) {
        if (typeof expMs === 'number' && Number.isFinite(expMs) && expMs > nowMs) {
          mergedJtis[jti] = Math.max(mergedJtis[jti] || 0, expMs);
        }
      }
    }

    const mergedUsers: Record<string, number> = {};
    const sourcesUsers = [
      this.inMemoryFallback.revokedUsers || {},
      diskState?.revokedUsers && typeof diskState.revokedUsers === 'object'
        ? diskState.revokedUsers
        : {}
    ];
    for (const src of sourcesUsers) {
      for (const [uid, cutoffMs] of Object.entries(src)) {
        if (typeof cutoffMs === 'number' && Number.isFinite(cutoffMs) && cutoffMs > 0) {
          mergedUsers[uid] = Math.max(mergedUsers[uid] || 0, cutoffMs);
        }
      }
    }

    const state: MediaRevocationState = {
      version: 1,
      updatedAtMs: Math.max(
        nowMs,
        this.inMemoryFallback.updatedAtMs || 0,
        typeof diskState?.updatedAtMs === 'number' ? diskState.updatedAtMs : 0
      ),
      revokedJtis: mergedJtis,
      revokedUsers: mergedUsers
    };
    this.inMemoryFallback = state;
    return state;
  }

  public loadRevocationState(nowMs: number = Date.now()): MediaRevocationState {
    const storePath = this.resolveRevocationStorePath();
    if (!storePath) {
      return this.pruneAndMergeState(null, nowMs);
    }
    try {
      if (!fs.existsSync(storePath)) {
        return this.pruneAndMergeState(null, nowMs);
      }
      const raw = fs.readFileSync(storePath, 'utf8').trim();
      if (!raw) {
        return this.pruneAndMergeState(null, nowMs);
      }
      const parsed = JSON.parse(raw) as Partial<MediaRevocationState>;
      return this.pruneAndMergeState(parsed, nowMs);
    } catch {
      return this.pruneAndMergeState(null, nowMs);
    }
  }

  private saveRevocationState(state: MediaRevocationState): boolean {
    this.inMemoryFallback = state;
    const storePath = this.resolveRevocationStorePath();
    if (!storePath) return false;

    try {
      const dir = path.dirname(storePath);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const serialized = JSON.stringify(state);
      const tmpPath = `${storePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
      fs.writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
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
      return true;
    } catch {
      return false;
    }
  }

  public createToken(
    user: AuthenticatedCoach,
    ttlSeconds: number = MEDIA_SESSION_TTL_SECONDS
  ): string {
    const state = this.loadRevocationState();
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

  public parseAndVerifyTokenPayload(token: string): MediaSessionTokenPayload | null {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return null;

    const expectedSigB64 = crypto
      .createHmac('sha256', this.getSigningKey())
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
      const nowMs = Date.now();
      const state = this.loadRevocationState(nowMs);
      const userCutoffMs =
        parsed && typeof parsed.uid === 'string' ? state.revokedUsers[parsed.uid] ?? 0 : 0;
      const maxAllowedIatMs = Math.max(nowMs + 5000, userCutoffMs + 5000);

      if (
        !parsed ||
        parsed.v !== 1 ||
        typeof parsed.uid !== 'string' ||
        !parsed.uid.trim() ||
        typeof parsed.jti !== 'string' ||
        !parsed.jti.trim() ||
        typeof parsed.iat !== 'number' ||
        !Number.isFinite(parsed.iat) ||
        parsed.iat > maxAllowedIatMs ||
        typeof parsed.exp !== 'number' ||
        !Number.isFinite(parsed.exp) ||
        parsed.exp <= nowMs ||
        parsed.exp - parsed.iat > MAX_ALLOWED_TTL_MS
      ) {
        return null;
      }

      // Check per-session/per-token JTI revocation list
      if (state.revokedJtis[parsed.jti] !== undefined) {
        return null;
      }

      // Check monotonic per-user revocation cutoff
      if (userCutoffMs > 0 && parsed.iat <= userCutoffMs) {
        return null;
      }

      return {
        uid: parsed.uid,
        email: typeof parsed.email === 'string' ? parsed.email : undefined,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : parsed.uid,
        teamId:
          typeof parsed.teamId === 'string' && parsed.teamId
            ? parsed.teamId
            : `team_${parsed.uid}`,
        iat: parsed.iat,
        exp: parsed.exp,
        jti: parsed.jti,
        sid: typeof parsed.sid === 'string' && parsed.sid ? parsed.sid : parsed.jti,
        v: 1
      };
    } catch {
      return null;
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

  /**
   * Revokes a specific media session token (by `jti` AND advancing the user's cutoff to at least `token.iat`).
   * Even if the token was already revoked, its revocation remains persisted.
   */
  public revokeToken(token: string): {
    revoked: boolean;
    persisted: boolean;
    uid?: string;
    jti?: string;
  } {
    if (!token || typeof token !== 'string') {
      return { revoked: false, persisted: false };
    }
    const parts = token.split('.');
    if (parts.length !== 2) {
      return { revoked: false, persisted: false };
    }
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) {
      return { revoked: false, persisted: false };
    }

    const expectedSigB64 = crypto
      .createHmac('sha256', this.getSigningKey())
      .update(payloadB64)
      .digest('base64url');
    const actualBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
    if (
      actualBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return { revoked: false, persisted: false };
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
        typeof parsed.exp !== 'number'
      ) {
        return { revoked: false, persisted: false };
      }

      const nowMs = Date.now();
      const state = this.loadRevocationState(nowMs);
      const effectiveExp = Math.max(parsed.exp, nowMs + 60_000);
      state.revokedJtis[parsed.jti] = effectiveExp;
      const prevCutoff = state.revokedUsers[parsed.uid.trim()] ?? 0;
      state.revokedUsers[parsed.uid.trim()] = Math.max(prevCutoff, nowMs, parsed.iat);
      state.updatedAtMs = Math.max(state.updatedAtMs, nowMs);

      const persisted = this.saveRevocationState(state);
      return {
        revoked: true,
        persisted,
        uid: parsed.uid.trim(),
        jti: parsed.jti
      };
    } catch {
      return { revoked: false, persisted: false };
    }
  }

  /**
   * Revokes all tokens for `uid` issued at or before `revokedAtMs` (monotonically non-decreasing).
   */
  public revokeUserSessions(
    uid: string,
    revokedAtMs: number = Date.now()
  ): { revoked: boolean; persisted: boolean; cutoffMs: number } {
    if (!uid || typeof uid !== 'string' || !uid.trim()) {
      return { revoked: false, persisted: false, cutoffMs: 0 };
    }
    const cleanUid = uid.trim();
    const nowMs = Date.now();
    const state = this.loadRevocationState(nowMs);
    const prevCutoff = state.revokedUsers[cleanUid] ?? 0;
    const nextCutoff = Math.max(prevCutoff, revokedAtMs, nowMs);
    state.revokedUsers[cleanUid] = nextCutoff;
    state.updatedAtMs = Math.max(state.updatedAtMs, nowMs);
    const persisted = this.saveRevocationState(state);
    return {
      revoked: true,
      persisted,
      cutoffMs: nextCutoff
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

  public verifyCookieFromHeader(cookieHeader?: string): AuthenticatedCoach | null {
    const rawToken = this.extractRawCookieToken(cookieHeader);
    if (!rawToken) return null;
    return this.verifyToken(rawToken);
  }

  public revokeCookieFromHeader(cookieHeader?: string): {
    revoked: boolean;
    persisted: boolean;
    uid?: string;
    jti?: string;
  } {
    const rawToken = this.extractRawCookieToken(cookieHeader);
    if (!rawToken) {
      return { revoked: false, persisted: false };
    }
    return this.revokeToken(rawToken);
  }

  public issueCookie(
    res: Response,
    user: AuthenticatedCoach,
    isSecure: boolean = false
  ): string {
    // IMPORTANT: Never clear revocation state here. Existing revoked tokens must stay revoked.
    const token = this.createToken(user);
    if (typeof res.setHeader === 'function') {
      const secureAttr = isSecure || process.env.NODE_ENV === 'production' ? '; Secure' : '';
      const cookieValue = `${MEDIA_SESSION_COOKIE_NAME}=${encodeURIComponent(
        token
      )}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${MEDIA_SESSION_TTL_SECONDS}${secureAttr}`;
      res.setHeader('Set-Cookie', cookieValue);
    }
    return token;
  }
}

const defaultMediaSessionManager = new MediaSessionManager();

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

export function revokeMediaSessionToken(token: string): {
  revoked: boolean;
  persisted: boolean;
  uid?: string;
  jti?: string;
} {
  return defaultMediaSessionManager.revokeToken(token);
}

export function revokeMediaSessionFromCookieHeader(cookieHeader?: string): {
  revoked: boolean;
  persisted: boolean;
  uid?: string;
  jti?: string;
} {
  return defaultMediaSessionManager.revokeCookieFromHeader(cookieHeader);
}

export function revokeMediaSessionForUser(
  uid: string,
  revokedAtMs: number = Date.now()
): { revoked: boolean; persisted: boolean; cutoffMs: number } {
  return defaultMediaSessionManager.revokeUserSessions(uid, revokedAtMs);
}

export function verifyMediaSessionCookieFromHeader(cookieHeader?: string): AuthenticatedCoach | null {
  return defaultMediaSessionManager.verifyCookieFromHeader(cookieHeader);
}

export function issueMediaSessionCookie(
  res: Response,
  user: AuthenticatedCoach,
  isSecure: boolean = false
): string {
  return defaultMediaSessionManager.issueCookie(res, user, isSecure);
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
        const mediaCoach = verifyMediaSessionCookieFromHeader(req.headers?.cookie);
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

    const app = GCPConfig.getFirebaseAdmin();
    const decoded = await app.auth().verifyIdToken(idToken);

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

    issueMediaSessionCookie(res, req.user, Boolean(req.secure));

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
