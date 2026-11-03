import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {VisualBenchmarkReport} from '../server/analytics/visualBenchmark';
import {
 buildDevelopmentVisualCohortScorecard,VQC_P7G1017_CONTRACT,
 type VisualCohortInput
} from '../server/football/developmentVisualCohortP7G1017';

function synthetic(n:number):VisualCohortInput{
 const frames=Array.from({length:3},(_,i)=>({
   frameIndex:i,cameraState:i===1?'PAN' as const:'STATIC' as const,
   goldCount:22,predictionCount:22,truePositive:22,falsePositive:0,falseNegative:0,
   matchedIoUs:Array(22).fill(0.75) as number[],
   visibilityMisses:{CLEAR:0,PARTIAL:0,HEAVILY_OCCLUDED:0}
 }));
 const snapId='SYNTHETIC-SNAP-'+n;
 const report:VisualBenchmarkReport={
   version:'VQC-7.3.3-DEVELOPMENT-BENCHMARK-01',
   purpose:'OFFLINE_DEVELOPMENT_EVALUATION_ONLY',split:'DEVELOPMENT',
   status:'MEASURED_WITH_HUMAN_REFERENCE',snapId,evidenceVersion:1,
   analysisRunId:'SYNTHETIC-RUN-'+n,detectorId:'SYNTHETIC-DET',
   detectorVersion:'SYNTHETIC-V1',reviewerId:'SYNTHETIC-COACH',
   evaluatedFrames:3,annotatedObjects:66,predictedObjects:66,
   truePositive:66,falsePositive:0,falseNegative:0,
   precision:1,recall:1,f1:1,meanMatchedIoU:0.75,
   annotationProvenance:{manuallyDrawn:66,copiedAndIndividuallyVerified:0},
   identity:{goldConsecutiveOpportunities:44,comparablePairs:44,
     switches:0,switchRate:0,unmatchedOpportunities:0},
   frames,canUseInTacticalAnalysis:false,automaticMotionApproval:false,
   footballMotion:'NOT_EVALUATED',evaluationCaveats:['Synthetic only']
 };
 return {identity:{
     ownerId:'SYNTHETIC-OWNER',
     gameId:'SYNTHETIC-GAME-'+(n%5),
     canonicalSnapId:snapId,
     // Five videos reused across many distinct canonical snaps is valid.
     sourceVideoSha256:(n%5).toString(16).repeat(64),
     cameraAngle:n%2===0?'SIDELINE':'ENDZONE'
   },report};
}
const group=()=>Array.from({length:50},(_,i)=>synthetic(i));
const gate=(rows:VisualCohortInput[])=>buildDevelopmentVisualCohortScorecard(rows);
describe('P7-G10.17 multi-game and cross-camera offline visual readiness',()=>{
 it('keeps empty metrics unknown, never declares an empty pilot accurate',()=>{
   const r=gate([]);
   assert.equal(r.aggregate.precision,null);
   assert.equal(r.aggregate.recall,null);
   assert.equal(r.aggregate.f1,null);
   assert.equal(r.identity.coverage,null);
   assert.equal(r.identity.switchRate,null);
   assert.equal(r.pilotGate,'BELOW_PILOT_THRESHOLDS');
   assert.ok(r.gates.some(g=>g.code==='INSUFFICIENT_SNAPS'));
 });
 it('a synthetic diverse pilot passes provisional study gates but NEVER production',()=>{
   const r=gate(group());
   assert.equal(r.contract,VQC_P7G1017_CONTRACT);
   assert.equal(r.certification,'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT');
   assert.equal(r.partition,'DEVELOPMENT');
   assert.equal(r.pilotGate,'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED');
   assert.deepEqual(r.gates,[]);
   assert.equal(r.distinctSnaps,50);
   assert.equal(r.distinctGames,5);
   assert.equal(r.cameraAngles,2);
   assert.equal(r.distinctSourceVideoHashes,5);
   assert.equal(r.aggregate.annotated,3300);
   assert.equal(r.aggregate.tp,3300);
   assert.equal(r.aggregate.count,150);
   assert.equal(r.cameraAnglesBreakdown.reduce((n,s)=>n+s.count,0),150);
   assert.equal(r.cameraStateBreakdown.reduce((n,s)=>n+s.count,0),150);
   assert.equal(r.identity.consecutiveOpportunities,2200);
   assert.equal(r.identity.comparablePairs,2200);
   assert.equal(r.identity.coverage,1);
   assert.equal(r.identity.switchRate,0);
 });
 it('rejects duplicate canonical snap even if repeat has a distinct run',()=>{
   const first=synthetic(1),copy=synthetic(1);
   copy.report.analysisRunId='DIFFERENT-RUN';
   assert.throws(()=>gate([first,copy]),/COHORT_DUPLICATE_CANONICAL_SNAP/);
 });
 it('does not reject a second distinct snap from the same source video',()=>{
   const rows=[synthetic(0),synthetic(5)];
   assert.equal(rows[0].identity.sourceVideoSha256,rows[1].identity.sourceVideoSha256);
   assert.equal(gate(rows).distinctSourceVideoHashes,1);
   assert.equal(gate(rows).distinctSnaps,2);
 });
 it('requires independently sampled games and camera angles',()=>{
   const rows=group();
   for(const row of rows){
     row.identity.gameId='SYNTHETIC-ONE-GAME';
     row.identity.cameraAngle='SIDELINE';
   }
   const r=gate(rows);
   assert.ok(r.gates.some(g=>g.code==='INSUFFICIENT_GAMES'));
   assert.ok(r.gates.some(g=>g.code==='INSUFFICIENT_CAMERA_ANGLES'));
 });
 it('does not equate zero ID switches with reliable identity coverage',()=>{
   const rows=group();
   for(const row of rows){
     row.report.identity.comparablePairs=1;
     row.report.identity.unmatchedOpportunities=43;
     row.report.identity.switchRate=0;
   }
   const r=gate(rows);
   assert.equal(r.identity.switchRate,0);
   assert.equal(r.identity.coverage,0.02273);
   assert.ok(r.gates.some(g=>g.code==='LOW_IDENTITY_COVERAGE'));
 });
 it('reports high ID switching even while detection F1 is perfect',()=>{
   const rows=group();
   for(const row of rows){
     row.report.identity.switches=10;
     row.report.identity.switchRate=Number((10/44).toFixed(5));
   }
   const r=gate(rows);
   assert.equal(r.aggregate.f1,1);
   assert.ok(r.identity.switchRate!>0.20);
   assert.ok(r.gates.some(g=>g.code==='HIGH_IDENTITY_SWITCH_RATE'));
 });
 it('does not hide missed players in aggregate or camera slice',()=>{
   const rows=group();
   for(const row of rows){
     for(const frame of row.report.frames){
       frame.truePositive=1;
       frame.falseNegative=21;
       frame.matchedIoUs=[0.75];
       frame.visibilityMisses={CLEAR:10,PARTIAL:10,HEAVILY_OCCLUDED:1};
     }
     row.report.truePositive=3;
     row.report.falseNegative=63;
     row.report.precision=1;
     row.report.recall=Number((3/66).toFixed(5));
     row.report.f1=Number((2*(3/66)/(1+3/66)).toFixed(5));
     row.report.meanMatchedIoU=0.75;
     // One detection in each adjacent frame provides at most two comparable
     // athlete transitions; do not report 44 artificially completed tracks.
     row.report.identity.comparablePairs=2;
     row.report.identity.unmatchedOpportunities=42;
   }
   // The fake fixture kept prediction counts at 22 (a bad report): fail closed.
   assert.throws(()=>gate(rows),/COHORT_INCONSISTENT_FRAME_COUNTS/);
   for(const row of rows){
     for(const frame of row.report.frames){
       frame.predictionCount=1;
       frame.falsePositive=0;
     }
     row.report.predictedObjects=3;
   }
   const r=gate(rows);
   assert.ok(r.gates.some(g=>g.code==='LOW_RECALL'));
   assert.equal(r.missedGoldByVisibility.CLEAR,1500);
   assert.equal(r.aggregate.fn,3150);
 });
 it('rejects fabricated summary improvements over frame-level truth',()=>{
   const row=synthetic(1);
   row.report.f1=1.1;
   assert.throws(()=>gate([row]),/COHORT_INCONSISTENT_REPORT_SUMMARY/);
 });
 it('rejects disappearing frames, duplicated frames and inconsistent identities',()=>{
   const a=synthetic(1);a.report.frames.pop();
   assert.throws(()=>gate([a]),/COHORT_UNVERIFIED_DEVELOPMENT_REPORT/);
   const b=synthetic(2);b.report.frames[1].frameIndex=0;
   assert.throws(()=>gate([b]),/COHORT_DUPLICATE_FRAME/);
   const c=synthetic(3);c.report.identity.comparablePairs=50;
   assert.throws(()=>gate([c]),/COHORT_INCONSISTENT_IDENTITY_COVERAGE/);
 });
 it('rejects fabricated split, football promotion or caller metadata mismatch',()=>{
   const a=synthetic(1);a.report.split='HOLDOUT' as 'DEVELOPMENT';
   assert.throws(()=>gate([a]),/COHORT_UNVERIFIED_DEVELOPMENT_REPORT/);
   const b=synthetic(2);b.report.canUseInTacticalAnalysis=true as false;
   assert.throws(()=>gate([b]),/COHORT_UNVERIFIED_DEVELOPMENT_REPORT/);
   const c=synthetic(3);c.identity.canonicalSnapId='SOMETHING-ELSE';
   assert.throws(()=>gate([c]),/COHORT_INVALID_OR_UNBOUND_SNAP_IDENTITY/);
 });
 it('does not count missed annotated bodies as precision or silently discard missed clear athletes',()=>{
   const a=synthetic(1);a.report.frames[0].visibilityMisses.CLEAR=1;
   assert.throws(()=>gate([a]),/COHORT_INVALID_VISIBILITY_MISSES/);
 });
 it('rejects nonsensical policy, unsafe IoU and corrupt metrics',()=>{
   const a=synthetic(1);a.report.frames[0].matchedIoUs[0]=0.1;
   assert.throws(()=>gate([a]),/COHORT_INVALID_MATCH_IOU/);
   assert.throws(()=>buildDevelopmentVisualCohortScorecard(group(),{
     ...{
       minSnaps:50,minGames:5,minCameraAngles:2,minAnnotatedObjects:500,
       minIdentityOpportunities:100,minIdentityComparableCoverage:0.8,
       minDetectionPrecision:0.8,minDetectionRecall:0.8,maxIdentitySwitchRate:0.05
     },minGames:0
   }),/COHORT_INVALID_INPUT_OR_POLICY/);
 });
 it('does not mutate signed evaluator inputs',()=>{
   const rows=group(),before=JSON.stringify(rows);
   gate(rows);
   assert.equal(JSON.stringify(rows),before);
 });
});
