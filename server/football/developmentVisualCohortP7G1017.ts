/**
 * P7-G10.17 — multi-game, multi-camera report-level DEVELOPMENT visual scorecard.
 *
 * This is a pure, synthetic/offline AGGREGATOR, NOT a dataset authority.
 * The caller MUST independently validate the underlying manifests, HUMAN GOLD,
 * detection runs, split provenance and source hashes, e.g. by executing the
 * existing evaluateDevelopmentVisualBenchmark on authorized DEVELOPMENT-only.
 * Valid-looking JSON is not proof of trusted original-run provenance.
 */
import type {VisualBenchmarkReport,VisualFrameMetrics} from '../analytics/visualBenchmark';

export const VQC_P7G1017_CONTRACT='VQC-P7G10.17-VISUAL-COHORT-01' as const;
export type VisualCohortPolicy={
  minSnaps:number;minGames:number;minCameraAngles:number;
  minAnnotatedObjects:number;minIdentityOpportunities:number;
  minIdentityComparableCoverage:number;minDetectionPrecision:number;
  minDetectionRecall:number;maxIdentitySwitchRate:number;
};
export const VISUAL_COHORT_DEFAULT_POLICY:Readonly<VisualCohortPolicy>=Object.freeze({
  minSnaps:50,
  minGames:5,
  minCameraAngles:2,
  minAnnotatedObjects:500,
  minIdentityOpportunities:100,
  minIdentityComparableCoverage:0.80,
  minDetectionPrecision:0.80,
  minDetectionRecall:0.80,
  maxIdentitySwitchRate:0.05
});
export type VisualCohortCameraAngle='SIDELINE'|'WIDE'|'ALL-22'|'ENDZONE'|'DRONE'|'BROADCAST'|'HANDHELD'|'OTHER'|'UNKNOWN';
export type VisualCohortInput={
  identity:{
    ownerId:string;gameId:string;canonicalSnapId:string;
    sourceVideoSha256:string;cameraAngle:VisualCohortCameraAngle;
  };
  /** Direct result of verified DEVELOPMENT visual evaluator; NOT raw model output. */
  report:VisualBenchmarkReport;
};
type Counts={tp:number;fp:number;fn:number;annotated:number;predicted:number};
export type VisualCohortSlice=Counts & {
  count:number;
  precision:number|null;recall:number|null;f1:number|null;
  meanMatchedIoU:number|null;
};
export type VisualCohortStratum=VisualCohortSlice & {group:string};
export type VisualCohortGate={
  code:
    'INSUFFICIENT_SNAPS'|'INSUFFICIENT_GAMES'|'INSUFFICIENT_CAMERA_ANGLES'|
    'INSUFFICIENT_ANNOTATIONS'|'LOW_PRECISION'|'LOW_RECALL'|
    'INSUFFICIENT_IDENTITY_OPPORTUNITIES'|'LOW_IDENTITY_COVERAGE'|
    'HIGH_IDENTITY_SWITCH_RATE';
};
export type DevelopmentVisualCohortScorecard={
  contract:typeof VQC_P7G1017_CONTRACT;
  partition:'DEVELOPMENT';
  certification:'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT';
  pilotGate:'BELOW_PILOT_THRESHOLDS'|'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED';
  distinctSnaps:number;distinctGames:number;cameraAngles:number;
  distinctSourceVideoHashes:number;
  aggregate:VisualCohortSlice;
  identity:{
    consecutiveOpportunities:number;comparablePairs:number;
    missedOpportunities:number;coverage:number|null;
    switches:number;switchRate:number|null;
  };
  cameraAnglesBreakdown:VisualCohortStratum[];
  cameraStateBreakdown:VisualCohortStratum[];
  missedGoldByVisibility:Record<'CLEAR'|'PARTIAL'|'HEAVILY_OCCLUDED',number>;
  gates:VisualCohortGate[];
  caveats:readonly string[];
};

type Internal=Counts&{count:number;iouSum:number;iouCount:number};
const EMPTY=():Internal=>({tp:0,fp:0,fn:0,annotated:0,predicted:0,count:0,iouSum:0,iouCount:0});
const sum=(a:Internal,b:Internal)=>{
  a.tp+=b.tp;a.fp+=b.fp;a.fn+=b.fn;
  a.annotated+=b.annotated;a.predicted+=b.predicted;
  a.count+=b.count;a.iouSum+=b.iouSum;a.iouCount+=b.iouCount;
};
const rounded=(v:number)=>Number(v.toFixed(5));
const safeRate=(n:number,d:number)=>d===0?null:rounded(n/d);
function finish(x:Internal):VisualCohortSlice{
  const precision=safeRate(x.tp,x.tp+x.fp),recall=safeRate(x.tp,x.tp+x.fn);
  const f1=precision===null||recall===null?null:
    precision+recall===0?0:rounded(2*precision*recall/(precision+recall));
  return {count:x.count,tp:x.tp,fp:x.fp,fn:x.fn,
    annotated:x.annotated,predicted:x.predicted,precision,recall,f1,
    meanMatchedIoU:safeRate(x.iouSum,x.iouCount)};
}
function safeCount(v:number):boolean{
  return Number.isSafeInteger(v)&&v>=0&&v<=1_000_000;
}
function checkedMetrics(frame:VisualFrameMetrics):Internal{
  const vals=[frame.frameIndex,frame.goldCount,frame.predictionCount,frame.truePositive,
    frame.falsePositive,frame.falseNegative];
  if(vals.some(v=>!safeCount(v))||frame.frameIndex>44||
    frame.truePositive+frame.falsePositive!==frame.predictionCount||
    frame.truePositive+frame.falseNegative!==frame.goldCount||
    frame.matchedIoUs.length!==frame.truePositive||
    !['STATIC','PAN','ZOOM','CUT','UNKNOWN'].includes(frame.cameraState))
    throw Error('COHORT_INCONSISTENT_FRAME_COUNTS');
  for(const iou of frame.matchedIoUs){
    if(!Number.isFinite(iou)||iou<0.5||iou>1)throw Error('COHORT_INVALID_MATCH_IOU');
  }
  const visibility=frame.visibilityMisses;
  if(!visibility||!['CLEAR','PARTIAL','HEAVILY_OCCLUDED'].every(k=>
    safeCount(visibility[k as keyof typeof visibility]))||
    visibility.CLEAR+visibility.PARTIAL+visibility.HEAVILY_OCCLUDED!==frame.falseNegative)
    throw Error('COHORT_INVALID_VISIBILITY_MISSES');
  return {tp:frame.truePositive,fp:frame.falsePositive,fn:frame.falseNegative,
    annotated:frame.goldCount,predicted:frame.predictionCount,count:1,
    iouSum:frame.matchedIoUs.reduce((a,b)=>a+b,0),
    iouCount:frame.matchedIoUs.length};
}
function approx(a:number|null,b:number|null):boolean{
  return a===null&&b===null || a!==null&&b!==null&&
    Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=0.00002;
}
function requireOriginalEvaluatedReport(report:VisualBenchmarkReport):Internal{
  if(!report||report.version!=='VQC-7.3.3-DEVELOPMENT-BENCHMARK-01'||
    report.split!=='DEVELOPMENT'||
    report.purpose!=='OFFLINE_DEVELOPMENT_EVALUATION_ONLY'||
    report.status!=='MEASURED_WITH_HUMAN_REFERENCE'||
    report.canUseInTacticalAnalysis!==false||
    report.automaticMotionApproval!==false||
    report.footballMotion!=='NOT_EVALUATED'||
    !Array.isArray(report.frames)||!safeCount(report.evaluatedFrames)||
    report.evaluatedFrames<3||report.evaluatedFrames>45||
    report.frames.length!==report.evaluatedFrames)
    throw Error('COHORT_UNVERIFIED_DEVELOPMENT_REPORT');
  const frames=new Set<number>(),total=EMPTY();
  for(const frame of report.frames){
    if(frames.has(frame.frameIndex))throw Error('COHORT_DUPLICATE_FRAME');
    frames.add(frame.frameIndex);
    sum(total,checkedMetrics(frame));
  }
  const r=finish(total);
  if(!safeCount(report.annotatedObjects)||!safeCount(report.predictedObjects)||
    !safeCount(report.truePositive)||!safeCount(report.falsePositive)||
    !safeCount(report.falseNegative)||
    total.annotated!==report.annotatedObjects||
    total.predicted!==report.predictedObjects||
    total.tp!==report.truePositive||total.fp!==report.falsePositive||
    total.fn!==report.falseNegative||
    !approx(r.precision,report.precision)||!approx(r.recall,report.recall)||
    !approx(r.f1,report.f1)||
    !approx(r.meanMatchedIoU,report.meanMatchedIoU))
    throw Error('COHORT_INCONSISTENT_REPORT_SUMMARY');
  // Cross-check the claimed identity-pair coverage against available TP
  // detections in each adjacent original frame. This is a conservative upper
  // bound; the benchmark itself carries the authoritative matching details.
  const ordered=[...report.frames].sort((a,b)=>a.frameIndex-b.frameIndex);
  let possiblePairs=0,possibleGoldPairs=0;
  for(let i=1;i<ordered.length;i++){
    if(ordered[i].frameIndex!==ordered[i-1].frameIndex+1)continue;
    possiblePairs+=Math.min(ordered[i-1].truePositive,ordered[i].truePositive);
    possibleGoldPairs+=Math.min(ordered[i-1].goldCount,ordered[i].goldCount);
  }
  const id=report.identity;
  if(!id||![id.goldConsecutiveOpportunities,id.comparablePairs,
      id.switches,id.unmatchedOpportunities].every(safeCount)||
    id.comparablePairs>id.goldConsecutiveOpportunities||
    id.comparablePairs>possiblePairs||
    id.goldConsecutiveOpportunities>possibleGoldPairs||
    id.switches>id.comparablePairs||
    id.unmatchedOpportunities!==id.goldConsecutiveOpportunities-id.comparablePairs||
    !approx(id.switchRate,safeRate(id.switches,id.comparablePairs)))
    throw Error('COHORT_INCONSISTENT_IDENTITY_COVERAGE');
  return total;
}
function validPolicy(p:VisualCohortPolicy):boolean{
  return [p.minSnaps,p.minGames,p.minCameraAngles,p.minAnnotatedObjects,
    p.minIdentityOpportunities].every(n=>Number.isSafeInteger(n)&&n>0) &&
    [p.minIdentityComparableCoverage,p.minDetectionPrecision,p.minDetectionRecall,
      p.maxIdentitySwitchRate].every(n=>Number.isFinite(n)&&n>=0&&n<=1);
}
/**
 * Safety: empty or one-game pilot cannot pass. Multiple runs of the same snap
 * cannot create fake independent samples; no synthetic result is certification.
 */
export function buildDevelopmentVisualCohortScorecard(
  inputs:readonly VisualCohortInput[],
  policy:VisualCohortPolicy=VISUAL_COHORT_DEFAULT_POLICY
):DevelopmentVisualCohortScorecard{
  if(!validPolicy(policy)||!Array.isArray(inputs)||inputs.length>20000)
    throw Error('COHORT_INVALID_INPUT_OR_POLICY');
  const snaps=new Set<string>(),games=new Set<string>(),videos=new Set<string>();
  const angles=new Map<string,Internal>(),cameraStates=new Map<string,Internal>();
  const total=EMPTY();
  const missed={CLEAR:0,PARTIAL:0,HEAVILY_OCCLUDED:0};
  let opp=0,comparable=0,switches=0;
  for(const record of inputs){
    const id=record?.identity,report=record?.report;
    if(!id||!report||![id.ownerId,id.gameId,id.canonicalSnapId].every(v=>
      typeof v==='string'&&v.length>0&&v.length<=160)||
      !/^[a-f0-9]{64}$/i.test(id.sourceVideoSha256)||
      !['SIDELINE','WIDE','ALL-22','ENDZONE','DRONE','BROADCAST','HANDHELD','OTHER','UNKNOWN'].includes(id.cameraAngle)||
      report.snapId!==id.canonicalSnapId)
      throw Error('COHORT_INVALID_OR_UNBOUND_SNAP_IDENTITY');
    const key=JSON.stringify([id.ownerId,id.gameId,id.canonicalSnapId]);
    if(snaps.has(key))throw Error('COHORT_DUPLICATE_CANONICAL_SNAP');
    snaps.add(key);games.add(JSON.stringify([id.ownerId,id.gameId]));
    videos.add(id.sourceVideoSha256.toLowerCase());
    const count=requireOriginalEvaluatedReport(report);
    sum(total,count);
    let cam=angles.get(id.cameraAngle);
    if(!cam){cam=EMPTY();angles.set(id.cameraAngle,cam);}
    // For both camera and camera-state strata, count means evaluated frames.
    sum(cam,count);
    for(const frame of report.frames){
      const state=frame.cameraState;
      let stratum=cameraStates.get(state);
      if(!stratum){stratum=EMPTY();cameraStates.set(state,stratum);}
      sum(stratum,checkedMetrics(frame));
      missed.CLEAR+=frame.visibilityMisses.CLEAR;
      missed.PARTIAL+=frame.visibilityMisses.PARTIAL;
      missed.HEAVILY_OCCLUDED+=frame.visibilityMisses.HEAVILY_OCCLUDED;
    }
    opp+=report.identity.goldConsecutiveOpportunities;
    comparable+=report.identity.comparablePairs;
    switches+=report.identity.switches;
  }
  const aggregate=finish(total),coverage=safeRate(comparable,opp),
    switchRate=safeRate(switches,comparable);
  const gates:VisualCohortGate[]=[];
  const gate=(code:VisualCohortGate['code'])=>gates.push({code});
  if(snaps.size<policy.minSnaps)gate('INSUFFICIENT_SNAPS');
  if(games.size<policy.minGames)gate('INSUFFICIENT_GAMES');
  if(angles.size<policy.minCameraAngles)gate('INSUFFICIENT_CAMERA_ANGLES');
  if(total.annotated<policy.minAnnotatedObjects)gate('INSUFFICIENT_ANNOTATIONS');
  if(aggregate.precision===null||aggregate.precision<policy.minDetectionPrecision)
    gate('LOW_PRECISION');
  if(aggregate.recall===null||aggregate.recall<policy.minDetectionRecall)
    gate('LOW_RECALL');
  if(opp<policy.minIdentityOpportunities)gate('INSUFFICIENT_IDENTITY_OPPORTUNITIES');
  if(coverage===null||coverage<policy.minIdentityComparableCoverage)
    gate('LOW_IDENTITY_COVERAGE');
  if(switchRate===null||switchRate>policy.maxIdentitySwitchRate)
    gate('HIGH_IDENTITY_SWITCH_RATE');
  const breakdown=(values:Map<string,Internal>):VisualCohortStratum[] =>
    [...values.entries()].sort(([a],[b])=>a.localeCompare(b))
      .map(([group,c])=>({group,...finish(c)}));
  return {
    contract:VQC_P7G1017_CONTRACT,partition:'DEVELOPMENT',
    certification:'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT',
    pilotGate:gates.length?'BELOW_PILOT_THRESHOLDS':'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED',
    distinctSnaps:snaps.size,distinctGames:games.size,cameraAngles:angles.size,
    distinctSourceVideoHashes:videos.size,aggregate,
    identity:{consecutiveOpportunities:opp,comparablePairs:comparable,
      missedOpportunities:opp-comparable,coverage,switches,switchRate},
    cameraAnglesBreakdown:breakdown(angles),
    cameraStateBreakdown:breakdown(cameraStates),
    missedGoldByVisibility:missed,gates,
    caveats:[
      'Only externally verified original-run DEVELOPMENT human-coach benchmark reports may be supplied.',
      'The report aggregator checks internal counts, NOT authenticity of annotations or completeness of the development inventory.',
      'Multiple snaps can share one source video; source SHA is not a substitute for canonical play identity.',
      'Micro-F1 and ID-switch rates are pooled; game and camera correlations invalidate naive independence assumptions.',
      'Low ID-switch rate with low comparable-pair coverage does NOT prove reliable jersey/athlete tracking.',
      'Camera-state slices describe frame-level detection, not continuity or generalization across unseen opponents.',
      'Detection IoU >= 0.5 does not validate football positions, motion, fronts, coverage, routes or assignments.',
      'GOLD and HOLDOUT are not evaluated; pilot thresholds are prospective study design, not production certification.'
    ]
  };
}
