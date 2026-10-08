import { GCPConfig } from '../config/gcpConfig';
import { DeploymentConfig } from '../config/deploymentConfig';
import { StorageNotConfiguredError, UploadSessionError, MediaProcessingError } from '../errors/vqcErrors';

export interface StorageConfigStatus {
  isConfigured: boolean;
  storageMode: 'GCS_PRODUCTION' | 'MISCONFIGURED';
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

    const missing: string[] = [];
    if (!projectId) missing.push('GCP_PROJECT_ID');
    if (!bucketName) missing.push('GCS_BUCKET');

    const allowedCorsOrigins = DeploymentConfig.getAllowedCorsOrigins(reqOrigin ? [reqOrigin] : []);
    const defaultOrigin = reqOrigin || DeploymentConfig.PUBLIC_APP_ORIGIN;

    return {
      isConfigured: missing.length === 0,
      storageMode: missing.length === 0 ? 'GCS_PRODUCTION' : 'MISCONFIGURED',
      bucketName: bucketName || undefined,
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
   * Generates a V4 signed read URL for private playback in the browser video player,
   * falling back to the authenticated range stream endpoint if the local ADC cannot sign blobs.
   */
  public static async getPlaybackUrl(params: {
    clipId: string;
    storageBucket: string;
    storageObjectPath: string;
    expiresInMinutes?: number;
  }): Promise<string> {
    try {
      return await this.getSignedReadUrl({
        storageBucket: params.storageBucket,
        storageObjectPath: params.storageObjectPath,
        expiresInMinutes: params.expiresInMinutes || 120
      });
    } catch (err: any) {
      console.warn(
        `[CloudStorageService] V4 Signed URL generation failed (${err.message}), using authenticated range stream /api/clips/${params.clipId}/stream`
      );
      return `/api/clips/${params.clipId}/stream`;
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

    const expires = Date.now() + (params.expiresInMinutes || 120) * 60 * 1000;
    const [signedUrl] = await file.getSignedUrl({
      version: 'v4',
      action: 'read',
      expires
    });
    return signedUrl;
  }

  /**
   * Downloads a GCS object to a local file path (used by ffmpeg worker in /tmp).
   */
  public static async downloadToLocalFile(params: {
    storageBucket: string;
    storageObjectPath: string;
    destLocalPath: string;
  }): Promise<void> {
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
    const storageBucket = params.storageBucket || this.getBucketName();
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
   * Internal stream helper for authenticated playback/thumbnail proxy with HTTP Range support.
   */
  public static async getFileStream(params: {
    storageBucket: string;
    storageObjectPath: string;
    start?: number;
    end?: number;
  }): Promise<{
    stream: NodeJS.ReadableStream;
    contentLength: number;
    totalSize: number;
    contentType: string;
  }> {
    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(params.storageBucket);
    const file = bucket.file(params.storageObjectPath);

    const [exists] = await file.exists();
    if (!exists) {
      throw new Error(`Object gs://${params.storageBucket}/${params.storageObjectPath} not found in Google Cloud Storage`);
    }

    const [metadata] = await file.getMetadata();
    const totalSize = Number(metadata.size || 0);
    const start = params.start ?? 0;
    const end = params.end !== undefined ? Math.min(params.end, totalSize - 1) : totalSize - 1;

    const stream = file.createReadStream({ start, end });
    return {
      stream,
      contentLength: Math.max(0, end - start + 1),
      totalSize,
      contentType: (metadata.contentType as string) || 'video/mp4'
    };
  }
}
