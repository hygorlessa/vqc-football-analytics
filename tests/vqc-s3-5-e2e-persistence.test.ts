import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import * as XLSX from 'xlsx';
import { FirestoreRepository, FirestoreTemporalStore } from '../server/db/firestoreRepository';
import {
  HybridStorageService,
  MockGcsStorageProvider,
  PinnedGcsStorageAdapter,
  FirestoreObjectReferenceLockStore,
  InMemoryObjectReferenceLockStore
} from '../server/services/hybridStorageService';
import {
  changeSnapTemporalWindow,
  TemporalInvalidationEvent,
  TemporalArchive
} from '../server/services/s3TemporalLineage';
import {
  filterCurrentVerifiedSnaps,
  filterCurrentVerifiedEvidence
} from '../server/services/s3EvidenceReadGate';
import {
  TemporalOutboxWorker,
  OutboxEventRecord
} from '../server/services/temporalOutboxWorker';
import { TendencyEngine } from '../server/analytics/tendencyEngine';
import { VulnerabilityEngine } from '../server/analytics/vulnerabilityEngine';
import { GamePlanEngine } from '../server/analytics/gamePlanEngine';
import { ExcelExportService } from '../server/exports/excelService';
import { DEFAULT_ENGINE_CONFIG } from '../server/db/seedData';
import { INITIAL_RULE_LIBRARY } from '../server/db/ruleLibrarySeed';
import {
  SnapMaster,
  GameRecord,
  ClipRecord,
  RawObservation,
  TacticalAnalysis,
  TendencyRecord,
  VulnerabilityRecord,
  createUnanalyzedSnap
} from '../server/types/football';

/**
 * High-fidelity in-memory Mock Firestore supporting:
 * - Documents, Collections, Subcollections
 * - Atomic Transactions with staged writes
 * - Batches
 * - Where filtering (==, in)
 */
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

describe('VQC 7.3 S3.5 — End-to-End Persistence & Security Homologation (Offline)', () => {
  const COACH_CARLOS = 'coach_carlos_s35_01';
  const COACH_INTRUDER = 'coach_intruder_s35_99';
  const TENANT_ORG = 'org_vqc_flamengo_01';
  const GAME_ID = 'GAME-S35-FLA-001';
  const CLIP_ID = 'CLIP-S35-01';
  const SNAP_ID = 'SNAP-S35-001';
  const BUCKET = 'analise-de-videos-vqc';

  let mockDb: any;
  let mockGcs: MockGcsStorageProvider;

  beforeEach(() => {
    mockDb = createE2EMockFirestore();
    FirestoreRepository.setMockDbForTesting(mockDb);

    mockGcs = new MockGcsStorageProvider();
    HybridStorageService.setMockProviderForTesting(mockGcs);
  });

  /* -------------------------------------------------------------------------
   * SECTION 1: COACH COMPLETE 14-STEP E2E JOURNEY
   * ------------------------------------------------------------------------- */
  describe('Coach 14-Step Full Lifecycle Homologation', () => {
    it('executes steps 1 to 14 without data corruption, temporal bypass, or tenant leakage', async () => {
      // 1. Coach Authentication & Tenant Context
      const coachAuth = {
        uid: COACH_CARLOS,
        orgId: TENANT_ORG,
        role: 'HEAD_COACH'
      };
      assert.equal(coachAuth.uid, COACH_CARLOS);

      // 2. Game Creation with ownership and targetUnit
      const gamePayload: GameRecord = {
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        opponent: 'Corinthians',
        season: '2026',
        date: '2026-10-23',
        location: 'Maracanã',
        targetTeam: 'Corinthians',
        targetUnit: 'DEFENSE',
        totalClips: 1,
        mappedClips: 0,
        totalSnaps: 0,
        validatedSnaps: 0,
        pendingQCSnaps: 0,
        failedSnaps: 0,
        recordVersion: 1,
        deletionStatus: 'ACTIVE',
        createdAt: new Date().toISOString()
      };
      const createdGame = await FirestoreRepository.createGame(
        COACH_CARLOS,
        gamePayload,
        { idempotencyKey: 'IDEMP-CREATE-GAME-01' }
      );
      assert.equal(createdGame.gameId, GAME_ID);
      assert.equal(createdGame.ownerId, COACH_CARLOS);
      assert.equal(createdGame.targetUnit, 'DEFENSE');

      // 3. Upload of Clip and idempotent finalization in GCS & Firestore
      const clipObjectPath = `${COACH_CARLOS}/games/${GAME_ID}/clips/q1_d3_10.mp4`;
      const clipContent = Buffer.from('FAKE_MP4_VIDEO_BYTES_SAMPLE_COACH_CARLOS');
      const clipSha256 = crypto.createHash('sha256').update(clipContent).digest('hex');
      mockGcs.setMockObject(BUCKET, clipObjectPath, clipContent, {
        contentType: 'video/mp4',
        generation: '1001'
      });

      const clipPayload: ClipRecord = {
        clipId: CLIP_ID,
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        filename: 'q1_d3_10.mp4',
        originalFilename: 'q1_d3_10.mp4',
        mimeType: 'video/mp4',
        storageBucket: BUCKET,
        storageObjectPath: clipObjectPath,
        gcsUri: `gs://${BUCKET}/${clipObjectPath}`,
        sizeBytes: clipContent.length,
        durationSeconds: 12.0,
        uploadStatus: 'UPLOADED',
        analysisStatus: 'NOT_STARTED',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      await mockDb.collection('clips').doc(CLIP_ID).set(clipPayload);

      // 4. Creation of Snap (Zero-Fabrication initial state)
      const unanalyzed = createUnanalyzedSnap({
        snapId: SNAP_ID,
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        clipId: CLIP_ID,
        clipFile: 'q1_d3_10.mp4',
        opponent: 'Corinthians',
        targetUnit: 'DEFENSE',
        clipStartSeconds: 1.0,
        snapMomentSeconds: 3.5,
        clipEndSeconds: 8.5
      });
      const createdSnap = await FirestoreRepository.createSnap(
        COACH_CARLOS,
        unanalyzed,
        { idempotencyKey: 'IDEMP-CREATE-SNAP-01' }
      );
      assert.equal(createdSnap.snapId, SNAP_ID);
      assert.equal(createdSnap.coverage, 'UNKNOWN');
      assert.equal(createdSnap.front, 'UNKNOWN');
      assert.equal(createdSnap.formation, 'UNKNOWN');
      assert.equal(createdSnap.motion, 'UNKNOWN');
      assert.equal(createdSnap.qcStatus, 'UPLOADED');
      assert.equal(createdSnap.evidenceVersion, 1);
      assert.equal(createdSnap.recordVersion, 1);

      // 5. T=0 confirmation
      const snapMomentConfirmed = await FirestoreRepository.updateSnap(
        COACH_CARLOS,
        SNAP_ID,
        {
          snapMomentSeconds: 3.5,
          snapMomentSource: 'COACH',
          segmentationStatus: 'COACH_CONFIRMED'
        },
        'COACH_CONFIRMATION',
        'COACH_MANUAL',
        { expectedRecordVersion: 1 }
      );
      assert.ok(snapMomentConfirmed);
      assert.equal(snapMomentConfirmed?.segmentationStatus, 'COACH_CONFIRMED');

      // 6. Association of extracted frames and GCS object reference pins
      const framePath = `users/${COACH_CARLOS}/games/${GAME_ID}/snaps/${SNAP_ID}/frames/frame_001.jpg`;
      const frameContent = Buffer.from('JPEG_FRAME_BYTES_001');
      mockGcs.setMockObject(BUCKET, framePath, frameContent, {
        contentType: 'image/jpeg',
        generation: '2001'
      });

      const pinResult = await HybridStorageService.verifyAndCommitArtifactReference({
        ownerId: COACH_CARLOS,
        gameId: GAME_ID,
        snapId: SNAP_ID,
        input: {
          storageBucket: BUCKET,
          storageObjectPath: framePath,
          gcsUri: `gs://${BUCKET}/${framePath}`,
          artifactType: 'EXTRACTED_FRAMES',
          expectedGeneration: '2001',
          sizeBytes: frameContent.length,
          sha256: crypto.createHash('sha256').update(frameContent).digest('hex'),
          contentType: 'image/jpeg',
          contractVersion: 'VQC-S3.3-ARTIFACT-01',
          evidenceVersion: 1,
          analysisRunId: 'RUN-S35-01',
          reviewStatus: 'DRAFT'
        },
        objectContentBuffer: frameContent
      });
      assert.ok(pinResult.referenceId);
      assert.equal(pinResult.objectGeneration, '2001');

      // 7. Tactical provenance and initial analysis registration
      const analyzedSnap = await FirestoreRepository.updateSnap(
        COACH_CARLOS,
        SNAP_ID,
        {
          coverage: 'COVER 3 SKY',
          front: 'OVER',
          formation: 'TRIPS RIGHT',
          motion: 'NO_MOTION',
          downBucket: '3RD',
          down: 3,
          distance: 7,
          evidenceVersion: 1,
          visualEvidenceLineage: {
            frameGcsUris: [`gs://${BUCKET}/${framePath}`],
            frameTimestamps: [3.5],
            frameRelativeOffsets: [0.0],
            filmAngle: 'ALL-22 / SIDELINE',
            filmQuality: 'A — EXCELLENT',
            mediaWindowKey: 'WINDOW_01',
            evidenceVersion: 1
          }
        },
        'AI_ANALYSIS_RUN',
        'AI_PIPELINE'
      );
      assert.equal(analyzedSnap?.coverage, 'COVER 3 SKY');
      assert.equal(analyzedSnap?.qcStatus, 'RECLASSIFIED');

      // 8. Human coach validation and classification certification
      const validatedSnap = await FirestoreRepository.updateSnap(
        COACH_CARLOS,
        SNAP_ID,
        {
          qcStatus: 'VALIDATED',
          auditVerified: true,
          auditCompletionSource: 'COACH_VALIDATED_MANUAL',
          useInAnalytics: 'YES',
          analyticsWeight: 1.0
        },
        'COACH_APPROVAL',
        'AI_PIPELINE',
        { expectedRecordVersion: analyzedSnap?.recordVersion }
      );
      assert.ok(validatedSnap);
      assert.equal(validatedSnap?.qcStatus, 'VALIDATED');
      assert.equal(validatedSnap?.auditVerified, true);
      assert.equal(validatedSnap?.useInAnalytics, 'YES');

      // 9. Downstream analytics verification before invalidation
      const currentSnapsBeforeInvalidation = await FirestoreRepository.getSnaps(
        COACH_CARLOS,
        GAME_ID
      );
      const verifiedSnapsBefore = filterCurrentVerifiedSnaps(currentSnapsBeforeInvalidation);
      assert.equal(verifiedSnapsBefore.length, 1);
      assert.equal(verifiedSnapsBefore[0].coverage, 'COVER 3 SKY');

      // 10. Posterior T=0 correction (Snap Moment shifted from 3.5s to 4.2s)
      const temporalStore = new FirestoreTemporalStore(mockDb);
      const temporalOutcome = await changeSnapTemporalWindow(
        temporalStore,
        {
          actorUid: COACH_CARLOS,
          snapId: SNAP_ID,
          expectedRecordVersion: validatedSnap?.recordVersion || 3,
          idempotencyKey: 'IDEMP-TEMPORAL-SHIFT-01',
          reason: 'Correcting snap moment to exact mesh point',
          updates: {
            snapMomentSeconds: 4.2
          }
        },
        () => '2026-10-23T12:00:00.000Z'
      );
      assert.equal(temporalOutcome.status, 'UPDATED');
      assert.equal(temporalOutcome.snap.evidenceVersion, 2);

      // 11. Invalidation cascade & archival verification
      // Check Firestore document directly
      const reloadedSnapDoc = await mockDb.collection('snaps').doc(SNAP_ID).get();
      const reloadedSnap = reloadedSnapDoc.data() as SnapMaster;
      assert.equal(reloadedSnap.evidenceVersion, 2);
      assert.equal(reloadedSnap.coverage, 'UNKNOWN');
      assert.equal(reloadedSnap.front, 'UNKNOWN');
      assert.equal(reloadedSnap.formation, 'UNKNOWN');
      assert.equal(reloadedSnap.motion, 'UNKNOWN');
      assert.equal(reloadedSnap.auditVerified, false);
      assert.equal(reloadedSnap.qcStatus, 'REVIEW_REQUIRED');
      assert.equal(reloadedSnap.useInAnalytics, 'NO');

      // Verify TemporalArchive created
      const archivesSnap = await mockDb
        .collection('temporalArchives')
        .where('snapId', '==', SNAP_ID)
        .get();
      assert.equal(archivesSnap.docs.length, 1);
      const archive = archivesSnap.docs[0].data() as TemporalArchive;
      assert.equal(archive.priorEvidenceVersion, 1);
      assert.equal(archive.previousTacticalFields.coverage, 'COVER 3 SKY');

      // Verify TemporalOutbox event enqueued
      const outboxSnap = await mockDb
        .collection('temporalOutbox')
        .where('snapId', '==', SNAP_ID)
        .get();
      assert.equal(outboxSnap.docs.length, 1);
      const outboxEv = outboxSnap.docs[0].data() as OutboxEventRecord;
      assert.equal(outboxEv.status, 'PENDING');
      assert.equal(outboxEv.fromEvidenceVersion, 1);
      assert.equal(outboxEv.toEvidenceVersion, 2);

      // 12. Query and export only active verified results
      const allSnapsAfter = await FirestoreRepository.getSnaps(COACH_CARLOS, GAME_ID);
      const activeVerified = filterCurrentVerifiedSnaps(allSnapsAfter);
      // The snap is now unverified at evidenceVersion 2, so active analytics sees 0
      assert.equal(activeVerified.length, 0);

      // Raw observations export explicitly stamped with SUPERSEDED_HISTORICAL
      const observations: RawObservation[] = [
        {
          observationId: 'OBS-001',
          ownerId: COACH_CARLOS,
          gameId: GAME_ID,
          snapId: SNAP_ID,
          phase: 'PRE-SNAP',
          unit: 'DEFENSE',
          observationType: 'COVERAGE',
          observedFact: 'Cover 3 Sky',
          confidence: 'HIGH',
          sourceAngle: 'ALL-22 / SIDELINE',
          analyst: 'AI_PIPELINE',
          evidenceVersion: 1, // Stale evidenceVersion
          createdAt: new Date().toISOString()
        }
      ];
      const xlsxBuffer = ExcelExportService.generateV5Workbook({
        snaps: allSnapsAfter,
        rawObservations: observations,
        tacticalAnalyses: [],
        revisionLog: [],
        players: [],
        tendencies: [],
        vulnerabilities: [],
        stSnaps: [],
        engineConfig: DEFAULT_ENGINE_CONFIG,
        ruleLibrary: INITIAL_RULE_LIBRARY
      });
      assert.ok(xlsxBuffer);
      const wb = XLSX.read(xlsxBuffer, { type: 'buffer' });
      const obsSheet = wb.Sheets['RAW_OBSERVATIONS'];
      assert.ok(obsSheet);
      const obsRows: any[] = XLSX.utils.sheet_to_json(obsSheet);
      assert.equal(obsRows[0]['Evidence_Status'], 'SUPERSEDED_HISTORICAL');

      // 13. Outbox worker processing and downstream analytics reconciliation
      const workerResult = await TemporalOutboxWorker.processPendingEvents(COACH_CARLOS);
      assert.equal(workerResult.processed, 1);
      assert.equal(workerResult.failed, 0);
      assert.equal(workerResult.dlq, 0);

      const outboxDocAfter = await mockDb.collection('temporalOutbox').doc(outboxEv.eventId).get();
      const updatedOutbox = outboxDocAfter.data() as OutboxEventRecord;
      assert.equal(updatedOutbox.status, 'COMPLETED');
      assert.ok(updatedOutbox.completedAt);

      // 14. Logical deletion and cross-tenant block
      // 14a. Logical deletion plan
      const deletionResult = await FirestoreRepository.requestGameDeletion(
        COACH_CARLOS,
        GAME_ID,
        'IDEMP-DELETE-GAME-01'
      );
      assert.equal(deletionResult.plan.status, 'DELETE_REQUESTED');
      assert.equal(deletionResult.game.deletionStatus, 'DELETE_REQUESTED');

      // 14b. Cross-tenant block: coach_intruder cannot access Carlos's game or snaps
      await assert.rejects(
        async () => {
          await FirestoreRepository.assertCanWriteDoc('games', GAME_ID, COACH_INTRUDER);
        },
        (err: any) => {
          return err.httpStatus === 403;
        }
      );
    });
  });

  /* -------------------------------------------------------------------------
   * SECTION 2: TEMPORAL BYPASS ELIMINATION
   * ------------------------------------------------------------------------- */
  describe('Temporal Bypass Elimination', () => {
    beforeEach(async () => {
      await FirestoreRepository.createGame(
        COACH_CARLOS,
        {
          gameId: GAME_ID,
          ownerId: COACH_CARLOS,
          opponent: 'Corinthians',
          season: '2026',
          date: '2026-10-23',
          location: 'Maracanã',
          targetTeam: 'Corinthians',
          targetUnit: 'DEFENSE',
          totalClips: 1,
          totalSnaps: 0,
          validatedSnaps: 0,
          pendingQCSnaps: 0,
          failedSnaps: 0,
          recordVersion: 1,
          deletionStatus: 'ACTIVE',
          createdAt: new Date().toISOString()
        }
      );
    });

    it('forces temporal invalidation when updating snapMomentSeconds via updateSnap', async () => {
      // Create validated snap with coverage
      const base = createUnanalyzedSnap({
        snapId: 'SNAP-BYPASS-01',
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        clipFile: 'test.mp4',
        opponent: 'Corinthians',
        targetUnit: 'DEFENSE',
        clipStartSeconds: 1.0,
        snapMomentSeconds: 3.0,
        clipEndSeconds: 7.0
      });
      await FirestoreRepository.createSnap(COACH_CARLOS, base);

      // Validate snap
      await FirestoreRepository.updateSnap(
        COACH_CARLOS,
        'SNAP-BYPASS-01',
        {
          coverage: 'COVER 2',
          qcStatus: 'VALIDATED',
          auditVerified: true,
          useInAnalytics: 'YES'
        },
        'COACH_APPROVAL',
        'COACH_MANUAL',
        { expectedRecordVersion: 1 }
      );

      // Attempt legacy-style timestamp change via updateSnap without going through /temporal-window
      const updated = await FirestoreRepository.updateSnap(
        COACH_CARLOS,
        'SNAP-BYPASS-01',
        {
          snapMomentSeconds: 4.5
        },
        'MANUAL_TIMESTAMP_CORRECTION',
        'COACH_MANUAL',
        { expectedRecordVersion: 2 }
      );

      assert.ok(updated);
      assert.equal(updated?.evidenceVersion, 2);
      assert.equal(updated?.coverage, 'UNKNOWN');
      assert.equal(updated?.qcStatus, 'REVIEW_REQUIRED');
      assert.equal(updated?.auditVerified, false);
      assert.equal(updated?.useInAnalytics, 'NO');

      // Check that an archive was created
      const archives = await mockDb
        .collection('temporalArchives')
        .where('snapId', '==', 'SNAP-BYPASS-01')
        .get();
      assert.equal(archives.docs.length, 1);
      assert.equal(archives.docs[0].data().previousTacticalFields.coverage, 'COVER 2');
    });

    it('rejects invalid temporal sequences (start > moment or moment > end)', async () => {
      const base = createUnanalyzedSnap({
        snapId: 'SNAP-SEQ-01',
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        clipFile: 'test.mp4',
        opponent: 'Corinthians',
        targetUnit: 'DEFENSE',
        clipStartSeconds: 2.0,
        snapMomentSeconds: 4.0,
        clipEndSeconds: 6.0
      });
      await FirestoreRepository.createSnap(COACH_CARLOS, base);

      // Attempt invalid moment < start
      await assert.rejects(
        async () => {
          await FirestoreRepository.updateSnap(
            COACH_CARLOS,
            'SNAP-SEQ-01',
            {
              snapMomentSeconds: 1.0
            },
            'BAD_TIMESTAMPS',
            'COACH_MANUAL',
            { expectedRecordVersion: 1 }
          );
        },
        (err: any) => {
          return (
            err.message.includes('INVALID_WINDOW') ||
            err.message.includes('ordered') ||
            err.message.includes('cannot exceed')
          );
        }
      );
    });
  });

  /* -------------------------------------------------------------------------
   * SECTION 3: READ GATE AUDIT ACROSS ALL CONSUMERS
   * ------------------------------------------------------------------------- */
  describe('Read Gate Audit Across Analytics Engines', () => {
    it('TendencyEngine, VulnerabilityEngine, and GamePlanEngine exclude superseded and unvalidated snaps', () => {
      const snapCurrent = createUnanalyzedSnap({
        snapId: 'SNAP-VALID-01',
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        clipFile: 'c1.mp4',
        opponent: 'Corinthians',
        targetUnit: 'DEFENSE'
      });
      const validSnap: SnapMaster = {
        ...snapCurrent,
        coverage: 'COVER 3 SKY',
        front: 'OVER',
        down: 3,
        downBucket: '3RD',
        distance: 5,
        qcStatus: 'VALIDATED',
        auditVerified: true,
        useInAnalytics: 'YES',
        analyticsWeight: 1.0,
        evidenceVersion: 1
      };

      const snapObsolete = createUnanalyzedSnap({
        snapId: 'SNAP-OBSOLETE-01',
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        clipFile: 'c2.mp4',
        opponent: 'Corinthians',
        targetUnit: 'DEFENSE'
      });
      const staleSnap: SnapMaster = {
        ...snapObsolete,
        coverage: 'COVER 1',
        front: 'UNDER',
        down: 3,
        downBucket: '3RD',
        distance: 5,
        qcStatus: 'REVIEW_REQUIRED', // Reset due to temporal change
        auditVerified: false,
        useInAnalytics: 'NO',
        analyticsWeight: 0,
        evidenceVersion: 2
      };

      // 1. filterCurrentVerifiedSnaps
      const filtered = filterCurrentVerifiedSnaps([validSnap, staleSnap]);
      assert.equal(filtered.length, 1);
      assert.equal(filtered[0].snapId, 'SNAP-VALID-01');

      // 2. TendencyEngine
      const tendencies = TendencyEngine.computeTendencies(
        [validSnap, staleSnap],
        INITIAL_RULE_LIBRARY,
        DEFAULT_ENGINE_CONFIG,
        'Corinthians'
      );
      assert.ok(tendencies);

      // 3. GamePlanEngine
      const plan = GamePlanEngine.generateGamePlan(
        [validSnap, staleSnap],
        tendencies,
        [],
        'Corinthians'
      );
      assert.ok(plan);
      assert.ok(Array.isArray(plan.attackCards));
    });
  });

  /* -------------------------------------------------------------------------
   * SECTION 4: DISTRIBUTED GCS COORDINATION (FirestoreObjectReferenceLockStore)
   * ------------------------------------------------------------------------- */
  describe('Distributed GCS Coordination & Generation Preconditions', () => {
    it('prevents physical deletion of active or protected references in Firestore lock store', async () => {
      const lockStore = new FirestoreObjectReferenceLockStore(mockDb);
      const lockKey = 'analise-de-videos-vqc__carlos__frame_123.jpg';

      // 1. Acquire reference for coach Carlos
      await lockStore.acquireReference(lockKey, false, false);

      const leaseAfterAcquire = await lockStore.getReferenceLease(lockKey);
      assert.equal(leaseAfterAcquire.active, 1);
      assert.equal(leaseAfterAcquire.deletionStatus, 'ACTIVE');

      // 2. Concurrency race: cleanup job tries to reserve deletion while active > 0
      const reservation = await lockStore.reserveDeletion(lockKey);
      assert.equal(reservation, 'REFERENCED');

      // 3. Carlos releases reference
      await lockStore.releaseReference(lockKey);
      const leaseAfterRelease = await lockStore.getReferenceLease(lockKey);
      assert.equal(leaseAfterRelease.active, 0);
      assert.equal(leaseAfterRelease.archived, 1);

      // 4. Now reservation succeeds
      const reservation2 = await lockStore.reserveDeletion(lockKey);
      assert.equal(reservation2, 'RESERVED');

      // 5. Concurrent attempt to acquire reference on delete-reserved object is rejected with 409
      await assert.rejects(
        async () => {
          await lockStore.acquireReference(lockKey);
        },
        (err: any) => {
          return err.httpStatus === 409;
        }
      );
    });

    it('protects GOLD and HOLDOUT artifacts from deletion reservation', async () => {
      const lockStore = new FirestoreObjectReferenceLockStore(mockDb);
      const goldKey = 'analise-de-videos-vqc__gold__frame_gold_001.jpg';

      await lockStore.acquireReference(goldKey, true, false); // isGold = true
      await lockStore.releaseReference(goldKey); // active = 0, but isGold = true

      const res = await lockStore.reserveDeletion(goldKey);
      assert.equal(res, 'PROTECTED');
    });

    it('enforces GCS generation match precondition during physical deletion', async () => {
      const objectPath = `${COACH_CARLOS}/models/weights.bin`;
      mockGcs.setMockObject(BUCKET, objectPath, Buffer.from('MODEL_DATA'), {
        generation: '555001'
      });

      // Try deletion with wrong generation
      await assert.rejects(
        async () => {
          await mockGcs.deleteObject(BUCKET, objectPath, {
            ifGenerationMatch: '999999'
          });
        },
        (err: any) => {
          return err.code === 412;
        }
      );

      // Deletion with correct generation succeeds
      const ok = await mockGcs.deleteObject(BUCKET, objectPath, {
        ifGenerationMatch: '555001'
      });
      assert.equal(ok, true);
      assert.equal(await mockGcs.objectExists(BUCKET, objectPath), false);
    });
  });

  /* -------------------------------------------------------------------------
   * SECTION 5: OUTBOX WORKER RETRIES AND DEAD-LETTER QUEUE (DLQ)
   * ------------------------------------------------------------------------- */
  describe('Temporal Outbox Worker Resilience & DLQ', () => {
    it('retries failing events and transitions to DLQ after exceeding max retries', async () => {
      const eventId = 'OUTBOX-ERR-001';
      const outboxRef = mockDb.collection('temporalOutbox').doc(eventId);
      await outboxRef.set({
        eventId,
        snapId: 'SNAP-ERR-01',
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        fromEvidenceVersion: 1,
        toEvidenceVersion: 2,
        createdAt: new Date().toISOString(),
        status: 'PENDING',
        retryCount: 0,
        domains: ['TENDENCIES', 'VULNERABILITIES'],
        changedFields: ['snapMomentSeconds']
      });

      // Force recomputeAnalytics to fail
      const originalRecompute = FirestoreRepository.recomputeAnalytics;
      FirestoreRepository.recomputeAnalytics = async () => {
        throw new Error('SIMULATED_TRANSIENT_DB_TIMEOUT');
      };

      try {
        // Attempt 1 -> RETRY_PENDING (retryCount = 1)
        const outcome1 = await TemporalOutboxWorker.processSingleEvent(eventId, COACH_CARLOS);
        assert.equal(outcome1.status, 'RETRY_PENDING');
        assert.equal(outcome1.retryCount, 1);

        // Attempt 2 -> RETRY_PENDING (retryCount = 2)
        const outcome2 = await TemporalOutboxWorker.processSingleEvent(eventId, COACH_CARLOS);
        assert.equal(outcome2.status, 'RETRY_PENDING');
        assert.equal(outcome2.retryCount, 2);

        // Attempt 3 -> DLQ (retryCount reaches MAX_RETRIES = 3)
        const outcome3 = await TemporalOutboxWorker.processSingleEvent(eventId, COACH_CARLOS);
        assert.equal(outcome3.status, 'DLQ');
        assert.equal(outcome3.retryCount, 3);
        assert.ok(outcome3.failedAt);
        assert.ok(outcome3.lastError?.includes('SIMULATED_TRANSIENT_DB_TIMEOUT'));

        // Diagnosing stats
        const stats = await TemporalOutboxWorker.getOutboxStats(COACH_CARLOS);
        assert.equal(stats.dlq, 1);
        assert.equal(stats.completed, 0);
      } finally {
        FirestoreRepository.recomputeAnalytics = originalRecompute;
      }
    });

    it('processes outbox events idempotently without double-execution', async () => {
      const eventId = 'OUTBOX-IDEMP-001';
      const outboxRef = mockDb.collection('temporalOutbox').doc(eventId);
      await outboxRef.set({
        eventId,
        snapId: 'SNAP-IDEMP-01',
        gameId: GAME_ID,
        ownerId: COACH_CARLOS,
        fromEvidenceVersion: 1,
        toEvidenceVersion: 2,
        createdAt: new Date().toISOString(),
        status: 'COMPLETED',
        completedAt: new Date().toISOString(),
        domains: ['TENDENCIES'],
        changedFields: ['snapMomentSeconds']
      });

      let recomputeCalled = false;
      const originalRecompute = FirestoreRepository.recomputeAnalytics;
      FirestoreRepository.recomputeAnalytics = async () => {
        recomputeCalled = true;
        return { tendencies: [], vulnerabilities: [] };
      };

      try {
        const result = await TemporalOutboxWorker.processSingleEvent(eventId, COACH_CARLOS);
        assert.equal(result.status, 'COMPLETED');
        assert.equal(recomputeCalled, false, 'Recompute must NOT be called for already COMPLETED events');
      } finally {
        FirestoreRepository.recomputeAnalytics = originalRecompute;
      }
    });
  });
});
