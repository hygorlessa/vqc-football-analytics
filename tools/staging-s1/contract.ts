/** S1 staging-only browser contract. No production/project auto-discovery. */
export const STAGING_PROJECT_ID = 'analise-de-videos-vqc-staging' as const;
export const STAGING_PROJECT_NUMBER = '86434161634' as const;
export const STAGING_WEB_APP_ID = '1:86434161634:web:229c86037422f9e5f50fbb' as const;
export const STAGING_AUTH_DOMAIN = STAGING_PROJECT_ID + '.firebaseapp.com';
export const S1_PORT = 4177;

export interface BrowserIdentity {
  projectId?: string;
  appId?: string;
  authDomain?: string;
}
export interface TokenClaims {
  aud?: unknown;
  iss?: unknown;
  firebase?: unknown;
}
export type CheckStatus = 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'PENDING';

export function assertLoopbackOrigin(href: string): void {
  const url = new URL(href);
  if (url.protocol !== 'http:' ||
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      url.port !== String(S1_PORT) ||
      url.username || url.password) {
    throw new Error('S1_ORIGIN_DENIED: abra somente http://127.0.0.1:4177');
  }
}
export function assertStagingIdentity(identity: BrowserIdentity): void {
  if (identity.projectId !== STAGING_PROJECT_ID ||
      identity.appId !== STAGING_WEB_APP_ID ||
      identity.authDomain !== STAGING_AUTH_DOMAIN) {
    throw new Error('S1_PROJECT_DENIED: identidade Firebase diferente do staging');
  }
}
export function assertStagingToken(claims: TokenClaims): void {
  if (claims.aud !== STAGING_PROJECT_ID ||
      claims.iss !== 'https://securetoken.google.com/' + STAGING_PROJECT_ID) {
    throw new Error('S1_TOKEN_DENIED: token não pertence ao staging');
  }
}
export function validUid(uid: string): boolean {
  return /^[a-zA-Z0-9_-]{6,128}$/.test(uid);
}
export function firestoreVerdict(expected: 'ALLOW' | 'DENY', outcome: 'ALLOWED' | 'DENIED' | 'UNAVAILABLE'): CheckStatus {
  if (outcome === 'UNAVAILABLE') return 'INCONCLUSIVE';
  return expected === 'ALLOW'
    ? outcome === 'ALLOWED' ? 'PASS' : 'FAIL'
    : outcome === 'DENIED' ? 'PASS' : 'FAIL';
}
export function isPermissionDenied(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' &&
    'code' in error && (error as {code?: unknown}).code === 'permission-denied');
}
export function isWrongPassword(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error &&
    ['auth/invalid-credential','auth/wrong-password','auth/invalid-login-credentials']
      .includes(String((error as {code?: unknown}).code)));
}
export function reportLine(test: string, status: CheckStatus): string {
  return test + ': ' + status;
}
