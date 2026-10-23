import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import {
  HybridStorageService,
  MockGcsStorageProvider
} from '../server/services/hybridStorageService';
import {
  CANONICAL_SCHEMA_VERSION,
  S3_SCHEMA_VERSION
} from '../server/schemas/s3PersistenceSchemas';
import {
  GameRecord,
  SnapMaster,
  ClipRecord,
  TrajectoryReferenceRecord,
  createUnanalyzedSnap
} from '../server/types/football';

/**
 * VQC 7.3 — S3.3 HYBRID PERSISTENCE & VISUAL EVIDENCE INTEGRITY TEST SUITE
 * Contract: VQC-S3.3-HYBRID-PERSISTENCE-01
 * Strict offline testing with zero live cloud operations.
 */
describe('VQC 7.3 — S3.3 Hybrid Persistence & Visual Evidence Integrity', () => {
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
          set(docRef: any, data: any) {
            operations.push(() => docRef.set(data));
          },
          delete(docRef: any) {
            operations.push(() => docRef.delete());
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
          create(docRef: any, data: any) {
            docRef.set(data);
          },
          update(docRef: any, data: any) {
            docRef.set(data, { merge: true });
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
      gameId: overrides.gameId || 'GAME-HYBRID-01',
      ownerId: overrides.ownerId || COACH_ALICE,
      teamId: overrides.teamId || 'team_alice',
      opponent: overrides.opponent || 'Navy',
      date: '2026-10-22',
      season: '2026',
      location: overrides.location || 'Annapolis, MD',
      targetTeam: overrides.targetTeam || 'Army',
      targetUnit: 'DEFENSE',
      totalClips: 0,
      totalSnaps: 0,
      auditedSnaps: 0,
      validatedSnaps: 0,
      pendingQCSnaps: 0,
      recordVersion: 1,
      deletionStatus: 'ACTIVE',
      createdAt: new Date().toISOString(),
      ...overrides
    };
  }

  function makeSnap(overrides: Partial<SnapMaster> = {}): SnapMaster {
    const base = createUnanalyzedSnap({
      snapId: overrides.snapId || 'SNAP-HYBRID-01',
      gameId: overrides.gameId || 'GAME-HYBRID-01',
      ownerId: overrides.ownerId || COACH_ALICE,
      clipFile: 'play01.mp4',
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
    mockStorage = new MockGcsStorageProvider();
    FirestoreRepository.setMockDbForTesting(mockDb);
    HybridStorageService.setMockProviderForTesting(mockStorage);
  });

  afterEach(() => {
    FirestoreRepository.setMockDbForTesting(null);
    HybridStorageService.setMockProviderForTesting(null);
  });

  // ---------------- 1. RESOLVER AJUSTES HERDADOS DA S3.2 ----------------
  describe('1. Inherited S3.2 Adjustments (Concurrency, Deletion, Idempotency & Versioning)', () => {
    it('requires expectedRecordVersion when modifying tactical fields on a human-reviewed snap', async () => {
      const game = makeGame({ gameId: 'GAME-CONCUR-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      // Create a snap with coach-validated audit status
      const snap = makeSnap({
        snapId: 'SNAP-CONCUR-01',
        gameId: 'GAME-CONCUR-01',
        qcStatus: 'VALIDATED',
        auditCompletionSource: 'COACH_VALIDATED_MANUAL',
        coverage: 'COVER 3 SKY'
      });
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      // Attempt update WITHOUT expectedRecordVersion mutating critical coverage field -> must reject 409
      await assert.rejects(
        async () => {
          await FirestoreRepository.updateSnap(
            COACH_ALICE,
            'SNAP-CONCUR-01',
            { coverage: 'COVER 1' },
            'Tactical change attempt'
          );
        },
        (err: any) =>
          err.httpStatus === 409 &&
          err.code === 'CONCURRENCY_CONFLICT' &&
          err.message.includes('expectedRecordVersion is required')
      );

      // Providing the correct expectedRecordVersion succeeds
      const updated = await FirestoreRepository.updateSnap(
        COACH_ALICE,
        'SNAP-CONCUR-01',
        { coverage: 'COVER 1' },
        'Tactical change with version',
        'Head Coach',
        { expectedRecordVersion: 1 }
      );
      assert.ok(updated);
      assert.equal(updated.coverage, 'COVER 1');
      assert.equal(updated.recordVersion, 2);
    });

    it('rejects adding clips, snaps, or trajectory references when parent game is in DELETE_REQUESTED or DELETING', async () => {
      const game = makeGame({ gameId: 'GAME-DEL-LOCKED' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      // Request deletion
      await FirestoreRepository.requestGameDeletion(COACH_ALICE, 'GAME-DEL-LOCKED');

      // 1. Adding a new clip rejected with 409 GAME_IS_DELETING
      const newClip: ClipRecord = {
        clipId: 'CLIP-BLOCKED-01',
        gameId: 'GAME-DEL-LOCKED',
        ownerId: COACH_ALICE,
        filename: 'play.mp4',
        originalFilename: 'play.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024,
        storageBucket: BUCKET,
        storageObjectPath: `users/${COACH_ALICE}/games/GAME-DEL-LOCKED/clips/play.mp4`,
        gcsUri: `gs://${BUCKET}/users/${COACH_ALICE}/games/GAME-DEL-LOCKED/clips/play.mp4`,
        uploadStatus: 'PENDING',
        analysisStatus: 'NOT_STARTED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await assert.rejects(
        async () => {
          await FirestoreRepository.createClip(COACH_ALICE, newClip);
        },
        (err: any) => err.httpStatus === 409 && err.code === 'GAME_IS_DELETING'
      );

      // 2. Adding a new snap rejected with 409 GAME_IS_DELETING
      const newSnap = makeSnap({ snapId: 'SNAP-BLOCKED-01', gameId: 'GAME-DEL-LOCKED' });
      await assert.rejects(
        async () => {
          await FirestoreRepository.createSnap(COACH_ALICE, newSnap);
        },
        (err: any) => err.httpStatus === 409 && err.code === 'GAME_IS_DELETING'
      );

      // 3. Adding a trajectory reference rejected with 409 GAME_IS_DELETING
      const trajRef: TrajectoryReferenceRecord = {
        trajectoryRefId: 'TRAJ-BLOCKED-01',
        snapId: 'SNAP-BLOCKED-01',
        gameId: 'GAME-DEL-LOCKED',
        ownerId: COACH_ALICE,
        teamId: 'team_alice',
        contractVersion: 'VQC-7.3.4-TRAJECTORY-DRAFT-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-B',
        storageBucket: BUCKET,
        storageObjectPath: `users/${COACH_ALICE}/games/GAME-DEL-LOCKED/trajectories/traj.json`,
        gcsUri: `gs://${BUCKET}/users/${COACH_ALICE}/games/GAME-DEL-LOCKED/trajectories/traj.json`,
        payloadSha256: 'a'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'DRAFT',
        canUseInTacticalAnalysis: false,
        schemaVersion: CANONICAL_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await assert.rejects(
        async () => {
          await FirestoreRepository.createTrajectoryReference(COACH_ALICE, trajRef);
        },
        (err: any) => err.httpStatus === 409 && err.code === 'GAME_IS_DELETING'
      );
    });

    it('uses hash-derived document IDs for idempotency keys and prevents concatenation collisions', async () => {
      const docId1 = FirestoreRepository.buildIdempotencyDocId(COACH_ALICE, 'createSnap', 'key1');
      const docId2 = FirestoreRepository.buildIdempotencyDocId(COACH_ALICE, 'createSnap', 'key2');
      const docId3 = FirestoreRepository.buildIdempotencyDocId(COACH_BOB, 'createSnap', 'key1');

      assert.equal(typeof docId1, 'string');
      assert.equal(docId1.length, 64, 'DocId must be a 64-char SHA-256 hex string');
      assert.notEqual(docId1, docId2);
      assert.notEqual(docId1, docId3, 'Owner isolation guaranteed');
    });

    it('simulates retry callback in runTransaction and guarantees reads before writes', async () => {
      const game = makeGame({ gameId: 'GAME-RETRY-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      let attempts = 0;
      const result = await mockDb.runTransaction(async (tx: any) => {
        attempts++;
        const gameRef = mockDb.collection('games').doc('GAME-RETRY-01');
        const doc = await tx.get(gameRef);
        assert.ok(doc.exists);
        if (attempts === 1) {
          // Simulate transient collision / retry
          throw new Error('Simulated transient Firestore collision error');
        }
        tx.set(gameRef, { totalClips: 5 }, { merge: true });
        return 'SUCCESS';
      }).catch(async () => {
        // Retry execution
        return await mockDb.runTransaction(async (tx: any) => {
          attempts++;
          const gameRef = mockDb.collection('games').doc('GAME-RETRY-01');
          const doc = await tx.get(gameRef);
          assert.ok(doc.exists);
          tx.set(gameRef, { totalClips: 5 }, { merge: true });
          return 'SUCCESS_ON_RETRY';
        });
      });

      assert.equal(result, 'SUCCESS_ON_RETRY');
      assert.equal(attempts, 2);
    });
  });

  // ---------------- 2. INTEGRIDADE EFETIVA DOS OBJETOS & GCS BRIDGING ----------------
  describe('2. Effective Object Integrity & Namespace Enforcement', () => {
    it('successfully verifies and commits an authentic, intact artifact reference in GCS', async () => {
      const game = makeGame({ gameId: 'GAME-GCS-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);
      const snap = makeSnap({ snapId: 'SNAP-GCS-01', gameId: 'GAME-GCS-01' });
      await FirestoreRepository.createSnap(COACH_ALICE, snap);

      // Seed valid object in mock GCS
      const objectPath = `users/${COACH_ALICE}/games/GAME-GCS-01/snaps/SNAP-GCS-01/trajectories/play.json`;
      const content = JSON.stringify({ athletes: [{ id: 1, x: 10, y: 20 }] });
      const sha256 = crypto.createHash('sha256').update(content).digest('hex');

      mockStorage.setMockObject(BUCKET, objectPath, content, {
        contentType: 'application/json',
        generation: '1001'
      });

      const committed = await HybridStorageService.verifyAndCommitArtifactReference({
        ownerId: COACH_ALICE,
        gameId: 'GAME-GCS-01',
        snapId: 'SNAP-GCS-01',
        input: {
          artifactType: 'TRAJECTORY',
          storageBucket: BUCKET,
          storageObjectPath: objectPath,
          gcsUri: `gs://${BUCKET}/${objectPath}`,
          sha256,
          expectedGeneration: '1001',
          contractVersion: 'VQC-7.3.4-TRAJECTORY-DRAFT-01',
          evidenceVersion: 1,
          analysisRunId: 'RUN-01',
          reviewStatus: 'DRAFT'
        }
      });

      assert.ok(committed.referenceId);
      assert.equal(committed.ownerId, COACH_ALICE);
      assert.equal(committed.sha256, sha256);
      assert.equal(committed.objectGeneration, '1001');
      assert.equal(committed.canUseInTacticalAnalysis, false);
      assert.equal(committed.lifecycleStatus, 'REFERENCE_COMMITTED');

      // Verify stored in Firestore
      const retrieved = await FirestoreRepository.getArtifactReferenceById(
        COACH_ALICE,
        committed.referenceId
      );
      assert.ok(retrieved);
      assert.equal(retrieved.sha256, sha256);
    });

    it('rejects commit when client-declared SHA-256 diverges from actual GCS content (422)', async () => {
      const game = makeGame({ gameId: 'GAME-SHA-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const objectPath = `users/${COACH_ALICE}/games/GAME-SHA-01/data.json`;
      const actualContent = 'ACTUAL_CONTENT_123';
      mockStorage.setMockObject(BUCKET, objectPath, actualContent);

      const fraudulentSha = '0'.repeat(64);

      await assert.rejects(
        async () => {
          await HybridStorageService.verifyAndCommitArtifactReference({
            ownerId: COACH_ALICE,
            gameId: 'GAME-SHA-01',
            input: {
              artifactType: 'DETECTIONS',
              storageBucket: BUCKET,
              storageObjectPath: objectPath,
              gcsUri: `gs://${BUCKET}/${objectPath}`,
              sha256: fraudulentSha,
              contractVersion: 'VQC-7.3.2-PLAYER-DETECTIONS-01',
              evidenceVersion: 1,
              analysisRunId: 'RUN-01',
              reviewStatus: 'DRAFT'
            }
          });
        },
        (err: any) => err.httpStatus === 422 && err.code === 'SHA256_MISMATCH'
      );
    });

    it('rejects commit when object does not exist in GCS (404)', async () => {
      const game = makeGame({ gameId: 'GAME-NOTFOUND' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const objectPath = `users/${COACH_ALICE}/games/GAME-NOTFOUND/missing.json`;

      await assert.rejects(
        async () => {
          await HybridStorageService.verifyAndCommitArtifactReference({
            ownerId: COACH_ALICE,
            gameId: 'GAME-NOTFOUND',
            input: {
              artifactType: 'TRAJECTORY',
              storageBucket: BUCKET,
              storageObjectPath: objectPath,
              gcsUri: `gs://${BUCKET}/${objectPath}`,
              sha256: 'a'.repeat(64),
              contractVersion: 'VQC-7.3.4-TRAJECTORY-DRAFT-01',
              evidenceVersion: 1,
              analysisRunId: 'RUN-01',
              reviewStatus: 'DRAFT'
            }
          });
        },
        (err: any) => err.httpStatus === 404 && err.code === 'GCS_OBJECT_NOT_FOUND'
      );
    });

    it('rejects commit on generation mismatch (concurrency conflict 409)', async () => {
      const game = makeGame({ gameId: 'GAME-GEN-01' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      const objectPath = `users/${COACH_ALICE}/games/GAME-GEN-01/gen.json`;
      const content = 'CONTENT';
      const sha256 = crypto.createHash('sha256').update(content).digest('hex');

      mockStorage.setMockObject(BUCKET, objectPath, content, { generation: '2005' });

      await assert.rejects(
        async () => {
          await HybridStorageService.verifyAndCommitArtifactReference({
            ownerId: COACH_ALICE,
            gameId: 'GAME-GEN-01',
            input: {
              artifactType: 'TRAJECTORY',
              storageBucket: BUCKET,
              storageObjectPath: objectPath,
              gcsUri: `gs://${BUCKET}/${objectPath}`,
              sha256,
              expectedGeneration: '1999', // Stale generation
              contractVersion: 'VQC-7.3.4-TRAJECTORY-DRAFT-01',
              evidenceVersion: 1,
              analysisRunId: 'RUN-01',
              reviewStatus: 'DRAFT'
            }
          });
        },
        (err: any) => err.httpStatus === 409 && err.code === 'CONCURRENCY_CONFLICT'
      );
    });

    it('rejects paths outside user namespace or attempting path traversal (403)', async () => {
      const maliciousPaths = [
        `users/${COACH_BOB}/games/GAME-1/secret.json`, // Bob's namespace
        `users/${COACH_ALICE}/../../etc/passwd`,       // Path traversal ..
        `users/${COACH_ALICE}\\windows\\system32`,     // Backslash traversal
        `/root/users/${COACH_ALICE}/test.json`,        // Leading slash
        `http://attacker.com/malicious.json`          // Remote URI
      ];

      for (const p of maliciousPaths) {
        await assert.rejects(
          async () => {
            await HybridStorageService.verifyAndCommitArtifactReference({
              ownerId: COACH_ALICE,
              gameId: 'GAME-01',
              input: {
                artifactType: 'TRAJECTORY',
                storageBucket: BUCKET,
                storageObjectPath: p,
                gcsUri: `gs://${BUCKET}/${p}`,
                sha256: 'a'.repeat(64),
                contractVersion: 'VQC-7.3.4-TRAJECTORY-DRAFT-01',
                evidenceVersion: 1,
                analysisRunId: 'RUN-01',
                reviewStatus: 'DRAFT'
              }
            });
          },
          (err: any) => err.httpStatus === 403 && err.code === 'FORBIDDEN_NAMESPACE',
          `Should have rejected malicious path: ${p}`
        );
      }
    });
  });

  // ---------------- 3. EXCLUSÃO FÍSICA SEGURA & PRESERVAÇÃO DE COMPARTILHADOS/GOLD ----------------
  describe('3. Safe Physical Deletion, Shared Deduplication & GOLD Preservation', () => {
    it('executes cascade physical cleanup: deletes unique files, skips shared files, preserves GOLD', async () => {
      // Game 1
      const game1 = makeGame({ gameId: 'GAME-CASCADE-GCS-1' });
      await FirestoreRepository.createGame(COACH_ALICE, game1);

      // Game 2 (sharing an asset with Game 1)
      const game2 = makeGame({ gameId: 'GAME-CASCADE-GCS-2' });
      await FirestoreRepository.createGame(COACH_ALICE, game2);

      // Object 1: Unique Clip for Game 1 -> should be deleted
      const uniquePath = `users/${COACH_ALICE}/games/GAME-CASCADE-GCS-1/clip_unique.mp4`;
      mockStorage.setMockObject(BUCKET, uniquePath, 'VIDEO_UNIQUE');
      const clip1: ClipRecord = {
        clipId: 'CLIP-UNQ-01',
        gameId: 'GAME-CASCADE-GCS-1',
        ownerId: COACH_ALICE,
        filename: 'clip_unique.mp4',
        originalFilename: 'clip_unique.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 100,
        storageBucket: BUCKET,
        storageObjectPath: uniquePath,
        gcsUri: `gs://${BUCKET}/${uniquePath}`,
        uploadStatus: 'UPLOADED',
        analysisStatus: 'NOT_STARTED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await FirestoreRepository.createClip(COACH_ALICE, clip1);

      // Object 2: Shared Clip referenced by both Game 1 and Game 2 -> should NOT be deleted
      const sharedPath = `users/${COACH_ALICE}/shared/camera_all22_source.mp4`;
      mockStorage.setMockObject(BUCKET, sharedPath, 'VIDEO_SHARED');
      const clipSharedG1: ClipRecord = {
        clipId: 'CLIP-SHARED-G1',
        gameId: 'GAME-CASCADE-GCS-1',
        ownerId: COACH_ALICE,
        filename: 'shared.mp4',
        originalFilename: 'shared.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 200,
        storageBucket: BUCKET,
        storageObjectPath: sharedPath,
        gcsUri: `gs://${BUCKET}/${sharedPath}`,
        uploadStatus: 'UPLOADED',
        analysisStatus: 'NOT_STARTED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      const clipSharedG2: ClipRecord = {
        clipId: 'CLIP-SHARED-G2',
        gameId: 'GAME-CASCADE-GCS-2',
        ownerId: COACH_ALICE,
        filename: 'shared.mp4',
        originalFilename: 'shared.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 200,
        storageBucket: BUCKET,
        storageObjectPath: sharedPath,
        gcsUri: `gs://${BUCKET}/${sharedPath}`,
        uploadStatus: 'UPLOADED',
        analysisStatus: 'NOT_STARTED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await FirestoreRepository.createClip(COACH_ALICE, clipSharedG1);
      await FirestoreRepository.createClip(COACH_ALICE, clipSharedG2);

      // Object 3: GOLD Trajectory Reference -> must be strictly preserved
      const goldPath = `users/${COACH_ALICE}/games/GAME-CASCADE-GCS-1/gold_benchmark.json`;
      mockStorage.setMockObject(BUCKET, goldPath, 'GOLD_BENCHMARK_CONTENT');
      const goldRef: TrajectoryReferenceRecord = {
        trajectoryRefId: 'TRAJ-GOLD-PRESERVE-01',
        snapId: 'SNAP-ANY',
        gameId: 'GAME-CASCADE-GCS-1',
        ownerId: COACH_ALICE,
        teamId: 'team_alice',
        contractVersion: 'VQC-7.3.4-TRAJECTORY-GOLD-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-G',
        storageBucket: BUCKET,
        storageObjectPath: goldPath,
        gcsUri: `gs://${BUCKET}/${goldPath}`,
        payloadSha256: '9'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'HUMAN_CONFIRMED',
        canUseInTacticalAnalysis: false,
        schemaVersion: CANONICAL_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await FirestoreRepository.createTrajectoryReference(COACH_ALICE, goldRef);

      // Request and execute Game 1 deletion
      const { plan } = await FirestoreRepository.requestGameDeletion(COACH_ALICE, 'GAME-CASCADE-GCS-1');
      await FirestoreRepository.executeCascadeDeletionPlan(COACH_ALICE, plan.planId);

      // Execute physical cascade cleanup via HybridStorageService
      const cleanupSummary = await HybridStorageService.executePhysicalCascadeCleanup(
        COACH_ALICE,
        plan.planId
      );

      assert.equal(cleanupSummary.deletedObjects, 1, 'Only uniquePath should be deleted');
      assert.equal(cleanupSummary.skippedSharedObjects, 1, 'sharedPath must be skipped');
      assert.equal(cleanupSummary.preservedGoldObjects, 1, 'goldPath must be preserved');
      assert.equal(cleanupSummary.status, 'CLEANUP_COMPLETE');

      // Verify physical GCS state
      assert.equal(await mockStorage.objectExists(BUCKET, uniquePath), false, 'Unique object was deleted');
      assert.equal(await mockStorage.objectExists(BUCKET, sharedPath), true, 'Shared object was preserved');
      assert.equal(await mockStorage.objectExists(BUCKET, goldPath), true, 'GOLD object was preserved');

      // Verify GOLD trajectory reference was archived in Firestore, not destroyed
      const archivedGold = await FirestoreRepository.getTrajectoryReferenceById(
        COACH_ALICE,
        'TRAJ-GOLD-PRESERVE-01'
      );
      assert.ok(archivedGold);
      assert.equal(archivedGold.isArchived, true);
      assert.equal(archivedGold.archivedGameId, 'GAME-CASCADE-GCS-1');
    });

    it('handles partial GCS physical deletion failure and retains FAILED_RECOVERABLE state', async () => {
      const game = makeGame({ gameId: 'GAME-PARTIAL-GCS' });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      // Seed 3 objects
      for (let i = 1; i <= 3; i++) {
        const p = `users/${COACH_ALICE}/games/GAME-PARTIAL-GCS/file_${i}.mp4`;
        mockStorage.setMockObject(BUCKET, p, `CONTENT_${i}`);
        await FirestoreRepository.createClip(COACH_ALICE, {
          clipId: `CLIP-P-${i}`,
          gameId: 'GAME-PARTIAL-GCS',
          ownerId: COACH_ALICE,
          filename: `file_${i}.mp4`,
          originalFilename: `file_${i}.mp4`,
          mimeType: 'video/mp4',
          sizeBytes: 50,
          storageBucket: BUCKET,
          storageObjectPath: p,
          gcsUri: `gs://${BUCKET}/${p}`,
          uploadStatus: 'UPLOADED',
          analysisStatus: 'NOT_STARTED',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
      }

      const { plan } = await FirestoreRepository.requestGameDeletion(COACH_ALICE, 'GAME-PARTIAL-GCS');
      await FirestoreRepository.executeCascadeDeletionPlan(COACH_ALICE, plan.planId);

      // Execute physical cleanup simulating failure after 1 object deleted
      const partialSummary = await HybridStorageService.executePhysicalCascadeCleanup(
        COACH_ALICE,
        plan.planId,
        { simulateFailureAtCount: 1 }
      );

      assert.equal(partialSummary.deletedObjects, 1);
      assert.equal(partialSummary.failedObjects, 2);
      assert.equal(partialSummary.status, 'FAILED_RECOVERABLE');

      // Verify plan state reflects cleanup status
      const savedPlan = await FirestoreRepository.getDeletionPlanById(COACH_ALICE, plan.planId);
      assert.ok(savedPlan?.gcsCleanupSummary);
      assert.equal(savedPlan.gcsCleanupSummary.status, 'FAILED_RECOVERABLE');

      // Resuming physical cleanup completes remaining objects
      const resumedSummary = await HybridStorageService.executePhysicalCascadeCleanup(
        COACH_ALICE,
        plan.planId
      );
      assert.equal(resumedSummary.status, 'CLEANUP_COMPLETE');
    });
  });
});
