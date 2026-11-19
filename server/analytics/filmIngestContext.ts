import { z } from 'zod';
import type { FilmAngle } from '../types/football';

/**
 * Coach-declared camera metadata is an OPTIONAL hint, NEVER machine evidence.
 * WIDE remains for legacy footage; All-22 means a genuinely wide coaches view
 * with all 22 players visible, not simply any camera on the sideline.
 */
export const CameraAngleSchema=z.enum([
  'WIDE','SIDELINE','ENDZONE','ALL-22','DRONE','TV','HANDHELD','OTHER','UNKNOWN'
]);
export const JerseyColorSchema=z.enum([
  'WHITE','BLACK','RED','BLUE','NAVY','GREEN','YELLOW','ORANGE',
  'PURPLE','GRAY','MAROON','OTHER','UNKNOWN'
]);
/** Where the offense moves on the screen, as the coach sees it: UP/DOWN (yard lines run left-right) or LEFT/RIGHT (they run up-down). */
export const OffenseDirectionSchema=z.enum(['UP','DOWN','LEFT','RIGHT','UNKNOWN']);
export const FilmIngestContextSchema=z.object({
  cameraAngle:CameraAngleSchema,
  offenseJerseyColor:JerseyColorSchema,
  defenseJerseyColor:JerseyColorSchema,
  /** Coach fact, optional: with it the server never has to guess which way the offense faces. */
  offenseDirection:OffenseDirectionSchema.optional(),
  source:z.enum(['COACH_PREUPLOAD','COACH_EDIT'])
}).strict().refine(
  ctx=>ctx.offenseJerseyColor==='UNKNOWN'||ctx.defenseJerseyColor==='UNKNOWN'||
    ctx.offenseJerseyColor==='OTHER'||ctx.defenseJerseyColor==='OTHER'||
    ctx.offenseJerseyColor!==ctx.defenseJerseyColor,
  {message:'Offense and defense colors cannot be identical unless explicitly unknown/other.'}
);
export type FilmIngestContext=z.infer<typeof FilmIngestContextSchema>;
export type CoachFilmUploadSelection={
  cameraAngle?:FilmIngestContext['cameraAngle']|'';
  offenseJerseyColor?:FilmIngestContext['offenseJerseyColor']|'';
  defenseJerseyColor?:FilmIngestContext['defenseJerseyColor']|'';
};

/** Empty selections mean no context at all: uploads/AI MUST still proceed. */
export function buildOptionalCoachFilmIngestContext(
  selection:CoachFilmUploadSelection
):FilmIngestContext|undefined{
  const angle=selection.cameraAngle||'';
  const offense=selection.offenseJerseyColor||'';
  const defense=selection.defenseJerseyColor||'';
  if(!angle&&!offense&&!defense)return undefined;
  return FilmIngestContextSchema.parse({
    cameraAngle:angle||'UNKNOWN',
    offenseJerseyColor:offense||'UNKNOWN',
    defenseJerseyColor:defense||'UNKNOWN',
    source:'COACH_PREUPLOAD'
  });
}

/** The coach's direction for the offense, or undefined when none was given (UNKNOWN counts as none). */
export function coachFacingFromContext(context:FilmIngestContext|undefined):'UP'|'DOWN'|'LEFT'|'RIGHT'|undefined{
  const d=context?.offenseDirection;
  return d&&d!=='UNKNOWN'?d:undefined;
}

/** The context with the coach's offense direction set; a snap without any context gets an empty one (colors and camera UNKNOWN). */
export function withOffenseDirection(
  context:FilmIngestContext|undefined,direction:z.infer<typeof OffenseDirectionSchema>
):FilmIngestContext{
  return FilmIngestContextSchema.parse({
    cameraAngle:context?.cameraAngle??'UNKNOWN',
    offenseJerseyColor:context?.offenseJerseyColor??'UNKNOWN',
    defenseJerseyColor:context?.defenseJerseyColor??'UNKNOWN',
    ...(direction==='UNKNOWN'?{}:{offenseDirection:direction}),
    source:context?.source??'COACH_EDIT'
  });
}

const DIRECTION_HINT:Record<'UP'|'DOWN'|'LEFT'|'RIGHT',string>={
  UP:'The offense moves toward the TOP of the screen, so the DEFENSE stands ABOVE the offensive line and the line runs left-right: use SCREEN_LEFT / SCREEN_RIGHT for positions along the line and defenseOnScreen ABOVE.',
  DOWN:'The offense moves toward the BOTTOM of the screen, so the DEFENSE stands BELOW the offensive line and the line runs left-right: use SCREEN_LEFT / SCREEN_RIGHT for positions along the line and defenseOnScreen BELOW.',
  LEFT:'The offense moves toward the LEFT of the screen, so the DEFENSE stands LEFT of the offensive line and the line runs up-down: use SCREEN_TOP / SCREEN_BOTTOM for positions along the line and defenseOnScreen LEFT.',
  RIGHT:'The offense moves toward the RIGHT of the screen, so the DEFENSE stands RIGHT of the offensive line and the line runs up-down: use SCREEN_TOP / SCREEN_BOTTOM for positions along the line and defenseOnScreen RIGHT.'
};

/** Existing clip->snap mapping. This is a COACH hint, not a visual verdict. */
export const CAMERA_ANGLE_FILM_MAP:Record<FilmIngestContext['cameraAngle'],FilmAngle>={
  WIDE:'SIDELINE',SIDELINE:'SIDELINE',ENDZONE:'ENDZONE',
  'ALL-22':'ALL-22 / SIDELINE',DRONE:'DRONE',TV:'BROADCAST',
  HANDHELD:'UNKNOWN',OTHER:'UNKNOWN',UNKNOWN:'UNKNOWN'
};

/**
 * Fixed camera-aware football curriculum. Do not put user text/filename into
 * instructions. Every item is a visibility prior conditional on actual video.
 */
export const CAMERA_VIEW_GUIDANCE:Readonly<Record<
  FilmIngestContext['cameraAngle'],{label:string;priorities:string;blindSpots:string}
>>=Object.freeze({
  'ALL-22':{
    label:'High wide coaches view (All-22)',
    priorities:'If all 22 are actually in frame, check eligible spacing, offensive/defensive structure, safeties, motion, post-snap rotations and route distributions through time.',
    blindSpots:'Wide player pixels can be too small for jersey numbers, hand placement, eye direction and exact individual assignment. Never assume all 22 are visible just from this tag.'
  },
  ENDZONE:{
    label:'End-zone axial view, from either end of the field',
    priorities:'Check center/ball reference, offensive and defensive line splits, alignments, defensive gaps, rush lanes, protections, and backfield depth if visible.',
    blindSpots:'Depth compression and downfield cropping often hide wide receivers, secondary and coverage rotations. Never claim a specific shell or coverage from missing safeties.'
  },
  DRONE:{
    label:'Aerial drone or overhead elevated view',
    priorities:'Check top-down geometry, spacing, alignments, pursuit lanes, pre-snap movement and field landmarks only when video resolves the ball and player locations.',
    blindSpots:'Altitude, parallax, perspective, moving camera and small player images can hide ball possession, jerseys, leverage and individual identity. Screen left/right is NOT offense-left/right.'
  },
  WIDE:{
    label:'Wide sideline recording, not necessarily genuine All-22',
    priorities:'Check alignment, visible eligible threats, safety depth, movement, routes and pursuit over successive real frames.',
    blindSpots:'Near-side players can occlude the box, zoom may crop the backside, and a high/wide label is not proof all 22 are visible.'
  },
  SIDELINE:{
    label:'Sideline/press-box conventional coaching angle',
    priorities:'Check pre-snap distribution, downfield route development, depth of defensive backs and pursuit if in frame.',
    blindSpots:'Line-of-scrimmage gap details and backside coverage may be occluded; use UNKNOWN when the camera crops the relevant player.'
  },
  TV:{
    label:'Broadcast camera with potential cuts and graphic overlays',
    priorities:'Use identifiable pre-snap moments, ball/QB orientation and visible play sequence; mark camera cuts as discontinuities.',
    blindSpots:'Broadcast follows the ball, uses zoom and replays, and frequently crops the secondary or backside receivers. Never assume one shot shows the complete formation.'
  },
  HANDHELD:{
    label:'Mobile sideline, bleacher or handheld camera',
    priorities:'Assess image stability, moving framing, snap timing and line-of-scrimmage landmarks before making a structural claim.',
    blindSpots:'Low elevation, handheld shake, sideline occlusion and uneven zoom can conceal players and distort alignment geometry.'
  },
  OTHER:{
    label:'Other or mixed camera perspective',
    priorities:'Determine what each actual frame reliably shows before any player, formation, coverage or motion classification.',
    blindSpots:'No standard field-of-view guarantee; avoid extrapolating off-screen players.'
  },
  UNKNOWN:{
    label:'Camera angle not provided',
    priorities:'Infer view only when supported by the images; determine offense orientation from field/ball/QB context, not from filename.',
    blindSpots:'Unknown framing and completeness; do not penalize the upload or skip analysis merely because camera metadata is missing.'
  }
});

export function filmIngestHint(context:FilmIngestContext|undefined):string{
  if(!context)return 'PRE-UPLOAD FILM METADATA: UNKNOWN (camera and jerseys optional). Analyze actual frames; apply view-dependent visibility and orientation limits. If players or depth are not visible, use UNKNOWN rather than guess.';
  const parsed=FilmIngestContextSchema.safeParse(context);
  if(!parsed.success)return 'PRE-UPLOAD FILM METADATA: INVALID. Ignore untrusted fields; analyze only actual video evidence.';
  const c=parsed.data,guide=CAMERA_VIEW_GUIDANCE[c.cameraAngle];
  const direction=coachFacingFromContext(c);
  const directionLine=direction
    ?`COACH-DECLARED OFFENSE DIRECTION (the coach's fact for this clip, take it as given): ${DIRECTION_HINT[direction]} Describe every position on that axis.\n`
    :'';
  return `${directionLine}COACH-DECLARED PRE-UPLOAD HINT (unverified; do NOT treat as video evidence):
Camera angle: ${c.cameraAngle} (${guide.label}). Offense jerseys: ${c.offenseJerseyColor}. Defense jerseys: ${c.defenseJerseyColor}.
CAMERA-AWARE PLAYER READING PRIORITY: ${guide.priorities}
CAMERA/IDENTITY LIMITATIONS: ${guide.blindSpots}
Independently check the actual view, frames, snap moment, ball/center/QB, player count and offense-facing direction. Distinguish offense-left/right from screen-left/right. Missing camera/jersey metadata NEVER blocks analysis. Do not confuse color with team identity. Verify colors with visible players; clothing alone cannot establish offense, formation, identity, coverage or assignments. A coach-declared camera angle is a fallible prior and does not prove the video contains a player. If the angle contradicts the visible scene, describe that contradiction and abstain (UNKNOWN) on unsupported details. Do not copy any annotation as independent visual truth.`;
}
