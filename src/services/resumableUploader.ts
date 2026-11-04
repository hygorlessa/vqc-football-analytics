import { api } from '../api/client';
import { getCurrentIdToken } from '../auth/firebaseClient';
import { ClipRecord, MediaErrorMetadata, SnapMaster, FilmIngestContext } from '../../server/types/football';

export type UploadPhase =
  | 'SELECTING'
  | 'READY'
  | 'INITIATING'
  | 'UPLOADING'
  | 'PAUSED'
  | 'UPLOAD_COMPLETE'
  | 'PREPARING_AI'
  | 'READY_FOR_ANALYSIS'
  | 'REQUIRES_ASYNC_WORKER'
  | 'FAILED';

export interface UploadProgressState {
  clipId?: string;
  filename: string;
  originalFilename: string;
  sizeBytes: number;
  uploadedBytes: number;
  percent: number;
  speedMbps: number;
  etaSeconds?: number;
  currentChunkIndex?: number;
  totalChunks?: number;
  chunkSizeBytes?: number;
  phase: UploadPhase;
  statusText: string;
  errorMessage?: string;
  mediaError?: MediaErrorMetadata | null;
  canResume: boolean;
  canPause: boolean;
  canRetry: boolean;
  storageBucket?: string;
  storageObjectPath?: string;
  gcsUri?: string;
}

export interface ResumableUploaderCallbacks {
  onProgress: (state: UploadProgressState) => void;
  onSuccess: (clip: ClipRecord, snap?: SnapMaster) => void;
  onError: (error: string, state: UploadProgressState) => void;
}

interface PersistedUploadSession {
  clipId: string;
  uploadUrl: string;
  storageBucket: string;
  storageObjectPath: string;
  gcsUri: string;
  sizeBytes: number;
  createdAt: number;
}

/**
 * 8 MiB chunk size (32 * 256 KiB).
 * GCS requires resumable upload chunk sizes to be multiples of 256 KiB (262,144 bytes)
 * except for the final chunk.
 */
export const DEFAULT_RESUMABLE_CHUNK_BYTES = 8 * 1024 * 1024;

/** Browser File.type is often empty for drone MOV, MKV and AVI recordings.
 * Keep the client MIME aligned with server upload admission, without
 * declaring unknown containers to be MP4.
 */
export function resolveUploadMimeP03(filename:string,reportedMime:string):string {
  const extension=filename.toLowerCase().match(/\.[a-z0-9]+$/)?.[0]||'';
  const fallback:Record<string,string>={
    '.mp4':'video/mp4','.m4v':'video/x-m4v','.mov':'video/quicktime',
    '.webm':'video/webm','.avi':'video/avi','.mkv':'video/x-matroska'
  };
  const browserMime=reportedMime.trim().toLowerCase();
  return browserMime && browserMime!=='application/octet-stream'
    ? browserMime
    : (fallback[extension]||'application/octet-stream');
}

export class DirectResumableUploader {
  private file: File;
  private gameId: string;
  private opponent?: string;
  private teamId?: string;
  private filmIngestContext?: FilmIngestContext;
  private callbacks: ResumableUploaderCallbacks;
  private chunkSizeBytes: number;

  private clipId?: string;
  private uploadUrl?: string;
  private storageBucket?: string;
  private storageObjectPath?: string;
  private gcsUri?: string;

  private xhr: XMLHttpRequest | null = null;
  private uploadedBytes: number = 0;
  private lastLoaded: number = 0;
  private lastTime: number = 0;
  private isPaused: boolean = false;
  private isCancelled: boolean = false;

  constructor(
    file: File,
    gameId: string,
    callbacks: ResumableUploaderCallbacks,
    options?: { opponent?: string; teamId?: string; chunkSizeBytes?: number; filmIngestContext?: FilmIngestContext }
  ) {
    this.file = file;
    this.gameId = gameId;
    this.callbacks = callbacks;
    this.opponent = options?.opponent;
    this.teamId = options?.teamId;
    this.filmIngestContext = options?.filmIngestContext;
    this.chunkSizeBytes = options?.chunkSizeBytes || DEFAULT_RESUMABLE_CHUNK_BYTES;
  }

  private getStorageBackend(): Storage | null {
    if (typeof window === 'undefined') return null;
    return window.sessionStorage || window.localStorage || null;
  }

  private getSessionStorageKey(): string {
    const context=this.filmIngestContext;
    const signature=context?`${context.cameraAngle}_${context.offenseJerseyColor}_${context.defenseJerseyColor}`:'LEGACY';
    return `vqc_resumable_${this.gameId}_${this.file.name}_${this.file.size}_${this.file.lastModified || 0}_${signature}`;
  }

  private savePersistedSession(): void {
    const store = this.getStorageBackend();
    if (!store) return;
    if (!this.clipId || !this.uploadUrl) return;
    try {
      const payload: PersistedUploadSession = {
        clipId: this.clipId,
        uploadUrl: this.uploadUrl,
        storageBucket: this.storageBucket || '',
        storageObjectPath: this.storageObjectPath || '',
        gcsUri: this.gcsUri || '',
        sizeBytes: this.file.size,
        createdAt: Date.now()
      };
      store.setItem(this.getSessionStorageKey(), JSON.stringify(payload));
    } catch {
      // Ignore storage quota warnings
    }
  }

  private loadPersistedSession(): PersistedUploadSession | null {
    const store = this.getStorageBackend();
    if (!store) return null;
    try {
      const raw = store.getItem(this.getSessionStorageKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PersistedUploadSession;
      // Expire cached resumable session URLs after 4 hours (P1-05)
      if (
        parsed &&
        parsed.uploadUrl &&
        parsed.clipId &&
        parsed.sizeBytes === this.file.size &&
        Date.now() - parsed.createdAt < 4 * 60 * 60 * 1000
      ) {
        return parsed;
      }
    } catch {
      // Ignore parse errors
    }
    return null;
  }

  private clearPersistedSession(): void {
    const store = this.getStorageBackend();
    if (!store) return;
    try {
      store.removeItem(this.getSessionStorageKey());
    } catch {
      // Ignore
    }
  }

  public async start(): Promise<void> {
    this.isPaused = false;
    this.isCancelled = false;

    const validTypes = [
      'video/mp4',
      'video/quicktime',
      'video/webm',
      'video/x-m4v',
      'video/avi',
      'video/x-matroska'
    ];
    const ext = this.file.name.substring(this.file.name.lastIndexOf('.')).toLowerCase();
    const validExts = ['.mp4', '.mov', '.webm', '.m4v', '.avi', '.mkv'];

    const isValid =
      (this.file.type && validTypes.includes(this.file.type)) || validExts.includes(ext);
    if (!isValid) {
      const err = `Unsupported video type (${this.file.type || ext}). Please provide MP4, MOV, or WebM football film.`;
      this.updateState({
        phase: 'FAILED',
        statusText: 'Unsupported video type',
        errorMessage: err,
        canRetry: false,
        canPause: false,
        canResume: false
      });
      this.callbacks.onError(err, this.getCurrentState());
      return;
    }

    if (this.file.size === 0) {
      const err = 'Selected video file is empty (0 bytes).';
      this.updateState({
        phase: 'FAILED',
        statusText: 'Empty file',
        errorMessage: err,
        canRetry: false,
        canPause: false,
        canResume: false
      });
      this.callbacks.onError(err, this.getCurrentState());
      return;
    }

    // Check if an existing resumable session is already active or persisted in localStorage
    const persisted = this.loadPersistedSession();
    if (persisted && !this.uploadUrl) {
      this.clipId = persisted.clipId;
      this.uploadUrl = persisted.uploadUrl;
      this.storageBucket = persisted.storageBucket;
      this.storageObjectPath = persisted.storageObjectPath;
      this.gcsUri = persisted.gcsUri;
      return this.resume();
    }

    try {
      this.updateState({
        phase: 'INITIATING',
        statusText: 'Authorizing direct Google Cloud Storage session...',
        canPause: false,
        canResume: false,
        canRetry: false,
        errorMessage: undefined,
        mediaError: null
      });

      const session = await api.initiateResumableUpload({
        gameId: this.gameId,
        originalFilename: this.file.name,
        mimeType: resolveUploadMimeP03(this.file.name,this.file.type),
        sizeBytes: this.file.size,
        opponentId: this.opponent,
        teamId: this.teamId,
        ...(this.filmIngestContext?{filmIngestContext:this.filmIngestContext}:{})
      });

      this.clipId = session.clip.clipId;
      this.uploadUrl = session.uploadUrl;
      this.storageBucket = session.storageBucket;
      this.storageObjectPath = session.storageObjectPath;
      this.gcsUri = session.gcsUri;
      this.savePersistedSession();

      await this.uploadNextChunk(0);
    } catch (err: any) {
      let msg = err.message || 'Failed to initialize Cloud Storage upload';
      if (msg.includes('403') || msg.includes('permission')) {
        msg = 'Upload permission denied. Please verify user authorization and GCS IAM roles.';
      } else if (msg.includes('GCS_BUCKET') || msg.includes('not configured')) {
        msg = 'Google Cloud Storage bucket is not configured. Please set GCS_BUCKET in environment variables.';
      }

      this.updateState({
        phase: 'FAILED',
        statusText: 'Upload authorization failed',
        errorMessage: msg,
        canRetry: true,
        canPause: false,
        canResume: false
      });
      this.callbacks.onError(msg, this.getCurrentState());
    }
  }

  /**
   * Uploads controlled 8 MiB chunks sequentially using HTTP PUT with Content-Range.
   * Handles 308 Resume Incomplete after each chunk and 200/201 on the final chunk.
   */
  private async uploadNextChunk(startByte: number): Promise<void> {
    const bearer = await this.localUploadBearer();
    return new Promise((resolve, reject) => {
      if (!this.uploadUrl) {
        return reject(new Error('Resumable upload URL is missing'));
      }
      if (this.isPaused || this.isCancelled) {
        return resolve();
      }

      const total = this.file.size;
      if (startByte >= total) {
        return this.finalizeAndProcessMedia().then(resolve).catch(reject);
      }

      const totalChunks = Math.max(1, Math.ceil(total / this.chunkSizeBytes));
      const currentChunkIndex = Math.floor(startByte / this.chunkSizeBytes) + 1;
      const endByteExclusive = Math.min(startByte + this.chunkSizeBytes, total);
      const endByteInclusive = endByteExclusive - 1;
      const chunk = this.file.slice(startByte, endByteExclusive);

      this.isPaused = false;
      this.uploadedBytes = startByte;
      this.lastLoaded = startByte;
      this.lastTime = Date.now();

      this.xhr = new XMLHttpRequest();
      this.xhr.open('PUT', this.uploadUrl, true);
      if (bearer) this.xhr.setRequestHeader('Authorization', `Bearer ${bearer}`);
      this.xhr.setRequestHeader('Content-Type', this.file.type || 'video/mp4');
      this.xhr.setRequestHeader(
        'Content-Range',
        `bytes ${startByte}-${endByteInclusive}/${total}`
      );

      const initialPct = Math.round((startByte / total) * 100);
      this.updateState({
        phase: 'UPLOADING',
        statusText: `Uploading chunk ${currentChunkIndex}/${totalChunks} (${initialPct}%)`,
        uploadedBytes: startByte,
        percent: initialPct,
        currentChunkIndex,
        totalChunks,
        chunkSizeBytes: this.chunkSizeBytes,
        canPause: true,
        canResume: false,
        canRetry: false,
        errorMessage: undefined
      });

      this.xhr.upload.onprogress = (e: ProgressEvent) => {
        if (e.lengthComputable) {
          const currentLoaded = Math.min(total, startByte + e.loaded);
          const now = Date.now();
          const elapsed = (now - this.lastTime) / 1000;

          let speedMbps = this.getCurrentState().speedMbps;
          let etaSeconds = this.getCurrentState().etaSeconds;

          if (elapsed > 0.25) {
            const bytesSinceLast = Math.max(0, currentLoaded - this.lastLoaded);
            const rawSpeedMbps = (bytesSinceLast / (1024 * 1024)) / elapsed;
            speedMbps = Number(rawSpeedMbps.toFixed(2));
            if (rawSpeedMbps > 0.01) {
              const remainingMB = (total - currentLoaded) / (1024 * 1024);
              etaSeconds = Math.max(1, Math.round(remainingMB / rawSpeedMbps));
            }
            this.lastTime = now;
            this.lastLoaded = currentLoaded;
          }

          const pct = Math.min(99, Math.round((currentLoaded / total) * 100));

          this.updateState({
            phase: 'UPLOADING',
            statusText: `Uploading chunk ${currentChunkIndex}/${totalChunks} (${pct}%)`,
            uploadedBytes: currentLoaded,
            percent: pct,
            speedMbps,
            etaSeconds,
            currentChunkIndex,
            totalChunks,
            canPause: true,
            canResume: false,
            canRetry: false
          });
        }
      };

      this.xhr.onload = async () => {
        const status = this.xhr?.status || 0;

        if (status === 200 || status === 201) {
          this.clearPersistedSession();
          try {
            await this.finalizeAndProcessMedia();
            resolve();
          } catch (err) {
            reject(err);
          }
        } else if (status === 308) {
          const rangeHeader = this.xhr?.getResponseHeader('Range');
          let nextStart = endByteExclusive;
          if (rangeHeader) {
            const match = rangeHeader.match(/bytes=0-(\d+)/);
            if (match) {
              nextStart = parseInt(match[1], 10) + 1;
            }
          }
          this.uploadedBytes = nextStart;

          if (nextStart < total && !this.isPaused && !this.isCancelled) {
            return this.uploadNextChunk(nextStart).then(resolve).catch(reject);
          } else if (nextStart >= total && !this.isPaused && !this.isCancelled) {
            this.clearPersistedSession();
            return this.finalizeAndProcessMedia().then(resolve).catch(reject);
          }
          resolve();
        } else if (status === 404 || status === 410) {
          // Session expired in GCS — clear persisted URL so retry creates a fresh session
          this.clearPersistedSession();
          this.uploadUrl = undefined;
          const err = `Upload session expired (HTTP ${status}). Click Retry to start a new session.`;
          this.updateState({
            phase: 'FAILED',
            statusText: 'Upload session expired',
            errorMessage: err,
            canRetry: true,
            canPause: false,
            canResume: false
          });
          this.callbacks.onError(err, this.getCurrentState());
          reject(new Error(err));
        } else {
          const err = `Cloud Storage chunk upload rejected with HTTP ${status}: ${this.xhr?.responseText || 'CORS or network error'}`;
          this.updateState({
            phase: 'FAILED',
            statusText: 'Upload interrupted',
            errorMessage: err,
            canRetry: true,
            canPause: false,
            canResume: true
          });
          this.callbacks.onError(err, this.getCurrentState());
          reject(new Error(err));
        }
      };

      this.xhr.onerror = () => {
        if (this.isPaused || this.isCancelled) {
          resolve();
          return;
        }
        const err =
          'Network or CORS error during direct Cloud Storage PUT. Your uploaded chunks are saved — click Resume to continue from the last committed byte.';
        this.updateState({
          phase: 'FAILED',
          statusText: 'Network connection interrupted',
          errorMessage: err,
          canRetry: true,
          canPause: false,
          canResume: true
        });
        this.callbacks.onError(err, this.getCurrentState());
        reject(new Error(err));
      };

      this.xhr.onabort = () => {
        resolve();
      };

      this.xhr.send(chunk);
    });
  }

  private async finalizeAndProcessMedia(): Promise<void> {
    const total = this.file.size;
    this.updateState({
      phase: 'UPLOAD_COMPLETE',
      statusText: 'Upload complete (100%). Verifying object in Google Cloud Storage...',
      uploadedBytes: total,
      percent: 100,
      speedMbps: 0,
      etaSeconds: 0,
      canPause: false,
      canResume: false,
      canRetry: false
    });

    try {
      this.updateState({
        phase: 'PREPARING_AI',
        statusText: 'Running ffprobe + slicing snap sub-clip + extracting 12 coaching frames...',
        canPause: false,
        canResume: false,
        canRetry: false
      });

      const finalizeRes = await api.finalizeUpload(this.clipId!);
      const clipStatus = finalizeRes.clip.analysisStatus;
      const snapMediaStatus = finalizeRes.snap?.mediaProcessingStatus;
      const mediaError = finalizeRes.snap?.mediaError || finalizeRes.clip.mediaError || null;

      if (
        clipStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER' ||
        snapMediaStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER'
      ) {
        const msg =
          finalizeRes.clip.errorMessage ||
          mediaError?.errorMessage ||
          'File exceeds synchronous Cloud Run processing limit (300 MB / 180s). Please split into individual snap clips before uploading.';
        this.updateState({
          phase: 'REQUIRES_ASYNC_WORKER',
          statusText: 'Exceeds Sync Limit (Split Clip Required)',
          errorMessage: msg,
          mediaError,
          canRetry: false,
          canPause: false,
          canResume: false
        });
        this.callbacks.onError(msg, this.getCurrentState());
        return;
      }

      if (
        clipStatus === 'FAILED' ||
        clipStatus === 'MEDIA_PROCESSING_FAILED' ||
        snapMediaStatus === 'MEDIA_PROCESSING_FAILED'
      ) {
        const err =
          mediaError?.errorMessage ||
          finalizeRes.clip.errorMessage ||
          'Media processing failed (ffmpeg/ffprobe). Snap cannot be marked READY.';
        this.updateState({
          phase: 'FAILED',
          statusText: `Media processing failed (${mediaError?.failedStage || 'FFMPEG'})`,
          errorMessage: err,
          mediaError,
          canRetry: true,
          canPause: false,
          canResume: false
        });
        this.callbacks.onError(err, this.getCurrentState());
        return;
      }

      this.updateState({
        phase: 'READY_FOR_ANALYSIS',
        statusText: 'Media Ready (12 frames extracted) — Ready for Vertex AI analysis',
        mediaError: null,
        canPause: false,
        canResume: false,
        canRetry: false
      });

      this.callbacks.onSuccess(finalizeRes.clip, finalizeRes.snap);
    } catch (err: any) {
      const errText = err.message || 'Failed to verify or process uploaded video in Cloud Storage.';
      this.updateState({
        phase: 'FAILED',
        statusText: 'Media verification/processing failed',
        errorMessage: errText,
        canRetry: true,
        canPause: false,
        canResume: false
      });
      this.callbacks.onError(errText, this.getCurrentState());
      throw err;
    }
  }

  public pause(): void {
    if (this.xhr && this.xhr.readyState !== XMLHttpRequest.DONE) {
      this.isPaused = true;
      this.xhr.abort();
      this.updateState({
        phase: 'PAUSED',
        statusText: `Paused at ${this.getCurrentState().percent}%`,
        canPause: false,
        canResume: true,
        canRetry: false
      });
    }
  }

  /** Local storage mode uploads to a same-origin API URL that needs the session token; GCS session URLs never get one. */
  private async localUploadBearer(): Promise<string | null> {
    return this.uploadUrl && this.uploadUrl.startsWith('/') ? getCurrentIdToken() : null;
  }

  /**
   * Queries GCS for the committed byte offset (`Content-Range: bytes * / total`)
   * and resumes uploading from that exact offset without re-uploading committed chunks.
   */
  public async resume(): Promise<void> {
    if (!this.uploadUrl) {
      const persisted = this.loadPersistedSession();
      if (persisted) {
        this.clipId = persisted.clipId;
        this.uploadUrl = persisted.uploadUrl;
        this.storageBucket = persisted.storageBucket;
        this.storageObjectPath = persisted.storageObjectPath;
        this.gcsUri = persisted.gcsUri;
      } else {
        return this.start();
      }
    }

    this.isPaused = false;
    this.isCancelled = false;

    try {
      this.updateState({
        phase: 'INITIATING',
        statusText: 'Querying committed byte offset from Google Cloud Storage...',
        canPause: false,
        canResume: false,
        errorMessage: undefined
      });

      const statusResult = await this.queryGcsOffset();
      if (statusResult.alreadyComplete) {
        this.clearPersistedSession();
        await this.finalizeAndProcessMedia();
        return;
      }
      if (statusResult.expired) {
        this.clearPersistedSession();
        this.uploadUrl = undefined;
        return this.start();
      }

      await this.uploadNextChunk(statusResult.offset);
    } catch (err: any) {
      console.warn('Error resuming GCS upload:', err);
      this.updateState({
        phase: 'FAILED',
        statusText: 'Failed to query resumable upload offset from Cloud Storage.',
        errorMessage: err?.message || 'Unable to verify committed byte offset with Cloud Storage.',
        canPause: false,
        canResume: true,
        canRetry: true
      });
      throw err;
    }
  }

  /**
   * Queries GCS resumable session status with `Content-Range: bytes * / <size>`.
   * P1-04: Rejects on network error or unexpected status rather than silently falling back to uploadedBytes || 0.
   */
  public async queryGcsOffset(): Promise<{
    offset: number;
    alreadyComplete: boolean;
    expired: boolean;
  }> {
    const bearer = await this.localUploadBearer();
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', this.uploadUrl!, true);
      if (bearer) xhr.setRequestHeader('Authorization', `Bearer ${bearer}`);
      xhr.setRequestHeader('Content-Range', `bytes */${this.file.size}`);

      xhr.onload = () => {
        if (xhr.status === 200 || xhr.status === 201) {
          return resolve({
            offset: this.file.size,
            alreadyComplete: true,
            expired: false
          });
        }
        if (xhr.status === 308) {
          const range = xhr.getResponseHeader('Range');
          if (range) {
            const match = range.match(/bytes=0-(\d+)/);
            if (match) {
              return resolve({
                offset: parseInt(match[1], 10) + 1,
                alreadyComplete: false,
                expired: false
              });
            }
          }
          return resolve({ offset: 0, alreadyComplete: false, expired: false });
        }
        if (xhr.status === 404 || xhr.status === 410) {
          return resolve({ offset: 0, alreadyComplete: false, expired: true });
        }
        reject(new Error(`Unexpected GCS offset query HTTP status: ${xhr.status}`));
      };

      xhr.onerror = () =>
        reject(new Error('Network error while querying GCS resumable upload offset.'));
      xhr.send();
    });
  }

  public cancel(): void {
    this.isCancelled = true;
    this.clearPersistedSession();
    if (this.xhr) {
      this.xhr.abort();
    }
    if (this.clipId) {
      api.deleteClip(this.clipId).catch(() => {});
    }
    this.updateState({
      phase: 'FAILED',
      statusText: 'Upload cancelled by user',
      errorMessage: 'Upload cancelled',
      canPause: false,
      canResume: false,
      canRetry: true
    });
  }

  /**
   * Retries an interrupted upload or media finalization.
   * Reuses the existing resumable upload session if available instead of starting from scratch.
   */
  public async retry(): Promise<void> {
    if (this.uploadUrl || this.loadPersistedSession()) {
      return this.resume();
    }
    return this.start();
  }

  private currentState: UploadProgressState = {
    filename: '',
    originalFilename: '',
    sizeBytes: 0,
    uploadedBytes: 0,
    percent: 0,
    speedMbps: 0,
    phase: 'SELECTING',
    statusText: 'Selecting...',
    canPause: false,
    canResume: false,
    canRetry: false
  };

  private updateState(partial: Partial<UploadProgressState>) {
    this.currentState = {
      ...this.currentState,
      filename: this.file.name,
      originalFilename: this.file.name,
      sizeBytes: this.file.size,
      clipId: this.clipId,
      storageBucket: this.storageBucket,
      storageObjectPath: this.storageObjectPath,
      gcsUri: this.gcsUri,
      ...partial
    };
    this.callbacks.onProgress(this.currentState);
  }

  public getCurrentState(): UploadProgressState {
    return this.currentState;
  }
}
