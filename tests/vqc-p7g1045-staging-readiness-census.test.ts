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

import {
 verifyScoutReadinessAdmissionP7G1045,
 inspectScoutDevelopmentReadinessP7G1045
} from '../server/football/scoutDevelopmentReadinessP7G1045';

const readinessEnv:Record<string,string>={
 ...goodEnv,GCP_PROJECT_NUMBER:'86434161634',
 VQC_P7G1045_DEVELOPMENT_DISCOVERY:'APPROVED_READ_ONLY_01'
};
const scan=(env=readinessEnv,request:unknown={})=>
 verifyScoutReadinessAdmissionP7G1045({env,uid:'TEST-COACH',request});
function readinessStore(fixtures:Fixture[],options:{
 attestationPartition?:'DEVELOPMENT'|'HOLDOUT';
 foreignFirst?:boolean;
 fakeExtraList?:boolean;
}={}){
 const base=mockStore({fixtures,attestationPartition:options.attestationPartition});
 const calls=base.calls;
 const records=fixtures.map(x=>({
  id:x.scope.trustedSnap.snapId,
  data:()=>x.scope.trustedSnap
 })).sort((a,b)=>a.id.localeCompare(b.id));
 if(options.foreignFirst&&records.length)records[0].data=()=>({
  ...fixtures[0].scope.trustedSnap,ownerId:'FOREIGN-COACH'
 });
 const db:any={collection:(name:string)=>{
  if(name!=='snaps')return base.database.collection(name);
  const col=base.database.collection(name);
  return {...col,where:(key:string,op:string,value:string)=>{
   calls.push('where:'+name+':'+key+':'+op+':'+value);
   if(key!=='ownerId'||op!=='=='||value!=='TEST-COACH')
    throw Error('UNSCOPED_OWNER_QUERY');
   return {orderBy:(_field:unknown)=>({
    limit:(n:number)=>({
     get:async()=>{
      calls.push('snaps-owner-bounded-limit:'+n);
      const rows=records.slice(0,n);
      if(options.fakeExtraList)rows.push(...records.slice(0,1));
      return {docs:rows};
     }
    })
   })};
  }};
 }};
 return {db:db as Pick<Firestore,'collection'>,calls};
}
function makeOwnedCase(i:number):Fixture{
 const x=fixture(),id='DEV-SNAP-'+String(i).padStart(3,'0');
 x.scope.trustedSnap.snapId=id;
 x.scope.snapId=id;
 x.coach.snapId=id;
 x.coach.annotationId=id;
 x.coach.data.lineage.snapId=id;
 x.model.snapId=id;
 (x.scope.trustedDatasetAttestation as {snapId:string}).snapId=id;
 return x;
}
describe('P7-G10.45 strictly gated staging owner-readiness diagnostic',()=>{
 it('requires explicit staging enablement/project number and an EMPTY request',()=>{
  assert.deepEqual(scan(),{uid:'TEST-COACH'});
  for(const invalid of [
   {...readinessEnv,VQC_P7G1045_DEVELOPMENT_DISCOVERY:''},
   {...readinessEnv,GCP_PROJECT_ID:'analise-de-videos-vqc'},
   {...readinessEnv,GCP_PROJECT_NUMBER:'706973594445'},
   {...readinessEnv,VQC_ENVIRONMENT:'production'},
   {...readinessEnv,FIRESTORE_EMULATOR_HOST:'localhost:8080'},
   {...readinessEnv,VQC_VERTEX_PAID_ADMISSION:'ENABLED'},
   {...readinessEnv,VQC_S2_LIVE_WRITE_CONFIRM:'WRITE'},
   {...readinessEnv,VITE_FIREBASE_PROJECT_ID:'analise-de-videos-vqc'}
  ])assert.throws(()=>scan(invalid),/STAGING_NOT_APPROVED/);
  for(const req of [{ownerId:'TEST-COACH'}, {partition:'DEVELOPMENT'},
   {snapIds:['DEV-SNAP']},null,[],true])
   assert.throws(()=>scan(readinessEnv,req),/NO_USER_SCOPES_ALLOWED/);
  assert.throws(()=>verifyScoutReadinessAdmissionP7G1045({
   env:readinessEnv,uid:'',request:{}
  }),/AUTH_REQUIRED/);
 });
 it('never treats zero scanned owner metadata as measured model accuracy',async()=>{
  const {db,calls}=readinessStore([]);
  const result=await inspectScoutDevelopmentReadinessP7G1045({
   db,uid:'TEST-COACH'
  });
  assert.equal(result.state,'NO_SNAP_DOCUMENTS_OBSERVED');
  assert.equal(result.scannedSnaps,0);
  assert.equal(result.currentComparableReviewedSnaps,0);
  assert.equal(result.actualVisualAccuracyMeasured,false);
  assert.equal(result.estimatedFullDatasetSize,null);
  assert.equal(result.canDeploy,false);
  assert.deepEqual(calls.filter(x=>x.includes('formationDatasetAttestations')),[]);
 });
 it('counts one independently coach-reviewed current comparable DEV case',async()=>{
  const {db,calls}=readinessStore([fixture()]);
  const report=await inspectScoutDevelopmentReadinessP7G1045({
   db,uid:'TEST-COACH'
  });
  assert.equal(report.scannedSnaps,1);
  assert.equal(report.approvedDevelopmentSnaps,1);
  assert.equal(report.currentComparableReviewedSnaps,1);
  assert.equal(report.excludedByDatasetGate,0);
  assert.equal(report.coverageIsComplete,true);
  assert.equal(report.canInvokeVertex,false);
  assert.equal(report.effectiveReadOnlyIamVerified,false);
  assert.ok(calls.includes('snaps-owner-bounded-limit:21'));
  assert.ok(calls.includes('where:snaps:ownerId:==:TEST-COACH'));
  assert.doesNotMatch(JSON.stringify(report),/TEST-SNAP|TEST-COACH|gs:\/\//);
 });
 it('holds back HOLDOUT before any annotation reads and does not count as eligible',async()=>{
  const {db,calls}=readinessStore([fixture()],{
   attestationPartition:'HOLDOUT'
  });
  const report=await inspectScoutDevelopmentReadinessP7G1045({
   db,uid:'TEST-COACH'
  });
  assert.equal(report.excludedByDatasetGate,1);
  assert.equal(report.approvedDevelopmentSnaps,0);
  assert.equal(report.currentComparableReviewedSnaps,0);
  assert.equal(calls.some(x=>x.includes('formationOntologyDevelopmentAnnotations')),false);
 });
 it('reports capped prefix as incomplete even with synthetically perfect fixtures',async()=>{
  const fixtures=Array.from({length:21},(_,i)=>makeOwnedCase(i));
  const {db}=readinessStore(fixtures,{attestationPartition:'HOLDOUT'});
  const report=await inspectScoutDevelopmentReadinessP7G1045({
   db,uid:'TEST-COACH'
  });
  assert.equal(report.scannedSnaps,20);
  assert.equal(report.state,'SCAN_WINDOW_EXHAUSTED');
  assert.equal(report.coverageIsComplete,false);
  assert.equal(report.estimatedFullDatasetSize,null);
  assert.equal(report.excludedByDatasetGate,20);
 });
 it('rejects injected cross-owner list results, not attempting attestation',async()=>{
  const {db,calls}=readinessStore([fixture()],{foreignFirst:true});
  await assert.rejects(inspectScoutDevelopmentReadinessP7G1045({
   db,uid:'TEST-COACH'
  }),/OWNER_OR_ORDER_INVALID/);
  assert.equal(calls.some(x=>x.includes('formationDatasetAttestations')),false);
 });
 it('does not silently accept Firestore returning more than bounded limit',async()=>{
  const fixtures=Array.from({length:21},(_,i)=>makeOwnedCase(i));
  const {db}=readinessStore(fixtures,{fakeExtraList:true});
  await assert.rejects(inspectScoutDevelopmentReadinessP7G1045({
   db,uid:'TEST-COACH'
  }),/QUERY_NOT_BOUNDED/);
 });
 it('route never publishes details or handles user-controlled staging selectors',()=>{
  const source=readFileSync(new URL(
   '../server/football/scoutDevelopmentReadinessP7G1045.ts',import.meta.url
  ),'utf8');
  assert.match(source,/\.limit\(VQC_COHORT_READINESS_SCAN_LIMIT_P7G1045\+1\)/);
  assert.match(source,/assessDevelopmentPartitionAttestation/);
  assert.match(source,/loadAndEvaluateDevelopmentCohortP7G1044/);
  assert.doesNotMatch(source,/runTransaction\(|\.delete\(|\.create\(|generateContent\(|\.set\(/);
  const routes=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  const i=routes.indexOf("router.post('/benchmark/scout-development-readiness'");
  assert.ok(i>routes.indexOf('router.use(requireAuth)'));
  const block=routes.slice(i,i+1000);
  assert.match(block,/verifyScoutReadinessAdmissionP7G1045/);
  assert.doesNotMatch(block,/res\.json\(snap|req\.body\.ownerId/);
 });
});
