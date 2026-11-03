import {createHash} from 'node:crypto';

/**
 * VQC 7.3.2: image-derived, local-only pixel-track candidate generator.
 * This is NOT a player detector, identity proof, or validated football-motion event.
 * A seed can originate from AI or a coach; neither source alone proves that the
 * tracked texture belongs to the same player across sparse frames.
 * Results never feed SnapMaster.motion / QC / analytics automatically.
 */
export const INDEPENDENT_TRACKER_VERSION='VQC-7.3.2-PIXEL-CANDIDATE-01';
export type TrackerStatus='DISPLACEMENT_CANDIDATE'|'NO_DISPLACEMENT_DETECTED'|'INCONCLUSIVE'|'REJECTED_INPUT';
export type SeedSource='AI_PROVISIONAL'|'COACH_SELECTED';
export interface GrayTrackingFrame {
  index:number;
  timestampSeconds:number;
  phase:'PRE-SNAP'|'SNAP'|'POST-SNAP';
  width:number;
  height:number;
  pixels:Uint8Array;
}
export interface TrackingSeed {
  /** Coordinates of a chosen appearance patch in the FIRST pre-snap frame, 0..1. */
  x:number;
  y:number;
  source:SeedSource;
}
export interface TrackedPoint {
  frameIndex:number;
  timestampSeconds:number;
  x:number;
  y:number;
  correctedX:number;
  correctedY:number;
  appearanceError:number;
  graySha256:string;
}
export interface CameraStep {
  fromFrameIndex:number;
  toFrameIndex:number;
  dxPixels:number;
  dyPixels:number;
  supportingBackgroundPatches:number;
  consensus:number;
}
export interface IndependentTrackingResult {
  algorithmVersion:typeof INDEPENDENT_TRACKER_VERSION;
  status:TrackerStatus;
  reason:string;
  seedSource:SeedSource;
  identityStatus:'UNVERIFIED';
  mayPromoteToMotion:false;
  snapMomentSeconds:number;
  frameIndices:number[];
  points:TrackedPoint[];
  cameraSteps:CameraStep[];
  relativeDisplacement:number|null;
  pixelTrackQuality:number;
}

const RADIUS=3;
const PAN_MAX=7;
const SEARCH_MAX=18;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const num=(v:number)=>Number(v.toFixed(5));
const hash=(pixels:Uint8Array)=>createHash('sha256').update(pixels).digest('hex');

function patchMeanError(a:GrayTrackingFrame,ax:number,ay:number,b:GrayTrackingFrame,bx:number,by:number):number{
  let error=0;
  for(let oy=-RADIUS;oy<=RADIUS;oy++)
    for(let ox=-RADIUS;ox<=RADIUS;ox++)
      error+=Math.abs(a.pixels[(ay+oy)*a.width+ax+ox]-b.pixels[(by+oy)*b.width+bx+ox]);
  return error/((2*RADIUS+1)**2);
}
function patchVariance(frame:GrayTrackingFrame,x:number,y:number):number{
  let sum=0,squares=0,n=0;
  for(let oy=-RADIUS;oy<=RADIUS;oy++)
    for(let ox=-RADIUS;ox<=RADIUS;ox++){
      const p=frame.pixels[(y+oy)*frame.width+x+ox];
      sum+=p; squares+=p*p; n++;
    }
  return squares/n-(sum/n)**2;
}
interface Match {x:number;y:number;error:number;secondError:number}
function findMatch(a:GrayTrackingFrame,ax:number,ay:number,b:GrayTrackingFrame,
  predictedX:number,predictedY:number,limit:number):Match|null{
  let best:Match|null=null;
  const trials:{x:number;y:number;error:number}[]=[];
  const minX=Math.max(RADIUS,Math.round(predictedX-limit));
  const maxX=Math.min(b.width-RADIUS-1,Math.round(predictedX+limit));
  const minY=Math.max(RADIUS,Math.round(predictedY-limit));
  const maxY=Math.min(b.height-RADIUS-1,Math.round(predictedY+limit));
  for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
    const error=patchMeanError(a,ax,ay,b,x,y);
    trials.push({x,y,error});
    if(!best||error<best.error) best={x,y,error,secondError:Infinity};
  }
  if(!best)return null;
  // A second plausible, spatially DISTINCT location indicates an ambiguous identity.
  for(const t of trials)
    if(Math.hypot(t.x-best.x,t.y-best.y)>RADIUS*2 && t.error<best.secondError)
      best.secondError=t.error;
  return best;
}
function estimateCamera(a:GrayTrackingFrame,b:GrayTrackingFrame,subjectX:number,subjectY:number):CameraStep|null{
  const votes:{x:number;y:number}[]=[];
  const stride=Math.max(12,Math.floor(a.width/9));
  for(let y=RADIUS+PAN_MAX+2;y<a.height-RADIUS-PAN_MAX-2;y+=stride)
    for(let x=RADIUS+PAN_MAX+2;x<a.width-RADIUS-PAN_MAX-2;x+=stride){
      if(Math.hypot(x-subjectX,y-subjectY)<18)continue;
      if(patchVariance(a,x,y)<170)continue;
      const match=findMatch(a,x,y,b,x,y,PAN_MAX);
      if(match&&match.error<=12&&match.secondError-match.error>=1.5)
        votes.push({x:match.x-x,y:match.y-y});
    }
  if(votes.length<5)return null;
  let best:{x:number;y:number;count:number}={x:0,y:0,count:0};
  for(const candidate of votes){
    let count=0;
    for(const v of votes)if(Math.hypot(v.x-candidate.x,v.y-candidate.y)<=1)count++;
    if(count>best.count)best={...candidate,count};
  }
  const consensus=best.count/votes.length;
  if(best.count<5||consensus<0.6)return null;
  return {fromFrameIndex:a.index,toFrameIndex:b.index,
    dxPixels:best.x,dyPixels:best.y,
    supportingBackgroundPatches:best.count,consensus:num(consensus)};
}
function reasonResult(status:TrackerStatus,reason:string,seedSource:SeedSource,
  snapMomentSeconds:number,frames:readonly GrayTrackingFrame[],points:TrackedPoint[]=[],
  cameraSteps:CameraStep[]=[],relativeDisplacement:number|null=null,pixelTrackQuality=0):IndependentTrackingResult{
  return {algorithmVersion:INDEPENDENT_TRACKER_VERSION,status,reason,seedSource,
    identityStatus:'UNVERIFIED',mayPromoteToMotion:false,snapMomentSeconds,
    frameIndices:frames.map(f=>f.index),points,cameraSteps,
    relativeDisplacement:relativeDisplacement===null?null:num(relativeDisplacement),
    pixelTrackQuality:num(clamp(pixelTrackQuality,0,1))};
}
export function trackIndependentPixelCandidate(input:{
  frames:readonly GrayTrackingFrame[];
  seed:TrackingSeed;
  snapMomentSeconds:number;
}):IndependentTrackingResult{
  const {frames,seed,snapMomentSeconds}=input;
  const reject=(reason:string)=>reasonResult('REJECTED_INPUT',reason,seed.source,snapMomentSeconds,frames);
  if(seed.source!=='AI_PROVISIONAL'&&seed.source!=='COACH_SELECTED')return reject('Unrecognized seed provenance.');
  if(!Number.isFinite(seed.x)||!Number.isFinite(seed.y)||seed.x<=0||seed.x>=1||seed.y<=0||seed.y>=1)
    return reject('Seed coordinates must be normalized inside the image.');
  if(!Number.isFinite(snapMomentSeconds)||frames.length<3||frames.length>16)
    return reject('At least three and at most sixteen chronological pre-snap frames are required.');
  const first=frames[0];
  if(!first||!Number.isInteger(first.width)||!Number.isInteger(first.height)||first.width<64||first.height<48||
    first.width>512||first.height>288)return reject('Frame dimensions outside constrained grayscale tracking envelope.');
  const previousIndices=new Set<number>();
  for(let i=0;i<frames.length;i++){
    const f=frames[i];
    if(f.phase!=='PRE-SNAP'||!Number.isFinite(f.timestampSeconds)||f.timestampSeconds>=snapMomentSeconds||
      (i>0&&f.timestampSeconds<=frames[i-1].timestampSeconds)||
      previousIndices.has(f.index)||!Number.isInteger(f.index)||f.index<0||
      f.width!==first.width||f.height!==first.height||
      !(f.pixels instanceof Uint8Array)||f.pixels.length!==f.width*f.height)
      return reject('Invalid frame provenance, dimensions, chronology, phase or image buffer.');
    previousIndices.add(f.index);
  }
  if(frames[frames.length-1].timestampSeconds-first.timestampSeconds<0.15)
    return reasonResult('INCONCLUSIVE','Insufficient time separation for a motion conclusion.',seed.source,snapMomentSeconds,frames);
  let px=Math.round(seed.x*(first.width-1)),py=Math.round(seed.y*(first.height-1));
  if(px<RADIUS+SEARCH_MAX+1||px>=first.width-RADIUS-SEARCH_MAX-1||
     py<RADIUS+PAN_MAX+1||py>=first.height-RADIUS-PAN_MAX-1)
    return reasonResult('INCONCLUSIVE','Seed too close to an image edge for robust tracking.',seed.source,snapMomentSeconds,frames);
  if(patchVariance(first,px,py)<170)
    return reasonResult('INCONCLUSIVE','Seed patch lacks distinctive texture; identity would be ambiguous.',seed.source,snapMomentSeconds,frames);
  const points:TrackedPoint[]=[];
  const steps:CameraStep[]=[];
  let cumulativePanX=0,cumulativePanY=0;
  let minAppearance=1;
  function add(f:GrayTrackingFrame,x:number,y:number,error:number){
    points.push({frameIndex:f.index,timestampSeconds:f.timestampSeconds,
      x:num(x/f.width),y:num(y/f.height),
      correctedX:num((x-cumulativePanX)/f.width),correctedY:num((y-cumulativePanY)/f.height),
      appearanceError:num(error),graySha256:hash(f.pixels)});
  }
  add(first,px,py,0);
  for(let i=1;i<frames.length;i++){
    const previous=frames[i-1],next=frames[i];
    const pan=estimateCamera(previous,next,px,py);
    if(!pan)
      return reasonResult('INCONCLUSIVE','Background camera translation could not be independently established.',
        seed.source,snapMomentSeconds,frames,points,steps);
    const predictedX=px+pan.dxPixels,predictedY=py+pan.dyPixels;
    const match=findMatch(previous,px,py,next,predictedX,predictedY,SEARCH_MAX);
    if(!match||match.error>26||match.secondError-match.error<3)
      return reasonResult('INCONCLUSIVE','Appearance match is weak or ambiguous; occlusion/crossing cannot be excluded.',
        seed.source,snapMomentSeconds,frames,points,steps);
    cumulativePanX+=pan.dxPixels;
    cumulativePanY+=pan.dyPixels;
    minAppearance=Math.min(minAppearance,clamp(1-match.error/26,0,1));
    px=match.x;py=match.y;
    steps.push(pan);add(next,px,py,match.error);
  }
  const p0=points[0],last=points[points.length-1];
  const extent=Math.max(...points.map(p=>Math.hypot(p.correctedX-p0.correctedX,p.correctedY-p0.correctedY)));
  const distance=Math.hypot(last.correctedX-p0.correctedX,last.correctedY-p0.correctedY);
  const consensus=Math.min(...steps.map(s=>s.consensus));
  const quality=Math.min(consensus,minAppearance);
  if(extent>=0.035&&distance<0.035)
    return reasonResult('INCONCLUSIVE','Possible return trajectory or track switch: endpoints alone cannot establish direction.',
      seed.source,snapMomentSeconds,frames,points,steps,distance,quality);
  if(distance>=0.035)
    return reasonResult('DISPLACEMENT_CANDIDATE',
      'A tracked image patch displaced relative to estimated camera motion. Player identity, football motion type, and causal formation transition remain UNVERIFIED.',
      seed.source,snapMomentSeconds,frames,points,steps,distance,quality);
  return reasonResult('NO_DISPLACEMENT_DETECTED',
    'No substantial camera-corrected patch displacement detected within these sampled frames; this does NOT establish motion NONE.',
    seed.source,snapMomentSeconds,frames,points,steps,distance,quality);
}
