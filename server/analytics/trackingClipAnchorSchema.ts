import {z} from 'zod';
import {MultiClipSplitSchema, type MultiClipDataset} from './multiClipTrackingDatasetSchema';

export const TRACKING_CLIP_ANCHOR_VERSION =
  'VQC-7.3.4-TRACKING-CLIP-ANCHOR-01' as const;
export const TRACKING_CLIP_ANCHOR_DRAFT_VERSION =
  'VQC-7.3.4-TRACKING-CLIP-ANCHOR-DRAFT-01' as const;

const Sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
const PointSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1)
}).strict();
const BoxSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  width: z.number().finite().gt(0).max(1),
  height: z.number().finite().gt(0).max(1)
}).strict().refine(box => box.x + box.width <= 1.000001 &&
  box.y + box.height <= 1.000001, {message: 'Anchor box exceeds frame boundaries.'});

const LineageSchema = z.object({
  datasetId: z.string().min(1).max(120),
  videoId: z.string().min(1).max(120),
  clipId: z.string().min(1).max(120),
  correlationGroupId: z.string().min(1).max(160),
  split: MultiClipSplitSchema,
  sourceDatasetRegistrySha256: Sha256Schema,
  snapId: z.string().min(1).max(120),
  evidenceVersion: z.number().int().positive(),
  analysisRunId: z.string().min(1).max(160),
  sourceVideoSha256: Sha256Schema,
  sourceManifestSha256: Sha256Schema,
  sourceFrame0Sha256: Sha256Schema,
  frame0TimestampSeconds: z.number().finite().nonnegative(),
  timestampSemantics: z.literal('FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS'),
  width: z.number().int().positive().max(16384),
  height: z.number().int().positive().max(16384)
}).strict();

const AnchorAthleteBaseSchema = z.object({
  athleteId: z.string().trim().min(1).max(80),
  annotationId: z.string().trim().min(1).max(120),
  observationStatus: z.enum(['OBSERVED', 'UNCERTAIN']),
  box: BoxSchema.nullable(),
  torsoCenter: PointSchema.nullable(),
  pointSemantics: z.literal('TORSO_CENTER').nullable(),
  visibility: z.enum(['CLEAR', 'PARTIAL', 'HEAVILY_OCCLUDED']).nullable(),
  annotationMethod: z.literal('MANUAL_DRAW_AND_CLICK'),
  reviewStatus: z.enum(['DRAFT', 'HUMAN_CONFIRMED']),
  uncertaintyReason: z.string().trim().min(1).max(240).nullable()
}).strict().superRefine((athlete, ctx) => {
  const observed = athlete.observationStatus === 'OBSERVED';
  if (observed !== (athlete.box !== null && athlete.torsoCenter !== null &&
      athlete.pointSemantics === 'TORSO_CENTER' && athlete.visibility !== null)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Observed anchors require exactly one box and TORSO_CENTER point.'});
  }
  if (observed !== (athlete.uncertaintyReason === null)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Only uncertain anchors require an uncertainty reason.'});
  }
  if (!observed && (athlete.box !== null || athlete.torsoCenter !== null ||
      athlete.pointSemantics !== null || athlete.visibility !== null)) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Uncertain anchors cannot contain invented coordinates or visibility.'});
  }
  if (athlete.box && athlete.torsoCenter) {
    const {x, y, width, height} = athlete.box;
    if (athlete.torsoCenter.x < x || athlete.torsoCenter.x > x + width ||
        athlete.torsoCenter.y < y || athlete.torsoCenter.y > y + height) {
      ctx.addIssue({code: z.ZodIssueCode.custom,
        message: 'TORSO_CENTER must remain inside the manually drawn box.'});
    }
  }
});

const DocumentBaseSchema = z.object({
  datasetSplit: z.literal('DEVELOPMENT'),
  purpose: z.literal('HUMAN_FRAME_0_TRACKING_ANCHORS_ONLY'),
  automaticTacticalApproval: z.literal(false),
  canUseInTacticalAnalysis: z.literal(false),
  lineage: LineageSchema,
  reviewerId: z.string().trim().max(120),
  createdAtUtc: z.string().datetime({offset: true}),
  annotatorSha256: Sha256Schema
}).strict();

function addUniqueChecks(athletes: Array<{athleteId: string; annotationId: string}>, ctx: z.RefinementCtx) {
  if (new Set(athletes.map(item => item.athleteId)).size !== athletes.length ||
      new Set(athletes.map(item => item.annotationId)).size !== athletes.length) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'Athlete and annotation IDs must be unique within the frame.'});
  }
}

export const TrackingClipAnchorDraftSchema = DocumentBaseSchema.extend({
  version: z.literal(TRACKING_CLIP_ANCHOR_DRAFT_VERSION),
  completionStatus: z.enum(['INCOMPLETE', 'READY_FOR_FINAL_REVIEW']),
  athletes: z.array(AnchorAthleteBaseSchema).max(22)
}).strict().superRefine((document, ctx) => addUniqueChecks(document.athletes, ctx));

export const TrackingClipAnchorSchema = DocumentBaseSchema.extend({
  version: z.literal(TRACKING_CLIP_ANCHOR_VERSION),
  reviewerId: z.string().trim().min(2).max(120),
  completionStatus: z.literal('HUMAN_CONFIRMED_22_OF_22'),
  athletes: z.array(AnchorAthleteBaseSchema).length(22)
}).strict().superRefine((document, ctx) => {
  addUniqueChecks(document.athletes, ctx);
  if (document.athletes.some(athlete => athlete.observationStatus !== 'OBSERVED' ||
      athlete.reviewStatus !== 'HUMAN_CONFIRMED')) {
    ctx.addIssue({code: z.ZodIssueCode.custom,
      message: 'A complete clip anchor requires 22 observable, individually confirmed athletes.'});
  }
});

export type TrackingClipAnchor = z.infer<typeof TrackingClipAnchorSchema>;
export type TrackingClipAnchorDraft = z.infer<typeof TrackingClipAnchorDraftSchema>;

export function parseTrackingClipAnchor(raw: unknown): TrackingClipAnchor {
  return TrackingClipAnchorSchema.parse(raw);
}

export function parseTrackingClipAnchorForDataset(raw: unknown, dataset: MultiClipDataset,
  sourceDatasetRegistrySha256: string): TrackingClipAnchor {
  const anchor = parseTrackingClipAnchor(raw);
  const clip = dataset.clips.find(item => item.clipId === anchor.lineage.clipId);
  const video = clip && dataset.videos.find(item => item.videoId === clip.videoId);
  if (!clip || !video || anchor.lineage.datasetId !== dataset.datasetId ||
      anchor.lineage.sourceDatasetRegistrySha256 !== sourceDatasetRegistrySha256 ||
      anchor.lineage.videoId !== clip.videoId ||
      anchor.lineage.correlationGroupId !== clip.correlationGroupId ||
      anchor.lineage.split !== clip.split ||
      anchor.lineage.sourceVideoSha256 !== video.sourceVideoSha256 ||
      anchor.lineage.sourceManifestSha256 !== clip.lineage.denseManifestSha256) {
    throw new Error('Clip anchor does not match the frozen dataset lineage.');
  }
  return anchor;
}

export function parseTrackingClipAnchorDraft(raw: unknown): TrackingClipAnchorDraft {
  return TrackingClipAnchorDraftSchema.parse(raw);
}
