import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {SnapMaster} from '../server/types/football';
import {assessCoachFormationReference} from '../server/analytics/coachFormationReference';
const s=(x:Partial<SnapMaster>={})=>({snapId:'S001',gameId:'G',segmentationStatus:'COACH_CONFIRMED',
 snapMomentSeconds:4.42,evidenceVersion:1,currentAnalysisRunId:'RUN-1',qcStatus:'CONTESTED',analyticsWeight:0,...x} as SnapMaster);
const req=(formation='TRIPS LEFT')=>({formation,expectedEvidenceVersion:1,expectedSnapMomentSeconds:4.42});
describe('Coach formation reference without rewriting AI conclusions',()=>{
 it('converts Trips Left to offense-left 3x1 and preserves QC',()=>{
  const old=s();const v=assessCoachFormationReference(old,req());assert.equal(v.ok,true);
  if(v.ok){assert.equal(v.data.atSnapDistribution,'3X1');assert.equal(v.data.tripsSide,'LEFT');assert.deepEqual(v.data.evidenceFrameIndices,[])}
  assert.equal(old.qcStatus,'CONTESTED');assert.equal(old.analyticsWeight,0);
 });
 it('handles right, 2x2 and unknown safely',()=>{
  for(const [label,distribution] of [['TRIPS RIGHT','1X3'],['TRIPS LEFT 3X0','3X0'],['TRIPS RIGHT 0X3','0X3'],['DOUBLES 2X2','2X2'],['UNKNOWN','UNKNOWN']]){
   const v=assessCoachFormationReference(s(),req(label));assert.equal(v.ok,true);if(v.ok)assert.equal(v.data.atSnapDistribution,distribution);
  }
 });
 it('rejects stale version, time or unconfirmed snap',()=>{
  for(const v of [assessCoachFormationReference(s({evidenceVersion:2}),req()),assessCoachFormationReference(s({snapMomentSeconds:5}),req()),assessCoachFormationReference(s({segmentationStatus:'UNCONFIRMED'}),req())])assert.equal(v.ok,false);
 });
 it('rejects forged QC and unsupported classification fields',()=>{
  const x=assessCoachFormationReference(s(),{...req(),qcStatus:'VALIDATED',analyticsWeight:1});assert.equal(x.ok,false);
 });
 it('rejects nonfinite timestamp and excessive notes',()=>{
  for(const x of [{...req(),expectedSnapMomentSeconds:Infinity},{...req(),note:'x'.repeat(601)}])assert.equal(assessCoachFormationReference(s(),x).ok,false);
 });
});
