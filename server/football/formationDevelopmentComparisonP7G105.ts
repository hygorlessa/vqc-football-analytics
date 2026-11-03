/**
 * P7-G10.5: DEVELOPMENT-only, read-only, fieldwise comparison.
 * No Firestore, cloud, model inference, coach reference mutation, or HOLDOUT access.
 * A legacy geometry label never proves attached TE, wing, spacing, motion, or
 * program-specific formation nomenclature.
 */
import type {StoredFormationOntologyAnnotation} from './formationOntologySubmissionP7G104';
import type {SnapMaster} from '../types/football';
import {assessDevelopmentPartitionAttestation} from './formationDatasetGateP7G106Audit';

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
  /** Exact snap loaded by a trusted server repository, never client-provided. */
  trustedSnap:SnapMaster;
  /** Server-administered dataset admission loaded independently of coach/model input. */
  trustedDatasetAttestation:unknown;
  /** Current PRE-SNAP/SNAP frame set: must agree with trustedSnap. */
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
  const snap=scope.trustedSnap;
  if(!snap||snap.snapId!==scope.snapId||snap.ownerId!==coach.ownerId||
     snap.gameId!==coach.gameId||(snap.evidenceVersion??1)!==scope.evidenceVersion||
     (snap.currentAnalysisRunId??null)!==scope.analysisRunId ||
     !Number.isFinite(snap.snapMomentSeconds) ||
     Math.abs(snap.snapMomentSeconds-coach.snapMomentSeconds)>0.01)
    return blocked('TRUSTED_SNAP_LINEAGE_MISMATCH');
  const admission=assessDevelopmentPartitionAttestation(
    snap,coach.ownerId,coach.reviewerUid,scope.trustedDatasetAttestation
  );
  if(!admission.ok)return blocked(admission.code);
  // Independently persisted AT_SNAP source is authoritative; a caller-supplied
  // model object alone is never scoreable (even when its label looks correct).
  const verified=snap.formationVerification;
  if(model.source!=='AI_FORMATION_VERIFIER'||!verified||
     !['VERIFIED','CORRECTED'].includes(verified.status)||
     verified.analysisRunId!==scope.analysisRunId ||
     verified.evidenceVersion!==scope.evidenceVersion ||
     verified.geometry?.classificationMoment!=='AT_SNAP' ||
     JSON.stringify(model.geometry)!==JSON.stringify(verified.geometry))
    return blocked('MODEL_NOT_ORIGINAL_VERIFIED_RUN');
  if(coach.data.source!=='COACH_MANUAL'||coach.data.reviewState!=='COACH_REVIEWED')
    return blocked('COACH_ANNOTATION_NOT_REVIEWED');
  if(coach.ownerId!==coach.reviewerUid||coach.snapId!==scope.snapId||
     coach.data.lineage.snapId!==scope.snapId||
     coach.evidenceVersion!==scope.evidenceVersion||
     coach.data.lineage.evidenceVersion!==scope.evidenceVersion ||
     coach.data.lineage.analysisRunId!==scope.analysisRunId)
    return blocked('COACH_LINEAGE_MISMATCH');
  const trustedFrames=(snap.extractedFrames??[]).filter(f=>
    (f.phase==='PRE-SNAP'||f.phase==='SNAP') &&
    (f.evidenceVersion===undefined||f.evidenceVersion===scope.evidenceVersion));
  const trustedIndices=new Set(trustedFrames.map(f=>f.index));
  const snapIndices=new Set(trustedFrames.filter(f=>f.phase==='SNAP').map(f=>f.index));
  if(snapIndices.size===0 ||!Array.isArray(scope.validFrameIndices)||scope.validFrameIndices.length===0||
    scope.validFrameIndices.some(i=>!Number.isInteger(i)||i<0||!trustedIndices.has(i))||
    coach.data.lineage.frameIndices.some(i=>!scope.validFrameIndices.includes(i))||
    !coach.data.atSnap.left.evidenceFrameIndices.some(i=>snapIndices.has(i))||
    !coach.data.atSnap.right.evidenceFrameIndices.some(i=>snapIndices.has(i)))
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
  // Exact AT_SNAP intersection prevents scoring observations from different
  // pre-snap instants while players can shift/motion into a new alignment.
  const sharedSnapFrame=frameIndices.some(i=>Number.isInteger(i) &&
    snapIndices.has(i) && coach.data.lineage.frameIndices.includes(i) &&
    coach.data.atSnap.left.evidenceFrameIndices.includes(i) &&
    coach.data.atSnap.right.evidenceFrameIndices.includes(i));
  const geometryFrameCited=sharedSnapFrame;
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
    // Surface fields are not present in the persisted original verifier
    // geometry. Optional caller-created structured surfaces are UNTRUSTED:
    // NEVER award matches or mismatches until a separate original-run,
    // server-attested source is stored and integrated.
    const prove=(axis:FormationAxis,cv:string|null,mv:string|null)=>
      result(axis,'NOT_COMPARABLE',cv,mv,
        'Independent original-run model surface provenance not persisted');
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

/**
 * Unit of independence is the original snap, not its run, revision, reviewer,
 * frame, or a re-submitted annotation. A user may re-review the same film,
 * but doing so cannot generate additional statistical samples.
 *
 * The identity MUST be assembled from the same trusted server documents as
 * compareFormationDevelopment; do not construct it from HTTP or UI fields.
 */
export interface FormationBenchmarkSampleIdentity {
  ownerId:string;
  gameId:string;
  snapId:string;
  evidenceVersion:number;
  analysisRunId:string|null;
  coachAnnotationId:string;
  reviewerUid:string;
  snapFrameIndex:number;
}
export interface FormationBenchmarkObservation {
  identity:FormationBenchmarkSampleIdentity;
  comparison:FieldwiseFormationComparison;
}

/** Refuses all duplicates/collisions rather than selecting a convenient result. */
export function summarizeFormationAxes(observations:readonly FormationBenchmarkObservation[]):AxisAggregate[] {
  const sampleKeys=new Set<string>();
  const items:FieldwiseFormationComparison[]=[];
  for(const row of observations){
    const id=row?.identity;
    if(!id || ![id.ownerId,id.gameId,id.snapId,id.coachAnnotationId,id.reviewerUid]
      .every(v=>typeof v==='string'&&v.trim().length>0) ||
      !Number.isInteger(id.evidenceVersion)||id.evidenceVersion<1||
      (id.analysisRunId!==null&&(typeof id.analysisRunId!=='string'||!id.analysisRunId))||
      !Number.isInteger(id.snapFrameIndex)||id.snapFrameIndex<0||
      !row.comparison ||
      row.comparison.source!=='DEVELOPMENT_ORIGINAL_MODEL_VS_COACH' ||
      row.comparison.comparisonContract!=='VQC-P7G10.5-FIELDWISE-01' ||
      !Array.isArray(row.comparison.axes))
      throw new Error('BENCHMARK_SAMPLE_IDENTITY_INVALID');
    // JSON tuple prevents delimiter collisions. Different runs, versions, frames
    // and reviewers of the same snap are NEVER independent film examples.
    // Longitudinal model comparisons must use separate cohorts/reports.
    const key=JSON.stringify([id.ownerId,id.gameId,id.snapId]);
    if(sampleKeys.has(key))throw new Error('DUPLICATE_BENCHMARK_SNAP');
    sampleKeys.add(key);
    items.push(row.comparison);
  }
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
