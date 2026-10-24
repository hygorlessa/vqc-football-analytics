import { z } from 'zod';
import {
  ConfidenceLevelSchema,
  FilmAngleSchema,
  FilmQualitySchema,
  OffensivePersonnelSchema,
  DefensivePersonnelSchema,
  DefensiveFrontSchema,
  SafetyShellSchema,
  CoverageCallSchema,
  PassProtectionSchema,
  RunFamilySchema,
  PassConceptSchema,
  PressureTypeSchema,
  BreakdownPointSchema,
  FormationGeometrySchema,
  FormationVerifierResponseSchema
} from './footballSchemas';
import { CLASSIFICATION_DIMENSION_KEYS } from '../types/football';
import { validateTemporalSequence } from './mutationDtoSchemas';

/**
 * VQC 7.3 — S3 Secure Persistence Schema Version.
 * Distinguishes the overall document schema version from per-snap evidenceVersion
 * and per-dataset annotation/benchmark contract versions.
 * Canonically 'VQC-7.3-S3-01' for all S3+ writes, while explicitly accepting legacy '7.3.0'.
 */
export const CANONICAL_SCHEMA_VERSION = 'VQC-7.3-S3-01' as const;
export const S3_SCHEMA_VERSION = CANONICAL_SCHEMA_VERSION;
export const LEGACY_S3_SCHEMA_VERSIONS = ['7.3.0', '7.1.0', '6.2.1'] as const;

export const SchemaVersionPersistedSchema = z.string().refine(
  (v) =>
    v === CANONICAL_SCHEMA_VERSION ||
    (LEGACY_S3_SCHEMA_VERSIONS as readonly string[]).includes(v) ||
    v.startsWith('VQC-') ||
    /^\d+\.\d+\.\d+/.test(v),
  { message: 'Invalid or unsupported schemaVersion' }
);

export const Sha256HashSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 hash: must be a 64-character hex string');

export const GcsUriSchema = z
  .string()
  .regex(/^gs:\/\/[a-z0-9_.-]+\/.+/, 'Invalid GCS URI: must follow gs://<bucket>/<objectPath>');

export const FieldProvenanceSchema = z.enum([
  'FILM_TAGGER',
  'FORMATION_VERIFIER',
  'TACTICAL_ANALYST',
  'COACH_OVERRIDE',
  'BACKFILLED',
  'LEGACY_UNVERIFIED',
  'UNANALYZED'
]);

export const ClassificationDimensionKeySchema = z.enum(
  CLASSIFICATION_DIMENSION_KEYS as unknown as [string, ...string[]]
);

export const StrictConfidenceLevelSchema = z.enum([
  'CONFIRMED',
  'HIGH',
  'MEDIUM',
  'LOW',
  'UNKNOWN'
]);

export const FieldClassificationEvidenceSchema = z
  .object({
    value: z.string(),
    confidence: StrictConfidenceLevelSchema,
    sourceObservationIds: z.array(z.string().max(128)).default([]),
    provenance: FieldProvenanceSchema,
    uncertaintyReason: z.string().max(1000).optional(),
    updatedAt: z.string().optional()
  })
  .strict();

export const ClassificationEvidenceMapSchema = z
  .record(ClassificationDimensionKeySchema, FieldClassificationEvidenceSchema.optional())
  .optional();

export const VisualEvidenceLineageSchema = z
  .object({
    snapClipGcsUri: GcsUriSchema.optional(),
    frameGcsUris: z.array(GcsUriSchema),
    frameTimestamps: z.array(z.number().finite().nonnegative()),
    frameRelativeOffsets: z.array(z.number().finite()),
    filmAngle: FilmAngleSchema,
    filmQuality: FilmQualitySchema,
    mediaWindowKey: z.string().min(1).max(256),
    evidenceVersion: z.number().int().min(1).optional()
  })
  .strict();

export const AIExecutionLineageSchema = z
  .object({
    agentName: z.enum(['FILM_TAGGER', 'FORMATION_VERIFIER', 'TACTICAL_ANALYST', 'QC_VALIDATOR']),
    modelName: z.string().min(1).max(128),
    promptVersion: z.string().min(1).max(64),
    schemaVersion: z.string().min(1).max(64),
    executedAt: z.string().datetime({ offset: true }),
    latencyMs: z.number().finite().nonnegative(),
    evidenceVersion: z.number().int().min(1).optional(),
    analysisRunId: z.string().min(1).max(160).optional(),
    inputTokens: z.number().int().nonnegative().optional(),
    outputTokens: z.number().int().nonnegative().optional(),
    totalTokens: z.number().int().nonnegative().optional(),
    rawModelOutput: z.string().optional(),
    parsedModelOutput: z.record(z.string(), z.unknown()).optional(),
    schemaValidationErrors: z.array(z.string()).optional(),
    semanticValidationWarnings: z.array(z.string()).optional(),
    visualEvidence: VisualEvidenceLineageSchema.optional(),
    supersededByTimestampChange: z.boolean().optional()
  })
  .strict();

export const ExtractedFrameRecordSchema = z
  .object({
    index: z.number().int().min(0),
    offsetFromSnapSeconds: z.number().finite(),
    requestedRelativeOffset: z.number().finite().optional(),
    timestampSeconds: z.number().finite().nonnegative(),
    actualTimestamp: z.number().finite().nonnegative().optional(),
    clamped: z.boolean().optional(),
    label: z.string().max(128),
    phaseLabel: z.string().max(128).optional(),
    phase: z.enum([
      'PRE-SNAP',
      'SNAP',
      'EARLY POST-SNAP',
      'CONCEPT DEVELOPMENT',
      'DECISION / THROW',
      'FINISH / AFTERMATH'
    ]),
    storageBucket: z.string().min(1).max(128),
    storageObjectPath: z.string().min(1).max(1024),
    gcsUri: GcsUriSchema,
    signedUrl: z.string().url().optional(),
    url: z.string().url().optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    evidenceVersion: z.number().int().min(1).optional()
  })
  .strict();

// ---------------- PERSISTED RECORD SCHEMAS ----------------

export const GameRecordPersistedSchema = z
  .object({
    gameId: z.string().min(1).max(128),
    ownerId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    opponent: z.string().min(1).max(200),
    season: z.string().min(1).max(32).default('UNKNOWN'),
    date: z.string().min(1).max(32),
    location: z.string().min(1).max(120).default('UNKNOWN'),
    competition: z.string().max(128).optional(),
    primaryFilmAngles: z.array(z.string().max(64)).optional(),
    targetTeam: z.string().min(1).max(200),
    targetUnit: z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS']).default('DEFENSE'),
    notes: z.string().max(4000).optional(),
    totalClips: z.number().int().min(0).default(0),
    mappedClips: z.number().int().min(0).default(0),
    unmappedClips: z.number().int().min(0).default(0),
    unmappedClipIds: z.array(z.string()).default([]),
    totalSnaps: z.number().int().min(0).default(0),
    auditedSnaps: z.number().int().min(0).default(0),
    validatedSnaps: z.number().int().min(0).default(0),
    reclassifiedSnaps: z.number().int().min(0).default(0),
    limitedSnaps: z.number().int().min(0).default(0),
    contestedSnaps: z.number().int().min(0).default(0),
    excludedSnaps: z.number().int().min(0).default(0),
    manualOverrideSnaps: z.number().int().min(0).default(0),
    attentionSnaps: z.number().int().min(0).default(0),
    pendingQCSnaps: z.number().int().min(0).default(0),
    failedSnaps: z.number().int().min(0).default(0),
    inconsistentSnaps: z.number().int().min(0).default(0),
    fullyVerified: z.boolean().default(false),
    lastAuditVerifiedAt: z.string().optional(),
    recordVersion: z.number().int().min(1).default(1),
    deletionStatus: z
      .enum(['ACTIVE', 'DELETE_REQUESTED', 'DELETING', 'DELETE_PARTIAL', 'DELETED'])
      .default('ACTIVE'),
    schemaVersion: z.string().default(S3_SCHEMA_VERSION),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional()
  })
  .strict();

export const ClipRecordPersistedSchema = z
  .object({
    clipId: z.string().min(1).max(128),
    gameId: z.string().min(1).max(128),
    ownerId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    opponentId: z.string().min(1).max(200).optional(),
    filename: z.string().min(1).max(512),
    originalFilename: z.string().min(1).max(512),
    mimeType: z.string().min(1).max(128),
    sizeBytes: z.number().int().nonnegative(),
    durationSeconds: z.number().finite().nonnegative().optional(),
    fps: z.number().finite().positive().optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    videoCodec: z.string().max(64).optional(),
    storageBucket: z.string().min(1).max(128),
    storageObjectPath: z.string().min(1).max(1024),
    gcsUri: GcsUriSchema,
    uploadStatus: z.enum(['PENDING', 'UPLOADING', 'UPLOADED', 'FAILED']),
    videoProcessingStatus: z
      .enum([
        'PENDING',
        'PROBING',
        'PROCESSING_QUEUED',
        'PROCESSING_MEDIA',
        'MEDIA_READY',
        'MEDIA_READY_AWAITING_SNAPS',
        'AWAITING_SEGMENTATION',
        'MEDIA_PROCESSING_FAILED',
        'PROCESSING_REQUIRES_ASYNC_WORKER',
        'READY',
        'FAILED'
      ])
      .optional(),
    mediaProcessingStatus: z
      .enum([
        'UPLOADED',
        'PROCESSING_QUEUED',
        'PROCESSING_MEDIA',
        'MEDIA_READY',
        'MEDIA_READY_AWAITING_SNAPS',
        'AWAITING_SEGMENTATION',
        'MEDIA_PROCESSING_FAILED',
        'PROCESSING_REQUIRES_ASYNC_WORKER'
      ])
      .optional(),
    analysisStatus: z
      .enum([
        'NOT_STARTED',
        'UPLOADED',
        'PROCESSING',
        'PROCESSING_QUEUED',
        'PROCESSING_MEDIA',
        'MEDIA_READY',
        'MEDIA_READY_AWAITING_SNAPS',
        'AWAITING_SEGMENTATION',
        'MEDIA_PROCESSING_FAILED',
        'PROCESSING_REQUIRES_ASYNC_WORKER',
        'AI_PENDING',
        'AI_PROCESSING',
        'AI_READY',
        'AI_FAILED',
        'READY',
        'COMPLETE',
        'FAILED'
      ])
      .default('NOT_STARTED'),
    errorMessage: z.string().optional(),
    mediaError: z
      .object({
        errorCode: z.string(),
        errorMessage: z.string(),
        failedStage: z.string(),
        retryable: z.boolean(),
        failedAt: z.string()
      })
      .nullable()
      .optional(),
    resumableUploadUrl: z.string().url().optional(),
    uploadedBytes: z.number().int().nonnegative().optional(),
    schemaVersion: z.string().default(S3_SCHEMA_VERSION),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional()
  })
  .strict();

export const TrajectoryReferenceRecordPersistedSchema = z
  .object({
    trajectoryRefId: z.string().min(1).max(128),
    snapId: z.string().min(1).max(128),
    gameId: z.string().min(1).max(128),
    ownerId: z.string().min(1).max(128),
    teamId: z.string().min(1).max(128),
    contractVersion: z.enum([
      'VQC-7.3.2-PLAYER-DETECTIONS-01',
      'VQC-7.3.4-TRACKING-CLIP-ANCHOR-01',
      'VQC-7.3.4-TRACKING-CLIP-ANCHOR-DRAFT-01',
      'VQC-7.3.4-TRAJECTORY-CALIBRATION-01',
      'VQC-7.3.4-TRAJECTORY-CALIBRATION-DRAFT-01',
      'VQC-7.3.4-TRAJECTORY-GOLD-01',
      'VQC-7.3.4-TRAJECTORY-GOLD-02',
      'VQC-7.3.4-TRAJECTORY-DRAFT-01',
      'VQC-7.3.4-TRAJECTORY-DRAFT-02'
    ]),
    evidenceVersion: z.number().int().min(1),
    analysisRunId: z.string().min(1).max(160),
    storageBucket: z.string().min(1).max(128),
    storageObjectPath: z.string().min(1).max(1024),
    gcsUri: GcsUriSchema,
    payloadSha256: Sha256HashSchema,
    athleteCount: z.number().int().min(0).max(22),
    frameCount: z.number().int().min(1).max(500),
    objectGeneration: z.string().min(1).max(64).optional(),
    sizeBytes: z.number().int().nonnegative().optional(),
    annotatorSha256: Sha256HashSchema.optional(),
    reviewStatus: z.enum(['DRAFT', 'HUMAN_CONFIRMED', 'REJECTED_MISMATCH']),
    canUseInTacticalAnalysis: z.literal(false).default(false),
    isArchived: z.boolean().optional(),
    archivedAt: z.string().datetime({ offset: true }).optional(),
    archivedGameId: z.string().optional(),
    archivedSnapId: z.string().optional(),
    notes: z.string().max(2000).optional(),
    schemaVersion: SchemaVersionPersistedSchema.default(CANONICAL_SCHEMA_VERSION),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true })
  })
  .strict();

export const HybridArtifactTypeSchema = z.enum([
  'TRAJECTORY',
  'DETECTIONS',
  'EXTRACTED_FRAMES',
  'CLIP_VIDEO',
  'CALIBRATION'
]);

export const HybridArtifactReviewStatusSchema = z.enum([
  'DRAFT',
  'HUMAN_CONFIRMED',
  'GOLD',
  'HOLDOUT',
  'REJECTED_MISMATCH'
]);

export const HybridLifecycleStatusSchema = z.enum([
  'PENDING_UPLOAD',
  'OBJECT_VERIFIED',
  'REFERENCE_COMMITTED',
  'CLEANUP_PENDING',
  'CLEANUP_COMPLETE',
  'FAILED_RECOVERABLE'
]);

export const GcsArtifactReferenceRecordPersistedSchema = z
  .object({
    referenceId: z.string().min(1).max(128),
    ownerId: z.string().min(1).max(128),
    gameId: z.string().min(1).max(128),
    clipId: z.string().min(1).max(128).optional(),
    snapId: z.string().min(1).max(128).optional(),
    artifactType: HybridArtifactTypeSchema,
    storageBucket: z.string().min(1).max(128),
    storageObjectPath: z.string().min(1).max(1024),
    gcsUri: GcsUriSchema,
    objectGeneration: z.string().min(1).max(64),
    sizeBytes: z.number().int().nonnegative(),
    sha256: Sha256HashSchema,
    contentType: z.string().min(1).max(128),
    schemaVersion: SchemaVersionPersistedSchema.default(CANONICAL_SCHEMA_VERSION),
    contractVersion: z.string().min(1).max(128),
    evidenceVersion: z.number().int().min(1),
    analysisRunId: z.string().min(1).max(160),
    sourceVideoSha256: Sha256HashSchema.optional(),
    reviewStatus: HybridArtifactReviewStatusSchema,
    canUseInTacticalAnalysis: z.literal(false).default(false),
    lifecycleStatus: HybridLifecycleStatusSchema.default('REFERENCE_COMMITTED'),
    isArchived: z.boolean().optional(),
    archivedAt: z.string().datetime({ offset: true }).optional(),
    archivedGameId: z.string().optional(),
    archivedSnapId: z.string().optional(),
    metadata: z.record(z.string(), z.any()).optional(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true })
  })
  .strict();

export const SnapMasterPersistedSchema = z
  .object({
    snapId: z.string().min(1).max(128),
    gameId: z.string().min(1).max(128),
    ownerId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    clipId: z.string().min(1).max(128).optional(),
    clipFile: z.string().min(1).max(512),
    videoUrl: z.string().max(2048).optional(),
    snapClipGcsUri: GcsUriSchema.optional(),
    snapClipObjectPath: z.string().max(1024).optional(),
    frameExtractionStatus: z
      .enum(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'])
      .default('PENDING'),
    mediaProcessingStatus: z
      .enum([
        'UPLOADED',
        'PROCESSING_QUEUED',
        'PROCESSING_MEDIA',
        'MEDIA_READY',
        'MEDIA_READY_AWAITING_SNAPS',
        'AWAITING_SEGMENTATION',
        'MEDIA_PROCESSING_FAILED',
        'PROCESSING_REQUIRES_ASYNC_WORKER'
      ])
      .default('UPLOADED'),
    aiAnalysisStatus: z
      .enum(['AI_PENDING', 'AI_PROCESSING', 'AI_READY', 'AI_FAILED'])
      .default('AI_PENDING'),
    mediaError: z
      .object({
        errorCode: z.string(),
        errorMessage: z.string(),
        failedStage: z.string(),
        retryable: z.boolean(),
        failedAt: z.string()
      })
      .nullable()
      .optional(),
    extractedFrames: z.array(ExtractedFrameRecordSchema).default([]),
    evidenceVersion: z.number().int().min(1).default(1),
    currentAnalysisRunId: z.string().nullable().default(null),
    segmentationStatus: z
      .enum(['UNCONFIRMED', 'COACH_CONFIRMED', 'AI_ASSISTED'])
      .default('UNCONFIRMED'),
    snapMomentSource: z.enum(['DEFAULT_ESTIMATE', 'COACH', 'AI']).default('DEFAULT_ESTIMATE'),
    mediaVerificationLevel: z
      .enum(['MEDIA_METADATA_VERIFIED', 'MEDIA_DEEP_VERIFIED'])
      .default('MEDIA_METADATA_VERIFIED'),
    opponent: z.string().min(1).max(200),
    quarter: z.number().int().min(1).max(6).nullable().default(null),
    clock: z.string().max(32).default('UNKNOWN'),
    down: z.number().int().min(1).max(4).nullable().default(null),
    distance: z.number().min(0).max(99).nullable().default(null),
    downBucket: z.string().max(32).default('UNKNOWN'),
    distanceBucket: z.string().max(64).default('UNKNOWN'),
    situationBucket: z.string().max(96).default('UNKNOWN'),
    fieldZone: z.string().max(64).default('UNKNOWN'),
    hash: z.enum(['L', 'R', 'M', 'UNKNOWN']).default('UNKNOWN'),
    yardLine: z.number().int().min(1).max(99).nullable().default(null),
    offenseTeam: z.string().max(200).default('Our Offense'),
    defenseTeam: z.string().max(200).default('Our Defense'),
    targetUnit: z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS']).default('DEFENSE'),
    filmAngle: FilmAngleSchema.default('UNKNOWN'),
    filmQuality: FilmQualitySchema.default('UNKNOWN'),
    filmIngestContext: z
      .object({
        cameraAngle: z.enum(['WIDE', 'ENDZONE', 'ALL-22', 'TV']),
        offenseJerseyColor: z.string().max(32),
        defenseJerseyColor: z.string().max(32),
        source: z.literal('COACH_PREUPLOAD')
      })
      .optional(),
    isSpecialTeams: z.boolean().default(false),
    stType: z
      .enum([
        'KICKOFF',
        'KICK_RETURN',
        'PUNT',
        'PUNT_RETURN',
        'FIELD_GOAL',
        'FG_BLOCK',
        'PAT',
        'PAT_BLOCK',
        'NONE'
      ])
      .optional(),
    offensivePersonnel: OffensivePersonnelSchema.default('UNKNOWN'),
    formationFamily: z.string().max(128).default('UNKNOWN'),
    formation: z.string().max(128).default('UNKNOWN'),
    backfield: z.string().max(128).default('UNKNOWN'),
    formationGeometry: FormationGeometrySchema.optional(),
    formationVerification: FormationVerifierResponseSchema.optional(),
    strength: z.enum(['FIELD', 'BOUNDARY', 'LEFT', 'RIGHT', 'UNKNOWN']).default('UNKNOWN'),
    motion: z.string().max(128).default('UNKNOWN'),
    shift: z.string().max(128).default('UNKNOWN'),
    playType: z
      .enum(['RUN', 'PASS', 'RPO', 'SCREEN', 'SPECIAL_TEAMS', 'UNKNOWN'])
      .default('UNKNOWN'),
    runFamily: RunFamilySchema.default('UNKNOWN'),
    runConceptDetailed: z.string().max(200).optional(),
    passConcept: PassConceptSchema.default('UNKNOWN'),
    protection: PassProtectionSchema.default('UNKNOWN'),
    defensivePersonnel: DefensivePersonnelSchema.default('UNKNOWN'),
    front: DefensiveFrontSchema.default('UNKNOWN'),
    boxCount: z.number().int().min(0).max(11).nullable().default(null),
    dlTechniques: z.string().max(128).default('UNKNOWN'),
    shellPre: SafetyShellSchema.default('UNKNOWN'),
    rotation: z.string().max(128).default('UNKNOWN'),
    coverageFamily: z.string().max(128).default('UNKNOWN'),
    coverage: CoverageCallSchema.default('UNKNOWN'),
    pressureType: PressureTypeSchema.default('UNKNOWN'),
    pressureCount: z.number().int().min(0).max(11).nullable().default(null),
    resultType: z.string().max(128).default('UNKNOWN'),
    yardsGained: z.number().min(-99).max(109).nullable().default(null),
    success: z.boolean().nullable().default(null),
    explosive: z.boolean().nullable().default(null),
    turnover: z.boolean().nullable().default(null),
    penalty: z.boolean().nullable().default(null),
    breakdownType: BreakdownPointSchema.default('UNKNOWN'),
    primaryVulnerability: z.string().max(256).optional(),
    filmTaggerConfidence: ConfidenceLevelSchema.default('UNKNOWN'),
    tacticalConfidence: ConfidenceLevelSchema.default('UNKNOWN'),
    qcStatus: z
      .enum([
        'UPLOADED',
        'SEGMENTED',
        'TAGGED',
        'TACTICAL_ANALYSIS_COMPLETE',
        'REVIEW',
        'REVIEW_REQUIRED',
        'VALIDATED',
        'RECLASSIFIED',
        'LIMITED',
        'CONTESTED',
        'DISPUTED',
        'EXCLUDED',
        'FAILED'
      ])
      .default('UPLOADED'),
    finalConfidence: ConfidenceLevelSchema.default('UNKNOWN'),
    confidenceScore: z.number().min(0).max(5).default(0),
    useInAnalytics: z.enum(['YES', 'LIMITED', 'NO']).default('NO'),
    analyticsWeight: z.number().min(0).max(1).default(0),
    classificationEvidence: ClassificationEvidenceMapSchema,
    visualEvidenceLineage: VisualEvidenceLineageSchema.optional(),
    aiLineage: z
      .record(
        z.enum(['FILM_TAGGER', 'FORMATION_VERIFIER', 'TACTICAL_ANALYST', 'QC_VALIDATOR']),
        AIExecutionLineageSchema
      )
      .optional(),
    aiLineageHistory: z.array(AIExecutionLineageSchema).optional(),
    auditVerified: z.boolean().default(false),
    legacyEvidenceUnverified: z.boolean().optional(),
    auditCompletionSource: z
      .enum(['AI_PIPELINE_AUDITED', 'COACH_VALIDATED_MANUAL', 'LEGACY_UNVERIFIED', 'INCOMPLETE'])
      .default('INCOMPLETE'),
    isInconsistent: z.boolean().default(false),
    inconsistencyReason: z.string().optional(),
    firstMissingStage: z
      .enum(['MEDIA', 'FILM_TAGGER', 'FORMATION_VERIFIER', 'TACTICAL_ANALYST', 'QC_VALIDATOR', 'COMPLETE'])
      .optional(),
    lastModifiedBy: z.string().optional(),
    notes: z.string().max(4000).default(''),
    staffConceptAlias: z.string().max(200).optional(),
    clipStartSeconds: z.number().finite().min(0).default(0),
    snapMomentSeconds: z.number().finite().min(0).default(3.0),
    clipEndSeconds: z.number().finite().min(0).default(10.0),
    extractedFrameTimestamps: z.array(z.number().finite().nonnegative()).default([]),
    trajectoryReference: TrajectoryReferenceRecordPersistedSchema.optional(),
    recordVersion: z.number().int().min(1).default(1),
    schemaVersion: z.string().default(S3_SCHEMA_VERSION),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional()
  })
  .strict()
  .superRefine((data, ctx) => {
    validateTemporalSequence(data.clipStartSeconds, data.snapMomentSeconds, data.clipEndSeconds, ctx);
  });

export const CascadeDeletionStatusSchema = z.enum([
  'ACTIVE',
  'DELETE_REQUESTED',
  'DELETING',
  'DELETE_PARTIAL',
  'DELETED'
]);

export const DeletionPlanRecordPersistedSchema = z
  .object({
    planId: z.string().min(1).max(128),
    gameId: z.string().min(1).max(128),
    ownerId: z.string().min(1).max(128),
    status: CascadeDeletionStatusSchema,
    targetEntities: z.object({
      snapIds: z.array(z.string().max(128)).default([]),
      clipIds: z.array(z.string().max(128)).default([]),
      observationIds: z.array(z.string().max(128)).default([]),
      tacticalAnalysisIds: z.array(z.string().max(128)).default([]),
      qcReviewIds: z.array(z.string().max(128)).default([]),
      revisionIds: z.array(z.string().max(128)).default([]),
      trajectoryRefIds: z.array(z.string().max(128)).default([])
    }),
    deletedCounts: z.object({
      snaps: z.number().int().min(0).default(0),
      clips: z.number().int().min(0).default(0),
      observations: z.number().int().min(0).default(0),
      tacticalAnalyses: z.number().int().min(0).default(0),
      qcReviews: z.number().int().min(0).default(0),
      revisions: z.number().int().min(0).default(0),
      trajectoryRefs: z.number().int().min(0).default(0)
    }),
    failedEntities: z
      .array(
        z.object({
          entityType: z.string().max(64),
          entityId: z.string().max(128),
          error: z.string().max(1000)
        })
      )
      .default([]),
    storageCleanupScheduled: z.boolean().default(true),
    targetStorageObjects: z
      .array(
        z.object({
          bucket: z.string().min(1).max(256),
          path: z.string().min(1).max(1024),
          isGold: z.boolean(),
          entityId: z.string().min(1).max(128),
          generation: z.string().optional()
        })
      )
      .optional(),
    gcsCleanupSummary: z
      .object({
        totalObjects: z.number().int().min(0),
        deletedObjects: z.number().int().min(0),
        skippedSharedObjects: z.number().int().min(0),
        preservedGoldObjects: z.number().int().min(0),
        failedObjects: z.number().int().min(0),
        status: z.enum(['CLEANUP_PENDING', 'CLEANUP_COMPLETE', 'FAILED_RECOVERABLE'])
      })
      .optional(),
    schemaVersion: z.string().default(S3_SCHEMA_VERSION),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true }),
    completedAt: z.string().datetime({ offset: true }).optional()
  })
  .strict();

export const IdempotencyRecordPersistedSchema = z
  .object({
    idempotencyKey: z.string().min(1).max(128),
    ownerId: z.string().min(1).max(128),
    operation: z.string().min(1).max(128),
    requestSha256: Sha256HashSchema,
    responsePayload: z.unknown(),
    statusCode: z.number().int().min(100).max(599),
    createdAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true })
  })
  .strict();

