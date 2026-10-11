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

let cachedSigningKey: Buffer | null = null;
let cachedEnvSecretSnapshot: string | undefined = undefined;

// Per-UID revocation cutoff timestamp (ms) to invalidate media session cookies immediately upon logout
const revokedAfterByUid = new Map<string, number>();

/**
 * Resolves a persistent, high-entropy 256-bit HMAC signing key for vqc_media_session:
 * 1. Uses VQC_MEDIA_SESSION_SECRET from environment when configured (>= 32 chars), derived via HKDF-SHA256.
 * 2. Otherwise loads or atomically generates a 256-bit secret persisted in an owner-only (0600) file
 *    outside the git repository (~/.vqc/media-session-secret.key or os.tmpdir()), ensuring persistence
 *    across process restarts without ever exposing the secret in code, git, or logs.
 */
function getMediaSessionSigningKey(): Buffer {
  const envSecret = process.env.VQC_MEDIA_SESSION_SECRET?.trim();
  if (cachedSigningKey && cachedEnvSecretSnapshot === envSecret) {
    return cachedSigningKey;
  }

  let rawSecretMaterial: string | null = null;
  if (envSecret && envSecret.length >= 32) {
    rawSecretMaterial = envSecret;
  } else {
    const candidateDirs = [
      path.join(os.homedir(), '.vqc'),
      path.join(os.tmpdir(), 'vqc-auth')
    ];
    for (const dir of candidateDirs) {
      try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const secretFilePath = path.join(dir, 'media-session-secret.key');
        if (fs.existsSync(secretFilePath)) {
          const existing = fs.readFileSync(secretFilePath, 'utf8').trim();
          if (existing.length >= 64) {
            rawSecretMaterial = existing;
            break;
          }
        }
        const generated = crypto.randomBytes(32).toString('hex');
        fs.writeFileSync(secretFilePath, generated, { encoding: 'utf8', mode: 0o600 });
        rawSecretMaterial = generated;
        break;
      } catch {
        // Try next candidate directory if filesystem path is read-only
      }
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
  cachedSigningKey = Buffer.from(derived);
  cachedEnvSecretSnapshot = envSecret;
  return cachedSigningKey;
}

export function createMediaSessionToken(
  user: AuthenticatedCoach,
  ttlSeconds: number = MEDIA_SESSION_TTL_SECONDS
): string {
  const nowMs = Date.now();
  const boundedTtlMs = Math.min(Math.max(1, ttlSeconds) * 1000, MAX_ALLOWED_TTL_MS);
  const payload = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName || user.email || user.uid,
    teamId: user.teamId || `team_${user.uid}`,
    iat: nowMs,
    exp: nowMs + boundedTtlMs,
    jti: crypto.randomBytes(8).toString('hex'),
    v: 1
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getMediaSessionSigningKey())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifyMediaSessionToken(token: string): AuthenticatedCoach | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSigB64 = crypto
    .createHmac('sha256', getMediaSessionSigningKey())
    .update(payloadB64)
    .digest('base64url');

  const actualBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    const nowMs = Date.now();
    if (
      !parsed ||
      parsed.v !== 1 ||
      typeof parsed.uid !== 'string' ||
      !parsed.uid.trim() ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat) ||
      parsed.iat > nowMs + 5000 ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp <= nowMs ||
      parsed.exp - parsed.iat > MAX_ALLOWED_TTL_MS
    ) {
      return null;
    }

    const revokedAfter = revokedAfterByUid.get(parsed.uid);
    if (revokedAfter !== undefined && parsed.iat <= revokedAfter) {
      return null;
    }

    return {
      uid: parsed.uid,
      email: typeof parsed.email === 'string' ? parsed.email : undefined,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : parsed.uid,
      teamId: typeof parsed.teamId === 'string' && parsed.teamId ? parsed.teamId : `team_${parsed.uid}`
    };
  } catch {
    return null;
  }
}

export function revokeMediaSessionForUser(uid: string, revokedAtMs: number = Date.now()): void {
  if (!uid || typeof uid !== 'string') return;
  revokedAfterByUid.set(uid.trim(), revokedAtMs);
}

export function clearMediaSessionRevocationForUser(uid: string): void {
  if (!uid || typeof uid !== 'string') return;
  revokedAfterByUid.delete(uid.trim());
}

export function verifyMediaSessionCookieFromHeader(cookieHeader?: string): AuthenticatedCoach | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const name = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (name === MEDIA_SESSION_COOKIE_NAME && val) {
      try {
        return verifyMediaSessionToken(decodeURIComponent(val));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function issueMediaSessionCookie(
  res: Response,
  user: AuthenticatedCoach,
  isSecure: boolean = false
): void {
  if (typeof res.setHeader !== 'function') return;
  // Clear any prior logout revocation cutoff before issuing a fresh authenticated token
  clearMediaSessionRevocationForUser(user.uid);
  const token = createMediaSessionToken(user);
  const secureAttr = isSecure || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  const cookieValue = `${MEDIA_SESSION_COOKIE_NAME}=${encodeURIComponent(
    token
  )}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${MEDIA_SESSION_TTL_SECONDS}${secureAttr}`;
  res.setHeader('Set-Cookie', cookieValue);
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

