/**
 * P7-G10.18 — game-stratified visual diagnostic report and coach review queue.
 *
 * Pure/read-only. Requires the independent P7-G10.17 DEVELOPMENT cohort
 * validator first. Neither this module nor the parent authenticates reports:
 * human coach GOLD/source signatures and split custody are separate gates.
 *
 * Never turns frame metrics into formation, motion, routes or coaching truth.
 */
import {
  buildDevelopmentVisualCohortScorecard,
  VISUAL_COHORT_DEFAULT_POLICY,
  type VisualCohortInput,
  type VisualCohortPolicy,
  type DevelopmentVisualCohortScorecard,
  type VisualCohortCameraAngle
} from './developmentVisualCohortP7G1017';

export const VQC_P7G1018_CONTRACT='VQC-P7G10.18-COACH-ERROR-REVIEW-01' as const;

export type CoachReviewReason=
  'CLEAR_PLAYER_MISSED'|'PARTIAL_PLAYER_MISSED'|'OCCLUDED_PLAYER_MISSED'|
  'EXTRA_PLAYER_CANDIDATE'|'LOW_MATCHED_IOU'|'CAMERA_CUT_CONTEXT'|
  'ID_SWITCH_LOCATION_UNKNOWN'|'ID_COVERAGE_GAP_LOCATION_UNKNOWN';
export type CoachVisualReviewFinding={
  ownerId:string;
  gameId:string;
  canonicalSnapId:string;
  /** Identity aggregate has NO frame-level location. Never invent one. */
  frameIndex:number|null;
  cameraAngle:VisualCohortCameraAngle;
  reason:CoachReviewReason;
  priority:number;
  count:number;
  evidence:{
    truePositive:number|null;
    falsePositive:number|null;
    falseNegative:number|null;
    /** An IoU of 0.5 is matched at the benchmark boundary, not high quality. */
    lowestMatchedIoU:number|null;
  };
};
export type GameVisualDiagnostic={
  ownerId:string;
  gameId:string;
  snapCount:number;
  cameraAngles:VisualCohortCameraAngle[];
  evaluatedFrames:number;
  goldObjects:number;
  truePositive:number;
  falsePositive:number;
  falseNegative:number;
  precision:number|null;
  recall:number|null;
  f1:number|null;
  identityOpportunities:number;
  comparableIdentityPairs:number;
  identityCoverage:number|null;
  identitySwitches:number;
  conditionalIdentitySwitchRate:number|null;
};
export type VisualReviewPolicy={
  minGoldObjectsPerGame:number;
  minWorstGameRecall:number;
  minWorstCameraRecall:number;
  maxVisibleReviewFindings:number;
};
export const DEFAULT_VISUAL_REVIEW_POLICY:Readonly<VisualReviewPolicy>=Object.freeze({
  minGoldObjectsPerGame:66,
  minWorstGameRecall:0.70,
  minWorstCameraRecall:0.70,
  maxVisibleReviewFindings:80
});
export type GameReviewDiagnosticGate={
  code:'GAME_SAMPLE_TOO_SMALL'|'LOW_WORST_GAME_RECALL'|
    'CAMERA_SAMPLE_UNSCORABLE'|'LOW_WORST_CAMERA_RECALL';
  group:string;
};
export type DevelopmentVisualGameReviewReport={
  contract:typeof VQC_P7G1018_CONTRACT;
  partition:'DEVELOPMENT';
  certification:'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT';
  status:'BELOW_PILOT_THRESHOLDS'|'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED';
  cohort:DevelopmentVisualCohortScorecard;
  games:GameVisualDiagnostic[];
  macroGameRecall:number|null;
  worstGameRecall:number|null;
  worstCameraRecall:number|null;
  robustnessGates:GameReviewDiagnosticGate[];
  review:{
    totalFindings:number;
    visibleFindings:CoachVisualReviewFinding[];
    withheldFindings:number;
    reasonCounts:Record<CoachReviewReason,number>;
    /** Weighted per-game interleaving avoids showing only one film's errors. */
    ordering:'WORST_GAME_FIRST_ROUND_ROBIN_THEN_PRIORITY';
  };
  caveats:readonly string[];
};
const REASONS:readonly CoachReviewReason[]=[
  'CLEAR_PLAYER_MISSED','PARTIAL_PLAYER_MISSED','OCCLUDED_PLAYER_MISSED',
  'EXTRA_PLAYER_CANDIDATE','LOW_MATCHED_IOU','CAMERA_CUT_CONTEXT',
  'ID_SWITCH_LOCATION_UNKNOWN','ID_COVERAGE_GAP_LOCATION_UNKNOWN'
];
const round=(v:number)=>Number(v.toFixed(5));
const rate=(n:number,d:number):number|null=>d===0?null:round(n/d);
const f1=(p:number|null,r:number|null):number|null=>
  p===null||r===null?null:p+r===0?0:round(2*p*r/(p+r));
const validPolicy=(p:VisualReviewPolicy):boolean=>
  Number.isSafeInteger(p.minGoldObjectsPerGame)&&p.minGoldObjectsPerGame>0&&
  Number.isSafeInteger(p.maxVisibleReviewFindings)&&
  p.maxVisibleReviewFindings>=1&&p.maxVisibleReviewFindings<=500&&
  Number.isFinite(p.minWorstGameRecall)&&p.minWorstGameRecall>0&&
  p.minWorstGameRecall<=1&&
  Number.isFinite(p.minWorstCameraRecall)&&p.minWorstCameraRecall>0&&
  p.minWorstCameraRecall<=1;
type MutableGame={
  ownerId:string;gameId:string;snaps:number;angles:Set<VisualCohortCameraAngle>;
  frames:number;gold:number;tp:number;fp:number;fn:number;
  opportunities:number;comparable:number;switches:number;
};

function compareFindings(a:CoachVisualReviewFinding,b:CoachVisualReviewFinding):number{
  return b.priority-a.priority||
    a.ownerId.localeCompare(b.ownerId)||
    a.gameId.localeCompare(b.gameId)||
    a.canonicalSnapId.localeCompare(b.canonicalSnapId)||
    (a.frameIndex??-1)-(b.frameIndex??-1)||
    a.reason.localeCompare(b.reason);
}

/**
 * Frame findings refer to verified overlap/miss metrics, not reconstructed
 * objects or an inferred cause. Identity findings are clip-wide only.
 */
export function buildDevelopmentVisualGameReview(
  inputs:readonly VisualCohortInput[],
  cohortPolicy:VisualCohortPolicy=VISUAL_COHORT_DEFAULT_POLICY,
  reviewPolicy:VisualReviewPolicy=DEFAULT_VISUAL_REVIEW_POLICY
):DevelopmentVisualGameReviewReport{
  if(!validPolicy(reviewPolicy))throw Error('VISUAL_REVIEW_POLICY_INVALID');
  // Reject forged summaries, cross-split records and replayed snaps BEFORE
  // looking at any score, frame, coach selection or prioritization.
  const cohort=buildDevelopmentVisualCohortScorecard(inputs,cohortPolicy);
  const byGame=new Map<string,MutableGame>();
  const findings:CoachVisualReviewFinding[]=[];
  const reasonCounts=Object.fromEntries(REASONS.map(r=>[r,0])) as
    Record<CoachReviewReason,number>;
  for(const record of inputs){
    const {ownerId,gameId,canonicalSnapId,cameraAngle}=record.identity;
    const id=JSON.stringify([ownerId,gameId]);
    let g=byGame.get(id);
    if(!g){
      g={ownerId,gameId,snaps:0,angles:new Set(),frames:0,
        gold:0,tp:0,fp:0,fn:0,opportunities:0,comparable:0,switches:0};
      byGame.set(id,g);
    }
    g.snaps++;g.angles.add(cameraAngle);
    const r=record.report;
    g.frames+=r.evaluatedFrames;
    g.gold+=r.annotatedObjects;
    g.tp+=r.truePositive;g.fp+=r.falsePositive;g.fn+=r.falseNegative;
    g.opportunities+=r.identity.goldConsecutiveOpportunities;
    g.comparable+=r.identity.comparablePairs;
    g.switches+=r.identity.switches;
    const add=(reason:CoachReviewReason,count:number,
      frameIndex:number|null,priority:number,
      truePositive:number|null,falsePositive:number|null,
      falseNegative:number|null,lowestMatchedIoU:number|null)=>{
      if(count<=0)return;
      reasonCounts[reason]++;
      findings.push({ownerId,gameId,canonicalSnapId,frameIndex,cameraAngle,
        reason,priority,count,
        evidence:{truePositive,falsePositive,falseNegative,lowestMatchedIoU}});
    };
    for(const frame of r.frames){
      const min=frame.matchedIoUs.length?Math.min(...frame.matchedIoUs):null;
      const common=[frame.frameIndex,frame.truePositive,frame.falsePositive,
        frame.falseNegative,min] as const;
      add('CLEAR_PLAYER_MISSED',frame.visibilityMisses.CLEAR,
        common[0],1000+frame.visibilityMisses.CLEAR*10,...common.slice(1));
      add('PARTIAL_PLAYER_MISSED',frame.visibilityMisses.PARTIAL,
        common[0],700+frame.visibilityMisses.PARTIAL*10,...common.slice(1));
      add('OCCLUDED_PLAYER_MISSED',frame.visibilityMisses.HEAVILY_OCCLUDED,
        common[0],600+frame.visibilityMisses.HEAVILY_OCCLUDED*10,...common.slice(1));
      add('EXTRA_PLAYER_CANDIDATE',frame.falsePositive,
        common[0],750+frame.falsePositive*10,...common.slice(1));
      if(min!==null&&min<0.60)add('LOW_MATCHED_IOU',
        frame.matchedIoUs.filter(x=>x<0.60).length,
        common[0],450,...common.slice(1));
      if(frame.cameraState==='CUT')add('CAMERA_CUT_CONTEXT',
        1,common[0],150,...common.slice(1));
    }
    const absent=r.identity.unmatchedOpportunities;
    add('ID_COVERAGE_GAP_LOCATION_UNKNOWN',absent,null,
      900+Math.min(absent,100)*5,null,null,null,null);
    add('ID_SWITCH_LOCATION_UNKNOWN',r.identity.switches,null,
      1100+Math.min(r.identity.switches,100)*10,null,null,null,null);
  }
  const games=[...byGame.values()].map(g=>{
    const precision=rate(g.tp,g.tp+g.fp),recall=rate(g.tp,g.tp+g.fn);
    return {ownerId:g.ownerId,gameId:g.gameId,snapCount:g.snaps,
      cameraAngles:[...g.angles].sort(),evaluatedFrames:g.frames,
      goldObjects:g.gold,truePositive:g.tp,falsePositive:g.fp,
      falseNegative:g.fn,precision,recall,f1:f1(precision,recall),
      identityOpportunities:g.opportunities,comparableIdentityPairs:g.comparable,
      identityCoverage:rate(g.comparable,g.opportunities),
      identitySwitches:g.switches,
      conditionalIdentitySwitchRate:rate(g.switches,g.comparable)
    } satisfies GameVisualDiagnostic;
  }).sort((a,b)=>a.ownerId.localeCompare(b.ownerId)||a.gameId.localeCompare(b.gameId));
  const scored=games.filter(g=>g.recall!==null);
  const macroGameRecall=scored.length?
    round(scored.reduce((sum,g)=>sum+g.recall!,0)/scored.length):null;
  const worstGameRecall=scored.length?round(Math.min(...scored.map(g=>g.recall!))):null;
  const cameras=cohort.cameraAnglesBreakdown;
  const scoredCameras=cameras.filter(c=>c.recall!==null);
  const worstCameraRecall=scoredCameras.length?
    round(Math.min(...scoredCameras.map(c=>c.recall!))):null;
  const robustnessGates:GameReviewDiagnosticGate[]=[];
  for(const g of games){
    const key=JSON.stringify([g.ownerId,g.gameId]);
    if(g.goldObjects<reviewPolicy.minGoldObjectsPerGame)
      robustnessGates.push({code:'GAME_SAMPLE_TOO_SMALL',group:key});
    if(g.recall===null||g.recall<reviewPolicy.minWorstGameRecall)
      robustnessGates.push({code:'LOW_WORST_GAME_RECALL',group:key});
  }
  for(const camera of cameras){
    if(camera.recall===null)
      robustnessGates.push({code:'CAMERA_SAMPLE_UNSCORABLE',group:camera.group});
    else if(camera.recall<reviewPolicy.minWorstCameraRecall)
      robustnessGates.push({code:'LOW_WORST_CAMERA_RECALL',group:camera.group});
  }
  // Fair, deterministic triage: expose difficult games first and take one
  // finding per game per round, so the queue isn't monopolized by one film.
  const ranking=[...games].sort((a,b)=>
    (a.recall??-1)-(b.recall??-1)||
    a.ownerId.localeCompare(b.ownerId)||a.gameId.localeCompare(b.gameId));
  const groups=new Map<string,CoachVisualReviewFinding[]>();
  for(const finding of findings){
    const key=JSON.stringify([finding.ownerId,finding.gameId]);
    const group=groups.get(key)??[];group.push(finding);groups.set(key,group);
  }
  for(const rows of groups.values())rows.sort(compareFindings);
  const visible:CoachVisualReviewFinding[]=[];
  let depth=0;
  while(visible.length<reviewPolicy.maxVisibleReviewFindings){
    let added=false;
    for(const game of ranking){
      const group=groups.get(JSON.stringify([game.ownerId,game.gameId]))??[];
      if(depth<group.length){
        visible.push(group[depth]);added=true;
        if(visible.length>=reviewPolicy.maxVisibleReviewFindings)break;
      }
    }
    if(!added)break;
    depth++;
  }
  return {
    contract:VQC_P7G1018_CONTRACT,partition:'DEVELOPMENT',
    certification:'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT',
    status:cohort.pilotGate==='PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED'&&
      robustnessGates.length===0?
      'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED':'BELOW_PILOT_THRESHOLDS',
    cohort,games,macroGameRecall,worstGameRecall,worstCameraRecall,robustnessGates,
    review:{totalFindings:findings.length,visibleFindings:visible,
      withheldFindings:findings.length-visible.length,reasonCounts,
      ordering:'WORST_GAME_FIRST_ROUND_ROBIN_THEN_PRIORITY'},
    caveats:[
      'This is an offline queue from already validated DEVELOPMENT reports; no source film was inspected.',
      'A finding denotes a frame-level metric or an unlocated clip-level identity risk, never a diagnosed football cause.',
      'Macro and worst-game recall are descriptive; these are not a cluster-bootstrap confidence interval.',
      'Camera imbalance is visible, but a small camera stratum can still be optimistic.',
      'Pooled scores may hide a bad game; review the worst game and every camera breakdown.',
      'FrameIndex=null for identity gaps/switches: the existing benchmark cannot localize their exact occurrence.',
      'Coach review queue truncation is reported; unlisted findings remain counted.',
      'Neither this queue nor a passed pilot licenses automatic tactical decisions or uses protected HOLDOUT/GOLD.'
    ]
  };
}
