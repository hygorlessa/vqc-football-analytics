/**
 * VQC 7.3 S3.5 — Live Homologation Executor Offline Integration Proof
 * Contract: VQC-S3.5-FINAL-EXECUTION-PROOF-01
 *
 * Proves that:
 * 1. The executor in live mode invokes the real VQC persistence, lineage,
 *    read gate, outbox, and security services across all 14 steps.
 * 2. All operations, documents, and paths are strictly bound to the manifest.
 * 3. The operator token is consumed on the real execution path with anti-replay rejection.
 * 4. Multitenant isolation rejects cross-tenant operations with 403 Forbidden.
 * 5. Scoped cleanup cleans only manifest-declared artifacts and verifies zero residual state.
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { S35LiveExecutor, REQUIRED_LIVE_CONFIRMATION } from '../tools/staging-s35/s35-live-executor';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { HybridStorageService, MockGcsStorageProvider } from '../server/services/hybridStorageService';
import {
  generateS35OperatorAuthorization,
  S35AuthorizationLedger,
  computeManifestSha256
} from '../server/staging/stagingAuthorizationService';
import {
  generateTestEd25519Keypair,
  signTestPayload,
  computeExecutableArtifactHash,
  REQUIRED_INTERACTIVE_TOKEN,
  type S35OperatorAuthorizationEnvelope,
  type S35SignedAuthorizationPayload
} from '../server/staging/stagingExternalAuthorizationService';
import {
  validateS35ExecutionManifest,
  type VqcS35ExecutionManifest
} from '../server/staging/stagingPreflightService';

const testKeypair = generateTestEd25519Keypair();

function createTestEnvelope(manifest: any): S35OperatorAuthorizationEnvelope {
  const now = Date.now();
  const payload: S35SignedAuthorizationPayload = {
    contract: 'VQC-S3.5-LIVE-HOMOLOGATION',
    version: '2.0-ed25519',
    manifestSha256: computeManifestSha256(manifest),
    executableArtifactHash: computeExecutableArtifactHash(),
    gitCommit: 'test-commit',
    gitTreeClean: true,
    projectId: 'analise-de-videos-vqc-staging',
    projectNumber: '86434161634',
    bucket: 'vqc-film-analise-de-videos-vqc-staging',
    region: 'southamerica-east1',
    runId: manifest.runId,
    serviceAccountEmail: 'vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com',
    scope: 'VQC-S3.5-LIVE-HOMOLOGATION-14-SCENARIOS',
    operatorId: 'OPERATOR_HUMAN',
    nonce: '0123456789ABCDEF0123456789ABCDEF',
    validFrom: new Date(now - 10000).toISOString(),
    validUntil: new Date(now + 1800000).toISOString(),
    maxExecutions: 1
  };
  const signatureHex = signTestPayload(payload, testKeypair.privateKeyPem);
  return {
    version: '2.0-ed25519',
    payload,
    signatureHex,
    operatorPublicKeySpki: testKeypair.publicKeyPem
  };
}

function createE2EMockFirestore(): any {
  const store = new Map<string, Map<string, any>>();

  function getCol(path: string): Map<string, any> {
    if (!store.has(path)) {
      store.set(path, new Map());
    }
    return store.get(path)!;
  }

  const mockDb: any = {
    _rawStore: store,
    collection(colPath: string) {
      const col = getCol(colPath);
      return {
        doc(docId: string) {
          return {
            id: docId,
            path: `${colPath}/${docId}`,
            async get() {
              const data = col.get(docId);
              return {
                id: docId,
                exists: data !== undefined,
                data: () => (data ? JSON.parse(JSON.stringify(data)) : undefined)
              };
            },
            async set(data: any, options?: { merge?: boolean }) {
              if (options?.merge) {
                const prev = col.get(docId) || {};
                col.set(docId, JSON.parse(JSON.stringify({ ...prev, ...data })));
              } else {
                col.set(docId, JSON.parse(JSON.stringify(data)));
              }
            },
            async delete() {
              col.delete(docId);
            },
            collection(subColPath: string) {
              return mockDb.collection(`${colPath}/${docId}/${subColPath}`);
            }
          };
        },
        where(field: string, op: string, val: any) {
          const queryObj: any = {
            whereClause: [{ field, op, val }],
            where(nextField: string, nextOp: string, nextVal: any) {
              queryObj.whereClause.push({ field: nextField, op: nextOp, val: nextVal });
              return queryObj;
            },
            async get() {
              const results: any[] = [];
              for (const [id, item] of col.entries()) {
                let match = true;
                for (const clause of queryObj.whereClause) {
                  if (clause.op === '==' && item[clause.field] !== clause.val) {
                    match = false;
                    break;
                  }
                  if (clause.op === 'in' && Array.isArray(clause.val) && !clause.val.includes(item[clause.field])) {
                    match = false;
                    break;
                  }
                }
                if (match) {
                  results.push({
                    id,
                    data: () => JSON.parse(JSON.stringify(item)),
                    ref: {
                      async delete() {
                        col.delete(id);
                      }
                    }
                  });
                }
              }
              return { docs: results, empty: results.length === 0, size: results.length };
            }
          };
          return queryObj;
        },
        async get() {
          const results: any[] = [];
          for (const [id, item] of col.entries()) {
            results.push({
              id,
              data: () => JSON.parse(JSON.stringify(item)),
              ref: {
                async delete() {
                  col.delete(id);
                }
              }
            });
          }
          return { docs: results, empty: results.length === 0, size: results.length };
        }
      };
    },
    batch() {
      const ops: Array<() => Promise<void>> = [];
      return {
        set(docRef: any, data: any, options?: { merge?: boolean }) {
          ops.push(async () => docRef.set(data, options));
          return this;
        },
        delete(docRef: any) {
          ops.push(async () => docRef.delete());
          return this;
        },
        async commit() {
          for (const op of ops) await op();
        }
      };
    },
    async runTransaction(cb: (tx: any) => Promise<any>) {
      const stagedWrites: Array<() => Promise<void>> = [];
      const tx = {
        async get(docRef: any) {
          return await docRef.get();
        },
        set(docRef: any, data: any, options?: { merge?: boolean }) {
          stagedWrites.push(async () => {
            await docRef.set(data, options);
          });
        },
        delete(docRef: any) {
          stagedWrites.push(async () => {
            await docRef.delete();
          });
        }
      };
      const result = await cb(tx);
      for (const w of stagedWrites) {
        await w();
      }
      return result;
    }
  };

  return mockDb;
}

describe('VQC 7.3 S3.5 — Live Homologation Executor Offline Integration Suite', () => {
  let mockDb: any;
  let mockGcs: MockGcsStorageProvider;
  let manifest: VqcS35ExecutionManifest;
  let ledger: S35AuthorizationLedger;
  const ledgerPath = path.resolve(process.cwd(), '.test-integration-ledger.json');

  beforeEach(() => {
    mockDb = createE2EMockFirestore();
    FirestoreRepository.setMockDbForTesting(mockDb);

    mockGcs = new MockGcsStorageProvider();
    HybridStorageService.setMockProviderForTesting(mockGcs);

    if (fs.existsSync(ledgerPath)) fs.unlinkSync(ledgerPath);
    ledger = new S35AuthorizationLedger(ledgerPath);

    const rawManifest = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'tools/staging-s35/s35-execution-manifest.json'), 'utf8')
    );
    manifest = validateS35ExecutionManifest(rawManifest);
  });

  afterEach(() => {
    FirestoreRepository.setMockDbForTesting(null);
    if (fs.existsSync(ledgerPath)) fs.unlinkSync(ledgerPath);
    const lockPath = `${ledgerPath}.lock`;
    if (fs.existsSync(lockPath)) fs.unlinkSync(lockPath);
  });

  const createMockAuthMiddleware = () => async (req: any, res: any, next: any) => {
    const authHeader = req.headers?.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Missing Bearer ID token', errorCode: 'AUTH_REQUIRED' });
    }
    const token = authHeader.substring('Bearer '.length).trim();
    if (token === 'TOKEN_COACH_A' || token === 'STAGING_SYNTHETIC_COACH_A_BEARER_TOKEN') {
      req.user = {
        uid: manifest.authorizedOwners.primaryCoachUid,
        email: `${manifest.authorizedOwners.primaryCoachUid}@staging.vqc.internal`,
        displayName: 'Coach Carlos Staging',
        teamId: `team_${manifest.authorizedOwners.primaryCoachUid}`
      };
      return next();
    }
    if (token === 'TOKEN_COACH_B' || token === 'STAGING_SYNTHETIC_COACH_B_BEARER_TOKEN') {
      req.user = {
        uid: manifest.authorizedOwners.intruderCoachUid,
        email: `${manifest.authorizedOwners.intruderCoachUid}@staging.vqc.internal`,
        displayName: 'Intruder Coach Staging',
        teamId: `team_${manifest.authorizedOwners.intruderCoachUid}`
      };
      return next();
    }
    return res.status(401).json({ error: 'Invalid token', errorCode: 'INVALID_CREDENTIALS' });
  };

  it('1. Executes all 14 steps calling real VQC services in live execution mode', async () => {
    // Generate valid Ed25519 external authorization envelope bound to manifest
    const envelope = createTestEnvelope(manifest);

    const executor = new S35LiveExecutor({
      manifest,
      isDryRun: false,
      ledger,
      firestoreInstance: mockDb,
      coachAToken: 'TOKEN_COACH_A',
      coachBToken: 'TOKEN_COACH_B',
      authMiddleware: createMockAuthMiddleware()
    });

    // Verify preflight safety and consume token
    executor.verifyEnvironmentSafety(envelope, {
      trustedPublicKeyPem: testKeypair.publicKeyPem,
      skipGitCheck: true,
      skipCodeCheck: true,
      interactiveConfirmationToken: REQUIRED_INTERACTIVE_TOKEN
    });

    // Execute matrix
    const report = await executor.executeMatrix();

    // Verify overall verdict
    if (report.verdict !== 'LIVE_HOMOLOGATION_PASSED') {
      console.error('Report Errors:', report.errors);
    }
    assert.equal(report.verdict, 'LIVE_HOMOLOGATION_PASSED', `Executor failed: ${report.errors.join('; ')}`);
    assert.equal(report.executedSteps.length, 14);

    // Verify every step passed
    for (const s of report.executedSteps) {
      assert.equal(s.status, 'PASSED', `Step ${s.step} failed: ${s.details}`);
    }

    // Verify step details prove real services were invoked:
    assert.match(report.executedSteps[0].details, /Dual-coach HTTP authentication verified via requireAuth.*Coach A.*Coach B/);
    assert.match(report.executedSteps[1].details, /Created game.*recordVersion: 1.*targetUnit: DEFENSE/);
    assert.match(report.executedSteps[2].details, /Uploaded synthetic clip to gs:\/\/.*generation:.*created clip document/);
    assert.match(report.executedSteps[3].details, /Created unanalyzed snap.*evidenceVersion: 1/);
    assert.match(report.executedSteps[4].details, /Confirmed T=0 at 3\.5s.*COACH_CONFIRMED/);
    assert.match(report.executedSteps[5].details, /Pinned frame verified at gs:\/\/.*generation:.*size:.*SHA-256 verified, namespace & bindings validated/);
    assert.match(report.executedSteps[6].details, /Recorded AI classification Cover 3 with SYNTHETIC_TEST_FIXTURE provenance/);
    assert.match(report.executedSteps[7].details, /Validation applied with SYNTHETIC_TEST_FIXTURE provenance.*qcStatus: VALIDATED/);
    assert.match(report.executedSteps[8].details, /Read gate verified: snap.*included in active/);
    assert.match(report.executedSteps[9].details, /Shifted snap moment to 4\.2s.*advanced evidenceVersion to 2/);
    assert.match(report.executedSteps[10].details, /TemporalArchive committed.*tactical fields reset to UNKNOWN/);
    assert.match(report.executedSteps[11].details, /Read gate confirmed.*excluded from active game plan/);
    assert.match(report.executedSteps[12].details, /Outbox worker processed.*completed/);
    assert.match(report.executedSteps[13].details, /Multitenant isolation verified: Authenticated Coach B.*received 403 Forbidden/);

    // Verify scoped cleanup confirmed
    assert.equal(report.cleanupVerified, true);
  });

  it('2. Enforces anti-replay on the real execution path (rejects recycled token)', async () => {
    const envelope = createTestEnvelope(manifest);

    const executor1 = new S35LiveExecutor({
      manifest,
      isDryRun: false,
      ledger,
      firestoreInstance: mockDb
    });

    // First consumption: succeeds
    executor1.verifyEnvironmentSafety(envelope, {
      trustedPublicKeyPem: testKeypair.publicKeyPem,
      skipGitCheck: true,
      skipCodeCheck: true,
      interactiveConfirmationToken: REQUIRED_INTERACTIVE_TOKEN
    });
    const crypto = await import('node:crypto');
    const tokenDigest = crypto.createHash('sha256').update(envelope.signatureHex).digest('hex');
    assert.ok(ledger.isConsumed(tokenDigest));

    // Second execution with the same envelope: fails closed
    const executor2 = new S35LiveExecutor({
      manifest,
      isDryRun: false,
      ledger,
      firestoreInstance: mockDb
    });

    assert.throws(
      () => executor2.verifyEnvironmentSafety(envelope, {
        trustedPublicKeyPem: testKeypair.publicKeyPem,
        skipGitCheck: true,
        skipCodeCheck: true,
        interactiveConfirmationToken: REQUIRED_INTERACTIVE_TOKEN
      }),
      (err: any) => {
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert.match(err.message, /ALREADY been consumed/);
        return true;
      }
    );
  });

  it('3. Confines all mutations and cleanup strictly to manifest-declared IDs', async () => {
    const envelope = createTestEnvelope(manifest);

    const executor = new S35LiveExecutor({
      manifest,
      isDryRun: false,
      ledger,
      firestoreInstance: mockDb,
      coachAToken: 'TOKEN_COACH_A',
      coachBToken: 'TOKEN_COACH_B',
      authMiddleware: createMockAuthMiddleware()
    });

    executor.verifyEnvironmentSafety(envelope, {
      trustedPublicKeyPem: testKeypair.publicKeyPem,
      skipGitCheck: true,
      skipCodeCheck: true,
      interactiveConfirmationToken: REQUIRED_INTERACTIVE_TOKEN
    });
    const report = await executor.executeMatrix();

    // Verify all created docs are in authorized collections and match scopedIds or scopedAuxiliaryDocIds
    const allowedDocIds = new Set([
      ...Object.values(manifest.scopedIds),
      ...(manifest.scopedAuxiliaryDocIds ? Object.values(manifest.scopedAuxiliaryDocIds) : [])
    ]);
    for (const docPath of report.createdArtifacts.firestoreDocs) {
      const parts = docPath.split('/');
      const col = parts[0];
      const id = parts.slice(1).join('/');

      assert.ok(
        manifest.authorizedFirestoreCollections?.includes(col),
        `Collection '${col}' is not in authorizedFirestoreCollections`
      );
      assert.ok(
        allowedDocIds.has(id),
        `Document '${docPath}' is not anchored to manifest scopedIds or scopedAuxiliaryDocIds`
      );
    }

    // Verify GCS paths strictly match scopedGcsPaths
    for (const gcsPath of report.createdArtifacts.gcsObjects) {
      assert.ok(
        manifest.scopedGcsPaths.includes(gcsPath),
        `GCS path '${gcsPath}' not in manifest.scopedGcsPaths`
      );
    }
  });
});
