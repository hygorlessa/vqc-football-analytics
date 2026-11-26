import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { CloudStorageService } from './cloudStorageService';
import { StorageCleanupService } from './storageCleanupService';
import { ClipRecord, ExtractedFrameRecord, SnapMaster } from '../types/football';
import { DeploymentConfig } from '../config/deploymentConfig';
import { FrameExtractionError, MediaProcessingError } from '../errors/vqcErrors';

const execFileAsync = promisify(execFile);

export interface ProbedVideoMetadata {
  durationSeconds: number;
  fps: number;
  width: number;
  height: number;
  videoCodec: string;
}

export interface SnapFrameOffsetSpec {
  offsetSeconds: number;
  offsetFromSnapSeconds: number;
  label: string;
  phase: ExtractedFrameRecord['phase'];
}

/**
 * High-density 24-frame football coaching sequence around Snap Moment (T=0). More stills than before so the read does not
 * depend on the video alone: eight pre-snap stills show the alignment and any shift, the snap and
 * early post-snap stills show keys and first steps, then the concept, the decision and the finish.
 * The twelve original offsets are all still present, so frame-delta citations (milestones 0, .25, .5, .75, 1, 1.5, 2, 3) hold.
 */
export const CANONICAL_SNAP_FRAME_OFFSETS: SnapFrameOffsetSpec[] = [
  { offsetSeconds: -2.0, offsetFromSnapSeconds: -2.0, label: 'T-2.00s Pre-Snap Alignment', phase: 'PRE-SNAP' },
  { offsetSeconds: -1.75, offsetFromSnapSeconds: -1.75, label: 'T-1.75s Pre-Snap Alignment', phase: 'PRE-SNAP' },
  { offsetSeconds: -1.5, offsetFromSnapSeconds: -1.5, label: 'T-1.50s Pre-Snap Alignment', phase: 'PRE-SNAP' },
  { offsetSeconds: -1.25, offsetFromSnapSeconds: -1.25, label: 'T-1.25s Pre-Snap Alignment', phase: 'PRE-SNAP' },
  { offsetSeconds: -1.0, offsetFromSnapSeconds: -1.0, label: 'T-1.00s Pre-Snap Alignment', phase: 'PRE-SNAP' },
  { offsetSeconds: -0.75, offsetFromSnapSeconds: -0.75, label: 'T-0.75s Motion / Shift', phase: 'PRE-SNAP' },
  { offsetSeconds: -0.5, offsetFromSnapSeconds: -0.5, label: 'T-0.50s Motion / Shift', phase: 'PRE-SNAP' },
  { offsetSeconds: -0.25, offsetFromSnapSeconds: -0.25, label: 'T-0.25s Final Pre-Snap Shell', phase: 'PRE-SNAP' },
  { offsetSeconds: 0.0, offsetFromSnapSeconds: 0.0, label: 'T=0.00s Ball Snap', phase: 'SNAP' },
  { offsetSeconds: 0.125, offsetFromSnapSeconds: 0.125, label: 'T+0.125s Initial OL/DL Keys', phase: 'EARLY POST-SNAP' },
  { offsetSeconds: 0.25, offsetFromSnapSeconds: 0.25, label: 'T+0.25s First Step / Leverage', phase: 'EARLY POST-SNAP' },
  { offsetSeconds: 0.375, offsetFromSnapSeconds: 0.375, label: 'T+0.375s First Step / Leverage', phase: 'EARLY POST-SNAP' },
  { offsetSeconds: 0.5, offsetFromSnapSeconds: 0.5, label: 'T+0.50s Safety Rotation / Run Fit', phase: 'EARLY POST-SNAP' },
  { offsetSeconds: 0.625, offsetFromSnapSeconds: 0.625, label: 'T+0.625s Safety Rotation / Run Fit', phase: 'EARLY POST-SNAP' },
  { offsetSeconds: 0.75, offsetFromSnapSeconds: 0.75, label: 'T+0.75s Route Stem / Rush Lane', phase: 'CONCEPT DEVELOPMENT' },
  { offsetSeconds: 1.0, offsetFromSnapSeconds: 1.0, label: 'T+1.00s Concept Window', phase: 'CONCEPT DEVELOPMENT' },
  { offsetSeconds: 1.25, offsetFromSnapSeconds: 1.25, label: 'T+1.25s Concept Window', phase: 'CONCEPT DEVELOPMENT' },
  { offsetSeconds: 1.5, offsetFromSnapSeconds: 1.5, label: 'T+1.50s Top of Drop / Break', phase: 'DECISION / THROW' },
  { offsetSeconds: 1.75, offsetFromSnapSeconds: 1.75, label: 'T+1.75s Top of Drop / Break', phase: 'DECISION / THROW' },
  { offsetSeconds: 2.0, offsetFromSnapSeconds: 2.0, label: 'T+2.00s Pocket / Delivery', phase: 'DECISION / THROW' },
  { offsetSeconds: 2.5, offsetFromSnapSeconds: 2.5, label: 'T+2.50s Pocket / Delivery', phase: 'DECISION / THROW' },
  { offsetSeconds: 3.0, offsetFromSnapSeconds: 3.0, label: 'T+3.00s Catch Point / Finish', phase: 'FINISH / AFTERMATH' },
  { offsetSeconds: 3.5, offsetFromSnapSeconds: 3.5, label: 'T+3.50s Catch Point / Finish', phase: 'FINISH / AFTERMATH' },
  { offsetSeconds: 4.0, offsetFromSnapSeconds: 4.0, label: 'T+4.00s Catch Point / Finish', phase: 'FINISH / AFTERMATH' }
];

export const CANONICAL_SNAP_FRAME_SPECS = CANONICAL_SNAP_FRAME_OFFSETS;

export interface ComputedFrameTimestamp {
  specIndex: number;
  requestedRelativeOffset: number;
  actualTimestamp: number;
  clamped: boolean;
  label: string;
  phaseLabel: string;
  phase: ExtractedFrameRecord['phase'];
}

export class VideoProcessingService {
  /**
   * Safety margin before exact EOF so `ffmpeg -ss <ts> -i source.mp4 -frames:v 1`
   * always lands on a decodable frame instead of seeking past the final PTS.
   */
  public static readonly EOF_FRAME_MARGIN_SECONDS = 0.1;

  public static getFfmpegBinary(): string {
    return process.env.FFMPEG_PATH || 'ffmpeg';
  }

  /**
   * Checks whether ffmpeg and ffprobe binaries are installed and executable.
   */
  public static async checkAvailability(): Promise<{
    available: boolean;
    ffmpegVersion?: string;
    ffprobeVersion?: string;
    error?: string;
  }> {
    try {
      const [ffmpegOut, ffprobeOut] = await Promise.all([
        execFileAsync('ffmpeg', ['-version']),
        execFileAsync('ffprobe', ['-version'])
      ]);
      return {
        available: true,
        ffmpegVersion: (ffmpegOut.stdout || '').split('\n')[0]?.trim(),
        ffprobeVersion: (ffprobeOut.stdout || '').split('\n')[0]?.trim()
      };
    } catch (err: any) {
      return {
        available: false,
        error: err.message || String(err)
      };
    }
  }

  /**
   * Evaluates whether a video clip is within the safe synchronous processing envelope for Cloud Run.
   * Prevents local /tmp disk exhaustion and memory OOM on multi-GB full-game files.
   */
  public static checkSyncProcessingEnvelope(
    sizeBytes: number,
    durationSeconds?: number
  ): {
    allowed: boolean;
    status: 'OK' | 'PROCESSING_REQUIRES_ASYNC_WORKER';
    reason?: string;
    maxSyncBytes: number;
  } {
    const maxSyncBytes = DeploymentConfig.MAX_SYNC_PROCESSING_BYTES;
    const maxSyncDuration = DeploymentConfig.MAX_SYNC_DURATION_SECONDS;

    if (sizeBytes > maxSyncBytes) {
      return {
        allowed: false,
        status: 'PROCESSING_REQUIRES_ASYNC_WORKER',
        reason: `File size (${(sizeBytes / (1024 * 1024)).toFixed(1)} MiB) exceeds synchronous Cloud Run processing limit (${(maxSyncBytes / (1024 * 1024)).toFixed(0)} MiB). Synchronous media extraction is blocked; trim the clip or process via an offline/async worker.`,
        maxSyncBytes
      };
    }

    if (durationSeconds !== undefined && durationSeconds > maxSyncDuration) {
      return {
        allowed: false,
        status: 'PROCESSING_REQUIRES_ASYNC_WORKER',
        reason: `Video duration (${durationSeconds.toFixed(1)}s) exceeds synchronous Cloud Run processing limit (${maxSyncDuration}s). Synchronous media extraction is blocked; trim the clip or process via an offline/async worker.`,
        maxSyncBytes
      };
    }

    return {
      allowed: true,
      status: 'OK',
      maxSyncBytes
    };
  }

  /**
   * Computes clamped and deduplicated frame extraction timestamps strictly within [clipStartSeconds, clipEndSeconds]
   * and strictly before exact video EOF when videoDurationSeconds is known.
   * Pure deterministic helper so unit tests can verify boundary clamping and deduplication directly.
   */
  public static computeClampedFrameSpecs(params: {
    clipStartSeconds: number;
    snapMomentSeconds: number;
    clipEndSeconds: number;
    videoDurationSeconds?: number;
  }): ComputedFrameTimestamp[] {
    const hasVideoDuration =
      typeof params.videoDurationSeconds === 'number' &&
      Number.isFinite(params.videoDurationSeconds) &&
      params.videoDurationSeconds > 0;

    const safeMaxTimestamp = hasVideoDuration
      ? Math.max(
          0,
          Number((params.videoDurationSeconds! - this.EOF_FRAME_MARGIN_SECONDS).toFixed(3))
        )
      : undefined;

    const effectiveStart =
      safeMaxTimestamp !== undefined
        ? Math.max(0, Math.min(params.clipStartSeconds, safeMaxTimestamp))
        : Math.max(0, params.clipStartSeconds);

    const maxDuration =
      safeMaxTimestamp !== undefined
        ? safeMaxTimestamp
        : Math.max(effectiveStart + 0.5, params.clipEndSeconds);

    const uncappedEnd = Math.max(
      effectiveStart + 0.1,
      Math.min(params.clipEndSeconds, maxDuration)
    );
    const effectiveEnd =
      safeMaxTimestamp !== undefined
        ? Math.min(safeMaxTimestamp, uncappedEnd)
        : uncappedEnd;

    const results: ComputedFrameTimestamp[] = [];
    const seenTimestamps = new Set<number>();

    for (let i = 0; i < CANONICAL_SNAP_FRAME_OFFSETS.length; i++) {
      const spec = CANONICAL_SNAP_FRAME_OFFSETS[i];
      const rawTs = Number((params.snapMomentSeconds + spec.offsetSeconds).toFixed(3));
      const clampedTs = Number(
        Math.max(effectiveStart, Math.min(effectiveEnd, rawTs)).toFixed(3)
      );
      const clamped = Math.abs(clampedTs - rawTs) > 0.0005;

      // Avoid duplicate frames when multiple offsets clamp to the exact same boundary timestamp
      if (seenTimestamps.has(clampedTs)) {
        if (clamped) {
          const existingFrame = results.find((r) => r.actualTimestamp === clampedTs);
          if (existingFrame) {
            existingFrame.clamped = true;
          }
        }
        continue;
      }
      seenTimestamps.add(clampedTs);

      results.push({
        specIndex: results.length,
        requestedRelativeOffset: spec.offsetSeconds,
        actualTimestamp: clampedTs,
        clamped,
        label: clamped ? `${spec.label} (Clamped to ${clampedTs}s)` : spec.label,
        phaseLabel: spec.phase,
        phase: spec.phase
      });
    }

    return results;
  }

  /**
   * Uses ffprobe to inspect real video stream metadata from a local file.
   */
  public static async probeLocalVideo(localVideoPath: string): Promise<ProbedVideoMetadata> {
    try {
      const { stdout } = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,r_frame_rate,codec_name:format=duration',
        '-of',
        'json',
        localVideoPath
      ]);

      const parsed = JSON.parse(stdout || '{}');
      const stream = parsed.streams?.[0] || {};
      const format = parsed.format || {};

      let fps = 30;
      if (typeof stream.r_frame_rate === 'string' && stream.r_frame_rate.includes('/')) {
        const [num, den] = stream.r_frame_rate.split('/').map(Number);
        if (num > 0 && den > 0) {
          fps = Number((num / den).toFixed(2));
        }
      }

      const durationSeconds = Number(parseFloat(format.duration || '10').toFixed(2));
      if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
        throw new Error('ffprobe returned invalid or zero duration');
      }

      return {
        durationSeconds,
        fps,
        width: Number(stream.width || 1920),
        height: Number(stream.height || 1080),
        videoCodec: String(stream.codec_name || 'h264')
      };
    } catch (err: any) {
      throw new MediaProcessingError(
        `ffprobe metadata inspection failed: ${err.message || String(err)}`,
        'FFPROBE_METADATA',
        true,
        'FFPROBE_FAILED',
        422
      );
    }
  }

  /**
   * Slices a snap sub-clip MP4 from the master video file using ffmpeg.
   * Uses coaching-grade H.264 quality (-preset fast -crf 18 -an) to preserve jersey numbers and hash marks.
   */
  public static async sliceSnapClip(params: {
    sourceVideoPath: string;
    outputClipPath: string;
    startSeconds: number;
    endSeconds: number;
  }): Promise<void> {
    const duration = Math.max(1.0, Number((params.endSeconds - params.startSeconds).toFixed(3)));
    const preset = process.env.FFMPEG_SUBCLIP_PRESET || 'fast';
    const crf = process.env.FFMPEG_SUBCLIP_CRF || '18';

    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-ss',
        String(Math.max(0, params.startSeconds)),
        '-i',
        params.sourceVideoPath,
        '-t',
        String(duration),
        '-c:v',
        'libx264',
        '-preset',
        preset,
        '-crf',
        crf,
        '-an',
        '-movflags',
        '+faststart',
        params.outputClipPath
      ]);

      if (!fs.existsSync(params.outputClipPath) || fs.statSync(params.outputClipPath).size === 0) {
        throw new Error('ffmpeg produced an empty or missing sub-clip file');
      }
    } catch (err: any) {
      throw new MediaProcessingError(
        `ffmpeg snap sub-clip encoding failed: ${err.message || String(err)}`,
        'SNAP_SUBCLIP_ENCODE',
        true,
        'SUBCLIP_ENCODE_FAILED',
        422
      );
    }
  }

  /**
   * Extracts a single high-resolution JPEG frame at an exact timestamp using ffmpeg.
   */
  public static async extractSingleFrameJpeg(params: {
    sourceVideoPath: string;
    outputJpegPath: string;
    timestampSeconds: number;
  }): Promise<void> {
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-ss',
        String(Math.max(0, params.timestampSeconds)),
        '-i',
        params.sourceVideoPath,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        params.outputJpegPath
      ]);

      if (!fs.existsSync(params.outputJpegPath) || fs.statSync(params.outputJpegPath).size === 0) {
        throw new Error(`ffmpeg produced an empty or missing JPEG at T=${params.timestampSeconds}s`);
      }
    } catch (err: any) {
      throw new FrameExtractionError(
        `ffmpeg frame extraction failed at T=${params.timestampSeconds}s: ${err.message || String(err)}`,
        true,
        { timestampSeconds: params.timestampSeconds }
      );
    }
  }

  /**
   * End-to-end real media processing pipeline for a Snap:
   * 1. Enforces MAX_SYNC_PROCESSING_BYTES OOM safeguard before downloading
   * 2. Downloads master clip from GCS to /tmp
   * 3. Runs ffprobe for real video metadata (duration, fps, width, height, codec)
   * 4. Slices the snap sub-clip [clipStartSeconds, clipEndSeconds] and uploads to GCS
   * 5. Clamps & deduplicates frame timestamps strictly within [clipStartSeconds, clipEndSeconds],
   *    extracts JPEG frames via ffmpeg, and uploads all frames to GCS.
   * Never silently swallows errors.
   */
  public static async processSnapMedia(params: {
    userId: string;
    clip: ClipRecord;
    snap: SnapMaster;
  }): Promise<{
    probedMetadata: ProbedVideoMetadata;
    snapClipGcsUri: string;
    snapClipObjectPath: string;
    extractedFrames: ExtractedFrameRecord[];
  }> {
    const { userId, clip, snap } = params;

    // 1. Check synchronous processing size envelope BEFORE downloading to /tmp
    const sizeCheck = this.checkSyncProcessingEnvelope(clip.sizeBytes);
    if (!sizeCheck.allowed) {
      throw new MediaProcessingError(
        sizeCheck.reason || 'File exceeds synchronous processing limit.',
        'SIZE_ENVELOPE_CHECK',
        false,
        'PROCESSING_REQUIRES_ASYNC_WORKER',
        422,
        { sizeBytes: clip.sizeBytes, maxSyncBytes: sizeCheck.maxSyncBytes }
      );
    }

    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `vqc-media-${snap.snapId}-`));
    const localSourcePath = path.join(workDir, 'source.mp4');
    const localSubClipPath = path.join(workDir, 'snap_clip.mp4');
    const uploadedArtifacts: Array<{ storageBucket: string; storageObjectPath: string }> = [];

    try {
      console.log(
        JSON.stringify({
          event: 'VIDEO_PROCESSING_START',
          snapId: snap.snapId,
          clipId: clip.clipId,
          gcsUri: clip.gcsUri,
          sizeBytes: clip.sizeBytes
        })
      );

      // 2. Download source video from private GCS bucket
      try {
        await CloudStorageService.downloadToLocalFile({
          storageBucket: clip.storageBucket,
          storageObjectPath: clip.storageObjectPath,
          destLocalPath: localSourcePath
        });
      } catch (dlErr: any) {
        throw new MediaProcessingError(
          `Failed to download source video from GCS (${clip.gcsUri}): ${dlErr.message || String(dlErr)}`,
          'SOURCE_DOWNLOAD',
          true,
          'SOURCE_DOWNLOAD_FAILED',
          502
        );
      }

      // 3. Probe real video stream metadata via ffprobe
      const probedMetadata = await this.probeLocalVideo(localSourcePath);

      // Verify duration envelope
      const durationCheck = this.checkSyncProcessingEnvelope(
        clip.sizeBytes,
        probedMetadata.durationSeconds
      );
      if (!durationCheck.allowed) {
        throw new MediaProcessingError(
          durationCheck.reason || 'Video duration exceeds synchronous processing limit.',
          'SIZE_ENVELOPE_CHECK',
          false,
          'PROCESSING_REQUIRES_ASYNC_WORKER',
          422,
          { durationSeconds: probedMetadata.durationSeconds }
        );
      }

      const actualDuration = probedMetadata.durationSeconds;
      const startSec = Math.max(
        0,
        Math.min(snap.clipStartSeconds || 0, Math.max(0, actualDuration - 0.5))
      );
      const endSec = Math.min(
        actualDuration,
        Math.max(
          startSec + 0.5,
          Math.min(snap.clipEndSeconds || actualDuration, actualDuration)
        )
      );
      const requestedSnapMoment =
        typeof snap.snapMomentSeconds === 'number' && Number.isFinite(snap.snapMomentSeconds)
          ? snap.snapMomentSeconds
          : 3.0;
      const snapMomentSec = Math.max(startSec, Math.min(requestedSnapMoment, endSec));

      // 4. Slice snap sub-clip locally
      await this.sliceSnapClip({
        sourceVideoPath: localSourcePath,
        outputClipPath: localSubClipPath,
        startSeconds: startSec,
        endSeconds: endSec
      });

      // 5. Compute clamped & deduplicated frame specs strictly within [startSec, endSec] and before EOF,
      //    and extract all JPEG frames locally BEFORE uploading to GCS so extraction errors never leave partial uploads.
      const computedSpecs = this.computeClampedFrameSpecs({
        clipStartSeconds: startSec,
        snapMomentSeconds: snapMomentSec,
        clipEndSeconds: endSec,
        videoDurationSeconds: actualDuration
      });

      if (computedSpecs.length === 0) {
        throw new FrameExtractionError(
          `No valid frame timestamps could be computed for window [${startSec}, ${endSec}].`,
          false
        );
      }

      const localFramePaths: string[] = [];
      for (let i = 0; i < computedSpecs.length; i++) {
        const spec = computedSpecs[i];
        const localFramePath = path.join(
          workDir,
          `frame_${String(i + 1).padStart(2, '0')}.jpg`
        );

        await this.extractSingleFrameJpeg({
          sourceVideoPath: localSourcePath,
          outputJpegPath: localFramePath,
          timestampSeconds: spec.actualTimestamp
        });
        localFramePaths.push(localFramePath);
      }

      // 6. Upload sliced sub-clip and extracted JPEG frames to storage; roll back on partial upload failure
      const snapClipObjectPath = CloudStorageService.buildSnapClipObjectPath({
        userId,
        gameId: snap.gameId,
        snapId: snap.snapId
      });

      let uploadedSubClip: { storageBucket: string; storageObjectPath: string; gcsUri: string };
      try {
        uploadedSubClip = await CloudStorageService.uploadLocalFile({
          localPath: localSubClipPath,
          storageBucket: clip.storageBucket,
          destObjectPath: snapClipObjectPath,
          contentType: 'video/mp4',
          metadata: {
            snapId: snap.snapId,
            gameId: snap.gameId,
            ownerId: userId,
            startSeconds: String(startSec),
            endSeconds: String(endSec)
          }
        });
        uploadedArtifacts.push({
          storageBucket: uploadedSubClip.storageBucket,
          storageObjectPath: uploadedSubClip.storageObjectPath
        });
      } catch (upErr: any) {
        throw new MediaProcessingError(
          `Failed to upload sliced snap sub-clip to GCS: ${upErr.message || String(upErr)}`,
          'ARTIFACT_UPLOAD',
          true,
          'ARTIFACT_UPLOAD_FAILED',
          502
        );
      }

      const extractedFrames: ExtractedFrameRecord[] = [];

      for (let i = 0; i < computedSpecs.length; i++) {
        const spec = computedSpecs[i];
        const localFramePath = localFramePaths[i];

        const frameObjectPath = CloudStorageService.buildSnapFrameObjectPath({
          userId,
          gameId: snap.gameId,
          snapId: snap.snapId,
          frameIndex: i
        });

        let uploadedFrame: { storageBucket: string; storageObjectPath: string; gcsUri: string };
        try {
          uploadedFrame = await CloudStorageService.uploadLocalFile({
            localPath: localFramePath,
            storageBucket: clip.storageBucket,
            destObjectPath: frameObjectPath,
            contentType: 'image/jpeg',
            metadata: {
              snapId: snap.snapId,
              gameId: snap.gameId,
              ownerId: userId,
              frameIndex: String(i),
              timestampSeconds: String(spec.actualTimestamp),
              requestedRelativeOffset: String(spec.requestedRelativeOffset),
              clamped: String(spec.clamped),
              phase: spec.phase
            }
          });
          uploadedArtifacts.push({
            storageBucket: uploadedFrame.storageBucket,
            storageObjectPath: uploadedFrame.storageObjectPath
          });
        } catch (frameUpErr: any) {
          throw new MediaProcessingError(
            `Failed to upload extracted frame #${i + 1} to GCS: ${frameUpErr.message || String(frameUpErr)}`,
            'ARTIFACT_UPLOAD',
            true,
            'FRAME_UPLOAD_FAILED',
            502
          );
        }

        extractedFrames.push({
          index: i,
          offsetFromSnapSeconds: spec.requestedRelativeOffset,
          requestedRelativeOffset: spec.requestedRelativeOffset,
          timestampSeconds: spec.actualTimestamp,
          actualTimestamp: spec.actualTimestamp,
          clamped: spec.clamped,
          label: spec.label,
          phaseLabel: spec.phaseLabel,
          phase: spec.phase,
          storageBucket: uploadedFrame.storageBucket,
          storageObjectPath: uploadedFrame.storageObjectPath,
          gcsUri: uploadedFrame.gcsUri,
          url: `/api/snaps/${snap.snapId}/frames/${i}`,
          width: probedMetadata.width,
          height: probedMetadata.height
        });
      }

      console.log(
        JSON.stringify({
          event: 'VIDEO_PROCESSING_COMPLETE',
          snapId: snap.snapId,
          clipId: clip.clipId,
          snapClipGcsUri: uploadedSubClip.gcsUri,
          framesExtracted: extractedFrames.length,
          probedMetadata
        })
      );

      return {
        probedMetadata,
        snapClipGcsUri: uploadedSubClip.gcsUri,
        snapClipObjectPath: uploadedSubClip.storageObjectPath,
        extractedFrames
      };
    } catch (err) {
      if (uploadedArtifacts.length > 0) {
        let cleaned = 0;
        for (const artifact of uploadedArtifacts) {
          try {
            const deleted = await StorageCleanupService.deleteObjectIfExists(
              artifact.storageBucket,
              artifact.storageObjectPath
            );
            if (deleted) cleaned++;
          } catch {
            // Preserve the original media processing error
          }
        }
        console.warn(
          JSON.stringify({
            event: 'VIDEO_PROCESSING_ROLLBACK_CLEANUP',
            snapId: snap.snapId,
            clipId: clip.clipId,
            attempted: uploadedArtifacts.length,
            deleted: cleaned
          })
        );
      }
      throw err;
    } finally {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch {
        // Ignore temp dir cleanup warning
      }
    }
  }
}
