import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import type {SnapMaster,FormationGeometry,FormationVerificationRecord}
 from '../server/types/football';
import {projectScoutPresentationP7G1041}
 from '../server/football/scoutPresentationProvenanceP7G1041';

const bucket='synthetic-development';
const geometry=():FormationGeometry=>({
 classificationMoment:'AT_SNAP',
 atSnapDistribution:'3X1',eligibleLeft:3,eligibleRight:1,
 backfieldEligibleCount:1,attachedEligibleLeft:1,attachedEligibleRight:0,
 detachedEligibleLeft:2,detachedEligibleRight:1,
 emptyBackfield:false,tripsSide:'LEFT',bunchSide:'UNKNOWN',
 stackSide:'UNKNOWN',nubSide:'UNKNOWN',presentation:'NORMAL',
 evidenceFrameIndices:[0,1],confidence:'HIGH',notes:[]
});
const verification=(g:FormationGeometry):FormationVerificationRecord=>({
 status:'VERIFIED',agreesWithFilmTagger:true,
 correctedFormationFamily:'TRIPS',correctedFormation:'TRIPS LEFT',
 geometry:g,issues:[],explanation:'synthetic test observation',
 modelName:'synthetic',promptVersion:'synthetic',schemaVersion:'synthetic',
 evidenceVersion:5,analysisRunId:'RUN-123',verifiedAt:'2026-10-26T00:00:00.000Z'
});
const snap=():SnapMaster=>{
 const g=geometry();
 return {
  snapId:'SYNTHETIC-SNAP-01',ownerId:'SYNTHETIC-COACH',
  gameId:'SYNTHETIC-GAME',currentAnalysisRunId:'RUN-123',
  segmentationStatus:'COACH_CONFIRMED',evidenceVersion:5,
  snapMomentSeconds:2,formationGeometry:g,
  formationVerification:verification(g),
  extractedFrames:[
   {index:0,phase:'PRE-SNAP',timestampSeconds:1.7,
    offsetFromSnapSeconds:-0.3,label:'untrusted',
    storageBucket:bucket,storageObjectPath:'f0.jpg',
    gcsUri:'gs://'+bucket+'/f0.jpg',evidenceVersion:5},
   {index:1,phase:'SNAP',timestampSeconds:2,
    offsetFromSnapSeconds:0,label:'untrusted',
    storageBucket:bucket,storageObjectPath:'f1.jpg',
    gcsUri:'gs://'+bucket+'/f1.jpg',evidenceVersion:5}
  ],
  classificationEvidence:{
   formationFamily:{value:'TRIPS',confidence:'HIGH',
    provenance:'FORMATION_VERIFIER',sourceObservationIds:['OBS1']}
  }
 } as unknown as SnapMaster;
};
describe('P7-G10.41 additive live-scout projection: AI provenance, NEVER truth',()=>{
 it('shows frame-cited current-run geometry but nothing resembling coach ground truth',()=>{
  const s=snap(),before=JSON.stringify(s);
  const r=projectScoutPresentationP7G1041(s);
  assert.equal(r.state,'CURRENT_AI_GEOMETRY_ONLY');
  assert.equal(r.inputSource,'SINGLE_CURRENT_AI_VERIFIER');
  assert.equal(r.fieldEvidence.geometryFamily.value,'TRIPS');
  assert.equal(r.fieldEvidence.distribution.value,'3X1');
  assert.equal(r.fieldEvidence.distribution.source,'FORMATION_VERIFIER');
  assert.deepEqual(r.fieldEvidence.distribution.evidenceFrameIndices,[0,1]);
  assert.equal(r.fieldEvidence.distribution.analysisRunId,'RUN-123');
  assert.equal(r.fieldEvidence.distribution.evidenceVersion,5);
  assert.equal(r.fieldEvidence.geometryFamily.certainty,'AI_PROVISIONAL');
  for(const field of ['strengthSide','attachedSurface','personnel','motion','coverage'] as const){
   assert.equal(r.fieldEvidence[field].value,'UNKNOWN');
   assert.equal(r.fieldEvidence[field].source,'NOT_ESTABLISHED');
  }
  assert.equal(r.coachReviewed,false);
  assert.equal(r.eligibleForTendencyAggregation,false);
  assert.equal(r.verifiedGroundTruth,false);
  assert.equal(r.canOverrideLegacyClassification,false);
  assert.equal(JSON.stringify(s),before,'no mutation of persisted legacy snap');
 });
 it('shows backfield EMPTY without assuming offense-relative screen side',()=>{
  const s=snap();
  const g={...s.formationGeometry!,atSnapDistribution:'3X2' as const,
   eligibleLeft:3,eligibleRight:2,backfieldEligibleCount:0,
   emptyBackfield:true,detachedEligibleRight:2};
  s.formationGeometry=g;
  s.formationVerification={...s.formationVerification!,geometry:g};
  const result=projectScoutPresentationP7G1041(s);
  assert.equal(result.state,'CURRENT_AI_GEOMETRY_ONLY');
  assert.equal(result.fieldEvidence.geometryFamily.value,'THREE_BY_TWO');
  assert.equal(result.fieldEvidence.backfield.value,'EMPTY');
  assert.equal(result.fieldEvidence.strengthSide.value,'UNKNOWN');
 });
 it('fails closed on stale analysis, contested review, missing frames and unconfirmed T=0',()=>{
  const changes:Array<(s:SnapMaster)=>void>=[
   s=>{s.segmentationStatus='AI_ASSISTED';},
   s=>{s.formationVerification!.analysisRunId='RUN-OLD';},
   s=>{s.formationVerification!.evidenceVersion=4;},
   s=>{s.formationVerification!.status='CONTESTED';},
   s=>{s.formationVerification=undefined;},
   s=>{s.extractedFrames=[];},
   s=>{s.extractedFrames![1].phase='POST-SNAP DEVELOPMENT' as never;},
   s=>{s.extractedFrames![1].evidenceVersion=3;},
   s=>{s.formationGeometry!.evidenceFrameIndices=[999];},
   s=>{s.formationGeometry!.atSnapDistribution='2X2';},
   s=>{s.currentAnalysisRunId=null;}
  ];
  for(const change of changes){
   const s=snap();change(s);
   const result=projectScoutPresentationP7G1041(s);
   assert.equal(result.state,'NOT_ESTABLISHED');
   assert.equal(result.fieldEvidence.geometryFamily.value,'UNKNOWN');
   assert.equal(result.eligibleForTendencyAggregation,false);
  }
 });
 it('does not silently accept six eligible threats or contradicting backfield',()=>{
  const s=snap();
  const g={...s.formationGeometry!,atSnapDistribution:'3X3' as never,
   eligibleRight:3,backfieldEligibleCount:0};
  s.formationGeometry=g;s.formationVerification={...s.formationVerification!,geometry:g};
  const out=projectScoutPresentationP7G1041(s);
  assert.equal(out.state,'NOT_ESTABLISHED');
  assert.equal(out.fieldEvidence.distribution.value,'UNKNOWN');
 });
 it('Advance Scout uses derived read-only panel and does not add counts to tendencies',()=>{
  const ui=readFileSync(new URL('../src/pages/AdvanceScout.tsx',import.meta.url),'utf8');
  assert.match(ui,/projectScoutPresentationP7G1041\(s\)/);
  assert.match(ui,/eligible for game-plan statistics/i);
  assert.match(ui,/report\.fieldEvidence\[fieldName\]/);
  assert.match(ui,/coach verified/i);
  assert.match(ui,/\.slice\(0, 8\)/);
  const pure=readFileSync(new URL(
   '../server/football/scoutPresentationProvenanceP7G1041.ts',import.meta.url),'utf8');
  assert.doesNotMatch(pure,/runTransaction|tx\.set\(|tx\.update\(|tx\.create\(|generateContent\(/);
 });
});
