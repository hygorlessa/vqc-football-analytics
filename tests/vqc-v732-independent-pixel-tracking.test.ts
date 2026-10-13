import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {trackIndependentPixelCandidate,INDEPENDENT_TRACKER_VERSION,type GrayTrackingFrame} from '../server/analytics/independentPlayerTracking';

const width=128,height=80,snapMomentSeconds=9.17;
function noise(x:number,y:number):number{
  let v=Math.imul((x+531)|0,374761393)^Math.imul((y+97)|0,668265263);
  v=Math.imul(v^(v>>>13),1274126177);
  return (v^(v>>>16))&255;
}
function render(index:number,panX:number,panY:number,playerX:number,playerY:number,
  options:{occluded?:boolean;duplicate?:boolean;flat?:boolean}={}):GrayTrackingFrame{
  const pixels=new Uint8Array(width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)
    pixels[y*width+x]=options.flat?110:noise(x-panX,y-panY);
  function drawMarker(cx:number,cy:number){
    for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){
      const x=cx+dx,y=cy+dy;
      if(x>=0&&x<width&&y>=0&&y<height)
        pixels[y*width+x]=((dx+3)*49+(dy+3)*73+210)&255;
    }
  }
  if(!options.occluded)drawMarker(playerX,playerY);
  if(options.duplicate)drawMarker(playerX+14,playerY);
  return {index,timestampSeconds:7.67+index*0.75,phase:'PRE-SNAP',width,height,pixels};
}
function run(frames:GrayTrackingFrame[],seedSource:'AI_PROVISIONAL'|'COACH_SELECTED'='AI_PROVISIONAL'){
  return trackIndependentPixelCandidate({frames,seed:{x:43/(width-1),y:40/(height-1),source:seedSource},snapMomentSeconds});
}
describe('VQC 7.3.2 independently decoded-pixel candidate tracking (synthetic, offline)',()=>{
  it('rejects motion inferred from unchanged static alignment even with valid temporal frames',()=>{
    const result=run([render(0,0,0,43,40),render(1,0,0,43,40),render(2,0,0,43,40)]);
    assert.equal(result.status,'NO_DISPLACEMENT_DETECTED');
    assert.equal(result.points.length,3);
    assert.equal(result.identityStatus,'UNVERIFIED');
    assert.equal(result.mayPromoteToMotion,false);
    assert.equal(result.algorithmVersion,INDEPENDENT_TRACKER_VERSION);
    assert.ok((result.relativeDisplacement??1)<0.035);
  });
  it('does not interpret camera pan as player motion',()=>{
    const result=run([render(0,0,0,43,40),render(1,3,2,46,42),render(2,6,4,49,44)]);
    assert.equal(result.status,'NO_DISPLACEMENT_DETECTED');
    assert.deepEqual(result.cameraSteps.map(s=>[s.dxPixels,s.dyPixels]),[[3,2],[3,2]]);
    assert.ok((result.relativeDisplacement??1)<0.01);
  });
  it('identifies an independent pixel displacement candidate but NEVER validated football motion',()=>{
    const result=run([render(0,0,0,43,40),render(1,3,2,52,42),render(2,6,4,61,44)]);
    assert.equal(result.status,'DISPLACEMENT_CANDIDATE');
    assert.ok((result.relativeDisplacement??0)>=0.035);
    assert.equal(result.points.length,3);
    assert.equal(result.mayPromoteToMotion,false);
    assert.equal(result.identityStatus,'UNVERIFIED');
    assert.equal(result.seedSource,'AI_PROVISIONAL');
    assert.ok(result.points.every(p=>p.graySha256.length===64));
  });
  it('does not equate a coach-selected texture with independently verified player identity',()=>{
    const result=run([render(0,0,0,43,40),render(1,0,0,50,40),render(2,0,0,57,40)],'COACH_SELECTED');
    assert.equal(result.status,'DISPLACEMENT_CANDIDATE');
    assert.equal(result.identityStatus,'UNVERIFIED');
    assert.equal(result.mayPromoteToMotion,false);
  });
  it('abstains on occluded frame and on ambiguous duplicate texture',()=>{
    const a=render(0,0,0,43,40);
    assert.equal(run([a,render(1,0,0,51,40,{occluded:true}),render(2,0,0,59,40)]).status,'INCONCLUSIVE');
    assert.equal(run([a,render(1,0,0,49,40,{duplicate:true}),render(2,0,0,57,40)]).status,'INCONCLUSIVE');
  });
  it('abstains on low-information frames and refuses invalid chronology/phase',()=>{
    assert.equal(run([render(0,0,0,43,40,{flat:true,occluded:true}),
      render(1,0,0,43,40),render(2,0,0,43,40)]).status,'INCONCLUSIVE');
    assert.equal(run([render(0,0,0,43,40),render(1,0,0,43,40)]).status,'REJECTED_INPUT');
    const sequence=[render(0,0,0,43,40),render(1,0,0,43,40),render(2,0,0,43,40)];
    sequence[1].phase='SNAP';
    assert.equal(run(sequence).status,'REJECTED_INPUT');
    sequence[1].phase='PRE-SNAP';
    sequence[2].timestampSeconds=sequence[1].timestampSeconds;
    assert.equal(run(sequence).status,'REJECTED_INPUT');
  });
  it('cannot claim motion when a texture returns to its starting position',()=>{
    const result=run([render(0,0,0,43,40),render(1,0,0,51,40),render(2,0,0,43,40)]);
    assert.equal(result.status,'INCONCLUSIVE');
    assert.equal(result.mayPromoteToMotion,false);
  });
});
