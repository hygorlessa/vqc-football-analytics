/**
 * Shared harness for the gated security regression tests: the real Express app over HTTP against a SEPARATE emulator pair.
 * Synthetic users and data only, loopback only, no cloud credentials. Importing this file does not start anything.
 * Run (own emulator ports, never the pair that holds real work):
 *   VQC_RUN_SECURITY_ISOLATION=1 NODE_ENV=test FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9199 \
 *   GCP_PROJECT_ID=demo-vqc-offline-runner GOOGLE_CLOUD_PROJECT=demo-vqc-offline-runner node --import tsx --test --test-force-exit <test file>
 */
import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';

export const SECURITY_RUN = process.env.VQC_RUN_SECURITY_ISOLATION === '1';
const PROJECT = 'demo-vqc-offline-runner';

const loopback = (value: string, key: string) => {
  assert.ok(/^(127\.0\.0\.1|localhost):\d{4,5}$/.test(value), key + ' must be a loopback host with an explicit port');
};

export function assertEmulatorOnly(): {fs: string; auth: string} {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.GCP_PROJECT_ID, PROJECT);
  assert.equal(process.env.GOOGLE_CLOUD_PROJECT, PROJECT);
  assert.equal(process.env.VQC_ENVIRONMENT, undefined);
  for (const key of ['GOOGLE_APPLICATION_CREDENTIALS', 'GCP_SERVICE_ACCOUNT_KEY', 'FIREBASE_TOKEN', 'GEMINI_API_KEY', 'GCS_BUCKET', 'GCS_BUCKET_NAME']) {
    assert.ok(!process.env[key], key + ' must be unset');
  }
  const fs = process.env.FIRESTORE_EMULATOR_HOST || '';
  const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST || '';
  loopback(fs, 'FIRESTORE_EMULATOR_HOST');
  loopback(auth, 'FIREBASE_AUTH_EMULATOR_HOST');
  // The default ports hold a developer's real work: never write test data there.
  assert.notEqual(fs, '127.0.0.1:8080', 'use a separate emulator instance, not the default Firestore port');
  assert.notEqual(auth, '127.0.0.1:9099', 'use a separate emulator instance, not the default Auth port');
  return {fs, auth};
}

/** A failed precondition means the scenario could not be set up (inconclusive), never a finding. */
export const must = (condition: unknown, message: string): void => {
  if (!condition) throw new Error('PRECONDITION: ' + message);
};
export const log = (line: string): void => console.log('[SEC-VALIDATION] ' + line);

export interface TestUser {uid: string; token: string}

export async function startSecurityHarness() {
  const hosts = assertEmulatorOnly();
  const [{Firestore}, {createApp}] = await Promise.all([import('@google-cloud/firestore'), import('../../server')]);
  const admin = new Firestore({projectId: PROJECT, ignoreUndefinedProperties: true});
  const server = (await createApp()).listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  const stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  async function user(label: string): Promise<TestUser> {
    const res = await fetch('http://' + hosts.auth + '/identitytoolkit.googleapis.com/v1/accounts:signUp?key=synthetic-emulator-only', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email: `sec-${label}-${stamp}@example.test`, password: 'Synthetic-' + stamp + '!42', returnSecureToken: true})
    });
    const body: any = await res.json();
    must(res.status === 200 && body.idToken && body.localId, 'could not create the synthetic user ' + label);
    return {uid: body.localId, token: body.idToken};
  }
  async function api(who: {token: string}, method: string, path: string, body?: unknown): Promise<{status: number; json: any}> {
    const res = await fetch(origin + '/api' + path, {
      method, headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + who.token}, body: body === undefined ? undefined : JSON.stringify(body)
    });
    let json: any = null;
    try { json = await res.json(); } catch { /* empty body */ }
    return {status: res.status, json};
  }
  async function newTeam(owner: {token: string}, name: string): Promise<string> {
    const res = await api(owner, 'POST', '/teams', {name, primaryColor: '#112233'});
    must(res.status === 201 && res.json?.teamId, 'could not create the synthetic team ' + name + ' (status ' + res.status + ')');
    return res.json.teamId as string;
  }
  async function close(): Promise<void> {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await admin.terminate();
  }
  return {admin, user, api, newTeam, close, stamp};
}
