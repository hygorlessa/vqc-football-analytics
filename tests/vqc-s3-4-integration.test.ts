import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import {
  FirestoreRepository,
  S3TemporalError,
  filterCurrentVerifiedSnaps
} from '../server/db/firestoreRepository';
import {
  HybridStorageService,
  MockGcsStorageProvider,
  InMemoryObjectReferenceLockStore,
  S3GcsSafetyError
} from '../server/services/hybridStorageService';
import { GamePlanEngine } from '../server/analytics/gamePlanEngine';
import {
  SnapMaster,
  GameRecord,
  createUnanalyzedSnap,
  TendencyRecord,
  VulnerabilityRecord
} from '../server/types/football';

/**
 * VQC 7.3 — S3.4 OFFLINE CORE INTEGRATION TEST SUITE
 * Contract: VQC-S3.4-TACTICAL-LINEAGE-01
 * Target Milestone: VQC_S3_4_TACTICAL_LINEAGE_READY
 * Zero live cloud operations; high-integrity offline transactional simulation.
 */
describe('VQC 7.3 — S3.4 Offline Core Integration & Tactical Lineage Gate', () => {
  const COACH_ALICE = 'coach_alice_uid_1001';
  const COACH_BOB = 'coach_bob_uid_2002';
  const BUCKET = 'analise-de-videos-vqc-staging';

  let mockDb: any;
  let mockStorage: MockGcsStorageProvider;

  function createMockFirestore(): any {
    const store = new Map<string, Map<string, any>>();
    const getCol = (name: string) => {
      if (!store.has(name)) store.set(name, new Map());
      return store.get(name)!;
    };

    const mock: any = {
      collection(name: string) {
        const col = getCol(name);
        return {
          doc(id: string) {
            return {
              id,
              async get() {
                const item = col.get(id);
                return {
                  id,
                  exists: item !== undefined,
                  data: () => (item !== undefined ? JSON.parse(JSON.stringify(item)) : undefined)
                };
              },
              async set(data: any, options?: { merge?: boolean }) {
                if (options?.merge && col.has(id)) {
                  const existing = col.get(id);
                  col.set(id, { ...existing, ...JSON.parse(JSON.stringify(data)) });
                } else {
                  col.set(id, JSON.parse(JSON.stringify(data)));
                }
              },
              async delete() {
                col.delete(id);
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
                return { docs: results, empty: results.length === 0 };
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
            return { docs: results, empty: results.length === 0 };
          }
        };
      },
      batch() {
        const operations: Array<() => Promise<void>> = [];
        return {
          set(docRef: any, data: any, options?: { merge?: boolean }) {
            operations.push(async () => docRef.set(data, options));
            return this;
          },
          delete(docRef: any) {
            operations.push(async () => docRef.delete());
            return this;
          },
          async commit() {
            for (const op of operations) await op();
          }
        };
      },
      async runTransaction(cb: (tx: any) => Promise<any>) {
        const tx = {
          async get(docRef: any) {
            return await docRef.get();
          },
          set(docRef: any, data: any, options?: { merge?: boolean }) {
            docRef.set(data, options);
          },
          delete(docRef: any) {
            docRef.delete();
          }
        };
        return await cb(tx);
      }
    };
    return mock;
  }

  function makeGame(overrides: Partial<GameRecord> = {}): GameRecord {
    return {
      gameId: overrides.gameId || 'GAME-S34-01',
      opponent: 'Georgia Tech',
      season: '2026',
      date: '2026-09-05',
      location: 'Home',
      targetTeam: 'Georgia Tech',
      targetUnit: 'DEFENSE',
      totalClips: 10,
      mappedClips: 10,
      totalSnaps: 1,
      validatedSnaps: 1,
      pendingQCSnaps: 0,
      failedSnaps: 0,
      recordVersion: 1,
      deletionStatus: 'ACTIVE',
      createdAt: '2026-09-05T12:00:00.000Z',
      ...overrides
    };
  }

  function makeSnap(overrides: Partial<SnapMaster> = {}): SnapMaster {
    const base = createUnanalyzedSnap({
      snapId: overrides.snapId || 'SNAP-S34-01',
      gameId: overrides.gameId || 'GAME-S34-01',
      ownerId: overrides.ownerId || COACH_ALICE,
      clipFile: 'clip_01.mp4',
      opponent: 'Georgia Tech',
      targetUnit: 'DEFENSE',
      clipStartSeconds: 1.0,
      snapMomentSeconds: 4.5,
      clipEndSeconds: 9.0
    });
    return {
      ...base,
      coverage: 'COVER 3 SKY',
      front: 'OVER',
      qcStatus: 'VALIDATED',
      auditVerified: true,
      useInAnalytics: 'YES',
      analyticsWeight: 1.0,
      evidenceVersion: 1,
      recordVersion: 1,
      aiAnalysisStatus: 'AI_READY',
      ...overrides
    };
  }

  beforeEach(() => {
    mockDb = createMockFirestore();
    FirestoreRepository.setMockDbForTesting(mockDb);

    mockStorage = new MockGcsStorageProvider();
    HybridStorageService.setMockProviderForTesting(mockStorage);
  });

  afterEach(() => {
    FirestoreRepository.setMockDbForTesting(null);
    HybridStorageService.setMockProviderForTesting(null);
    delete process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED;
  });

  // =========================================================================
  // 1. TEMPORAL LINEAGE TRANSITIONS & CONCURRENCY
  // =========================================================================
  describe('1. Temporal Lineage Transitions & Concurrency', () => {
    it('advances evidenceVersion exactly once and writes archive & outbox on timeline edit', async () => {
      const game = makeGame();
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap();
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      const outcome = await FirestoreRepository.changeSnapTemporalWindow(COACH_ALICE, {
        actorUid: COACH_ALICE,
        snapId: snap.snapId,
        expectedRecordVersion: 1,
        idempotencyKey: 'idemp_key_step_01',
        reason: 'Adjusted T=0 snap moment closer to center ball movement',
        updates: { snapMomentSeconds: 4.8 }
      });

      assert.equal(outcome.status, 'UPDATED');
      assert.equal(outcome.snap.evidenceVersion, 2);
      assert.equal(outcome.snap.recordVersion, 2);
      assert.equal(outcome.snap.snapMomentSeconds, 4.8);
      assert.equal(outcome.snap.qcStatus, 'REVIEW_REQUIRED');
      assert.equal(outcome.snap.auditVerified, false);
      assert.equal(outcome.snap.tacticalFields.coverage, 'UNKNOWN');
      assert.equal(outcome.snap.tacticalFields.front, 'UNKNOWN');

      // Verify temporal archive created
      const archives = await FirestoreRepository.getTemporalArchives(COACH_ALICE, snap.snapId);
      assert.equal(archives.length, 1);
      assert.equal(archives[0].priorEvidenceVersion, 1);
      assert.equal(archives[0].previousWindow.snapMomentSeconds, 4.5);
      assert.equal(archives[0].previousTacticalFields.coverage, 'COVER 3 SKY');
      assert.equal(archives[0].actorUid, COACH_ALICE);

      // Verify temporal invalidation event in outbox
      const outbox = await FirestoreRepository.getTemporalOutbox(COACH_ALICE, snap.snapId);
      assert.equal(outbox.length, 1);
      assert.equal(outbox[0].status, 'PENDING');
      assert.equal(outbox[0].fromEvidenceVersion, 1);
      assert.equal(outbox[0].toEvidenceVersion, 2);
      assert.deepEqual(outbox[0].changedFields, ['snapMomentSeconds']);
      assert.ok(outbox[0].domains.includes('COVERAGE'));
      assert.ok(outbox[0].domains.includes('TENDENCIES'));
    });

    it('replays identical temporal request deterministically via idempotency key without extra increments', async () => {
      const game = makeGame();
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap();
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      const req = {
        actorUid: COACH_ALICE,
        snapId: snap.snapId,
        expectedRecordVersion: 1,
        idempotencyKey: 'idemp_replay_001',
        reason: 'Shifted start window for pre-snap motion view',
        updates: { clipStartSeconds: 0.5 }
      };

      const first = await FirestoreRepository.changeSnapTemporalWindow(COACH_ALICE, req);
      assert.equal(first.status, 'UPDATED');
      assert.equal(first.replayed, false);
      assert.equal(first.snap.evidenceVersion, 2);

      // Second identical call
      const second = await FirestoreRepository.changeSnapTemporalWindow(COACH_ALICE, req);
      assert.equal(second.status, 'UPDATED');
      assert.equal(second.replayed, true);
      assert.equal(second.snap.evidenceVersion, 2);
      assert.equal(second.archiveId, first.archiveId);

      const archives = await FirestoreRepository.getTemporalArchives(COACH_ALICE, snap.snapId);
      assert.equal(archives.length, 1, 'Idempotent replay must not append duplicate archive records');
    });

    it('rejects idempotency key reuse with altered payload', async () => {
      const game = makeGame();
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap();
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      await FirestoreRepository.changeSnapTemporalWindow(COACH_ALICE, {
        actorUid: COACH_ALICE,
        snapId: snap.snapId,
        expectedRecordVersion: 1,
        idempotencyKey: 'idemp_conflict_key',
        reason: 'Shifted start window',
        updates: { clipStartSeconds: 0.5 }
      });

      await assert.rejects(
        async () => {
          await FirestoreRepository.changeSnapTemporalWindow(COACH_ALICE, {
            actorUid: COACH_ALICE,
            snapId: snap.snapId,
            expectedRecordVersion: 1,
            idempotencyKey: 'idemp_conflict_key',
            reason: 'Different reason and different payload',
            updates: { clipStartSeconds: 0.2 }
          });
        },
        (err: any) => err instanceof S3TemporalError && err.code === 'IDEMPOTENCY_CONFLICT'
      );
    });

    it('enforces optimistic concurrency: rejects stale expectedRecordVersion with CONCURRENCY_CONFLICT', async () => {
      const game = makeGame();
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap();
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      // First coach updates snap to version 2
      await FirestoreRepository.changeSnapTemporalWindow(COACH_ALICE, {
        actorUid: COACH_ALICE,
        snapId: snap.snapId,
        expectedRecordVersion: 1,
        idempotencyKey: 'coach1_edit_01',
        reason: 'Coach 1 edit',
        updates: { snapMomentSeconds: 4.6 }
      });

      // Second coach attempts mutation using stale version 1
      await assert.rejects(
        async () => {
          await FirestoreRepository.changeSnapTemporalWindow(COACH_ALICE, {
            actorUid: COACH_ALICE,
            snapId: snap.snapId,
            expectedRecordVersion: 1,
            idempotencyKey: 'coach2_edit_01',
            reason: 'Coach 2 concurrent edit',
            updates: { snapMomentSeconds: 4.7 }
          });
        },
        (err: any) => err instanceof S3TemporalError && err.code === 'CONCURRENCY_CONFLICT'
      );
    });
  });

  // =========================================================================
  // 2. FIRESTORE REPOSITORY updateSnap ENFORCEMENT
  // =========================================================================
  describe('2. FirestoreRepository.updateSnap Concurrency & Timeline Contract', () => {
    it('requires expectedRecordVersion for temporal edits in updateSnap (throws 409 CONCURRENCY_CONFLICT)', async () => {
      const game = makeGame();
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap({
        segmentationStatus: 'COACH_CONFIRMED',
        snapMomentSource: 'COACH'
      });
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      await assert.rejects(
        async () => {
          await FirestoreRepository.updateSnap(
            COACH_ALICE,
            snap.snapId,
            { snapMomentSeconds: 5.0 },
            'Timeline shift without version'
          );
        },
        (err: any) => err.httpStatus === 409 && (err.code === 'CONCURRENCY_CONFLICT' || err.code === 'VERSION_REQUIRED')
      );
    });

    it('rejects malformed temporal window (clipStartSeconds > snapMomentSeconds) with 400 INVALID_WINDOW', async () => {
      const game = makeGame();
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap();
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      await assert.rejects(
        async () => {
          await FirestoreRepository.updateSnap(
            COACH_ALICE,
            snap.snapId,
            { clipStartSeconds: 6.0, snapMomentSeconds: 4.0 },
            'Invalid inverted window',
            'Coach Staff',
            { expectedRecordVersion: 1 }
          );
        },
        (err: any) => err.httpStatus === 400 && err.code === 'INVALID_WINDOW'
      );
    });

    it('enforces multi-tenant boundary: Coach Bob cannot alter Coach Alice snap', async () => {
      const game = makeGame();
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap();
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      await assert.rejects(
        async () => {
          await FirestoreRepository.changeSnapTemporalWindow(COACH_BOB, {
            actorUid: COACH_BOB,
            snapId: snap.snapId,
            expectedRecordVersion: 1,
            idempotencyKey: 'bob_malicious_key',
            reason: 'Unauthorized access',
            updates: { snapMomentSeconds: 4.8 }
          });
        },
        (err: any) => err instanceof S3TemporalError && (err.code === 'NOT_FOUND' || err.code === 'UNAUTHORIZED')
      );
    });
  });

  // =========================================================================
  // 3. EVIDENCE READ GATE INTEGRATION & DOWNSTREAM EXCLUSION
  // =========================================================================
  describe('3. Evidence Read Gate Integration & Engine Exclusion', () => {
    it('synchronously excludes REVIEW_REQUIRED and unverified snaps from analytics', () => {
      const validSnap = makeSnap({ snapId: 'S-VALID', qcStatus: 'VALIDATED', auditVerified: true });
      const unverifiedSnap = makeSnap({
        snapId: 'S-TEMP-STALE',
        qcStatus: 'REVIEW_REQUIRED',
        auditVerified: false,
        evidenceVersion: 2
      });

      const input = [validSnap, unverifiedSnap];
      const eligible = filterCurrentVerifiedSnaps(input);

      assert.equal(eligible.length, 1);
      assert.equal(eligible[0].snapId, 'S-VALID');
    });

    it('excludes invalidated snaps from GamePlanEngine recommendations', () => {
      const staleSnap = makeSnap({
        snapId: 'SNAP-INVALIDATED',
        qcStatus: 'REVIEW_REQUIRED',
        auditVerified: false,
        evidenceVersion: 2
      });

      const tendencies: TendencyRecord[] = [
        {
          tendencyId: 'TEND-01',
          opponent: 'Georgia Tech',
          unit: 'DEFENSE',
          primaryDimension: 'coverage',
          primaryValue: 'COVER 3 SKY',
          condition1: 'downBucket',
          condition1Value: '3RD',
          denominatorN: 10,
          numeratorN: 8,
          rate: 0.8,
          baselineN: 50,
          baselineTotal: 100,
          baselineRate: 0.5,
          lift: 1.6,
          score: 85,
          strength: 'STRONG TENDENCY',
          actionable: 'YES',
          evidenceConfidence: 'HIGH',
          repeatable: true,
          contextStable: true,
          qcStatus: 'VALIDATED',
          gamePlanImplication: 'Pass',
          primaryAttack: 'Four Verts',
          counter: 'Sail',
          scoutStatement: 'Heavy Cover 3 on 3rd down'
        }
      ];

      const vulnerabilities: VulnerabilityRecord[] = [
        {
          vulnerabilityId: 'VULN-01',
          opponent: 'Georgia Tech',
          unit: 'DEFENSE',
          vps: 17.5,
          priority: 'PRIMARY GAME PLAN TARGET',
          playerOrStructure: 'Secondary',
          triggerContext: '3rd & Long',
          observedBehavior: 'Cover 3 Sky',
          conflictCreated: 'Deep third overload',
          sampleN: '10',
          frequency1to5: 5,
          confidence1to5: 4,
          inducibility1to5: 4,
          exploitability1to5: 4,
          evidenceBasis: 'OBSERVED_OPPONENT_EVIDENCE',
          inductionMethod: 'Overload safety rotation',
          qcStatus: 'VALIDATED',
          primaryAttack: 'Sail',
          counter: 'Flood',
          expectedDefensiveAnswer: 'Rotate safety',
          supportingSnapIds: [staleSnap.snapId],
          supportingTendencyIds: ['TEND-01']
        }
      ];

      // Stale snap passed to GamePlanEngine
      const plan = GamePlanEngine.generateGamePlan(
        [staleSnap],
        tendencies,
        vulnerabilities,
        'Georgia Tech'
      );

      // Since staleSnap fails isEligibleAuditedSnap, no attack cards should be generated from it
      assert.equal(plan.attackCards.length, 0);
    });
  });

  // =========================================================================
  // 4. HYBRID GCS INTEGRITY GATE (STREAMING SHA-256 & SAFE DELETION)
  // =========================================================================
  describe('4. Hybrid GCS Integrity Gate (Streaming SHA-256 & Safe Deletion)', () => {
    const objectPath = `users/${COACH_ALICE}/games/GAME-S34-01/artifacts/traj_01.json`;

    it('verifies generation-pinned GCS object via chunked streaming SHA-256', async () => {
      const payload = JSON.stringify({ athletes: 22, contract: 'VQC-7.3.4-TRAJECTORY-DRAFT-01' });
      const sha256 = crypto.createHash('sha256').update(payload).digest('hex');

      mockStorage.setMockObject(BUCKET, objectPath, payload, {
        contentType: 'application/json',
        generation: '1001'
      });

      const verified = await HybridStorageService.verifyPinnedObject({
        ownerUid: COACH_ALICE,
        bucket: BUCKET,
        objectPath,
        declaredSha256: sha256,
        expectedGeneration: '1001',
        maxBytes: 10 * 1024 * 1024
      });

      assert.equal(verified.sha256, sha256);
      assert.equal(verified.generation, '1001');
      assert.equal(verified.sizeBytes, Buffer.byteLength(payload));
    });

    it('rejects when generation differs between requested and provider metadata', async () => {
      const payload = 'test data';
      const sha256 = crypto.createHash('sha256').update(payload).digest('hex');

      mockStorage.setMockObject(BUCKET, objectPath, payload, {
        contentType: 'application/json',
        generation: '2002'
      });

      await assert.rejects(
        async () => {
          await HybridStorageService.verifyPinnedObject({
            ownerUid: COACH_ALICE,
            bucket: BUCKET,
            objectPath,
            declaredSha256: sha256,
            expectedGeneration: '1001', // Mismatched generation
            maxBytes: 1024 * 1024
          });
        },
        (err: any) => err instanceof S3GcsSafetyError && err.code === 'GENERATION_CHANGED'
      );
    });

    it('rejects path outside authenticated owner namespace with FORBIDDEN_NAMESPACE', async () => {
      const payload = 'data';
      const sha256 = crypto.createHash('sha256').update(payload).digest('hex');

      await assert.rejects(
        async () => {
          await HybridStorageService.verifyPinnedObject({
            ownerUid: COACH_ALICE,
            bucket: BUCKET,
            objectPath: `users/${COACH_BOB}/secret.json`, // Cross-tenant namespace
            declaredSha256: sha256,
            maxBytes: 1024 * 1024
          });
        },
        (err: any) => err instanceof S3GcsSafetyError && err.code === 'FORBIDDEN_NAMESPACE'
      );
    });

    it('safely disables physical deletion by default', async () => {
      const lockStore = new InMemoryObjectReferenceLockStore();
      mockStorage.setMockObject(BUCKET, objectPath, 'delete-me', { generation: '1001' });

      await assert.rejects(
        async () => {
          await HybridStorageService.deleteGenerationSafely(lockStore, {
            projectId: 'analise-de-videos-vqc-staging',
            ownerUid: COACH_ALICE,
            bucket: BUCKET,
            objectPath,
            expectedGeneration: '1001'
          });
        },
        (err: any) => err instanceof S3GcsSafetyError && err.code === 'DELETE_DISABLED'
      );
    });

    it('blocks physical deletion of GOLD or HOLDOUT preserved objects even with operator token', async () => {
      process.env.VQC_S3_GCS_PHYSICAL_DELETE_ENABLED = 'I_AUTHORIZE_S3_STAGING_GENERATION_DELETE';
      const lockStore = new InMemoryObjectReferenceLockStore();
      const lockKey = crypto.createHash('sha256').update(JSON.stringify([BUCKET, objectPath, '1001'])).digest('hex');
      lockStore.setLease(lockKey, { isGold: true });

      mockStorage.setMockObject(BUCKET, objectPath, 'gold-content', { generation: '1001' });

      await assert.rejects(
        async () => {
          await HybridStorageService.deleteGenerationSafely(lockStore, {
            projectId: 'analise-de-videos-vqc-staging',
            ownerUid: COACH_ALICE,
            bucket: BUCKET,
            objectPath,
            expectedGeneration: '1001',
            operatorConfirmation: 'I_AUTHORIZE_S3_STAGING_GENERATION_DELETE'
          });
        },
        (err: any) => err instanceof S3GcsSafetyError && err.code === 'GOLD_PROTECTED'
      );
    });
  });
});
