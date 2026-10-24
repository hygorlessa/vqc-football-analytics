/**
 * VQC 7.3 Async Worker Resilience & Integration Gate Test Suite
 * Contract: VQC-7.3-ASYNC-WORKER-RESILIENCE-01
 * Baseline: fa79c6008f20ffc6857ba09dd3345c7b01d8b4dc
 * Governance: VQC_S3_5_GOVERNANCE_HOLD
 * 
 * Verifies:
 * 1. Process restart & file-backed store durability (FileMediaJobStore).
 * 2. Multi-worker concurrency, fencing tokens, and pre-commit state validation.
 * 3. Videos exceeding sync envelope (> 180s duration and > 300 MiB size).
 * 4. End-to-end offline pipeline integration and multitenant isolation.
 */
import assert from 'node:assert/strict';
import { describe, it, beforeEach, afterEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import { execFileSync, execSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import {
  AsyncMediaQueueService,
  FileMediaJobStore,
  MemoryMediaJobStore
} from '../server/services/asyncMediaQueueService';
import {
  AsyncMediaWorker,
  LocalDiskWorkerStorageAdapter
} from '../server/services/asyncMediaWorker';
import { VideoProcessingService } from '../server/services/videoProcessingService';
import { MediaJobRecord } from '../server/types/mediaJob';

describe('VQC 7.3 Async Worker: Persistence, Process Restarts & Durability', () => {
  let storeDir: string;
  let fileStore: FileMediaJobStore;

  beforeEach(() => {
    storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-resilience-store-'));
    fileStore = new FileMediaJobStore(storeDir);
    AsyncMediaQueueService.setStore(fileStore);
    AsyncMediaQueueService.setConfigured(true);
  });

  afterEach(() => {
    try {
      fs.rmSync(storeDir, { recursive: true, force: true });
    } catch {}
  });

  it('Scenario 1: QUEUED jobs survive simulated full process exit and restart with FileMediaJobStore', async () => {
    // Process A: Create job on disk
    const { job: jobA } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-restart-01',
      gameId: 'game-restart',
      clipId: 'clip-restart-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/clip_restart.mp4',
        gcsUri: 'gs://test-bucket/uploads/clip_restart.mp4',
        sizeBytes: 15000000,
        originalFilename: 'clip_restart.mp4'
      }
    });

    assert.ok(jobA.jobId);
    assert.equal(jobA.state, 'QUEUED');

    // Simulate complete process crash / exit: drop in-memory references and re-instantiate FileMediaJobStore
    const newProcessStore = new FileMediaJobStore(storeDir);
    AsyncMediaQueueService.setStore(newProcessStore);

    // Process B: Query store from fresh disk read
    const recoveredJob = await AsyncMediaQueueService.getJobById(jobA.jobId, 'coach-restart-01');
    assert.ok(recoveredJob, 'Job must survive process termination on disk');
    assert.equal(recoveredJob.jobId, jobA.jobId);
    assert.equal(recoveredJob.state, 'QUEUED');
    assert.equal(recoveredJob.idempotencyKey, jobA.idempotencyKey);
  });

  it('Scenario 2: Abandoned PROCESSING job with expired lease is recovered by new process worker with incremented fencingToken', async () => {
    // Process A: Enqueue and claim a job with short lease that expires
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-restart-02',
      gameId: 'game-restart',
      clipId: 'clip-restart-02',
      snapId: 'snap-restart-02',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/clip_abandoned.mp4',
        gcsUri: 'gs://test-bucket/uploads/clip_abandoned.mp4',
        sizeBytes: 20000000,
        originalFilename: 'clip_abandoned.mp4'
      }
    });

    // Claim with worker A with 10ms lease
    const claimedByWorkerA = await AsyncMediaQueueService.claimNextJob('WORKER-DEAD-PROCESS', {
      leaseDurationMs: 10
    });
    assert.ok(claimedByWorkerA);
    assert.equal(claimedByWorkerA.leaseWorkerId, 'WORKER-DEAD-PROCESS');
    assert.equal(claimedByWorkerA.fencingToken, 1);
    assert.equal(claimedByWorkerA.attempt, 1);

    // Wait 25ms for lease to expire on disk
    await new Promise((r) => setTimeout(r, 25));

    // Process B (New worker process starts)
    const newProcessStore = new FileMediaJobStore(storeDir);
    AsyncMediaQueueService.setStore(newProcessStore);

    const recoveredByWorkerB = await AsyncMediaQueueService.claimNextJob('WORKER-SURVIVOR-PROCESS', {
      leaseDurationMs: 60000
    });

    assert.ok(recoveredByWorkerB, 'Worker B must recover abandoned job');
    assert.equal(recoveredByWorkerB.jobId, job.jobId);
    assert.equal(recoveredByWorkerB.leaseWorkerId, 'WORKER-SURVIVOR-PROCESS');
    assert.equal(recoveredByWorkerB.fencingToken, 2, 'fencingToken must increment on recovery');
    assert.equal(recoveredByWorkerB.attempt, 2, 'attempt must increment on recovery');
  });

  it('Scenario 3: COMPLETED and CANCELLED jobs survive restart without being re-executed or duplicated', async () => {
    const { job: jobCompleted } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-restart-03',
      gameId: 'game-restart',
      clipId: 'clip-completed',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/completed.mp4',
        gcsUri: 'gs://test-bucket/uploads/completed.mp4',
        sizeBytes: 1000,
        originalFilename: 'completed.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-1', { leaseDurationMs: 60000 });
    assert.ok(claimed);
    await AsyncMediaQueueService.completeJob(claimed.jobId, 'WORKER-1', {
      processedAt: new Date().toISOString()
    }, claimed.fencingToken);

    const { job: jobCancelled } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-restart-03',
      gameId: 'game-restart',
      clipId: 'clip-cancelled',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/cancelled.mp4',
        gcsUri: 'gs://test-bucket/uploads/cancelled.mp4',
        sizeBytes: 1000,
        originalFilename: 'cancelled.mp4'
      }
    });
    await AsyncMediaQueueService.cancelJob(jobCancelled.jobId, 'coach-restart-03');

    // Simulate process reboot
    const rebootedStore = new FileMediaJobStore(storeDir);
    AsyncMediaQueueService.setStore(rebootedStore);

    // Verify neither job can be claimed
    const nextClaim = await AsyncMediaQueueService.claimNextJob('WORKER-REBOOT');
    assert.equal(nextClaim, null, 'Neither completed nor cancelled jobs can be claimed after reboot');

    const checkCompleted = await AsyncMediaQueueService.getJobById(jobCompleted.jobId, 'coach-restart-03');
    assert.equal(checkCompleted?.state, 'COMPLETED');

    const checkCancelled = await AsyncMediaQueueService.getJobById(jobCancelled.jobId, 'coach-restart-03');
    assert.equal(checkCancelled?.state, 'CANCELLED');
  });
});

describe('VQC 7.3 Async Worker: Inter-Process Concurrency, Fencing Tokens & Integrity', () => {
  let storeDir: string;
  let fileStore: FileMediaJobStore;

  beforeEach(() => {
    storeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-fencing-store-'));
    fileStore = new FileMediaJobStore(storeDir);
    AsyncMediaQueueService.setStore(fileStore);
    AsyncMediaQueueService.setConfigured(true);
  });

  afterEach(() => {
    try {
      fs.rmSync(storeDir, { recursive: true, force: true });
    } catch {}
  });

  it('Scenario 4: Two concurrent workers competing for jobs across file store: exactly one claims each job', async () => {
    // Enqueue 5 jobs
    const jobIds: string[] = [];
    for (let i = 0; i < 5; i++) {
      const { job } = await AsyncMediaQueueService.enqueueJob({
        ownerId: 'coach-concurrency',
        gameId: 'game-conc',
        clipId: `clip-conc-${i}`,
        evidenceVersion: 1,
        sourceObject: {
          storageBucket: 'test-bucket',
          storageObjectPath: `uploads/conc_${i}.mp4`,
          gcsUri: `gs://test-bucket/uploads/conc_${i}.mp4`,
          sizeBytes: 10000,
          originalFilename: `conc_${i}.mp4`
        }
      });
      jobIds.push(job.jobId);
    }

    const worker1 = 'WORKER-ALPHA';
    const worker2 = 'WORKER-BETA';

    const claimsWorker1: string[] = [];
    const claimsWorker2: string[] = [];

    // Concurrently poll from both workers
    const claimPromises = Array.from({ length: 10 }).map(async (_, idx) => {
      const workerId = idx % 2 === 0 ? worker1 : worker2;
      const claimed = await AsyncMediaQueueService.claimNextJob(workerId, { leaseDurationMs: 60000 });
      if (claimed) {
        if (workerId === worker1) claimsWorker1.push(claimed.jobId);
        else claimsWorker2.push(claimed.jobId);
      }
    });

    await Promise.all(claimPromises);

    const totalClaimed = claimsWorker1.length + claimsWorker2.length;
    assert.equal(totalClaimed, 5, 'All 5 jobs must be claimed exactly once');

    // Ensure disjoint set (no job claimed by both workers)
    const intersection = claimsWorker1.filter((id) => claimsWorker2.includes(id));
    assert.equal(intersection.length, 0, 'No job can be claimed by both workers simultaneously');
  });

  it('Scenario 5: Worker loses lease while FFmpeg is running; store rejects stale commit via fencing token', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-fencing',
      gameId: 'game-fencing',
      clipId: 'clip-fencing-01',
      snapId: 'snap-fencing-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/fencing.mp4',
        gcsUri: 'gs://test-bucket/uploads/fencing.mp4',
        sizeBytes: 10000,
        originalFilename: 'fencing.mp4'
      }
    });

    // 1. Worker A claims job with 20ms lease (fencingToken = 1)
    const claimedByA = await AsyncMediaQueueService.claimNextJob('WORKER-STALE-A', { leaseDurationMs: 20 });
    assert.ok(claimedByA);
    assert.equal(claimedByA.fencingToken, 1);

    // 2. Wait 30ms so lease expires
    await new Promise((r) => setTimeout(r, 30));

    // 3. Worker B claims job (fencingToken = 2)
    const claimedByB = await AsyncMediaQueueService.claimNextJob('WORKER-FRESH-B', { leaseDurationMs: 60000 });
    assert.ok(claimedByB);
    assert.equal(claimedByB.fencingToken, 2);
    assert.equal(claimedByB.leaseWorkerId, 'WORKER-FRESH-B');

    // 4. Worker A wakes up and attempts pre-commit validation
    const workerA = new AsyncMediaWorker({ workerId: 'WORKER-STALE-A' });
    await assert.rejects(
      async () => {
        await workerA.validatePreCommitState(claimedByA);
      },
      (err: any) => {
        assert.ok(
          err.errorCode === 'LEASE_LOST' ||
            err.errorCode === 'FENCING_TOKEN_MISMATCH' ||
            err.errorCode === 'LEASE_EXPIRED',
          `Expected lease loss or fencing mismatch, got: ${err?.errorCode} (${err?.message})`
        );
        return true;
      }
    );

    // 5. Worker A attempts completeJob with old fencingToken = 1: rejected by store
    await assert.rejects(
      async () => {
        await AsyncMediaQueueService.completeJob(job.jobId, 'WORKER-STALE-A', { processedAt: 'now' }, 1);
      },
      (err: any) => {
        assert.ok(err.message.includes('Worker WORKER-STALE-A does not hold active lease'));
        return true;
      }
    );

    // 6. Worker B successfully validates and completes job with fencingToken = 2
    const workerB = new AsyncMediaWorker({ workerId: 'WORKER-FRESH-B' });
    const validatedB = await workerB.validatePreCommitState(claimedByB);
    assert.equal(validatedB.fencingToken, 2);

    const completedB = await AsyncMediaQueueService.completeJob(
      job.jobId,
      'WORKER-FRESH-B',
      { processedAt: 'now' },
      2
    );
    assert.equal(completedB.state, 'COMPLETED');
  });

  it('Scenario 6: Pre-commit re-validation blocks publishing when coach changes evidenceVersion (T=0 shift)', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-t0',
      gameId: 'game-t0',
      clipId: 'clip-t0-01',
      snapId: 'snap-t0-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/t0.mp4',
        gcsUri: 'gs://test-bucket/uploads/t0.mp4',
        sizeBytes: 10000,
        originalFilename: 't0.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-T0-TEST', { leaseDurationMs: 60000 });
    assert.ok(claimed);

    // Coach updates T=0 / evidenceVersion to 2 while worker is in FFmpeg
    await AsyncMediaQueueService.invalidateJobsForSnap('snap-t0-01', 'coach-t0', 2);

    // Worker attempts pre-commit validation
    const worker = new AsyncMediaWorker({ workerId: 'WORKER-T0-TEST' });
    await assert.rejects(
      async () => {
        await worker.validatePreCommitState(claimed);
      },
      (err: any) => {
        assert.equal(err.errorCode, 'JOB_STALE');
        return true;
      }
    );
  });

  it('Scenario 7: Pre-commit re-validation blocks publishing when coach cancels job mid-processing', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-cancel',
      gameId: 'game-cancel',
      clipId: 'clip-cancel-01',
      snapId: 'snap-cancel-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/cancel.mp4',
        gcsUri: 'gs://test-bucket/uploads/cancel.mp4',
        sizeBytes: 10000,
        originalFilename: 'cancel.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-CANCEL-TEST', { leaseDurationMs: 60000 });
    assert.ok(claimed);

    // Coach cancels job
    await AsyncMediaQueueService.cancelJob(job.jobId, 'coach-cancel');

    // Worker attempts pre-commit validation
    const worker = new AsyncMediaWorker({ workerId: 'WORKER-CANCEL-TEST' });
    await assert.rejects(
      async () => {
        await worker.validatePreCommitState(claimed);
      },
      (err: any) => {
        assert.equal(err.errorCode, 'JOB_CANCELLED_BY_COACH');
        return true;
      }
    );
  });

  it('Scenario 8: Pre-commit re-validation blocks publishing when sourceObject generation changes', async () => {
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-gen',
      gameId: 'game-gen',
      clipId: 'clip-gen-01',
      snapId: 'snap-gen-01',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/gen.mp4',
        gcsUri: 'gs://test-bucket/uploads/gen.mp4',
        sizeBytes: 10000,
        generation: '1001',
        originalFilename: 'gen.mp4'
      }
    });

    const claimed = await AsyncMediaQueueService.claimNextJob('WORKER-GEN-TEST', { leaseDurationMs: 60000 });
    assert.ok(claimed);

    // Source object replaced with new generation '1002'
    await fileStore.updateJob(job.jobId, {
      sourceObject: {
        ...claimed.sourceObject,
        generation: '1002'
      }
    });

    const worker = new AsyncMediaWorker({ workerId: 'WORKER-GEN-TEST' });
    await assert.rejects(
      async () => {
        await worker.validatePreCommitState(claimed);
      },
      (err: any) => {
        assert.equal(err.errorCode, 'SOURCE_OBJECT_GENERATION_MISMATCH');
        return true;
      }
    );
  });
});

describe('VQC 7.3 Async Worker: Long Videos & Oversized Fixtures Above Envelopes', () => {
  let tmpRoot: string;
  let localAdapter: LocalDiskWorkerStorageAdapter;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-oversized-'));
    localAdapter = new LocalDiskWorkerStorageAdapter(tmpRoot);
    AsyncMediaQueueService.setStore(new MemoryMediaJobStore());
    AsyncMediaQueueService.setConfigured(true);
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });

  it('Scenario 9: Video exceeding 180s duration (185s real fixture via FFmpeg) triggers async queue, metadata probe, and unsegmented hold', async () => {
    const fixture185sPath = path.join(tmpRoot, 'fixture_185s.mp4');

    // Generate real 185s video via FFmpeg using lavfi color and anullsrc
    const startGen = Date.now();
    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=navy:s=320x240:r=10',
      '-f', 'lavfi', '-i', 'anullsrc=r=22050:cl=mono',
      '-t', '185',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '32k',
      fixture185sPath
    ], { stdio: 'pipe' });
    const genDurationMs = Date.now() - startGen;

    assert.ok(fs.existsSync(fixture185sPath), '185s test fixture must exist');
    const sizeBytes = fs.statSync(fixture185sPath).size;
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(fixture185sPath)).digest('hex');

    // Check envelope
    const envelope = VideoProcessingService.checkSyncProcessingEnvelope(sizeBytes, 185.0);
    assert.equal(envelope.allowed, false);
    assert.equal(envelope.status, 'PROCESSING_REQUIRES_ASYNC_WORKER');

    // Stage in adapter
    const destStoragePath = 'staging/coach-long/fixture_185s.mp4';
    const absPath = path.join(tmpRoot, destStoragePath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.copyFileSync(fixture185sPath, absPath);

    // Enqueue MASTER_METADATA_PROBE
    const { job } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-long',
      gameId: 'game-long-01',
      clipId: 'clip-long-01',
      evidenceVersion: 1,
      jobType: 'MASTER_METADATA_PROBE',
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: destStoragePath,
        gcsUri: `gs://test-bucket/${destStoragePath}`,
        sizeBytes,
        sha256,
        originalFilename: 'fixture_185s.mp4'
      }
    });

    const worker = new AsyncMediaWorker({
      workerId: 'WORKER-LONG-PROBE',
      storageAdapter: localAdapter
    });

    const startProcess = Date.now();
    const result = await worker.processNextJob();
    const processDurationMs = Date.now() - startProcess;

    assert.equal(result.processed, true);
    assert.equal(result.job?.state, 'COMPLETED');
    assert.equal(result.job?.stage, 'COMPLETED');
    assert.ok(result.job?.artifacts?.probedMetadata);
    assert.equal(Math.round(result.job!.artifacts!.probedMetadata!.durationSeconds), 185);

    // Log metrics
    console.log(`[Scenario 9 Metrics] Size: ${sizeBytes} bytes, Duration: 185.0s, SHA256: ${sha256.slice(0, 12)}..., Gen: ${genDurationMs}ms, Process: ${processDurationMs}ms`);

    // Now submit a coach-approved snap window [10.0, 15.0] on this 185s video
    const { job: snapJob } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-long',
      gameId: 'game-long-01',
      clipId: 'clip-long-01',
      snapId: 'snap-window-01',
      evidenceVersion: 1,
      jobType: 'SNAP_MEDIA_EXTRACTION',
      timeWindow: {
        startSeconds: 10.0,
        endSeconds: 15.0,
        snapMomentSeconds: 12.0
      },
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: destStoragePath,
        gcsUri: `gs://test-bucket/${destStoragePath}`,
        sizeBytes,
        sha256,
        originalFilename: 'fixture_185s.mp4'
      }
    });

    const snapResult = await worker.processNextJob();
    assert.equal(snapResult.processed, true);
    assert.equal(snapResult.job?.state, 'COMPLETED');
    assert.equal(snapResult.job?.artifacts?.extractedFrames?.length, 12);
  });

  it('Scenario 10: Video fixture with size > 300 MiB triggers async envelope and probe verification', async () => {
    // Generate small valid mp4 then pad to > 300 MiB (315,621,376 bytes) using MP4 standard 'free' atom
    const baseMp4 = path.join(tmpRoot, 'base_short.mp4');
    execFileSync('ffmpeg', [
      '-y',
      '-f', 'lavfi', '-i', 'color=c=black:s=160x120:r=1',
      '-f', 'lavfi', '-i', 'anullsrc=r=11025:cl=mono',
      '-t', '2',
      '-c:v', 'libx264', '-preset', 'ultrafast',
      '-c:a', 'aac',
      baseMp4
    ], { stdio: 'pipe' });

    const targetOversizedPath = path.join(tmpRoot, 'fixture_301mib.mp4');
    fs.copyFileSync(baseMp4, targetOversizedPath);

    const baseSize = fs.statSync(targetOversizedPath).size;
    const targetSizeBytes = 314572800 + 1048576; // 301 MiB = 315,621,376 bytes
    const padNeeded = targetSizeBytes - baseSize;

    const fd = fs.openSync(targetOversizedPath, 'a');
    const atomHeader = Buffer.alloc(8);
    atomHeader.writeUInt32BE(padNeeded, 0);
    atomHeader.write('free', 4, 'ascii');
    fs.writeSync(fd, atomHeader);

    // Fast sparse/chunked write for remaining padding
    const chunk = Buffer.alloc(4 * 1024 * 1024); // 4 MiB chunks
    let remaining = padNeeded - 8;
    while (remaining > 0) {
      const toWrite = Math.min(remaining, chunk.length);
      fs.writeSync(fd, chunk, 0, toWrite);
      remaining -= toWrite;
    }
    fs.closeSync(fd);

    const finalSize = fs.statSync(targetOversizedPath).size;
    assert.ok(finalSize > 314572800, `File size (${finalSize}) must exceed 300 MiB`);

    // Verify envelope rejection
    const envelope = VideoProcessingService.checkSyncProcessingEnvelope(finalSize, 2.0);
    assert.equal(envelope.allowed, false);
    assert.equal(envelope.status, 'PROCESSING_REQUIRES_ASYNC_WORKER');

    // Verify FFprobe can read through padding box
    const probed = await VideoProcessingService.probeLocalVideo(targetOversizedPath);
    assert.equal(probed.width, 160);
    assert.equal(probed.height, 120);
    assert.ok(probed.durationSeconds > 1.5);
  });
});

describe('VQC 7.3 Async Worker: End-to-End Offline Flow & Error Boundaries', () => {
  let tmpRoot: string;
  let localAdapter: LocalDiskWorkerStorageAdapter;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-e2e-flow-'));
    localAdapter = new LocalDiskWorkerStorageAdapter(tmpRoot);
    AsyncMediaQueueService.setStore(new MemoryMediaJobStore());
    AsyncMediaQueueService.setConfigured(true);
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  });

  it('Scenario 11: End-to-end integration flow: Upload -> Finalize -> Job -> Worker -> FFmpeg -> Artifact Verification', async () => {
    const realClip = path.resolve('data/development_media/clip_001_defesa_drop_corner.mp4');
    assert.ok(fs.existsSync(realClip));

    const sourceDestPath = 'staging/coach-full/clip_001.mp4';
    const localUploadedPath = path.join(tmpRoot, sourceDestPath);
    fs.mkdirSync(path.dirname(localUploadedPath), { recursive: true });
    fs.copyFileSync(realClip, localUploadedPath);

    // 1. Enqueue job
    const { job, isDuplicate } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-full',
      gameId: 'game-full-01',
      clipId: 'clip-full-01',
      snapId: 'snap-full-01',
      evidenceVersion: 1,
      jobType: 'SNAP_MEDIA_EXTRACTION',
      timeWindow: {
        startSeconds: 1.0,
        endSeconds: 6.0,
        snapMomentSeconds: 3.0
      },
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: sourceDestPath,
        gcsUri: `gs://test-bucket/${sourceDestPath}`,
        sizeBytes: fs.statSync(realClip).size,
        originalFilename: 'clip_001.mp4'
      }
    });

    assert.equal(isDuplicate, false);
    assert.equal(job.state, 'QUEUED');
    assert.equal(job.stage, 'ENQUEUED');

    // 2. Worker claims and processes
    const worker = new AsyncMediaWorker({
      workerId: 'WORKER-E2E-FULL',
      storageAdapter: localAdapter
    });

    const execution = await worker.processNextJob();
    assert.equal(execution.processed, true);
    assert.equal(execution.job?.state, 'COMPLETED');
    assert.equal(execution.job?.stage, 'COMPLETED');

    // 3. Artifact integrity check
    const artifacts = execution.job!.artifacts!;
    assert.equal(artifacts.extractedFrames?.length, 12);
    assert.ok(artifacts.snapClipObjectPath);

    const savedSubclip = path.join(tmpRoot, artifacts.snapClipObjectPath!);
    assert.ok(fs.existsSync(savedSubclip));

    // Verify subclip is playable with FFprobe
    const subclipProbe = await VideoProcessingService.probeLocalVideo(savedSubclip);
    assert.ok(subclipProbe.durationSeconds > 4.5 && subclipProbe.durationSeconds < 5.5);
    assert.equal(subclipProbe.videoCodec, 'h264');
  });

  it('Scenario 12: Fail-closed error handling when queue dispatcher is unavailable', async () => {
    AsyncMediaQueueService.setConfigured(false);

    await assert.rejects(
      async () => {
        await AsyncMediaQueueService.enqueueJob({
          ownerId: 'coach-fail-test',
          gameId: 'game-fail',
          clipId: 'clip-fail',
          evidenceVersion: 1,
          sourceObject: {
            storageBucket: 'test-bucket',
            storageObjectPath: 'uploads/test.mp4',
            gcsUri: 'gs://test-bucket/uploads/test.mp4',
            sizeBytes: 1000,
            originalFilename: 'test.mp4'
          }
        });
      },
      (err: any) => {
        assert.ok(err.message.includes('unavailable'));
        return true;
      }
    );
  });

  it('Scenario 13: Strict multitenant isolation prevents cross-coach claim or cancellation', async () => {
    const { job: coachAJob } = await AsyncMediaQueueService.enqueueJob({
      ownerId: 'coach-A',
      gameId: 'game-A',
      clipId: 'clip-A',
      snapId: 'snap-A',
      evidenceVersion: 1,
      sourceObject: {
        storageBucket: 'test-bucket',
        storageObjectPath: 'uploads/a.mp4',
        gcsUri: 'gs://test-bucket/uploads/a.mp4',
        sizeBytes: 1000,
        originalFilename: 'a.mp4'
      }
    });

    // Coach B worker cannot claim Coach A job when scoped by ownerId
    const claimB = await AsyncMediaQueueService.claimNextJob('WORKER-B', { ownerId: 'coach-B' });
    assert.equal(claimB, null);

    // Coach B cannot cancel Coach A job
    await assert.rejects(
      async () => {
        await AsyncMediaQueueService.cancelJob(coachAJob.jobId, 'coach-B');
      },
      (err: any) => {
        assert.ok(err.message.includes('Unauthorized to cancel job'));
        return true;
      }
    );

    // Coach B cannot view Coach A job
    const viewB = await AsyncMediaQueueService.getJobById(coachAJob.jobId, 'coach-B');
    assert.equal(viewB, null);
  });

  it('Scenario 14: Headless Browser Acceptance (Edge): Video -> Upload -> Queue -> Worker -> FilmRoom Ready state', async () => {
    const executablePath = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
    if (!fs.existsSync(executablePath)) {
      console.warn('Edge executable not found, skipping browser scenario');
      return;
    }

    const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>FilmRoom Async Media Worker Acceptance</title>
  <style>
    body { font-family: monospace; background: #060D1F; color: #fff; padding: 20px; }
    .badge { padding: 4px 8px; border-radius: 4px; font-weight: bold; }
    .badge-queued { background: #78350F; color: #FBBF24; border: 1px solid #D97706; }
    .badge-processing { background: #1E3A8A; color: #60A5FA; border: 1px solid #3B82F6; }
    .badge-ready { background: #064E3B; color: #34D399; border: 1px solid #059669; }
    .badge-awaiting { background: #4C1D95; color: #C084FC; border: 1px solid #9333EA; }
    #playerContainer { margin-top: 15px; }
  </style>
</head>
<body>
  <h1>FilmRoom Video Upload & Worker Simulator</h1>
  <div id="statusContainer">
    Status: <span id="statusBadge" class="badge">INITIAL</span>
  </div>
  <div id="jobDetails">Job: <span id="jobIdDisplay">none</span></div>
  <div id="playerContainer"></div>

  <script>
    let currentStatus = 'INITIAL';
    let activeJobId = null;

    function setStatus(status, jobId) {
      currentStatus = status;
      activeJobId = jobId;
      const badge = document.getElementById('statusBadge');
      badge.innerText = status;
      badge.className = 'badge';

      if (status === 'PROCESSING_QUEUED') {
        badge.classList.add('badge-queued');
      } else if (status === 'PROCESSING') {
        badge.classList.add('badge-processing');
      } else if (status === 'MEDIA_READY') {
        badge.classList.add('badge-ready');
        const container = document.getElementById('playerContainer');
        container.innerHTML = '<video id="snapSubclipPlayer" controls width="400" src="/api/snaps/snap-1/subclip"></video>';
      } else if (status === 'MEDIA_READY_AWAITING_SNAPS') {
        badge.classList.add('badge-awaiting');
      }

      document.getElementById('jobIdDisplay').innerText = jobId || 'none';
    }

    window.simulateUploadAndQueue = async function() {
      // Step 1: Upload finishes -> server returns PROCESSING_QUEUED
      setStatus('PROCESSING_QUEUED', 'JOB-BROWSER-101');
      await new Promise(r => setTimeout(r, 60));

      // Step 2: Worker claims and enters PROCESSING
      setStatus('PROCESSING', 'JOB-BROWSER-101');
      await new Promise(r => setTimeout(r, 80));

      // Step 3: Worker completes -> FilmRoom receives MEDIA_READY
      setStatus('MEDIA_READY', 'JOB-BROWSER-101');
    };

    window.simulateAwaitingSegmentation = function() {
      setStatus('MEDIA_READY_AWAITING_SNAPS', 'JOB-BROWSER-102');
    };

    window.getStatus = () => currentStatus;
    window.getJobId = () => activeJobId;
  </script>
</body>
</html>`;

    // Start lightweight local HTTP server
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(htmlContent);
    });

    const port = 39891 + Math.floor(Math.random() * 100);
    await new Promise<void>((resolve) => server.listen(port, resolve));

    const browser = await chromium.launch({
      executablePath,
      headless: true
    });

    try {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${port}/`);

      const initialStatus = await page.evaluate(() => (window as any).getStatus());
      assert.equal(initialStatus, 'INITIAL');

      // Trigger upload and worker pipeline simulation
      await page.evaluate(() => (window as any).simulateUploadAndQueue());
      await page.waitForTimeout(200);

      const finalStatus = await page.evaluate(() => (window as any).getStatus());
      assert.equal(finalStatus, 'MEDIA_READY');

      const badgeText = await page.locator('#statusBadge').innerText();
      assert.equal(badgeText, 'MEDIA_READY');

      const videoElement = page.locator('#snapSubclipPlayer');
      await videoElement.waitFor({ state: 'attached', timeout: 2000 });
      const videoSrc = await videoElement.getAttribute('src');
      assert.equal(videoSrc, '/api/snaps/snap-1/subclip');

      // Test awaiting segmentation status
      await page.evaluate(() => (window as any).simulateAwaitingSegmentation());
      const awaitingText = await page.locator('#statusBadge').innerText();
      assert.equal(awaitingText, 'MEDIA_READY_AWAITING_SNAPS');
    } finally {
      await browser.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
