/** VQC 7.3.0: opponent-scoped, audited-only scouting with explicit denominators. */
import type { SnapMaster } from '../types/football';
export type TacticalDimension = 'playType' | 'formationFamily' | 'coverage' | 'front' | 'pressureType';
const DIMENSIONS: TacticalDimension[] = ['playType', 'formationFamily', 'coverage', 'front', 'pressureType'];
const isKnown = (v: unknown): v is string => typeof v === 'string' && Boolean(v.trim()) && v.trim().toUpperCase() !== 'UNKNOWN' && v.trim().toUpperCase() !== 'NONE';
/** Wilson score 95% bounds, robust for sparse bins. */
export function wilson95(k:number, n:number): [number,number] | null {
  if (!(n > 0) || !(k >= 0) || k > n) return null;
  const z = 1.95996398454, p = k/n, d = 1+z*z/n;
  const middle = (p+z*z/(2*n))/d, half=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;
  return [Number(Math.max(0,middle-half).toFixed(4)), Number(Math.min(1,middle+half).toFixed(4))];
}
export function buildTacticalDossier(snaps:SnapMaster[], opts:{opponent:string; gameId?:string; targetUnit?:SnapMaster['targetUnit']; minimumSample?:number}) {
  if (!opts.opponent?.trim()) throw new Error('Explicit opponent scope required');
  const minimumSample=Math.max(5, Math.min(100, Math.floor(opts.minimumSample || 5)));
  const scoped=snaps.filter(s=>s.opponent === opts.opponent && (!opts.gameId || s.gameId === opts.gameId) && (!opts.targetUnit || s.targetUnit === opts.targetUnit));
  const eligible=scoped.filter(s=>s.auditVerified === true && !s.isInconsistent && !s.legacyEvidenceUnverified &&
    ['VALIDATED','RECLASSIFIED'].includes(s.qcStatus) && s.useInAnalytics === 'YES' &&
    s.analyticsWeight > 0 && Number.isInteger(s.evidenceVersion) && (s.evidenceVersion || 0)>0 && Boolean(s.currentAnalysisRunId));
  // Exactly one canonical snap for each identity, to prevent duplicated film inflating percentages.
  const unique = [...new Map(eligible.map(s=>[`${s.gameId}/${s.snapId}`,s])).values()];
  const dimensions = DIMENSIONS.map(dimension=>{
    const groups = new Map<string,{ value:string; snapIds:string[] }>();
    const known=unique.filter(s=>isKnown(s[dimension]));
    for(const s of known){const value=String(s[dimension]);const b=groups.get(value)||{value,snapIds:[]};b.snapIds.push(s.snapId);groups.set(value,b);}
    const labels=[...groups.values()].map(b=>({value:b.value,count:b.snapIds.length,denominator:known.length,
      rate:Number((b.snapIds.length/known.length).toFixed(4)),interval95:wilson95(b.snapIds.length,known.length),
      snapIds:b.snapIds,status:known.length>=minimumSample?'DESCRIPTIVE_PATTERN':'INSUFFICIENT_SAMPLE'}));
    return {dimension, eligibleTotal:unique.length, knownDenominator:known.length, unknown:unique.length-known.length,
      minimumSample, labels:labels.sort((a,b)=>b.count-a.count||a.value.localeCompare(b.value))};
  });
  const situations=new Map<string,SnapMaster[]>();
  for(const s of unique){const key=`${s.down ?? 'UNKNOWN'}|${s.distanceBucket||'UNKNOWN'}|${s.fieldZone||'UNKNOWN'}`;
    situations.set(key,[...(situations.get(key)||[]),s]);}
  const situational=[...situations.entries()].map(([key,ss])=>{
    const known=ss.filter(s=>s.playType==='RUN'||s.playType==='PASS');
    const pass=known.filter(s=>s.playType==='PASS');
    return {key, n: ss.length, knownPlayTypes:known.length, excludedUnknown: ss.length-known.length,
      passCount:pass.length, passRate:known.length?Number((pass.length/known.length).toFixed(4)):null,
      passRateInterval95:wilson95(pass.length,known.length), snapIds:ss.map(s=>s.snapId),
      status:known.length>=minimumSample?'DESCRIPTIVE_PATTERN':'INSUFFICIENT_SAMPLE'};
  }).sort((a,b)=>b.n-a.n||a.key.localeCompare(b.key));
  return {version:'7.3.0',opponent:opts.opponent,gameId:opts.gameId||null,targetUnit:opts.targetUnit||null,
    scoped:scoped.length,eligible:unique.length,excluded:scoped.length-unique.length,
    minimumSample,dimensions,situational,source:'AUDITED_VQC_SNAPS_ONLY',
    notice:'Descriptive associations only. No external example enters counts; no causal or predictive claim is established.'};
}
