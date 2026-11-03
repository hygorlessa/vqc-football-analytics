import {z} from 'zod';
import type {ExtractedFrameRecord,RawObservation} from '../types/football';

/** Motion has temporal meaning. DIFFERENT formation labels are not displacement evidence.
 * Coordinates/identity declared by the AI are claims, not independently tracked pixels.
 * This gate certifies citation integrity only; it never establishes ground truth motion.
 */
export const MotionEvidenceSchema=z.object({
  verdict:z.enum(['OBSERVED','NOT_OBSERVED','UNKNOWN']).default('UNKNOWN'),
  motionType:z.string().max(60).default('UNKNOWN'),
  playerMarker:z.string().max(120).default(''),
  startFrameIndex:z.number().int().min(0).max(100).nullable().default(null),
  endFrameIndex:z.number().int().min(0).max(100).nullable().default(null),
  startX:z.number().min(0).max(1).nullable().default(null),
  startY:z.number().min(0).max(1).nullable().default(null),
  endX:z.number().min(0).max(1).nullable().default(null),
  endY:z.number().min(0).max(1).nullable().default(null),
  rationale:z.string().max(700).default('')
}).strict();
export type MotionEvidence=z.infer<typeof MotionEvidenceSchema>;
export type MotionEvidenceStatus='PROVISIONAL_CITED'|'NO_CITED_MOTION'|'INSUFFICIENT'|'CONTRADICTORY';
export interface TemporalMotionAssessment {
  status:MotionEvidenceStatus;
  frameIndices:number[];
  explanation:string;
  /** Confidence cap for all AI motion claims, never coach ground truth. */
  normalizedMotion:'UNKNOWN';
  explicitChangeAllowed:false;
}
const unknown=(status:MotionEvidenceStatus,explanation:string,indices:number[]=[]):TemporalMotionAssessment=>({
  status,explanation,frameIndices:indices,normalizedMotion:'UNKNOWN',explicitChangeAllowed:false
});
export function validateMotionEvidence(
 raw:MotionEvidence|undefined,
 frames:readonly ExtractedFrameRecord[]|undefined,
 snapMomentSeconds:number
):TemporalMotionAssessment{
  if(!raw || raw.verdict==='UNKNOWN')
    return unknown('INSUFFICIENT','No structured, temporally grounded movement claim.');
  if(raw.verdict==='NOT_OBSERVED')
    return unknown('NO_CITED_MOTION','No movement asserted by agent, but missing movement is not provable from sparse frames.');
  const first=frames?.find(f=>f.index===raw.startFrameIndex);
  const last=frames?.find(f=>f.index===raw.endFrameIndex);
  if(!first||!last||first.index===last.index ||
    !Number.isFinite(first.timestampSeconds)||!Number.isFinite(last.timestampSeconds) ||
    first.phase!=='PRE-SNAP'||last.phase!=='PRE-SNAP'||
    first.timestampSeconds>=snapMomentSeconds || last.timestampSeconds>=snapMomentSeconds||
    last.timestampSeconds-first.timestampSeconds<0.1 ||
    (raw.playerMarker||'').trim().length<2)
    return unknown('INSUFFICIENT','Two chronological pre-snap frames and a stable player identifier are required.');
  const a=[raw.startX,raw.startY,raw.endX,raw.endY];
  if(a.some(n=>typeof n!=='number'||!Number.isFinite(n)))
    return unknown('INSUFFICIENT','Position coordinates are required on both cited frames.');
  const distance=Math.hypot(raw.endX!-raw.startX!,raw.endY!-raw.startY!);
  if(distance<0.035)
    return unknown('CONTRADICTORY','The alleged displacement is below the minimum screen-space change in cited coordinates.',[first.index,last.index]);
  return unknown('PROVISIONAL_CITED',
    'Two chronological pre-snap frames and a plausible claimed trajectory are cited. Coordinates and identity are AI claims, not independently verified pixel tracks; human review still required.',
    [first.index,last.index]);
}
/** Preserve independent geometry while removing unverified narrative from ancillary AI notes. */
export function removeUnsupportedTemporalNotes(notes:readonly string[]):{notes:string[];removed:number}{
 const retained=notes.filter(note=>!hasPositiveTemporalClaim(note));
 return {notes:retained,removed:notes.length-retained.length};
}
export const MOTION_CLAIM_LANGUAGE=/(?:\b(?:pre[ -]?snap )?motion\b|\b(?:shift|shifts|shifted|shifting)\b|\b(?:moving|moved|movement|motioned)\b|\b(?:transit(?:ion|ioned)|changes? (?:from|to)|goes? from)\b)/i;
export function hasPositiveTemporalClaim(text:string):boolean{
  if(!MOTION_CLAIM_LANGUAGE.test(text))return false;
  if(/\b(?:no|without|absence of|not observed|not visible|unverified|unknown|insufficient evidence(?: of| for)?|cannot confirm)\s+(?:pre[ -]?snap\s+)?(?:motion|movement|shift|transition)\b/i.test(text))
    return false;
  return true;
}
export function cleanUnsupportedMotionObservations<T extends Pick<RawObservation,'observationType'|'observedFact'|'confidence'|'evidenceFrameIndices'>>(
 observations:readonly T[],assessment:TemporalMotionAssessment):{observations:T[];removed:number}{
 // Even a self-cited trajectory is not independently verified. Exclude it
 // from the observations that Tactical Analyst and QC consume as evidence.
 // The claimed frame indices remain available in the raw run for coach review.
 let removed=0;
 const filtered=observations.filter(o=>{
  const phase=('phase' in o && typeof o.phase==='string') ? o.phase : '';
  const mentionsPreSnap=/\b(?:pre[ -]?snap|before (?:the )?snap)\b/i.test(o.observedFact);
  const postSnapContext=!mentionsPreSnap && (
    /\b(?:post[ -]?snap|after (?:the )?snap|following (?:the )?snap)\b/i.test(o.observedFact) ||
    /^(?:EARLY POST-SNAP|POST-SNAP DEVELOPMENT|CONCEPT DEVELOPMENT|DECISION \/ THROW|BREAKDOWN POINT|FINISH \/ AFTERMATH)$/.test(phase)
  );
  const hasClaim=!postSnapContext && (
    hasPositiveTemporalClaim(o.observedFact) ||
    (/\b(?:motion|movement|shift|transition)\b/i.test(o.observationType) &&
     !/\b(?:no|none|unknown|not observed)\b/i.test(o.observedFact))
  );
  if(hasClaim){removed++;return false;}
  return true;
 });
 return {observations:filtered,removed};
}
export function suppressUnsupportedQcMotionNarrative(params:{
 comment:string;concerns:string[];motionEvidence:MotionEvidence|undefined;
 frames:readonly ExtractedFrameRecord[]|undefined;snapMomentSeconds:number;
}):{comment:string;concerns:string[];flagged:boolean;assessment:TemporalMotionAssessment}{
 const assessment=validateMotionEvidence(params.motionEvidence,params.frames,params.snapMomentSeconds);
 const suspicious=hasPositiveTemporalClaim(params.comment)||params.concerns.some(hasPositiveTemporalClaim);
 if(!suspicious)return {...params,flagged:false,assessment};
 // Self-reported tracks are not independent pixel verification: keep human review mandatory.
 return {
  comment:'Temporal explanation withheld: unsupported pre-snap motion or formation transition. Review actual footage. Other independently established formation conflicts remain contested.',
  concerns:[
    ...params.concerns.filter(x=>!hasPositiveTemporalClaim(x)),
    'MOTION_EVIDENCE_UNSUPPORTED: temporal explanation omitted. A geometry disagreement alone cannot prove movement or a change of formation.'
  ],
  flagged:true,assessment
 };
}
