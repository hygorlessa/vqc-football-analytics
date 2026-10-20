import {z} from 'zod';
import {TRACKING_CLIP_ANCHOR_VERSION} from './trackingClipAnchorSchema';

export const TRACKING_INITIALIZATION_VERSION =
  'VQC-7.3.4-TRACKING-INITIALIZATION-01' as const;
export const TRACKING_SEMANTIC_INITIALIZATION_VERSION =
  'VQC-7.3.4-TRACKING-INITIALIZATION-02' as const;
export const TRACKING_MULTICLIP_INITIALIZATION_VERSION =
  'VQC-7.3.4-TRACKING-INITIALIZATION-03' as const;
export const TRACKING_PREDICTIONS_VERSION =
  'VQC-7.3.4-TRACKING-PREDICTIONS-01' as const;
export const TRACKING_BENCHMARK_VERSION =
  'VQC-7.3.4-TRACKING-BENCHMARK-01' as const;
export const TRACKING_SEMANTIC_BENCHMARK_VERSION =
  'VQC-7.3.4-TRACKING-BENCHMARK-02' as const;
export const TRACKING_MULTICLIP_BENCHMARK_VERSION =
  'VQC-7.3.4-MULTICLIP-TRACKING-BENCHMARK-01' as const;
export const TRACKING_STRATIFIED_MULTICLIP_BENCHMARK_VERSION =
  'VQC-7.3.4-MULTICLIP-TRACKING-BENCHMARK-02' as const;
export const TRACKING_CONFIG_VERSION =
  'VQC-7.3.4-TRACKING-CONFIG-01' as const;
export const TRACKING_INITIAL_POINTS_VERSION =
  'VQC-7.3.4-TRACKING-INITIAL-POINTS-01' as const;
export const TRACKING_SUPERVISOR_CONFIG_VERSION =
  'VQC-7.3.4-SUPERVISOR-CONFIG-01' as const;
export const TRACKING_SUPERVISOR_VERSION =
  'VQC-7.3.4-MULTIATHLETE-SUPERVISOR-01' as const;
export const TRACKING_SUPERVISOR_RISK_CONFIG_VERSION =
  'VQC-7.3.4-SUPERVISOR-CONFIG-02' as const;
export const TRACKING_SUPERVISOR_RISK_VERSION =
  'VQC-7.3.4-MULTIATHLETE-SUPERVISOR-02' as const;
export const TRACKING_SUPERVISOR_RISK_VECTOR_VERSION =
  'VQC-7.3.4-INFERENCE-RISK-VECTOR-01' as const;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const TimestampSemanticsSchema = z.literal('FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS');
const NormalizedPointSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1)
}).strict();
const NormalizedBoxSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  width: z.number().finite().gt(0).max(1),
  height: z.number().finite().gt(0).max(1)
}).strict().refine(box =>
  box.x + box.width <= 1.000001 && box.y + box.height <= 1.000001,
{message: 'Tracking box exceeds frame boundaries'});

export const TrackingAlgorithmSchema = z.enum([
  'FIXED_IMAGE',
  'FIXED_CAMERA_STABILIZED',
  'TRACKER_MIL',
  'OPTICAL_FLOW_ROI',
  'TEMPLATE_MULTISCALE',
  'SUPERVISOR_MIL_FLOW'
]);
export type TrackingAlgorithm = z.infer<typeof TrackingAlgorithmSchema>;

export const TrackingStateSchema = z.enum([
  'TRACKED',
  'UNCERTAIN',
  'LOST',
  'OCCLUDED',
  'ABSTAINED'
]);
export type TrackingState = z.infer<typeof TrackingStateSchema>;

export const TrackingPositionSemanticsSchema = z.enum([
  'BOX_GEOMETRIC_CENTER',
  'TORSO_CENTER_TRACKED'
]);

const LineageSchema = z.object({
  snapId: z.string().min(1).max(120),
  evidenceVersion: z.number().int().min(1),
  analysisRunId: z.string().min(1).max(160),
  sourceVideoSha256: Sha256Schema,
  sourceManifestSha256: Sha256Schema,
  sourceCoachGoldSha256: Sha256Schema,
  sourceFrame0Sha256: Sha256Schema,
  frameCount: z.number().int().min(3).max(45),
  width: z.number().int().positive().max(16384),
  height: z.number().int().positive().max(16384),
  timestampSemantics: TimestampSemanticsSchema
}).strict();

const MultiClipDatasetContextSchema = z.object({
  datasetId: z.string().min(1).max(120),
  videoId: z.string().min(1).max(120),
  clipId: z.string().min(1).max(120),
  correlationGroupId: z.string().min(1).max(160),
  split: z.enum([
    'HISTORICAL_PILOT', 'POLICY_DEVELOPMENT', 'SEALED_DEVELOPMENT_EVALUATION'
  ]),
  sourceDatasetRegistrySha256: Sha256Schema
}).strict();

const MultiClipLineageSchema = LineageSchema.omit({sourceCoachGoldSha256: true}).extend({
  sourceClipAnchorSha256: Sha256Schema
}).strict();

const InitialTorsoPointSchema = z.object({
  athleteId: z.string().min(1).max(80),
  sourceAnnotationId: z.string().min(1).max(120),
  sourceBox: NormalizedBoxSchema,
  point: NormalizedPointSchema,
  pointSemantics: z.literal('TORSO_CENTER'),
  annotationMethod: z.literal('MANUAL_CLICK'),
  reviewStatus: z.literal('HUMAN_CONFIRMED')
}).strict().superRefine((record, ctx) => {
  const {x, y, width, height} = record.sourceBox;
  if (record.point.x < x || record.point.x > x + width ||
      record.point.y < y || record.point.y > y + height) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Human torso point must remain inside its source frame-0 box.'});
  }
});

export const TrackingInitialPointsSchema = z.object({
  version: z.literal(TRACKING_INITIAL_POINTS_VERSION),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal('HUMAN_FRAME_0_TORSO_CENTER_INITIALIZATION_ONLY'),
  automaticTacticalApproval: z.literal(false),
  canUseInTacticalAnalysis: z.literal(false),
  snapId: z.string().min(1).max(120),
  evidenceVersion: z.number().int().min(1),
  analysisRunId: z.string().min(1).max(160),
  sourceManifestSha256: Sha256Schema,
  sourceCoachGoldSha256: Sha256Schema,
  sourceFrame0Sha256: Sha256Schema,
  frame0TimestampSeconds: z.number().finite().nonnegative(),
  timestampSemantics: TimestampSemanticsSchema,
  width: z.number().int().positive().max(16384),
  height: z.number().int().positive().max(16384),
  reviewerId: z.string().trim().min(2).max(120),
  createdAtUtc: z.string().datetime({offset: true}),
  annotatorSha256: Sha256Schema,
  points: z.array(InitialTorsoPointSchema).length(22)
}).strict().superRefine((document, ctx) => {
  const athleteIds = document.points.map(point => point.athleteId);
  const annotationIds = document.points.map(point => point.sourceAnnotationId);
  if (new Set(athleteIds).size !== 22 || new Set(annotationIds).size !== 22) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Initial-points sidecar requires 22 unique athletes and source annotations.'});
  }
});
export type TrackingInitialPoints = z.infer<typeof TrackingInitialPointsSchema>;

const InitializationAthleteSchema = z.object({
  athleteId: z.string().min(1).max(80),
  sourceAnnotationId: z.string().min(1).max(120),
  box: NormalizedBoxSchema,
  initialPoint: NormalizedPointSchema.nullable(),
  initialPointSemantics: z.literal('TORSO_CENTER').nullable()
}).strict().superRefine((athlete, ctx) => {
  if ((athlete.initialPoint === null) !== (athlete.initialPointSemantics === null)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Initial point and its semantics must either both be present or both be null.'});
  }
});

const LegacyTrackingInitializationSchema = z.object({
  version: z.literal(TRACKING_INITIALIZATION_VERSION),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal('OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY'),
  automaticTacticalApproval: z.literal(false),
  lineage: LineageSchema,
  athletes: z.array(InitializationAthleteSchema).length(22)
}).strict().superRefine((document, ctx) => {
  const ids = document.athletes.map(athlete => athlete.athleteId);
  const annotations = document.athletes.map(athlete => athlete.sourceAnnotationId);
  if (new Set(ids).size !== 22 || new Set(annotations).size !== 22) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Initialization requires 22 unique athlete and annotation IDs.'});
  }
});

const SemanticTrackingInitializationSchema = z.object({
  version: z.literal(TRACKING_SEMANTIC_INITIALIZATION_VERSION),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal('OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY'),
  automaticTacticalApproval: z.literal(false),
  lineage: LineageSchema,
  initialPointsSource: z.object({
    version: z.literal(TRACKING_INITIAL_POINTS_VERSION),
    sha256: Sha256Schema,
    reviewerId: z.string().trim().min(2).max(120),
    reviewStatus: z.literal('HUMAN_CONFIRMED_22_OF_22')
  }).strict(),
  athletes: z.array(InitializationAthleteSchema).length(22)
}).strict().superRefine((document, ctx) => {
  const ids = document.athletes.map(athlete => athlete.athleteId);
  const annotations = document.athletes.map(athlete => athlete.sourceAnnotationId);
  if (new Set(ids).size !== 22 || new Set(annotations).size !== 22 ||
      document.athletes.some(athlete => athlete.initialPoint === null)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Semantic initialization requires 22 unique, human-confirmed TORSO_CENTER points.'});
  }
});

const MultiClipTrackingInitializationSchema = z.object({
  version: z.literal(TRACKING_MULTICLIP_INITIALIZATION_VERSION),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal('OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY'),
  automaticTacticalApproval: z.literal(false),
  datasetContext: MultiClipDatasetContextSchema,
  lineage: MultiClipLineageSchema,
  clipAnchorSource: z.object({
    version: z.literal(TRACKING_CLIP_ANCHOR_VERSION),
    sha256: Sha256Schema,
    reviewerId: z.string().trim().min(2).max(120),
    reviewStatus: z.literal('HUMAN_CONFIRMED_22_OF_22')
  }).strict(),
  athletes: z.array(InitializationAthleteSchema).length(22)
}).strict().superRefine((document, ctx) => {
  const ids = document.athletes.map(athlete => athlete.athleteId);
  const annotations = document.athletes.map(athlete => athlete.sourceAnnotationId);
  if (new Set(ids).size !== 22 || new Set(annotations).size !== 22 ||
      document.athletes.some(athlete => athlete.initialPoint === null) ||
      document.lineage.sourceClipAnchorSha256 !== document.clipAnchorSource.sha256) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Multiclip initialization requires 22 human anchors and matching lineage.'});
  }
});

export const TrackingInitializationSchema = z.union([
  LegacyTrackingInitializationSchema,
  SemanticTrackingInitializationSchema,
  MultiClipTrackingInitializationSchema
]);
export type TrackingInitialization = z.infer<typeof TrackingInitializationSchema>;

export const FrozenTrackingConfigSchema = z.object({
  version: z.literal(TRACKING_CONFIG_VERSION),
  opencvThreads: z.number().int().min(1).max(32),
  camera: z.object({
    maxCorners: z.number().int().min(50).max(5000),
    qualityLevel: z.number().finite().gt(0).max(0.2),
    minDistancePx: z.number().finite().gt(0).max(100),
    forwardBackwardMaxPx: z.number().finite().gt(0).max(20),
    ransacResidualPx: z.number().finite().gt(0).max(20),
    minimumInliers: z.number().int().min(4).max(1000),
    minimumInlierRatio: z.number().finite().min(0).max(1),
    minimumSpatialCoverage: z.number().finite().min(0).max(1),
    maximumMedianResidualPx: z.number().finite().gt(0).max(20),
    maximumScaleChange: z.number().finite().gt(0).max(0.5),
    maximumRotationDegrees: z.number().finite().gt(0).max(45)
  }).strict(),
  opticalFlow: z.object({
    maxCorners: z.number().int().min(4).max(500),
    qualityLevel: z.number().finite().gt(0).max(0.2),
    minDistancePx: z.number().finite().gt(0).max(50),
    minimumTrackedFeatures: z.number().int().min(3).max(100),
    forwardBackwardMaxPx: z.number().finite().gt(0).max(20),
    minimumInlierRatio: z.number().finite().min(0).max(1),
    maximumStepScaleChange: z.number().finite().gt(0).max(1)
  }).strict(),
  template: z.object({
    scales: z.array(z.number().finite().gt(0.5).lt(1.5)).min(3).max(15),
    searchRadiusBoxMultiples: z.number().finite().gt(0).max(10),
    minimumScore: z.number().finite().min(-1).max(1),
    minimumPeakMargin: z.number().finite().min(0).max(1),
    updateTemplate: z.literal(false)
  }).strict(),
  identitySuspicion: z.object({
    otherToOwnDistanceRatio: z.number().finite().gt(0).lt(1),
    minimumOwnErrorInitialDiagonals: z.number().finite().gt(0).max(10)
  }).strict()
}).strict();
export type FrozenTrackingConfig = z.infer<typeof FrozenTrackingConfigSchema>;

export const TrackingSupervisorConfigSchema = z.object({
  version: z.literal(TRACKING_SUPERVISOR_CONFIG_VERSION),
  maximumBackendDisagreementInitialDiagonals: z.number().finite().gt(0).max(5),
  maximumStabilizedStepInitialDiagonals: z.number().finite().gt(0).max(5),
  maximumPairwiseBoxIoU: z.number().finite().gt(0).lt(1),
  crossingDistanceInitialDiagonals: z.number().finite().gt(0).max(5),
  acceptPrimaryWhenVerifierUnavailable: z.literal(true),
  requireHumanReviewAfterRecovery: z.literal(true),
  agreementProvesIdentity: z.literal(false)
}).strict();
export type TrackingSupervisorConfig = z.infer<typeof TrackingSupervisorConfigSchema>;

export const TrackingSupervisorRiskConfigSchema = z.object({
  version: z.literal(TRACKING_SUPERVISOR_RISK_CONFIG_VERSION),
  policyMode: z.literal('ORDERED_BOOLEAN_GUARDS_NO_SCORE'),
  maximumBackendDisagreementInitialDiagonals: z.literal(0.35),
  maximumStabilizedStepInitialDiagonals: z.literal(0.75),
  maximumPairwiseBoxIoU: z.literal(0.65),
  crossingDistanceInitialDiagonals: z.literal(0.5),
  acceptPrimaryWhenVerifierUnavailable: z.literal(false),
  requireHumanReviewAfterRecovery: z.literal(true),
  recoveryMode: z.literal('PERSIST_UNCERTAIN_UNTIL_EXTERNAL_HUMAN_REVIEW'),
  agreementProvesIdentity: z.literal(false),
  commonModeAnchorGuard: z.object({
    enabled: z.literal(true),
    otherToOwnDistanceRatio: z.literal(0.75),
    minimumOwnDistanceInitialDiagonals: z.literal(0.5),
    requireBothBackendsSameNearestOtherAnchor: z.literal(true)
  }).strict()
}).strict();
export type TrackingSupervisorRiskConfig =
  z.infer<typeof TrackingSupervisorRiskConfigSchema>;

const CameraEstimateSchema = z.object({
  frameIndex: z.number().int().min(0).max(44),
  frameSha256: Sha256Schema,
  status: z.enum(['IDENTITY', 'ESTIMATED', 'ABSTAINED']),
  stepFromPrevious: z.array(z.number().finite()).length(6).nullable(),
  frame0ToFrame: z.array(z.number().finite()).length(6).nullable(),
  frameToFrame0: z.array(z.number().finite()).length(6).nullable(),
  featureCount: z.number().int().nonnegative(),
  inlierCount: z.number().int().nonnegative(),
  inlierRatio: z.number().finite().min(0).max(1).nullable(),
  spatialCoverage: z.number().finite().min(0).max(1).nullable(),
  medianResidualPx: z.number().finite().nonnegative().nullable(),
  reason: z.string().min(1).max(240)
}).strict().superRefine((estimate, ctx) => {
  const hasMatrices = estimate.stepFromPrevious !== null &&
    estimate.frame0ToFrame !== null && estimate.frameToFrame0 !== null;
  if ((estimate.status === 'ABSTAINED' && hasMatrices) ||
      (estimate.status !== 'ABSTAINED' && !hasMatrices)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Camera matrices must be present exactly for usable estimates.'});
  }
});

const TrackingPointSchema = z.object({
  frameIndex: z.number().int().min(0).max(44),
  frameSha256: Sha256Schema,
  timestampSeconds: z.number().finite().nonnegative(),
  state: TrackingStateSchema,
  position: NormalizedPointSchema.nullable(),
  positionSemantics: TrackingPositionSemanticsSchema.nullable(),
  box: NormalizedBoxSchema.nullable(),
  confidenceDiagnostic: z.number().finite().min(0).max(1).nullable(),
  reason: z.string().min(1).max(240)
}).strict().superRefine((point, ctx) => {
  const hasObservation = point.position !== null && point.positionSemantics !== null && point.box !== null;
  if ((point.state === 'TRACKED' && !hasObservation) ||
      (point.state !== 'TRACKED' && hasObservation)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Only TRACKED states may contain a complete position and box.'});
  }
});

const AthletePredictionSchema = z.object({
  athleteId: z.string().min(1).max(80),
  sourceAnnotationId: z.string().min(1).max(120),
  initializationBox: NormalizedBoxSchema,
  normalizationDiagonalPx: z.number().finite().positive(),
  points: z.array(TrackingPointSchema).min(3).max(45)
}).strict();

const SupervisorDecisionBaseSchema = z.object({
  athleteId: z.string().min(1).max(80),
  frameIndex: z.number().int().min(0).max(44),
  primaryState: TrackingStateSchema,
  verifierState: TrackingStateSchema,
  outputState: TrackingStateSchema,
  backendDisagreementPx: z.number().finite().nonnegative().nullable(),
  backendDisagreementInitialDiagonals: z.number().finite().nonnegative().nullable(),
  stabilizedStepInitialDiagonals: z.number().finite().nonnegative().nullable(),
  maximumOtherPrimaryBoxIoU: z.number().finite().min(0).max(1).nullable(),
  cameraStatus: z.enum(['IDENTITY', 'ESTIMATED', 'ABSTAINED']),
  flags: z.array(z.string().min(1).max(120)).min(1),
  identityCertified: z.literal(false)
});

const LegacySupervisorDecisionSchema = SupervisorDecisionBaseSchema.strict();

const InitialAnchorDiagnosticSchema = z.object({
  ownDistanceInitialDiagonals: z.number().finite().nonnegative().nullable(),
  nearestOtherDistanceInitialDiagonals: z.number().finite().nonnegative().nullable(),
  nearestOtherAthleteId: z.string().min(1).max(80).nullable(),
  otherToOwnDistanceRatio: z.number().finite().nonnegative().nullable(),
  ambiguousWithInitialAnchor: z.boolean()
}).strict();

const RiskSupervisorDecisionSchema = SupervisorDecisionBaseSchema.extend({
  policyDecision: z.enum([
    'HUMAN_INITIALIZATION', 'ACCEPT_PRIMARY', 'WITHHOLD_PRIMARY',
    'NO_PRIMARY_OBSERVATION'
  ]),
  triggeredGuardrails: z.array(z.string().min(1).max(120)),
  riskVector: z.object({
    version: z.literal(TRACKING_SUPERVISOR_RISK_VECTOR_VERSION),
    eligibleAtInference: z.literal(true),
    primaryInitialAnchor: InitialAnchorDiagnosticSchema,
    verifierInitialAnchor: InitialAnchorDiagnosticSchema,
    sharedNearestOtherAnchorId: z.string().min(1).max(80).nullable(),
    commonModeAnchorAmbiguity: z.boolean(),
    recoveryReviewStatus: z.enum([
      'NOT_REQUIRED', 'WAITING_FOR_TRACKED_CANDIDATE', 'PENDING_HUMAN_REVIEW'
    ])
  }).strict()
}).strict().superRefine((decision, ctx) => {
  if (decision.riskVector.commonModeAnchorAmbiguity &&
      (decision.riskVector.sharedNearestOtherAnchorId === null ||
       !decision.riskVector.primaryInitialAnchor.ambiguousWithInitialAnchor ||
       !decision.riskVector.verifierInitialAnchor.ambiguousWithInitialAnchor ||
       !decision.triggeredGuardrails.includes('COMMON_MODE_INITIAL_ANCHOR_AMBIGUITY') ||
       decision.outputState !== 'UNCERTAIN')) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Common-mode anchor ambiguity must be internally consistent.'});
  }
});

const SupervisorFusionPerformanceSchema = z.object({
  wallTimeSeconds: z.number().finite().nonnegative(),
  processCpuSeconds: z.number().finite().nonnegative(),
  peakWorkingSetBytes: z.number().int().nonnegative()
}).strict();

const LegacySupervisorDiagnosticsSchema = z.object({
  version: z.literal(TRACKING_SUPERVISOR_VERSION),
  primaryAlgorithm: z.literal('TRACKER_MIL'),
  verifierAlgorithm: z.literal('OPTICAL_FLOW_ROI'),
  primaryPredictionSha256: Sha256Schema,
  verifierPredictionSha256: Sha256Schema,
  sourceInitializationSha256: Sha256Schema,
  performanceAccounting: z.literal('SERIAL_COMPONENT_SUM_NO_CONCURRENCY_ASSUMPTION'),
  fusionPerformance: SupervisorFusionPerformanceSchema,
  decisions: z.array(LegacySupervisorDecisionSchema).min(66).max(990)
}).strict();

const RiskSupervisorDiagnosticsSchema = z.object({
  version: z.literal(TRACKING_SUPERVISOR_RISK_VERSION),
  primaryAlgorithm: z.literal('TRACKER_MIL'),
  verifierAlgorithm: z.literal('OPTICAL_FLOW_ROI'),
  primaryPredictionSha256: Sha256Schema,
  verifierPredictionSha256: Sha256Schema,
  sourceInitializationSha256: Sha256Schema,
  performanceAccounting: z.literal('SERIAL_COMPONENT_SUM_NO_CONCURRENCY_ASSUMPTION'),
  fusionPerformance: SupervisorFusionPerformanceSchema,
  decisions: z.array(RiskSupervisorDecisionSchema).min(66).max(990)
}).strict();

const SupervisorDiagnosticsSchema = z.union([
  LegacySupervisorDiagnosticsSchema,
  RiskSupervisorDiagnosticsSchema
]);

export const TrackingPredictionsSchema = z.object({
  version: z.literal(TRACKING_PREDICTIONS_VERSION),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.enum([
    'OFFLINE_TRACKING_BENCHMARK_PREDICTIONS_ONLY',
    'OFFLINE_MULTIATHLETE_SUPERVISION_ONLY'
  ]),
  automaticTacticalApproval: z.literal(false),
  canUseInTacticalAnalysis: z.literal(false),
  identityStatus: z.literal('INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0'),
  inputPolicy: z.enum([
    'MANIFEST_PIXELS_AND_FRAME_0_INITIALIZATION_ONLY',
    'PRIMARY_AND_VERIFIER_PREDICTIONS_ONLY'
  ]),
  sourceInitializationSha256: Sha256Schema,
  lineage: z.union([LineageSchema, MultiClipLineageSchema]),
  datasetContext: MultiClipDatasetContextSchema.optional(),
  run: z.object({
    runId: z.string().min(1).max(160),
    createdAtUtc: z.string().datetime({offset: true}),
    algorithm: TrackingAlgorithmSchema,
    repetition: z.number().int().min(1).max(100),
    seed: z.number().int().min(0).max(2147483647),
    implementationVersion: z.enum([
      'VQC-7.3.4-TRACKER-ADAPTERS-01',
      'VQC-7.3.4-TRACKER-ADAPTERS-02',
      'VQC-7.3.4-TRACKER-ADAPTERS-03',
      TRACKING_SUPERVISOR_VERSION,
      TRACKING_SUPERVISOR_RISK_VERSION
    ]),
    configurationSha256: Sha256Schema,
    configuration: z.union([
      FrozenTrackingConfigSchema,
      TrackingSupervisorConfigSchema,
      TrackingSupervisorRiskConfigSchema
    ]),
    environment: z.object({
      python: z.string().min(1).max(160),
      opencv: z.string().min(1).max(80),
      numpy: z.string().min(1).max(80),
      platform: z.string().min(1).max(240)
    }).strict(),
    performance: z.object({
      wallTimeSeconds: z.number().finite().nonnegative(),
      processCpuSeconds: z.number().finite().nonnegative(),
      peakWorkingSetBytes: z.number().int().nonnegative(),
      cpuToWallRatio: z.number().finite().nonnegative().nullable()
    }).strict()
  }).strict(),
  camera: z.object({
    model: z.literal('PARTIAL_AFFINE_RANSAC'),
    estimates: z.array(CameraEstimateSchema).min(3).max(45)
  }).strict(),
  tracks: z.array(AthletePredictionSchema).length(22),
  supervision: SupervisorDiagnosticsSchema.optional()
}).strict().superRefine((document, ctx) => {
  const ids = document.tracks.map(track => track.athleteId);
  if (new Set(ids).size !== 22) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Prediction tracks must have 22 unique IDs.'});
  }
  if (document.camera.estimates.length !== document.lineage.frameCount) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Camera frame count mismatch.'});
  }
  const isSupervisor = document.run.algorithm === 'SUPERVISOR_MIL_FLOW';
  const isMultiClip = 'sourceClipAnchorSha256' in document.lineage;
  if (isMultiClip !== (document.datasetContext !== undefined)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Multiclip predictions require dataset context and clip-anchor lineage together.'});
  }
  const legacySupervisor = isSupervisor &&
    document.run.implementationVersion === TRACKING_SUPERVISOR_VERSION &&
    document.run.configuration.version === TRACKING_SUPERVISOR_CONFIG_VERSION &&
    document.supervision?.version === TRACKING_SUPERVISOR_VERSION;
  const riskSupervisor = isSupervisor &&
    document.run.implementationVersion === TRACKING_SUPERVISOR_RISK_VERSION &&
    document.run.configuration.version === TRACKING_SUPERVISOR_RISK_CONFIG_VERSION &&
    document.supervision?.version === TRACKING_SUPERVISOR_RISK_VERSION;
  if (isSupervisor !== (document.supervision !== undefined) ||
      (isSupervisor && (!legacySupervisor && !riskSupervisor ||
        document.purpose !== 'OFFLINE_MULTIATHLETE_SUPERVISION_ONLY' ||
        document.inputPolicy !== 'PRIMARY_AND_VERIFIER_PREDICTIONS_ONLY')) ||
      (!isSupervisor && (document.run.configuration.version !== TRACKING_CONFIG_VERSION ||
        document.purpose !== 'OFFLINE_TRACKING_BENCHMARK_PREDICTIONS_ONLY' ||
        document.inputPolicy !== 'MANIFEST_PIXELS_AND_FRAME_0_INITIALIZATION_ONLY'))) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Supervisor algorithm, diagnostics, implementation and configuration must agree.'});
  }
  if (document.supervision) {
    const expected = document.lineage.frameCount * 22;
    if (document.supervision.decisions.length !== expected ||
        document.supervision.sourceInitializationSha256 !== document.sourceInitializationSha256) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Supervisor diagnostics must cover all athletes/frames and match initialization.'});
    }
    const trackIds = new Set(document.tracks.map(track => track.athleteId));
    const pointStates = new Map<string, string>(document.tracks.flatMap(track =>
      track.points.map(point => [`${track.athleteId}|${point.frameIndex}`, point.state])));
    const decisionKeys = document.supervision.decisions.map(decision =>
      `${decision.athleteId}|${decision.frameIndex}`);
    if (new Set(decisionKeys).size !== expected || decisionKeys.some(key => !pointStates.has(key))) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Supervisor decisions must form an exact athlete/frame bijection.'});
    }
    document.supervision.decisions.forEach((decision, index) => {
      const key = `${decision.athleteId}|${decision.frameIndex}`;
      if (pointStates.get(key) !== decision.outputState) {
        ctx.addIssue({code: z.ZodIssueCode.custom, path: ['supervision', 'decisions', index],
          message: 'Supervisor decision state must match its output point.'});
      }
    });
    if (document.supervision.version === TRACKING_SUPERVISOR_RISK_VERSION) {
      document.supervision.decisions.forEach((decision, index) => {
        const anchors = [
          decision.riskVector.primaryInitialAnchor,
          decision.riskVector.verifierInitialAnchor
        ];
        if (anchors.some(anchor => anchor.nearestOtherAthleteId !== null &&
            (!trackIds.has(anchor.nearestOtherAthleteId) ||
             anchor.nearestOtherAthleteId === decision.athleteId)) ||
            (decision.riskVector.sharedNearestOtherAnchorId !== null &&
             (!trackIds.has(decision.riskVector.sharedNearestOtherAnchorId) ||
              decision.riskVector.sharedNearestOtherAnchorId === decision.athleteId)) ||
            new Set(decision.triggeredGuardrails).size !== decision.triggeredGuardrails.length) {
          ctx.addIssue({code: z.ZodIssueCode.custom,
            path: ['supervision', 'decisions', index],
            message: 'Risk-vector athlete references and guardrails must be valid and unique.'});
        }
        const expectedPolicyDecision = decision.frameIndex === 0 ? 'HUMAN_INITIALIZATION' :
          decision.outputState === 'TRACKED' ? 'ACCEPT_PRIMARY' :
          decision.primaryState === 'TRACKED' ? 'WITHHOLD_PRIMARY' :
          'NO_PRIMARY_OBSERVATION';
        if (decision.policyDecision !== expectedPolicyDecision) {
          ctx.addIssue({code: z.ZodIssueCode.custom,
            path: ['supervision', 'decisions', index, 'policyDecision'],
            message: 'Risk-policy decision does not match input/output states.'});
        }
      });
    }
  }
  document.tracks.forEach((track, trackIndex) => {
    if (track.points.length !== document.lineage.frameCount) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: `Track ${trackIndex} frame count mismatch.`});
    }
    track.points.forEach((point, frameIndex) => {
      if (point.frameIndex !== frameIndex) {
        ctx.addIssue({code: z.ZodIssueCode.custom,
          message: `Track ${trackIndex} chronology mismatch.`});
      }
    });
  });
});
export type TrackingPredictions = z.infer<typeof TrackingPredictionsSchema>;

const NullableMetric = z.number().finite().nonnegative().nullable();
const ReferenceObservationMethodSchema = z.enum([
  'MANUAL_OBSERVATION',
  'MANUAL_CONFIRMED_PREVIOUS_CENTER',
  'MANUAL_VISIBILITY_STATE'
]);
const ReferenceStratumSchema = z.enum([
  'INDEPENDENT_MANUAL', 'CONFIRMED_REPEAT', 'NON_MEASURABLE'
]);
export const TrackingObservationMetricSchema = z.object({
  algorithm: TrackingAlgorithmSchema,
  repetition: z.number().int().min(1).max(100),
  athleteId: z.string().min(1).max(80),
  frameIndex: z.number().int().min(1).max(44),
  visibility: z.enum(['CLEAR', 'PARTIAL', 'HEAVILY_OCCLUDED']).nullable(),
  humanState: z.enum(['PRESENT', 'OCCLUDED', 'OUT_OF_FRAME', 'UNCERTAIN']),
  predictionState: TrackingStateSchema,
  referenceObservationMethod: ReferenceObservationMethodSchema.optional(),
  referenceIndependentObservation: z.boolean().optional(),
  referenceSourceFrameIndex: z.number().int().min(0).max(44).nullable().optional(),
  referenceStratum: ReferenceStratumSchema.optional(),
  referencePointSemantics: z.literal('TORSO_CENTER').nullable(),
  predictionPointSemantics: TrackingPositionSemanticsSchema.nullable(),
  centerSemanticsComparable: z.boolean(),
  centerErrorPx: NullableMetric,
  normalizedCenterError: NullableMetric,
  compensatedCenterErrorPx: NullableMetric,
  compensatedDisplacementErrorPx: NullableMetric,
  cumulativeTrajectoryErrorPx: NullableMetric,
  iou: z.null(),
  identitySwitchSuspicion: z.boolean(),
  suspicionReason: z.string().max(240).nullable()
}).strict();

const AggregateMetricsSchema = z.object({
  algorithm: TrackingAlgorithmSchema,
  repetition: z.number().int().min(1).max(100).nullable(),
  evaluatedOpportunities: z.number().int().nonnegative(),
  tracked: z.number().int().nonnegative(),
  uncertain: z.number().int().nonnegative(),
  lost: z.number().int().nonnegative(),
  occluded: z.number().int().nonnegative(),
  abstained: z.number().int().nonnegative(),
  coverage: z.number().finite().min(0).max(1).nullable(),
  meanCenterErrorPx: NullableMetric,
  medianCenterErrorPx: NullableMetric,
  meanNormalizedCenterError: NullableMetric,
  medianNormalizedCenterError: NullableMetric,
  meanCompensatedCenterErrorPx: NullableMetric,
  meanCompensatedDisplacementErrorPx: NullableMetric,
  meanCumulativeTrajectoryErrorPx: NullableMetric,
  fragmentations: z.number().int().nonnegative(),
  reacquisitions: z.number().int().nonnegative(),
  identitySwitchSuspicions: z.number().int().nonnegative(),
  wallTimeSeconds: NullableMetric,
  processCpuSeconds: NullableMetric,
  peakWorkingSetBytes: z.number().int().nonnegative().nullable(),
  variabilityMeanNceStdDev: NullableMetric
}).strict();

const SliceMetricsSchema = z.object({
  algorithm: TrackingAlgorithmSchema,
  athleteId: z.string().min(1).max(80).nullable(),
  frameIndex: z.number().int().min(1).max(44).nullable(),
  evaluatedOpportunities: z.number().int().nonnegative(),
  tracked: z.number().int().nonnegative(),
  coverage: z.number().finite().min(0).max(1).nullable(),
  meanCenterErrorPx: NullableMetric,
  meanNormalizedCenterError: NullableMetric,
  meanCompensatedCenterErrorPx: NullableMetric,
  meanCompensatedDisplacementErrorPx: NullableMetric,
  identitySwitchSuspicions: z.number().int().nonnegative()
}).strict();

const VisibilityMetricsSchema = z.object({
  algorithm: TrackingAlgorithmSchema,
  visibility: z.enum(['CLEAR', 'PARTIAL', 'HEAVILY_OCCLUDED']),
  evaluatedOpportunities: z.number().int().nonnegative(),
  tracked: z.number().int().nonnegative(),
  coverage: z.number().finite().min(0).max(1).nullable(),
  meanCenterErrorPx: NullableMetric,
  meanNormalizedCenterError: NullableMetric,
  meanCompensatedCenterErrorPx: NullableMetric,
  meanCompensatedDisplacementErrorPx: NullableMetric,
  identitySwitchSuspicions: z.number().int().nonnegative()
}).strict();

const OperationalCoverageSchema = z.object({
  algorithm: TrackingAlgorithmSchema,
  repetition: z.number().int().min(1).max(100).nullable(),
  totalOpportunities: z.number().int().nonnegative(),
  tracked: z.number().int().nonnegative(),
  uncertain: z.number().int().nonnegative(),
  lost: z.number().int().nonnegative(),
  occluded: z.number().int().nonnegative(),
  abstained: z.number().int().nonnegative(),
  coverage: z.number().finite().min(0).max(1).nullable(),
  fragmentations: z.number().int().nonnegative(),
  reacquisitions: z.number().int().nonnegative(),
  wallTimeSeconds: NullableMetric,
  processCpuSeconds: NullableMetric,
  peakWorkingSetBytes: z.number().int().nonnegative().nullable()
}).strict();

const CommonOpportunityComparisonSchema = z.object({
  referenceStratum: ReferenceStratumSchema.optional(),
  algorithms: z.array(TrackingAlgorithmSchema).min(2),
  comparableOpportunities: z.number().int().nonnegative(),
  totalHumanMeasurableOpportunities: z.number().int().nonnegative(),
  metrics: z.array(z.object({
    algorithm: TrackingAlgorithmSchema,
    observations: z.number().int().nonnegative(),
    meanCenterErrorPx: NullableMetric,
    meanNormalizedCenterError: NullableMetric,
    meanCompensatedDisplacementErrorPx: NullableMetric
  }).strict()).min(2)
}).strict();

const SupervisorBenchmarkSummarySchema = z.object({
  runs: z.number().int().positive(),
  evaluatedDecisions: z.number().int().nonnegative(),
  tracked: z.number().int().nonnegative(),
  uncertain: z.number().int().nonnegative(),
  lost: z.number().int().nonnegative(),
  abstained: z.number().int().nonnegative(),
  verifierUnavailablePrimaryAccepted: z.number().int().nonnegative(),
  backendDisagreementsAboveLimit: z.number().int().nonnegative(),
  excessiveOverlaps: z.number().int().nonnegative(),
  possibleCrossings: z.number().int().nonnegative(),
  recoveriesRequiringHumanReview: z.number().int().nonnegative()
}).strict();

export const TrackingBenchmarkReportSchema = z.object({
  version: z.enum([
    TRACKING_BENCHMARK_VERSION,
    TRACKING_SEMANTIC_BENCHMARK_VERSION,
    TRACKING_MULTICLIP_BENCHMARK_VERSION,
    TRACKING_STRATIFIED_MULTICLIP_BENCHMARK_VERSION
  ]),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal('OFFLINE_TRACKING_BENCHMARK_MEASUREMENT_ONLY'),
  status: z.literal('MEASURED_WITH_HUMAN_TRAJECTORY_REFERENCE'),
  automaticTacticalApproval: z.literal(false),
  canUseInTacticalAnalysis: z.literal(false),
  footballMotion: z.literal('NOT_EVALUATED'),
  generatedAtUtc: z.string().datetime({offset: true}),
  sourceTrajectoryGoldSha256: Sha256Schema,
  sourceManifestSha256: Sha256Schema,
  sourceInitializationSha256: Sha256Schema.optional(),
  datasetContext: MultiClipDatasetContextSchema.optional(),
  initializationPointSemantics: z.enum([
    'BOX_GEOMETRIC_CENTER',
    'HUMAN_TORSO_CENTER_22_OF_22'
  ]).optional(),
  predictionInputs: z.array(z.object({
    fileName: z.string().min(1).max(240),
    sha256: Sha256Schema,
    algorithm: TrackingAlgorithmSchema,
    repetition: z.number().int().min(1).max(100),
    runId: z.string().min(1).max(160)
  }).strict()).min(1),
  frame0ExcludedFromAccuracy: z.literal(true),
  iouAvailability: z.literal('UNAVAILABLE_NO_LATER_HUMAN_BOXES'),
  referencePolicy: z.object({
    version: z.literal('VQC-7.3.4-REFERENCE-STRATIFICATION-01'),
    primaryAccuracyStratum: z.literal('INDEPENDENT_MANUAL'),
    secondaryDiagnosticStratum: z.literal('CONFIRMED_REPEAT'),
    combinedAccuracyPublished: z.literal(false),
    operationalCoverageUsesAllLaterOpportunities: z.literal(true)
  }).strict().optional(),
  goldReferenceCounts: z.object({
    laterFrameOpportunities: z.number().int().nonnegative(),
    independentManual: z.number().int().nonnegative(),
    confirmedRepeat: z.number().int().nonnegative(),
    nonMeasurable: z.number().int().nonnegative()
  }).strict().optional(),
  observations: z.array(TrackingObservationMetricSchema),
  operationalCoverage: z.array(OperationalCoverageSchema).optional(),
  runs: z.array(AggregateMetricsSchema),
  algorithms: z.array(AggregateMetricsSchema),
  athletes: z.array(SliceMetricsSchema),
  frames: z.array(SliceMetricsSchema),
  visibilities: z.array(VisibilityMetricsSchema).optional(),
  commonOpportunityComparison: CommonOpportunityComparisonSchema.nullable().optional(),
  confirmedRepeatDiagnostics: z.object({
    runs: z.array(AggregateMetricsSchema),
    algorithms: z.array(AggregateMetricsSchema),
    athletes: z.array(SliceMetricsSchema),
    frames: z.array(SliceMetricsSchema),
    visibilities: z.array(VisibilityMetricsSchema),
    commonOpportunityComparison: CommonOpportunityComparisonSchema.nullable()
  }).strict().optional(),
  supervisorSummary: SupervisorBenchmarkSummarySchema.nullable().optional(),
  caveats: z.array(z.string().min(1).max(500)).min(1)
}).strict().superRefine((report, ctx) => {
  if ((report.version === TRACKING_SEMANTIC_BENCHMARK_VERSION ||
       report.version === TRACKING_MULTICLIP_BENCHMARK_VERSION ||
       report.version === TRACKING_STRATIFIED_MULTICLIP_BENCHMARK_VERSION) &&
      (!report.sourceInitializationSha256 ||
       report.initializationPointSemantics !== 'HUMAN_TORSO_CENTER_22_OF_22')) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Semantic benchmark requires the hashed 22-point human initialization.'});
  }
  const isMulticlip = report.version === TRACKING_MULTICLIP_BENCHMARK_VERSION ||
    report.version === TRACKING_STRATIFIED_MULTICLIP_BENCHMARK_VERSION;
  if (isMulticlip !==
      (report.datasetContext !== undefined)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Multiclip benchmark version and dataset context must appear together.'});
  }
  if (report.version === TRACKING_STRATIFIED_MULTICLIP_BENCHMARK_VERSION) {
    if (!report.referencePolicy || !report.goldReferenceCounts ||
        !report.operationalCoverage || !report.visibilities ||
        !report.confirmedRepeatDiagnostics ||
        report.commonOpportunityComparison?.referenceStratum !== 'INDEPENDENT_MANUAL' ||
        report.confirmedRepeatDiagnostics.commonOpportunityComparison?.referenceStratum !==
          'CONFIRMED_REPEAT') {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Stratified multiclip report requires explicit primary, repeat and operational sections.'});
    }
    const incomplete = report.observations.some(observation =>
      observation.referenceObservationMethod === undefined ||
      observation.referenceIndependentObservation === undefined ||
      observation.referenceSourceFrameIndex === undefined ||
      observation.referenceStratum === undefined);
    if (incomplete) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Stratified multiclip observations require complete reference provenance.'});
    }
    report.observations.forEach((observation, index) => {
      const method = observation.referenceObservationMethod;
      const stratum = observation.referenceStratum;
      const validIndependent = stratum === 'INDEPENDENT_MANUAL' &&
        method === 'MANUAL_OBSERVATION' && observation.referenceIndependentObservation === true &&
        observation.referenceSourceFrameIndex === null;
      const validRepeat = stratum === 'CONFIRMED_REPEAT' &&
        method === 'MANUAL_CONFIRMED_PREVIOUS_CENTER' &&
        observation.referenceIndependentObservation === false &&
        observation.referenceSourceFrameIndex === observation.frameIndex - 1;
      const validNonMeasurable = stratum === 'NON_MEASURABLE';
      if (!validIndependent && !validRepeat && !validNonMeasurable) {
        ctx.addIssue({code: z.ZodIssueCode.custom, path: ['observations', index],
          message: 'Reference stratum conflicts with human observation provenance.'});
      }
    });
    if (report.goldReferenceCounts &&
        report.goldReferenceCounts.laterFrameOpportunities !==
          report.goldReferenceCounts.independentManual +
          report.goldReferenceCounts.confirmedRepeat +
          report.goldReferenceCounts.nonMeasurable) {
      ctx.addIssue({code: z.ZodIssueCode.custom, path: ['goldReferenceCounts'],
        message: 'Reference counts must partition all later-frame opportunities.'});
    }
  }
});
export type TrackingBenchmarkReport = z.infer<typeof TrackingBenchmarkReportSchema>;

export function parseTrackingInitialization(raw: unknown): TrackingInitialization {
  return TrackingInitializationSchema.parse(raw);
}

export function parseTrackingInitialPoints(raw: unknown): TrackingInitialPoints {
  return TrackingInitialPointsSchema.parse(raw);
}

export function parseTrackingPredictions(raw: unknown): TrackingPredictions {
  return TrackingPredictionsSchema.parse(raw);
}

export function parseTrackingBenchmarkReport(raw: unknown): TrackingBenchmarkReport {
  return TrackingBenchmarkReportSchema.parse(raw);
}
