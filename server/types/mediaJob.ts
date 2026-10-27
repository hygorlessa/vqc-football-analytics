import { ProbedVideoMetadata } from '../services/videoProcessingService';
import { ExtractedFrameRecord } from './football';

export type MediaJobState =
  | 'QUEUED'
  | 'CLAIMED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'FAILED_RETRYABLE'
  | 'FAILED_PERMANENT'
  | 'CANCELLED'
  | 'STALE';

export type MediaJobStage =
  | 'ENQUEUED'
  | 'CLAIMED'
  | 'DOWNLOAD'
  | 'PROBE'
  | 'APPLY_WINDOW'
  | 'SLICE'
  | 'FRAMES'
  | 'VALIDATE_ARTIFACTS'
  | 'PERSISTENCE'
  | 'CLEANUP'
  | 'COMPLETED'
  | 'FAILED';

export type MediaJobType =
  | 'SNAP_MEDIA_EXTRACTION'
  | 'MASTER_METADATA_PROBE';

export interface MediaJobTimeWindow {
  startSeconds: number;
  endSeconds: number;
  snapMomentSeconds?: number;
  temporalLineageHash?: string;
}

export interface JobCommitPreconditions {
  workerId: string;
  fencingToken?: number;
  evidenceVersion?: number;
  sourceGeneration?: string;
  temporalLineageHash?: string;
}

export interface MediaJobSourceObject {
  storageBucket: string;
  storageObjectPath: string;
  gcsUri: string;
  sizeBytes: number;
  originalFilename: string;
  generation?: string;
  sha256?: string;
}

export interface MediaJobArtifacts {
  probedMetadata?: ProbedVideoMetadata;
  snapClipGcsUri?: string;
  snapClipObjectPath?: string;
  snapClipSha256?: string;
  snapClipGeneration?: string;
  extractedFrames?: ExtractedFrameRecord[];
  inputVideoCodec?: string;
  outputVideoCodec?: string;
  processedAt?: string;
}

export interface MediaJobRecord {
  jobId: string;
  idempotencyKey: string;
  ownerId: string;
  gameId: string;
  clipId: string;
  snapId?: string;
  evidenceVersion: number;
  analysisRunId?: string;
  jobType: MediaJobType;
  state: MediaJobState;
  stage: MediaJobStage;
  attempt: number;
  maxAttempts: number;
  timeWindow?: MediaJobTimeWindow;
  sourceObject: MediaJobSourceObject;
  leaseWorkerId?: string;
  leaseExpiresAt?: string;
  fencingToken?: number;
  nextAttemptAfter?: string;
  createdAt: string;
  updatedAt: string;
  claimedAt?: string;
  startedAt?: string;
  completedAt?: string;
  failedAt?: string;
  errorCode?: string;
  errorMessage?: string;
  artifacts?: MediaJobArtifacts;
}

export interface EnqueueMediaJobParams {
  ownerId: string;
  gameId: string;
  clipId: string;
  snapId?: string;
  evidenceVersion?: number;
  analysisRunId?: string;
  jobType?: MediaJobType;
  timeWindow?: MediaJobTimeWindow;
  sourceObject: MediaJobSourceObject;
  maxAttempts?: number;
}
