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
  BreakdownPointSchema
} from './footballSchemas';

const TargetUnitSchema = z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS']);
const HashSchema = z.enum(['L', 'R', 'M', 'UNKNOWN']);
const SegmentationStatusSchema = z.enum(['UNCONFIRMED', 'COACH_CONFIRMED', 'AI_ASSISTED']);
const SnapMomentSourceSchema = z.enum(['DEFAULT_ESTIMATE', 'COACH', 'AI']);
const STTypeSchema = z.enum([
  'KICKOFF',
  'KICK_RETURN',
  'PUNT',
  'PUNT_RETURN',
  'FIELD_GOAL',
  'FG_BLOCK',
  'PAT',
  'PAT_BLOCK',
  'NONE'
]);

/**
 * Coach-allowed QC review outcomes on manual update.
 * Server-computed pipeline states (UPLOADED, TAGGED, TACTICAL_ANALYSIS_COMPLETE, FAILED)
 * and server-owned flags (auditVerified, auditCompletionSource, aiLineage, evidenceVersion)
 * can NEVER be injected by clients.
 */
const CoachQCStatusActionSchema = z.enum([
  'VALIDATED',
  'RECLASSIFIED',
  'LIMITED',
  'CONTESTED',
  'DISPUTED',
  'EXCLUDED',
  'REVIEW_REQUIRED'
]);

export function validateTemporalSequence(
  start: number | undefined,
  moment: number | undefined,
  end: number | undefined,
  ctx: z.RefinementCtx
): void {
  if (start !== undefined && !Number.isFinite(start)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'clipStartSeconds must be finite' });
  }
  if (moment !== undefined && !Number.isFinite(moment)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'snapMomentSeconds must be finite' });
  }
  if (end !== undefined && !Number.isFinite(end)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'clipEndSeconds must be finite' });
  }
  if (start !== undefined && moment !== undefined && start > moment) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['clipStartSeconds'],
      message: `clipStartSeconds (${start}) cannot exceed snapMomentSeconds (${moment})`
    });
  }
  if (moment !== undefined && end !== undefined && moment > end) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['snapMomentSeconds'],
      message: `snapMomentSeconds (${moment}) cannot exceed clipEndSeconds (${end})`
    });
  }
  if (start !== undefined && end !== undefined && start > end) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['clipStartSeconds'],
      message: `clipStartSeconds (${start}) cannot exceed clipEndSeconds (${end})`
    });
  }
}

export const CreateGameCoachInputSchema = z
  .object({
    gameId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    opponent: z.string().min(1).max(200),
    season: z.string().min(1).max(32).optional(),
    date: z.string().min(1).max(32),
    location: z.string().min(1).max(120).optional(),
    competition: z.string().max(128).optional(),
    primaryFilmAngles: z.array(z.string().max(64)).optional(),
    targetTeam: z.string().min(1).max(200).optional(),
    targetUnit: TargetUnitSchema,
    notes: z.string().max(4000).optional(),
    idempotencyKey: z.string().min(1).max(128).optional()
  })
  .strict();

export type CreateGameCoachInput = z.input<typeof CreateGameCoachInputSchema>;

export const UpdateGameCoachInputSchema = z
  .object({
    teamId: z.string().min(1).max(128).optional(),
    opponent: z.string().min(1).max(200).optional(),
    season: z.string().min(1).max(32).optional(),
    date: z.string().min(1).max(32).optional(),
    location: z.string().min(1).max(120).optional(),
    competition: z.string().max(128).optional(),
    primaryFilmAngles: z.array(z.string().max(64)).optional(),
    targetTeam: z.string().min(1).max(200).optional(),
    targetUnit: TargetUnitSchema.optional(),
    notes: z.string().max(4000).optional(),
    expectedRecordVersion: z.number().int().min(1).optional(),
    idempotencyKey: z.string().min(1).max(128).optional()
  })
  .strict();

/**
 * Strict DTO for POST /api/snaps.
 * Enforces Zero-Fabrication on creation: clients can only provide clip & situational context.
 * All football classifications and audit/AI states are initialized by createUnanalyzedSnap.
 */
export const CreateSnapCoachInputSchema = z
  .object({
    snapId: z.string().min(1).max(128).optional(),
    gameId: z.string().min(1).max(128),
    clipId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    clipFile: z.string().min(1).max(512).optional(),
    videoUrl: z.string().max(2048).optional(),
    opponent: z.string().min(1).max(200).optional(),
    targetUnit: TargetUnitSchema.optional(),
    clipStartSeconds: z.number().finite().min(0).optional(),
    snapMomentSeconds: z.number().finite().min(0).optional(),
    clipEndSeconds: z.number().finite().min(0).optional(),
    segmentationStatus: SegmentationStatusSchema.optional(),
    snapMomentSource: SnapMomentSourceSchema.optional(),
    quarter: z.number().int().min(1).max(6).nullable().optional(),
    clock: z.string().max(32).optional(),
    down: z.number().int().min(1).max(4).nullable().optional(),
    distance: z.number().min(0).max(99).nullable().optional(),
    fieldZone: z.string().max(64).optional(),
    hash: HashSchema.optional(),
    yardLine: z.number().int().min(1).max(99).nullable().optional(),
    filmAngle: FilmAngleSchema.optional(),
    filmQuality: FilmQualitySchema.optional(),
    notes: z.string().max(4000).optional(),
    idempotencyKey: z.string().min(1).max(128).optional()
  })
  .strict()
  .superRefine((data, ctx) => {
    validateTemporalSequence(data.clipStartSeconds, data.snapMomentSeconds, data.clipEndSeconds, ctx);
  });

/**
 * Strict DTO for PATCH /api/snaps/:id.
 * Allows coach reclassifications, situational edits, clip window adjustments, and explicit QC review actions.
 * Rejects any attempt to inject server-owned integrity fields:
 *   ownerId, auditVerified, auditCompletionSource, isInconsistent, firstMissingStage,
 *   aiAnalysisStatus, mediaProcessingStatus, frameExtractionStatus, extractedFrames,
 *   classificationEvidence, visualEvidenceLineage, aiLineage, aiLineageHistory,
 *   evidenceVersion, currentAnalysisRunId, processingLock, retryDiagnostics.
 */
export const UpdateSnapCoachInputSchema = z
  .object({
    quarter: z.number().int().min(1).max(6).nullable().optional(),
    clock: z.string().max(32).optional(),
    down: z.number().int().min(1).max(4).nullable().optional(),
    distance: z.number().min(0).max(99).nullable().optional(),
    downBucket: z.string().max(32).optional(),
    distanceBucket: z.string().max(64).optional(),
    situationBucket: z.string().max(96).optional(),
    fieldZone: z.string().max(64).optional(),
    hash: HashSchema.optional(),
    yardLine: z.number().int().min(1).max(99).nullable().optional(),
    offenseTeam: z.string().max(200).optional(),
    defenseTeam: z.string().max(200).optional(),
    targetUnit: TargetUnitSchema.optional(),
    filmAngle: FilmAngleSchema.optional(),
    filmQuality: FilmQualitySchema.optional(),
    isSpecialTeams: z.boolean().optional(),
    stType: STTypeSchema.optional(),
    offensivePersonnel: OffensivePersonnelSchema.optional(),
    formationFamily: z.string().max(128).optional(),
    formation: z.string().max(128).optional(),
    backfield: z.string().max(128).optional(),
    strength: z.enum(['FIELD', 'BOUNDARY', 'LEFT', 'RIGHT', 'UNKNOWN']).optional(),
    motion: z.string().max(128).optional(),
    shift: z.string().max(128).optional(),
    playType: z.enum(['RUN', 'PASS', 'RPO', 'SCREEN', 'SPECIAL_TEAMS', 'UNKNOWN']).optional(),
    runFamily: RunFamilySchema.optional(),
    runConceptDetailed: z.string().max(200).optional(),
    passConcept: PassConceptSchema.optional(),
    protection: PassProtectionSchema.optional(),
    defensivePersonnel: DefensivePersonnelSchema.optional(),
    front: DefensiveFrontSchema.optional(),
    boxCount: z.number().int().min(0).max(11).nullable().optional(),
    dlTechniques: z.string().max(128).optional(),
    shellPre: SafetyShellSchema.optional(),
    rotation: z.string().max(128).optional(),
    coverageFamily: z.string().max(128).optional(),
    coverage: CoverageCallSchema.optional(),
    pressureType: PressureTypeSchema.optional(),
    pressureCount: z.number().int().min(0).max(11).nullable().optional(),
    resultType: z.string().max(128).optional(),
    yardsGained: z.number().min(-99).max(109).nullable().optional(),
    success: z.boolean().nullable().optional(),
    explosive: z.boolean().nullable().optional(),
    turnover: z.boolean().nullable().optional(),
    penalty: z.boolean().nullable().optional(),
    breakdownType: BreakdownPointSchema.optional(),
    primaryVulnerability: z.string().max(256).optional(),
    qcStatus: CoachQCStatusActionSchema.optional(),
    finalConfidence: ConfidenceLevelSchema.optional(),
    useInAnalytics: z.enum(['YES', 'LIMITED', 'NO']).optional(),
    analyticsWeight: z.number().min(0).max(1).optional(),
    notes: z.string().max(4000).optional(),
    staffConceptAlias: z.string().max(200).optional(),
    clipStartSeconds: z.number().finite().min(0).optional(),
    snapMomentSeconds: z.number().finite().min(0).optional(),
    clipEndSeconds: z.number().finite().min(0).optional(),
    segmentationStatus: SegmentationStatusSchema.optional(),
    snapMomentSource: SnapMomentSourceSchema.optional(),
    reasonForChange: z.string().max(1000).optional(),
    reviewer: z.string().max(200).optional(),
    expectedRecordVersion: z.number().int().min(1).optional(),
    idempotencyKey: z.string().min(1).max(128).optional()
  })
  .strict()
  .superRefine((data, ctx) => {
    validateTemporalSequence(data.clipStartSeconds, data.snapMomentSeconds, data.clipEndSeconds, ctx);
  });

export const CreateTrajectoryReferenceInputSchema = z
  .object({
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
    gcsUri: z.string().regex(/^gs:\/\/[a-z0-9_.-]+\/.+/, 'Invalid GCS URI'),
    payloadSha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 hash'),
    athleteCount: z.number().int().min(0).max(22),
    frameCount: z.number().int().min(1).max(500),
    objectGeneration: z.string().min(1).max(64).optional(),
    sizeBytes: z.number().int().nonnegative().optional(),
    annotatorSha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 hash').optional(),
    reviewStatus: z.enum(['DRAFT', 'HUMAN_CONFIRMED', 'REJECTED_MISMATCH']),
    notes: z.string().max(2000).optional(),
    idempotencyKey: z.string().min(1).max(128).optional()
  })
  .strict();

export type CreateTrajectoryReferenceInput = z.infer<typeof CreateTrajectoryReferenceInputSchema>;

export const VerifyAndCommitArtifactInputSchema = z
  .object({
    artifactType: z.enum([
      'TRAJECTORY',
      'DETECTIONS',
      'EXTRACTED_FRAMES',
      'CLIP_VIDEO',
      'CALIBRATION'
    ]),
    storageBucket: z.string().min(1).max(128),
    storageObjectPath: z.string().min(1).max(1024),
    gcsUri: z.string().regex(/^gs:\/\/[a-z0-9_.-]+\/.+/, 'Invalid GCS URI'),
    sha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 hash'),
    sizeBytes: z.number().int().nonnegative().optional(),
    expectedGeneration: z.string().min(1).max(64).optional(),
    contentType: z.string().min(1).max(128).optional(),
    contractVersion: z.string().min(1).max(128),
    evidenceVersion: z.number().int().min(1),
    analysisRunId: z.string().min(1).max(160),
    sourceVideoSha256: z.string().regex(/^[a-f0-9]{64}$/i, 'Invalid SHA-256 hash').optional(),
    reviewStatus: z.enum(['DRAFT', 'HUMAN_CONFIRMED', 'GOLD', 'HOLDOUT', 'REJECTED_MISMATCH']),
    metadata: z.record(z.string(), z.any()).optional(),
    idempotencyKey: z.string().min(1).max(128).optional()
  })
  .strict();

export type VerifyAndCommitArtifactInput = z.infer<typeof VerifyAndCommitArtifactInputSchema>;

/**
 * Strict DTO for POST /api/observations (manual coach observation).
 * Rejects server-owned fields: ownerId, source, evidenceVersion, analysisRunId, promptVersion, schemaVersion, modelId.
 */
export const CreateCoachObservationInputSchema = z
  .object({
    observationId: z.string().min(1).max(128).optional(),
    snapId: z.string().min(1).max(128),
    gameId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    phase: z
      .enum([
        'PRE-SNAP',
        'SNAP',
        'SNAP / INITIAL KEYS',
        'EARLY POST-SNAP',
        'POST-SNAP DEVELOPMENT',
        'CONCEPT DEVELOPMENT',
        'DECISION / THROW',
        'BREAKDOWN POINT',
        'FINISH / AFTERMATH',
        'UNKNOWN'
      ])
      .default('SNAP'),
    unit: z.enum(['OFFENSE', 'DEFENSE', 'SPECIAL_TEAMS', 'UNKNOWN']).default('DEFENSE'),
    playerId: z.string().max(64).optional(),
    observationType: z.string().min(1).max(128),
    observedFact: z.string().min(1).max(2000),
    confidence: ConfidenceLevelSchema.default('MEDIUM'),
    timestampStart: z.number().min(0).optional(),
    timestampEnd: z.number().min(0).optional(),
    sourceAngle: FilmAngleSchema.default('UNKNOWN'),
    analyst: z.string().max(200).default('Coach'),
    notes: z.string().max(2000).optional()
  })
  .strict();

export const CreateSTSnapCoachInputSchema = z
  .object({
    stRecordId: z.string().min(1).max(128).optional(),
    teamId: z.string().min(1).max(128).optional(),
    snapId: z.string().min(1).max(128),
    stType: STTypeSchema,
    kickType: z.string().max(128).optional(),
    kickLocation: z.string().max(128).optional(),
    hangTimeSeconds: z.number().min(0).max(15).optional(),
    snapToPuntSeconds: z.number().min(0).max(10).optional(),
    snapHoldKickSeconds: z.number().min(0).max(10).optional(),
    coverageAlignment: z.string().max(200).optional(),
    gunnerAlignment: z.string().max(200).optional(),
    releaseResult: z.string().max(200).optional(),
    laneDiscipline: z.string().max(200).optional(),
    contain: z.string().max(200).optional(),
    fold: z.string().max(200).optional(),
    safetyValve: z.string().max(200).optional(),
    firstContactYard: z.number().int().min(0).max(100).optional(),
    returnStructure: z.string().max(200).optional(),
    returnTrack: z.string().max(200).optional(),
    freeDefender: z.string().max(200).optional(),
    interiorPush: z.string().max(200).optional(),
    edgePressure: z.string().max(200).optional(),
    result: z.string().min(1).max(500).default('UNKNOWN'),
    confidence: ConfidenceLevelSchema.default('MEDIUM'),
    qcStatus: CoachQCStatusActionSchema.default('REVIEW_REQUIRED'),
    notes: z.string().max(2000).optional()
  })
  .strict();

export const UpdateSTSnapCoachInputSchema = CreateSTSnapCoachInputSchema.partial().strict();

export const ChangeSnapTemporalWindowInputSchema = z
  .object({
    expectedRecordVersion: z.number().int().min(1),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/),
    reason: z.string().min(3).max(1000),
    updates: z
      .object({
        clipStartSeconds: z.number().finite().min(0).optional(),
        snapMomentSeconds: z.number().finite().min(0).optional(),
        clipEndSeconds: z.number().finite().min(0).optional()
      })
      .refine(
        (val) =>
          val.clipStartSeconds !== undefined ||
          val.snapMomentSeconds !== undefined ||
          val.clipEndSeconds !== undefined,
        { message: 'At least one temporal field must be specified' }
      )
  })
  .strict();

export type ChangeSnapTemporalWindowInput = z.infer<typeof ChangeSnapTemporalWindowInputSchema>;

