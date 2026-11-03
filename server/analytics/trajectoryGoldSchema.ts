import {z} from 'zod';

export const TRAJECTORY_GOLD_VERSION = 'VQC-7.3.4-TRAJECTORY-GOLD-01' as const;
export const TRAJECTORY_MULTICLIP_GOLD_VERSION =
  'VQC-7.3.4-TRAJECTORY-GOLD-02' as const;
export const TRAJECTORY_DRAFT_VERSION = 'VQC-7.3.4-TRAJECTORY-DRAFT-01' as const;
export const TRAJECTORY_MULTICLIP_DRAFT_VERSION =
  'VQC-7.3.4-TRAJECTORY-DRAFT-02' as const;
export const TRAJECTORY_PURPOSE = 'OFFLINE_TRACKING_BENCHMARK_REFERENCE_ONLY' as const;

export const TrajectoryPresenceSchema = z.enum([
  'PRESENT',
  'OCCLUDED',
  'OUT_OF_FRAME',
  'UNCERTAIN'
]);
export type TrajectoryPresence = z.infer<typeof TrajectoryPresenceSchema>;

export const TrajectoryAnnotationTypeSchema = z.enum([
  'CENTER_POINT',
  'BOUNDING_BOX',
  'UNOBSERVED'
]);
export type TrajectoryAnnotationType = z.infer<typeof TrajectoryAnnotationTypeSchema>;

export const TrajectoryVisibilitySchema = z.enum([
  'CLEAR',
  'PARTIAL',
  'HEAVILY_OCCLUDED'
]);

export const TrajectoryObservationMethodSchema = z.enum([
  'ANCHORED_FRAME_0',
  'MANUAL_OBSERVATION',
  'MANUAL_CONFIRMED_PREVIOUS_CENTER',
  'MANUAL_VISIBILITY_STATE'
]);

export const NormalizedPointSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1)
}).strict();
export type NormalizedPoint = z.infer<typeof NormalizedPointSchema>;

export const NormalizedBoxSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  width: z.number().finite().gt(0).max(1),
  height: z.number().finite().gt(0).max(1)
}).strict().refine(
  box => box.x + box.width <= 1.000001 && box.y + box.height <= 1.000001,
  {message: 'Bounding box exceeds frame boundaries'}
);
export type NormalizedBox = z.infer<typeof NormalizedBoxSchema>;

export const AthleteTrajectoryRecordSchema = z.object({
  athleteId: z.string().min(1).max(80),
  presence: TrajectoryPresenceSchema,
  annotationType: TrajectoryAnnotationTypeSchema,
  pointSemantics: z.literal('TORSO_CENTER').nullable(),
  center: NormalizedPointSchema.nullable(),
  box: NormalizedBoxSchema.nullable(),
  visibility: TrajectoryVisibilitySchema.nullable(),
  observationMethod: TrajectoryObservationMethodSchema,
  independentObservation: z.boolean(),
  sourceFrameIndex: z.number().int().nonnegative().nullable(),
  sourceAnnotationId: z.string().min(1).max(120).nullable(),
  reviewStatus: z.enum(['DRAFT', 'HUMAN_CONFIRMED'])
}).strict().superRefine((record, ctx) => {
  if (record.presence === 'PRESENT') {
    if (record.visibility === null) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: 'PRESENT athlete requires visibility.'});
    }
    if (record.annotationType === 'CENTER_POINT') {
      if (!record.center || record.box !== null || record.pointSemantics !== 'TORSO_CENTER') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'CENTER_POINT requires one TORSO_CENTER and cannot contain a bounding box.'
        });
      }
    } else if (record.annotationType === 'BOUNDING_BOX') {
      if (!record.box || record.center !== null || record.pointSemantics !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'BOUNDING_BOX requires one box and cannot contain a manual center point.'
        });
      }
    } else {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: 'PRESENT athlete cannot be UNOBSERVED.'});
    }
  } else if (
    record.annotationType !== 'UNOBSERVED' ||
    record.center !== null ||
    record.box !== null ||
    record.pointSemantics !== null ||
    record.visibility !== null
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Non-present athlete must be UNOBSERVED and cannot have coordinates or visibility.'
    });
  }
});
export type AthleteTrajectoryRecord = z.infer<typeof AthleteTrajectoryRecordSchema>;

export const RosterAthleteSchema = z.object({
  athleteId: z.string().min(1).max(80),
  sourceFrameIndex: z.literal(0),
  sourceAnnotationId: z.string().min(1).max(120)
}).strict();
export type RosterAthlete = z.infer<typeof RosterAthleteSchema>;

const frameFields = {
  frameIndex: z.number().int().min(0).max(44),
  frameSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  timestampSeconds: z.number().finite().nonnegative(),
  timestampSemantics: z.literal('FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS'),
  cameraState: z.enum(['STATIC', 'PAN', 'ZOOM', 'CUT', 'UNKNOWN'])
};

export const TrajectoryFrameSchema = z.object({
  ...frameFields,
  reviewStatus: z.literal('COACH_REVIEWED'),
  records: z.array(AthleteTrajectoryRecordSchema).length(22)
}).strict();
export type TrajectoryFrame = z.infer<typeof TrajectoryFrameSchema>;

export const TrajectoryDraftFrameSchema = z.object({
  ...frameFields,
  reviewStatus: z.enum(['PENDING_REVIEW', 'COACH_REVIEWED']),
  records: z.array(AthleteTrajectoryRecordSchema).max(22)
}).strict();

const documentFields = {
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal(TRAJECTORY_PURPOSE),
  automaticTacticalApproval: z.literal(false),
  provenance: z.literal('HUMAN_COACH_TRAJECTORY_ANNOTATION'),
  snapId: z.string().min(1).max(120),
  evidenceVersion: z.number().int().min(1),
  analysisRunId: z.string().min(1).max(160),
  sourceVideoSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  sourceManifestSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  sourceCoachGoldSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  reviewerId: z.string().max(120),
  frameCount: z.number().int().min(3).max(45),
  roster: z.array(RosterAthleteSchema).length(22)
};

function validateDocumentSemantics(
  document: {
    frameCount: number;
    roster: RosterAthlete[];
    frames: Array<{
      frameIndex: number;
      timestampSeconds: number;
      reviewStatus: 'PENDING_REVIEW' | 'COACH_REVIEWED';
      records: AthleteTrajectoryRecord[];
    }>;
  },
  ctx: z.RefinementCtx,
  finalDocument: boolean
): void {
  if (document.frames.length !== document.frameCount) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Frame count mismatch.'});
  }
  const rosterIds = document.roster.map(item => item.athleteId);
  if (new Set(rosterIds).size !== 22) {
    ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Roster must contain 22 unique athlete IDs.'});
  }

  let previousTimestamp = -Infinity;
  document.frames.forEach((frame, ordinal) => {
    if (frame.frameIndex !== ordinal || frame.timestampSeconds <= previousTimestamp) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: `Invalid chronology at frame ${ordinal}.`});
    }
    previousTimestamp = frame.timestampSeconds;
    const ids = frame.records.map(record => record.athleteId);
    if (new Set(ids).size !== ids.length || ids.some(id => !rosterIds.includes(id))) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: `Invalid athlete records in frame ${ordinal}.`});
    }
    if ((ordinal === 0 || finalDocument || frame.reviewStatus === 'COACH_REVIEWED') && ids.length !== 22) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: `Frame ${ordinal} is incomplete.`});
    }
    if ((finalDocument || frame.reviewStatus === 'COACH_REVIEWED') &&
        frame.records.some(record => record.reviewStatus !== 'HUMAN_CONFIRMED')) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: `Frame ${ordinal} has unconfirmed athlete records.`});
    }
    frame.records.forEach(record => {
      if (ordinal === 0) {
        const source = document.roster.find(item => item.athleteId === record.athleteId);
        if (record.observationMethod !== 'ANCHORED_FRAME_0' || record.independentObservation ||
            record.sourceFrameIndex !== 0 || record.sourceAnnotationId === null ||
            record.annotationType !== 'BOUNDING_BOX' ||
            record.sourceAnnotationId !== source?.sourceAnnotationId) {
          ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Frame 0 must preserve anchored human boxes.'});
        }
      } else if (record.observationMethod === 'MANUAL_CONFIRMED_PREVIOUS_CENTER') {
        if (record.reviewStatus !== 'HUMAN_CONFIRMED' || record.independentObservation ||
            record.sourceFrameIndex !== ordinal - 1 || record.sourceAnnotationId !== null ||
            record.presence !== 'PRESENT' || record.annotationType !== 'CENTER_POINT') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Repeated center requires explicit confirmation and previous-frame provenance.'
          });
        }
      } else if (record.observationMethod === 'ANCHORED_FRAME_0' || !record.independentObservation ||
                 record.sourceFrameIndex !== null || record.sourceAnnotationId !== null) {
        ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Later frames must be independent human observations.'});
      }
      if (ordinal > 0 && record.presence === 'PRESENT' &&
          record.observationMethod !== 'MANUAL_OBSERVATION' &&
          record.observationMethod !== 'MANUAL_CONFIRMED_PREVIOUS_CENTER') {
        ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Present later-frame record must be manual.'});
      }
      if (ordinal > 0 && record.presence !== 'PRESENT' && record.observationMethod !== 'MANUAL_VISIBILITY_STATE') {
        ctx.addIssue({code: z.ZodIssueCode.custom, message: 'Non-present later-frame record must be a manual visibility state.'});
      }
    });
  });
}

export const TrajectoryGoldSchema = z.object({
  version: z.literal(TRAJECTORY_GOLD_VERSION),
  ...documentFields,
  reviewerId: z.string().min(2).max(120),
  frames: z.array(TrajectoryFrameSchema).min(3).max(45)
}).strict().superRefine((document, ctx) => validateDocumentSemantics(document, ctx, true));
export type TrajectoryGold = z.infer<typeof TrajectoryGoldSchema>;

const MultiClipDatasetContextSchema = z.object({
  datasetId: z.string().min(1).max(120),
  videoId: z.string().min(1).max(120),
  clipId: z.string().min(1).max(120),
  correlationGroupId: z.string().min(1).max(160),
  split: z.enum([
    'HISTORICAL_PILOT',
    'POLICY_DEVELOPMENT',
    'SEALED_DEVELOPMENT_EVALUATION'
  ]),
  sourceDatasetRegistrySha256: z.string().regex(/^[0-9a-f]{64}$/)
}).strict();

/**
 * Additive multiclips contract. V1 remains unchanged for the historical pilot;
 * V2 replaces its all-frame COACH GOLD dependency with one human frame-0 anchor.
 */
export const MultiClipTrajectoryGoldSchema = z.object({
  version: z.literal(TRAJECTORY_MULTICLIP_GOLD_VERSION),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal(TRAJECTORY_PURPOSE),
  automaticTacticalApproval: z.literal(false),
  provenance: z.literal('HUMAN_COACH_TRAJECTORY_ANNOTATION'),
  datasetContext: MultiClipDatasetContextSchema,
  snapId: z.string().min(1).max(120),
  evidenceVersion: z.number().int().min(1),
  analysisRunId: z.string().min(1).max(160),
  sourceVideoSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  sourceManifestSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  sourceClipAnchorSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  reviewerId: z.string().min(2).max(120),
  frameCount: z.number().int().min(3).max(45),
  roster: z.array(RosterAthleteSchema).length(22),
  frames: z.array(TrajectoryFrameSchema).min(3).max(45)
}).strict().superRefine((document, ctx) => validateDocumentSemantics(document, ctx, true));
export type MultiClipTrajectoryGold = z.infer<typeof MultiClipTrajectoryGoldSchema>;

export const MultiClipTrajectoryDraftSchema = z.object({
  version: z.literal(TRAJECTORY_MULTICLIP_DRAFT_VERSION),
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal(TRAJECTORY_PURPOSE),
  automaticTacticalApproval: z.literal(false),
  provenance: z.literal('HUMAN_COACH_TRAJECTORY_ANNOTATION'),
  datasetContext: MultiClipDatasetContextSchema,
  snapId: z.string().min(1).max(120),
  evidenceVersion: z.number().int().min(1),
  analysisRunId: z.string().min(1).max(160),
  sourceVideoSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  sourceManifestSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  sourceClipAnchorSha256: z.string().regex(/^[0-9a-f]{64}$/i),
  reviewerId: z.string().max(120),
  frameCount: z.number().int().min(3).max(45),
  roster: z.array(RosterAthleteSchema).length(22),
  frames: z.array(TrajectoryDraftFrameSchema).min(3).max(45)
}).strict().superRefine((document, ctx) => validateDocumentSemantics(document, ctx, false));
export type MultiClipTrajectoryDraft = z.infer<typeof MultiClipTrajectoryDraftSchema>;

export const TrajectoryDraftSchema = z.object({
  version: z.literal(TRAJECTORY_DRAFT_VERSION),
  ...documentFields,
  frames: z.array(TrajectoryDraftFrameSchema).min(3).max(45)
}).strict().superRefine((document, ctx) => validateDocumentSemantics(document, ctx, false));
export type TrajectoryDraft = z.infer<typeof TrajectoryDraftSchema>;

export function parseTrajectoryGold(raw: unknown): TrajectoryGold {
  return TrajectoryGoldSchema.parse(raw);
}

export function parseMultiClipTrajectoryGold(raw: unknown): MultiClipTrajectoryGold {
  return MultiClipTrajectoryGoldSchema.parse(raw);
}

export const AnyTrajectoryGoldSchema = z.union([
  TrajectoryGoldSchema,
  MultiClipTrajectoryGoldSchema
]);
export type AnyTrajectoryGold = z.infer<typeof AnyTrajectoryGoldSchema>;

export function parseAnyTrajectoryGold(raw: unknown): AnyTrajectoryGold {
  return AnyTrajectoryGoldSchema.parse(raw);
}

export function parseTrajectoryDraft(raw: unknown): TrajectoryDraft {
  return TrajectoryDraftSchema.parse(raw);
}

export function parseMultiClipTrajectoryDraft(raw: unknown): MultiClipTrajectoryDraft {
  return MultiClipTrajectoryDraftSchema.parse(raw);
}

export function trajectoryIoU(
  reference: AthleteTrajectoryRecord,
  prediction: AthleteTrajectoryRecord
): number | null {
  if (
    reference.presence !== 'PRESENT' || prediction.presence !== 'PRESENT' ||
    reference.annotationType !== 'BOUNDING_BOX' || prediction.annotationType !== 'BOUNDING_BOX' ||
    !reference.box || !prediction.box
  ) {
    return null;
  }
  const left = Math.max(reference.box.x, prediction.box.x);
  const top = Math.max(reference.box.y, prediction.box.y);
  const right = Math.min(reference.box.x + reference.box.width, prediction.box.x + prediction.box.width);
  const bottom = Math.min(reference.box.y + reference.box.height, prediction.box.y + prediction.box.height);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = reference.box.width * reference.box.height +
    prediction.box.width * prediction.box.height - intersection;
  return union > 0 ? intersection / union : null;
}
