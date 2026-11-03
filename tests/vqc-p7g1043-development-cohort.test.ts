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

import {evaluateScoutDevelopmentCohortP7G1043}
 from '../server/football/scoutDevelopmentCohortP7G1043';

type Case=ReturnType<typeof fixture>;
function makeCase(i:number,angle:'DRONE'|'ENDZONE'|'UNKNOWN'='DRONE',
  family:'DOUBLES_2X2'|'TRIPS'='DOUBLES_2X2',wrong=false):Case{
 const x=fixture(),snap=x.scope.trustedSnap;
 const id='SYNTHETIC-SNAP-'+i;
 const game='SYNTHETIC-GAME-'+Math.floor(i/12);
 snap.snapId=id;snap.gameId=game;
 x.coach.snapId=id;x.coach.gameId=game;
 x.coach.annotationId='COACH-ANNOTATION-'+i;
 x.coach.data.lineage.snapId=id;
 x.model.snapId=id;
 x.scope.snapId=id;
 const att=x.scope.trustedDatasetAttestation as {snapId:string;gameId:string};
 att.snapId=id;att.gameId=game;
 snap.filmIngestContext={cameraAngle:angle,offenseJerseyColor:'WHITE',
  defenseJerseyColor:'BLACK',source:'COACH_PREUPLOAD'};
 if(family==='TRIPS'){
  const at=x.coach.data.atSnap;
  at.eligibleLeft=3;at.eligibleRight=1;
  at.left.receivingThreats=3;at.left.detached=2;
  at.right.receivingThreats=1;at.right.attachedTE=0;at.right.detached=1;
  if(!wrong){
   const geometry=snap.formationGeometry!;
   geometry.eligibleLeft=3;geometry.eligibleRight=1;
   geometry.atSnapDistribution='3X1';geometry.tripsSide='LEFT';
   geometry.attachedEligibleRight=0;geometry.detachedEligibleLeft=2;
   geometry.detachedEligibleRight=1;
  }
 }else if(wrong){
  const at=x.coach.data.atSnap;
  at.eligibleLeft=3;at.eligibleRight=1;
  at.left.receivingThreats=3;at.left.detached=2;
  at.right.receivingThreats=1;at.right.attachedTE=0;at.right.detached=1;
 }
 return x;
}
const goodCohort=()=>Array.from({length:36},(_,i)=>
 makeCase(i,i<18?'DRONE':'ENDZONE',i%2===0?'TRIPS':'DOUBLES_2X2')
);
describe('P7-G10.43 strict offline stratified scout DEVELOPMENT cohort',()=>{
 it('requires 30 independent snaps, 3 games, 2 supported angles and 2 families',()=>{
  const rows=goodCohort();
  const before=JSON.stringify(rows);
  const result=evaluateScoutDevelopmentCohortP7G1043(rows);
  assert.equal(result.outcome,'DEVELOPMENT_DIAGNOSTIC_THRESHOLDS_MET');
  assert.equal(result.caseCount,36);
  assert.equal(result.distinctGames,3);
  assert.equal(result.correct,36);
  assert.equal(result.wrong,0);
  assert.equal(result.abstained,0);
  assert.equal(result.selectiveExactMatchRate,1);
  assert.equal(result.predictionCoverage,1);
  assert.ok((result.wilson95LowerBound??0)>0.8);
  assert.deepEqual(result.cameraHintGroups.map(x=>[x.label,x.cases]),
   [['ENDZONE',18],['DRONE',18]]);
  assert.equal(result.formationGroups.length,2);
  assert.equal(result.backfieldGroups[0].label,'NONEMPTY');
  assert.equal(result.cameraProvenance,'COACH_PREUPLOAD_HINT_UNVERIFIED');
  assert.equal(result.coachReviewAttestation,'VALIDATED_CONTRACT_NOT_LIVE_DATABASE_CUSTODY');
  assert.equal(result.canDeploy,false);assert.equal(result.canRetrain,false);
  assert.equal(result.canSpend,false);assert.equal(result.canAccessHoldout,false);
  assert.equal(result.canPublishGroundTruth,false);
  assert.equal(result.releaseStatus,'NOT_HOLDOUT_VALIDATED');
  assert.equal(JSON.stringify(rows),before,'evaluator must not rewrite any source');
 });
 it('returns zero-denominator null rather than 100% on empty cohort',()=>{
  const x=evaluateScoutDevelopmentCohortP7G1043([]);
  assert.equal(x.outcome,'EMPTY');
  assert.equal(x.selectiveExactMatchRate,null);
  assert.equal(x.predictionCoverage,null);
  assert.equal(x.wilson95LowerBound,null);
  assert.equal(x.canDeploy,false);
 });
 it('does not hide one difficult or unobservable case by dropping it',()=>{
  const rows=goodCohort();
  rows[0].coach.data.atSnap.direction='UNKNOWN';
  const x=evaluateScoutDevelopmentCohortP7G1043(rows);
  assert.equal(x.caseCount,36);
  assert.equal(x.correct,35);assert.equal(x.abstained,1);
  assert.equal(x.predictionCoverage,35/36);
  assert.equal(x.cameraHintGroups.find(z=>z.label==='DRONE')?.abstained,1);
 });
 it('penalizes false confident labels, even when all eligibility checks pass',()=>{
  const rows=goodCohort();
  // 10 original DOUBLES cases are mislabeled by coach as TRIPS.
  for(let i=1;i<20;i+=2)rows[i]=makeCase(i,i<18?'DRONE':'ENDZONE','TRIPS',true);
  const x=evaluateScoutDevelopmentCohortP7G1043(rows);
  assert.equal(x.caseCount,36);
  assert.equal(x.wrong,10);
  assert.equal(x.correct,26);
  assert.equal(x.outcome,'QUALITY_CONCERNS');
  assert.ok(x.diagnosticReasons.includes('EXACT_MATCH_RATE_BELOW_90_PERCENT'));
  assert.ok(x.cameraHintGroups.some(y=>(y.selectiveExactMatchRate??0)<.85));
  assert.equal(x.canDeploy,false);
 });
 it('identifies underpowered family or camera strata without scoring them as green',()=>{
  const rows=goodCohort();
  for(let i=0;i<36;i++)rows[i].scope.trustedSnap.filmIngestContext={
   cameraAngle:i<35?'DRONE':'TV',
   offenseJerseyColor:'WHITE',defenseJerseyColor:'BLACK',
   source:'COACH_PREUPLOAD'
  };
  const x=evaluateScoutDevelopmentCohortP7G1043(rows);
  assert.equal(x.outcome,'INSUFFICIENT_SUPPORT');
  assert.ok(x.diagnosticReasons.includes('UNDERPOWERED_CAMERA_STRATUM'));
  assert.ok(x.cameraHintGroups.some(t=>t.label==='TV'&&t.cases===1));
 });
 it('unknown and malformed angle metadata never impersonates a validated view',()=>{
  const rows=goodCohort();
  for(let i=0;i<12;i++)rows[i].scope.trustedSnap.filmIngestContext=undefined;
  const x=evaluateScoutDevelopmentCohortP7G1043(rows);
  assert.equal(x.outcome,'INSUFFICIENT_SUPPORT');
  assert.equal(x.cameraHintGroups.find(t=>t.label==='UNKNOWN')?.cases,12);
  assert.ok(x.diagnosticReasons.includes('TOO_MANY_UNKNOWN_COACH_CAMERA_HINTS'));
 });
 it('rejects a duplicated film snap, even with another reviewer or analysis run',()=>{
  const rows=goodCohort();
  const d=makeCase(0,'ENDZONE','TRIPS');
  d.coach.annotationId='ANOTHER-REVIEW';
  rows.push(d);
  assert.throws(()=>evaluateScoutDevelopmentCohortP7G1043(rows),
   /VQC_SCOUT_COHORT_DUPLICATE_SNAP/);
 });
 it('rejects entire cohort for a single HOLDOUT, revoked or unreviewed record',()=>{
  const mutations:Array<(x:Case)=>void>=[
   x=>{(x.coach.data as any).partition='HOLDOUT';},
   x=>{(x.scope.trustedDatasetAttestation as any).partition='HOLDOUT';},
   x=>{(x.scope.trustedDatasetAttestation as any).status='REVOKED';},
   x=>{x.coach.data.reviewState='DRAFT';},
   x=>{x.model.analysisRunId='OLD_RUN';},
   x=>{x.scope.trustedSnap.formationVerification!.geometry={...g(),atSnapDistribution:'3X1'};}
  ];
  for(const mutate of mutations){
   const rows=goodCohort();mutate(rows[13]);
   assert.throws(()=>evaluateScoutDevelopmentCohortP7G1043(rows),
    /VQC_SCOUT_COHORT_DEVELOPMENT_ADMISSION_BLOCKED/);
  }
 });
 it('caps request sizes and refuses a forged row with missing trusted identity',()=>{
  assert.throws(()=>evaluateScoutDevelopmentCohortP7G1043(
   Array.from({length:101},(_,i)=>makeCase(i))),/INVALID_SIZE/);
  const rows=goodCohort();rows[1].scope.trustedSnap.ownerId='';
  assert.throws(()=>evaluateScoutDevelopmentCohortP7G1043(rows),
   /SNAP_IDENTITY_MISSING/);
 });
 it('does not pretend pilot accuracy is real video validation',()=>{
  const x=evaluateScoutDevelopmentCohortP7G1043(goodCohort());
  assert.equal(x.evaluationScope,'OFFLINE_DEVELOPMENT_CONTRACT_ONLY');
  assert.equal(x.releaseStatus,'NOT_HOLDOUT_VALIDATED');
  assert.ok(x.outcome.includes('DIAGNOSTIC'));
 });
});
