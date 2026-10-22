import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPermissionDenied,
  evaluateClientCrossUserPrerequisites,
  executeCrossUserIsolationChecks,
  getUidFingerprint,
  assertNotIdToken,
  computeEvidenceSha256,
  HardenedCheckCollector,
  buildCheckDefinitions,
  type ClientContext
} from '../tools/staging-s2/client-cross-user';

test('S2 client cross-user: token distinction blocks ID tokens from Custom Token auth', () => {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const idPayload = Buffer.from(JSON.stringify({
    iss: 'https://securetoken.google.com/analise-de-videos-vqc-staging',
    aud: 'analise-de-videos-vqc-staging',
    sub: 'SaNKVDRZUQW6CIpuSwMSOhI2Zqi1'
  })).toString('base64url');
  const fakeIdToken = `${header}.${idPayload}.fakesig`;

  const customPayload = Buffer.from(JSON.stringify({
    iss: 'firebase-adminsdk@analise-de-videos-vqc-staging.iam.gserviceaccount.com',
    aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
    uid: 'SaNKVDRZUQW6CIpuSwMSOhI2Zqi1'
  })).toString('base64url');
  const fakeCustomToken = `${header}.${customPayload}.fakesig`;

  // ID token must throw
  assert.throws(
    () => assertNotIdToken(fakeIdToken, 'User A'),
    /VQC_S2_CLIENT_AUTH_BLOCKED: User A token is a Firebase ID Token/
  );

  // Custom token must pass without throwing
  assert.doesNotThrow(() => assertNotIdToken(fakeCustomToken, 'User A'));

  // Prerequisite evaluation rejects ID tokens disguised as custom tokens
  const resDisguised = evaluateClientCrossUserPrerequisites({
    VQC_S2_USER_A_UID: 'coach_alpha_123',
    VQC_S2_USER_B_UID: 'coach_beta_456',
    VQC_S2_FIREBASE_WEB_API_KEY: 'AIzaSyExampleKey',
    VQC_S2_USER_A_CUSTOM_TOKEN: fakeIdToken,
    VQC_S2_USER_B_EMAIL: 'b@example.com',
    VQC_S2_USER_B_PASSWORD: 'passwordB!123'
  });
  assert.equal(resDisguised.ready, false);
  assert.ok(resDisguised.blockers.some(b => b.includes('Firebase ID Token')));

  // Direct VQC_S2_USER_A_ID_TOKEN rejected
  const resDirectId = evaluateClientCrossUserPrerequisites({
    VQC_S2_USER_A_UID: 'coach_alpha_123',
    VQC_S2_USER_B_UID: 'coach_beta_456',
    VQC_S2_FIREBASE_WEB_API_KEY: 'AIzaSyExampleKey',
    VQC_S2_USER_A_ID_TOKEN: 'some_token',
    VQC_S2_USER_B_EMAIL: 'b@example.com',
    VQC_S2_USER_B_PASSWORD: 'passwordB!123'
  });
  assert.equal(resDirectId.ready, false);
  assert.ok(resDirectId.blockers.some(b => b.includes('ID Tokens cannot authenticate client SDK')));

  // Valid Custom Token succeeds
  const resCustomValid = evaluateClientCrossUserPrerequisites({
    VQC_S2_USER_A_UID: 'coach_alpha_123',
    VQC_S2_USER_B_UID: 'coach_beta_456',
    VQC_S2_FIREBASE_WEB_API_KEY: 'AIzaSyExampleKey',
    VQC_S2_USER_A_CUSTOM_TOKEN: fakeCustomToken,
    VQC_S2_USER_B_CUSTOM_TOKEN: fakeCustomToken
  });
  assert.equal(resCustomValid.ready, true);
  assert.equal(resCustomValid.blockers.length, 0);
});

test('S2 client cross-user: prerequisite evaluation rejects missing credentials or UIDs', () => {
  // Empty env
  const resEmpty = evaluateClientCrossUserPrerequisites({});
  assert.equal(resEmpty.ready, false);
  assert.ok(resEmpty.blockers.some(b => b.includes('UID')));

  // UIDs present, but no Web API key or login credentials
  const resUidsOnly = evaluateClientCrossUserPrerequisites({
    VQC_S2_USER_A_UID: 'coach_alpha_123',
    VQC_S2_USER_B_UID: 'coach_beta_456'
  });
  assert.equal(resUidsOnly.ready, false);
  assert.ok(resUidsOnly.blockers.some(b => b.includes('Web API key')));
  assert.ok(resUidsOnly.blockers.some(b => b.includes('User A login credentials missing')));
  assert.ok(resUidsOnly.blockers.some(b => b.includes('User B login credentials missing')));

  // Identical UIDs rejected
  const resSameUid = evaluateClientCrossUserPrerequisites({
    VQC_S2_USER_A_UID: 'coach_same',
    VQC_S2_USER_B_UID: 'coach_same',
    VQC_S2_FIREBASE_WEB_API_KEY: 'fake_key',
    VQC_S2_USER_A_EMAIL: 'a@example.com',
    VQC_S2_USER_A_PASSWORD: 'pw',
    VQC_S2_USER_B_EMAIL: 'b@example.com',
    VQC_S2_USER_B_PASSWORD: 'pw'
  });
  assert.equal(resSameUid.ready, false);
  assert.ok(resSameUid.blockers.some(b => b.includes('distinct')));

  // Full valid credentials
  const resValid = evaluateClientCrossUserPrerequisites({
    VQC_S2_USER_A_UID: 'coach_alpha_123',
    VQC_S2_USER_B_UID: 'coach_beta_456',
    VQC_S2_FIREBASE_WEB_API_KEY: 'AIzaSyExampleKey',
    VQC_S2_USER_A_EMAIL: 'a@example.com',
    VQC_S2_USER_A_PASSWORD: 'passwordA!123',
    VQC_S2_USER_B_EMAIL: 'b@example.com',
    VQC_S2_USER_B_PASSWORD: 'passwordB!123'
  });
  assert.equal(resValid.ready, true);
  assert.equal(resValid.blockers.length, 0);
});

test('S2 client cross-user: fingerprint matches S1 hash formula', () => {
  const uidA = 'SaNKVDRZUQW6CIpuSwMSOhI2Zqi1';
  const uidB = 'H3cTaus0nBZyahlCnbhr5UtwIRG3';
  assert.equal(getUidFingerprint(uidA), '193deb2920cd');
  assert.equal(getUidFingerprint(uidB), 'c469088e27aa');
});

test('S2 client cross-user: isPermissionDenied detects permission-denied errors only', () => {
  assert.equal(isPermissionDenied({ code: 'permission-denied' }), true);
  assert.equal(isPermissionDenied(new Error('FirebaseError: [code=permission-denied]: Missing or insufficient permissions.')), true);
  // Network errors or timeout must NOT be treated as permission-denied
  assert.equal(isPermissionDenied(new Error('network timeout')), false);
  assert.equal(isPermissionDenied({ code: 'unavailable' }), false);
  assert.equal(isPermissionDenied({ code: 'unauthenticated' }), false);
  assert.equal(isPermissionDenied(null), false);
});

test('S2 client cross-user: HardenedCheckCollector strictly drops late operations after abort/seal', () => {
  const collector = new HardenedCheckCollector();
  assert.equal(collector.isSealed(), false);
  assert.equal(collector.isAborted(), false);

  // Normal recording succeeds
  const ok = collector.recordResult({
    checkId: 'OWN_READ_A',
    name: 'test',
    operation: 'getDoc',
    client: 'CoachA',
    expected: 'ALLOW',
    outcome: 'ALLOWED',
    verdict: 'PASS'
  });
  assert.equal(ok, true);
  assert.equal(collector.getResults().length, 1);

  // Abort
  collector.abort('TEST_TIMEOUT');
  assert.equal(collector.isAborted(), true);
  assert.equal(collector.isSealed(), true);
  assert.equal(collector.getAbortReason(), 'TEST_TIMEOUT');

  // Late arriving result MUST be discarded
  const lateOk = collector.recordResult({
    checkId: 'LATE_CHECK',
    name: 'late',
    operation: 'getDoc',
    client: 'CoachA',
    expected: 'DENY',
    outcome: 'DENIED',
    verdict: 'PASS'
  });
  assert.equal(lateOk, false);
  assert.equal(collector.getResults().length, 1);
  assert.ok(!collector.getResults().some(r => r.checkId === 'LATE_CHECK'));
});

test('S2 client cross-user: buildCheckDefinitions provides all 13 explicit Security Rules scenarios', () => {
  const dummyCtx: ClientContext = { db: {} as any };
  const refs = {
    docA: 'vqc_s2_testrun_a',
    docB: 'vqc_s2_testrun_b',
    ownerA: 'coach_alpha',
    ownerB: 'coach_beta'
  };

  const defs = buildCheckDefinitions(dummyCtx, dummyCtx, dummyCtx, refs);
  assert.equal(defs.length, 13);

  const checkIds = defs.map(d => d.checkId);
  const expectedIds = [
    'OWN_READ_A',
    'OWN_READ_B',
    'CROSS_READ_A_TO_B',
    'CROSS_READ_B_TO_A',
    'ANON_READ',
    'FILTERED_QUERY_A',
    'FILTERED_QUERY_B',
    'UNSCOPED_LIST_DENIED',
    'UNAUTHORIZED_SET_DOC',
    'UNAUTHORIZED_UPDATE_DOC',
    'UNAUTHORIZED_DELETE_DOC',
    'ALTER_OWNER_ID_DENIED',
    'FORGED_OWNER_CREATE_DENIED'
  ];

  for (const expectedId of expectedIds) {
    assert.ok(checkIds.includes(expectedId), `Missing expected check: ${expectedId}`);
  }

  // Verify operations are categorized
  const operations = new Set(defs.map(d => d.operation));
  assert.ok(operations.has('getDoc'));
  assert.ok(operations.has('getDocs'));
  assert.ok(operations.has('setDoc'));
  assert.ok(operations.has('updateDoc'));
  assert.ok(operations.has('deleteDoc'));
});

test('S2 client cross-user: computeEvidenceSha256 produces valid 64-char sha256', () => {
  const hash = computeEvidenceSha256({ test: 'payload' } as any);
  assert.equal(typeof hash, 'string');
  assert.equal(hash.length, 64);
  assert.match(hash, /^[0-9a-f]{64}$/);
});
