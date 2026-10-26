import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {SnapMaster,FormationGeometry}
 from '../server/types/football';
import type {StoredFormationOntologyAnnotation}
 from '../server/football/formationOntologySubmissionP7G104';
import type {DevelopmentBenchmarkScope,ModelFormationEvidence}
 from '../server/football/formationDevelopmentComparisonP7G105';
import {FORMATION_DATASET_GATE_CONTRACT}
 from '../server/football/formationDatasetGateP7G106Audit';
import {reviewScoutDevelopmentCaseP7G1042}
 from '../server/football/scoutCoachReviewedComparisonP7G1042';

const g=():FormationGeometry=>({
 classificationMoment:'AT_SNAP',atSnapDistribution:'2X2',
 eligibleLeft:2,eligibleRight:2,backfieldEligibleCount:1,
 attachedEligibleLeft:1,attachedEligibleRight:1,
 detachedEligibleLeft:1,detachedEligibleRight:1,
 emptyBackfield:false,tripsSide:'NONE',bunchSide:'NONE',
 stackSide:'NONE',nubSide:'NONE',presentation:'NORMAL',
 confidence:'HIGH',evidenceFrameIndices:[0,1],notes:[]
});
const fixture=():{
 coach:StoredFormationOntologyAnnotation;model:ModelFormationEvidence;
 scope:DevelopmentBenchmarkScope
}=>{
 const geometry=g();
 const coach={
  annotationId:'COACH-DEV-SYNTHETIC-01',
  ownerId:'TEST-COACH',reviewerUid:'TEST-COACH',
  gameId:'TEST-GAME',snapId:'TEST-SNAP',evidenceVersion:2,
  snapMomentSeconds:7,createdAt:'2026-10-26T00:00:00.000Z',
  data:{
   contract:'VQC-P7G10.4-DEVELOPMENT-FORMATION-ANNOTATION-01',
   partition:'DEVELOPMENT',source:'COACH_MANUAL',reviewState:'COACH_REVIEWED',
   lineage:{snapId:'TEST-SNAP',evidenceVersion:2,
    analysisRunId:'RUN-2',frameIndices:[0,1],sourceSha256:null},
   atSnap:{
    direction:'TOP_TO_BOTTOM',eligibleLeft:2,eligibleRight:2,
    backfieldEligibleCount:1,emptyBackfield:false,
    backfield:'SHOTGUN',personnel:'12',
    left:{receivingThreats:2,attachedTE:1,wingOrH:0,
     detached:1,grouping:'NONE',spacing:'NORMAL',evidenceFrameIndices:[1]},
    right:{receivingThreats:2,attachedTE:1,wingOrH:0,
     detached:1,grouping:'NONE',spacing:'NORMAL',evidenceFrameIndices:[1]}
   },
   naming:{structuralDescription:'Synthetic 2x2; no playbook name',
    proposedPlaybookName:null,playbookScope:null,
    provenance:'STRUCTURAL_OBSERVATION',evidenceNote:''}
  }
 } as StoredFormationOntologyAnnotation;
 const model:ModelFormationEvidence={
  source:'AI_FORMATION_VERIFIER',snapId:'TEST-SNAP',
  evidenceVersion:2,analysisRunId:'RUN-2',
  geometry
 };
 const trustedSnap={
  snapId:'TEST-SNAP',gameId:'TEST-GAME',ownerId:'TEST-COACH',
  segmentationStatus:'COACH_CONFIRMED',
  evidenceVersion:2,currentAnalysisRunId:'RUN-2',
  snapMomentSeconds:7,formationGeometry:geometry,
  formationVerification:{
   status:'VERIFIED',agreesWithFilmTagger:true,
   correctedFormationFamily:'DOUBLES / 2X2',
   correctedFormation:'DOUBLES / 2X2',geometry,
   issues:[],explanation:'synthetic',modelName:'synthetic',
   promptVersion:'P',schemaVersion:'S',evidenceVersion:2,
   analysisRunId:'RUN-2',verifiedAt:'2026-10-26T00:00:00.000Z'
  },
  extractedFrames:[
   {index:0,phase:'PRE-SNAP',timestampSeconds:6.5,
    offsetFromSnapSeconds:-0.5,label:'synthetic',evidenceVersion:2},
   {index:1,phase:'SNAP',timestampSeconds:7,
    offsetFromSnapSeconds:0,label:'synthetic',evidenceVersion:2}
  ]
 } as unknown as SnapMaster;
 return {coach,model,scope:{
  partition:'DEVELOPMENT',snapId:'TEST-SNAP',
  evidenceVersion:2,analysisRunId:'RUN-2',
  trustedSnap,validFrameIndices:[0,1],
  trustedDatasetAttestation:{
   contract:FORMATION_DATASET_GATE_CONTRACT,
   source:'TRUSTED_OFFLINE_ASSIGNMENT',partition:'DEVELOPMENT',
   status:'APPROVED',snapId:'TEST-SNAP',gameId:'TEST-GAME',
   ownerId:'TEST-COACH',approvedCoachUid:'TEST-COACH',
   evidenceVersion:2,analysisRunId:'RUN-2',
   approvedAt:'2026-10-26T00:00:00.000Z'
  }
 }};
};
describe('P7-G10.42 coach DEVELOPMENT review uses existing trusted lineage',()=>{
 it('accepts only a reviewed matching independent snapshot; not release-ready',()=>{
  const x=fixture(),before=JSON.stringify(x);
  const y=reviewScoutDevelopmentCaseP7G1042(x);
  assert.equal(y.state,'SINGLE_CASE_DIAGNOSTIC');
  assert.equal(y.numericDistributionVerdict,'MATCH');
  assert.equal(y.geometryVerdict,'MATCH');
  assert.equal(y.caseDiagnostic?.correctlyClassified,1);
  assert.equal(y.caseDiagnostic?.reviewedDevelopmentCases,1);
  assert.equal(y.caseDiagnostic?.state,'INSUFFICIENT_CASES');
  assert.equal(y.annotationReviewSource,'COACH_REVIEWED_DEVELOPMENT');
  assert.match(y.reviewedSnapFingerprintSha256||'',/^[0-9a-f]{64}$/);
  assert.equal(y.canDeploy,false);assert.equal(y.canRewriteAI,false);
  assert.equal(y.canSpend,false);assert.equal(y.canAccessHoldout,false);
  assert.equal(y.canPublishGroundTruth,false);
  assert.equal(JSON.stringify(x),before,'review must not mutate source records');
 });
 it('counts a coach disagreed geometry as a mismatch, not verified AI',()=>{
  const x=fixture(),c=x.coach.data.atSnap;
  c.eligibleLeft=3;c.eligibleRight=1;
  c.left.receivingThreats=3;c.left.detached=2;
  c.right.receivingThreats=1;c.right.detached=0;
  const y=reviewScoutDevelopmentCaseP7G1042(x);
  assert.equal(y.state,'SINGLE_CASE_DIAGNOSTIC');
  assert.equal(y.numericDistributionVerdict,'MISMATCH');
  assert.equal(y.geometryVerdict,'MISMATCH');
  assert.equal(y.caseDiagnostic?.incorrectClassifications,1);
 });
 it('refuses HOLDOUT or missing trusted admission and revoked attestations',()=>{
  for(const change of [
   (x:ReturnType<typeof fixture>)=>{(x.coach.data as any).partition='HOLDOUT';},
   (x:ReturnType<typeof fixture>)=>{x.scope.trustedDatasetAttestation=null;},
   (x:ReturnType<typeof fixture>)=>{
    (x.scope.trustedDatasetAttestation as any).partition='HOLDOUT';},
   (x:ReturnType<typeof fixture>)=>{
    (x.scope.trustedDatasetAttestation as any).status='REVOKED';},
   (x:ReturnType<typeof fixture>)=>{x.coach.data.reviewState='DRAFT';},
   (x:ReturnType<typeof fixture>)=>{x.coach.reviewerUid='OTHER';}
  ]){
   const x=fixture();change(x);
   const y=reviewScoutDevelopmentCaseP7G1042(x);
   assert.equal(y.state,'BLOCKED');
   assert.equal(y.caseDiagnostic,null);
   assert.equal(y.canPublishGroundTruth,false);
  }
 });
 it('does not score stale run, unauthenticated model source, unconfirmed T0',()=>{
  for(const change of [
   (x:ReturnType<typeof fixture>)=>{x.model.analysisRunId='OLD';},
   (x:ReturnType<typeof fixture>)=>{x.model.source='AI_FILM_TAGGER';},
   (x:ReturnType<typeof fixture>)=>{x.scope.trustedSnap.currentAnalysisRunId='OTHER';},
   (x:ReturnType<typeof fixture>)=>{x.scope.trustedSnap.segmentationStatus='AI_ASSISTED';},
   (x:ReturnType<typeof fixture>)=>{x.scope.trustedSnap.formationGeometry!.evidenceFrameIndices=[999];}
  ]){
   const x=fixture();change(x);
   const y=reviewScoutDevelopmentCaseP7G1042(x);
   assert.notEqual(y.state,'SINGLE_CASE_DIAGNOSTIC');
   assert.equal(y.caseDiagnostic,null);
  }
 });
 it('refuses non-overlapping coach and model snap frame proof',()=>{
  const x=fixture();x.model.geometry={
   ...(x.model.geometry as FormationGeometry),evidenceFrameIndices:[0]
  };
  x.scope.trustedSnap.formationGeometry=x.model.geometry as FormationGeometry;
  x.scope.trustedSnap.formationVerification!.geometry=x.model.geometry as FormationGeometry;
  const y=reviewScoutDevelopmentCaseP7G1042(x);
  assert.equal(y.state,'NOT_COMPARABLE');
  assert.equal(y.caseDiagnostic,null);
 });
});
