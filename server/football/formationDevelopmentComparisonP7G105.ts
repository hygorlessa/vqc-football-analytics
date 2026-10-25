/**
 * P7-G10.5: DEVELOPMENT-only, read-only, fieldwise comparison.
 * No Firestore, cloud, model inference, coach reference mutation, or HOLDOUT access.
 * A legacy geometry label never proves attached TE, wing, spacing, motion, or
 * program-specific formation nomenclature.
 */
import type {StoredFormationOntologyAnnotation} from './formationOntologySubmissionP7G104';

export type FormationAxis =
  'NUMERIC_DISTRIBUTION'|'OFFENSE_RELATIVE_SIDE'|'BACKFIELD_ELIGIBLES'|
  'ATTACHED_TE_LEFT'|'ATTACHED_TE_RIGHT'|'WING_H_LEFT'|'WING_H_RIGHT'|
  'GROUPING_LEFT'|'GROUPING_RIGHT'|'SPACING_LEFT'|'SPACING_RIGHT'|
  'SPECIFIC_PLAYBOOK_NAME';
export type AxisVerdict = 'MATCH'|'MISMATCH'|'NOT_COMPARABLE'|'CONTESTED';
export interface FieldwiseAxisResult {
  axis:FormationAxis;
  verdict:AxisVerdict;
  coachValue:string|null;
  modelValue:string|null;
  reason:string;
}
export interface ModelFormationSurface {
  attachedTE:number|null;
  wingOrH:number|null;
  grouping:'BUNCH'|'STACK'|'CLUSTER'|'NONE'|'UNKNOWN';
  spacing:'WIDE'|'NORMAL'|'CONDENSED'|'NASTY'|'UNKNOWN';
  evidenceFrameIndices:number[];
}
export interface ModelFormationEvidence {
  source:'AI_FILM_TAGGER'|'AI_FORMATION_VERIFIER';
  snapId:string;
  evidenceVersion:number;
  analysisRunId:string|null;
  /** Original current-run model geometry, not a normalized SnapMaster tag. */
  geometry:unknown;
  /** Optional independent structured model observations with frame citations. */
  leftSurface?:ModelFormationSurface|null;
  rightSurface?:ModelFormationSurface|null;
}
export interface DevelopmentBenchmarkScope {
  partition:'DEVELOPMENT';
  snapId:string;
  evidenceVersion:number;
  analysisRunId:string|null;
  /** Trusted current snap PRE-SNAP/SNAP indices, supplied by the benchmark caller. */
  validFrameIndices:readonly number[];
}
export interface FieldwiseFormationComparison {
  status:'COMPARABLE'|'BLOCKED'|'INSUFFICIENT';
  reasons:string[];
  axes:FieldwiseAxisResult[];
  source:'DEVELOPMENT_ORIGINAL_MODEL_VS_COACH';
  comparisonContract:'VQC-P7G10.5-FIELDWISE-01';
}
export interface AxisAggregate {
  axis:FormationAxis;
  matches:number;
  mismatches:number;
  nonComparable:number;
  contested:number;
  /** Only MATCH and MISMATCH contribute; 0 indicates no scored evidence. */
  knownDenominator:number;
  agreementRate:number|null;
}
const AXES:readonly FormationAxis[]=[
  'NUMERIC_DISTRIBUTION','OFFENSE_RELATIVE_SIDE','BACKFIELD_ELIGIBLES',
  'ATTACHED_TE_LEFT','ATTACHED_TE_RIGHT','WING_H_LEFT','WING_H_RIGHT',
  'GROUPING_LEFT','GROUPING_RIGHT','SPACING_LEFT','SPACING_RIGHT',
  'SPECIFIC_PLAYBOOK_NAME'
];
const rec=(v:unknown):Record<string,unknown>|null =>
  !!v && typeof v==='object' && !Array.isArray(v)?v as Record<string,unknown>:null;
const count=(v:unknown):number|null =>
  typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=5?v:null;
const str=(v:unknown):string|null =>typeof v==='string'&&v.trim()!==''?v.trim():null;
const unknown=(v:string|null):boolean=>v===null||v==='UNKNOWN';
const result=(axis:FormationAxis,verdict:AxisVerdict,coachValue:string|null,modelValue:string|null,reason:string):FieldwiseAxisResult=>
  ({axis,verdict,coachValue,modelValue,reason});
const numeric=(n:number|null)=>n===null?null:String(n);
const match=(axis:FormationAxis,c:string|null,m:string|null,why='Independent current-run field comparison'):FieldwiseAxisResult=>{
  if(unknown(c)||unknown(m))return result(axis,'NOT_COMPARABLE',c,m,'Missing or unknown observable field');
  return result(axis,c===m?'MATCH':'MISMATCH',c,m,why);
};

export function compareFormationDevelopment(
  coach:StoredFormationOntologyAnnotation,
  model:ModelFormationEvidence,
  scope:DevelopmentBenchmarkScope
):FieldwiseFormationComparison {
  const blocked=(why:string):FieldwiseFormationComparison=>({
    status:'BLOCKED',reasons:[why],axes:[],source:'DEVELOPMENT_ORIGINAL_MODEL_VS_COACH',
    comparisonContract:'VQC-P7G10.5-FIELDWISE-01'
  });
  if(scope.partition!=='DEVELOPMENT'||coach.data.partition!=='DEVELOPMENT')
    return blocked('HOLDOUT_OR_UNSUPPORTED_PARTITION');
  if(coach.data.source!=='COACH_MANUAL'||coach.data.reviewState!=='COACH_REVIEWED')
    return blocked('COACH_ANNOTATION_NOT_REVIEWED');
  if(coach.ownerId!==coach.reviewerUid||coach.snapId!==scope.snapId||
     coach.data.lineage.snapId!==scope.snapId||
     coach.evidenceVersion!==scope.evidenceVersion||
     coach.data.lineage.evidenceVersion!==scope.evidenceVersion ||
     coach.data.lineage.analysisRunId!==scope.analysisRunId)
    return blocked('COACH_LINEAGE_MISMATCH');
  if(!Array.isArray(scope.validFrameIndices)||scope.validFrameIndices.length===0||
    scope.validFrameIndices.some(i=>!Number.isInteger(i)||i<0)||
    coach.data.lineage.frameIndices.some(i=>!scope.validFrameIndices.includes(i))||
    !coach.data.atSnap.left.evidenceFrameIndices.some(i=>scope.validFrameIndices.includes(i))||
    !coach.data.atSnap.right.evidenceFrameIndices.some(i=>scope.validFrameIndices.includes(i)))
    return blocked('COACH_FRAME_PROVENANCE_NOT_VALIDATED');
  if(model.snapId!==scope.snapId||model.evidenceVersion!==scope.evidenceVersion||
     model.analysisRunId!==scope.analysisRunId)
    return blocked('MODEL_RUN_LINEAGE_MISMATCH');

  const cg=coach.data.atSnap;
  const mg=rec(model.geometry);
  if(!mg)return blocked('NO_ORIGINAL_MODEL_GEOMETRY');
  const ml=count(mg.eligibleLeft),mr=count(mg.eligibleRight);
  const distribution=str(mg.atSnapDistribution);
  const declared=ml!==null&&mr!==null?ml+'X'+mr:null;
  const geometryContradiction=distribution!==null&&distribution!=='UNKNOWN'&&declared!==null&&distribution!==declared;
  const reportedSide=str(mg.tripsSide);
  const expectedSide=ml===null||mr===null?null:
    ml===3&&mr===1?'LEFT':ml===1&&mr===3?'RIGHT':ml===2&&mr===2?'NONE':null;
  const sideContradiction=expectedSide!==null&&!unknown(reportedSide)&&reportedSide!==expectedSide;
  const frameIndices=Array.isArray(mg.evidenceFrameIndices)?mg.evidenceFrameIndices:[];
  const geometryFrameCited=frameIndices.some(i=>typeof i==='number'&&Number.isInteger(i)&&scope.validFrameIndices.includes(i));
  const orientationKnown=cg.direction!=='UNKNOWN';

  const axes:FieldwiseAxisResult[]=[];
  const cd=cg.eligibleLeft!==null&&cg.eligibleRight!==null
    ?cg.eligibleLeft+'X'+cg.eligibleRight:null;
  if(geometryContradiction)
    axes.push(result('NUMERIC_DISTRIBUTION','CONTESTED',cd,distribution,'Model counts contradict model-declared distribution'));
  else if(!orientationKnown)
    axes.push(result('NUMERIC_DISTRIBUTION','NOT_COMPARABLE',cd,declared,'Coach offense direction not established'));
  else if(!geometryFrameCited)
    axes.push(result('NUMERIC_DISTRIBUTION','NOT_COMPARABLE',cd,declared,'Model geometry has no current-run frame reference'));
  else axes.push(match('NUMERIC_DISTRIBUTION',cd,declared));

  const cSide=cg.eligibleLeft===3&&cg.eligibleRight===1?'LEFT':
    cg.eligibleLeft===1&&cg.eligibleRight===3?'RIGHT':
    cg.eligibleLeft===2&&cg.eligibleRight===2?'NONE':null;
  if(sideContradiction)
    axes.push(result('OFFENSE_RELATIVE_SIDE','CONTESTED',cSide,reportedSide,'Model side contradicts its own counts'));
  else if(!orientationKnown||!geometryFrameCited)
    axes.push(result('OFFENSE_RELATIVE_SIDE','NOT_COMPARABLE',cSide,reportedSide,'Direction or frame proof missing'));
  else axes.push(match('OFFENSE_RELATIVE_SIDE',cSide,expectedSide));

  const backfield=count(mg.backfieldEligibleCount);
  axes.push(geometryFrameCited?
    match('BACKFIELD_ELIGIBLES',numeric(cg.backfieldEligibleCount),numeric(backfield)):
    result('BACKFIELD_ELIGIBLES','NOT_COMPARABLE',numeric(cg.backfieldEligibleCount),numeric(backfield),'Model frame reference missing'));

  for(const [side,upper] of [['left','LEFT'],['right','RIGHT']] as const){
    const c=cg[side];
    const m=side==='left'?model.leftSurface:model.rightSurface;
    const frameProven=!!m&&Array.isArray(m.evidenceFrameIndices)&&
      m.evidenceFrameIndices.some(i=>Number.isInteger(i)&&scope.validFrameIndices.includes(i));
    const prove=(axis:FormationAxis,cv:string|null,mv:string|null)=>{
      if(!frameProven)return result(axis,'NOT_COMPARABLE',cv,mv,'No independent frame-cited model surface');
      return match(axis,cv,mv);
    };
    axes.push(prove(('ATTACHED_TE_'+upper) as FormationAxis,numeric(c.attachedTE),numeric(count(m?.attachedTE))));
    axes.push(prove(('WING_H_'+upper) as FormationAxis,numeric(c.wingOrH),numeric(count(m?.wingOrH))));
    axes.push(prove(('GROUPING_'+upper) as FormationAxis,c.grouping,m?.grouping??null));
    axes.push(prove(('SPACING_'+upper) as FormationAxis,c.spacing,m?.spacing??null));
  }

  axes.push(result('SPECIFIC_PLAYBOOK_NAME','NOT_COMPARABLE',
    coach.data.naming.proposedPlaybookName,null,
    'A proposed scoped name is not established player geometry or independently verified playbook call'));
  const available=axes.some(x=>x.verdict==='MATCH'||x.verdict==='MISMATCH');
  return {status:available?'COMPARABLE':'INSUFFICIENT',reasons:[],axes,
    source:'DEVELOPMENT_ORIGINAL_MODEL_VS_COACH',comparisonContract:'VQC-P7G10.5-FIELDWISE-01'};
}

/** No smoothing, pseudo-counts or denominator inflation from unknown observations. */
export function summarizeFormationAxes(items:readonly FieldwiseFormationComparison[]):AxisAggregate[] {
  return AXES.map(axis=>{
    const values=items.filter(x=>x.status!=='BLOCKED').flatMap(x=>x.axes.filter(a=>a.axis===axis));
    const matches=values.filter(x=>x.verdict==='MATCH').length;
    const mismatches=values.filter(x=>x.verdict==='MISMATCH').length;
    const nonComparable=values.filter(x=>x.verdict==='NOT_COMPARABLE').length;
    const contested=values.filter(x=>x.verdict==='CONTESTED').length;
    const knownDenominator=matches+mismatches;
    return {axis,matches,mismatches,nonComparable,contested,knownDenominator,
      agreementRate:knownDenominator>0?matches/knownDenominator:null};
  });
}
