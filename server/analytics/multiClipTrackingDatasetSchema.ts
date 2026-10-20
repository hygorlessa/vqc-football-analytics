import {createHash} from 'node:crypto';
import {z} from 'zod';

export const MULTICLIP_DATASET_VERSION =
  'VQC-7.3.4-MULTICLIP-DATASET-01' as const;
export const MULTICLIP_INTAKE_VERSION =
  'VQC-7.3.4-MULTICLIP-INTAKE-01' as const;
export const MULTICLIP_INTAKE_LEDGER_VERSION =
  'VQC-7.3.4-MULTICLIP-INTAKE-LEDGER-01' as const;
export const SEALED_ACCESS_LEDGER_VERSION =
  'VQC-7.3.4-SEALED-ACCESS-LEDGER-01' as const;
export const SEALED_UNSEAL_AUTHORIZATION_VERSION =
  'VQC-7.3.4-SEALED-UNSEAL-AUTHORIZATION-01' as const;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const TimestampSemanticsSchema = z.literal('FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS');

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0);
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export const MultiClipSplitSchema = z.enum([
  'HISTORICAL_PILOT',
  'POLICY_DEVELOPMENT',
  'SEALED_DEVELOPMENT_EVALUATION'
]);
export type MultiClipSplit = z.infer<typeof MultiClipSplitSchema>;

const VideoOriginSchema = z.object({
  sourceType: z.enum(['TEAM_OWNED', 'LICENSED', 'EXPLICITLY_AUTHORIZED']),
  provider: z.string().trim().min(2).max(160),
  acquisitionId: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(500)
}).strict();

const VideoAuthorizationSchema = z.object({
  status: z.literal('VERIFIED'),
  authorizationId: z.string().trim().min(1).max(160),
  authorizedAtUtc: z.string().datetime({offset: true}),
  authorizedBy: z.string().trim().min(2).max(160),
  permittedUse: z.literal('DEVELOPMENT_OFFLINE_TRACKING'),
  expiresAtUtc: z.string().datetime({offset: true}).nullable(),
  restrictions: z.array(z.string().trim().min(1).max(240)).max(30)
}).strict();

export const MultiClipVideoSchema = z.object({
  videoId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/),
  sourceVideoFile: z.string().trim().min(1).max(255),
  sourceVideoSha256: Sha256Schema,
  sourceVideoBytes: z.number().int().positive(),
  recordingSessionId: z.string().trim().min(1).max(160),
  gameId: z.string().trim().min(1).max(160).nullable(),
  cameraWhenKnown: z.string().trim().min(1).max(160).nullable(),
  origin: VideoOriginSchema,
  authorization: VideoAuthorizationSchema
}).strict();

const IntakeIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/);
const CanonicalIntegerStringSchema = z.string().regex(/^(0|[1-9][0-9]*)$/);
const SafeRelativePathSchema = z.string().trim().min(1).max(1000).superRefine((value, ctx) => {
  const parts = value.split('/');
  if (value.includes('\\') || value.startsWith('/') || /^[A-Za-z]:/.test(value) ||
      parts.some(part => part === '' || part === '.' || part === '..')) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Path must be safe and relative.'});
  }
});

export const MultiClipIntakeLedgerEventSchema = z.object({
  sequence: z.number().int().positive(),
  occurredAtUtc: z.string().datetime({offset: true}),
  actor: z.string().trim().min(2).max(160),
  intakeId: IntakeIdSchema,
  provisionalVideoId: IntakeIdSchema,
  provisionalClipId: IntakeIdSchema,
  operation: z.literal('REGISTER_INTAKE'),
  decision: z.literal('RECORDED'),
  intakePayloadSha256: Sha256Schema,
  sourceVideoSha256: Sha256Schema,
  previousEventSha256: Sha256Schema.nullable(),
  eventSha256: Sha256Schema,
  reason: z.string().trim().min(1).max(500)
}).strict();

export const MultiClipIntakeLedgerSchema = z.object({
  version: z.literal(MULTICLIP_INTAKE_LEDGER_VERSION),
  ledgerId: IntakeIdSchema,
  events: z.array(MultiClipIntakeLedgerEventSchema).min(1)
}).strict().superRefine((ledger, ctx) => {
  let previous: string | null = null;
  const intakeIds = new Set<string>();
  const videoIds = new Set<string>();
  const clipIds = new Set<string>();
  const sourceHashes = new Set<string>();
  ledger.events.forEach((event, index) => {
    if (event.sequence !== index + 1 || event.previousEventSha256 !== previous) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Intake ledger sequence or hash chain is invalid.', path: ['events', index]});
    }
    const expected = createHash('sha256').update(canonicalJson(Object.fromEntries(
      Object.entries(event).filter(([key]) => key !== 'eventSha256')))).digest('hex');
    if (event.eventSha256 !== expected) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Intake ledger event SHA-256 is invalid.', path: ['events', index, 'eventSha256']});
    }
    for (const [value, seen, label] of [
      [event.intakeId, intakeIds, 'intake ID'],
      [event.provisionalVideoId, videoIds, 'provisional video ID'],
      [event.provisionalClipId, clipIds, 'provisional clip ID'],
      [event.sourceVideoSha256, sourceHashes, 'source video SHA-256']
    ] as const) {
      if (seen.has(value)) {
        ctx.addIssue({code: z.ZodIssueCode.custom,
          message: `Duplicate or conflicting ${label} in intake ledger.`, path: ['events', index]});
      }
      seen.add(value);
    }
    previous = event.eventSha256;
  });
});
export type MultiClipIntakeLedger = z.infer<typeof MultiClipIntakeLedgerSchema>;

export const MultiClipIntakeSchema = z.object({
  version: z.literal(MULTICLIP_INTAKE_VERSION),
  intakeId: IntakeIdSchema,
  purpose: z.literal('ADMINISTRATIVE_PROVENANCE_AND_INTEGRITY_ONLY'),
  automaticTacticalApproval: z.literal(false),
  canUseInTacticalAnalysis: z.literal(false),
  provisionalVideoId: IntakeIdSchema,
  provisionalClipId: IntakeIdSchema,
  source: z.object({
    authorizedRoot: z.string().trim().min(1).max(1000),
    relativePath: SafeRelativePathSchema,
    sourceVideoBytes: z.number().int().positive(),
    sourceVideoSha256: Sha256Schema,
    filesystemIdentity: z.object({
      device: CanonicalIntegerStringSchema,
      fileId: CanonicalIntegerStringSchema,
      lastWriteTimeNs: CanonicalIntegerStringSchema,
      hardlinkCount: z.literal(1)
    }).strict()
  }).strict(),
  origin: z.object({
    status: z.literal('HUMAN_OPERATOR_CONFIRMED'),
    confirmationReference: z.string().trim().min(2).max(500),
    statement: z.string().trim().min(2).max(500),
    confirmedBy: z.string().trim().min(2).max(500),
    confirmedAtUtc: z.string().datetime({offset: true})
  }).strict(),
  authorization: z.object({
    status: z.literal('HUMAN_OPERATOR_CONFIRMED'),
    authorizationId: z.string().trim().min(2).max(160),
    authorizedBy: z.string().trim().min(2).max(160),
    authorizedAtUtc: z.string().datetime({offset: true}),
    permittedUse: z.literal('VQC_DEVELOPMENT_ONLY'),
    expiresAtUtc: z.string().datetime({offset: true}).nullable(),
    restrictions: z.array(z.string().trim().min(1).max(240)).min(1).max(30)
  }).strict(),
  correlation: z.object({
    correlationGroupId: z.string().trim().min(1).max(160),
    basis: z.literal('HUMAN_OPERATOR_CONFIRMED'),
    declaredRelatedMedia: z.array(z.string().trim().min(1).max(255)).min(1).max(30)
  }).strict().superRefine((correlation, ctx) => {
    if (new Set(correlation.declaredRelatedMedia).size !== correlation.declaredRelatedMedia.length) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Related-media references must be unique.'});
    }
  }),
  intendedSplit: z.literal('POLICY_DEVELOPMENT'),
  assignment: z.object({status: z.literal('PRELIMINARY_NOT_FROZEN')}).strict(),
  lifecycle: z.object({
    status: z.literal('PENDING_CONTENT_INSPECTION'),
    contentInspectionAuthorized: z.literal(false),
    canonicalPromotionAuthorized: z.literal(false)
  }).strict(),
  unknownContent: z.object({
    clipStartSeconds: z.null(),
    clipEndSeconds: z.null(),
    snapMomentSeconds: z.null(),
    camera: z.null(),
    resolution: z.null(),
    frameRate: z.null(),
    extraction: z.null(),
    policyHashes: z.null(),
    trackingResults: z.null(),
    eligibleFor22Athletes: z.null()
  }).strict(),
  registeredAtUtc: z.string().datetime({offset: true}),
  registeredBy: z.string().trim().min(2).max(160),
  integrity: z.object({payloadSha256: Sha256Schema}).strict(),
  ledgerReference: z.object({
    version: z.literal(MULTICLIP_INTAKE_LEDGER_VERSION),
    ledgerId: IntakeIdSchema,
    eventSequence: z.number().int().positive(),
    eventSha256: Sha256Schema
  }).strict()
}).strict().superRefine((intake, ctx) => {
  if (!/^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(intake.source.authorizedRoot)) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Authorized root must be absolute.',
      path: ['source', 'authorizedRoot']});
  }
  const expected = computeIntakePayloadSha256(intake);
  if (intake.integrity.payloadSha256 !== expected) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Intake payload SHA-256 is invalid.',
      path: ['integrity', 'payloadSha256']});
  }
});
export type MultiClipIntake = z.infer<typeof MultiClipIntakeSchema>;

export function computeIntakePayloadSha256(intake: Record<string, unknown>): string {
  const payload = Object.fromEntries(Object.entries(intake)
    .filter(([key]) => key !== 'integrity' && key !== 'ledgerReference'));
  return createHash('sha256').update(canonicalJson(payload)).digest('hex');
}

export function parseMultiClipIntake(raw: unknown): MultiClipIntake {
  return MultiClipIntakeSchema.parse(raw);
}

export function parseMultiClipIntakeLedger(raw: unknown): MultiClipIntakeLedger {
  return MultiClipIntakeLedgerSchema.parse(raw);
}

export function parseMultiClipIntakeWithLedger(rawIntake: unknown, rawLedger: unknown):
{intake: MultiClipIntake; ledger: MultiClipIntakeLedger} {
  const intake = parseMultiClipIntake(rawIntake);
  const ledger = parseMultiClipIntakeLedger(rawLedger);
  if (intake.ledgerReference.ledgerId !== ledger.ledgerId) {
    throw new Error('Intake references another ledger.');
  }
  const event = ledger.events[intake.ledgerReference.eventSequence - 1];
  if (!event || event.eventSha256 !== intake.ledgerReference.eventSha256 ||
      event.intakeId !== intake.intakeId ||
      event.provisionalVideoId !== intake.provisionalVideoId ||
      event.provisionalClipId !== intake.provisionalClipId ||
      event.intakePayloadSha256 !== intake.integrity.payloadSha256 ||
      event.sourceVideoSha256 !== intake.source.sourceVideoSha256) {
    throw new Error('Intake and ledger event binding is inconsistent.');
  }
  return {intake, ledger};
}

const ArtifactLineageSchema = z.object({
  sourceVideoSha256: Sha256Schema,
  denseManifestSha256: Sha256Schema.nullable(),
  frameSetSha256: Sha256Schema.nullable()
}).strict();

export const MultiClipClipSchema = z.object({
  clipId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/),
  videoId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/),
  correlationGroupId: z.string().trim().min(1).max(160),
  split: MultiClipSplitSchema,
  clipStartSeconds: z.number().finite().nonnegative(),
  clipEndSeconds: z.number().finite().positive(),
  snapMomentSeconds: z.number().finite().positive(),
  timestampSemantics: TimestampSemanticsSchema,
  camera: z.object({
    view: z.enum(['SIDELINE_WIDE', 'ENDZONE', 'OTHER', 'UNKNOWN']),
    motionTags: z.array(z.enum(['STATIC', 'PAN', 'ZOOM', 'CUT', 'UNKNOWN'])).min(1).max(5),
    contentTags: z.array(z.enum([
      'LOW_OCCLUSION', 'LINE_CONGESTION', 'CROSSING', 'OCCLUSION',
      'SCALE_CHANGE', 'STATIC_AND_MOVING_ATHLETES', 'OTHER'
    ])).max(10)
  }).strict(),
  selectionBasis: z.literal('PRE_TRACKER_HUMAN_CONTENT_STRATIFICATION'),
  extraction: z.object({
    sampledFps: z.number().int().min(2).max(15),
    windowSeconds: z.number().finite().min(0.5).max(3),
    expectedFrameCount: z.number().int().min(3).max(45)
  }).strict(),
  lineage: ArtifactLineageSchema,
  eligibility: z.enum([
    'PROVENANCE_VERIFIED', 'FRAMES_VERIFIED', 'ANNOTATION_COMPLETE',
    'EVALUATION_READY', 'INELIGIBLE'
  ]),
  completeness: z.enum(['REGISTERED', 'FRAMES_COMPLETE', 'GOLD_COMPLETE', 'BENCHMARK_COMPLETE']),
  ineligibilityReasons: z.array(z.string().trim().min(1).max(240)).max(30)
}).strict().superRefine((clip, ctx) => {
  if (!(clip.clipStartSeconds < clip.snapMomentSeconds &&
        clip.snapMomentSeconds <= clip.clipEndSeconds)) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Snap timestamp is outside clip bounds.'});
  }
  if (Math.round(clip.extraction.sampledFps * clip.extraction.windowSeconds) !==
      clip.extraction.expectedFrameCount) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Expected frame count must equal sampledFps * windowSeconds.'});
  }
  const hasExtracted = clip.lineage.denseManifestSha256 !== null &&
    clip.lineage.frameSetSha256 !== null;
  if ((clip.completeness !== 'REGISTERED' || clip.eligibility !== 'PROVENANCE_VERIFIED') &&
      clip.eligibility !== 'INELIGIBLE' && !hasExtracted) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Extracted or annotated clips require manifest and frame-set hashes.'});
  }
  if ((clip.eligibility === 'INELIGIBLE') !== (clip.ineligibilityReasons.length > 0)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Only ineligible clips may contain ineligibility reasons, and they require at least one.'});
  }
});

const AssignmentEntrySchema = z.object({
  clipId: z.string().min(1).max(120),
  videoId: z.string().min(1).max(120),
  recordingSessionId: z.string().min(1).max(160),
  correlationGroupId: z.string().min(1).max(160),
  split: MultiClipSplitSchema
}).strict();

export const MultiClipDatasetSchema = z.object({
  version: z.literal(MULTICLIP_DATASET_VERSION),
  datasetId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal('OFFLINE_MULTICLIP_TRACKING_VALIDATION_ONLY'),
  automaticTacticalApproval: z.literal(false),
  canUseInTacticalAnalysis: z.literal(false),
  createdAtUtc: z.string().datetime({offset: true}),
  createdBy: z.string().trim().min(2).max(160),
  selectionProtocolVersion: z.string().trim().min(1).max(120),
  assignment: z.object({
    status: z.literal('FROZEN'),
    frozenAtUtc: z.string().datetime({offset: true}),
    frozenBy: z.string().trim().min(2).max(160),
    sha256: Sha256Schema
  }).strict(),
  sealedPolicy: z.object({
    explicitUnsealRequired: z.literal(true),
    retuningContaminatesEvaluation: z.literal(true),
    accessLedgerRequired: z.literal(true)
  }).strict(),
  frozenEvaluation: z.object({
    policyVersion: z.string().trim().min(1).max(160),
    policySha256: Sha256Schema,
    thresholdsVersion: z.string().trim().min(1).max(160),
    thresholdsSha256: Sha256Schema,
    trackingConfigurationVersion: z.string().trim().min(1).max(160),
    trackingConfigurationSha256: Sha256Schema,
    frozenAtUtc: z.string().datetime({offset: true}),
    frozenBy: z.string().trim().min(2).max(160)
  }).strict(),
  videos: z.array(MultiClipVideoSchema).min(1),
  clips: z.array(MultiClipClipSchema).min(1).max(100)
}).strict().superRefine((dataset, ctx) => {
  const videoIds = dataset.videos.map(video => video.videoId);
  const videoHashes = dataset.videos.map(video => video.sourceVideoSha256);
  const clipIds = dataset.clips.map(clip => clip.clipId);
  if (new Set(videoIds).size !== videoIds.length || new Set(videoHashes).size !== videoHashes.length) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Video IDs and source hashes must be unique; exact duplicate sources are not independent videos.'});
  }
  if (new Set(clipIds).size !== clipIds.length) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Clip IDs must be unique.'});
  }
  const videos = new Map(dataset.videos.map(video => [video.videoId, video]));
  const splitByCorrelation = new Map<string, MultiClipSplit>();
  const splitBySession = new Map<string, MultiClipSplit>();
  for (const [index, clip] of dataset.clips.entries()) {
    const video = videos.get(clip.videoId);
    if (!video || video.sourceVideoSha256 !== clip.lineage.sourceVideoSha256) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Clip must reference an existing video and preserve its source SHA-256.',
        path: ['clips', index]});
      continue;
    }
    for (const [key, value, map, label] of [
      ['correlationGroupId', clip.correlationGroupId, splitByCorrelation, 'correlation group'],
      ['recordingSessionId', video.recordingSessionId, splitBySession, 'recording session']
    ] as const) {
      const prior = map.get(value);
      if (prior && prior !== clip.split) {
        ctx.addIssue({code: z.ZodIssueCode.custom,
          message: `A ${label} cannot cross dataset splits.`, path: ['clips', index, key]});
      } else {
        map.set(value, clip.split);
      }
    }
  }
  const expected = computeSplitAssignmentSha256(dataset);
  if (dataset.assignment.sha256 !== expected) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Frozen split-assignment SHA-256 does not match the canonical assignment.'});
  }
});

export type MultiClipDataset = z.infer<typeof MultiClipDatasetSchema>;

type SplitAssignmentInput = {
  datasetId: string;
  selectionProtocolVersion: string;
  videos: Array<{videoId: string; recordingSessionId: string}>;
  clips: Array<{
    clipId: string;
    videoId: string;
    correlationGroupId: string;
    split: MultiClipSplit;
  }>;
};

export function canonicalSplitAssignment(dataset: SplitAssignmentInput): {
    datasetId: string;
    selectionProtocolVersion: string;
    assignments: z.infer<typeof AssignmentEntrySchema>[];
  } {
  const sessions = new Map(dataset.videos.map(video => [video.videoId, video.recordingSessionId]));
  return {
    datasetId: dataset.datasetId,
    selectionProtocolVersion: dataset.selectionProtocolVersion,
    assignments: dataset.clips.map(clip => AssignmentEntrySchema.parse({
      clipId: clip.clipId,
      videoId: clip.videoId,
      recordingSessionId: sessions.get(clip.videoId),
      correlationGroupId: clip.correlationGroupId,
      split: clip.split
    })).sort((left, right) => left.clipId.localeCompare(right.clipId))
  };
}

export function computeSplitAssignmentSha256(dataset: SplitAssignmentInput): string {
  return createHash('sha256').update(canonicalJson(canonicalSplitAssignment(dataset))).digest('hex');
}

export function parseMultiClipDataset(raw: unknown): MultiClipDataset {
  return MultiClipDatasetSchema.parse(raw);
}

export const SealedUnsealAuthorizationSchema = z.object({
  version: z.literal(SEALED_UNSEAL_AUTHORIZATION_VERSION),
  datasetId: z.string().min(1).max(120),
  splitAssignmentSha256: Sha256Schema,
  purpose: z.literal('ONE_TIME_SEALED_DEVELOPMENT_EVALUATION'),
  authorizedClipIds: z.array(z.string().min(1).max(120)).min(1),
  authorizedBy: z.string().trim().min(2).max(160),
  authorizedAtUtc: z.string().datetime({offset: true}),
  expiresAtUtc: z.string().datetime({offset: true}),
  policyVersion: z.string().trim().min(1).max(160),
  policySha256: Sha256Schema,
  thresholdsSha256: Sha256Schema,
  trackingConfigurationSha256: Sha256Schema,
  allowGoldEvaluation: z.literal(true),
  allowRetuning: z.literal(false)
}).strict().superRefine((authorization, ctx) => {
  if (new Set(authorization.authorizedClipIds).size !== authorization.authorizedClipIds.length) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Authorized clip IDs must be unique.'});
  }
  if (Date.parse(authorization.expiresAtUtc) <= Date.parse(authorization.authorizedAtUtc)) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Unseal authorization must expire after issuance.'});
  }
});
export type SealedUnsealAuthorization = z.infer<typeof SealedUnsealAuthorizationSchema>;

export function parseSealedUnsealAuthorization(raw: unknown, dataset: MultiClipDataset):
SealedUnsealAuthorization {
  const authorization = SealedUnsealAuthorizationSchema.parse(raw);
  if (authorization.datasetId !== dataset.datasetId ||
      authorization.splitAssignmentSha256 !== dataset.assignment.sha256 ||
      authorization.policyVersion !== dataset.frozenEvaluation.policyVersion ||
      authorization.policySha256 !== dataset.frozenEvaluation.policySha256 ||
      authorization.thresholdsSha256 !== dataset.frozenEvaluation.thresholdsSha256 ||
      authorization.trackingConfigurationSha256 !==
        dataset.frozenEvaluation.trackingConfigurationSha256) {
    throw new Error('Unseal authorization does not match the frozen dataset evaluation policy.');
  }
  const sealedClipIds = new Set(dataset.clips
    .filter(clip => clip.split === 'SEALED_DEVELOPMENT_EVALUATION')
    .map(clip => clip.clipId));
  if (authorization.authorizedClipIds.some(clipId => !sealedClipIds.has(clipId))) {
    throw new Error('Unseal authorization may reference only registered sealed clips.');
  }
  return authorization;
}

export const SealedAccessLedgerEventSchema = z.object({
  sequence: z.number().int().positive(),
  occurredAtUtc: z.string().datetime({offset: true}),
  actor: z.string().trim().min(2).max(160),
  clipId: z.string().min(1).max(120),
  split: MultiClipSplitSchema,
  operation: z.enum([
    'ACCESS_ATTEMPT', 'ANNOTATION', 'RUNNER_INFERENCE', 'FINAL_EVALUATION',
    'AGGREGATION', 'RETUNING_CONTAMINATION'
  ]),
  decision: z.enum(['AUTHORIZED', 'DENIED', 'CONTAMINATED']),
  artifactSha256: Sha256Schema.nullable(),
  authorizationSha256: Sha256Schema.nullable(),
  previousEventSha256: Sha256Schema.nullable(),
  eventSha256: Sha256Schema,
  reason: z.string().trim().min(1).max(500)
}).strict();

export const SealedAccessLedgerSchema = z.object({
  version: z.literal(SEALED_ACCESS_LEDGER_VERSION),
  datasetId: z.string().min(1).max(120),
  splitAssignmentSha256: Sha256Schema,
  independenceStatus: z.enum(['SEALED', 'OPENED_ONCE_FOR_EVALUATION', 'CONTAMINATED_FOR_TUNING']),
  events: z.array(SealedAccessLedgerEventSchema)
}).strict().superRefine((ledger, ctx) => {
  let previous: string | null = null;
  ledger.events.forEach((event, index) => {
    if (event.sequence !== index + 1 || event.previousEventSha256 !== previous) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Ledger sequence or hash chain is invalid.', path: ['events', index]});
    }
    const canonical = canonicalJson(Object.fromEntries(
      Object.entries(event).filter(([key]) => key !== 'eventSha256')));
    const expectedHash = createHash('sha256').update(canonical).digest('hex');
    if (event.eventSha256 !== expectedHash) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'Ledger event SHA-256 is invalid.', path: ['events', index, 'eventSha256']});
    }
    previous = event.eventSha256;
  });
  const containsContamination = ledger.events.some(event => event.decision === 'CONTAMINATED');
  if ((ledger.independenceStatus === 'CONTAMINATED_FOR_TUNING') !== containsContamination) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Ledger contamination status and irreversible contamination event must agree.'});
  }
});
export type SealedAccessLedger = z.infer<typeof SealedAccessLedgerSchema>;

export function parseSealedAccessLedger(raw: unknown, dataset: MultiClipDataset): SealedAccessLedger {
  const ledger = SealedAccessLedgerSchema.parse(raw);
  if (ledger.datasetId !== dataset.datasetId ||
      ledger.splitAssignmentSha256 !== dataset.assignment.sha256 ||
      ledger.events.some(event => {
        const clip = dataset.clips.find(item => item.clipId === event.clipId);
        return !clip || clip.split !== event.split;
      })) {
    throw new Error('Access ledger does not match the frozen dataset assignment.');
  }
  return ledger;
}
