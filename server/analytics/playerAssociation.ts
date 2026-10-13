import {DensePreSnapManifestSchema} from './densePreSnapFrames';
import {
  OfflinePlayerDetectionsSchema,
  reviewOfflinePlayerDetections,
  type OfflinePlayerDetections
} from './playerDetections';

export const TRACK_ASSOCIATION_VERSION='VQC-7.3.2-ASSOCIATION-REVIEW-01' as const;
type Detection=OfflinePlayerDetections['frames'][number]['candidates'][number];
export interface TrackCandidatePoint {
  frameIndex:number;
  timestampSeconds:number;
  detectionId:string;
  x:number;
  y:number;
  width:number;
  height:number;
  detectorScore:number;
}
export interface TrackSegment {
  trackId:string;
  points:TrackCandidatePoint[];
  status:'UNVERIFIED_ASSOCIATION';
  /** No camera homography or player identity verification is asserted. */
  playerIdentity:'UNKNOWN';
}
export interface OfflineAssociationReport {
  version:typeof TRACK_ASSOCIATION_VERSION;
  status:'REVIEW_ONLY';
  snapId:string;
  evidenceVersion:number;
  analysisRunId:string;
  detectorId:string;
  trackSegments:TrackSegment[];
  ambiguousAssociationCount:number;
  rejectedLongJumpCount:number;
  coverage:'COMPLETE_DETECTION_SUBMISSION';
  playerIdentity:'UNVERIFIED';
  cameraStabilization:'NOT_VERIFIED';
  motion:'UNKNOWN';
  automaticMotionApproval:false;
  canUseInTacticalAnalysis:false;
}
/** Detection outputs are not unique real-player identities; deterministic matching is only a candidate. */
function center(d:Detection):{x:number;y:number}{
  return {x:d.box.x+d.box.width/2,y:d.box.y+d.box.height/2};
}
function toPoint(d:Detection,frameIndex:number,timestampSeconds:number):TrackCandidatePoint{
  return {frameIndex,timestampSeconds,detectionId:d.detectionId,
    x:d.box.x,y:d.box.y,width:d.box.width,height:d.box.height,
    detectorScore:d.modelScore};
}
function cost(a:TrackCandidatePoint,b:Detection,deltaSeconds:number):number{
  const p=center(b), ax=a.x+a.width/2, ay=a.y+a.height/2;
  const distance=Math.hypot(p.x-ax,p.y-ay);
  // Conservative sampling gate: per-frame candidate associations are uncertain.
  const maxDisplacement=Math.min(0.16,0.02+deltaSeconds*0.5);
  const aArea=a.width*a.height, bArea=b.box.width*b.box.height;
  const sizeRatio=bArea/aArea;
  if(distance>maxDisplacement || sizeRatio<0.5 || sizeRatio>2)return Infinity;
  const heightChange=Math.abs(Math.log(b.box.height/a.height));
  return distance+0.025*heightChange;
}
/**
 * Conservative one-to-one MUTUAL nearest-neighbor association. Uncertain ties
 * are not linked; an ambiguous identity gets a new temporary segment instead.
 * No prediction across missing frames or camera cuts; none becomes football motion.
 */
export function associateOfflinePlayerCandidates(manifestInput:unknown,detectionsInput:unknown):OfflineAssociationReport{
  const manifest=DensePreSnapManifestSchema.parse(manifestInput);
  const batch=OfflinePlayerDetectionsSchema.parse(detectionsInput);
  const review=reviewOfflinePlayerDetections(manifest,batch);
  if(review.status!=='READY_FOR_HUMAN_REVIEW')
    throw new Error('ASSOCIATION_REQUIRES_COMPLETE_VERIFIED_LINEAGE: '+review.status+' '+review.reasons.join('; '));
  const frames=[...batch.frames].sort((a,b)=>a.frameIndex-b.frameIndex);
  const segments:TrackSegment[]=[];
  let ambiguous=0,longJumps=0;
  let previousActive:TrackSegment[]=[];
  for(const frame of frames){
    const candidates=[...frame.candidates].sort((a,b)=>a.detectionId.localeCompare(b.detectionId));
    const costs=previousActive.map(segment=>candidates.map(det=>
      cost(segment.points[segment.points.length-1],det,
        frame.timestampSeconds-segment.points[segment.points.length-1].timestampSeconds)));
    const bestForSegment=costs.map(row=>{
      const ranked=row.map((v,i)=>({v,i})).filter(x=>Number.isFinite(x.v)).sort((a,b)=>a.v-b.v||a.i-b.i);
      return ranked.length&&(!ranked[1]||ranked[1].v-ranked[0].v>0.015) ? ranked[0].i : -1;
    });
    const bestForDetection=candidates.map((_,ci)=>{
      const ranked=costs.map((row,ti)=>({v:row[ci],ti})).filter(x=>Number.isFinite(x.v))
        .sort((a,b)=>a.v-b.v||a.ti-b.ti);
      return ranked.length&&(!ranked[1]||ranked[1].v-ranked[0].v>0.015) ? ranked[0].ti : -1;
    });
    const nextActive:TrackSegment[]=[];
    const matched=new Set<number>();
    for(let ti=0;ti<previousActive.length;ti++){
      const ci=bestForSegment[ti];
      if(ci<0)continue;
      if(bestForDetection[ci]!==ti)continue;
      // Defensively forbid bridging a missing / reordered frame.
      const segment=previousActive[ti],last=segment.points[segment.points.length-1];
      if(frame.frameIndex-last.frameIndex!==1)continue;
      segment.points.push(toPoint(candidates[ci],frame.frameIndex,frame.timestampSeconds));
      matched.add(ci);
      nextActive.push(segment);
    }
    for(let ci=0;ci<candidates.length;ci++){
      if(matched.has(ci))continue;
      const nearest=costs.reduce((best,row)=>Math.min(best,row[ci]??Infinity),Infinity);
      if(Number.isFinite(nearest))ambiguous++;
      else if(previousActive.length>0)longJumps++;
      const newSegment:TrackSegment={
        trackId:'candidate-track-'+String(segments.length).padStart(4,'0'),
        status:'UNVERIFIED_ASSOCIATION',playerIdentity:'UNKNOWN',
        points:[toPoint(candidates[ci],frame.frameIndex,frame.timestampSeconds)]
      };
      segments.push(newSegment);
      nextActive.push(newSegment);
    }
    previousActive=nextActive;
  }
  return {version:TRACK_ASSOCIATION_VERSION,status:'REVIEW_ONLY',
    snapId:manifest.snapId,evidenceVersion:manifest.evidenceVersion,
    analysisRunId:manifest.analysisRunId,detectorId:batch.detectorId,
    trackSegments:segments,ambiguousAssociationCount:ambiguous,
    rejectedLongJumpCount:longJumps,
    coverage:'COMPLETE_DETECTION_SUBMISSION',
    playerIdentity:'UNVERIFIED',cameraStabilization:'NOT_VERIFIED',
    motion:'UNKNOWN',automaticMotionApproval:false,
    canUseInTacticalAnalysis:false};
}
