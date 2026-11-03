import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import {
  VideoProcessingService,
  ProbedVideoMetadata,
  ComputedFrameTimestamp,
} from './videoProcessingService';
import { ExtractedFrameRecord } from '../types/football';

const execFileAsync = promisify(execFile);

export const SUPPORTED_LOCAL_VIDEO_EXTENSIONS = [
  '.mp4',
  '.mov',
  '.mkv',
  '.webm',
  '.avi',
  '.m4v',
] as const;

export const SUPPORTED_VIDEO_CODECS = [
  'h264',
  'hevc',
  'h265',
  'vp8',
  'vp9',
  'av1',
  'mpeg4',
  'prores',
  'mjpeg',
] as const;

export type LocalVideoErrorCode =
  | 'UNAUTHORIZED_LOCAL_PATH'
  | 'VIDEO_FILE_NOT_FOUND'
  | 'UNSUPPORTED_VIDEO_FORMAT'
  | 'CORRUPTED_VIDEO_FILE'
  | 'MISSING_VIDEO_CODEC'
  | 'OUT_OF_BOUNDS_TIMESTAMP'
  | 'FFMPEG_EXTRACTION_FAILED';

export class LocalVideoPipelineError extends Error {
  public readonly code: LocalVideoErrorCode;
  public readonly details?: Record<string, unknown>;

  constructor(
    code: LocalVideoErrorCode,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'LocalVideoPipelineError';
    this.code = code;
    this.details = details;
  }
}

export interface ManualSnapWindowInput {
  snapId?: string;
  snapNumber?: number;
  clipStartSeconds: number;
  snapMomentSeconds: number;
  clipEndSeconds: number;
  label?: string;
}

export interface ExtractedLocalSnapFrame extends ExtractedFrameRecord {
  snapId: string;
  videoSha256: string;
  frameSha256: string;
  localFilePath: string;
  base64Jpeg: string;
  actualTimestamp: number;
}

export interface MultimodalInlinePart {
  text?: string;
  inlineData?: {
    mimeType: 'image/jpeg';
    data: string;
  };
}

export interface LocalSnapAnalysisPackage {
  snapId: string;
  snapNumber: number;
  detectionSource: 'MANUAL_TIMESTAMP' | 'AUTO_SCENE_DETECTION' | 'AUTO_WINDOW_SEGMENTATION';
  sourceVideo: {
    resolvedPath: string;
    fileName: string;
    sizeBytes: number;
    videoSha256: string;
    metadata: ProbedVideoMetadata;
  };
  temporalWindow: {
    clipStartSeconds: number;
    snapMomentSeconds: number;
    clipEndSeconds: number;
    durationSeconds: number;
  };
  extractedFrames: ExtractedLocalSnapFrame[];
  multimodalParts: MultimodalInlinePart[];
}

export interface LocalVideoPipelineResult {
  pipelineVersion: '7.2.1';
  processedAt: string;
  sourceVideo: {
    resolvedPath: string;
    fileName: string;
    sizeBytes: number;
    videoSha256: string;
    metadata: ProbedVideoMetadata;
  };
  detectedEventTimestampsSec: number[];
  snapPackages: LocalSnapAnalysisPackage[];
}

export class LocalVideoAnalysisPipeline {
  /**
   * Returns the list of authorized root directories from which local videos can be analyzed.
   * Includes current workspace, OS temp dir, and any comma/semicolon-separated roots in VQC_AUTHORIZED_VIDEO_ROOTS.
   */
  public static getAuthorizedRoots(extraRoots: string[] = []): string[] {
    const envRoots = (process.env.VQC_AUTHORIZED_VIDEO_ROOTS || '')
      .split(/[;,]/)
      .map((s) => s.trim())
      .filter(Boolean);

    const baseRoots = [process.cwd(), os.tmpdir(), ...envRoots, ...extraRoots];
    return Array.from(new Set(baseRoots.map((r) => path.resolve(r))));
  }

  /**
   * Validates that a local path does not contain path-traversal sequences escaping authorized roots
   * or targeting sensitive OS directories.
   */
  public static validateAuthorizedPath(
    inputPath: string,
    extraAuthorizedRoots: string[] = []
  ): string {
    if (!inputPath || typeof inputPath !== 'string' || inputPath.trim().length === 0) {
      throw new LocalVideoPipelineError(
        'UNAUTHORIZED_LOCAL_PATH',
        'Local video path cannot be empty.'
      );
    }

    // Reject explicit raw traversal tokens before resolution
    const normalizedRaw = inputPath.replace(/\\/g, '/');
    if (normalizedRaw.split('/').includes('..')) {
      throw new LocalVideoPipelineError(
        'UNAUTHORIZED_LOCAL_PATH',
        `Path traversal token ("..") is not allowed in local video path: ${inputPath}`
      );
    }

    const resolved = path.resolve(inputPath);
    const lowerResolved = resolved.toLowerCase();

    // Block sensitive OS system paths explicitly
    const forbiddenPrefixes = [
      'c:\\windows',
      'c:\\program files',
      '/etc',
      '/proc',
      '/sys',
      '/root',
      '/var/run',
    ];
    for (const forbidden of forbiddenPrefixes) {
      if (lowerResolved.startsWith(forbidden)) {
        throw new LocalVideoPipelineError(
          'UNAUTHORIZED_LOCAL_PATH',
          `Access to protected system directory is forbidden: ${resolved}`
        );
      }
    }

    const authorizedRoots = this.getAuthorizedRoots(extraAuthorizedRoots);
    const isInsideAuthorizedRoot = authorizedRoots.some((root) => {
      const rel = path.relative(root, resolved);
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    });

    if (!isInsideAuthorizedRoot) {
      throw new LocalVideoPipelineError(
        'UNAUTHORIZED_LOCAL_PATH',
        `Local path "${resolved}" is outside authorized VQC video directories.`,
        { resolved, authorizedRoots }
      );
    }

    if (!fs.existsSync(resolved)) {
      throw new LocalVideoPipelineError(
        'VIDEO_FILE_NOT_FOUND',
        `Local video file does not exist: ${resolved}`
      );
    }

    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      throw new LocalVideoPipelineError(
        'VIDEO_FILE_NOT_FOUND',
        `Path points to a directory rather than a video file: ${resolved}`
      );
    }

    const ext = path.extname(resolved).toLowerCase();
    if (
      !SUPPORTED_LOCAL_VIDEO_EXTENSIONS.includes(
        ext as (typeof SUPPORTED_LOCAL_VIDEO_EXTENSIONS)[number]
      )
    ) {
      throw new LocalVideoPipelineError(
        'UNSUPPORTED_VIDEO_FORMAT',
        `Unsupported video container extension "${ext}". Supported formats: ${SUPPORTED_LOCAL_VIDEO_EXTENSIONS.join(', ')}`,
        { extension: ext }
      );
    }

    if (stat.size < 64) {
      throw new LocalVideoPipelineError(
        'CORRUPTED_VIDEO_FILE',
        `Video file is empty or truncated (${stat.size} bytes): ${resolved}`,
        { sizeBytes: stat.size }
      );
    }

    return resolved;
  }

  /**
   * Runs ffprobe on a local video file and strictly verifies:
   * - Valid container & readable streams
   * - Presence of at least one video stream (`codec_type === 'video'`)
   * - Supported video codec (`codec_name`)
   * - Positive, finite duration and resolution
   */
  public static async probeAndValidateLocalVideo(
    resolvedVideoPath: string
  ): Promise<ProbedVideoMetadata> {
    let stdout = '';
    try {
      const res = await execFileAsync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'stream=index,codec_type,codec_name,width,height,r_frame_rate:format=duration,format_name',
        '-of',
        'json',
        resolvedVideoPath,
      ]);
      stdout = res.stdout || '';
    } catch (err: any) {
      throw new LocalVideoPipelineError(
        'CORRUPTED_VIDEO_FILE',
        `ffprobe failed to read container headers (file corrupted or unreadable): ${
          err.message || String(err)
        }`,
        { path: resolvedVideoPath }
      );
    }

    let parsed: any;
    try {
      parsed = JSON.parse(stdout || '{}');
    } catch {
      throw new LocalVideoPipelineError(
        'CORRUPTED_VIDEO_FILE',
        `ffprobe returned malformed JSON metadata for ${resolvedVideoPath}`
      );
    }

    const streams: any[] = Array.isArray(parsed.streams) ? parsed.streams : [];
    const videoStream = streams.find((s) => s.codec_type === 'video');

    if (!videoStream) {
      throw new LocalVideoPipelineError(
        'MISSING_VIDEO_CODEC',
        `No valid video stream (codec_type=video) found in file "${path.basename(
          resolvedVideoPath
        )}". Audio-only or streamless containers cannot be analyzed.`
      );
    }

    const codecName = String(videoStream.codec_name || '').toLowerCase();
    if (
      !codecName ||
      !SUPPORTED_VIDEO_CODECS.includes(
        codecName as (typeof SUPPORTED_VIDEO_CODECS)[number]
      )
    ) {
      throw new LocalVideoPipelineError(
        'MISSING_VIDEO_CODEC',
        `Unsupported or missing video codec "${
          codecName || 'none'
        }". Supported codecs: ${SUPPORTED_VIDEO_CODECS.join(', ')}`,
        { codecName }
      );
    }

    const durationSeconds = Number(
      parseFloat(parsed.format?.duration || videoStream.duration || '0').toFixed(3)
    );
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0.1) {
      throw new LocalVideoPipelineError(
        'CORRUPTED_VIDEO_FILE',
        `Video file has invalid or zero duration (${durationSeconds}s).`
      );
    }

    let fps = 30;
    if (
      typeof videoStream.r_frame_rate === 'string' &&
      videoStream.r_frame_rate.includes('/')
    ) {
      const [num, den] = videoStream.r_frame_rate.split('/').map(Number);
      if (num > 0 && den > 0) {
        fps = Number((num / den).toFixed(2));
      }
    }

    const width = Number(videoStream.width || 0);
    const height = Number(videoStream.height || 0);
    if (width <= 0 || height <= 0) {
      throw new LocalVideoPipelineError(
        'CORRUPTED_VIDEO_FILE',
        `Video stream has invalid dimensions (${width}x${height}).`
      );
    }

    return {
      durationSeconds,
      fps,
      width,
      height,
      videoCodec: codecName,
    };
  }

  /**
   * Automatically detects visual scene/event transitions using FFmpeg's `select='gt(scene,threshold)',showinfo` filter.
   * When a continuous single-shot clip has no hard cuts, falls back deterministically to coaching snap windows.
   */
  public static async detectAutomaticSnapEvents(params: {
    resolvedVideoPath: string;
    durationSeconds: number;
    sceneThreshold?: number;
  }): Promise<{
    detectedTimestampsSec: number[];
    windows: Array<{
      snapNumber: number;
      clipStartSeconds: number;
      snapMomentSeconds: number;
      clipEndSeconds: number;
      source: 'AUTO_SCENE_DETECTION' | 'AUTO_WINDOW_SEGMENTATION';
    }>;
  }> {
    const threshold = params.sceneThreshold ?? 0.22;
    const detectedTimestampsSec: number[] = [];

    try {
      const { stderr } = await execFileAsync('ffmpeg', [
        '-hide_banner',
        '-i',
        params.resolvedVideoPath,
        '-vf',
        `select='gt(scene,${threshold})',showinfo`,
        '-f',
        'null',
        '-',
      ]);

      const ptsRegex = /pts_time:([0-9]+(?:\.[0-9]+)?)/g;
      let match: RegExpExecArray | null;
      while ((match = ptsRegex.exec(stderr || '')) !== null) {
        const ts = Number(parseFloat(match[1]).toFixed(3));
        if (Number.isFinite(ts) && ts >= 0 && ts <= params.durationSeconds) {
          detectedTimestampsSec.push(ts);
        }
      }
    } catch {
      // If scene filter fails on a specialized container, fallback to deterministic windowing below
    }

    const dur = params.durationSeconds;
    if (detectedTimestampsSec.length > 0) {
      const windows = detectedTimestampsSec.slice(0, 10).map((sceneTs, idx) => {
        const clipStartSeconds = Number(Math.max(0, sceneTs - 1.0).toFixed(3));
        const clipEndSeconds = Number(Math.min(dur, sceneTs + 4.0).toFixed(3));
        const snapMomentSeconds = Number(
          Math.min(clipEndSeconds - 0.1, Math.max(clipStartSeconds + 0.1, sceneTs + 0.5)).toFixed(3)
        );
        return {
          snapNumber: idx + 1,
          clipStartSeconds,
          snapMomentSeconds,
          clipEndSeconds,
          source: 'AUTO_SCENE_DETECTION' as const,
        };
      });
      return { detectedTimestampsSec, windows };
    }

    // Deterministic window segmentation when video is a continuous take
    const windowSize = Math.min(8.0, dur);
    const snapMoment = Number(Math.min(dur * 0.4, Math.max(0.5, windowSize * 0.35)).toFixed(3));
    return {
      detectedTimestampsSec: [snapMoment],
      windows: [
        {
          snapNumber: 1,
          clipStartSeconds: 0,
          snapMomentSeconds: snapMoment,
          clipEndSeconds: Number(windowSize.toFixed(3)),
          source: 'AUTO_WINDOW_SEGMENTATION',
        },
      ],
    };
  }

  /**
   * Validates manual timestamps against the probed video duration.
   * Rejects negative timestamps, inverted intervals (`clipStartSeconds >= clipEndSeconds`),
   * or timestamps exceeding `durationSeconds`.
   */
  public static validateManualSnapWindows(
    manualWindows: ManualSnapWindowInput[],
    durationSeconds: number
  ): Array<{
    snapId?: string;
    snapNumber: number;
    clipStartSeconds: number;
    snapMomentSeconds: number;
    clipEndSeconds: number;
  }> {
    return manualWindows.map((win, idx) => {
      if (
        !Number.isFinite(win.clipStartSeconds) ||
        !Number.isFinite(win.snapMomentSeconds) ||
        !Number.isFinite(win.clipEndSeconds)
      ) {
        throw new LocalVideoPipelineError(
          'OUT_OF_BOUNDS_TIMESTAMP',
          `Snap window #${idx + 1} contains non-finite timestamps.`
        );
      }

      if (win.clipStartSeconds < 0 || win.snapMomentSeconds < 0 || win.clipEndSeconds <= 0) {
        throw new LocalVideoPipelineError(
          'OUT_OF_BOUNDS_TIMESTAMP',
          `Negative or zero timestamps are out of bounds in snap #${idx + 1}: [${win.clipStartSeconds}, ${win.snapMomentSeconds}, ${win.clipEndSeconds}].`
        );
      }

      if (win.clipStartSeconds >= win.clipEndSeconds) {
        throw new LocalVideoPipelineError(
          'OUT_OF_BOUNDS_TIMESTAMP',
          `clipStartSeconds (${win.clipStartSeconds}s) must be strictly less than clipEndSeconds (${win.clipEndSeconds}s).`
        );
      }

      if (
        win.clipStartSeconds > durationSeconds ||
        win.snapMomentSeconds > durationSeconds ||
        win.clipEndSeconds > durationSeconds + 0.05
      ) {
        throw new LocalVideoPipelineError(
          'OUT_OF_BOUNDS_TIMESTAMP',
          `Requested timestamp window [${win.clipStartSeconds}s, ${win.clipEndSeconds}s] (snap=${win.snapMomentSeconds}s) exceeds video duration (${durationSeconds}s).`,
          { window: win, durationSeconds }
        );
      }

      if (
        win.snapMomentSeconds < win.clipStartSeconds ||
        win.snapMomentSeconds > win.clipEndSeconds
      ) {
        throw new LocalVideoPipelineError(
          'OUT_OF_BOUNDS_TIMESTAMP',
          `snapMomentSeconds (${win.snapMomentSeconds}s) must lie within [clipStartSeconds=${win.clipStartSeconds}s, clipEndSeconds=${win.clipEndSeconds}s].`
        );
      }

      return {
        snapId: win.snapId,
        snapNumber: win.snapNumber ?? idx + 1,
        clipStartSeconds: Number(win.clipStartSeconds.toFixed(3)),
        snapMomentSeconds: Number(Math.min(win.snapMomentSeconds, durationSeconds).toFixed(3)),
        clipEndSeconds: Number(Math.min(win.clipEndSeconds, durationSeconds).toFixed(3)),
      };
    });
  }

  /**
   * Executes the full local/external video analysis pipeline:
   * 1. Validates authorized path & container extension
   * 2. Probes stream metadata & verifies video codec
   * 3. Resolves manual snap windows OR runs automatic event/scene detection
   * 4. Extracts canonical coaching frames via FFmpeg and computes SHA-256 lineage hashes
   * 5. Builds multimodal inline payloads ready for the 6 VQC agents
   */
  public static async processLocalVideoFile(params: {
    localVideoPath: string;
    authorizedRoots?: string[];
    manualSnapWindows?: ManualSnapWindowInput[];
    autoDetectEvents?: boolean;
    outputFrameDirectory?: string;
    maxFramesPerSnap?: number;
  }): Promise<LocalVideoPipelineResult> {
    const resolvedPath = this.validateAuthorizedPath(
      params.localVideoPath,
      params.authorizedRoots
    );

    const stat = fs.statSync(resolvedPath);
    const videoBuffer = fs.readFileSync(resolvedPath);
    const videoSha256 = crypto.createHash('sha256').update(videoBuffer).digest('hex');

    const metadata = await this.probeAndValidateLocalVideo(resolvedPath);

    let detectedEventTimestampsSec: number[] = [];
    let resolvedWindows: Array<{
      snapId?: string;
      snapNumber: number;
      clipStartSeconds: number;
      snapMomentSeconds: number;
      clipEndSeconds: number;
      source: 'MANUAL_TIMESTAMP' | 'AUTO_SCENE_DETECTION' | 'AUTO_WINDOW_SEGMENTATION';
    }> = [];

    if (params.manualSnapWindows && params.manualSnapWindows.length > 0) {
      const validated = this.validateManualSnapWindows(
        params.manualSnapWindows,
        metadata.durationSeconds
      );
      resolvedWindows = validated.map((w) => ({
        ...w,
        source: 'MANUAL_TIMESTAMP' as const,
      }));
      detectedEventTimestampsSec = validated.map((w) => w.snapMomentSeconds);
    } else {
      const autoDetected = await this.detectAutomaticSnapEvents({
        resolvedVideoPath: resolvedPath,
        durationSeconds: metadata.durationSeconds,
      });
      detectedEventTimestampsSec = autoDetected.detectedTimestampsSec;
      resolvedWindows = autoDetected.windows;
    }

    const workDir =
      params.outputFrameDirectory ||
      fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-local-pipeline-'));
    if (!fs.existsSync(workDir)) {
      fs.mkdirSync(workDir, { recursive: true });
    }

    const shouldCleanupWorkDir = !params.outputFrameDirectory;
    const snapPackages: LocalSnapAnalysisPackage[] = [];

    try {
      for (const win of resolvedWindows) {
        const snapId =
          win.snapId ||
          `LOCAL-SNAP-${videoSha256.slice(0, 8)}-S${String(win.snapNumber).padStart(2, '0')}`;

        const computedSpecs: ComputedFrameTimestamp[] =
          VideoProcessingService.computeClampedFrameSpecs({
            clipStartSeconds: win.clipStartSeconds,
            snapMomentSeconds: win.snapMomentSeconds,
            clipEndSeconds: win.clipEndSeconds,
            videoDurationSeconds: metadata.durationSeconds,
          }).slice(0, params.maxFramesPerSnap ?? 12);

        const extractedFrames: ExtractedLocalSnapFrame[] = [];
        const multimodalParts: MultimodalInlinePart[] = [
          {
            text: `[VQC v7.2.1 LOCAL VIDEO SNAP PACKAGE] snapId=${snapId} | source=${path.basename(
              resolvedPath
            )} | sha256=${videoSha256.slice(0, 12)} | window=[${win.clipStartSeconds}s..${
              win.clipEndSeconds
            }s] | snapMoment=${win.snapMomentSeconds}s`,
          },
        ];

        for (let i = 0; i < computedSpecs.length; i++) {
          const spec = computedSpecs[i];
          const frameFileName = `${snapId}_frame_${String(i + 1).padStart(2, '0')}.jpg`;
          const framePath = path.join(workDir, frameFileName);

          try {
            await VideoProcessingService.extractSingleFrameJpeg({
              sourceVideoPath: resolvedPath,
              outputJpegPath: framePath,
              timestampSeconds: spec.actualTimestamp,
            });
          } catch (err: any) {
            throw new LocalVideoPipelineError(
              'FFMPEG_EXTRACTION_FAILED',
              `Failed to extract frame #${i + 1} at T=${spec.actualTimestamp}s: ${
                err.message || String(err)
              }`,
              { snapId, timestampSeconds: spec.actualTimestamp }
            );
          }

          const frameBytes = fs.readFileSync(framePath);
          const frameSha256 = crypto
            .createHash('sha256')
            .update(frameBytes)
            .digest('hex');
          const base64Jpeg = frameBytes.toString('base64');

          const frameRecord: ExtractedLocalSnapFrame = {
            index: i,
            snapId,
            videoSha256,
            frameSha256,
            localFilePath: framePath,
            base64Jpeg,
            offsetFromSnapSeconds: spec.requestedRelativeOffset,
            requestedRelativeOffset: spec.requestedRelativeOffset,
            timestampSeconds: spec.actualTimestamp,
            actualTimestamp: spec.actualTimestamp,
            clamped: spec.clamped,
            label: spec.label,
            phaseLabel: spec.phaseLabel,
            phase: spec.phase,
            storageBucket: 'LOCAL_FILESYSTEM',
            storageObjectPath: framePath,
            gcsUri: `local://${frameFileName}`,
            url: `local://${frameFileName}`,
            width: metadata.width,
            height: metadata.height,
          };

          extractedFrames.push(frameRecord);
          multimodalParts.push({
            text: `Frame #${i + 1} [${spec.phase}] ${spec.label} @ T=${spec.actualTimestamp}s (offset=${spec.requestedRelativeOffset}s, sha256=${frameSha256.slice(0, 10)})`,
          });
          multimodalParts.push({
            inlineData: {
              mimeType: 'image/jpeg',
              data: base64Jpeg,
            },
          });
        }

        snapPackages.push({
          snapId,
          snapNumber: win.snapNumber,
          detectionSource: win.source,
          sourceVideo: {
            resolvedPath,
            fileName: path.basename(resolvedPath),
            sizeBytes: stat.size,
            videoSha256,
            metadata,
          },
          temporalWindow: {
            clipStartSeconds: win.clipStartSeconds,
            snapMomentSeconds: win.snapMomentSeconds,
            clipEndSeconds: win.clipEndSeconds,
            durationSeconds: Number(
              (win.clipEndSeconds - win.clipStartSeconds).toFixed(3)
            ),
          },
          extractedFrames,
          multimodalParts,
        });
      }

      return {
        pipelineVersion: '7.2.1',
        processedAt: new Date().toISOString(),
        sourceVideo: {
          resolvedPath,
          fileName: path.basename(resolvedPath),
          sizeBytes: stat.size,
          videoSha256,
          metadata,
        },
        detectedEventTimestampsSec,
        snapPackages,
      };
    } finally {
      if (shouldCleanupWorkDir) {
        try {
          fs.rmSync(workDir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup warning
        }
      }
    }
  }
}
