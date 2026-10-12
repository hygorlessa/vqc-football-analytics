import { z } from 'zod';
import type { FilmAngle } from '../types/football';

/** Coach-declared clip-level context. Never treat it as visual model evidence. */
export const JerseyColorSchema=z.enum([
 'WHITE','BLACK','RED','BLUE','NAVY','GREEN','YELLOW','ORANGE','PURPLE','GRAY','MAROON','OTHER','UNKNOWN'
]);
export const CameraAngleSchema=z.enum(['WIDE','ENDZONE','ALL-22','TV']);
export const FilmIngestContextSchema=z.object({
  cameraAngle:CameraAngleSchema,
  offenseJerseyColor:JerseyColorSchema,
  defenseJerseyColor:JerseyColorSchema,
  source:z.literal('COACH_PREUPLOAD')
}).strict().refine(
  ctx=>ctx.offenseJerseyColor==='UNKNOWN'||ctx.defenseJerseyColor==='UNKNOWN'||
    ctx.offenseJerseyColor==='OTHER'||ctx.defenseJerseyColor==='OTHER'||
    ctx.offenseJerseyColor!==ctx.defenseJerseyColor,
  {message:'Offense and defense colors cannot be identical unless explicitly unknown/other.'}
);
export type FilmIngestContext=z.infer<typeof FilmIngestContextSchema>;
export const CAMERA_ANGLE_FILM_MAP:Record<FilmIngestContext['cameraAngle'],FilmAngle>={
 WIDE:'SIDELINE',ENDZONE:'ENDZONE','ALL-22':'ALL-22 / SIDELINE',TV:'BROADCAST'
};
export function filmIngestHint(context:FilmIngestContext|undefined):string {
 if(!context)return 'PRE-UPLOAD FILM METADATA: UNKNOWN (legacy clip). Identify teams and camera view only from the actual visual evidence.';
 const parsed=FilmIngestContextSchema.safeParse(context);
 if(!parsed.success)return 'PRE-UPLOAD FILM METADATA: INVALID. Ignore these fields and determine team roles from the actual video.';
 const c=parsed.data;
 return `COACH-DECLARED PRE-UPLOAD HINT (unverified; do NOT treat as video evidence):
Camera angle: ${c.cameraAngle}. Offense jerseys: ${c.offenseJerseyColor}. Defense jerseys: ${c.defenseJerseyColor}.
Use these uniform colors to help distinguish the offensive/defensive units, center/QB/backfield and direction of attack. Validate the colors and unit identities against the actual frames; if contradicted or uncertain, state the conflict and return UNKNOWN for unsupported assignments. Do not confuse color with team identity or use clothing colors alone to infer scheme, personnel, coverage or player assignments. Camera angle tells you what may be visible, not which football concepts must be present.`;
}
