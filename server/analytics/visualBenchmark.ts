import {z} from 'zod';
import {DensePreSnapManifestSchema} from './densePreSnapFrames';
import {OfflinePlayerDetectionsSchema,NormalizedPlayerBoxSchema,reviewOfflinePlayerDetections} from './playerDetections';
import {associateOfflinePlayerCandidates} from './playerAssociation';

/** VQC 7.3.3 - real-film measurement, not AI ground truth or training data for holdouts. */
export const VISUAL_BENCHMARK_VERSION='VQC-7.3.3-DEVELOPMENT-BENCHMARK-01' as const;
const SHA256=z.string().regex(/^[a-fA-F0-9]{64}$/);
const GoldBoxSchema=z.object({
  annotationId:z.string().min(1).max(120),
  /** Explicit identity may be reused only when the coach visually confirmed the same athlete. */
  athleteId:z.string().min(1).max(80).nullable(),
  identityConfidence:z.enum(['COACH_CONFIRMED','UNKNOWN']),
  visibility:z.enum(['CLEAR','PARTIAL','HEAVILY_OCCLUDED']),
  /** Legacy boxes without this field are treated as manually annotated. */
  annotationMethod:z.enum(['MANUAL','COPIED_VERIFIED']).optional(),
  copiedFromFrameIndex:z.number().int().min(0).max(44).optional(),
  box:NormalizedPlayerBoxSchema
}).strict().superRefine((v,ctx)=>{
  if((v.identityConfidence==='COACH_CONFIRMED') !== (v.athleteId!==null))
    ctx.addIssue({code:'custom',message:'Confirmed identity requires athleteId; unknown identity must be null.'});
  if((v.annotationMethod==='COPIED_VERIFIED') !== (v.copiedFromFrameIndex!==undefined))
    ctx.addIssue({code:'custom',message:'Copied boxes require COPIED_VERIFIED and a source frame index.'});
});
const GoldFrameSchema=z.object({
  frameIndex:z.number().int().min(0).max(44),
  frameSha256:SHA256,
  timestampSeconds:z.number().finite().nonnegative(),
  /** Must be explicitly reviewed, including a confirmed empty frame. */
  reviewStatus:z.literal('COACH_REVIEWED'),
  cameraState:z.enum(['STATIC','PAN','ZOOM','CUT','UNKNOWN']),
  boxes:z.array(GoldBoxSchema).max(80)
}).strict().superRefine((f,ctx)=>{
  const ids=new Set<string>(),athletes=new Set<string>();
  f.boxes.forEach((b,i)=>{
    if(ids.has(b.annotationId))ctx.addIssue({code:'custom',message:'Duplicate annotationId',path:['boxes',i]});
    ids.add(b.annotationId);
    if(b.copiedFromFrameIndex===f.frameIndex)
      ctx.addIssue({code:'custom',message:'Copied source must differ from destination frame',path:['boxes',i]});
    if(b.athleteId){
      if(athletes.has(b.athleteId))ctx.addIssue({code:'custom',message:'Duplicate confirmed athleteId in frame',path:['boxes',i]});
      athletes.add(b.athleteId);
    }
  });
});
export const CoachDevelopmentGoldSchema=z.object({
  version:z.literal('VQC-7.3.3-COACH-GOLD-01'),
  datasetSplit:z.literal('DEVELOPMENT'),
  provenance:z.literal('HUMAN_COACH_ANNOTATION'),
  snapId:z.string().min(1).max(120),
  evidenceVersion:z.number().int().min(1),
  analysisRunId:z.string().min(1).max(160),
  sourceVideoSha256:SHA256,
  reviewerId:z.string().min(2).max(120),
  frames:z.array(GoldFrameSchema).min(3).max(45)
}).strict().superRefine((gold,ctx)=>{
  const sourceFrames=new Map(gold.frames.map(frame=>[frame.frameIndex,frame]));
  gold.frames.forEach((frame,i)=>frame.boxes.forEach((box,j)=>{
    if(box.annotationMethod!=='COPIED_VERIFIED')return;
    const origin=sourceFrames.get(box.copiedFromFrameIndex!);
    if(frame.cameraState!=='STATIC'||origin?.cameraState!=='STATIC')
      ctx.addIssue({code:'custom',
        message:'Copied boxes require STATIC camera in both source and destination frames.',
        path:['frames',i,'boxes',j]});
  }));
});
export type CoachDevelopmentGold=z.infer<typeof CoachDevelopmentGoldSchema>;
type Box=z.infer<typeof NormalizedPlayerBoxSchema>;
type GoldFrame=z.infer<typeof GoldFrameSchema>;
type Prediction=z.infer<typeof OfflinePlayerDetectionsSchema>;

export function intersectionOverUnion(a:Box,b:Box):number{
  const width=Math.max(0,Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x));
  const height=Math.max(0,Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y));
  const inter=width*height,areaA=a.width*a.height,areaB=b.width*b.height;
  return inter/(areaA+areaB-inter);
}
type Match={goldIndex:number;predictionIndex:number;iou:number};
/**
 * Maximum-cardinality bipartite matching at IoU >= 0.5.
 * Sorted adjacency makes equal-cardinality tie-breaking deterministic.
 * Does NOT greedily use just highest individual IoU (which can reduce TP).
 */
export function matchBoxes(
  gold:readonly Box[],predicted:readonly Box[],minimumIoU=0.5
):Match[]{
  if(!Number.isFinite(minimumIoU)||minimumIoU<=0||minimumIoU>1)
    throw new Error('IoU threshold out of bounds');
  const adj=gold.map((g,gi)=>predicted.map((p,pi)=>({gi,pi,iou:intersectionOverUnion(g,p)}))
    .filter(pair=>pair.iou>=minimumIoU)
    .sort((a,b)=>b.iou-a.iou||a.pi-b.pi));
  const owner=Array<number>(predicted.length).fill(-1);
  function augment(g:number,visited:Set<number>):boolean{
    for(const edge of adj[g]){
      if(visited.has(edge.pi))continue;
      visited.add(edge.pi);
      if(owner[edge.pi]===-1||augment(owner[edge.pi],visited)){
        owner[edge.pi]=g;return true;
      }
    }
    return false;
  }
  for(let gi=0;gi<gold.length;gi++)augment(gi,new Set());
  return owner.flatMap((gi,pi)=>gi===-1?[]:[{
    goldIndex:gi,predictionIndex:pi,iou:intersectionOverUnion(gold[gi],predicted[pi])
  }]).sort((a,b)=>a.goldIndex-b.goldIndex);
}
export type VisualFrameMetrics={
  frameIndex:number;
  cameraState:GoldFrame['cameraState'];
  goldCount:number;predictionCount:number;
  truePositive:number;falsePositive:number;falseNegative:number;
  matchedIoUs:number[];
  visibilityMisses:Record<'CLEAR'|'PARTIAL'|'HEAVILY_OCCLUDED',number>;
};
export interface VisualBenchmarkReport{
  version:typeof VISUAL_BENCHMARK_VERSION;
  purpose:'OFFLINE_DEVELOPMENT_EVALUATION_ONLY';
  split:'DEVELOPMENT';
  status:'MEASURED_WITH_HUMAN_REFERENCE';
  snapId:string;evidenceVersion:number;analysisRunId:string;
  detectorId:string;detectorVersion:string;reviewerId:string;
  evaluatedFrames:number;annotatedObjects:number;predictedObjects:number;
  truePositive:number;falsePositive:number;falseNegative:number;
  precision:number|null;recall:number|null;f1:number|null;
  meanMatchedIoU:number|null;
  annotationProvenance:{manuallyDrawn:number;copiedAndIndividuallyVerified:number};
  identity:{goldConsecutiveOpportunities:number;comparablePairs:number;switches:number;switchRate:number|null;unmatchedOpportunities:number};
  frames:VisualFrameMetrics[];
  /** A measured detection score does not certify football motion or player re-identification. */
  canUseInTacticalAnalysis:false;
  automaticMotionApproval:false;
  footballMotion:'NOT_EVALUATED';
  evaluationCaveats:string[];
}
const round=(x:number)=>Number(x.toFixed(5));
export function evaluateDevelopmentVisualBenchmark(
  manifestRaw:unknown,goldRaw:unknown,predictionsRaw:unknown
):VisualBenchmarkReport{
  const manifest=DensePreSnapManifestSchema.parse(manifestRaw);
  const gold=CoachDevelopmentGoldSchema.parse(goldRaw);
  const detections=OfflinePlayerDetectionsSchema.parse(predictionsRaw);
  const review=reviewOfflinePlayerDetections(manifest,detections);
  if(review.status!=='READY_FOR_HUMAN_REVIEW')
    throw new Error('BENCHMARK_DETECTIONS_UNVERIFIED: '+review.status+' '+review.reasons.join('; '));
  if(gold.snapId!==manifest.snapId ||
     gold.evidenceVersion!==manifest.evidenceVersion ||
     gold.analysisRunId!==manifest.analysisRunId ||
     gold.sourceVideoSha256.toLowerCase()!==manifest.sourceVideoSha256.toLowerCase())
    throw new Error('BENCHMARK_GOLD_LINEAGE_MISMATCH');
  if(gold.frames.length!==manifest.frameCount)
    throw new Error('BENCHMARK_GOLD_COVERAGE_INCOMPLETE');
  const goldByIndex=new Map(gold.frames.map(f=>[f.frameIndex,f]));
  if(goldByIndex.size!==gold.frames.length)
    throw new Error('BENCHMARK_DUPLICATE_GOLD_FRAME');
  for(const reference of manifest.frames){
    const frame=goldByIndex.get(reference.index);
    if(!frame || frame.frameSha256.toLowerCase()!==reference.sha256.toLowerCase() ||
       Math.abs(frame.timestampSeconds-reference.timestampSeconds)>0.0005)
      throw new Error('BENCHMARK_GOLD_FRAME_MISMATCH: '+reference.index);
  }
  const predictionByIndex=new Map(detections.frames.map(f=>[f.frameIndex,f]));
  const associations=associateOfflinePlayerCandidates(manifest,detections);
  const predictedTrackIds=new Map<string,string>();
  for(const segment of associations.trackSegments)
    for(const point of segment.points){
      const key=point.frameIndex+':'+point.detectionId;
      if(predictedTrackIds.has(key))throw new Error('TRACK_DUPLICATE_DETECTION_REFERENCE');
      predictedTrackIds.set(key,segment.trackId);
    }
  const frameMetrics:VisualFrameMetrics[]=[];
  let tp=0,fp=0,fn=0,goldCount=0,predCount=0,iouSum=0;
  let manuallyDrawn=0,copiedAndIndividuallyVerified=0;
  const perFrameIdentity:Array<Map<string,string|null>>=[];
  const goldIdentityPresent:Array<Set<string>>=[];
  for(const reference of manifest.frames){
    const goldFrame=goldByIndex.get(reference.index)!;
    const detected=predictionByIndex.get(reference.index)!;
    const pairs=matchBoxes(goldFrame.boxes.map(b=>b.box),detected.candidates.map(p=>p.box));
    const matchedGold=new Set(pairs.map(m=>m.goldIndex));
    const t=pairs.length,f=detected.candidates.length-t,n=goldFrame.boxes.length-t;
    const visibilityMisses={CLEAR:0,PARTIAL:0,HEAVILY_OCCLUDED:0};
    goldFrame.boxes.forEach((b,i)=>{
      if(!matchedGold.has(i))visibilityMisses[b.visibility]++;
      if(b.annotationMethod==='COPIED_VERIFIED')copiedAndIndividuallyVerified++;
      else manuallyDrawn++;
    });
    const identity=new Map<string,string|null>();
    const present=new Set<string>();
    goldFrame.boxes.forEach(b=>{if(b.identityConfidence==='COACH_CONFIRMED')present.add(b.athleteId!);});
    for(const m of pairs){
      const b=goldFrame.boxes[m.goldIndex];
      if(b.identityConfidence==='COACH_CONFIRMED'){
        const candidate=detected.candidates[m.predictionIndex];
        identity.set(b.athleteId!,predictedTrackIds.get(reference.index+':'+candidate.detectionId)??null);
      }
      iouSum+=m.iou;
    }
    perFrameIdentity.push(identity);goldIdentityPresent.push(present);
    frameMetrics.push({frameIndex:reference.index,cameraState:goldFrame.cameraState,
      goldCount:goldFrame.boxes.length,predictionCount:detected.candidates.length,
      truePositive:t,falsePositive:f,falseNegative:n,
      matchedIoUs:pairs.map(x=>round(x.iou)),visibilityMisses});
    tp+=t;fp+=f;fn+=n;goldCount+=goldFrame.boxes.length;predCount+=detected.candidates.length;
  }
  // ID switches only on consecutive coach-confirmed frames, where BOTH boxes
  // were detected and joined to candidate segments. Report missing coverage separately.
  let opportunities=0,comparable=0,switches=0;
  for(let i=1;i<perFrameIdentity.length;i++){
    for(const athleteId of goldIdentityPresent[i]){
      if(!goldIdentityPresent[i-1].has(athleteId))continue;
      opportunities++;
      const left=perFrameIdentity[i-1].get(athleteId),right=perFrameIdentity[i].get(athleteId);
      if(!left||!right)continue;
      comparable++;
      if(left!==right)switches++;
    }
  }
  const precision=tp+fp?round(tp/(tp+fp)):null;
  const recall=tp+fn?round(tp/(tp+fn)):null;
  const f1=precision===null||recall===null?null
    :precision+recall===0?0:round(2*precision*recall/(precision+recall));
  return {version:VISUAL_BENCHMARK_VERSION,purpose:'OFFLINE_DEVELOPMENT_EVALUATION_ONLY',
    split:'DEVELOPMENT',status:'MEASURED_WITH_HUMAN_REFERENCE',
    snapId:manifest.snapId,evidenceVersion:manifest.evidenceVersion,
    analysisRunId:manifest.analysisRunId,
    detectorId:detections.detectorId,detectorVersion:detections.detectorVersion,
    reviewerId:gold.reviewerId,evaluatedFrames:manifest.frameCount,
    annotatedObjects:goldCount,predictedObjects:predCount,
    truePositive:tp,falsePositive:fp,falseNegative:fn,
    precision,recall,f1,meanMatchedIoU:tp?round(iouSum/tp):null,
    annotationProvenance:{manuallyDrawn,copiedAndIndividuallyVerified},
    identity:{goldConsecutiveOpportunities:opportunities,comparablePairs:comparable,
      switches,switchRate:comparable?round(switches/comparable):null,
      unmatchedOpportunities:opportunities-comparable},
    frames:frameMetrics,canUseInTacticalAnalysis:false,
    automaticMotionApproval:false,footballMotion:'NOT_EVALUATED',
    evaluationCaveats:[
      'IoU >= 0.5 measures candidate box overlap, not jersey identity or route understanding.',
      'ID switch rate excludes undetected/unconfirmed consecutive pairs; report coverage separately.',
      'Frame timestamps are FFmpeg requested seek times, not verified actual decoded PTS.',
      'This development split cannot establish generalization to unseen teams, cameras or holdout film.',
      'Gold labels require human coach review; machine-generated boxes are NEVER ground truth.',
      'Copied boxes preserve geometry only and require separate visual confirmation in each frame; their positions do not prove absence of football motion.'
    ]};
}
