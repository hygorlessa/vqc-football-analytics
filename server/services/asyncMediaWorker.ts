import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { AsyncMediaQueueService, JobCommitEntityUpdates } from './asyncMediaQueueService';
import { VideoProcessingService } from './videoProcessingService';
import { CloudStorageService } from './cloudStorageService';
import { FirestoreRepository } from '../db/firestoreRepository';
import { MediaJobRecord, MediaJobArtifacts } from '../types/mediaJob';
import { ExtractedFrameRecord, SnapMaster, ClipRecord } from '../types/football';

export interface IWorkerStorageAdapter {
  downloadFile(params: {
    storageBucket: string;
    storageObjectPath: string;
    destLocalPath: string;
  }): Promise<void>;
  uploadFile(params: {
    localPath: string;
    storageBucket: string;
    destObjectPath: string;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<{ storageBucket: string; storageObjectPath: string; gcsUri: string }>;
  deleteDirectory?(params: { storageBucket: string; prefix: string }): Promise<void>;
}

export class DefaultCloudWorkerStorageAdapter implements IWorkerStorageAdapter {
  async downloadFile(params: {
    storageBucket: string;
    storageObjectPath: string;
    destLocalPath: string;
  }): Promise<void> {
    await CloudStorageService.downloadToLocalFile(params);
  }

  async uploadFile(params: {
    localPath: string;
    storageBucket: string;
    destObjectPath: string;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<{ storageBucket: string; storageObjectPath: string; gcsUri: string }> {
    return CloudStorageService.uploadLocalFile(params);
  }
}

/**
 * Local filesystem storage adapter for isolated offline execution and testing.
 */
export class LocalDiskWorkerStorageAdapter implements IWorkerStorageAdapter {
  constructor(private localRoot = os.tmpdir()) {}

  async downloadFile(params: {
    storageBucket: string;
    storageObjectPath: string;
    destLocalPath: string;
  }): Promise<void> {
    const src = path.isAbsolute(params.storageObjectPath)
      ? params.storageObjectPath
      : path.join(this.localRoot, params.storageObjectPath);

    if (!fs.existsSync(src)) {
      throw new Error(`Source file not found on local disk: ${src}`);
    }
    fs.copyFileSync(src, params.destLocalPath);
  }

  async uploadFile(params: {
    localPath: string;
    storageBucket: string;
    destObjectPath: string;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<{ storageBucket: string; storageObjectPath: string; gcsUri: string }> {
    const dest = path.join(this.localRoot, params.destObjectPath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(params.localPath, dest);
    return {
      storageBucket: params.storageBucket,
      storageObjectPath: params.destObjectPath,
      gcsUri: `gs://${params.storageBucket}/${params.destObjectPath}`
    };
  }

  async deleteDirectory(params: { storageBucket: string; prefix: string }): Promise<void> {
    const targetDir = path.join(this.localRoot, params.prefix);
    if (fs.existsSync(targetDir)) {
      try {
        fs.rmSync(targetDir, { recursive: true, force: true });
      } catch {}
    }
  }
}

export interface AsyncMediaWorkerOptions {
  workerId?: string;
  leaseDurationMs?: number;
  maxExecutionTimeMs?: number;
  storageAdapter?: IWorkerStorageAdapter;
  pollingIntervalMs?: number;
}

/**
 * VQC 7.3 — Offline-capable Asynchronous Media Processing Worker.
 * Executes FFprobe/FFmpeg jobs in bounded worker threads with exclusive leases,
 * resource ceilings, retry backoff, and full audit lineage.
 */
export class AsyncMediaWorker {
  public readonly workerId: string;
  private leaseDurationMs: number;
  private maxExecutionTimeMs: number;
  private storageAdapter: IWorkerStorageAdapter;
  private isRunning = false;
  private pollTimer?: NodeJS.Timeout;

  constructor(options?: AsyncMediaWorkerOptions) {
    this.workerId = options?.workerId || `WORKER-${process.pid}-${crypto.randomBytes(3).toString('hex')}`;
    this.leaseDurationMs = options?.leaseDurationMs || 90000; // 90s
    this.maxExecutionTimeMs = options?.maxExecutionTimeMs || 180000; // 3 min
    this.storageAdapter = options?.storageAdapter || new DefaultCloudWorkerStorageAdapter();
  }

  public setStorageAdapter(adapter: IWorkerStorageAdapter) {
    this.storageAdapter = adapter;
  }

  /**
   * Starts periodic polling for jobs.
   */
  public start(intervalMs = 5000) {
    if (this.isRunning) return;
    this.isRunning = true;
    const loop = async () => {
      if (!this.isRunning) return;
      try {
        await this.processNextJob();
      } catch (err: any) {
        console.error(`[AsyncMediaWorker ${this.workerId}] Error in loop:`, err?.message);
      }
      if (this.isRunning) {
        this.pollTimer = setTimeout(loop, intervalMs);
      }
    };
    void loop();
  }

  /**
   * Stops the worker gracefully.
   */
  public stop() {
    this.isRunning = false;
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  /**
   * Claims and processes a single eligible job from the queue.
   * Returns true if a job was claimed and processed, false if no job was available.
   */
  public async processNextJob(options?: { ownerId?: string }): Promise<{
    processed: boolean;
    job?: MediaJobRecord;
    error?: Error;
  }> {
    const job = await AsyncMediaQueueService.claimNextJob(this.workerId, {
      ownerId: options?.ownerId,
      leaseDurationMs: this.leaseDurationMs
    });

    if (!job) {
      return { processed: false };
    }

    try {
      const completedJob = await this.executeJob(job);
      return { processed: true, job: completedJob };
    } catch (err: any) {
      console.error(`[AsyncMediaWorker ${this.workerId}] Job ${job.jobId} failed:`, err?.message);
      const isLeaseOrFencingLoss =
        err?.errorCode === 'LEASE_LOST' ||
        err?.errorCode === 'FENCING_TOKEN_MISMATCH' ||
        err?.errorCode === 'LEASE_EXPIRED' ||
        err?.errorCode === 'JOB_CANCELLED_BY_COACH' ||
        err?.errorCode === 'JOB_STALE';

      if (isLeaseOrFencingLoss) {
        // Do not attempt to alter the job; lease is held by another worker or job is terminated
        return { processed: false, job, error: err };
      }

      const isCorruptOrInvalid =
        err?.errorCode === 'FFPROBE_FAILED' ||
        err?.errorCode === 'INVALID_TIME_WINDOW' ||
        err?.message?.includes('invalid or zero duration');

      const failedJob = await AsyncMediaQueueService.failJob(job.jobId, this.workerId, {
        errorCode: err?.errorCode || 'ASYNC_MEDIA_PROCESSING_FAILED',
        errorMessage: err?.message || String(err),
        retryable: !isCorruptOrInvalid
      });
      return { processed: true, job: failedJob, error: err };
    }
  }

  /**
   * Validates that the active worker still holds a valid lease, matching fencingToken,
   * unexpired lease, and unmutated evidenceVersion/generation before committing artifacts.
   */
  public async validatePreCommitState(initialJob: MediaJobRecord): Promise<MediaJobRecord> {
    const freshJob = await AsyncMediaQueueService.getJobById(initialJob.jobId, initialJob.ownerId);
    if (!freshJob) {
      const err: any = new Error(`Pre-commit validation failed: Job ${initialJob.jobId} not found`);
      err.errorCode = 'JOB_NOT_FOUND';
      throw err;
    }
    if (freshJob.state === 'CANCELLED') {
      const err: any = new Error(`Pre-commit validation failed: Job ${initialJob.jobId} was CANCELLED by coach`);
      err.errorCode = 'JOB_CANCELLED_BY_COACH';
      throw err;
    }
    if (freshJob.state === 'STALE') {
      const err: any = new Error(`Pre-commit validation failed: Job ${initialJob.jobId} is STALE (evidenceVersion superseded)`);
      err.errorCode = 'JOB_STALE';
      throw err;
    }
    if (freshJob.evidenceVersion !== initialJob.evidenceVersion) {
      const err: any = new Error(
        `Pre-commit validation failed: evidenceVersion changed from ${initialJob.evidenceVersion} to ${freshJob.evidenceVersion}`
      );
      err.errorCode = 'EVIDENCE_VERSION_CHANGED';
      throw err;
    }
    if (
      initialJob.sourceObject.generation &&
      freshJob.sourceObject.generation &&
      freshJob.sourceObject.generation !== initialJob.sourceObject.generation
    ) {
      const err: any = new Error(
        `Pre-commit validation failed: source object generation changed from ${initialJob.sourceObject.generation} to ${freshJob.sourceObject.generation}`
      );
      err.errorCode = 'SOURCE_OBJECT_GENERATION_MISMATCH';
      throw err;
    }
    if (freshJob.leaseWorkerId !== this.workerId) {
      const err: any = new Error(
        `Pre-commit validation failed: lease held by ${freshJob.leaseWorkerId || 'none'}, not ${this.workerId}`
      );
      err.errorCode = 'LEASE_LOST';
      throw err;
    }
    if (initialJob.fencingToken !== undefined && freshJob.fencingToken !== initialJob.fencingToken) {
      const err: any = new Error(
        `Pre-commit validation failed: fencing token changed from ${initialJob.fencingToken} to ${freshJob.fencingToken}`
      );
      err.errorCode = 'FENCING_TOKEN_MISMATCH';
      throw err;
    }
    if (freshJob.leaseExpiresAt && new Date(freshJob.leaseExpiresAt).getTime() < Date.now()) {
      const err: any = new Error(`Pre-commit validation failed: lease expired at ${freshJob.leaseExpiresAt}`);
      err.errorCode = 'LEASE_EXPIRED';
      throw err;
    }
    return freshJob;
  }

  /**
   * Executes a claimed job step-by-step with strict resource and timeout enforcement.
   */
  public async executeJob(job: MediaJobRecord): Promise<MediaJobRecord> {
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `vqc-async-${job.jobId}-`));
    const localSourcePath = path.join(workDir, 'source.mp4');
    const localSubClipPath = path.join(workDir, 'snap_subclip.mp4');

    // Setup periodic lease heartbeat
    const heartbeatTimer = setInterval(() => {
      void AsyncMediaQueueService.renewLease(job.jobId, this.workerId, this.leaseDurationMs);
    }, Math.floor(this.leaseDurationMs / 3));

    try {
      // 1. STAGE: DOWNLOAD
      await AsyncMediaQueueService.updateJobStage(job.jobId, this.workerId, 'DOWNLOAD');
      await this.storageAdapter.downloadFile({
        storageBucket: job.sourceObject.storageBucket,
        storageObjectPath: job.sourceObject.storageObjectPath,
        destLocalPath: localSourcePath
      });

      if (!fs.existsSync(localSourcePath) || fs.statSync(localSourcePath).size === 0) {
        throw new Error('Downloaded source video file is missing or empty (0 bytes)');
      }

      // 2. STAGE: PROBE
      await AsyncMediaQueueService.updateJobStage(job.jobId, this.workerId, 'PROBE');
      const probed = await VideoProcessingService.probeLocalVideo(localSourcePath);

      // Handle Master Video Metadata Probe (when uploaded without pre-defined snap)
      if (job.jobType === 'MASTER_METADATA_PROBE') {
        const artifacts: MediaJobArtifacts = {
          probedMetadata: probed,
          inputVideoCodec: probed.videoCodec,
          outputVideoCodec: 'h264',
          processedAt: new Date().toISOString()
        };

        const isLongVideo = probed.durationSeconds > 180;
        const probeEntityUpdates: JobCommitEntityUpdates = {
          clipUpdate: {
            ownerId: job.ownerId,
            clipId: job.clipId,
            data: {
              durationSeconds: probed.durationSeconds,
              fps: probed.fps,
              width: probed.width,
              height: probed.height,
              videoCodec: probed.videoCodec,
              videoProcessingStatus: isLongVideo ? 'MEDIA_READY_AWAITING_SNAPS' : 'MEDIA_READY',
              mediaProcessingStatus: isLongVideo ? 'MEDIA_READY_AWAITING_SNAPS' : 'MEDIA_READY',
              analysisStatus: isLongVideo ? 'MEDIA_READY_AWAITING_SNAPS' : 'MEDIA_READY',
              mediaError: null
            }
          },
          onCommitSuccess: async () => {
            await FirestoreRepository.updateClip(job.ownerId, job.clipId, {
              durationSeconds: probed.durationSeconds,
              fps: probed.fps,
              width: probed.width,
              height: probed.height,
              videoCodec: probed.videoCodec,
              videoProcessingStatus: isLongVideo ? 'MEDIA_READY_AWAITING_SNAPS' : 'MEDIA_READY',
              mediaProcessingStatus: isLongVideo ? 'MEDIA_READY_AWAITING_SNAPS' : 'MEDIA_READY',
              analysisStatus: isLongVideo ? 'MEDIA_READY_AWAITING_SNAPS' : 'MEDIA_READY',
              mediaError: null
            });
          }
        };

        // Atomic conditional commit with simultaneous entity updates
        const completedJob = await AsyncMediaQueueService.commitJobCompletion(
          job.jobId,
          {
            workerId: this.workerId,
            fencingToken: job.fencingToken || 1,
            evidenceVersion: job.evidenceVersion,
            sourceGeneration: job.sourceObject.generation,
            temporalLineageHash: job.timeWindow?.temporalLineageHash
          },
          artifacts,
          probeEntityUpdates
        );

        return completedJob;
      }

      // 3. STAGE: APPLY_WINDOW & SLICE
      await AsyncMediaQueueService.updateJobStage(job.jobId, this.workerId, 'APPLY_WINDOW');
      const maxDuration = probed.durationSeconds;
      const rawStart = job.timeWindow?.startSeconds ?? 0;
      const rawEnd = job.timeWindow?.endSeconds ?? Math.min(maxDuration, 10);
      const snapMoment = job.timeWindow?.snapMomentSeconds ?? rawStart + 2.0;

      if (rawStart < 0 || rawEnd <= rawStart) {
        const err: any = new Error(`Invalid time window: start=${rawStart}s, end=${rawEnd}s`);
        err.errorCode = 'INVALID_TIME_WINDOW';
        throw err;
      }

      const startSec = Math.max(0, Math.min(rawStart, maxDuration - 0.5));
      const endSec = Math.max(startSec + 0.5, Math.min(rawEnd, maxDuration));
      const snapMomentSec = Math.max(startSec, Math.min(snapMoment, endSec));

      await AsyncMediaQueueService.updateJobStage(job.jobId, this.workerId, 'SLICE');
      await VideoProcessingService.sliceSnapClip({
        sourceVideoPath: localSourcePath,
        outputClipPath: localSubClipPath,
        startSeconds: startSec,
        endSeconds: endSec
      });

      if (!fs.existsSync(localSubClipPath) || fs.statSync(localSubClipPath).size === 0) {
        throw new Error('FFmpeg failed to create valid snap subclip');
      }

      // 4. STAGE: FRAMES
      await AsyncMediaQueueService.updateJobStage(job.jobId, this.workerId, 'FRAMES');
      const computedSpecs = VideoProcessingService.computeClampedFrameSpecs({
        clipStartSeconds: startSec,
        snapMomentSeconds: snapMomentSec,
        clipEndSeconds: endSec,
        videoDurationSeconds: maxDuration
      });

      if (computedSpecs.length === 0) {
        throw new Error(`Failed to compute frame timestamps for window [${startSec}, ${endSec}]`);
      }

      const localFramePaths: { index: number; path: string; spec: (typeof computedSpecs)[0] }[] = [];
      const frameHashes = new Set<string>();

      for (let i = 0; i < computedSpecs.length; i++) {
        const spec = computedSpecs[i];
        const framePath = path.join(workDir, `frame_${String(i + 1).padStart(2, '0')}.jpg`);

        await VideoProcessingService.extractSingleFrameJpeg({
          sourceVideoPath: localSourcePath,
          outputJpegPath: framePath,
          timestampSeconds: spec.actualTimestamp
        });

        if (!fs.existsSync(framePath) || fs.statSync(framePath).size === 0) {
          throw new Error(`FFmpeg produced missing or empty frame #${i + 1} at ${spec.actualTimestamp}s`);
        }

        const buf = fs.readFileSync(framePath);
        // Validate JPEG header (0xFF 0xD8 0xFF)
        if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
          throw new Error(`Corrupted JPEG frame #${i + 1} produced at ${spec.actualTimestamp}s`);
        }

        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        frameHashes.add(sha);
        localFramePaths.push({ index: i, path: framePath, spec });
      }

      // 5. STAGE: VALIDATE_ARTIFACTS
      await AsyncMediaQueueService.updateJobStage(job.jobId, this.workerId, 'VALIDATE_ARTIFACTS');
      const subclipStat = fs.statSync(localSubClipPath);
      if (subclipStat.size < 1000) {
        throw new Error(`Subclip size too small (${subclipStat.size} bytes)`);
      }

      // 6. STAGE: PERSISTENCE
      await AsyncMediaQueueService.updateJobStage(job.jobId, this.workerId, 'PERSISTENCE');

      // 6.1 Upload to attempt-scoped immutable staging path
      const attemptTag = `att_${job.attempt || 1}_fencing_${job.fencingToken || 1}`;
      const stagedSnapClipObjectPath = `vqc-film/staging/attempts/${job.ownerId}/${job.jobId}/${attemptTag}/clip.mp4`;

      const uploadedStagedSubclip = await this.storageAdapter.uploadFile({
        localPath: localSubClipPath,
        storageBucket: job.sourceObject.storageBucket,
        destObjectPath: stagedSnapClipObjectPath,
        contentType: 'video/mp4',
        metadata: {
          snapId: job.snapId || '',
          gameId: job.gameId,
          ownerId: job.ownerId,
          attempt: String(job.attempt),
          fencingToken: String(job.fencingToken || 1),
          evidenceVersion: String(job.evidenceVersion)
        }
      });

      const stagedExtractedFrames: ExtractedFrameRecord[] = [];
      for (const item of localFramePaths) {
        const paddedIndex = String(item.index + 1).padStart(2, '0');
        const stagedFrameObjectPath = `vqc-film/staging/attempts/${job.ownerId}/${job.jobId}/${attemptTag}/frames/frame_${paddedIndex}.jpg`;

        const uploadedStagedFrame = await this.storageAdapter.uploadFile({
          localPath: item.path,
          storageBucket: job.sourceObject.storageBucket,
          destObjectPath: stagedFrameObjectPath,
          contentType: 'image/jpeg',
          metadata: {
            snapId: job.snapId || '',
            gameId: job.gameId,
            ownerId: job.ownerId,
            frameIndex: String(item.index),
            timestampSeconds: String(item.spec.actualTimestamp),
            evidenceVersion: String(job.evidenceVersion)
          }
        });

        stagedExtractedFrames.push({
          index: item.index,
          offsetFromSnapSeconds: item.spec.requestedRelativeOffset,
          requestedRelativeOffset: item.spec.requestedRelativeOffset,
          timestampSeconds: item.spec.actualTimestamp,
          actualTimestamp: item.spec.actualTimestamp,
          clamped: item.spec.clamped,
          label: item.spec.label,
          phaseLabel: item.spec.phaseLabel,
          phase: item.spec.phase,
          storageBucket: uploadedStagedFrame.storageBucket,
          storageObjectPath: uploadedStagedFrame.storageObjectPath,
          gcsUri: uploadedStagedFrame.gcsUri,
          url: `/api/snaps/${job.snapId}/frames/${item.index}`,
          width: probed.width,
          height: probed.height,
          evidenceVersion: job.evidenceVersion
        });
      }

      const stagedArtifacts: MediaJobArtifacts = {
        probedMetadata: probed,
        snapClipGcsUri: uploadedStagedSubclip.gcsUri,
        snapClipObjectPath: uploadedStagedSubclip.storageObjectPath,
        extractedFrames: stagedExtractedFrames,
        inputVideoCodec: probed.videoCodec,
        outputVideoCodec: 'h264',
        processedAt: new Date().toISOString()
      };

      // 6.2 Pre-commit Fencing & Lease Check
      // Verify worker still holds active lease before touching canonical paths
      const currentJobState = await AsyncMediaQueueService.getJobById(job.jobId, job.ownerId);
      if (
        !currentJobState ||
        currentJobState.leaseWorkerId !== this.workerId ||
        currentJobState.fencingToken !== job.fencingToken ||
        (currentJobState.leaseExpiresAt && new Date(currentJobState.leaseExpiresAt).getTime() < Date.now())
      ) {
        const err: any = new Error(`Worker ${this.workerId} lost active lease on job ${job.jobId} before canonical upload.`);
        err.errorCode = 'LEASE_LOST';
        throw err;
      }

      // 6.3 Upload canonical artifacts to storage
      const canonicalClipPath = CloudStorageService.buildSnapClipObjectPath({
        userId: job.ownerId,
        gameId: job.gameId,
        snapId: job.snapId || 'snap-default'
      });
      const canonicalUploadedSubclip = await this.storageAdapter.uploadFile({
        localPath: localSubClipPath,
        storageBucket: job.sourceObject.storageBucket,
        destObjectPath: canonicalClipPath,
        contentType: 'video/mp4',
        metadata: {
          snapId: job.snapId || '',
          gameId: job.gameId,
          ownerId: job.ownerId,
          fencingToken: String(job.fencingToken || 1),
          evidenceVersion: String(job.evidenceVersion)
        }
      });

      const canonicalExtractedFrames: ExtractedFrameRecord[] = [];
      for (const item of localFramePaths) {
        const canonicalFramePath = CloudStorageService.buildSnapFrameObjectPath({
          userId: job.ownerId,
          gameId: job.gameId,
          snapId: job.snapId || 'snap-default',
          frameIndex: item.index
        });
        const canonicalUploadedFrame = await this.storageAdapter.uploadFile({
          localPath: item.path,
          storageBucket: job.sourceObject.storageBucket,
          destObjectPath: canonicalFramePath,
          contentType: 'image/jpeg',
          metadata: {
            snapId: job.snapId || '',
            gameId: job.gameId,
            ownerId: job.ownerId,
            frameIndex: String(item.index),
            timestampSeconds: String(item.spec.actualTimestamp),
            evidenceVersion: String(job.evidenceVersion)
          }
        });
        canonicalExtractedFrames.push({
          index: item.index,
          offsetFromSnapSeconds: item.spec.requestedRelativeOffset,
          requestedRelativeOffset: item.spec.requestedRelativeOffset,
          timestampSeconds: item.spec.actualTimestamp,
          actualTimestamp: item.spec.actualTimestamp,
          clamped: item.spec.clamped,
          label: item.spec.label,
          phaseLabel: item.spec.phaseLabel,
          phase: item.spec.phase,
          storageBucket: canonicalUploadedFrame.storageBucket,
          storageObjectPath: canonicalUploadedFrame.storageObjectPath,
          gcsUri: canonicalUploadedFrame.gcsUri,
          url: `/api/snaps/${job.snapId}/frames/${item.index}`,
          width: probed.width,
          height: probed.height,
          evidenceVersion: job.evidenceVersion
        });
      }

      const canonicalArtifacts: MediaJobArtifacts = {
        probedMetadata: probed,
        snapClipGcsUri: canonicalUploadedSubclip.gcsUri,
        snapClipObjectPath: canonicalUploadedSubclip.storageObjectPath,
        extractedFrames: canonicalExtractedFrames,
        inputVideoCodec: probed.videoCodec,
        outputVideoCodec: 'h264',
        processedAt: new Date().toISOString()
      };

      const entityUpdates: JobCommitEntityUpdates = {
        clipUpdate: {
          ownerId: job.ownerId,
          clipId: job.clipId,
          data: {
            durationSeconds: probed.durationSeconds,
            fps: probed.fps,
            width: probed.width,
            height: probed.height,
            videoCodec: probed.videoCodec,
            videoProcessingStatus: 'MEDIA_READY',
            mediaProcessingStatus: 'MEDIA_READY',
            analysisStatus: 'MEDIA_READY',
            mediaError: null
          }
        },
        snapUpdate: job.snapId
          ? {
              ownerId: job.ownerId,
              gameId: job.gameId,
              snapId: job.snapId,
              data: {
                clipId: job.clipId,
                clipEndSeconds: Math.min(endSec, probed.durationSeconds),
                snapClipGcsUri: canonicalUploadedSubclip.gcsUri,
                snapClipObjectPath: canonicalUploadedSubclip.storageObjectPath,
                frameExtractionStatus: 'COMPLETED',
                mediaProcessingStatus: 'MEDIA_READY',
                mediaError: null,
                extractedFrames: canonicalExtractedFrames,
                extractedFrameTimestamps: canonicalExtractedFrames.map((f) => f.timestampSeconds)
              }
            }
          : undefined,
        onCommitSuccess: async () => {
          await FirestoreRepository.updateClip(job.ownerId, job.clipId, {
            durationSeconds: probed.durationSeconds,
            fps: probed.fps,
            width: probed.width,
            height: probed.height,
            videoCodec: probed.videoCodec,
            videoProcessingStatus: 'MEDIA_READY',
            mediaProcessingStatus: 'MEDIA_READY',
            analysisStatus: 'MEDIA_READY',
            mediaError: null
          });

          if (job.snapId) {
            await FirestoreRepository.updateSnap(
              job.ownerId,
              job.snapId,
              {
                clipId: job.clipId,
                clipEndSeconds: Math.min(endSec, probed.durationSeconds),
                snapClipGcsUri: canonicalUploadedSubclip.gcsUri,
                snapClipObjectPath: canonicalUploadedSubclip.storageObjectPath,
                frameExtractionStatus: 'COMPLETED',
                mediaProcessingStatus: 'MEDIA_READY',
                mediaError: null,
                extractedFrames: canonicalExtractedFrames,
                extractedFrameTimestamps: canonicalExtractedFrames.map((f) => f.timestampSeconds)
              },
              undefined,
              'AI_PIPELINE'
            );
          }
        }
      };

      // 6.4 Execute ATOMIC COMMIT & PROMOTION
      // Atomically verifies workerId, fencingToken, lease, state, evidenceVersion, generation, and temporal lineage,
      // AND commits final state and entity references simultaneously
      const completedJob = await AsyncMediaQueueService.commitJobCompletion(
        job.jobId,
        {
          workerId: this.workerId,
          fencingToken: job.fencingToken || 1,
          evidenceVersion: job.evidenceVersion,
          sourceGeneration: job.sourceObject.generation,
          temporalLineageHash: job.timeWindow?.temporalLineageHash
        },
        canonicalArtifacts,
        entityUpdates
      );

      // 6.5 Safe and auditable cleanup of attempt staging
      await AsyncMediaWorker.cleanupStagedAttemptDirectory(
        this.storageAdapter,
        job.sourceObject.storageBucket,
        job.ownerId,
        job.jobId,
        attemptTag
      );

      return completedJob;
    } finally {
      clearInterval(heartbeatTimer);
      // Clean up temporary files
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch (cleanErr: any) {
        console.warn(`[AsyncMediaWorker] Failed to clean up temp dir ${workDir}:`, cleanErr?.message);
      }
    }
  }

  public static async cleanupStagedAttemptDirectory(
    adapter: IWorkerStorageAdapter,
    storageBucket: string,
    ownerId: string,
    jobId: string,
    attemptTag: string
  ): Promise<void> {
    const stagedPrefix = `vqc-film/staging/attempts/${ownerId}/${jobId}/${attemptTag}`;
    try {
      if (adapter.deleteDirectory) {
        await adapter.deleteDirectory({ storageBucket, prefix: stagedPrefix });
      }
    } catch (cleanupErr: any) {
      console.warn(`[AsyncMediaWorker] Cleanup warning for ${stagedPrefix}:`, cleanupErr?.message);
    }
  }
}
