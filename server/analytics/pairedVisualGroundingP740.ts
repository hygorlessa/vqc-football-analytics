/**
 * VQC 7.4.0 — paired detector measurements on EXACTLY the same approved
 * DEVELOPMENT frames and independently reviewed human boxes.
 *
 * No GCS, database, model invocation, training, detector selection or tactical
 * publication. This comparator is NOT a dataset admission or authenticity gate:
 * callers must validate source-media hashes, human-review custody and licensing.
 */
import {CoachDevelopmentGoldSchema,evaluateDevelopmentVisualBenchmark,matchBoxes}
  from './visualBenchmark';
import {DensePreSnapManifestSchema} from './densePreSnapFrames';
import {OfflinePlayerDetectionsSchema} from './playerDetections';

export const PAIRED_VISUAL_CONTRACT='VQC-7.4.0-PAIRED-DETECTORS-DEV-01' as const;
export type PairedOutcome='BOTH_DETECTED'|'BASELINE_ONLY'|'CHALLENGER_ONLY'|'NEITHER_DETECTED';
export type PairedBoxBucket='AREA_LT_0_002'|'AREA_0_002_TO_LT_0_01'|'AREA_GTE_0_01';
export type PairedCounts={
  opportunities:number;bothDetected:number;baselineOnly:number;
  challengerOnly:number;neitherDetected:number;
  baselineRecall:number|null;challengerRecall:number|null;recallDeltaPercentagePoints:number|null;
};
export type DetectionTotals={
  predicted:number;tp:number;fp:number;fn:number;
  precision:number|null;recall:number|null;f1:number|null;meanMatchedIoU:number|null;
};
export type PairedDetectorFrame={
  index:number;cameraState:string;annotated:number;
  baseline:DetectionTotals;challenger:DetectionTotals;paired:PairedCounts;
};
export type PairedDetectorReport={
  contract:typeof PAIRED_VISUAL_CONTRACT;
  split:'DEVELOPMENT';
  status:'DESCRIPTIVE_OFFLINE_NOT_CERTIFIED';
  snapId:string;evidenceVersion:number;analysisRunId:string;sourceVideoSha256:string;
  reviewerId:string;
  baseline:{id:string;version:string;totals:DetectionTotals};
  challenger:{id:string;version:string;totals:DetectionTotals};
  total:PairedCounts;
  visibility:Record<'CLEAR'|'PARTIAL'|'HEAVILY_OCCLUDED',PairedCounts>;
  normalizedBoxArea:Record<PairedBoxBucket,PairedCounts>;
  annotationMethod:Record<'MANUAL'|'COPIED_VERIFIED',PairedCounts>;
  cameraState:Record<'STATIC'|'PAN'|'ZOOM'|'CUT'|'UNKNOWN',PairedCounts>;
  frames:PairedDetectorFrame[];
  canSelectModelAutomatically:false;
  canUseInTacticalAnalysis:false;
  canUseInTraining:false;
  automaticMotionApproval:false;
  caveats:readonly string[];
};
type Counter={
 opportunities:number;bothDetected:number;baselineOnly:number;
 challengerOnly:number;neitherDetected:number;
};
const empty=():Counter=>({opportunities:0,bothDetected:0,baselineOnly:0,
  challengerOnly:0,neitherDetected:0});
const precision5=(v:number)=>Number(v.toFixed(5));
const rate=(n:number,d:number)=>d?precision5(n/d):null;
const finished=(v:Counter):PairedCounts=>({
  ...v,baselineRecall:rate(v.bothDetected+v.baselineOnly,v.opportunities),
  challengerRecall:rate(v.bothDetected+v.challengerOnly,v.opportunities),
  recallDeltaPercentagePoints:v.opportunities
    ?precision5(100*(v.challengerOnly-v.baselineOnly)/v.opportunities):null
});
const withBuckets=<K extends string>(keys:readonly K[]):Record<K,Counter>=>
  Object.fromEntries(keys.map(k=>[k,empty()])) as Record<K,Counter>;
const finishBuckets=<K extends string>(o:Record<K,Counter>):Record<K,PairedCounts>=>
  Object.fromEntries(Object.entries(o).map(([k,v])=>[k,finished(v as Counter)])) as Record<K,PairedCounts>;
function update(v:Counter,baseline:boolean,challenger:boolean):void{
  v.opportunities++;
  if(baseline&&challenger)v.bothDetected++;
  else if(baseline)v.baselineOnly++;
  else if(challenger)v.challengerOnly++;
  else v.neitherDetected++;
}
function areaBand(area:number):PairedBoxBucket{
  if(area<0.002)return 'AREA_LT_0_002';
  if(area<0.01)return 'AREA_0_002_TO_LT_0_01';
  return 'AREA_GTE_0_01';
}
const VISIBILITY=['CLEAR','PARTIAL','HEAVILY_OCCLUDED'] as const;
const AREA=['AREA_LT_0_002','AREA_0_002_TO_LT_0_01','AREA_GTE_0_01'] as const;
const METHOD=['MANUAL','COPIED_VERIFIED'] as const;
const CAMERA=['STATIC','PAN','ZOOM','CUT','UNKNOWN'] as const;
function counts(report:ReturnType<typeof evaluateDevelopmentVisualBenchmark>):DetectionTotals{
  return{predicted:report.predictedObjects,tp:report.truePositive,fp:report.falsePositive,
    fn:report.falseNegative,precision:report.precision,recall:report.recall,
    f1:report.f1,meanMatchedIoU:report.meanMatchedIoU};
}
export function comparePairedDevelopmentDetectors(
  rawManifest:unknown,rawGold:unknown,rawBaseline:unknown,rawChallenger:unknown
):PairedDetectorReport{
  // Existing authoritative validators reject HOLDOUT, missing frames, stale SHA,
  // forged lineages, duplicate IDs and malformed detector candidates.
  const baselineScore=evaluateDevelopmentVisualBenchmark(rawManifest,rawGold,rawBaseline);
  const challengerScore=evaluateDevelopmentVisualBenchmark(rawManifest,rawGold,rawChallenger);
  const manifest=DensePreSnapManifestSchema.parse(rawManifest);
  const gold=CoachDevelopmentGoldSchema.parse(rawGold);
  const baseline=OfflinePlayerDetectionsSchema.parse(rawBaseline);
  const challenger=OfflinePlayerDetectionsSchema.parse(rawChallenger);
  if(baseline.detectorId===challenger.detectorId &&
     baseline.detectorVersion===challenger.detectorVersion)
    throw Error('PAIRED_IDENTICAL_DETECTOR_VERSION: the comparison must name different detector configurations');
  const goldFrames=new Map(gold.frames.map(f=>[f.frameIndex,f]));
  const baseFrames=new Map(baseline.frames.map(f=>[f.frameIndex,f]));
  const newFrames=new Map(challenger.frames.map(f=>[f.frameIndex,f]));
  const total=empty(),byVisibility=withBuckets(VISIBILITY),byArea=withBuckets(AREA),
    byMethod=withBuckets(METHOD),byCamera=withBuckets(CAMERA);
  const frames:PairedDetectorFrame[]=[];
  for(const reference of manifest.frames){
    const g=goldFrames.get(reference.index)!;
    const a=baseFrames.get(reference.index)!,b=newFrames.get(reference.index)!;
    const aMatches=matchBoxes(g.boxes.map(o=>o.box),a.candidates.map(c=>c.box));
    const bMatches=matchBoxes(g.boxes.map(o=>o.box),b.candidates.map(c=>c.box));
    const aHit=new Set(aMatches.map(p=>p.goldIndex)),bHit=new Set(bMatches.map(p=>p.goldIndex));
    const frameCounts=empty();
    for(let i=0;i<g.boxes.length;i++){
      const item=g.boxes[i],hitA=aHit.has(i),hitB=bHit.has(i);
      const visibility=item.visibility;
      const area=areaBand(item.box.width*item.box.height);
      const method=item.annotationMethod??'MANUAL';
      for(const counter of [total,frameCounts,byVisibility[visibility],byArea[area],
        byMethod[method],byCamera[g.cameraState]])update(counter,hitA,hitB);
    }
    const local=(source:{candidates:unknown[]},matches:{iou:number}[]):DetectionTotals=>{
      const tp=matches.length,fp=source.candidates.length-tp,fn=g.boxes.length-tp;
      const p=rate(tp,tp+fp),r=rate(tp,tp+fn);
      return{predicted:source.candidates.length,tp,fp,fn,precision:p,recall:r,
        f1:p===null||r===null?null:p+r===0?0:precision5(2*p*r/(p+r)),
        meanMatchedIoU:tp?precision5(matches.reduce((sum,m)=>sum+m.iou,0)/tp):null};
    };
    frames.push({index:reference.index,cameraState:g.cameraState,
      annotated:g.boxes.length,baseline:local(a,aMatches),challenger:local(b,bMatches),
      paired:finished(frameCounts)});
  }
  // All annotated boxes, including difficult and copied-but-confirmed cases, count
  // in denominators. Zero eligible objects remains null, never a perfect score.
  if(total.opportunities!==baselineScore.annotatedObjects||
     total.opportunities!==challengerScore.annotatedObjects)
    throw Error('PAIRED_GOLD_DENOMINATOR_MISMATCH');
  return{
    contract:PAIRED_VISUAL_CONTRACT,split:'DEVELOPMENT',
    status:'DESCRIPTIVE_OFFLINE_NOT_CERTIFIED',
    snapId:manifest.snapId,evidenceVersion:manifest.evidenceVersion,
    analysisRunId:manifest.analysisRunId,sourceVideoSha256:manifest.sourceVideoSha256,
    reviewerId:gold.reviewerId,
    baseline:{id:baseline.detectorId,version:baseline.detectorVersion,totals:counts(baselineScore)},
    challenger:{id:challenger.detectorId,version:challenger.detectorVersion,totals:counts(challengerScore)},
    total:finished(total),visibility:finishBuckets(byVisibility),
    normalizedBoxArea:finishBuckets(byArea),annotationMethod:finishBuckets(byMethod),
    cameraState:finishBuckets(byCamera),frames,
    canSelectModelAutomatically:false,canUseInTacticalAnalysis:false,
    canUseInTraining:false,automaticMotionApproval:false,
    caveats:[
      'Both detectors evaluated against the SAME human-reviewed DEVELOPMENT frames with IoU >= 0.5.',
      'Camera is a reviewed frame state, NOT an independently verified film-angle category.',
      'Box-area strata use normalized area <0.002, <0.01 or >=0.01; these are diagnostics, not validated football-size thresholds.',
      'Same-frame paired outcomes are correlated across adjacent frames and must not be counted as independent games/snaps.',
      'Predictions, even matching a human box, do not establish jersey identity, motion, formation or tactical correctness.',
      'Source hashes and contract checks do not prove human-review custody, media licensing or source-file integrity without external verification.',
      'FFmpeg seek timestamps are requests, not verified decoded PTS. No holdout or production claim.'
    ]
  };
}
