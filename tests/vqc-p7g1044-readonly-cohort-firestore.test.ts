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

import type {Firestore} from '@google-cloud/firestore';
import {
 verifyScoutDevelopmentReadAdmissionP7G1044,
 loadAndEvaluateDevelopmentCohortP7G1044
} from '../server/football/scoutDevelopmentFirestoreReadP7G1044';
import {readFileSync} from 'node:fs';

const goodEnv:Record<string,string>={
 VQC_ENVIRONMENT:'staging',
 GCP_PROJECT_ID:'analise-de-videos-vqc-staging',
 GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc-staging',
 VQC_P7G1044_DEVELOPMENT_COHORT_READ:'APPROVED_READ_ONLY_01'
};
const admission=(env=goodEnv,request:unknown={snapIds:['TEST-SNAP']})=>
 verifyScoutDevelopmentReadAdmissionP7G1044({
  env,uid:'TEST-COACH',request
 });
type Fixture=ReturnType<typeof fixture>;
type Store={database:Pick<Firestore,'collection'>;calls:string[]};
function mockStore(data:{
 fixtures?:Fixture[];
 extraAnnotation?:boolean;
 attestationPartition?:'DEVELOPMENT'|'HOLDOUT';
 changedAfterRead?:'snap'|'attestation'|'annotation';
 noAnnotation?:boolean;
}={}):Store{
 const fixtures=data.fixtures??[fixture()];
 const calls:string[]=[];
 const clock=(collection:string,after=false)=>
  ({seconds:100+(data.changedAfterRead===collection&&after?1:0),nanoseconds:500});
 const records=new Map<string,Fixture>();
 for(const x of fixtures)records.set(x.scope.trustedSnap.snapId,x);
 const db:any={
  collection:(name:string)=>{
   calls.push('collection:'+name);
   const doc=(id:string)=>{
    let count=0;
    const ref:any={get:async()=>{
      count++;calls.push('get:'+name+':'+id);
      const record=records.get(id);
      if(name==='snaps')return {
       exists:!!record,data:()=>record?.scope.trustedSnap,
       updateTime:clock('snap',count>1)
      };
      if(name==='formationDatasetAttestations')return {
       exists:!!record,
       data:()=>record?{
        ...record.scope.trustedDatasetAttestation as Record<string,unknown>,
        partition:data.attestationPartition??'DEVELOPMENT'
       }:undefined,
       updateTime:clock('attestation',count>1)
      };
      if(name==='formationOntologyDevelopmentAnnotations'){
       return {
        exists:!!record&&!data.noAnnotation,
        data:()=>record?.coach,
        updateTime:clock('annotation',count>=1),id,ref
       };
      }
      throw Error('UNEXPECTED_DOCUMENT_COLLECTION');
    }};
    return ref;
   };
   const query=(owner='',snap='',limit=0):any=>({
    where:(key:string,op:string,value:string)=>{
     if(op!=='==')throw Error('UNSAFE_QUERY');
     if(key==='ownerId')return query(value,snap,limit);
     if(key==='snapId')return query(owner,value,limit);
     throw Error('UNSAFE_FILTER');
    },
    limit:(n:number)=>query(owner,snap,n),
    get:async()=>{
      calls.push('query:'+name+':'+owner+':'+snap+':'+limit);
      if(name!=='formationOntologyDevelopmentAnnotations'||limit!==2)
       throw Error('UNBOUNDED_QUERY');
      const x=records.get(snap);
      if(!x||x.coach.ownerId!==owner||data.noAnnotation)return {docs:[]};
      const ref=doc(snap);
      const item={id:x.coach.annotationId,ref,data:()=>x.coach,
       exists:true,updateTime:clock('annotation')};
      const list=[item];
      if(data.extraAnnotation)list.push({
       ...item,id:'EXTRA-DUPLICATE',data:()=>({
        ...x.coach,annotationId:'EXTRA-DUPLICATE'
       })
      });
      return {docs:list};
    }
   });
   return {doc,where:query().where};
  }
 };
 return {database:db as Pick<Firestore,'collection'>,calls};
}
describe('P7-G10.44 authenticated bounded Firestore DEVELOPMENT source reader',()=>{
 it('denies route by default and blocks production, CI emulator and paid flags',()=>{
  assert.deepEqual(admission().snapIds,['TEST-SNAP']);
  for(const env of [
   {...goodEnv,VQC_P7G1044_DEVELOPMENT_COHORT_READ:''},
   {...goodEnv,GCP_PROJECT_ID:'analise-de-videos-vqc'},
   {...goodEnv,VQC_ENVIRONMENT:'production'},
   {...goodEnv,FIRESTORE_EMULATOR_HOST:'localhost:8080'},
   {...goodEnv,VQC_VERTEX_PAID_ADMISSION:'APPROVED'},
   {...goodEnv,VQC_S2_LIVE_WRITE_CONFIRM:'S2-WRITE'},
   {}
  ])assert.throws(()=>admission(env),/STAGING_NOT_APPROVED/);
 });
 it('validates strict bounded identifiers and server-derived signed-in UID',()=>{
  for(const request of [
   {},{snapIds:[]},{snapIds:['TEST-SNAP','TEST-SNAP']},
   {snapIds:['a/b']},{snapIds:['ok'],mode:'HOLDOUT'},
   {snapIds:Array.from({length:41},(_,i)=>'S-'+i)}
  ])assert.throws(()=>admission(goodEnv,request),/INVALID_REQUEST/);
  assert.throws(()=>verifyScoutDevelopmentReadAdmissionP7G1044({
   env:goodEnv,uid:'',request:{snapIds:['TEST-SNAP']}
  }),/AUTH_REQUIRED/);
 });
 it('loads a verified DEVELOPMENT snap and returns ONLY aggregates',async()=>{
  const {database,calls}=mockStore();
  const out=await loadAndEvaluateDevelopmentCohortP7G1044({
   db:database,uid:'TEST-COACH',snapIds:['TEST-SNAP']
  });
  assert.equal(out.caseCount,1);
  assert.equal(out.correct,1);
  assert.equal(out.outcome,'INSUFFICIENT_SUPPORT');
  assert.equal(out.canDeploy,false);
  assert.equal(out.canSpend,false);
  assert.equal(out.canAccessHoldout,false);
  assert.equal(out.releaseStatus,'NOT_HOLDOUT_VALIDATED');
  assert.doesNotMatch(JSON.stringify(out),/TEST-SNAP|TEST-COACH|gs:\/\/|COACH-DEV/);
  const attest=calls.findIndex(x=>x.startsWith('get:formationDatasetAttestations'));
  const anno=calls.findIndex(x=>x.startsWith('query:formationOntologyDevelopmentAnnotations'));
  assert.ok(attest>=0&&anno>attest,'attestation must be read BEFORE annotations');
  assert.ok(calls.filter(x=>x.startsWith('query:formationOntologyDevelopmentAnnotations'))
   .every(x=>x.endsWith(':2')),'hard query limit 2');
 });
 it('checks the ownership before even reading a dataset attestation',async()=>{
  const {database,calls}=mockStore();
  await assert.rejects(loadAndEvaluateDevelopmentCohortP7G1044({
   db:database,uid:'OTHER-COACH',snapIds:['TEST-SNAP']
  }),/SNAP_NOT_OWNED_OR_MISSING/);
  assert.ok(!calls.some(x=>x.includes('formationDatasetAttestations')));
  assert.ok(!calls.some(x=>x.includes('formationOntologyDevelopmentAnnotations')));
 });
 it('rejects HOLDOUT before reading the human annotation collection',async()=>{
  const {database,calls}=mockStore({attestationPartition:'HOLDOUT'});
  await assert.rejects(loadAndEvaluateDevelopmentCohortP7G1044({
   db:database,uid:'TEST-COACH',snapIds:['TEST-SNAP']
  }),/DATASET_NOT_APPROVED/);
  assert.ok(!calls.some(x=>x.includes('formationOntologyDevelopmentAnnotations')));
 });
 it('rejects missing, ambiguous or stale human annotations',async()=>{
  for(const options of [{noAnnotation:true},{extraAnnotation:true}]){
   const {database}=mockStore(options);
   await assert.rejects(loadAndEvaluateDevelopmentCohortP7G1044({
    db:database,uid:'TEST-COACH',snapIds:['TEST-SNAP']
   }),/ANNOTATION_MISSING_OR_AMBIGUOUS/);
  }
  const x=fixture();x.coach.data.reviewState='DRAFT';
  const {database}=mockStore({fixtures:[x]});
  await assert.rejects(loadAndEvaluateDevelopmentCohortP7G1044({
   db:database,uid:'TEST-COACH',snapIds:['TEST-SNAP']
  }),/COACH_REVIEW_INVALID/);
 });
 it('rejects concurrent changes in snapshot, attestation or coach reference',async()=>{
  for(const changedAfterRead of ['snap','attestation','annotation'] as const){
   const {database}=mockStore({changedAfterRead});
   await assert.rejects(loadAndEvaluateDevelopmentCohortP7G1044({
    db:database,uid:'TEST-COACH',snapIds:['TEST-SNAP']
   }),/CHANGED_DURING_SCAN/,changedAfterRead);
  }
 });
 it('accepts multiple independently owned snaps without multi-tenant expansion',async()=>{
  const x=fixture(),y=fixture();
  const id='SNAP-SECOND';
  y.scope.trustedSnap.snapId=id;y.scope.snapId=id;
  y.coach.snapId=id;y.coach.annotationId=id;y.coach.data.lineage.snapId=id;
  y.model.snapId=id;
  (y.scope.trustedDatasetAttestation as {snapId:string}).snapId=id;
  // The immutable annotation ID of first must match its Firestore ref.
  const {database}=mockStore({fixtures:[x,y]});
  const out=await loadAndEvaluateDevelopmentCohortP7G1044({
   db:database,uid:'TEST-COACH',snapIds:['TEST-SNAP',id]
  });
  assert.equal(out.caseCount,2);
  assert.equal(out.correct,2);
  assert.equal(out.canDeploy,false);
 });
 it('has no mutation, media downloads or provider calls on read path',()=>{
  const source=readFileSync(new URL(
   '../server/football/scoutDevelopmentFirestoreReadP7G1044.ts',
   import.meta.url),'utf8');
  assert.match(source,/\.limit\(2\)\.get\(\)/);
  assert.doesNotMatch(source,/db\.runTransaction|\.create\(|\.update\(|\.delete\(|\.set\(|generateContent\(|download\(/);
  const api=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  assert.match(api,/\/benchmark\/scout-development-cohort/);
  assert.match(api,/verifyScoutDevelopmentReadAdmissionP7G1044/);
 });
});
