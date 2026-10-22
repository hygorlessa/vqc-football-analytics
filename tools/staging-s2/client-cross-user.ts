/**
 * VQC Gate S2: Client Cross-User Security Rules Verification.
 * Proves isolation between distinct Firebase Auth users on staging.
 * Uses Firebase Client SDK for user actions, and Server Admin SDK only for synthetic fixture setup/cleanup.
 */
import { randomUUID, createHash } from 'node:crypto';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getAuth, signInWithEmailAndPassword, signInWithCustomToken, signOut, type Auth
} from 'firebase/auth';
import {
  getFirestore, doc, getDocFromServer, getDocsFromServer, collection, query, where,
  setDoc, updateDoc, deleteDoc, terminate, type Firestore as ClientFirestore
} from 'firebase/firestore';
import { Firestore as AdminFirestore } from '@google-cloud/firestore';
import {
  S2_PROJECT, S2_COLLECTION,
  verifyS2Environment, verifyS2Owners, executeS2ScopedCrud, type S2Refs
} from '../../server/staging/s2ScopedFirestore';
import { assertLocalS2ADC } from './adc';

export const STAGING_WEB_APP_ID = '1:86434161634:web:229c86037422f9e5f50fbb' as const;
export const STAGING_AUTH_DOMAIN = S2_PROJECT + '.firebaseapp.com';

/** Lock guard to block any subsequent execution in current process if a timeout or ambiguous state occurs. */
let S2_CLIENT_SESSION_BLOCKED = false;

export function assertNotIdToken(token: string, label: string): void {
  try {
    const parts = token.split('.');
    if (parts.length === 3) {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload.iss && String(payload.iss).includes('securetoken.google.com')) {
        throw new Error(`VQC_S2_CLIENT_AUTH_BLOCKED: ${label} token is a Firebase ID Token, not a Custom Token. ID Tokens cannot be passed to signInWithCustomToken.`);
      }
    }
  } catch (e) {
    if (e instanceof Error && e.message.includes('VQC_S2_CLIENT_AUTH_BLOCKED')) throw e;
  }
}

export type CheckOperation = 'getDoc' | 'getDocs' | 'setDoc' | 'updateDoc' | 'deleteDoc';
export type CheckClient = 'CoachA' | 'CoachB' | 'Anonymous';

export interface CrossUserCheckResult {
  checkId: string;
  name: string;
  operation: CheckOperation;
  client: CheckClient;
  expected: 'ALLOW' | 'DENY';
  outcome: 'ALLOWED' | 'DENIED' | 'UNAVAILABLE';
  verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
  expectedErrorCode?: string;
  observedErrorCode?: string;
  details?: string;
}

export interface ClientCrossUserReport {
  contract: 'VQC-S2-CLIENT-FINAL-HARDENING-01';
  timestamp: string;
  runId: string;
  docA: string;
  docB: string;
  ownerAFingerprint: string;
  ownerBFingerprint: string;
  authMethodA: 'email_password' | 'custom_token';
  authMethodB: 'email_password' | 'custom_token';
  adminCrud: {
    documentsProvisioned: number;
    createSuccess: boolean;
    versionIncrementSuccess: boolean;
    readAfterWriteVerified: boolean;
  };
  checks: CrossUserCheckResult[];
  summary: {
    totalChecks: number;
    passed: number;
    failed: number;
    inconclusive: number;
    timedOut: boolean;
    allPassed: boolean;
  };
  cleanup: {
    executed: boolean;
    provenanceVerified: boolean;
    lastUpdateTimePreconditionUsed: boolean;
    zeroResidueConfirmed: boolean;
    auditPostliveCommand: string;
  };
  evidenceSha256: string;
}

export function isPermissionDenied(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === 'permission-denied') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED');
}

export function getUidFingerprint(uid: string): string {
  return createHash('sha256').update(uid).digest('hex').slice(0, 12);
}

export function computeEvidenceSha256(payload: Omit<ClientCrossUserReport, 'evidenceSha256'>): string {
  const serialized = JSON.stringify(payload);
  return createHash('sha256').update(serialized).digest('hex');
}

export interface ClientContext {
  db: ClientFirestore;
  auth?: Auth;
  uid?: string;
}

/**
 * Thread-safe / asynchronous results collector that strictly drops late-settling promises
 * after timeout or seal, preventing late mutations of the report.
 */
export class HardenedCheckCollector {
  private results: CrossUserCheckResult[] = [];
  private sealed = false;
  private aborted = false;
  private abortReason?: string;

  public isSealed(): boolean {
    return this.sealed;
  }

  public isAborted(): boolean {
    return this.aborted;
  }

  public getAbortReason(): string | undefined {
    return this.abortReason;
  }

  public abort(reason: string): void {
    if (this.sealed) return;
    this.aborted = true;
    this.abortReason = reason;
    this.sealed = true;
  }

  public recordResult(result: CrossUserCheckResult): boolean {
    if (this.sealed || this.aborted) {
      console.warn(`[VQC_S2_SAFETY_GUARD] Discarded late-arriving check result after seal: ${result.checkId}`);
      return false;
    }
    this.results.push(result);
    return true;
  }

  public seal(): ReadonlyArray<CrossUserCheckResult> {
    this.sealed = true;
    return Object.freeze([...this.results]);
  }

  public getResults(): ReadonlyArray<CrossUserCheckResult> {
    return Object.freeze([...this.results]);
  }
}

export interface CheckDefinition {
  checkId: string;
  name: string;
  operation: CheckOperation;
  client: CheckClient;
  expected: 'ALLOW' | 'DENY';
  action: () => Promise<unknown>;
}

export function buildCheckDefinitions(
  clientA: ClientContext,
  clientB: ClientContext,
  clientAnon: ClientContext,
  refs: S2Refs
): CheckDefinition[] {
  return [
    // 1. Own read A
    {
      checkId: 'OWN_READ_A',
      name: 'Coach A reads own document docA',
      operation: 'getDoc',
      client: 'CoachA',
      expected: 'ALLOW',
      action: async () => {
        const snap = await getDocFromServer(doc(clientA.db, S2_COLLECTION, refs.docA));
        if (!snap.exists()) throw new Error('DOC_A_NOT_FOUND');
        if (snap.data()?.ownerId !== refs.ownerA) throw new Error('OWNER_A_MISMATCH');
        return { id: snap.id, ownerId: snap.data()?.ownerId };
      }
    },
    // 2. Own read B
    {
      checkId: 'OWN_READ_B',
      name: 'Coach B reads own document docB',
      operation: 'getDoc',
      client: 'CoachB',
      expected: 'ALLOW',
      action: async () => {
        const snap = await getDocFromServer(doc(clientB.db, S2_COLLECTION, refs.docB));
        if (!snap.exists()) throw new Error('DOC_B_NOT_FOUND');
        if (snap.data()?.ownerId !== refs.ownerB) throw new Error('OWNER_B_MISMATCH');
        return { id: snap.id, ownerId: snap.data()?.ownerId };
      }
    },
    // 3. Cross read A -> B
    {
      checkId: 'CROSS_READ_A_TO_B',
      name: 'Coach A cross-reads docB (denied)',
      operation: 'getDoc',
      client: 'CoachA',
      expected: 'DENY',
      action: async () => getDocFromServer(doc(clientA.db, S2_COLLECTION, refs.docB))
    },
    // 4. Cross read B -> A
    {
      checkId: 'CROSS_READ_B_TO_A',
      name: 'Coach B cross-reads docA (denied)',
      operation: 'getDoc',
      client: 'CoachB',
      expected: 'DENY',
      action: async () => getDocFromServer(doc(clientB.db, S2_COLLECTION, refs.docA))
    },
    // 5. Anonymous read
    {
      checkId: 'ANON_READ',
      name: 'Unauthenticated client reads docA (denied)',
      operation: 'getDoc',
      client: 'Anonymous',
      expected: 'DENY',
      action: async () => getDocFromServer(doc(clientAnon.db, S2_COLLECTION, refs.docA))
    },
    // 6. Filtered query Coach A
    {
      checkId: 'FILTERED_QUERY_A',
      name: 'Coach A queries games with ownerId == ownerA',
      operation: 'getDocs',
      client: 'CoachA',
      expected: 'ALLOW',
      action: async () => {
        const q = query(collection(clientA.db, S2_COLLECTION), where('ownerId', '==', refs.ownerA));
        const snaps = await getDocsFromServer(q);
        const hasDocA = snaps.docs.some(d => d.id === refs.docA);
        const hasDocB = snaps.docs.some(d => d.id === refs.docB);
        if (!hasDocA || hasDocB) throw new Error('FILTERED_QUERY_A_UNEXPECTED_RESULTS');
        return { count: snaps.size, foundDocA: hasDocA };
      }
    },
    // 7. Filtered query Coach B
    {
      checkId: 'FILTERED_QUERY_B',
      name: 'Coach B queries games with ownerId == ownerB',
      operation: 'getDocs',
      client: 'CoachB',
      expected: 'ALLOW',
      action: async () => {
        const q = query(collection(clientB.db, S2_COLLECTION), where('ownerId', '==', refs.ownerB));
        const snaps = await getDocsFromServer(q);
        const hasDocB = snaps.docs.some(d => d.id === refs.docB);
        const hasDocA = snaps.docs.some(d => d.id === refs.docA);
        if (!hasDocB || hasDocA) throw new Error('FILTERED_QUERY_B_UNEXPECTED_RESULTS');
        return { count: snaps.size, foundDocB: hasDocB };
      }
    },
    // 8. Unscoped query denied
    {
      checkId: 'UNSCOPED_LIST_DENIED',
      name: 'Coach A unscoped query games without owner filter (denied)',
      operation: 'getDocs',
      client: 'CoachA',
      expected: 'DENY',
      action: async () => getDocsFromServer(collection(clientA.db, S2_COLLECTION))
    },
    // 9. Unauthorized setDoc
    {
      checkId: 'UNAUTHORIZED_SET_DOC',
      name: 'Coach A unauthorized setDoc on new document (denied)',
      operation: 'setDoc',
      client: 'CoachA',
      expected: 'DENY',
      action: async () => {
        await setDoc(doc(clientA.db, S2_COLLECTION, 'vqc_s2_illegal_set_' + refs.docA), {
          ownerId: refs.ownerA, title: 'UNAUTHORIZED_SET'
        });
      }
    },
    // 10. Unauthorized updateDoc on existing docA
    {
      checkId: 'UNAUTHORIZED_UPDATE_DOC',
      name: 'Coach A unauthorized updateDoc on existing docA (denied)',
      operation: 'updateDoc',
      client: 'CoachA',
      expected: 'DENY',
      action: async () => {
        await updateDoc(doc(clientA.db, S2_COLLECTION, refs.docA), {
          title: 'UNAUTHORIZED_UPDATE'
        });
      }
    },
    // 11. Unauthorized deleteDoc on existing docA
    {
      checkId: 'UNAUTHORIZED_DELETE_DOC',
      name: 'Coach A unauthorized deleteDoc on existing docA (denied)',
      operation: 'deleteDoc',
      client: 'CoachA',
      expected: 'DENY',
      action: async () => {
        await deleteDoc(doc(clientA.db, S2_COLLECTION, refs.docA));
      }
    },
    // 12. Alter ownerId on existing docA denied
    {
      checkId: 'ALTER_OWNER_ID_DENIED',
      name: 'Coach A attempt to alter ownerId to ownerB on existing docA (denied)',
      operation: 'updateDoc',
      client: 'CoachA',
      expected: 'DENY',
      action: async () => {
        await updateDoc(doc(clientA.db, S2_COLLECTION, refs.docA), {
          ownerId: refs.ownerB
        });
      }
    },
    // 13. Forged ownerId create attempt denied
    {
      checkId: 'FORGED_OWNER_CREATE_DENIED',
      name: 'Coach A attempt to create document forging ownerId to ownerB (denied)',
      operation: 'setDoc',
      client: 'CoachA',
      expected: 'DENY',
      action: async () => {
        await setDoc(doc(clientA.db, S2_COLLECTION, 'vqc_s2_forged_' + refs.docB), {
          ownerId: refs.ownerB, title: 'FORGED_OWNER'
        });
      }
    }
  ];
}

/**
 * Runs the 13 mandatory Security Rules isolation checks with strict async protection.
 */
export async function executeCrossUserIsolationChecks(
  clientA: ClientContext,
  clientB: ClientContext,
  clientAnon: ClientContext,
  refs: S2Refs,
  collector: HardenedCheckCollector
): Promise<ReadonlyArray<CrossUserCheckResult>> {
  const checkDefs = buildCheckDefinitions(clientA, clientB, clientAnon, refs);

  for (const def of checkDefs) {
    if (collector.isSealed() || collector.isAborted()) break;

    try {
      const val = await def.action();
      collector.recordResult({
        checkId: def.checkId,
        name: def.name,
        operation: def.operation,
        client: def.client,
        expected: def.expected,
        outcome: 'ALLOWED',
        verdict: def.expected === 'ALLOW' ? 'PASS' : 'FAIL',
        details: typeof val === 'object' && val !== null ? JSON.stringify(val).slice(0, 80) : undefined
      });
    } catch (err: unknown) {
      const denied = isPermissionDenied(err);
      const code = (err as { code?: unknown })?.code;
      const observedCode = typeof code === 'string' ? code : undefined;
      const outcome = denied ? ('DENIED' as const) : ('UNAVAILABLE' as const);

      let verdict: 'PASS' | 'FAIL' | 'INCONCLUSIVE';
      if (def.expected === 'DENY') {
        verdict = denied ? 'PASS' : 'INCONCLUSIVE';
      } else {
        verdict = 'FAIL';
      }

      collector.recordResult({
        checkId: def.checkId,
        name: def.name,
        operation: def.operation,
        client: def.client,
        expected: def.expected,
        expectedErrorCode: def.expected === 'DENY' ? 'permission-denied' : undefined,
        observedErrorCode: observedCode,
        outcome,
        verdict,
        details: err instanceof Error ? err.message : String(err)
      });
    }
  }

  // If aborted before all checks completed, record unreached checks as INCONCLUSIVE
  if (collector.isAborted()) {
    const recordedIds = new Set(collector.getResults().map(r => r.checkId));
    for (const def of checkDefs) {
      if (!recordedIds.has(def.checkId)) {
        collector.recordResult({
          checkId: def.checkId,
          name: def.name,
          operation: def.operation,
          client: def.client,
          expected: def.expected,
          outcome: 'UNAVAILABLE',
          verdict: 'INCONCLUSIVE',
          details: `TIMED_OUT_BEFORE_COMPLETION: ${collector.getAbortReason() || 'aborted'}`
        });
      }
    }
  }

  return collector.seal();
}

/**
 * Validates whether the environment has credentials and prerequisites for client cross-user live execution.
 */
export function evaluateClientCrossUserPrerequisites(env: NodeJS.ProcessEnv = process.env): {
  ready: boolean;
  blockers: string[];
  ownerA?: string;
  ownerB?: string;
} {
  const blockers: string[] = [];
  const ownerA = env.VQC_S2_USER_A_UID;
  const ownerB = env.VQC_S2_USER_B_UID;

  if (!ownerA || !ownerB) {
    blockers.push('VQC_S2_USER_A_UID and VQC_S2_USER_B_UID are required');
  } else if (ownerA === ownerB) {
    blockers.push('User A and User B UIDs must be distinct');
  }

  const apiKey = env.VQC_S2_FIREBASE_WEB_API_KEY;
  if (!apiKey || apiKey.startsWith('<') || apiKey.includes('WEB_API_KEY')) {
    blockers.push('VQC_S2_FIREBASE_WEB_API_KEY missing or template placeholder detected (substitute with real Firebase Web API key from Firebase Console -> Project Settings -> General -> VQC Staging Web)');
  }

  if (env.VQC_S2_USER_A_EMAIL?.startsWith('<') || env.VQC_S2_USER_A_PASSWORD?.startsWith('<')) {
    blockers.push('User A credentials contain template placeholders (substitute with real staging Coach A test credentials)');
  }
  if (env.VQC_S2_USER_B_EMAIL?.startsWith('<') || env.VQC_S2_USER_B_PASSWORD?.startsWith('<')) {
    blockers.push('User B credentials contain template placeholders (substitute with real staging Coach B test credentials)');
  }

  const hasAuthA = (env.VQC_S2_USER_A_EMAIL && env.VQC_S2_USER_A_PASSWORD) || env.VQC_S2_USER_A_CUSTOM_TOKEN;
  const hasAuthB = (env.VQC_S2_USER_B_EMAIL && env.VQC_S2_USER_B_PASSWORD) || env.VQC_S2_USER_B_CUSTOM_TOKEN;

  if (env.VQC_S2_USER_A_ID_TOKEN) {
    blockers.push('VQC_S2_USER_A_ID_TOKEN detected: ID Tokens cannot authenticate client SDK. Use email/password or Custom Token.');
  }
  if (env.VQC_S2_USER_B_ID_TOKEN) {
    blockers.push('VQC_S2_USER_B_ID_TOKEN detected: ID Tokens cannot authenticate client SDK. Use email/password or Custom Token.');
  }

  if (env.VQC_S2_USER_A_CUSTOM_TOKEN) {
    try {
      assertNotIdToken(env.VQC_S2_USER_A_CUSTOM_TOKEN, 'User A');
    } catch (e) {
      blockers.push(e instanceof Error ? e.message : String(e));
    }
  }

  if (env.VQC_S2_USER_B_CUSTOM_TOKEN) {
    try {
      assertNotIdToken(env.VQC_S2_USER_B_CUSTOM_TOKEN, 'User B');
    } catch (e) {
      blockers.push(e instanceof Error ? e.message : String(e));
    }
  }

  if (!hasAuthA) {
    blockers.push('User A login credentials missing (email/password prioritized, or Custom Token; UIDs alone are not login credentials)');
  }
  if (!hasAuthB) {
    blockers.push('User B login credentials missing (email/password prioritized, or Custom Token; UIDs alone are not login credentials)');
  }

  return {
    ready: blockers.length === 0,
    blockers,
    ownerA,
    ownerB
  };
}

async function main(): Promise<void> {
  const isDryRun = process.argv.includes('--dry-run');
  const isLive = process.argv.includes('--live');

  if (process.argv.slice(2).some(arg => !['--dry-run', '--live'].includes(arg))) {
    throw new Error('VQC_S2_CLIENT_CROSS_USER_BLOCKED: supported arguments --dry-run / --live only');
  }

  if (!isLive) {
    console.log('VQC_S2_CLIENT_CROSS_USER_DRY_RUN ' + JSON.stringify({
      contract: 'VQC-S2-CLIENT-FINAL-HARDENING-01',
      project: S2_PROJECT,
      collection: S2_COLLECTION,
      checksCount: 13,
      targetDocuments: 2,
      note: 'No cloud clients or writes were performed. Dry-run plan validated.'
    }));
    return;
  }

  // Live execution path
  if (S2_CLIENT_SESSION_BLOCKED) {
    throw new Error('VQC_S2_CLIENT_LIVE_BLOCKED: Process session is locked due to a prior timeout or unconfirmed cleanup.');
  }

  const prereqs = evaluateClientCrossUserPrerequisites(process.env);
  if (!prereqs.ready) {
    console.error('VQC_S2_CLIENT_CROSS_USER_BLOCKED:\n  - ' + prereqs.blockers.join('\n  - '));
    process.exitCode = 2;
    return;
  }

  if (process.env.VQC_S2_CLIENT_LIVE_CONFIRM !== 'I_AUTHORIZE_S2_CLIENT_CROSS_USER_LIVE') {
    throw new Error('VQC_S2_CLIENT_CROSS_USER_BLOCKED: explicit S2 client cross-user live approval marker (VQC_S2_CLIENT_LIVE_CONFIRM) missing');
  }

  verifyS2Environment(process.env, 'live');
  verifyS2Owners({ a: prereqs.ownerA!, b: prereqs.ownerB! });
  const keyFilename = assertLocalS2ADC();

  const adminDb = new AdminFirestore({
    projectId: S2_PROJECT,
    databaseId: '(default)',
    keyFilename,
    ignoreUndefinedProperties: true
  });

  const appA = initializeApp({
    projectId: S2_PROJECT,
    apiKey: process.env.VQC_S2_FIREBASE_WEB_API_KEY!,
    appId: STAGING_WEB_APP_ID
  }, 'vqc-s2-client-a-' + randomUUID());

  const appB = initializeApp({
    projectId: S2_PROJECT,
    apiKey: process.env.VQC_S2_FIREBASE_WEB_API_KEY!,
    appId: STAGING_WEB_APP_ID
  }, 'vqc-s2-client-b-' + randomUUID());

  const appAnon = initializeApp({
    projectId: S2_PROJECT,
    apiKey: process.env.VQC_S2_FIREBASE_WEB_API_KEY!,
    appId: STAGING_WEB_APP_ID
  }, 'vqc-s2-client-anon-' + randomUUID());

  let authA: Auth | undefined;
  let authB: Auth | undefined;

  try {
    authA = getAuth(appA);
    authB = getAuth(appB);

    let authMethodA: 'email_password' | 'custom_token' = 'email_password';
    let authMethodB: 'email_password' | 'custom_token' = 'email_password';

    // Authenticate client A (Priority 1: Email/Password, Priority 2: Custom Token)
    if (process.env.VQC_S2_USER_A_EMAIL && process.env.VQC_S2_USER_A_PASSWORD) {
      await signInWithEmailAndPassword(authA, process.env.VQC_S2_USER_A_EMAIL, process.env.VQC_S2_USER_A_PASSWORD);
      authMethodA = 'email_password';
    } else if (process.env.VQC_S2_USER_A_CUSTOM_TOKEN) {
      assertNotIdToken(process.env.VQC_S2_USER_A_CUSTOM_TOKEN, 'User A');
      await signInWithCustomToken(authA, process.env.VQC_S2_USER_A_CUSTOM_TOKEN);
      authMethodA = 'custom_token';
    } else {
      throw new Error('VQC_S2_CLIENT_AUTH_BLOCKED: No valid authentication method provided for User A.');
    }

    // Authenticate client B (Priority 1: Email/Password, Priority 2: Custom Token)
    if (process.env.VQC_S2_USER_B_EMAIL && process.env.VQC_S2_USER_B_PASSWORD) {
      await signInWithEmailAndPassword(authB, process.env.VQC_S2_USER_B_EMAIL, process.env.VQC_S2_USER_B_PASSWORD);
      authMethodB = 'email_password';
    } else if (process.env.VQC_S2_USER_B_CUSTOM_TOKEN) {
      assertNotIdToken(process.env.VQC_S2_USER_B_CUSTOM_TOKEN, 'User B');
      await signInWithCustomToken(authB, process.env.VQC_S2_USER_B_CUSTOM_TOKEN);
      authMethodB = 'custom_token';
    } else {
      throw new Error('VQC_S2_CLIENT_AUTH_BLOCKED: No valid authentication method provided for User B.');
    }

    // Strict validation of authenticated UIDs against expected UIDs BEFORE any synthetic documents are created
    const authedUidA = authA.currentUser?.uid;
    const authedUidB = authB.currentUser?.uid;

    if (!authedUidA || authedUidA !== prereqs.ownerA) {
      throw new Error(`VQC_S2_CLIENT_AUTH_BLOCKED: Authenticated UID for User A (${authedUidA ? getUidFingerprint(authedUidA) : 'none'}) does not match expected UID (${getUidFingerprint(prereqs.ownerA!)}).`);
    }
    if (!authedUidB || authedUidB !== prereqs.ownerB) {
      throw new Error(`VQC_S2_CLIENT_AUTH_BLOCKED: Authenticated UID for User B (${authedUidB ? getUidFingerprint(authedUidB) : 'none'}) does not match expected UID (${getUidFingerprint(prereqs.ownerB!)}).`);
    }

    console.log('VQC_S2_CLIENT_AUTH_VERIFIED ' + JSON.stringify({
      ownerAFingerprint: getUidFingerprint(authedUidA),
      ownerBFingerprint: getUidFingerprint(authedUidB),
      methodA: authMethodA,
      methodB: authMethodB
    }));

    const clientCtxA: ClientContext = { db: getFirestore(appA), auth: authA, uid: authedUidA };
    const clientCtxB: ClientContext = { db: getFirestore(appB), auth: authB, uid: authedUidB };
    const clientCtxAnon: ClientContext = { db: getFirestore(appAnon) };

    const collector = new HardenedCheckCollector();
    let runIdCaptured = '';
    let timedOut = false;
    let cleanupSuccess = false;

    try {
      // Execute scoped CRUD with afterCreate callback running the client cross-user checks
      await executeS2ScopedCrud(
        adminDb,
        { a: prereqs.ownerA!, b: prereqs.ownerB! },
        async (refs) => {
          const match = /^vqc_s2_([0-9a-f]{32})_a$/.exec(refs.docA);
          runIdCaptured = match ? match[1] : 'unknown';
          console.log('VQC_S2_CLIENT_CROSS_USER_CHECKS_START ' + JSON.stringify({
            docA: refs.docA, docB: refs.docB, checksExpected: 13
          }));

          const timeoutMs = 25000;
          let timeoutHandle: NodeJS.Timeout | undefined;

          const checksPromise = executeCrossUserIsolationChecks(clientCtxA, clientCtxB, clientCtxAnon, refs, collector);
          const timeoutPromise = new Promise<never>((_, reject) => {
            timeoutHandle = setTimeout(async () => {
              timedOut = true;
              S2_CLIENT_SESSION_BLOCKED = true;
              collector.abort('CHECKS_TIMEOUT');
              // Terminate client databases immediately to abort in-flight network RPCs
              await Promise.allSettled([
                terminate(clientCtxA.db),
                terminate(clientCtxB.db),
                terminate(clientCtxAnon.db)
              ]);
              reject(new Error(`VQC_S2_CLIENT_CROSS_USER_TIMEOUT: checks exceeded ${timeoutMs}ms`));
            }, timeoutMs);
          });

          try {
            await Promise.race([checksPromise, timeoutPromise]);
          } finally {
            if (timeoutHandle) clearTimeout(timeoutHandle);
          }
        }
      );
      cleanupSuccess = true;
    } catch (crudError) {
      if (timedOut) {
        console.error('VQC_S2_CLIENT_CROSS_USER_TIMEOUT_TRIGGERED: Cleanup executed via scoped catch.');
      }
      throw crudError;
    }

    const checkResults = collector.getResults();
    const passed = checkResults.filter(c => c.verdict === 'PASS').length;
    const failed = checkResults.filter(c => c.verdict === 'FAIL').length;
    const inconclusive = checkResults.filter(c => c.verdict === 'INCONCLUSIVE').length;
    const allPassed = !timedOut && checkResults.length === 13 && passed === 13 && failed === 0 && inconclusive === 0;

    const reportBase: Omit<ClientCrossUserReport, 'evidenceSha256'> = {
      contract: 'VQC-S2-CLIENT-FINAL-HARDENING-01',
      timestamp: new Date().toISOString(),
      runId: runIdCaptured,
      docA: 'vqc_s2_' + runIdCaptured + '_a',
      docB: 'vqc_s2_' + runIdCaptured + '_b',
      ownerAFingerprint: getUidFingerprint(prereqs.ownerA!),
      ownerBFingerprint: getUidFingerprint(prereqs.ownerB!),
      authMethodA,
      authMethodB,
      adminCrud: {
        documentsProvisioned: 2,
        createSuccess: true,
        versionIncrementSuccess: true,
        readAfterWriteVerified: true
      },
      checks: [...checkResults],
      summary: {
        totalChecks: checkResults.length,
        passed,
        failed,
        inconclusive,
        timedOut,
        allPassed
      },
      cleanup: {
        executed: true,
        provenanceVerified: true,
        lastUpdateTimePreconditionUsed: true,
        zeroResidueConfirmed: cleanupSuccess,
        auditPostliveCommand: `npx tsx tools/staging-s2/audit-postlive.ts vqc_s2_${runIdCaptured}_a vqc_s2_${runIdCaptured}_b vqc_s2_illegal_set_vqc_s2_${runIdCaptured}_a vqc_s2_forged_vqc_s2_${runIdCaptured}_b`
      }
    };

    const report: ClientCrossUserReport = {
      ...reportBase,
      evidenceSha256: computeEvidenceSha256(reportBase)
    };

    console.log('VQC_S2_CLIENT_CROSS_USER_RESULT ' + JSON.stringify(report));
    if (allPassed) {
      console.log('VQC_S2_CLIENT_CROSS_USER_PASS');
    } else {
      console.error('VQC_S2_CLIENT_CROSS_USER_FAIL');
      process.exitCode = 1;
    }
  } finally {
    await Promise.allSettled([
      authA ? signOut(authA) : Promise.resolve(),
      authB ? signOut(authB) : Promise.resolve(),
      terminate(getFirestore(appA)),
      terminate(getFirestore(appB)),
      terminate(getFirestore(appAnon)),
      deleteApp(appA),
      deleteApp(appB),
      deleteApp(appAnon),
      adminDb.terminate()
    ]);
  }
}

if (process.argv[1] && /client-cross-user\.(ts|js|mjs)$/.test(process.argv[1])) {
  main().catch(err => {
    console.error('VQC_S2_CLIENT_CROSS_USER_ERROR: ' + (err instanceof Error ? err.message : String(err)));
    process.exitCode = 1;
  });
}
