import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { S3_SCHEMA_VERSION } from '../server/schemas/s3PersistenceSchemas';
import {
  CreateGameCoachInputSchema,
  UpdateGameCoachInputSchema,
  CreateSnapCoachInputSchema,
  UpdateSnapCoachInputSchema,
  CreateTrajectoryReferenceInputSchema
} from '../server/schemas/mutationDtoSchemas';
import {
  createUnanalyzedSnap,
  type SnapMaster,
  type GameRecord,
  type ClipRecord,
  type TrajectoryReferenceRecord,
  type DeletionPlanRecord,
  type IdempotencyRecord
} from '../server/types/football';

// ---------------- IN-MEMORY TRANSACTIONAL MOCK FIRESTORE ----------------
function createMockFirestore() {
  const store = new Map<string, Map<string, any>>();

  function getCollection(colName: string): Map<string, any> {
    if (!store.has(colName)) store.set(colName, new Map());
    return store.get(colName)!;
  }

  const mockDb: any = {
    _store: store,
    collection(colName: string) {
      const col = getCollection(colName);

      return {
        doc(docId: string) {
          const docRef: any = {
            id: docId,
            collectionName: colName,
            async get() {
              const data = col.get(docId);
              return {
                id: docId,
                exists: data !== undefined,
                data: () => (data ? JSON.parse(JSON.stringify(data)) : undefined)
              };
            },
            async set(data: any, options?: { merge?: boolean }) {
              if (options?.merge && col.has(docId)) {
                const existing = col.get(docId);
                col.set(docId, JSON.parse(JSON.stringify({ ...existing, ...data })));
              } else {
                col.set(docId, JSON.parse(JSON.stringify(data)));
              }
            },
            async update(data: any) {
              const existing = col.get(docId) || {};
              col.set(docId, JSON.parse(JSON.stringify({ ...existing, ...data })));
            },
            async delete() {
              col.delete(docId);
            }
          };
          return docRef;
        },
        where(field: string, op: string, value: any) {
          const filters: Array<{ field: string; val: any }> = [{ field, val: value }];
          const queryObj = {
            where(nextField: string, nextOp: string, nextVal: any) {
              filters.push({ field: nextField, val: nextVal });
              return queryObj;
            },
            async get() {
              const results: any[] = [];
              for (const [id, item] of col.entries()) {
                const matches = filters.every((f) => item[f.field] === f.val);
                if (matches) {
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
      const operations: Array<() => void> = [];
      return {
        set(docRef: any, data: any, options?: { merge?: boolean }) {
          operations.push(() => {
            const col = getCollection(docRef.collectionName || 'unknown');
            if (options?.merge && col.has(docRef.id)) {
              col.set(docRef.id, { ...col.get(docRef.id), ...data });
            } else {
              col.set(docRef.id, JSON.parse(JSON.stringify(data)));
            }
          });
          return this;
        },
        delete(docRef: any) {
          operations.push(() => {
            if (docRef.delete) docRef.delete();
          });
          return this;
        },
        async commit() {
          for (const op of operations) op();
        }
      };
    },
    async runTransaction(fn: (tx: any) => Promise<any>) {
      const tx = {
        async get(docRef: any) {
          return docRef.get();
        },
        set(docRef: any, data: any, options?: { merge?: boolean }) {
          return docRef.set(data, options);
        },
        update(docRef: any, data: any) {
          return docRef.set(data, { merge: true });
        },
        delete(docRef: any) {
          return docRef.delete();
        }
      };
      return fn(tx);
    }
  };

  return mockDb;
}

// ---------------- TEST SUITE ----------------
describe('VQC 7.3 — S3.2 Transactional Persistence & Safe Cascade', () => {
  let mockDb: any;
  const COACH_ALICE = 'coach_alice_uid_1001';
  const COACH_BOB = 'coach_bob_uid_2002';

  function makeGame(overrides: Partial<GameRecord> = {}): GameRecord {
    return {
      gameId: overrides.gameId || 'GAME-S32-01',
      ownerId: overrides.ownerId || COACH_ALICE,
      teamId: overrides.teamId || 'team_alice',
      opponent: overrides.opponent || 'Navy',
      date: overrides.date || '2026-10-15',
      season: overrides.season || '2026',
      location: overrides.location || 'Annapolis',
      targetTeam: overrides.targetTeam || 'Navy',
      targetUnit: overrides.targetUnit || 'DEFENSE',
      totalClips: overrides.totalClips || 0,
      totalSnaps: overrides.totalSnaps || 0,
      auditedSnaps: overrides.auditedSnaps || 0,
      validatedSnaps: overrides.validatedSnaps || 0,
      pendingQCSnaps: overrides.pendingQCSnaps || 0,
      recordVersion: overrides.recordVersion || 1,
      deletionStatus: overrides.deletionStatus || 'ACTIVE',
      createdAt: overrides.createdAt || '2026-10-22T20:00:00.000Z',
      ...overrides
    };
  }

  function makeSnap(overrides: Partial<SnapMaster> = {}): SnapMaster {
    const base = createUnanalyzedSnap({
      snapId: overrides.snapId || 'SNAP-S32-01',
      gameId: overrides.gameId || 'GAME-S32-01',
      ownerId: overrides.ownerId || COACH_ALICE,
      clipFile: 'clip_01.mp4',
      opponent: 'Navy',
      targetUnit: 'DEFENSE',
      clipStartSeconds: 0,
      snapMomentSeconds: 3.0,
      clipEndSeconds: 10.0
    });
    return { ...base, ...overrides };
  }

  beforeEach(() => {
    mockDb = createMockFirestore();
    FirestoreRepository.setMockDbForTesting(mockDb);
  });

  afterEach(() => {
    FirestoreRepository.setMockDbForTesting(null);
  });

  // ---------------- 1. S3.1 COMPATIBILITY & HARNESS AUDIT ----------------
  describe('1. S3.1 Compatibility and Environment Audit', () => {
    it('strictly forbids setMockDbForTesting when NODE_ENV is production', () => {
      const oldEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        assert.throws(
          () => {
            FirestoreRepository.setMockDbForTesting(mockDb);
          },
          /FATAL: setMockDbForTesting is strictly forbidden in production/
        );
      } finally {
        process.env.NODE_ENV = oldEnv;
      }
    });

    it('requires targetUnit in game creation DTO schema', () => {
      // Valid with targetUnit
      const valid = CreateGameCoachInputSchema.safeParse({
        opponent: 'Army',
        date: '2026-10-20',
        targetUnit: 'DEFENSE'
      });
      assert.equal(valid.success, true);

      // Fails when targetUnit is missing
      const invalid = CreateGameCoachInputSchema.safeParse({
        opponent: 'Army',
        date: '2026-10-20'
      });
      assert.equal(invalid.success, false);
    });

    it('preserves legacy documents without silently mutating or injecting ownerId', async () => {
      // Seed a legacy game with NO ownerId directly in database
      const legacyGame = {
        gameId: 'GAME-LEGACY-01',
        opponent: 'Air Force',
        date: '2025-11-01',
        targetTeam: 'Air Force',
        targetUnit: 'OFFENSE'
      };
      await mockDb.collection('games').doc('GAME-LEGACY-01').set(legacyGame);

      // Read as COACH_ALICE
      const retrieved = await FirestoreRepository.getGameById(COACH_ALICE, 'GAME-LEGACY-01');
      assert.ok(retrieved);
      assert.equal(retrieved.gameId, 'GAME-LEGACY-01');
      assert.equal(retrieved.ownerId, undefined, 'Must not inject or claim ownerId on legacy doc');

      // Verify DB was NOT mutated
      const inDb = await mockDb.collection('games').doc('GAME-LEGACY-01').get();
      assert.equal(inDb.data().ownerId, undefined, 'Firestore record must remain untouched');
    });

    it('strictly enforces canUseInTacticalAnalysis: false on uncertified trajectory references', async () => {
      const trajRef: TrajectoryReferenceRecord = {
        trajectoryRefId: 'TRAJ-UNCERT-01',
        snapId: 'SNAP-S32-01',
        gameId: 'GAME-S32-01',
        ownerId: COACH_ALICE,
        teamId: 'team_alice',
        contractVersion: 'VQC-7.3.4-TRAJECTORY-DRAFT-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-UNCERT-01',
        storageBucket: 'analise-de-videos-vqc-staging',
        storageObjectPath: `users/${COACH_ALICE}/games/GAME-S32-01/snaps/SNAP-S32-01/trajectories/draft.json`,
        gcsUri: `gs://analise-de-videos-vqc-staging/users/${COACH_ALICE}/games/GAME-S32-01/snaps/SNAP-S32-01/trajectories/draft.json`,
        payloadSha256: 'e'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'DRAFT',
        canUseInTacticalAnalysis: false,
        schemaVersion: S3_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const created = await FirestoreRepository.createTrajectoryReference(COACH_ALICE, trajRef);
      assert.equal(created.canUseInTacticalAnalysis, false);

      const inDb = await FirestoreRepository.getTrajectoryReferenceById(COACH_ALICE, 'TRAJ-UNCERT-01');
      assert.ok(inDb);
      assert.equal(inDb.canUseInTacticalAnalysis, false);
    });

    it('confirms that accepting GOLD/DRAFT trajectory references does not auto-validate snap tactical content', async () => {
      // Create a game and snap for Alice
      const game = makeGame({ gameId: 'GAME-GOLD-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap({ snapId: 'SNAP-GOLD-01', gameId: 'GAME-GOLD-01' });
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      // Attach GOLD trajectory reference
      const goldRef: TrajectoryReferenceRecord = {
        trajectoryRefId: 'TRAJ-GOLD-01',
        snapId: 'SNAP-GOLD-01',
        gameId: 'GAME-GOLD-01',
        ownerId: COACH_ALICE,
        teamId: 'team_alice',
        contractVersion: 'VQC-7.3.4-TRAJECTORY-GOLD-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-GOLD-01',
        storageBucket: 'analise-de-videos-vqc-staging',
        storageObjectPath: `users/${COACH_ALICE}/games/GAME-GOLD-01/snaps/SNAP-GOLD-01/trajectories/gold.json`,
        gcsUri: `gs://analise-de-videos-vqc-staging/users/${COACH_ALICE}/games/GAME-GOLD-01/snaps/SNAP-GOLD-01/trajectories/gold.json`,
        payloadSha256: 'f'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'HUMAN_CONFIRMED',
        canUseInTacticalAnalysis: false,
        schemaVersion: S3_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await FirestoreRepository.createTrajectoryReference(COACH_ALICE, goldRef);

      // Verify parent snap has NOT been automatically marked as auditVerified or CONFIRMED
      const updatedSnap = await FirestoreRepository.getSnapById(COACH_ALICE, 'SNAP-GOLD-01');
      assert.ok(updatedSnap);
      assert.notEqual(updatedSnap.auditVerified, true, 'GOLD reference must not auto-verify snap');
      assert.notEqual(updatedSnap.qcStatus, 'VALIDATED');
      assert.equal(updatedSnap.finalConfidence, 'UNKNOWN');
    });
  });

  // ---------------- 2. TRANSACTIONAL PERSISTENCE & AUTHORIZATION ----------------
  describe('2. Transactional Persistence & Strict Tenant Boundaries', () => {
    it('creates game in a transaction with recordVersion 1 and ACTIVE deletionStatus', async () => {
      const game = makeGame({ gameId: 'GAME-TX-01' });
      const created = await FirestoreRepository.createGame(COACH_ALICE, game);

      assert.equal(created.gameId, 'GAME-TX-01');
      assert.equal(created.ownerId, COACH_ALICE);
      assert.equal(created.recordVersion, 1);
      assert.equal(created.deletionStatus, 'ACTIVE');
    });

    it('rejects cross-tenant document ID collision with 403', async () => {
      const aliceGame = makeGame({ gameId: 'GAME-SHARED-ID-01', ownerId: COACH_ALICE });
      await FirestoreRepository.createGame(COACH_ALICE, aliceGame);

      // Bob tries to overwrite the same document ID
      const bobGame = makeGame({ gameId: 'GAME-SHARED-ID-01', ownerId: COACH_BOB });
      await assert.rejects(
        async () => {
          await FirestoreRepository.createGame(COACH_BOB, bobGame);
        },
        (err: any) => err.httpStatus === 403
      );
    });

    it('rejects snap creation when parent game does not exist (404)', async () => {
      const snap = makeSnap({ snapId: 'SNAP-ORPHAN-01', gameId: 'GAME-NONEXISTENT' });
      await assert.rejects(
        async () => {
          await FirestoreRepository.createSnap(COACH_ALICE, snap);
        },
        (err: any) => err.httpStatus === 404
      );
    });

    it('rejects snap creation when parent game belongs to another coach (404/403 fails closed)', async () => {
      const aliceGame = makeGame({ gameId: 'GAME-ALICE-SECRET', ownerId: COACH_ALICE });
      await FirestoreRepository.createGame(COACH_ALICE, aliceGame);

      // Bob tries to create a snap referencing Alice's game
      const bobSnap = makeSnap({
        snapId: 'SNAP-BOB-CROSS',
        gameId: 'GAME-ALICE-SECRET',
        ownerId: COACH_BOB
      });
      await assert.rejects(
        async () => {
          await FirestoreRepository.createSnap(COACH_BOB, bobSnap);
        },
        (err: any) => err.httpStatus === 404
      );
    });
  });

  // ---------------- 3. IDEMPOTENCY ----------------
  describe('3. Idempotency Guarantees & Replay Safety', () => {
    it('returns previous result on identical game creation replay with same idempotency key', async () => {
      const game = makeGame({ gameId: 'GAME-IDEMP-01' });
      const first = await FirestoreRepository.createGame(COACH_ALICE, game, {
        idempotencyKey: 'idemp-game-key-01'
      });

      // Retransmit identical creation
      const second = await FirestoreRepository.createGame(COACH_ALICE, game, {
        idempotencyKey: 'idemp-game-key-01'
      });

      assert.deepEqual(first, second);
    });

    it('rejects reusing the same idempotency key with a different payload with 409', async () => {
      const game1 = makeGame({ gameId: 'GAME-IDEMP-02', opponent: 'Navy' });
      await FirestoreRepository.createGame(COACH_ALICE, game1, {
        idempotencyKey: 'idemp-shared-key'
      });

      // Same key, different payload (opponent: 'Army')
      const game2 = makeGame({ gameId: 'GAME-IDEMP-02', opponent: 'Army' });
      await assert.rejects(
        async () => {
          await FirestoreRepository.createGame(COACH_ALICE, game2, {
            idempotencyKey: 'idemp-shared-key'
          });
        },
        (err: any) => err.httpStatus === 409 && err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH'
      );
    });

    it('replays identical snap creation without double-incrementing game counters', async () => {
      const game = makeGame({ gameId: 'GAME-IDEMP-SNAP' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const snap = makeSnap({ snapId: 'SNAP-IDEMP-01', gameId: 'GAME-IDEMP-SNAP' });
      const created1 = await FirestoreRepository.createSnap(COACH_ALICE, snap, {
        idempotencyKey: 'idemp-snap-key-01'
      });
      assert.equal(created1.snapId, 'SNAP-IDEMP-01');

      // Verify game counters after first creation
      let gameInDb = await FirestoreRepository.getGameById(COACH_ALICE, 'GAME-IDEMP-SNAP');
      assert.equal(gameInDb?.totalSnaps, 1);
      assert.equal(gameInDb?.pendingQCSnaps, 1);

      // Replay identical snap creation
      const created2 = await FirestoreRepository.createSnap(COACH_ALICE, snap, {
        idempotencyKey: 'idemp-snap-key-01'
      });
      assert.equal(created1.snapId, created2.snapId);
      assert.deepEqual(JSON.parse(JSON.stringify(created1)), created2);

      // Counter must NOT be double-incremented
      gameInDb = await FirestoreRepository.getGameById(COACH_ALICE, 'GAME-IDEMP-SNAP');
      assert.equal(gameInDb?.totalSnaps, 1, 'Counter must not double increment on replay');
      assert.equal(gameInDb?.pendingQCSnaps, 1);
    });

    it('ensures duplicate upload finalization (ensureInitialSnapForClip) is strictly idempotent', async () => {
      const game = makeGame({ gameId: 'GAME-CLIP-IDEMP' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const clip: ClipRecord = {
        clipId: 'CLIP-DUPLICATE-01',
        gameId: 'GAME-CLIP-IDEMP',
        ownerId: COACH_ALICE,
        filename: 'play1.mp4',
        originalFilename: 'play1.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1048576,
        storageBucket: 'analise-de-videos-vqc-staging',
        storageObjectPath: `users/${COACH_ALICE}/games/GAME-CLIP-IDEMP/clips/CLIP-DUPLICATE-01/play1.mp4`,
        gcsUri: `gs://analise-de-videos-vqc-staging/users/${COACH_ALICE}/games/GAME-CLIP-IDEMP/clips/CLIP-DUPLICATE-01/play1.mp4`,
        uploadStatus: 'UPLOADED',
        analysisStatus: 'NOT_STARTED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await FirestoreRepository.createClip(COACH_ALICE, clip);

      // First call
      const res1 = await FirestoreRepository.ensureInitialSnapForClip({
        ownerId: COACH_ALICE,
        clip,
        opponent: 'Navy',
        targetUnit: 'DEFENSE'
      });
      assert.equal(res1.created, true);

      // Second duplicate call
      const res2 = await FirestoreRepository.ensureInitialSnapForClip({
        ownerId: COACH_ALICE,
        clip,
        opponent: 'Navy',
        targetUnit: 'DEFENSE'
      });
      assert.equal(res2.created, false);
      assert.equal(res2.snap.snapId, res1.snap.snapId);

      // Game counter check: totalSnaps is exactly 1
      const g = await FirestoreRepository.getGameById(COACH_ALICE, 'GAME-CLIP-IDEMP');
      assert.equal(g?.totalSnaps, 1);
    });
  });

  // ---------------- 4. OPTIMISTIC CONCURRENCY CONTROL ----------------
  describe('4. Optimistic Concurrency Control (recordVersion)', () => {
    it('advances recordVersion on successful game and snap updates', async () => {
      const game = makeGame({ gameId: 'GAME-VER-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const snap = makeSnap({ snapId: 'SNAP-VER-01', gameId: 'GAME-VER-01' });
      const createdSnap = await FirestoreRepository.createSnap(COACH_ALICE, snap);
      assert.equal(createdSnap.recordVersion, 1);

      // First update with matching expectedRecordVersion: 1
      const updatedSnap = await FirestoreRepository.updateSnap(
        COACH_ALICE,
        'SNAP-VER-01',
        { down: 3, distance: 7 },
        'Coach edit',
        'Coach Staff',
        { expectedRecordVersion: 1 }
      );
      assert.ok(updatedSnap);
      assert.equal(updatedSnap.recordVersion, 2);

      // Next update with matching expectedRecordVersion: 2
      const updatedSnap2 = await FirestoreRepository.updateSnap(
        COACH_ALICE,
        'SNAP-VER-01',
        { yardLine: 35 },
        'Coach edit',
        'Coach Staff',
        { expectedRecordVersion: 2 }
      );
      assert.ok(updatedSnap2);
      assert.equal(updatedSnap2.recordVersion, 3);
    });

    it('rejects stale concurrent revision with HTTP 409 CONCURRENCY_CONFLICT', async () => {
      const game = makeGame({ gameId: 'GAME-CONCUR-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const snap = makeSnap({ snapId: 'SNAP-CONCUR-01', gameId: 'GAME-CONCUR-01' });
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      // Coach 1 updates the snap, advancing it to version 2
      await FirestoreRepository.updateSnap(
        COACH_ALICE,
        'SNAP-CONCUR-01',
        { playType: 'PASS' },
        'Coach 1 update',
        'Coach 1',
        { expectedRecordVersion: 1 }
      );

      // Coach 2 had read version 1 and tries to submit an update with stale expectedRecordVersion 1
      await assert.rejects(
        async () => {
          await FirestoreRepository.updateSnap(
            COACH_ALICE,
            'SNAP-CONCUR-01',
            { playType: 'RUN' },
            'Coach 2 update',
            'Coach 2',
            { expectedRecordVersion: 1 }
          );
        },
        (err: any) => err.httpStatus === 409 && err.code === 'CONCURRENCY_CONFLICT'
      );

      // Verify the record was NOT overwritten by Coach 2
      const current = await FirestoreRepository.getSnapById(COACH_ALICE, 'SNAP-CONCUR-01');
      assert.equal(current?.playType, 'PASS', 'Stale edit must never overwrite existing revision');
      assert.equal(current?.recordVersion, 2);
    });
  });

  // ---------------- 5. GAME COUNTERS CONSISTENCY ----------------
  describe('5. Game Counter Consistency & Atomic Updates', () => {
    it('atomically maintains status counters during snap reclassifications', async () => {
      const game = makeGame({ gameId: 'GAME-COUNTERS-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const snap = makeSnap({ snapId: 'SNAP-RECLASS-01', gameId: 'GAME-COUNTERS-01' });
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      let g = await FirestoreRepository.getGameById(COACH_ALICE, 'GAME-COUNTERS-01');
      assert.equal(g?.totalSnaps, 1);
      assert.equal(g?.pendingQCSnaps, 1);
      assert.equal(g?.validatedSnaps, 0);

      // Reclassify snap to VALIDATED
      await FirestoreRepository.updateSnap(
        COACH_ALICE,
        'SNAP-RECLASS-01',
        { qcStatus: 'VALIDATED', finalConfidence: 'CONFIRMED' },
        'Coach QC validation',
        'Head Coach'
      );

      g = await FirestoreRepository.getGameById(COACH_ALICE, 'GAME-COUNTERS-01');
      assert.equal(g?.totalSnaps, 1);
      assert.equal(g?.pendingQCSnaps, 0);
      assert.equal(g?.validatedSnaps, 1);
    });

    it('deterministic recomputation reconciles counts without silently masking errors', async () => {
      const game = makeGame({ gameId: 'GAME-RECON-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      await FirestoreRepository.createSnap(
        COACH_ALICE,
        makeSnap({ snapId: 'SNAP-RC-1', gameId: 'GAME-RECON-01' })
      );
      await FirestoreRepository.createSnap(
        COACH_ALICE,
        makeSnap({ snapId: 'SNAP-RC-2', gameId: 'GAME-RECON-01' })
      );

      // Recompute counters
      const reconciled = await FirestoreRepository.recomputeGameCounts(COACH_ALICE, 'GAME-RECON-01');
      assert.ok(reconciled);
      assert.equal(reconciled.totalSnaps, 2);
      assert.equal(reconciled.pendingQCSnaps, 2);
    });
  });

  // ---------------- 6. SAFE & RECOVERABLE CASCADE DELETION ----------------
  describe('6. Safe & Recoverable Cascade Deletion State Machine', () => {
    it('executes the full lifecycle: ACTIVE -> DELETE_REQUESTED -> DELETING -> DELETED', async () => {
      const game = makeGame({ gameId: 'GAME-CASCADE-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const snap1 = makeSnap({ snapId: 'SNAP-CAS-1', gameId: 'GAME-CASCADE-01' });
      const snap2 = makeSnap({ snapId: 'SNAP-CAS-2', gameId: 'GAME-CASCADE-01' });
      await FirestoreRepository.createSnap(COACH_ALICE, snap1);
      await FirestoreRepository.createSnap(COACH_ALICE, snap2);

      // Step 1: Request deletion
      const { plan, game: requestedGame } = await FirestoreRepository.requestGameDeletion(
        COACH_ALICE,
        'GAME-CASCADE-01'
      );
      assert.equal(requestedGame.deletionStatus, 'DELETE_REQUESTED');
      assert.equal(plan.status, 'DELETE_REQUESTED');
      assert.equal(plan.targetEntities.snapIds.length, 2);

      // Step 2: While DELETE_REQUESTED, new mutations on this game are blocked with 409
      const newSnap = makeSnap({ snapId: 'SNAP-CAS-BLOCKED', gameId: 'GAME-CASCADE-01' });
      await assert.rejects(
        async () => {
          await FirestoreRepository.createSnap(COACH_ALICE, newSnap);
        },
        (err: any) => err.httpStatus === 409 && err.code === 'GAME_IS_DELETING'
      );

      // Step 3: Execute cascade plan
      const completedPlan = await FirestoreRepository.executeCascadeDeletionPlan(COACH_ALICE, plan.planId);
      assert.equal(completedPlan.status, 'DELETED');
      assert.equal(completedPlan.deletedCounts.snaps, 2);
      assert.ok(completedPlan.completedAt);

      // Step 4: Verify game is marked as DELETED and snaps are removed
      const gameAfter = await FirestoreRepository.getGameById(COACH_ALICE, 'GAME-CASCADE-01');
      assert.equal(gameAfter, null, 'Deleted game must not be returned by getGameById');

      const remainingSnaps = await FirestoreRepository.getSnaps(COACH_ALICE, 'GAME-CASCADE-01');
      assert.equal(remainingSnaps.length, 0);
    });

    it('handles partial deletion failure, persists DELETE_PARTIAL, and resumes idempotently', async () => {
      const game = makeGame({ gameId: 'GAME-PARTIAL-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      await FirestoreRepository.createSnap(
        COACH_ALICE,
        makeSnap({ snapId: 'SNAP-P-1', gameId: 'GAME-PARTIAL-01' })
      );
      await FirestoreRepository.createSnap(
        COACH_ALICE,
        makeSnap({ snapId: 'SNAP-P-2', gameId: 'GAME-PARTIAL-01' })
      );
      await FirestoreRepository.createSnap(
        COACH_ALICE,
        makeSnap({ snapId: 'SNAP-P-3', gameId: 'GAME-PARTIAL-01' })
      );

      const { plan } = await FirestoreRepository.requestGameDeletion(COACH_ALICE, 'GAME-PARTIAL-01');

      // Execute cascade plan with simulated failure after 1 entity
      const partialPlan = await FirestoreRepository.executeCascadeDeletionPlan(
        COACH_ALICE,
        plan.planId,
        { simulateFailureAtCount: 1 }
      );

      assert.equal(partialPlan.status, 'DELETE_PARTIAL');
      assert.equal(partialPlan.deletedCounts.snaps, 1);
      assert.equal(partialPlan.failedEntities.length, 2);

      // Verify plan state in Firestore
      const savedPlan = await FirestoreRepository.getDeletionPlan(COACH_ALICE, 'GAME-PARTIAL-01');
      assert.equal(savedPlan?.status, 'DELETE_PARTIAL');

      // Now resume deletion
      const resumedPlan = await FirestoreRepository.resumeGameDeletion(COACH_ALICE, 'GAME-PARTIAL-01');
      assert.equal(resumedPlan.status, 'DELETED');
      assert.equal(resumedPlan.deletedCounts.snaps, 3);
      assert.equal(resumedPlan.failedEntities.length, 0);
    });

    it('strictly preserves GOLD/HOLDOUT trajectory references and never includes them in deletion plans', async () => {
      const game = makeGame({ gameId: 'GAME-PRESERVE-GOLD' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const snap = makeSnap({ snapId: 'SNAP-PRESERVE-01', gameId: 'GAME-PRESERVE-GOLD' });
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      // Create GOLD trajectory reference
      const goldRef: TrajectoryReferenceRecord = {
        trajectoryRefId: 'TRAJ-GOLD-PRESERVED',
        snapId: 'SNAP-PRESERVE-01',
        gameId: 'GAME-PRESERVE-GOLD',
        ownerId: COACH_ALICE,
        teamId: 'team_alice',
        contractVersion: 'VQC-7.3.4-TRAJECTORY-GOLD-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-GOLD-P',
        storageBucket: 'analise-de-videos-vqc-staging',
        storageObjectPath: `users/${COACH_ALICE}/games/GAME-PRESERVE-GOLD/snaps/SNAP-PRESERVE-01/trajectories/gold.json`,
        gcsUri: `gs://analise-de-videos-vqc-staging/users/${COACH_ALICE}/games/GAME-PRESERVE-GOLD/snaps/SNAP-PRESERVE-01/trajectories/gold.json`,
        payloadSha256: '9'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'HUMAN_CONFIRMED',
        canUseInTacticalAnalysis: false,
        schemaVersion: S3_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await FirestoreRepository.createTrajectoryReference(COACH_ALICE, goldRef);

      // Request cascade deletion
      const { plan } = await FirestoreRepository.requestGameDeletion(COACH_ALICE, 'GAME-PRESERVE-GOLD');

      // Assert GOLD reference is NOT targeted in the deletion plan
      assert.equal(
        plan.targetEntities.trajectoryRefIds.includes('TRAJ-GOLD-PRESERVED'),
        false,
        'GOLD trajectory references must never be included in deletion plans'
      );

      // Execute cascade deletion
      await FirestoreRepository.executeCascadeDeletionPlan(COACH_ALICE, plan.planId);

      // Confirm GOLD trajectory record still exists in database
      const goldAfter = await FirestoreRepository.getTrajectoryReferenceById(
        COACH_ALICE,
        'TRAJ-GOLD-PRESERVED'
      );
      assert.ok(goldAfter, 'GOLD reference must be preserved after cascade deletion');
    });

    it('blocks Bob from deleting Alice game with 403 / 404', async () => {
      const aliceGame = makeGame({ gameId: 'GAME-ALICE-PRIVATE', ownerId: COACH_ALICE });
      await FirestoreRepository.createGame(COACH_ALICE, aliceGame);

      await assert.rejects(
        async () => {
          await FirestoreRepository.requestGameDeletion(COACH_BOB, 'GAME-ALICE-PRIVATE');
        },
        (err: any) => err.httpStatus === 403
      );
    });
  });
});
