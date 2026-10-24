/**
 * VQC 7.3 Async Media Worker Test Suite
 * Contract: VQC-7.3-ASYNC-MEDIA-WORKER-01
 * 
 * Verifies durable job queue, exclusive leases, worker concurrency,
 * exponential backoff, retry, failure recovery, master video probe,
 * multitenant isolation, and real FFmpeg/FFprobe media processing.
 */
import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {
  AsyncMediaQueueService,
  MemoryMediaJobStore
} from '../server/services/asyncMediaQueueService';
import {
  AsyncMediaWorker,
  LocalDiskWorkerStorageAdapter
} from '../server/services/asyncMediaWorker';
import { VideoProcessingService } from '../server/services/videoProcessingService';
import { DeploymentConfig } from '../server/config/deploymentConfig';

describe('VQC 7.3 Async Media Worker: Queue, Leases & Concurrency', () => {
  let memoryStore: MemoryMediaJobStore;

  beforeEach(() => {
    memoryStore = new MemoryMediaJobStore();
    AsyncMediaQueueService.setStore(memoryStore);
    AsyncMediaQueueService.setConfigured(true);
  });

  it('Scenario 1: Short video within sync processing envelope is allowed directly', () => {
    const sizeBytes = 10 * 1024 * 1024; // 10 MiB
    const durationSeconds = 12.5;
    const envelope = VideoProcessingService.checkSyncProcessingEnvelope(sizeBytes, durationSeconds);

    assert.equal(envelope.allowed, true);
    assert.equal(envelope.status, 'OK');
  });

  it('Scenario 2: Oversized video (>300 MiB) or long duration (>180s) triggers async requirement', () => {
    const oversizedBytes = 350 * 1024 * 1024; // 350 MiB
    const envelopeSize = VideoProcessingService.checkSyncProcessingEnvelope(oversizedBytes, 10);
    assert.equal(envelopeSize.allowed, false);
    assert.equal(envelopeSize.status, 'PROCESSING_REQUIRES_ASYNC_WORKER');

    const longDuration = 240; // 240s
    const envelopeDuration = VideoProcessingService.checkSyncProcessingEnvelope(50 * 1024 * 1024, longDuration);
    assert.equal(envelopeDuration.allowed, false);
    assert.equal(envelopeDuration.status, 'PROCESSING_REQUIRES_ASYNC_WORKER');
  });

  it('Scenario 3: Enqueues media job with stable ID and deduplicates identical requests', async () => {
    const params = {
      ownerId: 'coach-123',
      gameId: 'game-001',
      clipId: 'clip-001',
      snapId: 'snap-001',
      evidenceVersion: 1,
      timeWindow: { startSeconds: 2.0, endSeconds: 8.0, snapMomentSeconds: 4.0 },
      sourceObject: {
        storageBucket: 'analise-de-videos-vqc',
        storageObjectPath: 'staging/coach-123/clip-001.mp4',
        gcsUri: 'gs://analise-de-videos-vqc/staging/coach-123/clip-001.mp4',
        sizeBytes: 400 * 1024 * 1024,
        originalFilename: 'FullGame_Q1.mp4'
      }
    };

    const first = await AsyncMediaQueueService.enqueueJob(params);
    assert.equal(first.isDuplicate, false);
    assert.equal(first.job.state, 'QUEUED');
    assert.equal(first.job.stage, 'ENQUEUED');
    assert.ok(first.job.jobId.startsWith('JOB-'));

    // Second call with identical params must return existing job without creating duplicate
    const second = await AsyncMediaQueueService.enqueueJob(params);
    assert.equal(second.isDuplicate, true);
    assert.equal(second.job.jobId, first.job.jobId);

    const allJobs = await AsyncMediaQueueService.listJobs({ ownerId: 'coach-123' });
    assert.equal(allJobs.length, 1, 'Only one job should exist in queue');
  });

  it('Scenario 4: Two concurrent workers compete for jobs; only one acquires lease', async () => {
    await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-1',
      gameId: 'game-1',
      clipId: 'clip-1',
      snapId: 'snap-1',
      sourceObject: {
        storageBucket: 'bucket',
        storageObjectPath: 'clip.mp4',
        gcsUri: 'gs://bucket/clip.mp4',
        sizeBytes: 1000,
        originalFilename: 'c.mp4'
      }
    });

    const [claimA, claimB] = await Promise.all([
      AsyncMediaQueueService.claimNextJob('WORKER-ALPHA', { leaseDurationMs: 60000 }),
      AsyncMediaQueueService.claimNextJob('WORKER-BETA', { leaseDurationMs: 60000 })
    ]);

    // Exactly one worker must claim the job, the other receives null
    const claimedOne = (claimA !== null && claimB === null) || (claimA === null && claimB !== null);
    assert.ok(claimedOne, 'Exactly one worker must acquire exclusive lease');

    const winner = claimA || claimB;
    assert.equal(winner?.state, 'CLAIMED');
    assert.ok(winner?.leaseWorkerId === 'WORKER-ALPHA' || winner?.leaseWorkerId === 'WORKER-BETA');
    assert.equal(winner?.attempt, 1);
  });

  it('Scenario 5: Sequential execution of 10 jobs without losing tasks', async () => {
    for (let i = 1; i <= 10; i++) {
      await AsyncMediaQueueService.enqueueJob({
        ownerId: 'coach-seq',
        gameId: 'game-seq',
        clipId: `clip-${i}`,
        snapId: `snap-${i}`,
        sourceObject: {
          storageBucket: 'bucket',
          storageObjectPath: `clip-${i}.mp4`,
          gcsUri: `gs://bucket/clip-${i}.mp4`,
          sizeBytes: 1000,
          originalFilename: `clip-${i}.mp4`
        }
      });
    }

    const claimedJobs: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const job = await AsyncMediaQueueService.claimNextJob(`WORKER-${i}`, { leaseDurationMs: 30000 });
      assert.ok(job, `Job ${i} should be claimed`);
      claimedJobs.push(job.jobId);
      await AsyncMediaQueueService.completeJob(job.jobId, `WORKER-${i}`, {
        processedAt: new Date().toISOString()
      });
    }

    assert.equal(claimedJobs.length, 10);
    assert.equal(new Set(claimedJobs).size, 10);

    const empty = await AsyncMediaQueueService.claimNextJob('WORKER-IDLE');
    assert.equal(empty, null, 'No remaining jobs in queue');
  });

  it('Scenario 6: Abandoned job recovery after lease expires', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-crash',
      gameId: 'game-crash',
      clipId: 'clip-crash',
      snapId: 'snap-crash',
      sourceObject: {
        storageBucket: 'bucket',
        storageObjectPath: 'crash.mp4',
        gcsUri: 'gs://bucket/crash.mp4',
        sizeBytes: 500,
        originalFilename: 'crash.mp4'
      }
    });

    // Worker 1 claims job with a lease that immediately expires in the past
    const claimed1 = await AsyncMediaQueueService.claimNextJob('CRASHED-WORKER', { leaseDurationMs: -1000 });
    assert.ok(claimed1);
    assert.equal(claimed1.leaseWorkerId, 'CRASHED-WORKER');
    assert.equal(claimed1.attempt, 1);

    // Worker 2 polls queue and detects abandoned job
    const reclaimed = await AsyncMediaQueueService.claimNextJob('RECOVERY-WORKER', { leaseDurationMs: 60000 });
    assert.ok(reclaimed);
    assert.equal(reclaimed.jobId, job.jobId);
    assert.equal(reclaimed.leaseWorkerId, 'RECOVERY-WORKER');
    assert.equal(reclaimed.attempt, 2, 'Attempt count must increment on recovery');
  });

  it('Scenario 7: Transient failure triggers exponential backoff; permanent failure after max attempts', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-retry',
      gameId: 'game-retry',
      clipId: 'clip-retry',
      snapId: 'snap-retry',
      maxAttempts: 2,
      sourceObject: {
        storageBucket: 'bucket',
        storageObjectPath: 'retry.mp4',
        gcsUri: 'gs://bucket/retry.mp4',
        sizeBytes: 1000,
        originalFilename: 'retry.mp4'
      }
    });

    // Attempt 1: Transient error
    const claim1 = await AsyncMediaQueueService.claimNextJob('WORKER-RETRY');
    assert.ok(claim1);
    const failed1 = await AsyncMediaQueueService.failJob(claim1.jobId, 'WORKER-RETRY', {
      errorCode: 'NETWORK_TIMEOUT',
      errorMessage: 'Temporary network disconnect during download',
      retryable: true
    });

    assert.equal(failed1.state, 'FAILED_RETRYABLE');
    assert.ok(failed1.nextAttemptAfter);

    // Force time advance by setting nextAttemptAfter in past
    await memoryStore.updateJob(job.jobId, { nextAttemptAfter: new Date(Date.now() - 1000).toISOString() });

    // Attempt 2: Second failure hits maxAttempts (2) -> FAILED_PERMANENT
    const claim2 = await AsyncMediaQueueService.claimNextJob('WORKER-RETRY-2');
    assert.ok(claim2);
    assert.equal(claim2.attempt, 2);

    const failed2 = await AsyncMediaQueueService.failJob(claim2.jobId, 'WORKER-RETRY-2', {
      errorCode: 'STORAGE_UNAVAILABLE',
      errorMessage: 'Failed second attempt',
      retryable: true
    });

    assert.equal(failed2.state, 'FAILED_PERMANENT');
    assert.ok(failed2.failedAt);
  });

  it('Scenario 8: Coach cancels job in queue or processing', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-cancel',
      gameId: 'game-cancel',
      clipId: 'clip-cancel',
      sourceObject: {
        storageBucket: 'bucket',
        storageObjectPath: 'cancel.mp4',
        gcsUri: 'gs://bucket/cancel.mp4',
        sizeBytes: 1000,
        originalFilename: 'cancel.mp4'
      }
    });

    const cancelled = await AsyncMediaQueueService.cancelJob(job.jobId, 'coach-cancel');
    assert.equal(cancelled.state, 'CANCELLED');
    assert.equal(cancelled.errorCode, 'JOB_CANCELLED_BY_COACH');

    // Worker should not pick up cancelled jobs
    const claim = await AsyncMediaQueueService.claimNextJob('WORKER-ANY');
    assert.equal(claim, null);
  });

  it('Scenario 9: Invalidation when evidenceVersion changes (STALE jobs)', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-v1',
      gameId: 'game-v1',
      clipId: 'clip-v1',
      snapId: 'snap-stale-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'bucket',
        storageObjectPath: 'v1.mp4',
        gcsUri: 'gs://bucket/v1.mp4',
        sizeBytes: 1000,
        originalFilename: 'v1.mp4'
      }
    });

    const invalidated = await AsyncMediaQueueService.invalidateJobsForSnap('snap-stale-01', 'coach-v1', 2);
    assert.equal(invalidated, 1);

    const updated = await AsyncMediaQueueService.getJobById(job.jobId);
    assert.equal(updated?.state, 'STALE');
    assert.equal(updated?.errorCode, 'EVIDENCE_VERSION_SUPERSEDED');
  });

  it('Scenario 10: Multitenant isolation (Coach A cannot claim or cancel Coach B jobs)', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-A',
      gameId: 'game-A',
      clipId: 'clip-A',
      sourceObject: {
        storageBucket: 'bucket',
        storageObjectPath: 'coachA.mp4',
        gcsUri: 'gs://bucket/coachA.mp4',
        sizeBytes: 1000,
        originalFilename: 'coachA.mp4'
      }
    });

    // Coach B cannot view Coach A's job
    const viewB = await AsyncMediaQueueService.getJobById(job.jobId, 'coach-B');
    assert.equal(viewB, null);

    // Coach B cannot cancel Coach A's job
    await assert.rejects(
      AsyncMediaQueueService.cancelJob(job.jobId, 'coach-B'),
      /Unauthorized/
    );

    // Worker scoped to Coach B cannot claim Coach A's job
    const claimB = await AsyncMediaQueueService.claimNextJob('WORKER-B', { ownerId: 'coach-B' });
    assert.equal(claimB, null);

    // Worker scoped to Coach A claims it successfully
    const claimA = await AsyncMediaQueueService.claimNextJob('WORKER-A', { ownerId: 'coach-A' });
    assert.ok(claimA);
    assert.equal(claimA.ownerId, 'coach-A');
  });

  it('Scenario 11: Queue backend unavailable falls back safely without discarding data', () => {
    AsyncMediaQueueService.setConfigured(false);
    assert.equal(AsyncMediaQueueService.isQueueAvailable(), false);

    assert.rejects(
      AsyncMediaQueueService.enqueueJob({
        ownerId: 'coach-fail',
        gameId: 'g',
        clipId: 'c',
        sourceObject: {
          storageBucket: 'b',
          storageObjectPath: 'p',
          gcsUri: 'gs://b/p',
          sizeBytes: 100,
          originalFilename: 'f'
        }
      }),
      /unavailable/
    );
  });
});

describe('VQC 7.3 Async Media Worker: End-to-End Processing on Real Media', () => {
  let memoryStore: MemoryMediaJobStore;
  let localAdapter: LocalDiskWorkerStorageAdapter;
  let tmpRoot: string;

  beforeEach(() => {
    memoryStore = new MemoryMediaJobStore();
    AsyncMediaQueueService.setStore(memoryStore);
    AsyncMediaQueueService.setConfigured(true);

    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-worker-e2e-'));
    localAdapter = new LocalDiskWorkerStorageAdapter(tmpRoot);
  });

  it('Scenario 12: Processes SNAP_MEDIA_EXTRACTION on real video clip with FFmpeg & FFprobe', async () => {
    const realClipPath = path.resolve('data/development_media/clip_001_defesa_drop_corner.mp4');
    assert.ok(fs.existsSync(realClipPath), 'Real video clip missing');

    const destStoragePath = 'staging/coach-e2e/clip_001.mp4';
    const absStoragePath = path.join(tmpRoot, destStoragePath);
    fs.mkdirSync(path.dirname(absStoragePath), { recursive: true });
    fs.copyFileSync(realClipPath, absStoragePath);

    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-e2e',
      gameId: 'game-e2e',
      clipId: 'clip-real-01',
      snapId: 'snap-real-01',
      evidenceVersion: 1,
      jobType: 'SNAP_MEDIA_EXTRACTION',
      timeWindow: {
        startSeconds: 2.0,
        endSeconds: 7.0,
        snapMomentSeconds: 4.0
      },
      sourceObject: {
        storageBucket: 'vqc-test-bucket',
        storageObjectPath: destStoragePath,
        gcsUri: `gs://vqc-test-bucket/${destStoragePath}`,
        sizeBytes: fs.statSync(realClipPath).size,
        originalFilename: 'clip_001_defesa_drop_corner.mp4'
      }
    });

    const worker = new AsyncMediaWorker({
      workerId: 'WORKER-REAL-TEST',
      storageAdapter: localAdapter
    });

    const result = await worker.processNextJob();
    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'COMPLETED');
    assert.equal(result.job?.stage, 'COMPLETED');
    assert.ok(result.job?.artifacts?.snapClipGcsUri);
    assert.equal(result.job?.artifacts?.extractedFrames?.length, 12);
    assert.equal(result.job?.artifacts?.outputVideoCodec, 'h264');

    // Verify subclip was saved on disk
    const savedSubclip = path.join(tmpRoot, result.job!.artifacts!.snapClipObjectPath!);
    assert.ok(fs.existsSync(savedSubclip), 'Subclip must be persisted');
    assert.ok(fs.statSync(savedSubclip).size > 50000, 'Subclip size must be non-trivial');

    // Verify all 12 frames were saved with valid JPEG magic bytes
    for (const frame of result.job!.artifacts!.extractedFrames!) {
      const frameFile = path.join(tmpRoot, frame.storageObjectPath);
      assert.ok(fs.existsSync(frameFile), `Frame file missing: ${frameFile}`);
      const header = fs.readFileSync(frameFile).slice(0, 3);
      assert.equal(header[0], 0xff);
      assert.equal(header[1], 0xd8);
      assert.equal(header[2], 0xff);
    }
  });

  it('Scenario 13: Processes MASTER_METADATA_PROBE on long video without creating fake snaps', async () => {
    const realClipPath = path.resolve('data/development_media/clip_002_defesa_vertical_shot.mp4');
    const destStoragePath = 'staging/coach-probe/fullgame.mp4';
    const absStoragePath = path.join(tmpRoot, destStoragePath);
    fs.mkdirSync(path.dirname(absStoragePath), { recursive: true });
    fs.copyFileSync(realClipPath, absStoragePath);

    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-probe',
      gameId: 'game-probe',
      clipId: 'clip-master-01',
      jobType: 'MASTER_METADATA_PROBE',
      sourceObject: {
        storageBucket: 'vqc-test-bucket',
        storageObjectPath: destStoragePath,
        gcsUri: `gs://vqc-test-bucket/${destStoragePath}`,
        sizeBytes: fs.statSync(realClipPath).size,
        originalFilename: 'FullGame_All22.mp4'
      }
    });

    const worker = new AsyncMediaWorker({
      workerId: 'WORKER-PROBE-TEST',
      storageAdapter: localAdapter
    });

    const result = await worker.processNextJob();
    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'COMPLETED');
    assert.equal(result.job?.stage, 'COMPLETED');
    assert.ok(result.job?.artifacts?.probedMetadata);
    assert.equal(result.job?.artifacts?.probedMetadata?.videoCodec, 'h264');
    assert.equal(result.job?.artifacts?.snapClipGcsUri, undefined, 'Master probe must NOT create snap subclip');
  });

  it('Scenario 14: Corrupted file fails permanently with FFPROBE_FAILED (fail-closed)', async () => {
    const corruptDestPath = 'staging/coach-corrupt/garbage.mp4';
    const absCorruptPath = path.join(tmpRoot, corruptDestPath);
    fs.mkdirSync(path.dirname(absCorruptPath), { recursive: true });

    // 2048 bytes of non-video garbage
    const garbage = Buffer.alloc(2048);
    for (let i = 0; i < garbage.length; i++) garbage[i] = (i * 13 + 7) % 256;
    fs.writeFileSync(absCorruptPath, garbage);

    await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-corrupt',
      gameId: 'game-corrupt',
      clipId: 'clip-corrupt',
      jobType: 'MASTER_METADATA_PROBE',
      sourceObject: {
        storageBucket: 'vqc-test-bucket',
        storageObjectPath: corruptDestPath,
        gcsUri: `gs://vqc-test-bucket/${corruptDestPath}`,
        sizeBytes: 2048,
        originalFilename: 'corrupt.mp4'
      }
    });

    const worker = new AsyncMediaWorker({
      workerId: 'WORKER-CORRUPT-TEST',
      storageAdapter: localAdapter
    });

    const result = await worker.processNextJob();
    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'FAILED_PERMANENT');
    assert.equal(result.job?.errorCode, 'FFPROBE_FAILED');
  });

  it('Scenario 15: Invalid time window (start >= end) fails with INVALID_TIME_WINDOW', async () => {
    const realClipPath = path.resolve('data/development_media/clip_001_defesa_drop_corner.mp4');
    const destStoragePath = 'staging/coach-win/clip.mp4';
    const absStoragePath = path.join(tmpRoot, destStoragePath);
    fs.mkdirSync(path.dirname(absStoragePath), { recursive: true });
    fs.copyFileSync(realClipPath, absStoragePath);

    await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-win',
      gameId: 'game-win',
      clipId: 'clip-win',
      snapId: 'snap-win',
      jobType: 'SNAP_MEDIA_EXTRACTION',
      timeWindow: {
        startSeconds: 10.0,
        endSeconds: 5.0 // Invalid! start > end
      },
      sourceObject: {
        storageBucket: 'vqc-test-bucket',
        storageObjectPath: destStoragePath,
        gcsUri: `gs://vqc-test-bucket/${destStoragePath}`,
        sizeBytes: fs.statSync(realClipPath).size,
        originalFilename: 'clip.mp4'
      }
    });

    const worker = new AsyncMediaWorker({
      workerId: 'WORKER-WIN-TEST',
      storageAdapter: localAdapter
    });

    const result = await worker.processNextJob();
    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'FAILED_PERMANENT');
    assert.equal(result.job?.errorCode, 'INVALID_TIME_WINDOW');
  });
});
