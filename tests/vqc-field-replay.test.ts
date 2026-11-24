import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FieldReplaySchema,replayAt} from '../shared/fieldReplay';
const frame=(seconds:number,u:number)=>({seconds,frameSha256:'a'.repeat(64),cameraSegment:'one',calibrationId:`cal-${seconds}`,points:[{id:'track-1',side:'OFFENSE' as const,u,d:0,status:'OBSERVED' as const}]});
const data=()=>FieldReplaySchema.parse({version:1,snapId:'s',analysisRunId:'r',evidenceVersion:1,coordinates:'FIXED_FIELD_YARDS_FROM_SNAP_BALL',source:'TRACKER_CANDIDATE',frames:[frame(1,10),frame(1.1,12)]});
test('samples calibrated positions deterministically for playback, pause and backward seek',()=>{
  const r=data();assert.ok(Math.abs(replayAt(r,1.05)[0].u-11)<1e-8);
  assert.equal(replayAt(r,1)[0].u,10);assert.equal(replayAt(r,0).length,0);assert.equal(replayAt(r,2).length,0);
});
test('does not invent tracks through cuts, long gaps, missing or occluded observations',()=>{
  const r=data();r.frames[1].cameraSegment='cut';assert.equal(replayAt(r,1.05).length,0);
  r.frames[1].cameraSegment='one';r.frames[1].points[0].status='OCCLUDED';assert.equal(replayAt(r,1.05).length,0);
  r.frames[1].points=[];assert.equal(replayAt(r,1.05).length,0);
  r.frames[1]=frame(3,12);assert.equal(replayAt(r,2).length,0);
});
test('keeps per-point basis and identity evidence and rejects unknown values',()=>{
  const r=data();r.frames[0].points[0]={...r.frames[0].points[0],basis:'ESTIMATED_FEET_FROM_TORSO_CLICK',identity:'HUMAN_CONFIRMED_AT_THIS_FRAME'};
  assert.equal(FieldReplaySchema.safeParse(r).success,true);assert.equal(replayAt(r,1)[0].identity,'HUMAN_CONFIRMED_AT_THIS_FRAME');
  assert.equal(replayAt(r,1.05)[0].identity,undefined);  // interpolation never inherits a frame-only human confirmation
  const tracked=data();tracked.frames[0].points[0]={...tracked.frames[0].points[0],identity:'CANDIDATE_TRACKED_FROM_HUMAN_SEED',basis:'GROUND_CONTACT_MANUAL'};
  assert.equal(FieldReplaySchema.safeParse(tracked).success,true);
  const bad=data();(bad.frames[0].points[0] as Record<string,unknown>).identity='CERTIFIED';assert.equal(FieldReplaySchema.safeParse(bad).success,false);
});
test('rejects unordered time and duplicated tracks',()=>{
  const r=data();r.frames.reverse();assert.equal(FieldReplaySchema.safeParse(r).success,false);
  const s=data();s.frames[0].points.push(s.frames[0].points[0]);assert.equal(FieldReplaySchema.safeParse(s).success,false);
});
