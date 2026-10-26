import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {VisualBenchmarkReport} from '../server/analytics/visualBenchmark';
import type {VisualCohortInput} from '../server/football/developmentVisualCohortP7G1017';
import {
  buildDevelopmentVisualGameReview,VQC_P7G1018_CONTRACT
} from '../server/football/developmentVisualReviewP7G1018';

const round=(v:number)=>Number(v.toFixed(5));
function synthetic(n:number):VisualCohortInput{
  const frames=Array.from({length:3},(_,i)=>({
    frameIndex:i,cameraState:i===1?'PAN' as const:'STATIC' as const,
    goldCount:22,predictionCount:22,truePositive:22,falsePositive:0,falseNegative:0,
    matchedIoUs:Array(22).fill(0.8) as number[],
    visibilityMisses:{CLEAR:0,PARTIAL:0,HEAVILY_OCCLUDED:0}
  }));
  const snapId='SYNTHETIC-SNAP-'+n;
  const report:VisualBenchmarkReport={
    version:'VQC-7.3.3-DEVELOPMENT-BENCHMARK-01',
    purpose:'OFFLINE_DEVELOPMENT_EVALUATION_ONLY',split:'DEVELOPMENT',
    status:'MEASURED_WITH_HUMAN_REFERENCE',snapId,evidenceVersion:1,
    analysisRunId:'SYNTHETIC-RUN-'+n,detectorId:'SYNTHETIC-DETECTOR',
    detectorVersion:'SYNTHETIC-1',reviewerId:'SYNTHETIC-COACH',
    evaluatedFrames:3,annotatedObjects:66,predictedObjects:66,
    truePositive:66,falsePositive:0,falseNegative:0,
    precision:1,recall:1,f1:1,meanMatchedIoU:0.8,
    annotationProvenance:{manuallyDrawn:66,copiedAndIndividuallyVerified:0},
    identity:{goldConsecutiveOpportunities:44,comparablePairs:44,
      switches:0,switchRate:0,unmatchedOpportunities:0},
    frames,canUseInTacticalAnalysis:false,automaticMotionApproval:false,
    footballMotion:'NOT_EVALUATED',evaluationCaveats:['SYNTHETIC']
  };
  return {identity:{
    ownerId:'SYNTHETIC-OWNER',gameId:'GAME-'+(n%5),canonicalSnapId:snapId,
    sourceVideoSha256:(n%5).toString(16).repeat(64),
    cameraAngle:n%2===0?'SIDELINE':'ENDZONE'
  },report};
}
const cohort=()=>Array.from({length:50},(_,i)=>synthetic(i));
function degrade(record:VisualCohortInput, switches=0){
  const r=record.report;
  for(const f of r.frames){
    f.predictionCount=8;f.truePositive=8;f.falseNegative=14;
    f.matchedIoUs=Array(8).fill(0.8);
    f.visibilityMisses={CLEAR:10,PARTIAL:3,HEAVILY_OCCLUDED:1};
  }
  r.truePositive=24;r.falseNegative=42;r.predictedObjects=24;
  r.precision=1;r.recall=round(24/66);r.f1=round(2*r.recall/(1+r.recall));
  r.identity.comparablePairs=16;
  r.identity.unmatchedOpportunities=28;
  r.identity.switches=switches;
  r.identity.switchRate=round(switches/16);
}
describe('P7-G10.18 per-game visual diagnostics and coach review queue',()=>{
 it('never makes an empty pilot or empty queue a production certificate',()=>{
   const r=buildDevelopmentVisualGameReview([]);
   assert.equal(r.contract,VQC_P7G1018_CONTRACT);
   assert.equal(r.certification,'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT');
   assert.equal(r.status,'BELOW_PILOT_THRESHOLDS');
   assert.equal(r.macroGameRecall,null);
   assert.equal(r.worstGameRecall,null);
   assert.equal(r.worstCameraRecall,null);
   assert.equal(r.review.totalFindings,0);
 });
 it('preserves a qualified synthetic pilot as explicitly NOT release-certified',()=>{
   const r=buildDevelopmentVisualGameReview(cohort());
   assert.equal(r.status,'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED');
   assert.equal(r.partition,'DEVELOPMENT');
   assert.equal(r.games.length,5);
   assert.equal(r.macroGameRecall,1);
   assert.equal(r.worstGameRecall,1);
   assert.equal(r.worstCameraRecall,1);
   assert.equal(r.review.totalFindings,0);
   assert.equal(r.games.reduce((n,g)=>n+g.snapCount,0),50);
   assert.ok(r.games.every(g=>g.cameraAngles.length===2));
 });
 it('exposes a terrible game hidden by a passing overall micro score',()=>{
   const rows=cohort();
   // Exactly 10/50 snaps belong to GAME-0.
   for(const row of rows)if(row.identity.gameId==='GAME-0')degrade(row,1);
   const r=buildDevelopmentVisualGameReview(rows);
   assert.equal(r.cohort.pilotGate,'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED',
     'overall P7G10.17 can still pass even with a badly detected game');
   assert.ok(r.cohort.aggregate.recall!>0.8);
   assert.ok(r.macroGameRecall!<0.9);
   assert.ok(r.worstGameRecall!<0.4);
   assert.ok(r.robustnessGates.some(x=>
     x.code==='LOW_WORST_GAME_RECALL'&&x.group.includes('GAME-0')));
   assert.equal(r.status,'BELOW_PILOT_THRESHOLDS');
 });
 it('includes both camera angles when camera-specific failures are concentrated',()=>{
   const rows=cohort();
   for(const row of rows)if(row.identity.cameraAngle==='ENDZONE')degrade(row);
   const r=buildDevelopmentVisualGameReview(rows);
   assert.ok(r.worstCameraRecall!<0.5);
   assert.ok(r.robustnessGates.some(x=>
     x.code==='LOW_WORST_CAMERA_RECALL'&&x.group==='ENDZONE'));
   assert.ok(r.cohort.cameraAnglesBreakdown.some(x=>x.group==='SIDELINE'&&x.recall===1));
 });
 it('reports exactly which visibility misses coaches should review',()=>{
   const rows=cohort();
   degrade(rows[0],2);
   const r=buildDevelopmentVisualGameReview(rows);
   assert.equal(r.review.reasonCounts.CLEAR_PLAYER_MISSED,3);
   assert.equal(r.review.reasonCounts.PARTIAL_PLAYER_MISSED,3);
   assert.equal(r.review.reasonCounts.OCCLUDED_PLAYER_MISSED,3);
   assert.equal(r.review.reasonCounts.ID_SWITCH_LOCATION_UNKNOWN,1);
   assert.equal(r.review.reasonCounts.ID_COVERAGE_GAP_LOCATION_UNKNOWN,1);
   assert.equal(r.review.reasonCounts.EXTRA_PLAYER_CANDIDATE,0);
   const selected=r.review.visibleFindings.find(x=>x.reason==='CLEAR_PLAYER_MISSED');
   assert.equal(selected?.count,10);
   assert.equal(selected?.frameIndex!==null,true);
   assert.equal(selected?.evidence.falseNegative,14);
   assert.equal(r.cohort.missedGoldByVisibility.CLEAR,30);
 });
 it('never invents frame numbers for clip-wide identity continuity failures',()=>{
   const rows=cohort();degrade(rows[0],1);
   const r=buildDevelopmentVisualGameReview(rows);
   for(const issue of r.review.visibleFindings.filter(x=>x.reason.includes('ID_'))){
     assert.equal(issue.frameIndex,null);
     assert.equal(issue.evidence.truePositive,null);
     assert.equal(issue.evidence.falseNegative,null);
   }
 });
 it('prioritizes visible low-overlap detections instead of calling them misses',()=>{
   const rows=cohort();
   rows[0].report.frames[0].matchedIoUs[0]=0.51;
   rows[0].report.meanMatchedIoU=round((65*0.8+0.51)/66);
   const r=buildDevelopmentVisualGameReview(rows);
   assert.equal(r.review.reasonCounts.LOW_MATCHED_IOU,1);
   const x=r.review.visibleFindings.find(x=>x.reason==='LOW_MATCHED_IOU');
   assert.equal(x?.frameIndex,0);
   assert.equal(x?.count,1);
   assert.equal(r.cohort.aggregate.falseNegative??r.cohort.aggregate.fn,0);
 });
 it('treats CUT as a caution, not evidence that the model made a mistake',()=>{
   const rows=cohort();rows[0].report.frames[1].cameraState='CUT';
   const r=buildDevelopmentVisualGameReview(rows);
   assert.equal(r.review.reasonCounts.CAMERA_CUT_CONTEXT,1);
   assert.equal(r.cohort.aggregate.f1,1);
   assert.equal(r.status,'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED');
 });
 it('caps review queue while retaining a complete count of withheld issues',()=>{
   const rows=cohort();
   degrade(rows[0]);degrade(rows[1]);
   const p={minGoldObjectsPerGame:66,minWorstGameRecall:0.70,
     minWorstCameraRecall:0.70,maxVisibleReviewFindings:2};
   const r=buildDevelopmentVisualGameReview(rows,undefined,p);
   assert.equal(r.review.visibleFindings.length,2);
   assert.ok(r.review.withheldFindings>0);
   assert.equal(r.review.totalFindings,
     r.review.visibleFindings.length+r.review.withheldFindings);
   assert.notEqual(r.review.visibleFindings[0].gameId,r.review.visibleFindings[1].gameId,
     'round-robin review should include both failed games');
 });
 it('does not let repeated annotations/runs duplicate source snaps',()=>{
   const a=synthetic(1),b=synthetic(1);
   b.report.analysisRunId='SECOND-RUN';
   assert.throws(()=>buildDevelopmentVisualGameReview([a,b]),
     /COHORT_DUPLICATE_CANONICAL_SNAP/);
 });
 it('rejects corrupted benchmark scores instead of turning them into coach tasks',()=>{
   const a=synthetic(1);a.report.precision=0.1;
   assert.throws(()=>buildDevelopmentVisualGameReview([a]),
     /COHORT_INCONSISTENT_REPORT_SUMMARY/);
 });
 it('blocks HOLDOUT and tactical approval regardless of attractive detection scores',()=>{
   const a=synthetic(1);a.report.split='HOLDOUT' as 'DEVELOPMENT';
   assert.throws(()=>buildDevelopmentVisualGameReview([a]),
     /COHORT_UNVERIFIED_DEVELOPMENT_REPORT/);
   const b=synthetic(2);b.report.canUseInTacticalAnalysis=true as false;
   assert.throws(()=>buildDevelopmentVisualGameReview([b]),
     /COHORT_UNVERIFIED_DEVELOPMENT_REPORT/);
 });
 it('rejects invalid triage policy and does not mutate the source reports',()=>{
   const rows=cohort(),before=JSON.stringify(rows);
   assert.throws(()=>buildDevelopmentVisualGameReview(rows,undefined,{
     minGoldObjectsPerGame:66,minWorstGameRecall:0.70,
     minWorstCameraRecall:0.70,maxVisibleReviewFindings:0
   }),/VISUAL_REVIEW_POLICY_INVALID/);
   buildDevelopmentVisualGameReview(rows);
   assert.equal(JSON.stringify(rows),before);
 });
});
