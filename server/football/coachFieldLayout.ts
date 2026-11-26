import { z } from 'zod';
import { buildFieldMapper, type FieldCalibrationInput, type Pt } from '../../shared/fieldCalibration';

/**
 * Coach-marked field layout for one snap, at one extracted frame (normally T=0).
 *
 * Every position is a coach click on the video frame. Nothing is detected or inferred and
 * nothing here is a tactical conclusion (no formation name, no motion): it only records where the
 * coach says each player stands at that frame. The diagram positions are derived by pure geometry.
 */
const Unit = z.number().finite().min(0).max(1);
const PointSchema = z.object({ x: Unit, y: Unit }).strict();

export const CoachFieldPlayerSchema = z
  .object({
    id: z.string().regex(/^[OD]\d{1,2}$/),
    side: z.enum(['OFFENSE', 'DEFENSE']),
    image: PointSchema,
    candidateId: z.string().min(1).max(240).optional()
  })
  .strict();

export const CoachFieldCalibrationSchema = z
  .object({
    imagePoints: z.tuple([PointSchema, PointSchema, PointSchema, PointSchema]),
    lineSpacingYards: z.number().finite().min(5).max(100),
    fieldWidthYards: z.number().finite().min(40).max(60),
    /** Distance between the lateral reference lines clicked (e.g. the two hash rows); omitted = sideline to sideline. */
    rectangleWidthYards: z.number().finite().min(5).max(60).optional(),
    /** Yards between the sideline on the side of points 1 and 4 and the rectangle; omitted = centred. */
    rectangleOffsetYards: z.number().finite().min(0).max(60).optional(),
    attackToward: z.enum(['A', 'B']),
    ball: PointSchema
  })
  .strict();

export const CoachFieldLayoutInputSchema = z
  .object({
    expectedRevision: z.number().int().min(0),
    expectedEvidenceVersion: z.number().int().min(1),
    expectedSnapMomentSeconds: z.number().finite(),
    frameIndex: z.number().int().min(0),
    calibration: CoachFieldCalibrationSchema,
    players: z.array(CoachFieldPlayerSchema).min(1).max(22)
  })
  .strict()
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    const candidates = new Set<string>();
    let offense = 0;
    let defense = 0;
    for (const p of value.players) {
      if (ids.has(p.id)) ctx.addIssue({ code: 'custom', message: 'Marcadores duplicados.' });
      ids.add(p.id);
      if (p.side === 'OFFENSE') offense++;
      else defense++;
      if ((p.side === 'OFFENSE') !== p.id.startsWith('O')) {
        ctx.addIssue({ code: 'custom', message: 'Identificador não corresponde ao lado.' });
      }
      if (p.candidateId) {
        if (candidates.has(p.candidateId)) ctx.addIssue({code:'custom',message:'O mesmo candidato foi vinculado a mais de uma marcação.'});
        candidates.add(p.candidateId);
        if ((p.side==='OFFENSE') !== p.candidateId.includes(':O:')) ctx.addIssue({code:'custom',message:'O candidato não corresponde ao lado marcado.'});
      }
    }
    if (offense > 11 || defense > 11) ctx.addIssue({ code: 'custom', message: 'No máximo 11 jogadores por lado.' });
    const mapper = buildFieldMapper(value.calibration as FieldCalibrationInput);
    if (!mapper.ok) ctx.addIssue({ code: 'custom', message: mapper.reason });
  });

export type CoachFieldLayoutInput = z.infer<typeof CoachFieldLayoutInputSchema>;

/** What is stored on the SnapMaster document. */
export interface CoachFieldLayout {
  version: 1;
  source: 'COACH_MANUAL';
  frameIndex: number;
  evidenceVersion: number;
  snapMomentSeconds: number;
  calibration: CoachFieldLayoutInput['calibration'];
  players: CoachFieldLayoutInput['players'];
  editedBy: string;
  editedAt: string;
}

/** A stored layout only describes the evidence it was marked on; stale layouts must not be drawn. */
export function isLayoutCurrent(
  layout: CoachFieldLayout | null | undefined,
  snap: { evidenceVersion?: number; snapMomentSeconds: number }
): layout is CoachFieldLayout {
  return Boolean(
    layout &&
      layout.evidenceVersion === (snap.evidenceVersion ?? 1) &&
      Math.abs(layout.snapMomentSeconds - snap.snapMomentSeconds) <= 0.01
  );
}

export type { Pt };
