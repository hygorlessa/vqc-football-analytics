import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {SnapMaster,AnalysisRunRecord} from '../server/types/football';
import type {CoachFormationReference} from '../server/analytics/coachFormationReference';
import {buildFormationCoachComparison,inspectFormationGeometry} from '../server/analytics/formationCoachComparison';
const snap=(delta:Partial<SnapMaster>={})=>({
 snapId:'S001',gameId:'GAME',ownerId:'user1',evidenceVersion:1,currentAnalysisRunId:'RUN-1',
 snapMomentSeconds:4.42,qcStatus:'CONTESTED',analyticsWeight:0,...delta
} as SnapMaster);
const ref=(delta:Partial<CoachFormationReference>={})=>({
 referenceId:'REF1',snapId:'S001',gameId:'GAME',ownerId:'user1',source:'COACH_ATTESTATION',
 reviewerUid:'user1',formation:'TRIPS LEFT',atSnapDistribution:'3X1',tripsSide:'LEFT',
 evidenceVersion:1,analysisRunId:'RUN-1',snapMomentSeconds:4.42,evidenceFrameIndices:[],
 createdAt:'2026-10-12T18:00:00Z',note:'Confirmed',...delta
} as CoachFormationReference);
const geo=(dist:string,left:number,right:number,side:string)=>({
 classificationMoment:'AT_SNAP',preMotionDistribution:'UNKNOWN',atSnapDistribution:dist,
 eligibleLeft:left,eligibleRight:right,backfieldEligibleCount:5-left-right,
 attachedEligibleLeft:null,attachedEligibleRight:null,detachedEligibleLeft:null,detachedEligibleRight:null,
 emptyBackfield:5-left-right===0,tripsSide:side,bunchSide:'NONE',stackSide:'NONE',nubSide:'NONE',
 presentation:'NORMAL',evidenceFrameIndices:[2,3],confidence:'HIGH',notes:[]
});
const run=(agent:AnalysisRunRecord['agentName'],payload:unknown,delta:Partial<AnalysisRunRecord>={})=>({
 runId:'RUN-1_'+agent,analysisRunId:'RUN-1',agentName:agent,ownerId:'user1',
 gameId:'GAME',snapId:'S001',evidenceVersion:1,modelName:'test-model',
 executedAt:'2026-10-12T18:00:00Z',parsedModelOutput:
 agent==='FILM_TAGGER'?{formationGeometry:payload}:
 agent==='FORMATION_VERIFIER'?{geometry:payload}:{formationRecount:payload},
 ...delta
} as AnalysisRunRecord);
describe('VQC 7.3 coach formation diagnostic benchmark',()=>{
 it('compares separate raw current-run agent outputs and never rewrites snap QC',()=>{
  const record=snap();const result=buildFormationCoachComparison(record,[ref()],[
   run('FILM_TAGGER',geo('3X1',3,1,'LEFT')),
   run('FORMATION_VERIFIER',geo('1X3',1,3,'RIGHT')),
   run('QC_VALIDATOR',geo('1X3',1,3,'RIGHT'))]);
  assert.deepEqual(result.agents.map(a=>a.verdict),['MATCH','MISMATCH','MISMATCH']);
  assert.equal(record.qcStatus,'CONTESTED');assert.equal(record.analyticsWeight,0);
  assert.equal(result.coachFrameCitationsCount,0);
 });
 it('rejects internally contradictory counts instead of awarding a match',()=>{
  const a=inspectFormationGeometry(geo('3X1',1,3,'LEFT'));
  assert.equal(a.kind,'INTERNAL_CONFLICT');
  const b=inspectFormationGeometry(geo('3X1',3,1,'RIGHT'));
  assert.equal(b.kind,'INTERNAL_CONFLICT');
 });
 it('requires valid counts and known offense-relative side before scoring',()=>{
  assert.equal(inspectFormationGeometry({atSnapDistribution:'3X1',eligibleLeft:null,eligibleRight:1,tripsSide:'LEFT'}).kind,'INDETERMINATE');
  assert.equal(inspectFormationGeometry(geo('3X1',3,1,'UNKNOWN')).kind,'INDETERMINATE');
 });
 it('never scores historical run artifacts or another user',()=>{
  const r=buildFormationCoachComparison(snap(),[ref()],[
   run('FILM_TAGGER',geo('3X1',3,1,'LEFT'),{analysisRunId:'RUN-OLD'}),
   run('FORMATION_VERIFIER',geo('3X1',3,1,'LEFT'),{ownerId:'another-owner'})]);
  assert.deepEqual(r.agents.map(a=>a.verdict),['NOT_AVAILABLE','NOT_AVAILABLE','NOT_AVAILABLE']);
 });
 it('handles stale and conflicting coach annotations without picking a winner',()=>{
  const stale=buildFormationCoachComparison(snap(),[ref({evidenceVersion:2})],[]);
  assert.equal(stale.status,'NO_CURRENT_REFERENCE');
  const conflict=buildFormationCoachComparison(snap(),[ref(),ref({
   referenceId:'REF2',formation:'TRIPS RIGHT',atSnapDistribution:'1X3',tripsSide:'RIGHT'
  })],[run('FILM_TAGGER',geo('3X1',3,1,'LEFT'))]);
  assert.equal(conflict.status,'CONFLICTING_COACH_REFERENCES');
  assert.equal(conflict.agents[0].verdict,'INDETERMINATE');
 });
 it('does not infer personnel, coverage, or concept accuracy from formation agreement',()=>{
  const r=buildFormationCoachComparison(snap(),[ref()],[run('FILM_TAGGER',geo('3X1',3,1,'LEFT'))]);
  assert.equal(Object.keys(r).includes('coverage'),false);
  assert.equal(r.agents[0].verdict,'MATCH');
  assert.equal(r.note.includes('does not validate QC'),true);
 });
});
