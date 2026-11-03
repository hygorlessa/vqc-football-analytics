import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {StoredFormationOntologyAnnotation} from '../server/football/formationOntologySubmissionP7G104';
import type {SnapMaster} from '../server/types/football';
import {FORMATION_DATASET_GATE_CONTRACT} from '../server/football/formationDatasetGateP7G106Audit';
import {
 compareFormationDevelopment,summarizeFormationAxes,
 type ModelFormationEvidence,type DevelopmentBenchmarkScope,type ModelFormationSurface
} from '../server/football/formationDevelopmentComparisonP7G105';

const surface=():ModelFormationSurface=>({
 attachedTE:1,wingOrH:0,grouping:'NONE',spacing:'NORMAL',evidenceFrameIndices:[1]
});
const fixture=():{
 coach:StoredFormationOntologyAnnotation; model:ModelFormationEvidence; scope:DevelopmentBenchmarkScope
}=>{
 const coach={
  annotationId:'SYNTHETIC-COACH-1',ownerId:'O',reviewerUid:'O',
  gameId:'G',snapId:'SNAP',evidenceVersion:2,snapMomentSeconds:7,
  createdAt:'2026-01-01T00:00:00Z',data:{
   contract:'VQC-P7G10.4-DEVELOPMENT-FORMATION-ANNOTATION-01',
   partition:'DEVELOPMENT',source:'COACH_MANUAL',reviewState:'COACH_REVIEWED',
   lineage:{snapId:'SNAP',evidenceVersion:2,analysisRunId:'RUN-2',frameIndices:[1],sourceSha256:null},
   atSnap:{
    direction:'TOP_TO_BOTTOM',eligibleLeft:2,eligibleRight:2,backfieldEligibleCount:1,
    emptyBackfield:false,backfield:'SHOTGUN',personnel:'12',
    left:{receivingThreats:2,attachedTE:1,wingOrH:0,detached:1,grouping:'NONE',spacing:'NORMAL',evidenceFrameIndices:[1]},
    right:{receivingThreats:2,attachedTE:1,wingOrH:0,detached:1,grouping:'NONE',spacing:'NORMAL',evidenceFrameIndices:[1]}
   },
   naming:{structuralDescription:'Synthetic 2x2 double attached structure',proposedPlaybookName:'Double Tight',
    playbookScope:null,provenance:'UNRESOLVED_TERM',evidenceNote:'No specific playbook source'}
  }
 } as StoredFormationOntologyAnnotation;
 const model:ModelFormationEvidence={
   source:'AI_FORMATION_VERIFIER',snapId:'SNAP',evidenceVersion:2,analysisRunId:'RUN-2',
   geometry:{classificationMoment:'AT_SNAP',atSnapDistribution:'2X2',eligibleLeft:2,eligibleRight:2,
    backfieldEligibleCount:1,tripsSide:'NONE',evidenceFrameIndices:[1]},
   leftSurface:surface(),rightSurface:surface()
 };
 const trustedSnap={
   snapId:'SNAP',gameId:'G',ownerId:'O',evidenceVersion:2,
   currentAnalysisRunId:'RUN-2',snapMomentSeconds:7,
   extractedFrames:[{index:0,phase:'PRE-SNAP',evidenceVersion:2},
     {index:1,phase:'SNAP',evidenceVersion:2}],
   formationVerification:{
     status:'VERIFIED',analysisRunId:'RUN-2',evidenceVersion:2,
     geometry:model.geometry
   }
 } as unknown as SnapMaster;
 return {
   coach,model,
   scope:{partition:'DEVELOPMENT',snapId:'SNAP',evidenceVersion:2,
     analysisRunId:'RUN-2',validFrameIndices:[0,1],trustedSnap,
     trustedDatasetAttestation:{
       contract:FORMATION_DATASET_GATE_CONTRACT,source:'TRUSTED_OFFLINE_ASSIGNMENT',
       partition:'DEVELOPMENT',status:'APPROVED',snapId:'SNAP',gameId:'G',
       ownerId:'O',evidenceVersion:2,analysisRunId:'RUN-2',approvedCoachUid:'O',
       approvedAt:'2026-10-25T00:00:00.000Z'
     }}
 };
};
const get=(axis:string,x:ReturnType<typeof compareFormationDevelopment>)=>x.axes.find(v=>v.axis===axis);
const distinctFixture=(snapId:string)=>{
  const x=fixture();
  x.coach.snapId=snapId;x.coach.data.lineage.snapId=snapId;x.model.snapId=snapId;
  x.scope.snapId=snapId;x.scope.trustedSnap.snapId=snapId;
  (x.scope.trustedDatasetAttestation as {snapId:string}).snapId=snapId;
  return x;
};
const scored=(x:ReturnType<typeof fixture>,comparison:ReturnType<typeof compareFormationDevelopment>)=>({
  identity:{
    ownerId:x.coach.ownerId,gameId:x.coach.gameId,snapId:x.coach.snapId,
    evidenceVersion:x.coach.evidenceVersion,analysisRunId:x.coach.data.lineage.analysisRunId,
    reviewerUid:x.coach.reviewerUid,coachAnnotationId:x.coach.annotationId,snapFrameIndex:1
  },comparison
});
describe('P7-G10.5 strict development-only fieldwise agreement',()=>{
 it('scores only persisted-run numeric fields',()=>{
  const x=fixture(),r=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(r.status,'COMPARABLE');
  for(const axis of ['NUMERIC_DISTRIBUTION','OFFENSE_RELATIVE_SIDE','BACKFIELD_ELIGIBLES'])
   assert.equal(get(axis,r)?.verdict,'MATCH',axis);
  for(const axis of ['ATTACHED_TE_LEFT','ATTACHED_TE_RIGHT','WING_H_LEFT','WING_H_RIGHT',
    'GROUPING_LEFT','GROUPING_RIGHT','SPACING_LEFT','SPACING_RIGHT'])
   assert.equal(get(axis,r)?.verdict,'NOT_COMPARABLE',axis);
 });
 it('never scores proposed nomenclature as factual truth',()=>{
  const x=fixture(),r=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(get('SPECIFIC_PLAYBOOK_NAME',r)?.verdict,'NOT_COMPARABLE');
  assert.equal(get('SPECIFIC_PLAYBOOK_NAME',r)?.coachValue,'Double Tight');
 });
 it('does not score unverified attached TE evidence',()=>{
  const x=fixture();x.model.rightSurface!.attachedTE=0;
  const r=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(get('NUMERIC_DISTRIBUTION',r)?.verdict,'MATCH');
  assert.equal(get('ATTACHED_TE_RIGHT',r)?.verdict,'NOT_COMPARABLE');
 });
 it('keeps all surfaces noncomparable when model provided only legacy geometry',()=>{
  const x=fixture();delete x.model.leftSurface;delete x.model.rightSurface;
  const r=compareFormationDevelopment(x.coach,x.model,x.scope);
  for(const axis of ['ATTACHED_TE_LEFT','ATTACHED_TE_RIGHT','WING_H_LEFT','GROUPING_LEFT','SPACING_RIGHT'])
   assert.equal(get(axis,r)?.verdict,'NOT_COMPARABLE');
 });
 it('rejects HOLDOUT partition even with valid-looking annotation',()=>{
  const x=fixture();(x.coach.data as any).partition='HOLDOUT';
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
 });
 it('requires a human-reviewed reference',()=>{
  const x=fixture();x.coach.data.reviewState='DRAFT';
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
 });
 it('rejects unverified AI masquerading as coach source',()=>{
  const x=fixture();x.coach.data.source='AI_UNVERIFIED';
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
 });
 it('rejects stale model version or analysis-run identity',()=>{
  const x=fixture();x.model.analysisRunId='OTHER';
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
  x.model.analysisRunId='RUN-2';x.model.evidenceVersion=3;
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
 });
 it('rejects stale coach reference and wrong owner reviewer',()=>{
  const x=fixture();x.coach.evidenceVersion=1;
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
  x.coach.evidenceVersion=2;x.coach.reviewerUid='NOT_OWNER';
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
 });
 it('blocks missing verified coach frame references rather than inflating denominator',()=>{
  const x=fixture();x.coach.data.atSnap.right.evidenceFrameIndices=[];
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
 });
 it('ignores fake model frame indexes even when numerical fields agree',()=>{
  const x=fixture();(x.model.geometry as any).evidenceFrameIndices=[999];
  const r=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(get('NUMERIC_DISTRIBUTION',r)?.verdict,'NOT_COMPARABLE');
  assert.equal(get('BACKFIELD_ELIGIBLES',r)?.verdict,'NOT_COMPARABLE');
 });
 it('rejects false model surface proof from a frame outside the current run',()=>{
  const x=fixture();x.model.leftSurface!.evidenceFrameIndices=[99];
  const r=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(get('ATTACHED_TE_LEFT',r)?.verdict,'NOT_COMPARABLE');
  assert.equal(get('ATTACHED_TE_RIGHT',r)?.verdict,'NOT_COMPARABLE');
 });
 it('flags internal model 3x1 vs 2x2 contradiction as contested',()=>{
  const x=fixture();(x.model.geometry as any).atSnapDistribution='3X1';
  const r=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(get('NUMERIC_DISTRIBUTION',r)?.verdict,'CONTESTED');
 });
 it('flags impossible model Trips side on 2x2 as contested',()=>{
  const x=fixture();(x.model.geometry as any).tripsSide='RIGHT';
  const r=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(get('OFFENSE_RELATIVE_SIDE',r)?.verdict,'CONTESTED');
 });
 it('does not score offense-relative direction when the coach did not determine it',()=>{
  const x=fixture();x.coach.data.atSnap.direction='UNKNOWN';
  const r=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(get('NUMERIC_DISTRIBUTION',r)?.verdict,'NOT_COMPARABLE');
  assert.equal(get('OFFENSE_RELATIVE_SIDE',r)?.verdict,'NOT_COMPARABLE');
 });
 it('returns null rather than 100% for axes with zero comparable cases',()=>{
  const x=fixture();delete x.model.leftSurface;delete x.model.rightSurface;
  const summary=summarizeFormationAxes([scored(x,compareFormationDevelopment(x.coach,x.model,x.scope))]);
  const te=summary.find(s=>s.axis==='ATTACHED_TE_LEFT')!;
  assert.equal(te.agreementRate,null);assert.equal(te.knownDenominator,0);assert.equal(te.nonComparable,1);
 });
 it('counts disagreements without treating contested/unscorable axes as denominator',()=>{
  const x=fixture();x.model.rightSurface!.attachedTE=0;
  const y=distinctFixture('SNAP-2');(y.model.geometry as any).atSnapDistribution='3X1';
  const agg=summarizeFormationAxes([
   scored(x,compareFormationDevelopment(x.coach,x.model,x.scope)),
   scored(y,compareFormationDevelopment(y.coach,y.model,y.scope))
  ]);
  const d=agg.find(a=>a.axis==='NUMERIC_DISTRIBUTION')!;
  assert.equal(d.matches,1);assert.equal(d.contested,1);assert.equal(d.knownDenominator,1);
  assert.equal(d.agreementRate,1);
  const te=agg.find(a=>a.axis==='ATTACHED_TE_RIGHT')!;
  assert.equal(te.mismatches,0);assert.equal(te.matches,0);assert.equal(te.agreementRate,null);
 });
 it('blocks if original source cannot be confirmed',()=>{
  const x=fixture();
  x.model.geometry={...(x.model.geometry as Record<string,unknown>),eligibleLeft:3};
  const y=compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(y.status,'BLOCKED');
  assert.equal(y.reasons[0],'MODEL_NOT_ORIGINAL_VERIFIED_RUN');
 });
 it('blocks when original AI source class does not match',()=>{
  const x=fixture();x.model.source='AI_FILM_TAGGER';
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
 });
 it('blocks when dataset admission is unavailable',()=>{
  const x=fixture();x.scope.trustedDatasetAttestation=null;
  assert.equal(compareFormationDevelopment(x.coach,x.model,x.scope).status,'BLOCKED');
 });
 it('does not compare the pre-snap frame with a different snap frame',()=>{
  const x=fixture();(x.model.geometry as {evidenceFrameIndices:number[]}).evidenceFrameIndices=[0];
  const y=compareFormationDevelopment(x.coach,x.model,x.scope);
  for(const axis of ['NUMERIC_DISTRIBUTION','OFFENSE_RELATIVE_SIDE','BACKFIELD_ELIGIBLES'])
    assert.equal(get(axis,y)?.verdict,'NOT_COMPARABLE');
 });
 it('refuses duplicate snap samples including another reviewer or frame',()=>{
   const x=fixture();
   const comparison=compareFormationDevelopment(x.coach,x.model,x.scope);
   const original=scored(x,comparison);
   const sameSnapDifferentReviewer={
     ...original,identity:{...original.identity,coachAnnotationId:'REVIEW-2',
       reviewerUid:'OTHER',snapFrameIndex:0}
   };
   assert.throws(()=>summarizeFormationAxes([original,original]),/DUPLICATE_BENCHMARK_SNAP/);
   assert.throws(()=>summarizeFormationAxes([original,sameSnapDifferentReviewer]),/DUPLICATE_BENCHMARK_SNAP/);
   const reprocessed={...original,identity:{...original.identity,
     evidenceVersion:original.identity.evidenceVersion+1,analysisRunId:'RUN-REPROCESSED'}};
   assert.throws(()=>summarizeFormationAxes([original,reprocessed]),/DUPLICATE_BENCHMARK_SNAP/);
 });
 it('requires explicit nonempty evidence identity instead of naked results',()=>{
   const x=fixture(),original=scored(x,compareFormationDevelopment(x.coach,x.model,x.scope));
   assert.throws(()=>summarizeFormationAxes([{...original,identity:{...original.identity,
     snapId:''}}]),/BENCHMARK_SAMPLE_IDENTITY_INVALID/);
   assert.throws(()=>summarizeFormationAxes([{...original,identity:{...original.identity,
     evidenceVersion:0}}]),/BENCHMARK_SAMPLE_IDENTITY_INVALID/);
 });
 it('gives independent snaps their own denominators',()=>{
   const x=fixture(),y=distinctFixture('SNAP-OTHER');
   const agg=summarizeFormationAxes([
     scored(x,compareFormationDevelopment(x.coach,x.model,x.scope)),
     scored(y,compareFormationDevelopment(y.coach,y.model,y.scope))
   ]);
   const distribution=agg.find(a=>a.axis==='NUMERIC_DISTRIBUTION')!;
   assert.equal(distribution.matches,2);assert.equal(distribution.knownDenominator,2);
 });
 it('does not mutate frozen input objects or persisted annotations',()=>{
  const x=fixture(),before=JSON.stringify(x);
  compareFormationDevelopment(x.coach,x.model,x.scope);
  assert.equal(JSON.stringify(x),before);
 });
});
