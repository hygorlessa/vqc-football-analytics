/**
 * VQC P7-G10.43: strictly offline evaluation of independently attested,
 * coach-reviewed DEVELOPMENT cases. Every row is re-checked by P7-G10.42.
 * Camera is an optional coach-declared HINT, not independently proven view.
 *
 * No live reads, routes, credentials, inference, model changes, HOLDOUT,
 * GOLD access, ledger settlement, deployment or automatic release.
 */
import type {StoredFormationOntologyAnnotation}
  from './formationOntologySubmissionP7G104';
import type {DevelopmentBenchmarkScope,ModelFormationEvidence}
  from './formationDevelopmentComparisonP7G105';
import {reviewScoutDevelopmentCaseP7G1042}
  from './scoutCoachReviewedComparisonP7G1042';
import {CameraAngleSchema,FilmIngestContextSchema}
  from '../analytics/filmIngestContext';
import type {ScoutGeometryNameP7G1039}
  from './formationScoutVocabularyP7G1039';

type ReviewCase={
  coach:StoredFormationOntologyAnnotation;
  model:ModelFormationEvidence;
  scope:DevelopmentBenchmarkScope;
};
export type ScoutCohortStratumP7G1043={
  label:string;
  cases:number;
  correct:number;
  wrong:number;
  abstained:number;
  predictionCoverage:number;
  selectiveExactMatchRate:number|null;
  wilson95LowerBound:number|null;
};
export type ScoutCohortReportP7G1043={
  contract:'VQC-P7G10.43-ATTESTED-DEVELOPMENT-COHORT-01';
  outcome:'EMPTY'|'INSUFFICIENT_SUPPORT'|'QUALITY_CONCERNS'|
    'DEVELOPMENT_DIAGNOSTIC_THRESHOLDS_MET';
  caseCount:number;
  distinctGames:number;
  correct:number;
  wrong:number;
  abstained:number;
  predictionCoverage:number|null;
  selectiveExactMatchRate:number|null;
  wilson95LowerBound:number|null;
  cameraHintGroups:ScoutCohortStratumP7G1043[];
  formationGroups:ScoutCohortStratumP7G1043[];
  backfieldGroups:ScoutCohortStratumP7G1043[];
  diagnosticReasons:string[];
  /** Synthetic CI fixtures are NOT measured model accuracy in real video. */
  evaluationScope:'OFFLINE_DEVELOPMENT_CONTRACT_ONLY';
  cameraProvenance:'COACH_PREUPLOAD_HINT_UNVERIFIED';
  coachReviewAttestation:'VALIDATED_CONTRACT_NOT_LIVE_DATABASE_CUSTODY';
  releaseStatus:'NOT_HOLDOUT_VALIDATED';
  canDeploy:false;canRetrain:false;canSpend:false;
  canAccessHoldout:false;canPublishGroundTruth:false;
};
export class ScoutCohortBlockedP7G1043 extends Error {
  constructor(public readonly code:string){
    super(code);this.name='ScoutCohortBlockedP7G1043';
  }
}
const deny=(code:string):never=>{throw new ScoutCohortBlockedP7G1043(code);};
type Outcome='CORRECT'|'WRONG'|'ABSTAIN';
type Row={outcome:Outcome;camera:string;family:string;backfield:string};
const cameraList=CameraAngleSchema.options;
const families:readonly ScoutGeometryNameP7G1039[]=[
  'TRIPS','DOUBLES_2X2','QUADS','THREE_BY_TWO','FIVE_BY_ZERO',
  'TWO_BY_ONE','ONE_BY_ONE','OTHER','EMPTY','UNKNOWN'
];
const count=(n:unknown):n is number=>
  typeof n==='number'&&Number.isInteger(n)&&n>=0&&n<=5;
function familyForCoach(l:unknown,r:unknown):ScoutGeometryNameP7G1039{
  if(!count(l)||!count(r)||l+r>5)return 'UNKNOWN';
  if((l===3&&r===1)||(l===1&&r===3))return 'TRIPS';
  if(l===2&&r===2)return 'DOUBLES_2X2';
  if((l===4&&r<=1)||(r===4&&l<=1))return 'QUADS';
  if((l===3&&r===2)||(l===2&&r===3))return 'THREE_BY_TWO';
  if((l===5&&r===0)||(l===0&&r===5))return 'FIVE_BY_ZERO';
  if((l===2&&r===1)||(l===1&&r===2))return 'TWO_BY_ONE';
  if(l===1&&r===1)return 'ONE_BY_ONE';
  return 'OTHER';
}
function cameraHint(scope:DevelopmentBenchmarkScope):string{
  const parsed=FilmIngestContextSchema.safeParse(
    scope.trustedSnap.filmIngestContext
  );
  return parsed.success?parsed.data.cameraAngle:'UNKNOWN';
}
function wilsonLower(correct:number,predicted:number):number|null{
  if(!predicted)return null;
  const z=1.959963984540054,phat=correct/predicted,z2=z*z;
  const center=phat+z2/(2*predicted);
  const margin=z*Math.sqrt(
    phat*(1-phat)/predicted+z2/(4*predicted*predicted)
  );
  return Math.max(0,(center-margin)/(1+z2/predicted));
}
function scoreGroup(label:string,rows:readonly Row[]):ScoutCohortStratumP7G1043{
  let correct=0,wrong=0,abstained=0;
  for(const row of rows){
    if(row.outcome==='CORRECT')correct++;
    else if(row.outcome==='WRONG')wrong++;
    else abstained++;
  }
  const predicted=correct+wrong;
  return {label,cases:rows.length,correct,wrong,abstained,
    predictionCoverage:rows.length?predicted/rows.length:0,
    selectiveExactMatchRate:predicted?correct/predicted:null,
    wilson95LowerBound:wilsonLower(correct,predicted)};
}
const empty=():ScoutCohortReportP7G1043=>({
  contract:'VQC-P7G10.43-ATTESTED-DEVELOPMENT-COHORT-01',
  outcome:'EMPTY',caseCount:0,distinctGames:0,correct:0,wrong:0,
  abstained:0,predictionCoverage:null,selectiveExactMatchRate:null,
  wilson95LowerBound:null,cameraHintGroups:[],formationGroups:[],
  backfieldGroups:[],diagnosticReasons:['NO_INDEPENDENT_REVIEWED_DEVELOPMENT_CASES'],
  evaluationScope:'OFFLINE_DEVELOPMENT_CONTRACT_ONLY',
  cameraProvenance:'COACH_PREUPLOAD_HINT_UNVERIFIED',
  coachReviewAttestation:'VALIDATED_CONTRACT_NOT_LIVE_DATABASE_CUSTODY',
  releaseStatus:'NOT_HOLDOUT_VALIDATED',canDeploy:false,
  canRetrain:false,canSpend:false,canAccessHoldout:false,
  canPublishGroundTruth:false
});
/**
 * Rejects the ENTIRE cohort on ANY disallowed/HOLDOUT/invalid row; never
 * computes a deceptively high denominator after silently dropping cases.
 * Exact match = BOTH family and numeric distribution agree on a current-run
 * shared SNAP frame (per P7-G10.42). NONCOMPARABLE => ABSTAIN, not a pass.
 */
export function evaluateScoutDevelopmentCohortP7G1043(
  input:readonly ReviewCase[]
):ScoutCohortReportP7G1043{
  if(!Array.isArray(input)||input.length>100)
    return deny('VQC_SCOUT_COHORT_INVALID_SIZE');
  if(input.length===0)return empty();
  const rows:Row[]=[];
  const seen=new Set<string>();
  const games=new Set<string>();
  for(const item of input){
    const scope=item?.scope,coach=item?.coach;
    if(!scope||!coach||!scope.trustedSnap)
      return deny('VQC_SCOUT_COHORT_UNTRUSTED_CASE');
    const snap=scope.trustedSnap;
    if(!snap.ownerId||!snap.gameId||!snap.snapId||
       typeof snap.ownerId!=='string'||
       typeof snap.gameId!=='string'||typeof snap.snapId!=='string')
      return deny('VQC_SCOUT_COHORT_SNAP_IDENTITY_MISSING');
    const key=JSON.stringify([snap.ownerId,snap.gameId,snap.snapId]);
    if(seen.has(key))
      return deny('VQC_SCOUT_COHORT_DUPLICATE_SNAP');
    seen.add(key);
    const review=reviewScoutDevelopmentCaseP7G1042(item);
    if(review.state==='BLOCKED')
      return deny('VQC_SCOUT_COHORT_DEVELOPMENT_ADMISSION_BLOCKED');
    if(review.state==='SINGLE_CASE_DIAGNOSTIC'&&
       (review.annotationReviewSource!=='COACH_REVIEWED_DEVELOPMENT'||
        !review.caseDiagnostic||review.caseDiagnostic.reviewedDevelopmentCases!==1))
      return deny('VQC_SCOUT_COHORT_REVIEW_EVIDENCE_INVALID');
    games.add(JSON.stringify([snap.ownerId,snap.gameId]));
    const outcome:Outcome=review.state!=='SINGLE_CASE_DIAGNOSTIC'?
      'ABSTAIN':review.geometryVerdict==='MATCH'?'CORRECT':
      review.geometryVerdict==='MISMATCH'?'WRONG':'ABSTAIN';
    const at=coach.data?.atSnap;
    const family=at?familyForCoach(at.eligibleLeft,at.eligibleRight):'UNKNOWN';
    const backfield=!at||at.backfieldEligibleCount===null?'UNKNOWN':
      at.backfieldEligibleCount===0?'EMPTY':'NONEMPTY';
    rows.push({outcome,camera:cameraHint(scope),family,backfield});
  }
  const total=scoreGroup('ALL',rows);
  const cameraHintGroups=cameraList
    .map(label=>scoreGroup(label,rows.filter(x=>x.camera===label)))
    .filter(x=>x.cases>0);
  const formationGroups=families
    .map(label=>scoreGroup(label,rows.filter(x=>x.family===label)))
    .filter(x=>x.cases>0);
  const backfieldGroups=['EMPTY','NONEMPTY','UNKNOWN']
    .map(label=>scoreGroup(label,rows.filter(x=>x.backfield===label)))
    .filter(x=>x.cases>0);
  const reasons:string[]=[];
  if(rows.length<30)reasons.push('MIN_30_INDEPENDENT_SNAPS_REQUIRED');
  if(games.size<3)reasons.push('MIN_3_INDEPENDENT_GAMES_REQUIRED');
  const unknownCamera=cameraHintGroups.find(x=>x.label==='UNKNOWN');
  if((unknownCamera?.cases??0)>rows.length*0.10)
    reasons.push('TOO_MANY_UNKNOWN_COACH_CAMERA_HINTS');
  const knownCameras=cameraHintGroups.filter(x=>x.label!=='UNKNOWN');
  if(knownCameras.filter(x=>x.cases>=10).length<2)
    reasons.push('MIN_2_CAMERA_ANGLES_WITH_10_SNAPS_EACH_REQUIRED');
  if(knownCameras.some(x=>x.cases<10))
    reasons.push('UNDERPOWERED_CAMERA_STRATUM');
  const scoredFamilies=formationGroups.filter(x=>x.label!=='UNKNOWN');
  if(scoredFamilies.filter(x=>x.cases>=8).length<2)
    reasons.push('MIN_2_FORMATION_FAMILIES_WITH_8_SNAPS_EACH_REQUIRED');
  if(scoredFamilies.some(x=>x.cases<5))
    reasons.push('UNDERPOWERED_FORMATION_STRATUM');
  if(total.predictionCoverage<0.85)
    reasons.push('PREDICTION_COVERAGE_BELOW_85_PERCENT');
  if(total.selectiveExactMatchRate===null||
     total.selectiveExactMatchRate<0.90)
    reasons.push('EXACT_MATCH_RATE_BELOW_90_PERCENT');
  if(total.wilson95LowerBound===null||total.wilson95LowerBound<0.80)
    reasons.push('WILSON_95_LOWER_BOUND_BELOW_80_PERCENT');
  if(knownCameras.some(x=>x.cases>=10&&
     (x.predictionCoverage<0.80||
      x.selectiveExactMatchRate===null||
      x.selectiveExactMatchRate<0.85)))
    reasons.push('CAMERA_STRATUM_QUALITY_BELOW_DIAGNOSTIC_MINIMUM');
  const supportReasons=reasons.filter(x=>
    x.includes('MIN_')||x.includes('UNDERPOWERED')||
    x.includes('UNKNOWN_COACH_CAMERA'));
  const outcome= supportReasons.length?'INSUFFICIENT_SUPPORT':
    reasons.length?'QUALITY_CONCERNS':
    'DEVELOPMENT_DIAGNOSTIC_THRESHOLDS_MET';
  return {
    ...empty(),
    outcome,caseCount:rows.length,distinctGames:games.size,
    correct:total.correct,wrong:total.wrong,abstained:total.abstained,
    predictionCoverage:total.predictionCoverage,
    selectiveExactMatchRate:total.selectiveExactMatchRate,
    wilson95LowerBound:total.wilson95LowerBound,
    cameraHintGroups,formationGroups,backfieldGroups,
    diagnosticReasons:reasons
  };
}
