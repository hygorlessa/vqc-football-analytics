import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reviewTrackingFrame} from '../shared/trackingQuality';
const box={x:.1,y:.1,width:.1,height:.2};
test('abstains from unsupported background patches even if the tracker returned a box',()=>{
  const [p]=reviewTrackingFrame([{id:'C03',box}],[]);
  assert.equal(p.state,'UNSUPPORTED');assert.equal(p.box,null);assert.equal(p.animationApproved,false);
});
test('rejects a box swallowing two people even when pairwise box IoU would be small',()=>{
  const [p]=reviewTrackingFrame([{id:'large',box:{x:0,y:0,width:.8,height:.8}}],[{id:'p1',box},{id:'p2',box:{...box,x:.5}}]);
  assert.equal(p.reason,'MULTIPLE_PEOPLE_INSIDE_TRACK_BOX');assert.equal(p.box,null);
});
test('does not let two tracks claim the same independent person observation',()=>{
  const rows=reviewTrackingFrame([{id:'one',box},{id:'two',box}],[{id:'person',box}]);
  assert.ok(rows.every(p=>p.state==='AMBIGUOUS'&&p.box===null));
});
test('human rejection wins over detector support; a supported candidate is still not animation approval',()=>{
  assert.equal(reviewTrackingFrame([{id:'C12',box,humanRejected:true}],[{id:'p',box}])[0].state,'HUMAN_REJECTED');
  const [p]=reviewTrackingFrame([{id:'other',box}],[{id:'p',box}]);
  assert.equal(p.state,'SUPPORTED_CANDIDATE');assert.equal(p.animationApproved,false);
});
test('a rejected frame does not erase the same track in other frames or mutate its original box',()=>{
  const before=structuredClone(box);
  const rejected=reviewTrackingFrame([{id:'C03',box,humanRejected:true}],[{id:'person',box}]);
  const otherFrame=reviewTrackingFrame([{id:'C03',box}],[{id:'person',box}]);
  assert.equal(rejected[0].box,null);
  assert.equal(otherFrame[0].state,'SUPPORTED_CANDIDATE');
  assert.deepEqual(otherFrame[0].box,before);
  assert.deepEqual(box,before);
});
