/**
 * VQC P7-G10.39 — additive, evidence-first scouting vocabulary.
 * No image inference, real clips, GOLD/HOLDOUT or playbook-specific aliases.
 * Preserve spatial geometry separately from presentation and personnel.
 */
import {
 composeOffensiveFormation,
 type FormationCompositionInput,
 type OffensiveSurface
} from './formationCompositorP7G10';

export type ScoutGeometryNameP7G1039=
 'TRIPS'|'DOUBLES_2X2'|'QUADS'|'EMPTY'|'TWO_BY_ONE'|
 'ONE_BY_ONE'|'THREE_BY_TWO'|'FIVE_BY_ZERO'|'OTHER'|'UNKNOWN';
export type ScoutStrengthSideP7G1039='OFFENSE_LEFT'|'OFFENSE_RIGHT'|'BALANCED'|'UNKNOWN';
export type ScoutSurfaceModifierP7G1039=
 'DOUBLE_TIGHT'|'SINGLE_ATTACHED'|'NO_ATTACHED'|
 'LEFT_BUNCH'|'RIGHT_BUNCH'|'LEFT_STACK'|'RIGHT_STACK'|
 'LEFT_CONDENSED'|'RIGHT_CONDENSED'|'LEFT_NASTY'|'RIGHT_NASTY'|
 'LEFT_WING'|'RIGHT_WING';
export type ScoutFormationBreakdownP7G1039={
 contract:'VQC-P7G10.39-COMPOSITIONAL-FORMATION-01';
 status:'SUPPORTED_GEOMETRY_ONLY'|'PARTIAL'|'CONTESTED'|'UNKNOWN';
 geometryFamily:ScoutGeometryNameP7G1039;
 distribution:string;
 strengthSide:ScoutStrengthSideP7G1039;
 backfield:string;
 eligibleAccounting:'COMPLETE_FIVE'|'INCOMPLETE'|'CONFLICT'|'UNKNOWN';
 modifiers:ScoutSurfaceModifierP7G1039[];
 formationNameByPlaybook:'UNKNOWN';
 personnelCodeVerified:false;
 motionVerified:false;
 coverageVerified:false;
 issues:string[];
};
const count=(v:number|null):v is number=>
 typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=5;
function observed(surface:OffensiveSurface):boolean{
 return surface.certainty==='OBSERVED'&&Array.isArray(surface.evidenceFrameIndices)&&
  surface.evidenceFrameIndices.length>0&&
  surface.evidenceFrameIndices.every(i=>Number.isSafeInteger(i)&&i>=0);
}
function sideMods(surface:OffensiveSurface,side:'LEFT'|'RIGHT'):ScoutSurfaceModifierP7G1039[]{
 if(!observed(surface))return [];
 const results:ScoutSurfaceModifierP7G1039[]=[];
 if(surface.grouping==='BUNCH'&&count(surface.receivingThreats)&&surface.receivingThreats>=3)
  results.push((side+'_BUNCH') as ScoutSurfaceModifierP7G1039);
 if(surface.grouping==='STACK'&&count(surface.receivingThreats)&&surface.receivingThreats>=2)
  results.push((side+'_STACK') as ScoutSurfaceModifierP7G1039);
 if(surface.spacing==='CONDENSED')
  results.push((side+'_CONDENSED') as ScoutSurfaceModifierP7G1039);
 if(surface.spacing==='NASTY')
  results.push((side+'_NASTY') as ScoutSurfaceModifierP7G1039);
 if(count(surface.wingThreats)&&surface.wingThreats>0)
  results.push((side+'_WING') as ScoutSurfaceModifierP7G1039);
 return results;
}

/** Works with every 0x0..5x5 numeric combination; it only promotes a
 * scouting label when compatible with the five-eligible accounting rule.
 * An unknown offense direction cannot yield a trusted offense-relative side.
 */
export function describeScoutFormationP7G1039(
 input:FormationCompositionInput
):ScoutFormationBreakdownP7G1039{
 const result=composeOffensiveFormation(input);
 const {observed:o}=input;
 const l=o.eligibleLeft,r=o.eligibleRight,b=o.backfieldEligibleCount;
 const sidesKnown=count(l)&&count(r);
 const sum=sidesKnown?l+r:null;
 const accounting:ScoutFormationBreakdownP7G1039['eligibleAccounting']=
   !sidesKnown?'UNKNOWN':sum!>5?'CONFLICT':
   b===null?'INCOMPLETE':
   !count(b)||sum!+b>5?'CONFLICT':
   sum!+b===5?'COMPLETE_FIVE':'INCOMPLETE';
 let family:ScoutGeometryNameP7G1039='UNKNOWN';
 if(sidesKnown){
  // EMPTY describes the backfield, not receiving-side distribution.
  // A 4x1 EMPTY is simultaneously QUADS, and a 3x2 EMPTY is 3X2.
  if((l===3&&r===1)||(l===1&&r===3))family='TRIPS';
  else if(l===2&&r===2)family='DOUBLES_2X2';
  else if((l===4&&r<=1)||(r===4&&l<=1))family='QUADS';
  else if((l===3&&r===2)||(l===2&&r===3))family='THREE_BY_TWO';
  else if((l===5&&r===0)||(l===0&&r===5))family='FIVE_BY_ZERO';
  else if((l===2&&r===1)||(l===1&&r===2))family='TWO_BY_ONE';
  else if(l===1&&r===1)family='ONE_BY_ONE';
  else family='OTHER';
 }
 const issues=[...new Set(result.issues)];
 if(accounting==='INCOMPLETE')issues.push('FIVE_ELIGIBLE_CENSUS_INCOMPLETE');
 if(accounting==='UNKNOWN')issues.push('ELIGIBLE_CENSUS_NOT_OBSERVABLE');
 // Older ontology exposes a warning containing the word CONFLICT even
 // when five-eligible accounting is merely incomplete (not contradicted).
 // Preserve independent structural contradictions without overstating them.
 const trueStructuralConflict=result.issues.some(issue=>
   issue!=='FIVE_ELIGIBLE_ACCOUNTING_INCOMPLETE_OR_CONFLICT'&&
   issue!=='OFFENSE_DIRECTION_UNRESOLVED'&&
   (issue.includes('MISMATCH')||issue.includes('CONFLICT')||
    issue.includes('INVALID')||issue.includes('EXCEEDS')||
    issue.includes('WITHOUT_FRAMES')||issue.includes('NEEDS_THREE')||
    issue.includes('NEEDS_TWO')||
    issue==='MORE_THAN_FIVE_FORMATION_THREATS'));
 const conflicts=accounting==='CONFLICT'||trueStructuralConflict;
 if(accounting==='CONFLICT')issues.push('FIVE_ELIGIBLE_CENSUS_CONFLICT');
 const hasDirection=o.direction!=='UNKNOWN';
 const strength:ScoutStrengthSideP7G1039=
  !hasDirection||!sidesKnown?'UNKNOWN':
  l>r?'OFFENSE_LEFT':r>l?'OFFENSE_RIGHT':'BALANCED';
 const modifiers:ScoutSurfaceModifierP7G1039[]=[];
 // Attached surfaces are geometric, not guaranteed TE personnel labels.
 if(observed(input.left)&&observed(input.right)&&
    input.left.attachedTE!==null&&input.right.attachedTE!==null&&
    result.surfaceProfile!=='UNKNOWN')
   modifiers.push(result.surfaceProfile);
 modifiers.push(...sideMods(input.left,'LEFT'),...sideMods(input.right,'RIGHT'));
 return {
  contract:'VQC-P7G10.39-COMPOSITIONAL-FORMATION-01',
  status:!sidesKnown?'UNKNOWN':conflicts?'CONTESTED':
   accounting!=='COMPLETE_FIVE'||!hasDirection||
   result.status!=='CONSISTENT'?'PARTIAL':'SUPPORTED_GEOMETRY_ONLY',
  geometryFamily:family,
  distribution:sidesKnown?`${l}X${r}`:'UNKNOWN',
  strengthSide:strength,
  backfield:input.backfield,
  eligibleAccounting:accounting,
  modifiers:[...new Set(modifiers)],
  formationNameByPlaybook:'UNKNOWN',
  personnelCodeVerified:false,
  motionVerified:false,
  coverageVerified:false,
  issues
 };
}
