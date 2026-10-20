import {z} from 'zod';
import {TrackingBenchmarkReportSchema} from './trajectoryTrackingBenchmarkSchema';

export const TRAJECTORY_CALIBRATION_VERSION =
  'VQC-7.3.4-TRAJECTORY-CALIBRATION-01' as const;
export const TRAJECTORY_CALIBRATION_DRAFT_VERSION =
  'VQC-7.3.4-TRAJECTORY-CALIBRATION-DRAFT-01' as const;
export const TRAJECTORY_CALIBRATION_PURPOSE =
  'INDEPENDENT_TORSO_CENTER_CALIBRATION_ONLY' as const;
export const TRAJECTORY_CALIBRATION_BENCHMARK_VERSION =
  'VQC-7.3.4-TRAJECTORY-CALIBRATION-BENCHMARK-01' as const;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/i);
const PointSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1)
}).strict();

const DatasetContextSchema = z.object({
  datasetId: z.string().min(1).max(120),
  videoId: z.string().min(1).max(120),
  clipId: z.string().min(1).max(120),
  correlationGroupId: z.string().min(1).max(160),
  split: z.literal('POLICY_DEVELOPMENT'),
  sourceDatasetRegistrySha256: Sha256Schema
}).strict();

const CalibrationRecordBaseSchema = z.object({
  athleteId: z.string().min(1).max(80),
  presence: z.enum(['PRESENT', 'OCCLUDED', 'OUT_OF_FRAME', 'UNCERTAIN']),
  center: PointSchema.nullable(),
  visibility: z.enum(['CLEAR', 'PARTIAL', 'HEAVILY_OCCLUDED']).nullable(),
  observationMethod: z.enum(['MANUAL_OBSERVATION', 'MANUAL_VISIBILITY_STATE']),
  independentObservation: z.literal(true),
  sourceFrameIndex: z.null(),
  sourceAnnotationId: z.null(),
  reviewStatus: z.enum(['DRAFT', 'HUMAN_CONFIRMED'])
}).strict().superRefine((record, ctx) => {
  if (record.presence === 'PRESENT') {
    if (record.center === null || record.visibility === null ||
        record.observationMethod !== 'MANUAL_OBSERVATION') {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'PRESENT calibration requires an independent TORSO_CENTER and visibility.'});
    }
  } else if (record.center !== null || record.visibility !== null ||
             record.observationMethod !== 'MANUAL_VISIBILITY_STATE') {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Unobservable calibration decisions cannot contain coordinates or visibility.'});
  }
});

const FrameBaseSchema = z.object({
  frameIndex: z.number().int().min(1).max(44),
  frameSha256: Sha256Schema,
  timestampSeconds: z.number().finite().nonnegative(),
  timestampSemantics: z.literal('FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS'),
  reviewStatus: z.enum(['PENDING_REVIEW', 'COACH_REVIEWED']),
  records: z.array(CalibrationRecordBaseSchema).max(22)
}).strict();

const documentFields = {
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal(TRAJECTORY_CALIBRATION_PURPOSE),
  automaticTacticalApproval: z.literal(false),
  canUseInTacticalAnalysis: z.literal(false),
  provenance: z.literal('HUMAN_COACH_INDEPENDENT_REOBSERVATION'),
  createdAtUtc: z.string().datetime({offset: true}),
  snapId: z.string().min(1).max(120),
  evidenceVersion: z.number().int().positive(),
  analysisRunId: z.string().min(1).max(160),
  sourceVideoSha256: Sha256Schema,
  sourceManifestSha256: Sha256Schema,
  sourceClipAnchorSha256: Sha256Schema,
  sourceInitializationSha256: Sha256Schema,
  sourceTrajectoryGoldSha256: Sha256Schema,
  datasetContext: DatasetContextSchema,
  reviewerId: z.string().max(120),
  pointSemantics: z.literal('TORSO_CENTER'),
  targetFrameIndices: z.array(z.number().int().min(1).max(44)).min(1).max(44),
  rosterIds: z.array(z.string().min(1).max(80)).length(22),
  frames: z.array(FrameBaseSchema).min(1).max(44)
};

function validateSemantics(document: {
  targetFrameIndices: number[];
  rosterIds: string[];
  reviewerId: string;
  frames: Array<z.infer<typeof FrameBaseSchema>>;
}, ctx: z.RefinementCtx, final: boolean) {
  if (new Set(document.targetFrameIndices).size !== document.targetFrameIndices.length ||
      document.targetFrameIndices.some((value, index) =>
        index > 0 && value <= document.targetFrameIndices[index - 1])) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ['targetFrameIndices'],
      message: 'Calibration frame indices must be unique and ascending.'});
  }
  if (new Set(document.rosterIds).size !== 22) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ['rosterIds'],
      message: 'Calibration requires 22 unique athlete IDs.'});
  }
  if (document.frames.length !== document.targetFrameIndices.length) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ['frames'],
      message: 'Calibration frames must match targetFrameIndices.'});
  }
  document.frames.forEach((frame, frameSlot) => {
    if (frame.frameIndex !== document.targetFrameIndices[frameSlot]) {
      ctx.addIssue({code: z.ZodIssueCode.custom, path: ['frames', frameSlot, 'frameIndex'],
        message: 'Calibration frame order does not match targetFrameIndices.'});
    }
    const ids = frame.records.map(record => record.athleteId);
    if (new Set(ids).size !== ids.length || ids.some(id => !document.rosterIds.includes(id))) {
      ctx.addIssue({code: z.ZodIssueCode.custom, path: ['frames', frameSlot, 'records'],
        message: 'Calibration frame contains duplicate or unknown athlete IDs.'});
    }
    const complete = ids.length === 22 && document.rosterIds.every(id => ids.includes(id)) &&
      frame.records.every(record => record.reviewStatus === 'HUMAN_CONFIRMED');
    if (frame.reviewStatus === 'COACH_REVIEWED' && !complete) {
      ctx.addIssue({code: z.ZodIssueCode.custom, path: ['frames', frameSlot],
        message: 'Reviewed calibration frame must contain 22 confirmed decisions.'});
    }
    if (final && (frame.reviewStatus !== 'COACH_REVIEWED' || !complete)) {
      ctx.addIssue({code: z.ZodIssueCode.custom, path: ['frames', frameSlot],
        message: 'Final calibration requires complete human review.'});
    }
  });
  if (final && document.reviewerId.trim().length < 2) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ['reviewerId'],
      message: 'Final calibration requires a human reviewer ID.'});
  }
}

export const TrajectoryCalibrationSchema = z.object({
  version: z.literal(TRAJECTORY_CALIBRATION_VERSION),
  ...documentFields
}).strict().superRefine((document, ctx) => validateSemantics(document, ctx, true));

export const TrajectoryCalibrationDraftSchema = z.object({
  version: z.literal(TRAJECTORY_CALIBRATION_DRAFT_VERSION),
  ...documentFields
}).strict().superRefine((document, ctx) => validateSemantics(document, ctx, false));

export type TrajectoryCalibration = z.infer<typeof TrajectoryCalibrationSchema>;
export type TrajectoryCalibrationDraft = z.infer<typeof TrajectoryCalibrationDraftSchema>;

export function parseTrajectoryCalibration(raw: unknown): TrajectoryCalibration {
  return TrajectoryCalibrationSchema.parse(raw);
}

export function parseTrajectoryCalibrationDraft(raw: unknown): TrajectoryCalibrationDraft {
  return TrajectoryCalibrationDraftSchema.parse(raw);
}

const ComparisonStatsSchema = z.object({
  n: z.number().int().nonnegative(),
  meanDistancePx: z.number().finite().nonnegative().nullable(),
  medianDistancePx: z.number().finite().nonnegative().nullable(),
  p90DistancePx: z.number().finite().nonnegative().nullable(),
  maxDistancePx: z.number().finite().nonnegative().nullable(),
  meanNormalizedCenterError: z.number().finite().nonnegative().nullable(),
  medianNormalizedCenterError: z.number().finite().nonnegative().nullable(),
  meanDxPx: z.number().finite().nullable(),
  meanDyPx: z.number().finite().nullable(),
  within1Px: z.number().int().nonnegative(),
  within2Px: z.number().int().nonnegative(),
  within5Px: z.number().int().nonnegative(),
  over10Px: z.number().int().nonnegative(),
  over20Px: z.number().int().nonnegative()
}).strict();

const CalibrationFrameComparisonSchema = ComparisonStatsSchema.extend({
  frameIndex: z.number().int().min(1).max(44)
}).strict();

const CalibrationAthleteComparisonSchema = z.object({
  athleteId: z.string().min(1).max(80),
  n: z.number().int().nonnegative(),
  meanDistancePx: z.number().finite().nonnegative().nullable(),
  maxDistancePx: z.number().finite().nonnegative().nullable(),
  meanNormalizedCenterError: z.number().finite().nonnegative().nullable()
}).strict();

export const TrajectoryCalibrationBenchmarkSchema = z.object({
  version: z.literal(TRAJECTORY_CALIBRATION_BENCHMARK_VERSION),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal('OFFLINE_TRACKING_CALIBRATION_BENCHMARK_ONLY'),
  status: z.literal('EXPERIMENTAL_NOT_TACTICAL'),
  automaticTacticalApproval: z.literal(false),
  canUseInTacticalAnalysis: z.literal(false),
  generatedAtUtc: z.string().datetime({offset: true}),
  sourceTrajectoryCalibrationSha256: Sha256Schema,
  sourceTrajectoryGoldSha256: Sha256Schema,
  sourceManifestSha256: Sha256Schema,
  sourceClipAnchorSha256: Sha256Schema,
  sourceInitializationSha256: Sha256Schema,
  datasetContext: DatasetContextSchema,
  targetFrameIndices: z.array(z.number().int().min(1).max(44)).min(1).max(44),
  referenceCounts: z.object({
    uniqueHumanOpportunities: z.number().int().positive(),
    measurableCenterPoints: z.number().int().nonnegative(),
    nonMeasurableDecisions: z.number().int().nonnegative(),
    algorithmRepetitionsPerOpportunity: z.number().int().positive()
  }).strict(),
  sourceReferenceComparison: z.object({
    sourceObservationMethods: z.record(z.string(), z.number().int().nonnegative()),
    allComparable: ComparisonStatsSchema,
    confirmedRepeatOnly: ComparisonStatsSchema,
    byFrame: z.array(CalibrationFrameComparisonSchema),
    byAthlete: z.array(CalibrationAthleteComparisonSchema).length(22)
  }).strict(),
  coreBenchmark: TrackingBenchmarkReportSchema,
  caveats: z.array(z.string().min(1).max(500)).min(1)
}).strict().superRefine((report, ctx) => {
  if (new Set(report.targetFrameIndices).size !== report.targetFrameIndices.length ||
      report.targetFrameIndices.some((value, index) =>
        index > 0 && value <= report.targetFrameIndices[index - 1])) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ['targetFrameIndices'],
      message: 'Calibration benchmark target frames must be unique and ascending.'});
  }
  const core = report.coreBenchmark;
  if (core.sourceTrajectoryGoldSha256 !== report.sourceTrajectoryGoldSha256 ||
      core.sourceManifestSha256 !== report.sourceManifestSha256 ||
      core.sourceInitializationSha256 !== report.sourceInitializationSha256 ||
      JSON.stringify(core.datasetContext) !== JSON.stringify(report.datasetContext)) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ['coreBenchmark'],
      message: 'Core benchmark lineage does not match calibration wrapper.'});
  }
  const expected = report.referenceCounts.uniqueHumanOpportunities;
  if (expected !== report.referenceCounts.measurableCenterPoints +
                  report.referenceCounts.nonMeasurableDecisions ||
      core.goldReferenceCounts?.independentManual !== report.referenceCounts.measurableCenterPoints) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ['referenceCounts'],
      message: 'Calibration reference counts do not reconcile.'});
  }
  const primary = core.observations.filter(row => row.referenceStratum === 'INDEPENDENT_MANUAL');
  const opportunities = new Set(primary.map(row => `${row.athleteId}:${row.frameIndex}`));
  if (opportunities.size !== report.referenceCounts.measurableCenterPoints ||
      primary.some(row => !report.targetFrameIndices.includes(row.frameIndex))) {
    ctx.addIssue({code: z.ZodIssueCode.custom, path: ['coreBenchmark', 'observations'],
      message: 'Primary observations must come only from the calibration frames.'});
  }
});
export type TrajectoryCalibrationBenchmark =
  z.infer<typeof TrajectoryCalibrationBenchmarkSchema>;

export function parseTrajectoryCalibrationBenchmark(raw: unknown): TrajectoryCalibrationBenchmark {
  return TrajectoryCalibrationBenchmarkSchema.parse(raw);
}
