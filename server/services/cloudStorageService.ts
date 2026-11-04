import fs from 'fs';
import path from 'path';
import { GCPConfig } from '../config/gcpConfig';
import { DeploymentConfig } from '../config/deploymentConfig';
import { StorageNotConfiguredError, UploadSessionError, MediaProcessingError } from '../errors/vqcErrors';
import type { ClipRecord, SnapMaster } from '../types/football';

export type MediaPlaybackStatus =
  | 'PLAYABLE'
  | 'FILE_NOT_FOUND'
  | 'ACCESS_DENIED'
  | 'SIGNED_URL_UNAVAILABLE_OR_EXPIRED'
  | 'UNSUPPORTED_FORMAT'
  | 'CONNECTION_ERROR'
  | 'UNVERIFIED_DB_RECORD';

export interface SnapMediaUrlsResponse {
  snapId: string;
  playbackUrl: string;
  snapClipUrl?: string;
  frameUrls: Record<number, string>;
  mediaStatus: MediaPlaybackStatus;
  deliveryMode: 'SIGNED_URL' | 'AUTHENTICATED_STREAM' | 'NONE';
  activeSource: 'PRIMARY_CLIP' | 'SNAP_SUBCLIP' | 'NONE';
  clipId: string | null;
  matchedBy: 'CLIP_ID' | 'LEGACY_UNAMBIGUOUS_FILENAME' | 'SNAP_SUBCLIP_ONLY' | 'NONE';
  mimeType?: string;
  videoCodec?: string;
  sizeBytes?: number;
  durationSeconds?: number;
  errorCode?: string;
  errorMessage?: string;
  canConfirmSnapMoment: boolean;
}

export interface GcsObjectInspectionResult {
  status: 'AVAILABLE' | 'NOT_FOUND' | 'ACCESS_DENIED' | 'CONNECTION_ERROR';
  sizeBytes?: number;
  contentType?: string;
  errorMessage?: string;
}

export interface ByteRangeParseResult {
  isRange: boolean;
  satisfiable: boolean;
  start: number;
  end: number;
  contentLength: number;
  totalSize: number;
  reason?: string;
}

export interface StorageConfigStatus {
  isConfigured: boolean;
  storageMode: 'GCS_PRODUCTION' | 'LOCAL_DEVELOPMENT' | 'MISCONFIGURED';
  bucketName?: string;
  projectId?: string;
  serviceName: string;
  publicAppOrigin: string;
  allowedCorsOrigins: string[];
  maxSyncProcessingBytes: number;
  missingVariables: string[];
  requiredIamRoles: string[];
  corsOrigin: string;
  setupInstructions: {
    step1: string;
    step2: string;
    step3: string;
    step4: string;
  };
}

export class CloudStorageService {
  public static getBucketName(): string {
    return GCPConfig.getBucketName() || '';
  }

  public static getStatus(reqOrigin?: string): StorageConfigStatus {
    const bucketName = GCPConfig.getBucketName();
    const projectId = GCPConfig.getProjectId();

    const localMode = this.isLocalStorageMode();
    const missing: string[] = [];
    if (!localMode) {
      if (!projectId) missing.push('GCP_PROJECT_ID');
      if (!bucketName) missing.push('GCS_BUCKET');
    }

    const allowedCorsOrigins = DeploymentConfig.getAllowedCorsOrigins(reqOrigin ? [reqOrigin] : []);
    const defaultOrigin = reqOrigin || DeploymentConfig.PUBLIC_APP_ORIGIN;

    return {
      isConfigured: missing.length === 0,
      storageMode: localMode ? 'LOCAL_DEVELOPMENT' : missing.length === 0 ? 'GCS_PRODUCTION' : 'MISCONFIGURED',
      bucketName: localMode ? 'LOCAL' : bucketName || undefined,
      projectId: projectId || undefined,
      serviceName: DeploymentConfig.APP_SERVICE_NAME,
      publicAppOrigin: DeploymentConfig.PUBLIC_APP_ORIGIN,
      allowedCorsOrigins,
      maxSyncProcessingBytes: DeploymentConfig.MAX_SYNC_PROCESSING_BYTES,
      missingVariables: missing,
      requiredIamRoles: [
        'roles/storage.objectUser on the private GCS film bucket (Cloud Run Service Account)',
        'roles/iam.serviceAccountTokenCreator on the Cloud Run Service Account (for V4 Signed URLs)',
        `roles/storage.objectViewer on the private GCS film bucket for ${DeploymentConfig.CLOUD_RUN_SPEC.vertexAiServiceAgent} (Vertex AI Service Agent)`
      ],
      corsOrigin: defaultOrigin,
      setupInstructions: {
        step1: 'Run ./scripts/provision-gcp.ps1 -ProjectId <your-project-id> (or apply Terraform in ./infra) to provision the private GCS bucket, Firestore database, and IAM bindings.',
        step2: 'Set GCP_PROJECT_ID and GCS_BUCKET in your .env or Cloud Run environment variables.',
        step3: 'Ensure the Vertex AI Service Agent has roles/storage.objectViewer on the bucket so Gemini can read gs:// URIs directly.',
        step4: 'Apply CORS to the bucket using: gcloud storage buckets update gs://<your-bucket-name> --cors-file=cors.json'
      }
    };
  }

  private static sanitizeSegment(val: string, fallback: string = 'default'): string {
    const cleaned = (val || fallback).replace(/[^a-zA-Z0-9._-]/g, '_');
    return cleaned || fallback;
  }

  /**
   * Redacts query parameters, signatures, credentials, or tokens from any URL before logging or error reporting.
   */
  public static redactSensitiveUrl(rawUrl?: string | null): string {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const trimmed = rawUrl.trim();
    if (!trimmed) return '';
    try {
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        const parsed = new URL(trimmed);
        return `${parsed.origin}${parsed.pathname}${parsed.search ? '?<REDACTED_SIGNED_PARAMS>' : ''}`;
      }
      const qIdx = trimmed.indexOf('?');
      return qIdx >= 0 ? `${trimmed.slice(0, qIdx)}?<REDACTED_PARAMS>` : trimmed;
    } catch {
      const qIdx = trimmed.indexOf('?');
      return qIdx >= 0 ? `${trimmed.slice(0, qIdx)}?<REDACTED_PARAMS>` : trimmed;
    }
  }

  /**
   * Verifies that a GCS object path strictly belongs to the requesting user's namespace
   * (and optionally the exact gameId and snapId for sub-clips/frames) with zero path traversal.
   */
  public static isObjectPathOwnedByUser(params: {
    storageObjectPath?: string | null;
    userId: string;
    gameId?: string;
    snapId?: string;
  }): boolean {
    const rawPath = params.storageObjectPath;
    if (!rawPath || typeof rawPath !== 'string' || !params.userId) return false;
    if (
      rawPath.includes('..') ||
      rawPath.includes('\\') ||
      rawPath.startsWith('/') ||
      rawPath.includes('://')
    ) {
      return false;
    }
    const cleanUser = this.sanitizeSegment(params.userId, 'user');
    const userPrefix = `vqc-film/users/${cleanUser}/`;
    if (!rawPath.startsWith(userPrefix)) {
      return false;
    }
    if (params.gameId && params.snapId) {
      const cleanGame = this.sanitizeSegment(params.gameId, 'game');
      const cleanSnap = this.sanitizeSegment(params.snapId, 'snap');
      const snapPrefix = `vqc-film/users/${cleanUser}/games/${cleanGame}/snaps/${cleanSnap}/`;
      const clipPrefix = `vqc-film/users/${cleanUser}/teams/`;
      if (!rawPath.startsWith(snapPrefix) && !rawPath.startsWith(clipPrefix)) {
        return false;
      }
    }
    return true;
  }

  /** Buckets that mean "a file on this machine" (development seed clips); never a real GCS bucket. */
  public static isLocalMediaBucket(storageBucket: string | undefined | null): boolean {
    return storageBucket === 'LOCAL' || storageBucket === 'LOCAL_DISK';
  }

  /**
   * Local-disk media is a development convenience, off by default: it needs VQC_LOCAL_MEDIA_ROOT, is never
   * served in production, and only resolves files that really live inside that root (symlinks and `..` included).
   * Returns the resolved path, or null when the file must not be served.
   */
  public static resolveLocalMediaPath(
    storageBucket: string | undefined | null,
    storageObjectPath: string | undefined | null
  ): string | null {
    if (!this.isLocalMediaBucket(storageBucket) || !storageObjectPath) return null;
    const root = process.env.VQC_LOCAL_MEDIA_ROOT;
    if (!root || process.env.NODE_ENV === 'production') return null;
    try {
      const realRoot = fs.realpathSync(path.resolve(root));
      // Object paths written by the local storage mode are relative to the root; absolute paths must still resolve inside it.
      const realFile = fs.realpathSync(path.resolve(realRoot, storageObjectPath));
      const relative = path.relative(realRoot, realFile);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return null;
      return fs.statSync(realFile).isFile() ? realFile : null;
    } catch {
      return null;
    }
  }

  /**
   * Local storage mode (development only): uploads, sub-clips and frames live under VQC_LOCAL_MEDIA_ROOT instead of a GCS bucket.
   * It is on only when that root is set, the process is not production, and no GCS bucket is configured, so a real deployment never
   * falls back to disk. Google Cloud (Vertex) analysis needs gs:// objects and is therefore not available in this mode.
   */
  public static isLocalStorageMode(): boolean {
    return Boolean(process.env.VQC_LOCAL_MEDIA_ROOT?.trim()) && process.env.NODE_ENV !== 'production' && !this.getBucketName();
  }

  /** The bucket records and routes should use when a record does not carry its own. */
  public static defaultStorageBucket(): string {
    return this.isLocalStorageMode() ? 'LOCAL' : this.getBucketName();
  }

  /** Content type of a locally stored object, from its extension (sub-clips and uploads are video, frames are JPEG). */
  public static localContentType(filePath: string): string {
    const types: Record<string, string> = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };
    return types[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
  }

  /** Absolute write target for a relative object path, confined to the local root (never outside it, never through `..`). */
  public static resolveLocalWritePath(storageObjectPath: string): string {
    const root = process.env.VQC_LOCAL_MEDIA_ROOT?.trim();
    if (!root || process.env.NODE_ENV === 'production') throw new Error('Local storage mode is not enabled.');
    if (!storageObjectPath || storageObjectPath.includes('..') || storageObjectPath.includes('\\') || path.isAbsolute(storageObjectPath) || storageObjectPath.includes(':')) {
      throw new Error('Unsafe local object path.');
    }
    fs.mkdirSync(root, { recursive: true });
    const realRoot = fs.realpathSync(path.resolve(root));
    const target = path.resolve(realRoot, storageObjectPath);
    if (!target.startsWith(realRoot + path.sep)) throw new Error('Local object path escapes the storage root.');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    return target;
  }

  /**
   * Evaluates whether a video file's container MIME type and codec are compatible with HTML5 <video> playback.
   */
  public static evaluateBrowserVideoCompatibility(params: {
    mimeType?: string | null;
    videoCodec?: string | null;
    filename?: string | null;
  }): {
    compatible: boolean;
    reason?: string;
    normalizedMimeType: string;
    normalizedCodec?: string;
  } {
    const rawMime = (params.mimeType || '').trim().toLowerCase().split(';')[0];
    const rawCodec = (params.videoCodec || '').trim().toLowerCase();
    const ext = params.filename ? path.extname(params.filename).toLowerCase() : '';

    const incompatibleExtensions = new Set(['.avi', '.mkv', '.wmv', '.flv', '.mxf', '.ts', '.vob']);
    const compatibleExtensions = new Set(['.mp4', '.m4v', '.webm', '.mov', '']);

    const incompatibleMimes = new Set([
      'video/avi',
      'video/x-msvideo',
      'video/x-matroska',
      'video/x-ms-wmv',
      'video/x-flv',
      'video/mpeg',
      'video/mp2t',
      'application/mxf'
    ]);
    const compatibleMimes = new Set([
      'video/mp4',
      'video/webm',
      'video/quicktime',
      'video/x-m4v',
      'application/octet-stream',
      ''
    ]);

    const incompatibleCodecs = new Set([
      'hevc',
      'h265',
      'hev1',
      'hvc1',
      'prores',
      'dnxhd',
      'mpeg2video',
      'wmv3',
      'vc1',
      'rawvideo',
      'theora',
      'mpeg4'
    ]);
    const compatibleCodecs = new Set(['h264', 'avc1', 'avc', 'vp8', 'vp9', 'av1', 'unknown', '']);

    if (ext && incompatibleExtensions.has(ext)) {
      return {
        compatible: false,
        reason: `Unsupported video container extension "${ext}" for browser playback. Please use MP4 (H.264) or WebM.`,
        normalizedMimeType: rawMime || 'application/octet-stream',
        normalizedCodec: rawCodec || undefined
      };
    }

    if (rawMime && incompatibleMimes.has(rawMime)) {
      return {
        compatible: false,
        reason: `Unsupported video MIME type "${rawMime}" for browser playback. Please use video/mp4 (H.264) or video/webm.`,
        normalizedMimeType: rawMime,
        normalizedCodec: rawCodec || undefined
      };
    }

    if (rawMime && !compatibleMimes.has(rawMime) && !rawMime.startsWith('video/mp4') && !rawMime.startsWith('video/webm')) {
      return {
        compatible: false,
        reason: `Unrecognized or incompatible video MIME type "${rawMime}".`,
        normalizedMimeType: rawMime,
        normalizedCodec: rawCodec || undefined
      };
    }

    if (ext && !compatibleExtensions.has(ext)) {
      return {
        compatible: false,
        reason: `Unsupported video file extension "${ext}".`,
        normalizedMimeType: rawMime || 'video/mp4',
        normalizedCodec: rawCodec || undefined
      };
    }

    if (rawCodec && incompatibleCodecs.has(rawCodec)) {
      return {
        compatible: false,
        reason: `Unsupported video codec "${rawCodec}" for direct browser playback. H.264 (avc1), VP9, or AV1 is required.`,
        normalizedMimeType: rawMime || 'video/mp4',
        normalizedCodec: rawCodec
      };
    }

    if (rawCodec && !compatibleCodecs.has(rawCodec)) {
      return {
        compatible: false,
        reason: `Unrecognized video codec "${rawCodec}" for direct browser playback.`,
        normalizedMimeType: rawMime || 'video/mp4',
        normalizedCodec: rawCodec
      };
    }

    const effectiveMime =
      rawMime && rawMime !== 'application/octet-stream'
        ? rawMime
        : ext === '.webm'
        ? 'video/webm'
        : ext === '.mov'
        ? 'video/quicktime'
        : 'video/mp4';

    return {
      compatible: true,
      normalizedMimeType: effectiveMime,
      normalizedCodec: rawCodec && rawCodec !== 'unknown' ? rawCodec : undefined
    };
  }

  /**
   * Inspects an object in Google Cloud Storage to verify existence, non-zero size, and read permissions.
   */
  public static async inspectObject(params: {
    storageBucket: string;
    storageObjectPath: string;
  }): Promise<GcsObjectInspectionResult> {
    if (!params.storageBucket || !params.storageObjectPath) {
      return {
        status: 'NOT_FOUND',
        errorMessage: 'Missing storage bucket or object path.'
      };
    }
    if (this.isLocalMediaBucket(params.storageBucket)) {
      const localPath = this.resolveLocalMediaPath(params.storageBucket, params.storageObjectPath);
      if (localPath) {
        return {
          status: 'AVAILABLE',
          sizeBytes: fs.statSync(localPath).size,
          contentType: this.localContentType(localPath)
        };
      }
      return {
        status: 'NOT_FOUND',
        errorMessage: 'Local development media is not available.'
      };
    }
    try {
      const storage = GCPConfig.getStorage();
      const bucket = storage.bucket(params.storageBucket);
      const file = bucket.file(params.storageObjectPath);

      const [exists] = await file.exists();
      if (!exists) {
        return {
          status: 'NOT_FOUND',
          errorMessage: 'Video object not found in private Google Cloud Storage bucket.'
        };
      }

      const [metadata] = await file.getMetadata();
      const sizeBytes = Number(metadata?.size || 0);
      if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
        return {
          status: 'NOT_FOUND',
          sizeBytes: 0,
          errorMessage: 'Video object in Google Cloud Storage has 0 bytes.'
        };
      }

      return {
        status: 'AVAILABLE',
        sizeBytes,
        contentType: (metadata?.contentType as string) || 'video/mp4'
      };
    } catch (err: any) {
      const code = Number(err?.code || err?.status || err?.httpStatus || 0);
      const msg = String(err?.message || err || 'Unknown storage error');
      if (code === 403 || /permission|forbidden|access denied|not authorized/i.test(msg)) {
        return {
          status: 'ACCESS_DENIED',
          errorMessage: 'Google Cloud Storage read permission denied (HTTP 403).'
        };
      }
      if (code === 404 || /not found|no such object/i.test(msg)) {
        return {
          status: 'NOT_FOUND',
          errorMessage: 'Video object not found in Google Cloud Storage (HTTP 404).'
        };
      }
      if (
        code === 502 ||
        code === 503 ||
        code === 504 ||
        /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|fetch failed|network|socket hang up/i.test(msg)
      ) {
        return {
          status: 'CONNECTION_ERROR',
          errorMessage: 'Network connection failure while contacting Google Cloud Storage.'
        };
      }
      return {
        status: 'CONNECTION_ERROR',
        errorMessage: `Storage inspection error: ${msg}`
      };
    }
  }

  /**
   * Parses and validates an HTTP Range header against the total byte size of a media object (RFC 9110).
   */
  public static parseAndValidateByteRange(
    rangeHeader: string | undefined,
    totalSize: number
  ): ByteRangeParseResult {
    if (!rangeHeader || !rangeHeader.trim()) {
      return {
        isRange: false,
        satisfiable: totalSize > 0,
        start: 0,
        end: Math.max(0, totalSize - 1),
        contentLength: Math.max(0, totalSize),
        totalSize
      };
    }

    if (totalSize <= 0) {
      return {
        isRange: true,
        satisfiable: false,
        start: 0,
        end: 0,
        contentLength: 0,
        totalSize,
        reason: 'Resource has 0 bytes; range not satisfiable.'
      };
    }

    const trimmed = rangeHeader.trim();
    if (!trimmed.startsWith('bytes=')) {
      return {
        isRange: true,
        satisfiable: false,
        start: 0,
        end: 0,
        contentLength: 0,
        totalSize,
        reason: 'Only "bytes" range unit is supported.'
      };
    }

    const spec = trimmed.slice('bytes='.length).trim();
    if (!spec || spec.includes(',')) {
      return {
        isRange: true,
        satisfiable: false,
        start: 0,
        end: 0,
        contentLength: 0,
        totalSize,
        reason: 'Malformed or multipart byte range specification.'
      };
    }

    const match = /^(\d*)-(\d*)$/.exec(spec);
    if (!match) {
      return {
        isRange: true,
        satisfiable: false,
        start: 0,
        end: 0,
        contentLength: 0,
        totalSize,
        reason: 'Invalid byte range syntax.'
      };
    }

    const [, startStr, endStr] = match;
    if (!startStr && !endStr) {
      return {
        isRange: true,
        satisfiable: false,
        start: 0,
        end: 0,
        contentLength: 0,
        totalSize,
        reason: 'Empty byte range bounds.'
      };
    }

    let start: number;
    let end: number;

    if (!startStr && endStr) {
      // Suffix byte-range-spec: bytes=-500 (last 500 bytes)
      const suffixLength = parseInt(endStr, 10);
      if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
        return {
          isRange: true,
          satisfiable: false,
          start: 0,
          end: 0,
          contentLength: 0,
          totalSize,
          reason: 'Suffix byte range length must be > 0.'
        };
      }
      start = Math.max(0, totalSize - suffixLength);
      end = totalSize - 1;
    } else {
      start = parseInt(startStr, 10);
      if (!Number.isFinite(start) || start < 0 || start >= totalSize) {
        return {
          isRange: true,
          satisfiable: false,
          start: 0,
          end: 0,
          contentLength: 0,
          totalSize,
          reason: `Range start ${start} is outside resource size ${totalSize}.`
        };
      }

      if (endStr) {
        const parsedEnd = parseInt(endStr, 10);
        if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
          return {
            isRange: true,
            satisfiable: false,
            start: 0,
            end: 0,
            contentLength: 0,
            totalSize,
            reason: `Range end ${parsedEnd} is less than range start ${start}.`
          };
        }
        end = Math.min(parsedEnd, totalSize - 1);
      } else {
        end = totalSize - 1;
      }
    }

    return {
      isRange: true,
      satisfiable: true,
      start,
      end,
      contentLength: end - start + 1,
      totalSize
    };
  }

  /**
   * Generates canonical object path for original master film clip:
   * vqc-film/users/{userId}/teams/{teamId}/opponents/{opponentId}/games/{gameId}/clips/{clipId}/original/{filename}
   */
  public static buildStorageObjectPath(params: {
    userId: string;
    teamId?: string;
    opponentId?: string;
    gameId: string;
    clipId: string;
    filename: string;
  }): string {
    const cleanUser = this.sanitizeSegment(params.userId, 'user');
    const cleanTeam = this.sanitizeSegment(params.teamId || 'default-team', 'default-team');
    const cleanOpp = this.sanitizeSegment(params.opponentId || 'default-opp', 'default-opp');
    const cleanGame = this.sanitizeSegment(params.gameId, 'game');
    const cleanClip = this.sanitizeSegment(params.clipId, 'clip');
    const cleanFile = this.sanitizeSegment(params.filename, 'film.mp4');

    return `vqc-film/users/${cleanUser}/teams/${cleanTeam}/opponents/${cleanOpp}/games/${cleanGame}/clips/${cleanClip}/original/${cleanFile}`;
  }

  /**
   * Generates canonical object path for a sliced snap sub-clip:
   * vqc-film/users/{userId}/games/{gameId}/snaps/{snapId}/clip.mp4
   */
  public static buildSnapClipObjectPath(params: {
    userId: string;
    gameId: string;
    snapId: string;
  }): string {
    const cleanUser = this.sanitizeSegment(params.userId, 'user');
    const cleanGame = this.sanitizeSegment(params.gameId, 'game');
    const cleanSnap = this.sanitizeSegment(params.snapId, 'snap');
    return `vqc-film/users/${cleanUser}/games/${cleanGame}/snaps/${cleanSnap}/clip.mp4`;
  }

  /**
   * Generates canonical object path for an extracted high-density snap frame:
   * vqc-film/users/{userId}/games/{gameId}/snaps/{snapId}/frames/frame_{01..12}.jpg
   */
  public static buildSnapFrameObjectPath(params: {
    userId: string;
    gameId: string;
    snapId: string;
    frameIndex: number;
  }): string {
    const cleanUser = this.sanitizeSegment(params.userId, 'user');
    const cleanGame = this.sanitizeSegment(params.gameId, 'game');
    const cleanSnap = this.sanitizeSegment(params.snapId, 'snap');
    const paddedIndex = String(params.frameIndex + 1).padStart(2, '0');
    return `vqc-film/users/${cleanUser}/games/${cleanGame}/snaps/${cleanSnap}/frames/frame_${paddedIndex}.jpg`;
  }

  /**
   * Authorizes and initiates a direct browser-to-GCS resumable upload session.
   * Never falls back to local disk or Node.js proxy chunking.
   */
  public static async createResumableUploadSession(params: {
    userId: string;
    teamId?: string;
    opponentId?: string;
    gameId: string;
    clipId: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    requestOrigin?: string;
  }): Promise<{
    uploadUrl: string;
    storageBucket: string;
    storageObjectPath: string;
    gcsUri: string;
  }> {
    if (this.isLocalStorageMode()) {
      const localObjectPath = this.buildStorageObjectPath({
        userId: params.userId,
        teamId: params.teamId,
        opponentId: params.opponentId,
        gameId: params.gameId,
        clipId: params.clipId,
        filename: params.originalFilename
      });
      this.resolveLocalWritePath(localObjectPath); // validates and creates the folder
      return {
        uploadUrl: `/api/local-upload/${encodeURIComponent(params.clipId)}`,
        storageBucket: 'LOCAL',
        storageObjectPath: localObjectPath,
        gcsUri: ''
      };
    }
    const bucketName = this.getBucketName();
    if (!bucketName) {
      throw new StorageNotConfiguredError(
        'Missing required GCS_BUCKET environment variable. Refusing silent local fallback.'
      );
    }
    const storageObjectPath = this.buildStorageObjectPath({
      userId: params.userId,
      teamId: params.teamId,
      opponentId: params.opponentId,
      gameId: params.gameId,
      clipId: params.clipId,
      filename: params.originalFilename
    });

    console.log(
      JSON.stringify({
        event: 'GCS_RESUMABLE_SESSION_REQUEST',
        clipId: params.clipId,
        gameId: params.gameId,
        userId: params.userId,
        originalFilename: params.originalFilename,
        mimeType: params.mimeType,
        sizeBytes: params.sizeBytes,
        bucketName
      })
    );

    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(bucketName);
    const file = bucket.file(storageObjectPath);
    const origin =
      params.requestOrigin ||
      DeploymentConfig.PUBLIC_APP_ORIGIN ||
      'http://localhost:3000';

    try {
      const [uploadUrl] = await file.createResumableUpload({
        origin,
        metadata: {
          contentType: params.mimeType,
          metadata: {
            clipId: params.clipId,
            gameId: params.gameId,
            ownerId: params.userId,
            originalFilename: params.originalFilename
          }
        }
      });

      const gcsUri = `gs://${bucketName}/${storageObjectPath}`;

      console.log(
        JSON.stringify({
          event: 'GCS_RESUMABLE_UPLOAD_AUTHORIZED',
          clipId: params.clipId,
          gameId: params.gameId,
          bucket: bucketName,
          objectPath: storageObjectPath,
          gcsUri
        })
      );

      return {
        uploadUrl,
        storageBucket: bucketName,
        storageObjectPath,
        gcsUri
      };
    } catch (err: any) {
      console.error(
        JSON.stringify({
          event: 'GCS_RESUMABLE_UPLOAD_INIT_FAILED',
          clipId: params.clipId,
          bucket: bucketName,
          error: err.message || String(err)
        })
      );
      throw new UploadSessionError(
        `Google Cloud Storage resumable session creation failed on bucket "${bucketName}": ${err.message}. Verify bucket existence, CORS policy, and service account IAM roles.`,
        true,
        { clipId: params.clipId, bucketName }
      );
    }
  }

  /**
   * Finalizes upload after browser reports completion.
   * Verifies object presence and metadata in Google Cloud Storage.
   */
  public static async finalizeUpload(params: {
    clipId: string;
    storageBucket: string;
    storageObjectPath: string;
    mimeType?: string;
  }): Promise<{
    sizeBytes: number;
    gcsUri: string;
    confirmed: boolean;
    contentType?: string;
  }> {
    if (this.isLocalMediaBucket(params.storageBucket)) {
      const localPath = this.resolveLocalMediaPath(params.storageBucket, params.storageObjectPath);
      const localSize = localPath ? fs.statSync(localPath).size : 0;
      if (!localPath) {
        throw new MediaProcessingError('Uploaded file not found in local storage.', 'GCS_FINALIZE', true, 'GCS_OBJECT_NOT_FOUND', 404, { clipId: params.clipId });
      }
      if (localSize <= 0) {
        throw new MediaProcessingError('Uploaded file in local storage has 0 bytes.', 'GCS_FINALIZE', false, 'GCS_OBJECT_EMPTY', 422, { clipId: params.clipId });
      }
      return { sizeBytes: localSize, gcsUri: '', confirmed: true, contentType: params.mimeType };
    }

    const gcsUri = `gs://${params.storageBucket}/${params.storageObjectPath}`;

    console.log(
      JSON.stringify({
        event: 'GCS_FINALIZING_UPLOAD',
        clipId: params.clipId,
        bucket: params.storageBucket,
        objectPath: params.storageObjectPath
      })
    );

    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(params.storageBucket);
    const file = bucket.file(params.storageObjectPath);

    const [exists] = await file.exists();
    if (!exists) {
      console.error(
        JSON.stringify({
          event: 'GCS_OBJECT_NOT_FOUND',
          clipId: params.clipId,
          bucket: params.storageBucket,
          objectPath: params.storageObjectPath
        })
      );
      throw new MediaProcessingError(
        `Uploaded object not found in Google Cloud Storage at ${gcsUri}. Upload may have been interrupted or failed.`,
        'GCS_FINALIZE',
        true,
        'GCS_OBJECT_NOT_FOUND',
        404,
        { clipId: params.clipId, gcsUri }
      );
    }

    const [metadata] = await file.getMetadata();
    const sizeBytes = Number(metadata.size || 0);
    if (sizeBytes <= 0) {
      throw new MediaProcessingError(
        `Uploaded object at ${gcsUri} has 0 bytes.`,
        'GCS_FINALIZE',
        false,
        'GCS_OBJECT_EMPTY',
        422,
        { clipId: params.clipId, gcsUri }
      );
    }

    console.log(
      JSON.stringify({
        event: 'GCS_UPLOAD_CONFIRMED',
        clipId: params.clipId,
        gcsUri,
        sizeBytes
      })
    );

    return {
      sizeBytes,
      gcsUri,
      confirmed: true,
      contentType: metadata.contentType as string | undefined
    };
  }

  /**
   * Generates a short-lived V4 signed read URL for private playback in the browser video player,
   * falling back to the authenticated range stream endpoint if the local ADC cannot sign blobs.
   */
  public static async getPlaybackUrl(params: {
    clipId: string;
    storageBucket: string;
    storageObjectPath: string;
    expiresInMinutes?: number;
  }): Promise<string> {
    try {
      if (this.isLocalMediaBucket(params.storageBucket)) {
        return `/api/clips/${encodeURIComponent(params.clipId)}/stream`;
      }
      return await this.getSignedReadUrl({
        storageBucket: params.storageBucket,
        storageObjectPath: params.storageObjectPath,
        expiresInMinutes: params.expiresInMinutes || 30
      });
    } catch (err: any) {
      console.warn(
        `[CloudStorageService] V4 Signed URL generation failed (${err.message}), using authenticated range stream /api/clips/${params.clipId}/stream`
      );
      return `/api/clips/${encodeURIComponent(params.clipId)}/stream`;
    }
  }

  /**
   * Generates a V4 signed read URL for any GCS object (clip or extracted frame JPEG).
   */
  public static async getSignedReadUrl(params: {
    storageBucket: string;
    storageObjectPath: string;
    expiresInMinutes?: number;
  }): Promise<string> {
    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(params.storageBucket);
    const file = bucket.file(params.storageObjectPath);

    const expires = Date.now() + (params.expiresInMinutes || 30) * 60 * 1000;
    const [signedUrl] = await file.getSignedUrl({
      version: 'v4',
      action: 'read',
      expires
    });
    return signedUrl;
  }

  /**
   * Resolves the clip corresponding to a SnapMaster record:
   * - If snap.clipId is present, verifies ownership and game scope.
   * - For legacy snaps without clipId, searches ONLY within the same ownerId and gameId for an
   *   unambiguous filename match. Never automatically selects a different clip if 0 or >1 clips match.
   */
  public static async resolveClipForSnap(params: {
    userId: string;
    snap: SnapMaster;
    getClipWithAccessCheck: (
      ownerId: string,
      clipId: string
    ) => Promise<{ status: 'FOUND'; clip: ClipRecord } | { status: 'FORBIDDEN' } | { status: 'NOT_FOUND' }>;
    getGameClips: (ownerId: string, gameId: string) => Promise<ClipRecord[]>;
  }): Promise<
    | { status: 'RESOLVED'; clip: ClipRecord; matchedBy: 'CLIP_ID' | 'LEGACY_UNAMBIGUOUS_FILENAME' }
    | { status: 'ACCESS_DENIED'; errorCode: string; errorMessage: string }
    | { status: 'INVALID_CLIP_REFERENCE'; errorCode: string; errorMessage: string }
    | { status: 'UNMAPPED_LEGACY_CLIP'; errorCode: string; errorMessage: string }
    | { status: 'AMBIGUOUS_LEGACY_CLIP'; errorCode: string; errorMessage: string }
  > {
    const { userId, snap, getClipWithAccessCheck, getGameClips } = params;

    if (snap.ownerId && snap.ownerId !== userId) {
      return {
        status: 'ACCESS_DENIED',
        errorCode: 'MEDIA_ACCESS_DENIED',
        errorMessage: 'Access denied: snap belongs to a different user.'
      };
    }

    if (snap.clipId && snap.clipId.trim()) {
      const lookup = await getClipWithAccessCheck(userId, snap.clipId.trim());
      if (lookup.status === 'FORBIDDEN') {
        return {
          status: 'ACCESS_DENIED',
          errorCode: 'MEDIA_ACCESS_DENIED',
          errorMessage: 'Access denied: referenced clip belongs to another user.'
        };
      }
      if (lookup.status === 'NOT_FOUND') {
        return {
          status: 'INVALID_CLIP_REFERENCE',
          errorCode: 'CLIP_NOT_FOUND',
          errorMessage: `Referenced clip "${snap.clipId}" does not exist in Firestore.`
        };
      }
      if (lookup.clip.gameId !== snap.gameId) {
        return {
          status: 'INVALID_CLIP_REFERENCE',
          errorCode: 'CROSS_GAME_CLIP_REFERENCE',
          errorMessage: `Referenced clip "${snap.clipId}" belongs to a different game.`
        };
      }
      return {
        status: 'RESOLVED',
        clip: lookup.clip,
        matchedBy: 'CLIP_ID'
      };
    }

    // Legacy record without clipId: look up ONLY within the same ownerId and gameId
    const targetFile = (snap.clipFile || '').trim();
    if (!targetFile || targetFile.toUpperCase() === 'UNKNOWN') {
      return {
        status: 'UNMAPPED_LEGACY_CLIP',
        errorCode: 'UNMAPPED_LEGACY_CLIP',
        errorMessage: 'Legacy snap has no clipId and no valid clipFile name registered.'
      };
    }

    const gameClips = await getGameClips(userId, snap.gameId);
    const scopedClips = gameClips.filter(
      (c) => c.ownerId === userId && c.gameId === snap.gameId && c.uploadStatus !== 'FAILED'
    );

    const normalizeName = (name?: string) =>
      (name || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '_');
    const rawTargetLower = targetFile.toLowerCase();
    const normTarget = normalizeName(targetFile);

    const exactMatches = scopedClips.filter((c) => {
      const origLower = (c.originalFilename || '').trim().toLowerCase();
      const fileLower = (c.filename || '').trim().toLowerCase();
      return (
        origLower === rawTargetLower ||
        fileLower === rawTargetLower ||
        normalizeName(c.originalFilename) === normTarget ||
        normalizeName(c.filename) === normTarget
      );
    });

    if (exactMatches.length === 1) {
      return {
        status: 'RESOLVED',
        clip: exactMatches[0],
        matchedBy: 'LEGACY_UNAMBIGUOUS_FILENAME'
      };
    }

    if (exactMatches.length > 1) {
      return {
        status: 'AMBIGUOUS_LEGACY_CLIP',
        errorCode: 'AMBIGUOUS_LEGACY_CLIP',
        errorMessage: `Multiple clips (${exactMatches.length}) in game "${snap.gameId}" match filename "${snap.clipFile}". Refusing automatic clip selection without an explicit clipId.`
      };
    }

    return {
      status: 'UNMAPPED_LEGACY_CLIP',
      errorCode: 'UNMAPPED_LEGACY_CLIP',
      errorMessage: `No uploaded clip in game "${snap.gameId}" matches legacy filename "${snap.clipFile}".`
    };
  }

  /**
   * Resolves the complete media URL bundle and diagnostic playback status for a SnapMaster record.
   * Prioritizes short-lived V4 Signed URLs when available, falls back to authenticated HTTP Range streaming,
   * validates and utilizes snapClipUrl when appropriate, and enforces strict per-user and per-game isolation.
   */
  public static async resolveSnapMediaBundle(params: {
    userId: string;
    snap: SnapMaster;
    allowStreamFallback?: boolean;
    deps?: {
      getClipWithAccessCheck?: (
        ownerId: string,
        clipId: string
      ) => Promise<{ status: 'FOUND'; clip: ClipRecord } | { status: 'FORBIDDEN' } | { status: 'NOT_FOUND' }>;
      getGameClips?: (ownerId: string, gameId: string) => Promise<ClipRecord[]>;
      inspectObject?: (p: {
        storageBucket: string;
        storageObjectPath: string;
      }) => Promise<GcsObjectInspectionResult>;
      getSignedReadUrl?: (p: {
        storageBucket: string;
        storageObjectPath: string;
        expiresInMinutes?: number;
      }) => Promise<string>;
    };
  }): Promise<{ httpStatus: number; body: SnapMediaUrlsResponse }> {
    const { userId, snap } = params;
    const allowStreamFallback = params.allowStreamFallback !== false;
    const inspectObj = params.deps?.inspectObject || this.inspectObject.bind(this);
    const signUrl = params.deps?.getSignedReadUrl || this.getSignedReadUrl.bind(this);

    if (snap.ownerId && snap.ownerId !== userId) {
      return {
        httpStatus: 403,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          frameUrls: {},
          mediaStatus: 'ACCESS_DENIED',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: snap.clipId || null,
          matchedBy: 'NONE',
          errorCode: 'MEDIA_ACCESS_DENIED',
          errorMessage: 'Access denied: snap belongs to another user.',
          canConfirmSnapMoment: false
        }
      };
    }

    const gcsUriBucketMatch =
      typeof snap.snapClipGcsUri === 'string'
        ? snap.snapClipGcsUri.match(/^gs:\/\/([^/]+)\//)
        : null;
    const defaultBucket =
      this.getBucketName() ||
      (gcsUriBucketMatch ? gcsUriBucketMatch[1] : '') ||
      snap.extractedFrames?.[0]?.storageBucket ||
      '';
    let signingAvailable = true;

    const trySignOrFallback = async (
      storageBucket: string,
      storageObjectPath: string,
      fallbackStreamPath: string
    ): Promise<{
      url: string;
      deliveryMode: 'SIGNED_URL' | 'AUTHENTICATED_STREAM' | 'NONE';
    }> => {
      if (this.isLocalMediaBucket(storageBucket)) {
        return { url: fallbackStreamPath, deliveryMode: 'AUTHENTICATED_STREAM' };
      }
      if (signingAvailable) {
        try {
          const signed = await signUrl({
            storageBucket,
            storageObjectPath,
            expiresInMinutes: 30
          });
          if (signed) {
            return { url: signed, deliveryMode: 'SIGNED_URL' };
          }
        } catch {
          signingAvailable = false;
        }
      }
      if (allowStreamFallback) {
        return { url: fallbackStreamPath, deliveryMode: 'AUTHENTICATED_STREAM' };
      }
      return { url: '', deliveryMode: 'NONE' };
    };

    // 1. Validate & resolve snapClipUrl (sliced H.264 sub-clip in GCS) if present on the snap
    let snapClipUrl: string | undefined;
    let snapClipDeliveryMode: 'SIGNED_URL' | 'AUTHENTICATED_STREAM' | 'NONE' = 'NONE';
    let snapClipVerified = false;
    let snapClipScopeViolation = false;
    let snapClipSizeBytes: number | undefined;

    if (snap.snapClipObjectPath && snap.snapClipObjectPath.trim()) {
      const subClipOwned = this.isObjectPathOwnedByUser({
        storageObjectPath: snap.snapClipObjectPath,
        userId,
        gameId: snap.gameId,
        snapId: snap.snapId
      });
      if (!subClipOwned) {
        snapClipScopeViolation = true;
      } else if (defaultBucket) {
        const subInspection = await inspectObj({
          storageBucket: defaultBucket,
          storageObjectPath: snap.snapClipObjectPath
        });
        if (subInspection.status === 'AVAILABLE') {
          const subResolved = await trySignOrFallback(
            defaultBucket,
            snap.snapClipObjectPath,
            `/api/snaps/${encodeURIComponent(snap.snapId)}/subclip/stream`
          );
          if (subResolved.url) {
            snapClipUrl = subResolved.url;
            snapClipDeliveryMode = subResolved.deliveryMode;
            snapClipVerified = true;
            snapClipSizeBytes = subInspection.sizeBytes;
          }
        }
      }
    }

    // 2. Resolve frameUrls (using V4 signed URLs when signing is available, or authenticated frame stream route)
    const frameUrls: Record<number, string> = {};
    if (Array.isArray(snap.extractedFrames)) {
      for (const frame of snap.extractedFrames) {
        const frameBucket = frame.storageBucket || defaultBucket;
        if (
          frame.storageObjectPath &&
          this.isObjectPathOwnedByUser({
            storageObjectPath: frame.storageObjectPath,
            userId,
            gameId: snap.gameId,
            snapId: snap.snapId
          })
        ) {
          const resolvedFrame = await trySignOrFallback(
            frameBucket,
            frame.storageObjectPath,
            `/api/snaps/${encodeURIComponent(snap.snapId)}/frames/${frame.index}`
          );
          frameUrls[frame.index] =
            resolvedFrame.url || `/api/snaps/${encodeURIComponent(snap.snapId)}/frames/${frame.index}`;
        }
      }
    }

    // 3. Resolve primary clip record
    const getClipFn =
      params.deps?.getClipWithAccessCheck ||
      (async () => ({ status: 'NOT_FOUND' as const }));
    const getGameClipsFn = params.deps?.getGameClips || (async () => []);

    const clipResolution = await this.resolveClipForSnap({
      userId,
      snap,
      getClipWithAccessCheck: getClipFn,
      getGameClips: getGameClipsFn
    });

    if (clipResolution.status === 'ACCESS_DENIED') {
      return {
        httpStatus: 403,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          frameUrls: {},
          mediaStatus: 'ACCESS_DENIED',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: snap.clipId || null,
          matchedBy: 'NONE',
          errorCode: clipResolution.errorCode,
          errorMessage: clipResolution.errorMessage,
          canConfirmSnapMoment: false
        }
      };
    }

    if (clipResolution.status !== 'RESOLVED') {
      if (snapClipScopeViolation) {
        return {
          httpStatus: 403,
          body: {
            snapId: snap.snapId,
            playbackUrl: '',
            frameUrls,
            mediaStatus: 'ACCESS_DENIED',
            deliveryMode: 'NONE',
            activeSource: 'NONE',
            clipId: snap.clipId || null,
            matchedBy: 'NONE',
            errorCode: 'SUBCLIP_SCOPE_VIOLATION',
            errorMessage: 'Access denied: snap sub-clip path violates tenant/game scope.',
            canConfirmSnapMoment: false
          }
        };
      }

      // If primary clip could not be resolved, utilize verified snapClipUrl if available
      if (snapClipVerified && snapClipUrl) {
        return {
          httpStatus: 200,
          body: {
            snapId: snap.snapId,
            playbackUrl: snapClipUrl,
            snapClipUrl,
            frameUrls,
            mediaStatus: 'PLAYABLE',
            deliveryMode: snapClipDeliveryMode,
            activeSource: 'SNAP_SUBCLIP',
            clipId: snap.clipId || null,
            matchedBy: 'SNAP_SUBCLIP_ONLY',
            mimeType: 'video/mp4',
            videoCodec: 'h264',
            sizeBytes: snapClipSizeBytes,
            durationSeconds: snap.clipEndSeconds,
            canConfirmSnapMoment: true
          }
        };
      }

      const isInvalidClipRef = clipResolution.status === 'INVALID_CLIP_REFERENCE';
      return {
        httpStatus: 200,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          snapClipUrl,
          frameUrls,
          mediaStatus: isInvalidClipRef ? 'FILE_NOT_FOUND' : 'UNVERIFIED_DB_RECORD',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: snap.clipId || null,
          matchedBy: 'NONE',
          errorCode: clipResolution.errorCode,
          errorMessage: clipResolution.errorMessage,
          canConfirmSnapMoment: false
        }
      };
    }

    // 4. Validate resolved primary clip storage path, GCS presence, and codec compatibility
    const clip = clipResolution.clip;
    if (!clip.storageBucket || !clip.storageObjectPath || clip.uploadStatus === 'PENDING') {
      if (snapClipVerified && snapClipUrl) {
        return {
          httpStatus: 200,
          body: {
            snapId: snap.snapId,
            playbackUrl: snapClipUrl,
            snapClipUrl,
            frameUrls,
            mediaStatus: 'PLAYABLE',
            deliveryMode: snapClipDeliveryMode,
            activeSource: 'SNAP_SUBCLIP',
            clipId: clip.clipId,
            matchedBy: clipResolution.matchedBy,
            mimeType: 'video/mp4',
            videoCodec: 'h264',
            sizeBytes: snapClipSizeBytes,
            durationSeconds: snap.clipEndSeconds,
            canConfirmSnapMoment: true
          }
        };
      }

      return {
        httpStatus: 200,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          snapClipUrl,
          frameUrls,
          mediaStatus: 'UNVERIFIED_DB_RECORD',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: clip.clipId,
          matchedBy: clipResolution.matchedBy,
          errorCode: 'CLIP_UPLOAD_UNVERIFIED',
          errorMessage: 'Clip record is registered in Firestore, but upload to Google Cloud Storage is not yet finalized.',
          canConfirmSnapMoment: false
        }
      };
    }

    if (
      !this.isObjectPathOwnedByUser({
        storageObjectPath: clip.storageObjectPath,
        userId
      })
    ) {
      return {
        httpStatus: 403,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          frameUrls: {},
          mediaStatus: 'ACCESS_DENIED',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: clip.clipId,
          matchedBy: clipResolution.matchedBy,
          errorCode: 'CLIP_PATH_SCOPE_VIOLATION',
          errorMessage: 'Access denied: clip storage path belongs to another user namespace.',
          canConfirmSnapMoment: false
        }
      };
    }

    const gcsInspection = await inspectObj({
      storageBucket: clip.storageBucket,
      storageObjectPath: clip.storageObjectPath
    });

    if (gcsInspection.status === 'ACCESS_DENIED') {
      return {
        httpStatus: 403,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          frameUrls: {},
          mediaStatus: 'ACCESS_DENIED',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: clip.clipId,
          matchedBy: clipResolution.matchedBy,
          errorCode: 'GCS_PERMISSION_DENIED',
          errorMessage: gcsInspection.errorMessage || 'Google Cloud Storage permission denied (403).',
          canConfirmSnapMoment: false
        }
      };
    }

    if (gcsInspection.status === 'CONNECTION_ERROR') {
      return {
        httpStatus: 200,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          snapClipUrl,
          frameUrls,
          mediaStatus: 'CONNECTION_ERROR',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: clip.clipId,
          matchedBy: clipResolution.matchedBy,
          errorCode: 'GCS_CONNECTION_ERROR',
          errorMessage: gcsInspection.errorMessage || 'Failed to connect to Google Cloud Storage.',
          canConfirmSnapMoment: false
        }
      };
    }

    if (gcsInspection.status === 'NOT_FOUND') {
      if (snapClipVerified && snapClipUrl) {
        return {
          httpStatus: 200,
          body: {
            snapId: snap.snapId,
            playbackUrl: snapClipUrl,
            snapClipUrl,
            frameUrls,
            mediaStatus: 'PLAYABLE',
            deliveryMode: snapClipDeliveryMode,
            activeSource: 'SNAP_SUBCLIP',
            clipId: clip.clipId,
            matchedBy: clipResolution.matchedBy,
            mimeType: 'video/mp4',
            videoCodec: 'h264',
            sizeBytes: snapClipSizeBytes,
            durationSeconds: clip.durationSeconds || snap.clipEndSeconds,
            canConfirmSnapMoment: true
          }
        };
      }

      return {
        httpStatus: 200,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          snapClipUrl,
          frameUrls,
          mediaStatus: 'FILE_NOT_FOUND',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: clip.clipId,
          matchedBy: clipResolution.matchedBy,
          errorCode: 'GCS_OBJECT_NOT_FOUND',
          errorMessage:
            gcsInspection.errorMessage ||
            `Original video file "${clip.originalFilename}" was not found in Google Cloud Storage.`,
          canConfirmSnapMoment: false
        }
      };
    }

    // Object exists in GCS; check browser format & codec compatibility
    const compatibility = this.evaluateBrowserVideoCompatibility({
      mimeType: gcsInspection.contentType || clip.mimeType,
      videoCodec: clip.videoCodec,
      filename: clip.originalFilename || clip.filename
    });

    if (!compatibility.compatible) {
      // If original clip has an incompatible codec/format, fall back to the ffmpeg-transcoded H.264 snapClipUrl if verified
      if (snapClipVerified && snapClipUrl) {
        return {
          httpStatus: 200,
          body: {
            snapId: snap.snapId,
            playbackUrl: snapClipUrl,
            snapClipUrl,
            frameUrls,
            mediaStatus: 'PLAYABLE',
            deliveryMode: snapClipDeliveryMode,
            activeSource: 'SNAP_SUBCLIP',
            clipId: clip.clipId,
            matchedBy: clipResolution.matchedBy,
            mimeType: 'video/mp4',
            videoCodec: 'h264',
            sizeBytes: snapClipSizeBytes,
            durationSeconds: clip.durationSeconds || snap.clipEndSeconds,
            canConfirmSnapMoment: true
          }
        };
      }

      return {
        httpStatus: 200,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          snapClipUrl,
          frameUrls,
          mediaStatus: 'UNSUPPORTED_FORMAT',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: clip.clipId,
          matchedBy: clipResolution.matchedBy,
          mimeType: compatibility.normalizedMimeType,
          videoCodec: compatibility.normalizedCodec,
          sizeBytes: gcsInspection.sizeBytes || clip.sizeBytes,
          durationSeconds: clip.durationSeconds,
          errorCode: 'UNSUPPORTED_VIDEO_FORMAT',
          errorMessage:
            compatibility.reason ||
            'Video format or codec is incompatible with browser playback.',
          canConfirmSnapMoment: false
        }
      };
    }

    const primaryPlayback = await trySignOrFallback(
      clip.storageBucket,
      clip.storageObjectPath,
      `/api/clips/${encodeURIComponent(clip.clipId)}/stream`
    );

    if (!primaryPlayback.url) {
      if (snapClipVerified && snapClipUrl) {
        return {
          httpStatus: 200,
          body: {
            snapId: snap.snapId,
            playbackUrl: snapClipUrl,
            snapClipUrl,
            frameUrls,
            mediaStatus: 'PLAYABLE',
            deliveryMode: snapClipDeliveryMode,
            activeSource: 'SNAP_SUBCLIP',
            clipId: clip.clipId,
            matchedBy: clipResolution.matchedBy,
            mimeType: 'video/mp4',
            videoCodec: 'h264',
            sizeBytes: snapClipSizeBytes,
            durationSeconds: clip.durationSeconds || snap.clipEndSeconds,
            canConfirmSnapMoment: true
          }
        };
      }

      return {
        httpStatus: 200,
        body: {
          snapId: snap.snapId,
          playbackUrl: '',
          snapClipUrl,
          frameUrls,
          mediaStatus: 'SIGNED_URL_UNAVAILABLE_OR_EXPIRED',
          deliveryMode: 'NONE',
          activeSource: 'NONE',
          clipId: clip.clipId,
          matchedBy: clipResolution.matchedBy,
          mimeType: compatibility.normalizedMimeType,
          videoCodec: compatibility.normalizedCodec,
          sizeBytes: gcsInspection.sizeBytes || clip.sizeBytes,
          durationSeconds: clip.durationSeconds,
          errorCode: 'SIGNED_URL_GENERATION_FAILED',
          errorMessage: 'V4 Signed URL could not be generated and stream fallback is disabled.',
          canConfirmSnapMoment: false
        }
      };
    }

    return {
      httpStatus: 200,
      body: {
        snapId: snap.snapId,
        playbackUrl: primaryPlayback.url,
        snapClipUrl,
        frameUrls,
        mediaStatus: 'PLAYABLE',
        deliveryMode: primaryPlayback.deliveryMode,
        activeSource: 'PRIMARY_CLIP',
        clipId: clip.clipId,
        matchedBy: clipResolution.matchedBy,
        mimeType: compatibility.normalizedMimeType,
        videoCodec: compatibility.normalizedCodec || clip.videoCodec || 'h264',
        sizeBytes: gcsInspection.sizeBytes || clip.sizeBytes,
        durationSeconds: clip.durationSeconds || snap.clipEndSeconds,
        canConfirmSnapMoment: true
      }
    };
  }

  /**
   * Downloads a GCS object to a local file path (used by ffmpeg worker in /tmp).
   */
  public static async downloadToLocalFile(params: {
    storageBucket: string;
    storageObjectPath: string;
    destLocalPath: string;
  }): Promise<void> {
    if (this.isLocalMediaBucket(params.storageBucket)) {
      const source = this.resolveLocalMediaPath(params.storageBucket, params.storageObjectPath);
      if (!source) throw new Error('Local development media is not available.');
      fs.copyFileSync(source, params.destLocalPath);
      return;
    }
    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(params.storageBucket);
    const file = bucket.file(params.storageObjectPath);
    await file.download({ destination: params.destLocalPath });
  }

  /**
   * Uploads a local file (e.g., sliced snap sub-clip or extracted JPEG frame) to GCS.
   */
  public static async uploadLocalFile(params: {
    localPath: string;
    storageBucket?: string;
    destObjectPath: string;
    contentType: string;
    metadata?: Record<string, string>;
  }): Promise<{ storageBucket: string; storageObjectPath: string; gcsUri: string }> {
    const storageBucket = params.storageBucket || (this.isLocalStorageMode() ? 'LOCAL' : this.getBucketName());
    if (this.isLocalMediaBucket(storageBucket)) {
      fs.copyFileSync(params.localPath, this.resolveLocalWritePath(params.destObjectPath));
      return { storageBucket: 'LOCAL', storageObjectPath: params.destObjectPath, gcsUri: '' };
    }
    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(storageBucket);

    await bucket.upload(params.localPath, {
      destination: params.destObjectPath,
      metadata: {
        contentType: params.contentType,
        metadata: params.metadata
      }
    });

    return {
      storageBucket,
      storageObjectPath: params.destObjectPath,
      gcsUri: `gs://${storageBucket}/${params.destObjectPath}`
    };
  }

  /**
   * Internal stream helper for authenticated playback/thumbnail proxy with RFC 9110 HTTP Range support.
   */
  public static async getFileStream(params: {
    storageBucket: string;
    storageObjectPath: string;
    rangeHeader?: string;
    start?: number;
    end?: number;
  }): Promise<{
    stream: NodeJS.ReadableStream;
    start: number;
    end: number;
    isRange: boolean;
    contentLength: number;
    totalSize: number;
    contentType: string;
  }> {
    if (this.isLocalMediaBucket(params.storageBucket)) {
      const localPath = this.resolveLocalMediaPath(params.storageBucket, params.storageObjectPath);
      if (!localPath) {
        const err: any = new Error('Local development media is not available.');
        err.httpStatus = 404;
        err.errorCode = 'MEDIA_NOT_FOUND';
        throw err;
      }
      const stat = fs.statSync(localPath);
      const totalSize = stat.size;
      const contentType = this.localContentType(localPath);
      let rangeResult;
      if (params.rangeHeader !== undefined) {
        rangeResult = this.parseAndValidateByteRange(params.rangeHeader, totalSize);
      } else if (params.start !== undefined || params.end !== undefined) {
        const rawStart = params.start ?? 0;
        const rawEnd = params.end !== undefined ? params.end : totalSize - 1;
        rangeResult = this.parseAndValidateByteRange("bytes=" + rawStart + "-" + rawEnd, totalSize);
      } else {
        rangeResult = this.parseAndValidateByteRange(undefined, totalSize);
      }
      if (!rangeResult.satisfiable) {
        const err: any = new Error(rangeResult.reason || ("Range not satisfiable for size " + totalSize));
        err.httpStatus = 416;
        err.errorCode = 'RANGE_NOT_SATISFIABLE';
        err.totalSize = totalSize;
        throw err;
      }
      const stream = fs.createReadStream(localPath, {
        start: rangeResult.start,
        end: rangeResult.end
      });
      return {
        stream,
        start: rangeResult.start,
        end: rangeResult.end,
        isRange: rangeResult.isRange,
        contentLength: rangeResult.contentLength,
        totalSize,
        contentType
      };
    }

    const inspection = await this.inspectObject({
      storageBucket: params.storageBucket,
      storageObjectPath: params.storageObjectPath
    });

    if (inspection.status === 'ACCESS_DENIED') {
      const err: any = new Error(
        inspection.errorMessage || 'Access denied to Google Cloud Storage object.'
      );
      err.httpStatus = 403;
      err.errorCode = 'MEDIA_ACCESS_DENIED';
      throw err;
    }

    if (inspection.status === 'NOT_FOUND') {
      const err: any = new Error(
        inspection.errorMessage || 'Object not found in Google Cloud Storage.'
      );
      err.httpStatus = 404;
      err.errorCode = 'MEDIA_NOT_FOUND';
      throw err;
    }

    if (inspection.status === 'CONNECTION_ERROR') {
      const err: any = new Error(
        inspection.errorMessage || 'Failed to connect to Google Cloud Storage.'
      );
      err.httpStatus = 503;
      err.errorCode = 'MEDIA_CONNECTION_ERROR';
      throw err;
    }

    const totalSize = Number(inspection.sizeBytes || 0);
    const contentType = inspection.contentType || 'video/mp4';

    let rangeResult: ByteRangeParseResult;
    if (params.rangeHeader !== undefined) {
      rangeResult = this.parseAndValidateByteRange(params.rangeHeader, totalSize);
    } else if (params.start !== undefined || params.end !== undefined) {
      const rawStart = params.start ?? 0;
      const rawEnd = params.end !== undefined ? params.end : totalSize - 1;
      rangeResult = this.parseAndValidateByteRange(
        `bytes=${rawStart}-${rawEnd}`,
        totalSize
      );
    } else {
      rangeResult = this.parseAndValidateByteRange(undefined, totalSize);
    }

    if (!rangeResult.satisfiable) {
      const err: any = new Error(
        rangeResult.reason || `Requested byte range is not satisfiable for size ${totalSize}.`
      );
      err.httpStatus = 416;
      err.errorCode = 'RANGE_NOT_SATISFIABLE';
      err.totalSize = totalSize;
      throw err;
    }

    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(params.storageBucket);
    const file = bucket.file(params.storageObjectPath);

    const stream = file.createReadStream({
      start: rangeResult.start,
      end: rangeResult.end
    });

    return {
      stream,
      start: rangeResult.start,
      end: rangeResult.end,
      isRange: rangeResult.isRange,
      contentLength: rangeResult.contentLength,
      totalSize,
      contentType
    };
  }
}

