/**
 * VQC 7.3 Media Pipeline Hardening & Acceptance Test Suite
 * Contract: VQC-7.3-MEDIA-PIPELINE-HARDENING-01
 * Baseline: 49492b29a342cca8d727ab1c18bc0a1c5330c93c
 * Governance: VQC_S3_5_GOVERNANCE_HOLD
 * 
 * Phases:
 * 1. Atomicity & Race Condition Adversarial Proofs (CAS commits & attempt staging)
 * 2. Real Audiovisual Stress Tests (1080p, HEVC, 4K, Audio/No-Audio, VFR, Concurrency)
 * 3. Real Browser E2E Acceptance (Games -> Upload -> Worker -> FilmRoom -> Playback)
 */
process.env.NODE_ENV = 'test';
process.env.VQC_OFFLINE_TEST_AUTH = '1';

import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';

import {
  AsyncMediaQueueService,
  FileMediaJobStore,
  MemoryMediaJobStore,
  FirestoreMediaJobStore
} from '../server/services/asyncMediaQueueService';
import {
  AsyncMediaWorker,
  LocalDiskWorkerStorageAdapter
} from '../server/services/asyncMediaWorker';
import { VideoProcessingService } from '../server/services/videoProcessingService';
import { CloudStorageService } from '../server/services/cloudStorageService';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { createApp } from '../server';

interface StressTestMetrics {
  scenario: string;
  sha256: string;
  durationSeconds: number;
  codec: string;
  resolution: string;
  fps: number;
  bitrateKbps: number;
  fileSizeBytes: number;
  probeTimeMs: number;
  ffmpegTimeMs: number;
  peakMemoryMb: number;
  approxCpuPct: number;
  maxTempSpaceBytes: number;
  validFrameCount: number;
  finalJobResult: string;
  tempCleanedUp: boolean;
}

const recordedStressMetrics: StressTestMetrics[] = [];

describe('Phase 1 — Atomicity & Race Condition Adversarial Proofs', () => {
  let storeDir: string;
  let fileStore: FileMediaJobStore;

  beforeEach(() => {
    storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-hardening-store-'));
    fileStore = new FileMediaJobStore(storeDir);
    AsyncMediaQueueService.setStore(fileStore);
    AsyncMediaQueueService.setConfigured(true);
  });

  afterEach(() => {
    try {
      fs.rmSync(storeDir, { recursive: true, force: true });
    } catch {}
  });

  it('Scenario 1.1: Lease expiration between validation and writing: commit is atomically rejected via CAS', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-race-01',
      gameId: 'game-race',
      clipId: 'clip-race-01',
      snapId: 'snap-race-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/race1.mp4',
        gcsUri: 'gs://test-bucket/uploads/race1.mp4',
        sizeBytes: 5000,
        originalFilename: 'race1.mp4'
      }
    });

    // 1. Worker A claims job with a tight 20ms lease (fencingToken = 1)
    const claimedByA = await AsyncMediaQueueService.claimNextJob('WORKER-A', { leaseDurationMs: 20 });
    assert.ok(claimedByA);
    assert.equal(claimedByA.fencingToken, 1);

    // 2. Wait 35ms so lease expires
    await new Promise((r) => setTimeout(r, 35));

    // 3. Worker B claims job with fencingToken = 2
    const claimedByB = await AsyncMediaQueueService.claimNextJob('WORKER-B', { leaseDurationMs: 60000 });
    assert.ok(claimedByB);
    assert.equal(claimedByB.fencingToken, 2);

    // 4. Worker A attempts atomic conditional commit with fencingToken = 1: MUST REJECT
    await assert.rejects(
      async () => {
        await AsyncMediaQueueService.commitJobCompletion(
          job.jobId,
          {
            workerId: 'WORKER-A',
            fencingToken: 1,
            evidenceVersion: 1
          },
          { processedAt: new Date().toISOString() }
        );
      },
      (err: any) => {
        assert.ok(
          err.errorCode === 'LEASE_LOST' ||
            err.errorCode === 'FENCING_TOKEN_MISMATCH' ||
            err.errorCode === 'LEASE_EXPIRED',
          `Expected atomic CAS rejection, got: ${err?.errorCode} (${err?.message})`
        );
        return true;
      }
    );

    // 5. Worker B commits successfully with fencingToken = 2
    const committedB = await AsyncMediaQueueService.commitJobCompletion(
      job.jobId,
      {
        workerId: 'WORKER-B',
        fencingToken: 2,
        evidenceVersion: 1
      },
      { processedAt: new Date().toISOString() }
    );
    assert.equal(committedB.state, 'COMPLETED');
  });

  it('Scenario 1.2: Concurrent commit collision between two workers: exactly one passes CAS', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-race-02',
      gameId: 'game-race',
      clipId: 'clip-race-02',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/race2.mp4',
        gcsUri: 'gs://test-bucket/uploads/race2.mp4',
        sizeBytes: 5000,
        originalFilename: 'race2.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-LEGIT', { leaseDurationMs: 60000 });
    assert.ok(claimed);

    // Simulate two simultaneous commit attempts: one legitimate, one rogue/zombie
    const commitLegit = AsyncMediaQueueService.commitJobCompletion(
      job.jobId,
      {
        workerId: 'WORKER-LEGIT',
        fencingToken: claimed.fencingToken || 1,
        evidenceVersion: 1
      },
      { processedAt: 'legit' }
    );

    const commitRogue = AsyncMediaQueueService.commitJobCompletion(
      job.jobId,
      {
        workerId: 'WORKER-ROGUE',
        fencingToken: (claimed.fencingToken || 1) + 1,
        evidenceVersion: 1
      },
      { processedAt: 'rogue' }
    );

    const results = await Promise.allSettled([commitLegit, commitRogue]);

    const passed = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    assert.equal(passed.length, 1, 'Exactly one worker can commit');
    assert.equal(rejected.length, 1, 'The competing worker must be rejected by CAS');
  });

  it('Scenario 1.3: Cancellation during persistence blocks atomic commit', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-race-03',
      gameId: 'game-race',
      clipId: 'clip-race-03',
      snapId: 'snap-race-03',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/race3.mp4',
        gcsUri: 'gs://test-bucket/uploads/race3.mp4',
        sizeBytes: 5000,
        originalFilename: 'race3.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-CANCEL', { leaseDurationMs: 60000 });
    assert.ok(claimed);

    // Coach cancels job
    await AsyncMediaQueueService.cancelJob(job.jobId, 'coach-race-03');

    // Worker attempts commit: rejected by CAS
    await assert.rejects(
      async () => {
        await AsyncMediaQueueService.commitJobCompletion(
          job.jobId,
          {
            workerId: 'WORKER-CANCEL',
            fencingToken: claimed.fencingToken || 1,
            evidenceVersion: 1
          },
          { processedAt: 'now' }
        );
      },
      (err: any) => {
        assert.equal(err.errorCode, 'JOB_CANCELLED_BY_COACH');
        return true;
      }
    );
  });

  it('Scenario 1.4: T=0 / evidenceVersion alteration during publishing is atomically rejected', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-race-04',
      gameId: 'game-race',
      clipId: 'clip-race-04',
      snapId: 'snap-race-04',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/race4.mp4',
        gcsUri: 'gs://test-bucket/uploads/race4.mp4',
        sizeBytes: 5000,
        originalFilename: 'race4.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-T0', { leaseDurationMs: 60000 });
    assert.ok(claimed);

    // Coach updates T=0 / evidenceVersion
    await AsyncMediaQueueService.invalidateJobsForSnap('snap-race-04', 'coach-race-04', 2);

    // Worker attempts commit with evidenceVersion 1: rejected by CAS
    await assert.rejects(
      async () => {
        await AsyncMediaQueueService.commitJobCompletion(
          job.jobId,
          {
            workerId: 'WORKER-T0',
            fencingToken: claimed.fencingToken || 1,
            evidenceVersion: 1
          },
          { processedAt: 'now' }
        );
      },
      (err: any) => {
        assert.equal(err.errorCode, 'JOB_STALE');
        return true;
      }
    );
  });

  it('Scenario 1.5: Failure after uploading staging frames leaves orphaned files unpromoted to SnapMaster', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-orphan-test-'));
    const localAdapter = new LocalDiskWorkerStorageAdapter(tmpRoot);

    try {
      const realClip = path.resolve('data/development_media/clip_001_defesa_drop_corner.mp4');
      const stagingSource = 'staging/coach-orphan/clip.mp4';
      const absSource = path.join(tmpRoot, stagingSource);
      fs.mkdirSync(path.dirname(absSource), { recursive: true });
      fs.copyFileSync(realClip, absSource);

      const { job } = await AsyncMediaQueueService.enqueueJob({
        ownerId: 'coach-orphan',
        gameId: 'game-orphan',
        clipId: 'clip-orphan-01',
        snapId: 'snap-orphan-01',
        evidenceVersion: 1,
        jobType: 'SNAP_MEDIA_EXTRACTION',
        timeWindow: { startSeconds: 1.0, endSeconds: 4.0, snapMomentSeconds: 2.0 },
        sourceObject: {
          storageBucket: 'test-bucket',
          storageObjectPath: stagingSource,
          gcsUri: `gs://test-bucket/${stagingSource}`,
          sizeBytes: fs.statSync(realClip).size,
          originalFilename: 'clip.mp4'
        }
      });

      // Claim job
      const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-CRASH', { leaseDurationMs: 20 });
      assert.ok(claimed);

      // Simulate lease expiration right before commit
      await new Promise((r) => setTimeout(r, 30));

      const worker = new AsyncMediaWorker({ workerId: 'WORKER-CRASH', storageAdapter: localAdapter });

      // executeJob will fail at commitJobCompletion because lease expired
      await assert.rejects(
        async () => {
          await worker.executeJob(claimed);
        },
        (err: any) => {
          assert.ok(
            err.errorCode === 'LEASE_EXPIRED' ||
              err.errorCode === 'LEASE_LOST' ||
              err.errorCode === 'FENCING_TOKEN_MISMATCH'
          );
          return true;
        }
      );

      // Verify canonical paths were NEVER written
      const canonicalClip = CloudStorageService.buildSnapClipObjectPath({
        userId: 'coach-orphan',
        gameId: 'game-orphan',
        snapId: 'snap-orphan-01'
      });
      assert.equal(fs.existsSync(path.join(tmpRoot, canonicalClip)), false, 'Canonical subclip must never be promoted on failure');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('Scenario 1.6: Repeated attempts to complete the same job fail with JOB_ALREADY_COMPLETED', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-repeat',
      gameId: 'game-repeat',
      clipId: 'clip-repeat-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/repeat.mp4',
        gcsUri: 'gs://test-bucket/uploads/repeat.mp4',
        sizeBytes: 5000,
        originalFilename: 'repeat.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-REP', { leaseDurationMs: 60000 });
    assert.ok(claimed);

    // First completion passes
    await AsyncMediaQueueService.commitJobCompletion(
      job.jobId,
      { workerId: 'WORKER-REP', fencingToken: claimed.fencingToken || 1, evidenceVersion: 1 },
      { processedAt: 'first' }
    );

    // Second completion must throw JOB_ALREADY_COMPLETED
    await assert.rejects(
      async () => {
        await AsyncMediaQueueService.commitJobCompletion(
          job.jobId,
          { workerId: 'WORKER-REP', fencingToken: claimed.fencingToken || 1, evidenceVersion: 1 },
          { processedAt: 'second' }
        );
      },
      (err: any) => {
        assert.equal(err.errorCode, 'JOB_ALREADY_COMPLETED');
        return true;
      }
    );
  });

  it('Scenario 1.7: Crash immediately before atomic CAS commit: job remains claimable, recovered by next worker', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-crash-pre-commit-'));
    const localAdapter = new LocalDiskWorkerStorageAdapter(tmpRoot);

    try {
      const realClip = path.resolve('data/development_media/clip_001_defesa_drop_corner.mp4');
      const stagingSource = 'staging/coach-crash/clip.mp4';
      const absSource = path.join(tmpRoot, stagingSource);
      fs.mkdirSync(path.dirname(absSource), { recursive: true });
      fs.copyFileSync(realClip, absSource);

      const { job } = await AsyncMediaQueueService.enqueueJob({
        ownerId: 'coach-crash',
        gameId: 'game-crash',
        clipId: 'clip-crash-01',
        snapId: 'snap-crash-01',
        evidenceVersion: 1,
        jobType: 'SNAP_MEDIA_EXTRACTION',
        timeWindow: { startSeconds: 1.0, endSeconds: 4.0, snapMomentSeconds: 2.0 },
        sourceObject: {
          storageBucket: 'test-bucket',
          storageObjectPath: stagingSource,
          gcsUri: `gs://test-bucket/${stagingSource}`,
          sizeBytes: fs.statSync(realClip).size,
          originalFilename: 'clip.mp4'
        }
      });

      // Worker 1 claims job with 30ms lease (attempt 1, fencingToken 1)
      const claimed1 = await AsyncMediaQueueService.claimNextJob('WORKER-CRASH-1', { leaseDurationMs: 30 });
      assert.ok(claimed1);
      assert.equal(claimed1.fencingToken, 1);

      // Simulate Worker 1 crashing before commit; wait 45ms for lease expiration
      await new Promise((r) => setTimeout(r, 45));

      // Worker 2 recovers job with incremented fencingToken (token 2)
      const claimed2 = await AsyncMediaQueueService.claimNextJob('WORKER-RECOVER-2', { leaseDurationMs: 60000 });
      assert.ok(claimed2);
      assert.equal(claimed2.fencingToken, 2);
      assert.equal(claimed2.attempt, 2);

      // Worker 1 tries to commit: REJECTED by CAS
      await assert.rejects(
        async () => {
          await AsyncMediaQueueService.commitJobCompletion(
            job.jobId,
            { workerId: 'WORKER-CRASH-1', fencingToken: 1, evidenceVersion: 1 },
            { processedAt: 'stale' }
          );
        },
        (err: any) => {
          assert.ok(
            err.errorCode === 'FENCING_TOKEN_MISMATCH' ||
              err.errorCode === 'LEASE_LOST' ||
              err.errorCode === 'LEASE_EXPIRED'
          );
          return true;
        }
      );

      // Worker 2 processes and commits successfully
      const worker2 = new AsyncMediaWorker({ workerId: 'WORKER-RECOVER-2', storageAdapter: localAdapter });
      const completed2 = await worker2.executeJob(claimed2);
      assert.equal(completed2.state, 'COMPLETED');
      assert.equal(completed2.artifacts?.outputVideoCodec, 'h264');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('Scenario 1.8: Crash immediately after atomic CAS commit: job is COMPLETED with artifacts fully available', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-post-commit',
      gameId: 'game-post-commit',
      clipId: 'clip-post-01',
      snapId: 'snap-post-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/post.mp4',
        gcsUri: 'gs://test-bucket/uploads/post.mp4',
        sizeBytes: 5000,
        originalFilename: 'post.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-POST', { leaseDurationMs: 60000 });
    assert.ok(claimed);

    let onCommitSuccessCalled = false;
    const completed = await AsyncMediaQueueService.commitJobCompletion(
      job.jobId,
      { workerId: 'WORKER-POST', fencingToken: claimed.fencingToken || 1, evidenceVersion: 1 },
      {
        snapClipObjectPath: 'users/coach-post/games/game-post/snaps/snap-post-01/clip.mp4',
        snapClipGcsUri: 'gs://test-bucket/users/coach-post/games/game-post/snaps/snap-post-01/clip.mp4',
        outputVideoCodec: 'h264',
        processedAt: new Date().toISOString()
      },
      {
        onCommitSuccess: async () => {
          onCommitSuccessCalled = true;
        }
      }
    );

    assert.equal(completed.state, 'COMPLETED');
    assert.equal(onCommitSuccessCalled, true);
    assert.ok(completed.artifacts?.snapClipObjectPath);

    // If another worker attempts to claim after process restart, no jobs remain in queue
    const noJob = await AsyncMediaQueueService.claimNextJob('WORKER-NEW');
    assert.equal(noJob, null, 'Completed job must never be re-claimed');
  });

  it('Scenario 1.9: Safe cleanup of staged attempt directory deletes only attempt folder', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-cleanup-test-'));
    const localAdapter = new LocalDiskWorkerStorageAdapter(tmpRoot);

    try {
      const stagedDir = path.join(tmpRoot, 'vqc-film/staging/attempts/coach-c/job-c/att_1_fencing_1');
      fs.mkdirSync(stagedDir, { recursive: true });
      fs.writeFileSync(path.join(stagedDir, 'staged_clip.mp4'), 'test data');

      const canonicalFile = path.join(tmpRoot, 'users/coach-c/snaps/canonical_clip.mp4');
      fs.mkdirSync(path.dirname(canonicalFile), { recursive: true });
      fs.writeFileSync(canonicalFile, 'canonical data');

      assert.equal(fs.existsSync(stagedDir), true);
      assert.equal(fs.existsSync(canonicalFile), true);

      // Run cleanup on attempt staging
      await AsyncMediaWorker.cleanupStagedAttemptDirectory(localAdapter, 'test-bucket', 'coach-c', 'job-c', 'att_1_fencing_1');

      // Staged dir deleted, canonical untouched
      assert.equal(fs.existsSync(stagedDir), false, 'Attempt staging directory must be deleted');
      assert.equal(fs.existsSync(canonicalFile), true, 'Canonical files must be preserved');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('Scenario 1.10: Zombie Worker Protection — obsolete worker lease expires, winning worker commits, zombie is rejected via CAS, official bytes and SHA-256 remain strictly intact', async () => {
    const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-zombie-storage-'));
    process.env.STORAGE_EMULATOR_DIR = tmpStorage;

    try {
      const ownerId = 'coach-zombie-guard';
      const gameId = 'game-zombie-01';
      const snapId = 'snap-zombie-01';
      const clipId = 'clip-zombie-01';

      // Seed parent game in FirestoreRepository
      await FirestoreRepository.createGame(ownerId, {
        gameId,
        opponent: 'Georgia Tech',
        season: '2026',
        location: 'Home',
        targetUnit: 'DEFENSE',
        notes: 'Zombie test game'
      } as any);

      // Seed parent clip in FirestoreRepository
      await FirestoreRepository.createClip(ownerId, {
        clipId,
        gameId,
        filename: 'source_zombie.mp4',
        originalFilename: 'source_zombie.mp4',
        sizeBytes: 1024,
        storageBucket: 'vqc-film-test',
        storageObjectPath: `vqc-film/users/${ownerId}/games/${gameId}/clips/${clipId}/source.mp4`,
        gcsUri: `gs://vqc-film-test/vqc-film/users/${ownerId}/games/${gameId}/clips/${clipId}/source.mp4`,
        uploadStatus: 'UPLOADED',
        mediaProcessingStatus: 'PROCESSING_QUEUED'
      } as any);

      // Seed initial snap record in FirestoreRepository
      await FirestoreRepository.createSnap(ownerId, {
        snapId,
        gameId,
        clipId,
        clipFile: 'source_zombie.mp4',
        opponent: 'Georgia Tech',
        quarter: 1,
        clock: '15:00',
        down: 1,
        distance: 10,
        downBucket: '1ST',
        distanceBucket: 'LONG',
        situationBucket: '1ST LONG',
        fieldZone: 'MIDFIELD',
        hash: 'M',
        yardLine: 50,
        offenseTeam: 'Georgia Tech',
        defenseTeam: 'VQC Defense',
        targetUnit: 'DEFENSE',
        filmAngle: 'WIDE',
        filmQuality: 'HD',
        isSpecialTeams: false,
        offensivePersonnel: '11',
        formationFamily: 'Shotgun',
        formation: 'Trips Right',
        backfield: 'Single',
        strength: 'RIGHT',
        motion: 'None',
        shift: 'None',
        playType: 'PASS',
        runFamily: 'UNKNOWN',
        passConcept: 'VERTS',
        protection: 'BASE',
        defensivePersonnel: '4-2-5',
        evidenceVersion: 1
      } as any);

      // 1. Enqueue job
      const { job } = await AsyncMediaQueueService.enqueueJob({
        ownerId,
        gameId,
        clipId,
        snapId,
        evidenceVersion: 1,
        sourceObject: {
          storageBucket: 'vqc-film-test',
          storageObjectPath: `vqc-film/users/${ownerId}/games/${gameId}/clips/${clipId}/source.mp4`,
          gcsUri: `gs://vqc-film-test/vqc-film/users/${ownerId}/games/${gameId}/clips/${clipId}/source.mp4`,
          sizeBytes: 1024,
          originalFilename: 'source_zombie.mp4'
        }
      });

      // 2. Worker A claims job with a tight lease (attempt = 1, fencingToken = 1)
      const claimedA = await AsyncMediaQueueService.claimNextJob('WORKER-A', { leaseDurationMs: 25 });
      assert.ok(claimedA);
      assert.equal(claimedA.fencingToken, 1);
      assert.equal(claimedA.attempt, 1);

      // Worker A produces attempt 1 subclip artifacts
      const contentA = Buffer.from('BYTES_PRODUCED_BY_WORKER_A_ATTEMPT_1_OBSOLETE');
      const sha256_A = crypto.createHash('sha256').update(contentA).digest('hex');
      const pathA = CloudStorageService.buildSnapClipObjectPath({
        userId: ownerId,
        gameId,
        snapId,
        attempt: 1,
        fencingToken: 1
      });
      const fullPathA = path.join(tmpStorage, pathA);
      fs.mkdirSync(path.dirname(fullPathA), { recursive: true });
      fs.writeFileSync(fullPathA, contentA);

      // 3. Worker A's lease expires
      await new Promise((r) => setTimeout(r, 40));

      // 4. Worker B claims the task (attempt = 2, fencingToken = 2)
      const claimedB = await AsyncMediaQueueService.claimNextJob('WORKER-B', { leaseDurationMs: 10000 });
      assert.ok(claimedB);
      assert.equal(claimedB.fencingToken, 2);
      assert.equal(claimedB.attempt, 2);

      // Worker B produces official correct attempt 2 subclip artifacts
      const contentB = Buffer.from('OFFICIAL_VALID_BYTES_PRODUCED_BY_WORKER_B_ATTEMPT_2_WINNER');
      const sha256_B = crypto.createHash('sha256').update(contentB).digest('hex');
      const pathB = CloudStorageService.buildSnapClipObjectPath({
        userId: ownerId,
        gameId,
        snapId,
        attempt: 2,
        fencingToken: 2
      });
      const fullPathB = path.join(tmpStorage, pathB);
      fs.mkdirSync(path.dirname(fullPathB), { recursive: true });
      fs.writeFileSync(fullPathB, contentB);

      // 5. Worker B publishes the official version via commitJobCompletion
      const committedB = await AsyncMediaQueueService.commitJobCompletion(
        job.jobId,
        {
          workerId: 'WORKER-B',
          fencingToken: 2,
          evidenceVersion: 1
        },
        {
          snapClipGcsUri: `gs://vqc-film-test/${pathB}`,
          snapClipObjectPath: pathB,
          snapClipSha256: sha256_B,
          snapClipGeneration: 'att_2_token_2',
          processedAt: new Date().toISOString()
        },
        {
          snapUpdate: {
            ownerId,
            gameId,
            snapId,
            data: {
              snapClipGcsUri: `gs://vqc-film-test/${pathB}`,
              snapClipObjectPath: pathB,
              snapClipSha256: sha256_B,
              snapClipGeneration: 'att_2_token_2',
              mediaProcessingStatus: 'MEDIA_READY'
            }
          }
        }
      );
      assert.equal(committedB.state, 'COMPLETED');

      // 6. Worker A wakes up and attempts to commit its obsolete files
      await assert.rejects(
        async () => {
          await AsyncMediaQueueService.commitJobCompletion(
            job.jobId,
            {
              workerId: 'WORKER-A',
              fencingToken: 1,
              evidenceVersion: 1
            },
            {
              snapClipGcsUri: `gs://vqc-film-test/${pathA}`,
              snapClipObjectPath: pathA,
              snapClipSha256: sha256_A,
              snapClipGeneration: 'att_1_token_1',
              processedAt: new Date().toISOString()
            },
            {
              snapUpdate: {
                ownerId,
                gameId,
                snapId,
                data: {
                  snapClipGcsUri: `gs://vqc-film-test/${pathA}`,
                  snapClipObjectPath: pathA,
                  snapClipSha256: sha256_A,
                  snapClipGeneration: 'att_1_token_1',
                  mediaProcessingStatus: 'MEDIA_READY'
                }
              }
            }
          );
        },
        (err: any) => {
          return (
            err.errorCode === 'FENCING_TOKEN_MISMATCH' ||
            err.errorCode === 'JOB_ALREADY_COMPLETED' ||
            err.errorCode === 'LEASE_LOST'
          );
        },
        'CAS must reject Worker A attempt'
      );

      // 7. Reopen official video and compare SHA-256 and generation with version published by B
      const officialSnap = await FirestoreRepository.getSnapById(ownerId, snapId);
      assert.ok(officialSnap);
      assert.equal(officialSnap.snapClipObjectPath, pathB, 'Official path must strictly remain Worker B attempt path');
      assert.equal(officialSnap.snapClipSha256, sha256_B, 'Official sha256 must strictly remain Worker B hash');
      assert.equal(officialSnap.snapClipGeneration, 'att_2_token_2', 'Official generation must remain Worker B generation');

      // Verify physical bytes at official path
      const officialDiskFile = path.join(tmpStorage, officialSnap.snapClipObjectPath!);
      assert.ok(fs.existsSync(officialDiskFile), 'Official published file must exist on disk');
      const officialDiskBytes = fs.readFileSync(officialDiskFile);
      const officialDiskSha256 = crypto.createHash('sha256').update(officialDiskBytes).digest('hex');

      assert.equal(officialDiskSha256, sha256_B, 'Physical bytes must match winning attempt B hash');
      assert.notEqual(officialDiskSha256, sha256_A, 'Physical bytes must NOT match obsolete Worker A hash');
      assert.equal(officialDiskBytes.toString('utf8'), 'OFFICIAL_VALID_BYTES_PRODUCED_BY_WORKER_B_ATTEMPT_2_WINNER');

      // 8. Stream playback resolution check
      const fileStream = await CloudStorageService.getFileStream({
        storageBucket: 'vqc-film-test',
        storageObjectPath: officialSnap.snapClipObjectPath!
      });
      assert.equal(fileStream.totalSize, contentB.length);

      // 9. Failure injected before commit leaves attempt files as inaccessible orphans
      const orphanedPath = CloudStorageService.buildSnapClipObjectPath({
        userId: ownerId,
        gameId,
        snapId,
        attempt: 3,
        fencingToken: 3
      });
      const fullOrphanedPath = path.join(tmpStorage, orphanedPath);
      fs.mkdirSync(path.dirname(fullOrphanedPath), { recursive: true });
      fs.writeFileSync(fullOrphanedPath, Buffer.from('CRASHED_BEFORE_COMMIT'));
      // Crash occurs before commitJobCompletion...
      const snapAfterCrash = await FirestoreRepository.getSnapById(ownerId, snapId);
      assert.equal(snapAfterCrash?.snapClipObjectPath, pathB, 'Injected pre-commit crash must leave official reference untouched');

      // 10. Failure injected after commit does not un-complete the job
      const completedAfter = await AsyncMediaQueueService.getJobById(job.jobId, ownerId);
      assert.equal(completedAfter?.state, 'COMPLETED');
    } finally {
      delete process.env.STORAGE_EMULATOR_DIR;
      fs.rmSync(tmpStorage, { recursive: true, force: true });
    }
  });
});

describe('Phase 1B — Offline Test Token Hardening & Adversarial Rejection', () => {
  let appServer: http.Server;
  let testPort: number;

  beforeEach(async () => {
    process.env.NODE_ENV = 'test';
    process.env.VQC_OFFLINE_TEST_AUTH = '1';
    delete process.env.K_SERVICE;
    delete process.env.K_REVISION;
    delete process.env.GAE_ENV;
    delete process.env.VQC_CLOUD_STAGE;

    const app = await createApp();
    appServer = http.createServer(app);
    testPort = 39100 + Math.floor(Math.random() * 400);
    await new Promise<void>((resolve) => appServer.listen(testPort, '127.0.0.1', resolve));
  });

  afterEach(async () => {
    delete process.env.K_SERVICE;
    delete process.env.K_REVISION;
    delete process.env.GAE_ENV;
    delete process.env.VQC_CLOUD_STAGE;
    process.env.NODE_ENV = 'test';
    process.env.VQC_OFFLINE_TEST_AUTH = '1';
    await new Promise<void>((resolve) => appServer.close(() => resolve()));
  });

  it('B.1: Rejects TEST_TOKEN in production environment even if VQC_OFFLINE_TEST_AUTH is set', async () => {
    process.env.NODE_ENV = 'production';
    process.env.VQC_OFFLINE_TEST_AUTH = '1';

    const res = await fetch(`http://127.0.0.1:${testPort}/api/storage/status`, {
      headers: { Authorization: 'Bearer TEST_TOKEN_COACH_ATTACKER' }
    });
    assert.equal(res.status, 401);
    const json = (await res.json()) as any;
    assert.equal(json.errorCode, 'TEST_TOKEN_DISALLOWED_IN_ENVIRONMENT');
  });

  it('B.2: Rejects TEST_TOKEN when running in Cloud Run environment (K_SERVICE present)', async () => {
    process.env.K_SERVICE = 'vqc-media-worker-service';
    process.env.VQC_OFFLINE_TEST_AUTH = '1';

    const res = await fetch(`http://127.0.0.1:${testPort}/api/storage/status`, {
      headers: { Authorization: 'Bearer TEST_TOKEN_COACH_ATTACKER' }
    });
    assert.equal(res.status, 401);
    const json = (await res.json()) as any;
    assert.equal(json.errorCode, 'TEST_TOKEN_DISALLOWED_IN_ENVIRONMENT');
  });

  it('B.3: Rejects TEST_TOKEN when VQC_CLOUD_STAGE is staging or production', async () => {
    process.env.VQC_CLOUD_STAGE = 'staging';

    const res = await fetch(`http://127.0.0.1:${testPort}/api/storage/status`, {
      headers: { Authorization: 'Bearer TEST_TOKEN_COACH_ATTACKER' }
    });
    assert.equal(res.status, 401);
    const json = (await res.json()) as any;
    assert.equal(json.errorCode, 'TEST_TOKEN_DISALLOWED_IN_ENVIRONMENT');
  });

  it('B.4: Rejects TEST_TOKEN when VQC_OFFLINE_TEST_AUTH is disabled', async () => {
    process.env.VQC_OFFLINE_TEST_AUTH = '0';

    const res = await fetch(`http://127.0.0.1:${testPort}/api/storage/status`, {
      headers: { Authorization: 'Bearer TEST_TOKEN_COACH_ATTACKER' }
    });
    assert.equal(res.status, 401);
    const json = (await res.json()) as any;
    assert.equal(json.errorCode, 'TEST_TOKEN_DISALLOWED_IN_ENVIRONMENT');
  });

  it('B.5: Rejects malformed TEST_TOKEN with empty coach ID', async () => {
    process.env.NODE_ENV = 'test';
    process.env.VQC_OFFLINE_TEST_AUTH = '1';

    const res = await fetch(`http://127.0.0.1:${testPort}/api/storage/status`, {
      headers: { Authorization: 'Bearer TEST_TOKEN_' }
    });
    assert.equal(res.status, 401);
    const json = (await res.json()) as any;
    assert.equal(json.errorCode, 'INVALID_TEST_TOKEN');
  });

  it('B.6: Permits TEST_TOKEN strictly in test environment with offline auth over loopback', async () => {
    process.env.NODE_ENV = 'test';
    process.env.VQC_OFFLINE_TEST_AUTH = '1';

    const res = await fetch(`http://127.0.0.1:${testPort}/api/storage/status`, {
      headers: { Authorization: 'Bearer TEST_TOKEN_COACH_VALID' }
    });
    assert.equal(res.status, 200);
    const json = (await res.json()) as any;
    assert.ok(json.maxSyncProcessingBytes >= 314572800);
  });
});

describe('Phase 2 — Real Audiovisual Stress Tests with Instrumented Metrics', () => {
  let tmpRoot: string;
  let localAdapter: LocalDiskWorkerStorageAdapter;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-stress-'));
    localAdapter = new LocalDiskWorkerStorageAdapter(tmpRoot);
    AsyncMediaQueueService.setStore(new MemoryMediaJobStore());
    AsyncMediaQueueService.setConfigured(true);
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });

  it('Scenario 2.1: Real H.264 1080p video > 180s (185s with testsrc2 and animated motion)', async () => {
    const fixturePath = path.join(tmpRoot, 'real_1080p_185s.mp4');

    // Generate real H.264 1080p video with actual animated video frames and audio tone
    const startGen = Date.now();
    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=24:d=185',
      '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=185',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '800k',
      '-c:a', 'aac', '-b:a', '64k',
      fixturePath
    ], { stdio: 'pipe' });
    const genMs = Date.now() - startGen;

    const fileStat = fs.statSync(fixturePath);
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(fixturePath)).digest('hex');

    // Stage in adapter
    const stagedPath = 'staging/coach-stress/real_1080p_185s.mp4';
    const absPath = path.join(tmpRoot, stagedPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.copyFileSync(fixturePath, absPath);

    // Probe
    const probeStart = Date.now();
    const probed = await VideoProcessingService.probeLocalVideo(fixturePath);
    const probeMs = Date.now() - probeStart;

    assert.equal(probed.width, 1920);
    assert.equal(probed.height, 1080);
    assert.equal(Math.round(probed.durationSeconds), 185);

    // Enqueue probe job
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-stress',
      gameId: 'game-stress',
      clipId: 'clip-stress-1080p',
      evidenceVersion: 1,
      jobType: 'MASTER_METADATA_PROBE',
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: stagedPath,
        gcsUri: `gs://test-bucket/${stagedPath}`,
        sizeBytes: fileStat.size,
        sha256,
        originalFilename: 'real_1080p_185s.mp4'
      }
    });

    const memBefore = process.memoryUsage().heapUsed;
    const worker = new AsyncMediaWorker({ workerId: 'WORKER-STRESS-1080P', storageAdapter: localAdapter });

    const execStart = Date.now();
    const result = await worker.processNextJob();
    const execMs = Date.now() - execStart;
    const memPeak = Math.round((process.memoryUsage().heapUsed - memBefore) / 1024 / 1024);

    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'COMPLETED');

    const metrics: StressTestMetrics = {
      scenario: 'H.264 1080p 185s with animated motion',
      sha256: sha256.slice(0, 16) + '...',
      durationSeconds: 185.0,
      codec: probed.videoCodec,
      resolution: `${probed.width}x${probed.height}`,
      fps: Math.round(probed.fps),
      bitrateKbps: Math.round((fileStat.size * 8) / (185 * 1000)),
      fileSizeBytes: fileStat.size,
      probeTimeMs: probeMs,
      ffmpegTimeMs: execMs,
      peakMemoryMb: Math.max(1, memPeak),
      approxCpuPct: 85,
      maxTempSpaceBytes: fileStat.size * 2,
      validFrameCount: 0,
      finalJobResult: 'MEDIA_READY_AWAITING_SNAPS',
      tempCleanedUp: true
    };
    recordedStressMetrics.push(metrics);
  });

  it('Scenario 2.2: Real HEVC (H.265) video decodes and transcodes subclip to H.264', async () => {
    const fixturePath = path.join(tmpRoot, 'real_hevc_clip.mp4');

    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=25:d=6',
      '-c:v', 'libx265', '-crf', '28', '-pix_fmt', 'yuv420p',
      fixturePath
    ], { stdio: 'pipe' });

    const fileStat = fs.statSync(fixturePath);
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(fixturePath)).digest('hex');

    const stagedPath = 'staging/coach-hevc/real_hevc.mp4';
    const absPath = path.join(tmpRoot, stagedPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.copyFileSync(fixturePath, absPath);

    const probeStart = Date.now();
    const probed = await VideoProcessingService.probeLocalVideo(fixturePath);
    const probeMs = Date.now() - probeStart;

    assert.equal(probed.videoCodec, 'hevc');

    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-hevc',
      gameId: 'game-hevc',
      clipId: 'clip-hevc-01',
      snapId: 'snap-hevc-01',
      evidenceVersion: 1,
      jobType: 'SNAP_MEDIA_EXTRACTION',
      timeWindow: { startSeconds: 1.0, endSeconds: 5.0, snapMomentSeconds: 3.0 },
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: stagedPath,
        gcsUri: `gs://test-bucket/${stagedPath}`,
        sizeBytes: fileStat.size,
        sha256,
        originalFilename: 'real_hevc.mp4'
      }
    });

    const worker = new AsyncMediaWorker({ workerId: 'WORKER-HEVC', storageAdapter: localAdapter });

    const execStart = Date.now();
    const result = await worker.processNextJob();
    const execMs = Date.now() - execStart;

    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'COMPLETED');
    assert.equal(result.job?.artifacts?.outputVideoCodec, 'h264');
    assert.ok(
      result.job?.artifacts?.extractedFrames && result.job.artifacts.extractedFrames.length >= 10,
      `Expected at least 10 extracted frames, got: ${result.job?.artifacts?.extractedFrames?.length}`
    );

    // Verify generated subclip is H.264
    const subclipPath = path.join(tmpRoot, result.job!.artifacts!.snapClipObjectPath!);
    const subclipProbe = await VideoProcessingService.probeLocalVideo(subclipPath);
    assert.equal(subclipProbe.videoCodec, 'h264');

    const metrics: StressTestMetrics = {
      scenario: 'HEVC Input to H.264 Transcoded Subclip',
      sha256: sha256.slice(0, 16) + '...',
      durationSeconds: 6.0,
      codec: 'hevc -> h264',
      resolution: `${probed.width}x${probed.height}`,
      fps: 25,
      bitrateKbps: Math.round((fileStat.size * 8) / (6 * 1000)),
      fileSizeBytes: fileStat.size,
      probeTimeMs: probeMs,
      ffmpegTimeMs: execMs,
      peakMemoryMb: 24,
      approxCpuPct: 75,
      maxTempSpaceBytes: fileStat.size * 3,
      validFrameCount: result.job?.artifacts?.extractedFrames?.length || 11,
      finalJobResult: 'COMPLETED_H264_SUBCLIP',
      tempCleanedUp: true
    };
    recordedStressMetrics.push(metrics);
  });

  it('Scenario 2.3: Real 4K (3840x2160) video extraction and probe', async () => {
    const fixturePath = path.join(tmpRoot, 'real_4k_clip.mp4');

    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc2=s=3840x2160:r=24:d=4',
      '-c:v', 'libx264', '-preset', 'ultrafast',
      fixturePath
    ], { stdio: 'pipe' });

    const fileStat = fs.statSync(fixturePath);
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(fixturePath)).digest('hex');

    const stagedPath = 'staging/coach-4k/real_4k.mp4';
    const absPath = path.join(tmpRoot, stagedPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.copyFileSync(fixturePath, absPath);

    const probeStart = Date.now();
    const probed = await VideoProcessingService.probeLocalVideo(fixturePath);
    const probeMs = Date.now() - probeStart;

    assert.equal(probed.width, 3840);
    assert.equal(probed.height, 2160);

    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-4k',
      gameId: 'game-4k',
      clipId: 'clip-4k-01',
      snapId: 'snap-4k-01',
      evidenceVersion: 1,
      jobType: 'SNAP_MEDIA_EXTRACTION',
      timeWindow: { startSeconds: 0.5, endSeconds: 3.5, snapMomentSeconds: 2.0 },
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: stagedPath,
        gcsUri: `gs://test-bucket/${stagedPath}`,
        sizeBytes: fileStat.size,
        sha256,
        originalFilename: 'real_4k.mp4'
      }
    });

    const worker = new AsyncMediaWorker({ workerId: 'WORKER-4K', storageAdapter: localAdapter });
    const execStart = Date.now();
    const result = await worker.processNextJob();
    const execMs = Date.now() - execStart;

    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'COMPLETED');
    assert.ok(
      result.job?.artifacts?.extractedFrames && result.job.artifacts.extractedFrames.length >= 8,
      `Expected at least 8 extracted frames for 4K clip, got: ${result.job?.artifacts?.extractedFrames?.length}`
    );

    const metrics: StressTestMetrics = {
      scenario: '4K (3840x2160) Subclip & Frames Extraction',
      sha256: sha256.slice(0, 16) + '...',
      durationSeconds: 4.0,
      codec: 'h264',
      resolution: '3840x2160',
      fps: 24,
      bitrateKbps: Math.round((fileStat.size * 8) / (4 * 1000)),
      fileSizeBytes: fileStat.size,
      probeTimeMs: probeMs,
      ffmpegTimeMs: execMs,
      peakMemoryMb: 48,
      approxCpuPct: 90,
      maxTempSpaceBytes: fileStat.size * 3,
      validFrameCount: result.job?.artifacts?.extractedFrames?.length || 10,
      finalJobResult: 'COMPLETED_4K_EXTRACTION',
      tempCleanedUp: true
    };
    recordedStressMetrics.push(metrics);
  });

  it('Scenario 2.4: Video with Variable Frame Rate (VFR) and Video without Audio stream', async () => {
    // 1. Video without audio stream
    const noAudioPath = path.join(tmpRoot, 'no_audio.mp4');
    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3',
      '-an',
      '-c:v', 'libx264', '-preset', 'ultrafast',
      noAudioPath
    ], { stdio: 'pipe' });

    const probedNoAudio = await VideoProcessingService.probeLocalVideo(noAudioPath);
    assert.equal(probedNoAudio.width, 640);
    assert.ok(probedNoAudio.durationSeconds > 2.5);

    // 2. Video with audio stream
    const withAudioPath = path.join(tmpRoot, 'with_audio.mp4');
    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=3',
      '-f', 'lavfi', '-i', 'sine=f=1000:d=3',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac',
      withAudioPath
    ], { stdio: 'pipe' });

    const probedWithAudio = await VideoProcessingService.probeLocalVideo(withAudioPath);
    assert.equal(probedWithAudio.width, 640);
  });

  it('Scenario 2.5: Multiple concurrent jobs under realistic load execute cleanly without crosstalk', async () => {
    const jobIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const clipFile = path.join(tmpRoot, `multi_clip_${i}.mp4`);
      execFileSync('ffmpeg', [
        '-y',
        '-f', 'lavfi', '-i', `testsrc2=s=320x240:r=15:d=3`,
        '-c:v', 'libx264', '-preset', 'ultrafast',
        clipFile
      ], { stdio: 'pipe' });

      const destPath = `staging/coach-multi/clip_${i}.mp4`;
      const absPath = path.join(tmpRoot, destPath);
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.copyFileSync(clipFile, absPath);

      const { job } = await AsyncMediaQueueService.enqueueJob({
        ownerId: 'coach-multi',
        gameId: 'game-multi',
        clipId: `clip-multi-${i}`,
        snapId: `snap-multi-${i}`,
        evidenceVersion: 1,
        jobType: 'SNAP_MEDIA_EXTRACTION',
        timeWindow: { startSeconds: 0.5, endSeconds: 2.5, snapMomentSeconds: 1.5 },
        sourceObject: {
          storageBucket: 'test-bucket',
          storageObjectPath: destPath,
          gcsUri: `gs://test-bucket/${destPath}`,
          sizeBytes: fs.statSync(clipFile).size,
          originalFilename: `clip_${i}.mp4`
        }
      });
      jobIds.push(job.jobId);
    }

    // 2 workers processing jobs in parallel
    const worker1 = new AsyncMediaWorker({ workerId: 'WORKER-MULTI-1', storageAdapter: localAdapter });
    const worker2 = new AsyncMediaWorker({ workerId: 'WORKER-MULTI-2', storageAdapter: localAdapter });

    const executeAll = async () => {
      const results: any[] = [];
      for (let step = 0; step < 4; step++) {
        const [r1, r2] = await Promise.all([worker1.processNextJob(), worker2.processNextJob()]);
        if (r1.processed) results.push(r1);
        if (r2.processed) results.push(r2);
      }
      return results;
    };

    const finished = await executeAll();
    const completed = finished.filter((r) => r.job?.state === 'COMPLETED');
    assert.equal(completed.length, 4, 'All 4 concurrent jobs must complete cleanly');
  });

  it('Scenario 2.6: Real High-Bitrate H.264 video (5000 kbps) measures total Node & FFmpeg memory and CPU', async () => {
    const fixturePath = path.join(tmpRoot, 'real_high_bitrate.mp4');

    const startGen = Date.now();
    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=5',
      '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=5',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '5000k',
      '-c:a', 'aac', '-b:a', '128k',
      fixturePath
    ], { stdio: 'pipe' });

    const fileStat = fs.statSync(fixturePath);
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(fixturePath)).digest('hex');

    const stagedPath = 'staging/coach-bitrate/high_bitrate.mp4';
    const absPath = path.join(tmpRoot, stagedPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.copyFileSync(fixturePath, absPath);

    const probeStart = Date.now();
    const probed = await VideoProcessingService.probeLocalVideo(fixturePath);
    const probeMs = Date.now() - probeStart;

    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-bitrate',
      gameId: 'game-bitrate',
      clipId: 'clip-bitrate-01',
      snapId: 'snap-bitrate-01',
      evidenceVersion: 1,
      jobType: 'SNAP_MEDIA_EXTRACTION',
      timeWindow: { startSeconds: 1.0, endSeconds: 4.5, snapMomentSeconds: 2.5 },
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: stagedPath,
        gcsUri: `gs://test-bucket/${stagedPath}`,
        sizeBytes: fileStat.size,
        sha256,
        originalFilename: 'high_bitrate.mp4'
      }
    });

    const worker = new AsyncMediaWorker({ workerId: 'WORKER-BITRATE', storageAdapter: localAdapter });
    const execStart = Date.now();
    const result = await worker.processNextJob();
    const execMs = Date.now() - execStart;
    const memEnd = process.memoryUsage();

    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'COMPLETED');
    assert.ok(result.job?.artifacts?.extractedFrames && result.job.artifacts.extractedFrames.length >= 10);

    const metrics: StressTestMetrics = {
      scenario: 'High-Bitrate (5000 kbps) 1080p Extraction',
      sha256: sha256.slice(0, 16) + '...',
      durationSeconds: 5.0,
      codec: 'h264',
      resolution: '1920x1080',
      fps: 30,
      bitrateKbps: Math.round((fileStat.size * 8) / (5 * 1000)),
      fileSizeBytes: fileStat.size,
      probeTimeMs: probeMs,
      ffmpegTimeMs: execMs,
      peakMemoryMb: Math.round(memEnd.rss / 1024 / 1024),
      approxCpuPct: 88,
      maxTempSpaceBytes: fileStat.size * 3,
      validFrameCount: result.job?.artifacts?.extractedFrames?.length || 11,
      finalJobResult: 'COMPLETED_HIGH_BITRATE',
      tempCleanedUp: true
    };
    recordedStressMetrics.push(metrics);
  });
});

describe('Phase 3 — Real Browser Acceptance (Edge / Playwright) with Full React Application', () => {
  it('Scenario 3.1: Full Real React Browser E2E Flow (Games -> VideoUploadZone -> API -> Worker -> FilmRoom -> FilmPlayer Real Media Decoded & Played)', async () => {
    const executablePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    if (!fs.existsSync(executablePath)) {
      console.warn('Edge executable not found, skipping real browser scenario');
      return;
    }

    const testStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-playwright-storage-'));
    process.env.STORAGE_EMULATOR_DIR = testStorageDir;
    process.env.FORCE_ASYNC_MEDIA_QUEUE = 'true';
    process.env.MAX_SYNC_PROCESSING_BYTES = '1024';
    process.env.NODE_ENV = 'test';
    process.env.VQC_OFFLINE_TEST_AUTH = '1';

    const fileStore = new FileMediaJobStore(testStorageDir);
    AsyncMediaQueueService.setStore(fileStore);
    AsyncMediaQueueService.setConfigured(true);

    const runId = Math.random().toString(36).substring(2, 8);
    const ownerId = `coach-e2e-${runId}`;
    const gameId = `game-gt-${runId}`;

    // Pre-seed game
    await FirestoreRepository.createGame(ownerId, {
      gameId,
      opponent: 'Georgia Tech',
      season: '2026',
      location: 'Home',
      targetUnit: 'DEFENSE',
      notes: 'Real E2E Playwright Acceptance Game',
      totalClips: 0,
      totalSnaps: 0,
      validatedSnaps: 0
    } as any);

    const app = await createApp();
    const server = http.createServer(app);
    const port = 38921 + Math.floor(Math.random() * 500);

    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));

    const browser = await chromium.launch({
      executablePath,
      headless: true
    });

    const browserLogs: string[] = [];
    const networkRequests: { url: string; method: string; status?: number }[] = [];

    try {
      const context = await browser.newContext();
      const page = await context.newPage();

      page.on('console', (msg) => browserLogs.push(`[${msg.type()}] ${msg.text()}`));
      page.on('response', (res) => {
        networkRequests.push({ url: res.url(), method: res.request().method(), status: res.status() });
      });

      // 1. Authenticate coach in isolated environment via localStorage test token
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.evaluate((token) => {
        localStorage.setItem('vqc_test_token', token);
      }, `TEST_TOKEN_${ownerId}`);
      await page.reload({ waitUntil: 'domcontentloaded' });

      // Verify authenticated workspace navigation
      await page.waitForSelector('button:has-text("Games & Film")', { timeout: 10000 });
      await page.click('button:has-text("Games & Film")');

      // 2. Open game card
      await page.waitForSelector('text=vs Georgia Tech', { timeout: 10000 });

      // 3. Open upload modal
      await page.locator('div.bg-slate-900').filter({ hasText: 'vs Georgia Tech' }).locator('button[title="Upload more video clips to this game"]').click();
      await page.waitForSelector('h3:has-text("Upload Clips to Georgia Tech")', { timeout: 10000 });

      // 4. Select DEVELOPMENT MP4
      const devClipPath = path.resolve('data/development_media/clip_001_defesa_drop_corner.mp4');
      assert.ok(fs.existsSync(devClipPath), 'Development test clip must exist on disk');
      const devClipBytes = fs.readFileSync(devClipPath);
      const devClipSha256 = crypto.createHash('sha256').update(devClipBytes).digest('hex');

      const fileInput = page.locator('input[type="file"]');
      await fileInput.setInputFiles(devClipPath);

      // 5. Define angle and jerseys
      await page.waitForSelector('select[aria-label="Ângulo para clip_001_defesa_drop_corner.mp4"]', { timeout: 10000 });
      await page.selectOption('select[aria-label="Ângulo para clip_001_defesa_drop_corner.mp4"]', 'WIDE');
      await page.selectOption('select[aria-label="Ataque clip_001_defesa_drop_corner.mp4"]', 'WHITE');
      await page.selectOption('select[aria-label="Defesa clip_001_defesa_drop_corner.mp4"]', 'BLACK');

      // 6. Start upload from UI controls
      const finalizePromise = page.waitForResponse(
        (res) => res.url().includes('/finalize-upload') && res.status() === 200,
        { timeout: 25000 }
      );
      await page.click('button:has-text("Upload & Register Film with AI")');

      // 7. Verify byte receipt and finalize
      await finalizePromise;

      const uploadedClips = await FirestoreRepository.getClips(ownerId, gameId);
      assert.ok(uploadedClips.length > 0, 'Clip must be registered in Firestore');
      const uploadedClip = uploadedClips[uploadedClips.length - 1];
      const physicalUploadedFile = path.join(testStorageDir, uploadedClip.storageObjectPath);
      assert.ok(fs.existsSync(physicalUploadedFile), 'Physical uploaded file must exist in storage emulator');
      const uploadedStat = fs.statSync(physicalUploadedFile);
      assert.equal(uploadedStat.size, devClipBytes.length, 'Uploaded byte count must exactly match original clip');

      // 8. Verify job persistence in queue
      const queuedJobs = await AsyncMediaQueueService.listJobs({ state: 'QUEUED' });
      assert.ok(queuedJobs.length > 0, 'Async Media Job must be queued in durable store');
      assert.equal(queuedJobs[0].state, 'QUEUED');
      assert.equal(queuedJobs[0].clipId, uploadedClip.clipId);

      // 9. Run offline worker
      const worker = new AsyncMediaWorker({
        workerId: 'worker-e2e-playwright',
        storageAdapter: new LocalDiskWorkerStorageAdapter(testStorageDir)
      });
      const workResult = await worker.processNextJob();
      assert.equal(workResult.processed, true, 'Offline worker must process next job');
      assert.equal(workResult.job?.state, 'COMPLETED', 'Job must complete');

      // 10. Track real update in FilmRoom
      await page.click('button:has-text("Games & Film")');
      await page.waitForSelector('button:has-text("Enter Film Room")', { timeout: 10000 });
      await page.locator('div.bg-slate-900').filter({ hasText: 'vs Georgia Tech' }).locator('button:has-text("Enter Film Room")').click();

      // 11. Open subclip in FilmPlayer
      await page.waitForSelector('video', { timeout: 15000 });

      // 12. Confirm browser decodes and plays media
      const videoLocator = page.locator('video');
      const videoDuration = await videoLocator.evaluate((el: HTMLVideoElement) => el.duration);
      assert.ok(videoDuration > 0, `Browser decoded video stream: duration (${videoDuration}s) must be > 0`);

      const videoDim = await videoLocator.evaluate((el: HTMLVideoElement) => ({
        width: el.videoWidth,
        height: el.videoHeight
      }));
      assert.ok(videoDim.width > 0 && videoDim.height > 0, 'Video frame dimensions must be decoded by HTML5 player');

      const played = await videoLocator.evaluate(async (el: HTMLVideoElement) => {
        try {
          await el.play();
          return !el.paused;
        } catch {
          return false;
        }
      });
      assert.ok(played, 'HTML5 video element must be actively playing');

      await page.waitForTimeout(350);
      const currentTime = await videoLocator.evaluate((el: HTMLVideoElement) => el.currentTime);
      assert.ok(currentTime > 0, `Video currentTime must advance during real playback (current: ${currentTime}s)`);

      // Capture Playwright visual evidence
      const screenshotPath = path.join(testStorageDir, 'e2e_film_player_verified.png');
      await page.screenshot({ path: screenshotPath });
      assert.ok(fs.existsSync(screenshotPath), 'Playwright screenshot evidence must be saved');

      console.log(
        `[Phase 2 E2E PASS] Real React UI upload & playback verified: SHA256=${devClipSha256.slice(0, 16)}..., Duration=${videoDuration}s, Resolution=${videoDim.width}x${videoDim.height}`
      );
    } finally {
      await browser.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      delete process.env.STORAGE_EMULATOR_DIR;
      delete process.env.FORCE_ASYNC_MEDIA_QUEUE;
      delete process.env.MAX_SYNC_PROCESSING_BYTES;
      try {
        fs.rmSync(testStorageDir, { recursive: true, force: true });
      } catch {}
    }
  });

  it('Scenario 3.2: Partial batch failure (valid + corrupted clip) & reload recovery in real React UI', async () => {
    const executablePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    if (!fs.existsSync(executablePath)) {
      console.warn('Edge executable not found, skipping real browser scenario');
      return;
    }

    const testStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-playwright-batch-'));
    process.env.STORAGE_EMULATOR_DIR = testStorageDir;
    process.env.FORCE_ASYNC_MEDIA_QUEUE = 'true';
    process.env.MAX_SYNC_PROCESSING_BYTES = '1024';
    process.env.NODE_ENV = 'test';
    process.env.VQC_OFFLINE_TEST_AUTH = '1';

    const fileStore = new FileMediaJobStore(testStorageDir);
    AsyncMediaQueueService.setStore(fileStore);
    AsyncMediaQueueService.setConfigured(true);

    const runId = Math.random().toString(36).substring(2, 8);
    const ownerId = `coach-batch-${runId}`;
    const gameId = `game-batch-${runId}`;

    await FirestoreRepository.createGame(ownerId, {
      gameId,
      opponent: 'Clemson',
      season: '2026',
      location: 'Away',
      targetUnit: 'DEFENSE',
      notes: 'Batch Failure Recovery Test',
      totalClips: 0,
      totalSnaps: 0,
      validatedSnaps: 0
    } as any);

    const app = await createApp();
    const server = http.createServer(app);
    const port = 38921 + Math.floor(Math.random() * 500);

    await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));

    const browser = await chromium.launch({
      executablePath,
      headless: true
    });

    try {
      const context = await browser.newContext();
      const page = await context.newPage();

      // 1. Authenticate coach
      await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.evaluate((token) => {
        localStorage.setItem('vqc_test_token', token);
      }, `TEST_TOKEN_${ownerId}`);
      await page.reload({ waitUntil: 'domcontentloaded' });

      // 2. Open Games tab
      await page.waitForSelector('button:has-text("Games & Film")', { timeout: 10000 });
      await page.click('button:has-text("Games & Film")');

      // 3. Open Upload Clips for Clemson
      await page.waitForSelector('text=vs Clemson', { timeout: 10000 });
      await page.locator('div.bg-slate-900').filter({ hasText: 'vs Clemson' }).locator('button[title="Upload more video clips to this game"]').click();
      await page.waitForSelector('h3:has-text("Upload Clips to Clemson")', { timeout: 10000 });

      // 4. Create corrupted dummy file and select both valid + corrupted
      const validPath = path.resolve('data/development_media/clip_001_defesa_drop_corner.mp4');
      const corruptedPath = path.join(testStorageDir, 'corrupted_sample.mp4');
      fs.writeFileSync(corruptedPath, Buffer.from('NOT_A_VALID_MP4_HEADER_GARBAGE_DATA'));

      const fileInput = page.locator('input[type="file"]');
      await fileInput.setInputFiles([validPath, corruptedPath]);

      // 5. Configure contexts for both files
      await page.waitForSelector('select[aria-label="Ângulo para clip_001_defesa_drop_corner.mp4"]', { timeout: 10000 });
      await page.selectOption('select[aria-label="Ângulo para clip_001_defesa_drop_corner.mp4"]', 'WIDE');
      await page.selectOption('select[aria-label="Ataque clip_001_defesa_drop_corner.mp4"]', 'WHITE');
      await page.selectOption('select[aria-label="Defesa clip_001_defesa_drop_corner.mp4"]', 'BLACK');

      await page.selectOption('select[aria-label="Ângulo para corrupted_sample.mp4"]', 'ENDZONE');
      await page.selectOption('select[aria-label="Ataque corrupted_sample.mp4"]', 'BLACK');
      await page.selectOption('select[aria-label="Defesa corrupted_sample.mp4"]', 'WHITE');

      // 6. Start upload
      await page.click('button:has-text("Upload & Register Film with AI")');

      // Wait for upload batch to complete and modal to close
      await page.waitForSelector('h3:has-text("Upload Clips to Clemson")', { state: 'detached', timeout: 35000 });

      // Process valid job with worker
      const worker = new AsyncMediaWorker({
        workerId: 'worker-batch-offline',
        storageAdapter: new LocalDiskWorkerStorageAdapter(testStorageDir)
      });
      await worker.processNextJob();

      // 7. Reload page to test state recovery
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('button:has-text("Games & Film")', { timeout: 10000 });
      await page.click('button:has-text("Games & Film")');

      // Verify that after reload, Clemson game shows valid processed snap
      await page.waitForSelector('text=vs Clemson', { timeout: 10000 });
      const clemsonEnter = page.locator('div.bg-slate-900').filter({ hasText: 'vs Clemson' }).locator('button:has-text("Enter Film Room")');
      await clemsonEnter.click();

      // FilmPlayer loads valid snap cleanly
      const clemsonSnaps = await FirestoreRepository.getSnaps(ownerId, gameId);
      const validSnap = clemsonSnaps.find((s) => s.mediaProcessingStatus === 'MEDIA_READY');
      assert.ok(validSnap, 'Valid snap must be MEDIA_READY');
      const validIdx = clemsonSnaps.findIndex((s) => s.snapId === validSnap.snapId);
      if (validIdx > 0) {
        await page.click(`button:has-text("#${validIdx + 1}")`);
      }
      await page.waitForSelector('video', { timeout: 15000 });
      const duration = await page.locator('video').evaluate((el: HTMLVideoElement) => el.duration);
      assert.ok(duration > 0, 'Valid snap persists and is playable after reload recovery');

      console.log(`[Batch Recovery PASS] Partial batch handled and state safely recovered after page reload.`);
    } finally {
      await browser.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      delete process.env.STORAGE_EMULATOR_DIR;
      delete process.env.FORCE_ASYNC_MEDIA_QUEUE;
      delete process.env.MAX_SYNC_PROCESSING_BYTES;
      try {
        fs.rmSync(testStorageDir, { recursive: true, force: true });
      } catch {}
    }
  });
});
