/**
 * P7-G10.41 — READ-ONLY scout presentation sidecar.
 *
 * Converts existing current-run Formation Verifier geometry to a cautious
 * fieldwise report. Never writes SnapMaster or classificationEvidence, and
 * never claims coach-reviewed DEVELOPMENT or verified player motion.
 * This projection does NOT operate on raw/original film or private GOLD.
 */
import type {SnapMaster,FormationGeometry} from '../types/football';
import {
  describeScoutFormationP7G1039,
  type ScoutFormationBreakdownP7G1039
} from './formationScoutVocabularyP7G1039';
import type {OffensiveSurface,FormationCompositionInput}
 from './formationCompositorP7G10';

export type ScoutEvidenceFieldP7G1041={
 value:string;
 source:'FORMATION_VERIFIER'|'NOT_ESTABLISHED';
 certainty:'AI_PROVISIONAL'|'UNCONFIRMED';
 evidenceFrameIndices:number[];
 evidenceVersion:number|null;
 analysisRunId:string|null;
};
export type ScoutPresentationP7G1041={
 contract:'VQC-P7G10.41-READ-ONLY-SCOUT-PROVENANCE-01';
 snapId:string;
 state:'CURRENT_AI_GEOMETRY_ONLY'|'NOT_ESTABLISHED';
 fieldEvidence:{
  geometryFamily:ScoutEvidenceFieldP7G1041;
  distribution:ScoutEvidenceFieldP7G1041;
  backfield:ScoutEvidenceFieldP7G1041;
  strengthSide:ScoutEvidenceFieldP7G1041;
  attachedSurface:ScoutEvidenceFieldP7G1041;
  personnel:ScoutEvidenceFieldP7G1041;
  motion:ScoutEvidenceFieldP7G1041;
  coverage:ScoutEvidenceFieldP7G1041;
 };
 explanationCodes:string[];
 inputSource:'SINGLE_CURRENT_AI_VERIFIER'|'NONE';
 coachReviewed:false;
 eligibleForTendencyAggregation:false;
 verifiedGroundTruth:false;
 canOverrideLegacyClassification:false;
};
type EvidenceKey=keyof ScoutPresentationP7G1041['fieldEvidence'];
const keys:readonly EvidenceKey[]=[
 'geometryFamily','distribution','backfield','strengthSide',
 'attachedSurface','personnel','motion','coverage'
];
const safeCount=(n:unknown):n is number=>
 typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=5;
const provisional=(value:string,indices:number[],evidenceVersion:number,analysisRunId:string):ScoutEvidenceFieldP7G1041=>({
 value,source:'FORMATION_VERIFIER',certainty:'AI_PROVISIONAL',
 evidenceFrameIndices:[...indices],evidenceVersion,analysisRunId
});
const unknown=():ScoutEvidenceFieldP7G1041=>({
 value:'UNKNOWN',source:'NOT_ESTABLISHED',certainty:'UNCONFIRMED',
 evidenceFrameIndices:[],evidenceVersion:null,analysisRunId:null
});
function withheld(snapId:string,why:string):ScoutPresentationP7G1041{
 return {
  contract:'VQC-P7G10.41-READ-ONLY-SCOUT-PROVENANCE-01',
  snapId,state:'NOT_ESTABLISHED',inputSource:'NONE',
  fieldEvidence:Object.fromEntries(keys.map(k=>[k,unknown()])) as ScoutPresentationP7G1041['fieldEvidence'],
  explanationCodes:[why],coachReviewed:false,
  eligibleForTendencyAggregation:false,verifiedGroundTruth:false,
  canOverrideLegacyClassification:false
 };
}
function side(threats:number,attached:number|null,detached:number|null,
  frames:readonly number[]):OffensiveSurface{
 return {
  receivingThreats:threats,
  attachedTE:attached,detachedThreats:detached,wingThreats:null,
  grouping:'UNKNOWN',spacing:'UNKNOWN',
  // AI observations are never upgraded to human OBSERVED surfaces.
  certainty:'PARTIAL',evidenceFrameIndices:[...frames]
 };
}
function safeGeometry(g:FormationGeometry):boolean{
 return g.classificationMoment==='AT_SNAP'&&
  safeCount(g.eligibleLeft)&&safeCount(g.eligibleRight)&&
  (g.backfieldEligibleCount===null||safeCount(g.backfieldEligibleCount))&&
  (g.attachedEligibleLeft===null||safeCount(g.attachedEligibleLeft))&&
  (g.attachedEligibleRight===null||safeCount(g.attachedEligibleRight))&&
  (g.detachedEligibleLeft===null||safeCount(g.detachedEligibleLeft))&&
  (g.detachedEligibleRight===null||safeCount(g.detachedEligibleRight))&&
  g.atSnapDistribution===`${g.eligibleLeft}X${g.eligibleRight}`&&
  Array.isArray(g.evidenceFrameIndices)&&
  g.evidenceFrameIndices.length>0&&g.evidenceFrameIndices.length<=12&&
  new Set(g.evidenceFrameIndices).size===g.evidenceFrameIndices.length&&
  g.evidenceFrameIndices.every(i=>Number.isInteger(i)&&i>=0);
}
/**
 * Only already loaded, authorized snap metadata is used; never requests
 * media or coach benchmark files. A past-run/stale or contested verifier,
 * unconfirmed snap, or ungrounded frame index returns UNKNOWN for all axes.
 */
export function projectScoutPresentationP7G1041(snap:SnapMaster):ScoutPresentationP7G1041{
 const snapId=typeof snap?.snapId==='string'?snap.snapId:'UNKNOWN';
 if(!snap||snap.segmentationStatus!=='COACH_CONFIRMED'||
    !Number.isFinite(snap.snapMomentSeconds))
  return withheld(snapId,'SNAP_NOT_COACH_CONFIRMED');
 const verifier=snap.formationVerification,geometry=snap.formationGeometry;
 const version=snap.evidenceVersion??1;
 const run=snap.currentAnalysisRunId;
 if(!verifier||!geometry||!run||
    !Number.isSafeInteger(version)||version<1||
    (verifier.status!=='VERIFIED'&&verifier.status!=='CORRECTED')||
    verifier.analysisRunId!==run||
    verifier.evidenceVersion!==version||
    JSON.stringify(verifier.geometry)!==JSON.stringify(geometry))
  return withheld(snapId,'CURRENT_VERIFIER_LINEAGE_NOT_ESTABLISHED');
 if(!safeGeometry(geometry))
  return withheld(snapId,'GEOMETRY_CENSUS_INVALID_OR_UNSUPPORTED');
 const valid=new Map<number,{phase:string;version:number;time:number}>();
 const duplicates=new Set<number>();
 for(const f of snap.extractedFrames??[]){
  if(f.evidenceVersion!==undefined&&f.evidenceVersion!==version)continue;
  if(f.phase!=='SNAP'&&f.phase!=='PRE-SNAP')continue;
  if(!Number.isFinite(f.timestampSeconds)||f.timestampSeconds>snap.snapMomentSeconds+0.125)continue;
  if(valid.has(f.index))duplicates.add(f.index);
  else valid.set(f.index,{
   phase:f.phase,version,time:f.timestampSeconds
  });
 }
 const indices=geometry.evidenceFrameIndices;
 if(indices.some(i=>!valid.has(i)||duplicates.has(i))||
    !indices.some(i=>valid.get(i)?.phase==='SNAP'))
  return withheld(snapId,'PRE_SNAP_SNAP_FRAME_EVIDENCE_MISSING');
 const input:FormationCompositionInput={
  observed:{
   // Offense-relative orientation is NEVER inferred from image/screen
   // coordinates or claimed tripsSide. A trusted field axis is absent.
   direction:'UNKNOWN',
   eligibleLeft:geometry.eligibleLeft,
   eligibleRight:geometry.eligibleRight,
   backfieldEligibleCount:geometry.backfieldEligibleCount,
   emptyBackfield:geometry.emptyBackfield,
   reportedDistribution:geometry.atSnapDistribution,
   filmEvidenceId:null
  },
  left:side(geometry.eligibleLeft!,geometry.attachedEligibleLeft,
    geometry.detachedEligibleLeft,indices),
  right:side(geometry.eligibleRight!,geometry.attachedEligibleRight,
    geometry.detachedEligibleRight,indices),
  backfield:geometry.emptyBackfield===true?'EMPTY':'UNKNOWN',
  personnel:null
 };
 const composed:ScoutFormationBreakdownP7G1039=describeScoutFormationP7G1039(input);
 if(composed.eligibleAccounting==='CONFLICT'||composed.status==='CONTESTED')
  return withheld(snapId,'INCONSISTENT_RECEIVER_ACCOUNTING');
 const fieldEvidence=Object.fromEntries(keys.map(k=>[k,unknown()])) as ScoutPresentationP7G1041['fieldEvidence'];
 fieldEvidence.distribution=provisional(composed.distribution,indices,version,run);
 fieldEvidence.geometryFamily=provisional(composed.geometryFamily,indices,version,run);
 if(geometry.emptyBackfield===true&&geometry.backfieldEligibleCount===0)
  fieldEvidence.backfield=provisional('EMPTY',indices,version,run);
 // Attached TE, motion and shell require independent trusted positional,
 // player/temporal evidence. Never derive from geometry alone.
 return {
  contract:'VQC-P7G10.41-READ-ONLY-SCOUT-PROVENANCE-01',
  snapId,state:'CURRENT_AI_GEOMETRY_ONLY',fieldEvidence,
  explanationCodes:['AI_GEOMETRY_NOT_COACH_GROUND_TRUTH',
    'OFFENSE_RELATIVE_AXIS_UNVERIFIED','POSITIONAL_MODIFIERS_WITHHELD'],
  inputSource:'SINGLE_CURRENT_AI_VERIFIER',
  coachReviewed:false,eligibleForTendencyAggregation:false,
  verifiedGroundTruth:false,canOverrideLegacyClassification:false
 };
}
