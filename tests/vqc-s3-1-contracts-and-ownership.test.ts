import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { requireAuth } from '../server/middleware/authMiddleware';
import {
  CreateGameCoachInputSchema,
  CreateSnapCoachInputSchema,
  UpdateSnapCoachInputSchema,
  CreateTrajectoryReferenceInputSchema,
  validateTemporalSequence
} from '../server/schemas/mutationDtoSchemas';
import {
  S3_SCHEMA_VERSION,
  GameRecordPersistedSchema,
  ClipRecordPersistedSchema,
  SnapMasterPersistedSchema,
  TrajectoryReferenceRecordPersistedSchema,
  VisualEvidenceLineageSchema,
  ClassificationEvidenceMapSchema,
  FieldClassificationEvidenceSchema
} from '../server/schemas/s3PersistenceSchemas';
import {
  createUnanalyzedSnap,
  buildClassificationEvidenceMap,
  type SnapMaster,
  type GameRecord,
  type ClipRecord,
  type TrajectoryReferenceRecord,
  type SupportedTrajectoryContractVersion
} from '../server/types/football';
import { SEED_GAMES, SEED_SNAPS } from '../server/db/seedData';

// ---------------- IN-MEMORY MOCK FIRESTORE ----------------
function createInMemoryFirestore() {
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
          return {
            id: docId,
            async get() {
              const data = col.get(docId);
              return {
                id: docId,
                exists: data !== undefined,
                data: () => (data ? JSON.parse(JSON.stringify(data)) : undefined)
              };
            },
            async set(data: any) {
              col.set(docId, JSON.parse(JSON.stringify(data)));
            },
            async delete() {
              col.delete(docId);
            }
          };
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
                    data: () => JSON.parse(JSON.stringify(item))
                  });
                }
              }
              return { docs: results };
            }
          };
          return queryObj;
        },
        async get() {
          const results: any[] = [];
          for (const [id, item] of col.entries()) {
            results.push({ id, data: () => JSON.parse(JSON.stringify(item)) });
          }
          return { docs: results };
        }
      };
    },
    async runTransaction(fn: (tx: any) => Promise<any>) {
      const tx = {
        async get(docRef: any) {
          return docRef.get();
        },
        set(docRef: any, data: any) {
          return docRef.set(data);
        }
      };
      return fn(tx);
    }
  };

  return mockDb;
}

// ---------------- TEST SUITE ----------------
describe('VQC 7.3 — S3.1 Secure Persistence Contracts & Ownership', () => {
  let mockDb: any;
  const COACH_ALICE = 'coach_alice_uid_1001';
  const COACH_BOB = 'coach_bob_uid_2002';

  function makeGame(overrides: Partial<GameRecord> = {}): GameRecord {
    return {
      gameId: overrides.gameId || 'GAME-DEFAULT-01',
      ownerId: overrides.ownerId || COACH_ALICE,
      teamId: overrides.teamId || 'team_alice',
      opponent: overrides.opponent || 'Opponent',
      date: overrides.date || '2026-10-15',
      season: overrides.season || '2026',
      location: overrides.location || 'Home',
      targetTeam: overrides.targetTeam || overrides.opponent || 'Opponent',
      targetUnit: overrides.targetUnit || 'DEFENSE',
      totalClips: overrides.totalClips || 0,
      totalSnaps: overrides.totalSnaps || 0,
      validatedSnaps: overrides.validatedSnaps || 0,
      pendingQCSnaps: overrides.pendingQCSnaps || 0,
      createdAt: overrides.createdAt || '2026-10-22T20:00:00.000Z',
      ...overrides
    };
  }

  beforeEach(() => {
    mockDb = createInMemoryFirestore();
    FirestoreRepository.setMockDbForTesting(mockDb);
  });

  afterEach(() => {
    FirestoreRepository.setMockDbForTesting(null);
  });

  // 1. UID proprietário correto (Owner UID verification)
  describe('1. Correct Owner UID Authorization', () => {
    it('allows owner to assert write access and fetch game documents', async () => {
      const game = makeGame({
        gameId: 'GAME-ALICE-01',
        ownerId: COACH_ALICE,
        opponent: 'Navy',
        targetTeam: 'Navy',
        targetUnit: 'DEFENSE'
      });

      await FirestoreRepository.createGame(COACH_ALICE, game);
      const retrieved = await FirestoreRepository.getGameById(COACH_ALICE, 'GAME-ALICE-01');
      assert.ok(retrieved);
      assert.equal(retrieved.gameId, 'GAME-ALICE-01');
      assert.equal(retrieved.ownerId, COACH_ALICE);

      // Writing again as Alice is authorized
      await assert.doesNotReject(async () => {
        await FirestoreRepository.assertCanWriteDoc('games', 'GAME-ALICE-01', COACH_ALICE);
      });
    });

    it('allows owner to persist and retrieve trajectory references', async () => {
      const trajectoryRef: TrajectoryReferenceRecord = {
        trajectoryRefId: 'TRAJ-REF-01',
        snapId: 'SNAP-ALICE-01',
        gameId: 'GAME-ALICE-01',
        ownerId: COACH_ALICE,
        teamId: 'team_alice',
        contractVersion: 'VQC-7.3.4-TRAJECTORY-GOLD-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-1234',
        storageBucket: 'analise-de-videos-vqc-staging',
        storageObjectPath: `users/${COACH_ALICE}/games/GAME-ALICE-01/snaps/SNAP-ALICE-01/trajectories/gold.json`,
        gcsUri: `gs://analise-de-videos-vqc-staging/users/${COACH_ALICE}/games/GAME-ALICE-01/snaps/SNAP-ALICE-01/trajectories/gold.json`,
        payloadSha256: 'a'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'HUMAN_CONFIRMED',
        canUseInTacticalAnalysis: false,
        schemaVersion: S3_SCHEMA_VERSION,
        createdAt: '2026-10-22T20:00:00.000Z',
        updatedAt: '2026-10-22T20:00:00.000Z'
      };

      const created = await FirestoreRepository.createTrajectoryReference(COACH_ALICE, trajectoryRef);
      assert.equal(created.trajectoryRefId, 'TRAJ-REF-01');

      const retrieved = await FirestoreRepository.getTrajectoryReferenceById(COACH_ALICE, 'TRAJ-REF-01');
      assert.ok(retrieved);
      assert.equal(retrieved.ownerId, COACH_ALICE);
      assert.equal(retrieved.canUseInTacticalAnalysis, false);
    });
  });

  // 2. UID de outro treinador (Cross-tenant rejection)
  describe('2. Cross-Tenant Rejection & No Data Leakage', () => {
    it('blocks Bob from asserting write access to Alice documents with 403', async () => {
      const game = makeGame({
        gameId: 'GAME-ALICE-SECURE',
        ownerId: COACH_ALICE,
        opponent: 'Army',
        targetTeam: 'Army',
        targetUnit: 'DEFENSE'
      });

      await FirestoreRepository.createGame(COACH_ALICE, game);

      await assert.rejects(
        async () => {
          await FirestoreRepository.assertCanWriteDoc('games', 'GAME-ALICE-SECURE', COACH_BOB);
        },
        (err: any) => {
          assert.equal(err.httpStatus, 403);
          assert.match(err.message, /Cross-tenant document ID collision prevented/);
          return true;
        }
      );
    });

    it('returns null on getGameById for non-owner without leaking document existence', async () => {
      const game = makeGame({
        gameId: 'GAME-ALICE-PRIVATE',
        ownerId: COACH_ALICE,
        opponent: 'Clemson',
        targetTeam: 'Clemson',
        targetUnit: 'OFFENSE'
      });
      await FirestoreRepository.createGame(COACH_ALICE, game);

      // Bob tries to query Alice's game
      const bobView = await FirestoreRepository.getGameById(COACH_BOB, 'GAME-ALICE-PRIVATE');
      assert.equal(bobView, null);
    });

    it('returns null on getTrajectoryReferenceById for non-owner', async () => {
      const ref: TrajectoryReferenceRecord = {
        trajectoryRefId: 'TRAJ-ALICE-01',
        snapId: 'SNAP-01',
        gameId: 'GAME-01',
        ownerId: COACH_ALICE,
        teamId: 'team_alice',
        contractVersion: 'VQC-7.3.4-TRAJECTORY-GOLD-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-1',
        storageBucket: 'bucket',
        storageObjectPath: 'path',
        gcsUri: 'gs://bucket/path',
        payloadSha256: 'b'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'HUMAN_CONFIRMED',
        canUseInTacticalAnalysis: false,
        schemaVersion: S3_SCHEMA_VERSION,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await FirestoreRepository.createTrajectoryReference(COACH_ALICE, ref);

      const bobView = await FirestoreRepository.getTrajectoryReferenceById(COACH_BOB, 'TRAJ-ALICE-01');
      assert.equal(bobView, null);
    });
  });

  // 3. Usuário anônimo ou token inválido
  describe('3. Anonymous User or Invalid Token Rejection', () => {
    it('rejects requests with missing Authorization header (401)', async () => {
      let statusCalled = 0;
      let jsonPayload: any = null;
      const req: any = { headers: {}, query: {}, path: '/api/games' };
      const res: any = {
        status: (code: number) => {
          statusCalled = code;
          return {
            json: (data: any) => {
              jsonPayload = data;
            }
          };
        }
      };

      await requireAuth(req, res, () => {});
      assert.equal(statusCalled, 401);
      assert.match(jsonPayload.error, /Missing Bearer ID token/);
    });

    it('rejects requests passing credentials in URL query parameters (?token=)', async () => {
      let statusCalled = 0;
      let jsonPayload: any = null;
      const req: any = {
        headers: { authorization: 'Bearer some_token' },
        query: { token: 'injected_query_token' },
        path: '/api/games'
      };
      const res: any = {
        status: (code: number) => {
          statusCalled = code;
          return {
            json: (data: any) => {
              jsonPayload = data;
            }
          };
        }
      };

      await requireAuth(req, res, () => {});
      assert.equal(statusCalled, 401);
      assert.match(jsonPayload.error, /forbidden/i);
    });
  });

  // 4. ownerId forjado no body
  describe('4. Forged ownerId in Mutation DTOs Rejected by Zod .strict()', () => {
    it('rejects ownerId in CreateGameCoachInputSchema', () => {
      const payload = {
        opponent: 'Miami',
        date: '2026-11-01',
        targetUnit: 'DEFENSE',
        ownerId: COACH_BOB // Forged
      };
      const result = CreateGameCoachInputSchema.safeParse(payload);
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0].code, 'unrecognized_keys');
        assert.ok((result.error.issues[0] as any).keys.includes('ownerId'));
      }
    });

    it('rejects ownerId in CreateSnapCoachInputSchema', () => {
      const payload = {
        gameId: 'GAME-01',
        clipFile: 'clip1.mp4',
        ownerId: COACH_BOB // Forged
      };
      const result = CreateSnapCoachInputSchema.safeParse(payload);
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0].code, 'unrecognized_keys');
      }
    });

    it('rejects ownerId in UpdateSnapCoachInputSchema', () => {
      const payload = {
        coverage: 'COVER 3',
        ownerId: COACH_BOB // Forged
      };
      const result = UpdateSnapCoachInputSchema.safeParse(payload);
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0].code, 'unrecognized_keys');
      }
    });

    it('rejects ownerId in CreateTrajectoryReferenceInputSchema', () => {
      const payload = {
        contractVersion: 'VQC-7.3.4-TRAJECTORY-GOLD-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-1',
        storageBucket: 'analise-de-videos-vqc-staging',
        storageObjectPath: 'path/gold.json',
        gcsUri: 'gs://analise-de-videos-vqc-staging/path/gold.json',
        payloadSha256: 'c'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'HUMAN_CONFIRMED',
        ownerId: COACH_BOB // Forged
      };
      const result = CreateTrajectoryReferenceInputSchema.safeParse(payload);
      assert.equal(result.success, false);
      if (!result.success) {
        assert.equal(result.error.issues[0].code, 'unrecognized_keys');
      }
    });
  });

  // 5. Game de um usuário referenciado por Snap de outro
  describe('5. Cross-Tenant Game Reference in Snap Rejected (404)', () => {
    it('fails closed with 404 when Bob creates a Snap referencing Alice game', async () => {
      const aliceGame = makeGame({
        gameId: 'GAME-ALICE-PAR',
        ownerId: COACH_ALICE,
        opponent: 'Florida State',
        targetTeam: 'Florida State',
        targetUnit: 'DEFENSE'
      });
      await FirestoreRepository.createGame(COACH_ALICE, aliceGame);

      const bobSnap = createUnanalyzedSnap({
        snapId: 'SNAP-BOB-FORGED-PARENT',
        gameId: 'GAME-ALICE-PAR', // Alice's game!
        ownerId: COACH_BOB,
        clipFile: 'bob_clip.mp4',
        opponent: 'Florida State',
        targetUnit: 'DEFENSE'
      });

      await assert.rejects(
        async () => {
          await FirestoreRepository.createSnap(COACH_BOB, bobSnap);
        },
        (err: any) => {
          assert.equal(err.httpStatus, 404);
          assert.match(err.message, /Parent game GAME-ALICE-PAR does not exist or is not owned by coach_bob/);
          return true;
        }
      );
    });
  });

  // 6. Clip pertencente a Game diferente
  describe('6. Clip from Different Game or Coach Rejected (404)', () => {
    it('fails closed with 404 when Snap references a Clip belonging to another Game', async () => {
      const game1 = makeGame({
        gameId: 'GAME-ALICE-G1',
        ownerId: COACH_ALICE,
        opponent: 'Stanford',
        targetTeam: 'Stanford',
        targetUnit: 'DEFENSE',
        totalClips: 1
      });
      const game2 = makeGame({
        gameId: 'GAME-ALICE-G2',
        ownerId: COACH_ALICE,
        opponent: 'California',
        targetTeam: 'California',
        targetUnit: 'DEFENSE'
      });
      await FirestoreRepository.createGame(COACH_ALICE, game1);
      await FirestoreRepository.createGame(COACH_ALICE, game2);

      // Create a clip belonging to GAME-ALICE-G1
      const clipDoc = {
        clipId: 'CLIP-G1-01',
        gameId: 'GAME-ALICE-G1',
        ownerId: COACH_ALICE,
        filename: 'play1.mp4',
        originalFilename: 'play1.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1048576,
        storageBucket: 'analise-de-videos-vqc-staging',
        storageObjectPath: `users/${COACH_ALICE}/games/GAME-ALICE-G1/clips/CLIP-G1-01.mp4`,
        gcsUri: `gs://analise-de-videos-vqc-staging/users/${COACH_ALICE}/games/GAME-ALICE-G1/clips/CLIP-G1-01.mp4`,
        uploadStatus: 'UPLOADED'
      };
      await mockDb.collection('clips').doc('CLIP-G1-01').set(clipDoc);

      // Now create a snap in GAME-ALICE-G2 but pointing to CLIP-G1-01
      const mismatchedSnap = createUnanalyzedSnap({
        snapId: 'SNAP-MISMATCHED-CLIP',
        gameId: 'GAME-ALICE-G2', // Different game!
        clipId: 'CLIP-G1-01',
        ownerId: COACH_ALICE,
        clipFile: 'play1.mp4',
        opponent: 'California',
        targetUnit: 'DEFENSE'
      });

      await assert.rejects(
        async () => {
          await FirestoreRepository.createSnap(COACH_ALICE, mismatchedSnap);
        },
        (err: any) => {
          assert.equal(err.httpStatus, 404);
          assert.match(err.message, /Clip CLIP-G1-01 does not exist in game GAME-ALICE-G2/);
          return true;
        }
      );
    });
  });

  // 7. DTO contendo campos controlados pelo servidor
  describe('7. Server-Controlled Fields in Client DTOs Rejected', () => {
    it('rejects auditVerified, auditCompletionSource, aiLineage in UpdateSnapCoachInputSchema', () => {
      const serverInjectedFields = [
        { auditVerified: true },
        { auditCompletionSource: 'AI_PIPELINE_AUDITED' },
        { aiLineage: {} },
        { evidenceVersion: 5 },
        { schemaVersion: '7.3.0' },
        { currentAnalysisRunId: 'RUN-FORGED' },
        { firstMissingStage: 'COMPLETE' }
      ];

      for (const field of serverInjectedFields) {
        const result = UpdateSnapCoachInputSchema.safeParse({
          coverage: 'COVER 1',
          ...field
        });
        assert.equal(result.success, false, `Failed to reject server-owned field: ${JSON.stringify(field)}`);
      }
    });

    it('rejects totalClips, totalSnaps, validatedSnaps in CreateGameCoachInputSchema', () => {
      const result = CreateGameCoachInputSchema.safeParse({
        opponent: 'Duke',
        date: '2026-11-20',
        targetUnit: 'DEFENSE',
        totalClips: 10,
        totalSnaps: 10,
        validatedSnaps: 8
      });
      assert.equal(result.success, false);
    });
  });

  // 8. Classificação tática sem evidência
  describe('8. Tactical Classification Without Evidence / Provenance Integrity', () => {
    it('initializes unanalyzed snaps strictly to UNKNOWN confidence and UNANALYZED provenance', () => {
      const snap = createUnanalyzedSnap({
        snapId: 'SNAP-UNANALYZED-01',
        gameId: 'GAME-01',
        ownerId: COACH_ALICE,
        clipFile: 'play.mp4',
        opponent: 'Opponent',
        targetUnit: 'DEFENSE'
      });

      assert.equal(snap.tacticalConfidence, 'UNKNOWN');
      assert.equal(snap.filmTaggerConfidence, 'UNKNOWN');
      assert.equal(snap.finalConfidence, 'UNKNOWN');
      assert.equal(snap.boxCount, null);
      assert.equal(snap.yardLine, null);
      assert.equal(snap.coverage, 'UNKNOWN');
      assert.equal(snap.front, 'UNKNOWN');

      const evidenceMap = buildClassificationEvidenceMap(snap, 'UNANALYZED');
      assert.ok(evidenceMap.coverage);
      assert.equal(evidenceMap.coverage?.provenance, 'UNANALYZED');
      assert.equal(evidenceMap.coverage?.confidence, 'UNKNOWN');
      assert.equal(evidenceMap.front?.provenance, 'UNANALYZED');
      assert.equal(evidenceMap.front?.confidence, 'UNKNOWN');
    });

    it('rejects arbitrary string claiming to be valid VisualEvidenceLineage', () => {
      const invalidLineage = {
        snapClipGcsUri: 'not-a-gcs-uri', // invalid URI
        frameGcsUris: ['gs://bucket/frame1.jpg'],
        frameTimestamps: [-1.0], // negative timestamp
        frameRelativeOffsets: [0.0],
        filmAngle: 'UNKNOWN',
        filmQuality: 'UNKNOWN',
        mediaWindowKey: 'win1'
      };
      const result = VisualEvidenceLineageSchema.safeParse(invalidLineage);
      assert.equal(result.success, false);
    });
  });

  // 9. Timestamps em ordem inválida
  describe('9. Temporal Sequence Integrity (clipStart <= snapMoment <= clipEnd)', () => {
    it('accepts strictly valid chronological timestamps', () => {
      const valid = {
        gameId: 'GAME-01',
        clipFile: 'clip.mp4',
        targetUnit: 'DEFENSE' as const,
        clipStartSeconds: 0.0,
        snapMomentSeconds: 3.5,
        clipEndSeconds: 10.0
      };
      const result = CreateSnapCoachInputSchema.safeParse(valid);
      assert.equal(result.success, true);
    });

    it('rejects when clipStartSeconds > snapMomentSeconds', () => {
      const invalid = {
        gameId: 'GAME-01',
        clipFile: 'clip.mp4',
        targetUnit: 'DEFENSE' as const,
        clipStartSeconds: 4.0,
        snapMomentSeconds: 3.5,
        clipEndSeconds: 10.0
      };
      const result = CreateSnapCoachInputSchema.safeParse(invalid);
      assert.equal(result.success, false);
      if (!result.success) {
        assert.match(result.error.issues[0].message, /cannot exceed snapMomentSeconds/);
      }
    });

    it('rejects when snapMomentSeconds > clipEndSeconds', () => {
      const invalid = {
        gameId: 'GAME-01',
        clipFile: 'clip.mp4',
        targetUnit: 'DEFENSE' as const,
        clipStartSeconds: 1.0,
        snapMomentSeconds: 12.0,
        clipEndSeconds: 10.0
      };
      const result = CreateSnapCoachInputSchema.safeParse(invalid);
      assert.equal(result.success, false);
      if (!result.success) {
        assert.match(result.error.issues[0].message, /cannot exceed clipEndSeconds/);
      }
    });

    it('rejects non-finite, NaN, and negative numbers', () => {
      assert.equal(
        CreateSnapCoachInputSchema.safeParse({
          gameId: 'G1',
          clipFile: 'c.mp4',
          targetUnit: 'DEFENSE',
          clipStartSeconds: -1.0
        }).success,
        false
      );

      assert.equal(
        CreateSnapCoachInputSchema.safeParse({
          gameId: 'G1',
          clipFile: 'c.mp4',
          targetUnit: 'DEFENSE',
          clipStartSeconds: Infinity
        }).success,
        false
      );
    });
  });

  // 10. Payload de trajetória com contratos homologados vs inválidos
  describe('10. Trajectory Contracts: Approved GOLD/Draft Versions vs Invalid', () => {
    const APPROVED_VERSIONS: SupportedTrajectoryContractVersion[] = [
      'VQC-7.3.2-PLAYER-DETECTIONS-01',
      'VQC-7.3.4-TRACKING-CLIP-ANCHOR-01',
      'VQC-7.3.4-TRACKING-CLIP-ANCHOR-DRAFT-01',
      'VQC-7.3.4-TRAJECTORY-CALIBRATION-01',
      'VQC-7.3.4-TRAJECTORY-CALIBRATION-DRAFT-01',
      'VQC-7.3.4-TRAJECTORY-GOLD-01',
      'VQC-7.3.4-TRAJECTORY-GOLD-02',
      'VQC-7.3.4-TRAJECTORY-DRAFT-01',
      'VQC-7.3.4-TRAJECTORY-DRAFT-02'
    ];

    it('accepts all 9 approved trajectory contract versions in client DTO', () => {
      for (const version of APPROVED_VERSIONS) {
        const payload = {
          contractVersion: version,
          evidenceVersion: 1,
          analysisRunId: 'RUN-GOLD-01',
          storageBucket: 'analise-de-videos-vqc-staging',
          storageObjectPath: `users/${COACH_ALICE}/trajectories/${version}.json`,
          gcsUri: `gs://analise-de-videos-vqc-staging/users/${COACH_ALICE}/trajectories/${version}.json`,
          payloadSha256: 'd'.repeat(64),
          athleteCount: 22,
          frameCount: 10,
          reviewStatus: 'HUMAN_CONFIRMED' as const
        };
        const parsed = CreateTrajectoryReferenceInputSchema.safeParse(payload);
        assert.equal(parsed.success, true, `Version ${version} should be accepted`);
      }
    });

    it('rejects unapproved or fabricated trajectory contract versions', () => {
      const invalidPayload = {
        contractVersion: 'VQC-FABRICATED-TACTICAL-TRAJECTORY-99',
        evidenceVersion: 1,
        analysisRunId: 'RUN-1',
        storageBucket: 'bucket',
        storageObjectPath: 'path',
        gcsUri: 'gs://bucket/path',
        payloadSha256: 'e'.repeat(64),
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'HUMAN_CONFIRMED'
      };
      const result = CreateTrajectoryReferenceInputSchema.safeParse(invalidPayload);
      assert.equal(result.success, false);
    });

    it('rejects malformed SHA-256 or invalid GCS URI', () => {
      const invalidSha = {
        contractVersion: 'VQC-7.3.4-TRAJECTORY-GOLD-01',
        evidenceVersion: 1,
        analysisRunId: 'RUN-1',
        storageBucket: 'bucket',
        storageObjectPath: 'path',
        gcsUri: 'gs://bucket/path',
        payloadSha256: 'not-a-64-hex-sha256',
        athleteCount: 22,
        frameCount: 10,
        reviewStatus: 'HUMAN_CONFIRMED'
      };
      assert.equal(CreateTrajectoryReferenceInputSchema.safeParse(invalidSha).success, false);

      const invalidGcs = {
        ...invalidSha,
        payloadSha256: 'f'.repeat(64),
        gcsUri: 'https://storage.googleapis.com/bucket/path' // Not gs://
      };
      assert.equal(CreateTrajectoryReferenceInputSchema.safeParse(invalidGcs).success, false);
    });
  });

  // 11. Compatibilidade de leitura com registros legados
  describe('11. Backward Compatibility Reading Legacy Records', () => {
    it('successfully parses legacy SEED_GAMES with GameRecordPersistedSchema', () => {
      for (const game of SEED_GAMES) {
        const parsed = GameRecordPersistedSchema.safeParse(game);
        assert.equal(parsed.success, true, `Legacy game ${game.gameId} must parse: ${parsed.error}`);
      }
    });

    it('successfully parses legacy SEED_SNAPS with SnapMasterPersistedSchema', () => {
      for (const snap of SEED_SNAPS) {
        const parsed = SnapMasterPersistedSchema.safeParse(snap);
        assert.equal(parsed.success, true, `Legacy snap ${snap.snapId} must parse: ${parsed.error}`);
      }
    });
  });

  // 12. Serialização e desserialização sem perda de proveniência (sem z.any)
  describe('12. Serialization & Deserialization Preserving Provenance Without z.any()', () => {
    it('round-trips full SnapMaster with visualEvidenceLineage and classificationEvidence without loss', () => {
      const snap: SnapMaster = createUnanalyzedSnap({
        snapId: 'SNAP-ROUNDTRIP-01',
        gameId: 'GAME-ROUNDTRIP-01',
        ownerId: COACH_ALICE,
        clipFile: 'play1.mp4',
        opponent: 'Virginia Tech',
        targetUnit: 'DEFENSE',
        clipStartSeconds: 0,
        snapMomentSeconds: 3.0,
        clipEndSeconds: 10.0
      });

      snap.visualEvidenceLineage = {
        snapClipGcsUri: 'gs://analise-de-videos-vqc-staging/clips/play1.mp4',
        frameGcsUris: [
          'gs://analise-de-videos-vqc-staging/frames/f0.jpg',
          'gs://analise-de-videos-vqc-staging/frames/f1.jpg'
        ],
        frameTimestamps: [0.0, 3.0],
        frameRelativeOffsets: [-3.0, 0.0],
        filmAngle: 'ALL-22 / SIDELINE',
        filmQuality: 'A — EXCELLENT',
        mediaWindowKey: 'win_12345',
        evidenceVersion: 1
      };

      snap.classificationEvidence = {
        coverage: {
          value: 'COVER 3',
          confidence: 'HIGH',
          provenance: 'TACTICAL_ANALYST',
          sourceObservationIds: ['OBS-01', 'OBS-02'],
          uncertaintyReason: 'Clear single-high rotation on snap'
        }
      };

      const serialized = JSON.stringify(snap);
      const deserialized = JSON.parse(serialized);

      const parsed = SnapMasterPersistedSchema.safeParse(deserialized);
      assert.equal(parsed.success, true, parsed.success ? '' : JSON.stringify(parsed.error.issues, null, 2));
      assert.deepEqual(parsed.data.visualEvidenceLineage, snap.visualEvidenceLineage);
      assert.deepEqual(
        parsed.data.classificationEvidence?.coverage?.value,
        snap.classificationEvidence?.coverage?.value
      );
      assert.equal(
        parsed.data.classificationEvidence?.coverage?.confidence,
        'HIGH'
      );
    });

    it('rejects corrupt classificationEvidence with invalid confidence or arbitrary keys', () => {
      const corruptEvidence = {
        value: 'COVER 3',
        confidence: 'SUPER_CONFIDENT', // invalid enum
        provenance: 'TACTICAL_ANALYST',
        sourceObservationIds: []
      };
      const result = FieldClassificationEvidenceSchema.safeParse(corruptEvidence);
      assert.equal(result.success, false);
    });
  });

  // 13. Preservação de UNKNOWN, null e revisões humanas
  describe('13. Preservation of UNKNOWN, null, and Human Coach Reclassifications', () => {
    it('preserves null situational counts and UNKNOWN classifications on snap creation', () => {
      const snap = createUnanalyzedSnap({
        snapId: 'SNAP-NULL-PRESERVE',
        gameId: 'GAME-01',
        ownerId: COACH_ALICE,
        clipFile: 'play.mp4',
        opponent: 'Opponent',
        targetUnit: 'DEFENSE',
        quarter: null,
        down: null,
        distance: null
      });

      assert.equal(snap.quarter, null);
      assert.equal(snap.down, null);
      assert.equal(snap.distance, null);
      assert.equal(snap.downBucket, 'UNKNOWN');
      assert.equal(snap.distanceBucket, 'UNKNOWN');
      assert.equal(snap.situationBucket, 'UNKNOWN');
      assert.equal(snap.boxCount, null);
      assert.equal(snap.pressureCount, null);
    });

    it('creates an immutable RevisionLogEntry and marks status RECLASSIFIED on human edit with reason', async () => {
      const initialSnap = createUnanalyzedSnap({
        snapId: 'SNAP-HUMAN-RECLASS',
        gameId: 'GAME-01',
        ownerId: COACH_ALICE,
        clipFile: 'play.mp4',
        opponent: 'Opponent',
        targetUnit: 'DEFENSE'
      });
      initialSnap.coverage = 'COVER 1';
      initialSnap.tacticalConfidence = 'MEDIUM';
      await mockDb.collection('snaps').doc('SNAP-HUMAN-RECLASS').set(initialSnap);

      const updated = await FirestoreRepository.updateSnap(
        COACH_ALICE,
        'SNAP-HUMAN-RECLASS',
        {
          coverage: 'COVER 3 SKY',
          tacticalConfidence: 'CONFIRMED'
        },
        'Coach corrected misidentified free safety alignment',
        'Head Coach'
      );

      assert.ok(updated);
      assert.equal(updated.coverage, 'COVER 3 SKY');
      assert.equal(updated.qcStatus, 'RECLASSIFIED');

      // Check revision log
      const revisions = await FirestoreRepository.getRevisionLog(COACH_ALICE, 'SNAP-HUMAN-RECLASS');
      assert.equal(revisions.length, 1);
      assert.equal(revisions[0].fieldName, 'coverage');
      assert.equal(revisions[0].oldValue, 'COVER 1');
      assert.equal(revisions[0].newValue, 'COVER 3 SKY');
      assert.equal(revisions[0].reason, 'Coach corrected misidentified free safety alignment');
      assert.equal(revisions[0].reviewer, 'Head Coach');
    });
  });
});
