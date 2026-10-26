/**
 * VQC P7-G10.15 — read-only DEVELOPMENT benchmark reporting.
 *
 * A pilot score is NOT a release certificate and this function does not load
 * data, verify dataset custody or promote AI annotations to human ground truth.
 * Call only with outputs already validated by compareFormationDevelopment().
 *
 * Never score HOLDER/HOLDOUT/GOLD and never collapse contested/unknown to match.
 * Rates include Wilson 95% uncertainty and explicit sample coverage.
 */
import {
  summarizeFormationAxes,
  type FormationBenchmarkObservation,
  type FormationAxis,
  type AxisVerdict
} from './formationDevelopmentComparisonP7G105';

export const VQC_P7G1015_SCORECARD_CONTRACT='VQC-P7G10.15-DEVELOPMENT-SCORECARD-01' as const;
const REQUIRED_AXES=[
  'NUMERIC_DISTRIBUTION','OFFENSE_RELATIVE_SIDE','BACKFIELD_ELIGIBLES'
] as const satisfies readonly FormationAxis[];
export type RequiredFormationAxis=typeof REQUIRED_AXES[number];

export type DevelopmentScorecardPolicy={
  minIndependentSnaps:number;
  minIndependentGames:number;
  minComparableCoverage:number;
  minWilsonLowerBound95:number;
};
export const DEFAULT_DEVELOPMENT_SCORECARD_POLICY:Readonly<DevelopmentScorecardPolicy>=Object.freeze({
  minIndependentSnaps:30,
  minIndependentGames:5,
  minComparableCoverage:0.80,
  minWilsonLowerBound95:0.75
});
export type ScorecardAxis={
  axis:FormationAxis;
  matches:number;
  mismatches:number;
  contested:number;
  notComparable:number;
  notScoredBlockedOrMissing:number;
  evaluatedSamples:number;
  comparableSamples:number;
  /** Fraction of all distinct admitted input snaps with valid match/mismatch. */
  coverage:number;
  agreement:number|null;
  /** Lower bound of Wilson 95% CI; null when denominator is zero. */
  wilsonLower95:number|null;
};
export type ScorecardGate={
  code:'TOO_FEW_SNAPS'|'TOO_FEW_GAMES'|'LOW_COVERAGE'|
       'UNCERTAIN_AGREEMENT'|'UNSCORABLE_AXIS';
  axis:RequiredFormationAxis|null;
};
export type DevelopmentScorecard={
  contract:typeof VQC_P7G1015_SCORECARD_CONTRACT;
  partition:'DEVELOPMENT';
  certification:'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT';
  pilotGate:'BELOW_DEFINED_THRESHOLDS'|'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED';
  independentSnaps:number;
  independentGames:number;
  blockedComparisons:number;
  insufficientComparisons:number;
  scoredComparisons:number;
  axes:ScorecardAxis[];
  gates:ScorecardGate[];
  caveats:readonly string[];
};

function validPolicy(p:DevelopmentScorecardPolicy):boolean{
 return Number.isSafeInteger(p.minIndependentSnaps)&&p.minIndependentSnaps>0 &&
  Number.isSafeInteger(p.minIndependentGames)&&p.minIndependentGames>0 &&
  Number.isFinite(p.minComparableCoverage)&&p.minComparableCoverage>0&&p.minComparableCoverage<=1 &&
  Number.isFinite(p.minWilsonLowerBound95)&&p.minWilsonLowerBound95>0&&p.minWilsonLowerBound95<=1;
}
function round(x:number):number{return Number(x.toFixed(6));}
/** Wilson binomial lower 95% bound; avoids misleading 100% from one snap. */
export function wilsonLower95(matches:number,denominator:number):number|null{
 if(!Number.isSafeInteger(matches)||!Number.isSafeInteger(denominator)||
  matches<0||denominator<0||matches>denominator)throw Error('INVALID_WILSON_COUNTS');
 if(denominator===0)return null;
 const z=1.95996398454,p=matches/denominator,k=z*z;
 const lower=(p+k/(2*denominator)-z*Math.sqrt((p*(1-p)+k/(4*denominator))/denominator))/
   (1+k/denominator);
 return round(Math.max(0,Math.min(1,lower)));
}
const allowedVerdicts=new Set<AxisVerdict>(['MATCH','MISMATCH','NOT_COMPARABLE','CONTESTED']);

/**
 * Strictly validates the axis vectors instead of accepting selectively
 * reported successes. All 12 contract axes must be present exactly once in
 * every nonblocked comparison; missing/duplicate axes are fatal.
 *
 * One snap counts once across runs/reviews/frames. The underlying P7G10.5
 * comparator remains the trust boundary for DEVELOPMENT admission.
 */
export function buildDevelopmentFormationScorecard(
 observations:readonly FormationBenchmarkObservation[],
 policy:DevelopmentScorecardPolicy=DEFAULT_DEVELOPMENT_SCORECARD_POLICY
):DevelopmentScorecard{
 if(!validPolicy(policy))throw Error('SCORECARD_POLICY_INVALID');
 if(!Array.isArray(observations)||observations.length>20000)
   throw Error('SCORECARD_INPUT_INVALID');
 // Identity validation and duplicate original snap rejection happen here.
 const aggregate=summarizeFormationAxes(observations);
 const expected=new Set(aggregate.map(x=>x.axis));
 let blocked=0,insufficient=0,scored=0;
 const games=new Set<string>();
 for(const row of observations){
   const c=row.comparison;
   games.add(JSON.stringify([row.identity.ownerId,row.identity.gameId]));
   if(c.status==='BLOCKED'){
     blocked++;
     if(c.axes.length!==0)throw Error('BLOCKED_COMPARISON_CONTAINS_AXES');
     continue;
   }
   if(c.status!=='COMPARABLE'&&c.status!=='INSUFFICIENT')
     throw Error('COMPARISON_STATUS_INVALID');
   const unique=new Set<string>();
   for(const a of c.axes){
     if(!expected.has(a.axis) || !allowedVerdicts.has(a.verdict) ||
        unique.has(a.axis))throw Error('INVALID_OR_DUPLICATE_SCORECARD_AXIS');
     unique.add(a.axis);
   }
   if(unique.size!==expected.size)throw Error('INCOMPLETE_SCORECARD_AXES');
   const hasScored=c.axes.some((a:{verdict:AxisVerdict})=>a.verdict==='MATCH'||a.verdict==='MISMATCH');
   if(c.status==='COMPARABLE'&&!hasScored ||
      c.status==='INSUFFICIENT'&&hasScored)throw Error('SCORECARD_STATUS_VECTOR_CONTRADICTION');
   if(c.status==='COMPARABLE')scored++;
   else insufficient++;
 }
 const total=observations.length;
 const axes=aggregate.map(a=>{
   const present=a.matches+a.mismatches+a.nonComparable+a.contested;
   if(present>total)throw Error('SCORECARD_AXIS_DENOMINATOR_OVERFLOW');
   const comparableSamples=a.knownDenominator;
   return {
     axis:a.axis,
     matches:a.matches,mismatches:a.mismatches,
     contested:a.contested,notComparable:a.nonComparable,
     notScoredBlockedOrMissing:total-present,
     evaluatedSamples:total,comparableSamples,
     coverage:total?round(comparableSamples/total):0,
     agreement:a.agreementRate===null?null:round(a.agreementRate),
     wilsonLower95:wilsonLower95(a.matches,comparableSamples)
   };
 });
 const gates:ScorecardGate[]=[];
 const push=(code:ScorecardGate['code'],axis:RequiredFormationAxis|null=null)=>{
   gates.push({code,axis});
 };
 if(total<policy.minIndependentSnaps)push('TOO_FEW_SNAPS');
 if(games.size<policy.minIndependentGames)push('TOO_FEW_GAMES');
 for(const axis of REQUIRED_AXES){
   const data=axes.find(a=>a.axis===axis);
   if(!data||data.comparableSamples===0){push('UNSCORABLE_AXIS',axis);continue;}
   if(data.coverage<policy.minComparableCoverage)push('LOW_COVERAGE',axis);
   if(data.wilsonLower95===null||data.wilsonLower95<policy.minWilsonLowerBound95)
     push('UNCERTAIN_AGREEMENT',axis);
 }
 return {
   contract:VQC_P7G1015_SCORECARD_CONTRACT,
   partition:'DEVELOPMENT',
   certification:'NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT',
   pilotGate:gates.length===0?'PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED':'BELOW_DEFINED_THRESHOLDS',
   independentSnaps:total,independentGames:games.size,
   blockedComparisons:blocked,insufficientComparisons:insufficient,
   scoredComparisons:scored,axes,gates,
   caveats:[
     'Only already verified DEVELOPMENT comparisons; the scorecard does not independently authenticate stored attestations.',
     'Blocked, CONTESTED and NOT_COMPARABLE examples never contribute to agreement, but remain in total sample coverage.',
     'Wilson intervals concern comparable snaps only. Coverage and independent game counts must be reported alongside them.',
     'Multiple snaps from one game are correlated; Wilson intervals are descriptive, not cluster-adjusted inferential guarantees.',
     'Protected GOLD/HOLDOUT are never accessed or certified and must not be used for threshold tuning.',
     'Source media and coach review must have independent custody; a model-authored coach label is not ground truth.',
     'No tactical post-snap, jersey-tracking, motion or play-calling accuracy is established by pre-snap formation agreement.'
   ]
 };
}
