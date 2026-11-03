import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {SnapMaster,AnalysisRunRecord} from '../server/types/football';
import type {CoachFormationReference} from '../server/analytics/coachFormationReference';
import {buildFormationBenchmark} from '../server/analytics/formationBenchmark';
const snap=(id:string,extra:Partial<SnapMaster>={})=>({
 snapId:id,gameId:'G',ownerId:'u',opponent:'Locomotiva',filmAngle:'SIDELINE',
 evidenceVersion:1,currentAnalysisRunId:'RUN1',snapMomentSeconds:4.42,
 qcStatus:'CONTESTED',analyticsWeight:0,...extra
} as SnapMaster);
const ref=(id:string,partition:'DEVELOPMENT'|'HOLDOUT'='DEVELOPMENT',extra:Partial<CoachFormationReference>={})=>({
 referenceId:'REF-'+id,snapId:id,gameId:'G',ownerId:'u',
 reviewerUid:'u',source:'COACH_ATTESTATION',formation:'TRIPS LEFT',
 atSnapDistribution:'3X1',tripsSide:'LEFT',evidenceVersion:1,
 analysisRunId:'RUN1',snapMomentSeconds:4.42,evidenceFrameIndices:[],
 benchmarkPartition:partition,createdAt:'2026-10-12T12:00:00Z',note:'',...extra
} as CoachFormationReference);
const geom=(dist:string,left:number,right:number,side:string)=>({
 classificationMoment:'AT_SNAP',preMotionDistribution:'UNKNOWN',atSnapDistribution:dist,
 eligibleLeft:left,eligibleRight:right,backfieldEligibleCount:5-left-right,
 attachedEligibleLeft:null,attachedEligibleRight:null,detachedEligibleLeft:null,detachedEligibleRight:null,
 emptyBackfield:5-left-right===0,tripsSide:side,bunchSide:'NONE',stackSide:'NONE',nubSide:'NONE',
 presentation:'NORMAL',evidenceFrameIndices:[2],confidence:'HIGH',notes:[]
});
const run=(id:string,agent:AnalysisRunRecord['agentName'],g:unknown,other:Partial<AnalysisRunRecord>={})=>({
 runId:id+'-'+agent,snapId:id,gameId:'G',ownerId:'u',analysisRunId:'RUN1',evidenceVersion:1,
 agentName:agent,modelName:'modelX',promptVersion:'VQC-7.3-TEST',executedAt:'2026-10-12T12:00:00Z',
 parsedModelOutput:agent==='FILM_TAGGER'?{formationGeometry:g}:agent==='FORMATION_VERIFIER'?{geometry:g}:{formationRecount:g},
 ...other
} as AnalysisRunRecord);
describe('VQC Benchmark Center — offline evidence-safe metrics',()=>{
 it('separates development from holdout and suppresses rates with insufficient samples',()=>{
  const x=buildFormationBenchmark([snap('A')],[ref('A')],[run('A','FILM_TAGGER',geom('3X1',3,1,'LEFT'))]);
  assert.equal(x.caseCount,1);assert.equal(x.developmentCount,1);assert.equal(x.holdoutCount,0);
  const tag=x.metrics.find(a=>a.agent==='FILM_TAGGER'&&a.partition==='DEVELOPMENT')!;
  assert.equal(tag.match,1);assert.equal(tag.agreementRate,null);assert.equal(tag.coverageRate,null);
 });
 it('reports a rate with sufficient scored and labeled cases only',()=>{
  const ids=['1','2','3','4','5'];
  const x=buildFormationBenchmark(ids.map(x=>snap(x)),ids.map(x=>ref(x,'HOLDOUT')),
    ids.map(x=>run(x,'FILM_TAGGER',geom('3X1',3,1,'LEFT'))));
  const m=x.metrics.find(x=>x.agent==='FILM_TAGGER'&&x.partition==='HOLDOUT')!;
  assert.equal(m.agreementRate,100);assert.equal(m.coverageRate,100);
 });
 it('does not treat UNKNOWN as a wrong classification or score missing models',()=>{
  const x=buildFormationBenchmark([snap('A')],[ref('A')],[run('A','FORMATION_VERIFIER',{atSnapDistribution:'UNKNOWN',tripsSide:'UNKNOWN'})]);
  assert.equal(x.metrics.find(a=>a.agent==='FORMATION_VERIFIER'&&a.partition==='DEVELOPMENT')!.abstain,1);
  assert.equal(x.metrics.find(a=>a.agent==='QC_VALIDATOR'&&a.partition==='DEVELOPMENT')!.missing,1);
 });
 it('refuses to score coach references with conflicting labels or partition tags',()=>{
  const labels=[ref('A'),ref('A','HOLDOUT',{referenceId:'other'})];
  const x=buildFormationBenchmark([snap('A')],labels,[]);
  assert.equal(x.caseCount,0);assert.equal(x.unscorableReferenceCount,1);
 });
 it('does not include stale evidence versions or stale T=0',()=>{
  const x=buildFormationBenchmark([snap('A')],[ref('A','DEVELOPMENT',{snapMomentSeconds:3})],[]);
  assert.equal(x.caseCount,0);assert.equal(x.unscorableReferenceCount,1);
 });
 it('ignores runs from other owners and does not inflate scoped metrics',()=>{
  const x=buildFormationBenchmark([snap('A')],[ref('A')],
   [run('A','FILM_TAGGER',geom('3X1',3,1,'LEFT'),{ownerId:'intruder'})]);
  assert.equal(x.metrics.find(a=>a.agent==='FILM_TAGGER'&&a.partition==='DEVELOPMENT')!.missing,1);
 });
 it('provides prompt-version cohorts without changing persisted snap QC',()=>{
  const s=snap('A');
  const x=buildFormationBenchmark([s],[ref('A')],[run('A','FILM_TAGGER',geom('1X3',1,3,'RIGHT'))]);
  assert.equal(x.versionMetrics[0].promptVersion,'VQC-7.3-TEST');
  assert.equal(x.versionMetrics[0].mismatch,1);
  assert.equal(s.analyticsWeight,0);assert.equal(s.qcStatus,'CONTESTED');
 });
});
