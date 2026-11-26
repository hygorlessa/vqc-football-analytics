import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FieldReplaySchema,replayAt} from '../shared/fieldReplay';
const frame=(seconds:number,u:number)=>({seconds,frameSha256:'a'.repeat(64),cameraSegment:'one',calibrationId:`cal-${seconds}`,points:[{id:'track-1',side:'OFFENSE' as const,u,d:0,status:'OBSERVED' as const}]});
const data=()=>FieldReplaySchema.parse({version:1,snapId:'s',analysisRunId:'r',evidenceVersion:1,coordinates:'FIXED_FIELD_YARDS_FROM_SNAP_BALL',source:'TRACKER_CANDIDATE',frames:[frame(1,10),frame(1.1,12)]});
test('samples calibrated positions deterministically for playback, pause and backward seek',()=>{
  const r=data();assert.ok(Math.abs(replayAt(r,1.05)[0].u-11)<1e-8);
  assert.equal(replayAt(r,1)[0].u,10);assert.equal(replayAt(r,0).length,0);assert.equal(replayAt(r,2).length,0);
});
test('shows the nearest frame itself within half a video frame, and interpolates only in between',()=>{
  const r=data();  // frames at 1 s (u=10) and 1.1 s (u=12)
  assert.equal(replayAt(r,1.004)[0].u,10);        // 4 ms after the frame: the frame's own point, not an interpolation
  assert.equal(replayAt(r,1.0975)[0].u,12);       // 2.5 ms before the next frame snaps to it
  assert.ok(Math.abs(replayAt(r,1.05)[0].u-11)<1e-8);  // mid-way (50 ms away from both) still interpolates
  assert.equal(replayAt(r,1.2).length,0);         // beyond half a frame of the last frame and without a neighbour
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
test('brackets a sparsely marked ball across frames but never bridges players',()=>{
  const ball=(u:number)=>({id:'BALL',side:'BALL' as const,u,d:0,status:'OBSERVED' as const,basis:'BALL_IMAGE_POINT_PROJECTED_TO_GROUND_PLANE' as const});
  const fr=(s:number,u:number|null,pu:number|null)=>({seconds:s,frameSha256:'a'.repeat(64),cameraSegment:'one',calibrationId:`c${s}`,points:[...(u===null?[]:[ball(u)]),...(pu===null?[]:[{id:'p',side:'OFFENSE' as const,u:pu,d:0,status:'OBSERVED' as const}])]});
  // frames every 1/30 s; the ball is marked at 0 and 5 frames, the player is missing at frame 2
  const r=FieldReplaySchema.parse({version:1,snapId:'s',analysisRunId:'r',evidenceVersion:1,coordinates:'FIXED_FIELD_YARDS_FROM_SNAP_BALL',source:'TRACKER_CANDIDATE',
    frames:[fr(0,0,0),fr(1/30,null,1),fr(2/30,null,null),fr(3/30,null,3),fr(4/30,null,4),fr(5/30,10,5)]});
  const at=replayAt(r,2.5/30);
  assert.ok(Math.abs(at.find(p=>p.id==='BALL')!.u-5)<1e-6);   // halfway between the two ball marks
  assert.equal(at.find(p=>p.id==='p'),undefined);               // players are not bridged across the missing frame
  assert.equal(replayAt(r,5/30).find(p=>p.id==='BALL')!.u,10);
  assert.ok(Math.abs(replayAt(r,2/30).find(p=>p.id==='BALL')!.u-4)<1e-6);   // exact frame time without its own ball mark is still bracketed
  const far=FieldReplaySchema.parse({...r,frames:[fr(0,0,null),fr(0.5,10,null)]});
  assert.equal(replayAt(far,0.25).length,0);                    // marks farther apart than the window stay a gap
});
test('rejects unordered time and duplicated tracks',()=>{
  const r=data();r.frames.reverse();assert.equal(FieldReplaySchema.safeParse(r).success,false);
  const s=data();s.frames[0].points.push(s.frames[0].points[0]);assert.equal(FieldReplaySchema.safeParse(s).success,false);
});
