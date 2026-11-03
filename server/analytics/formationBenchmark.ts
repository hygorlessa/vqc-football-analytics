import type {SnapMaster,AnalysisRunRecord} from '../types/football';
import type {CoachFormationReference} from './coachFormationReference';
import {buildFormationCoachComparison, type FormationCoachComparison} from './formationCoachComparison';

export type BenchmarkPartition='DEVELOPMENT'|'HOLDOUT';
export type BenchmarkMetric={
  agent:string; partition:BenchmarkPartition; samples:number; match:number; mismatch:number;
  abstain:number; internalConflict:number; missing:number; scorable:number;
  agreementRate:number|null; coverageRate:number|null;
};
export type BenchmarkCase={
  snapId:string; gameId:string; opponent:string; angle:string;
  partition:BenchmarkPartition; formation:string; analysisRunId:string|null;
  evidenceVersion:number; qcStatus:string; statisticalWeight:number;
  comparison:FormationCoachComparison;
};
export type BenchmarkVersionMetric=BenchmarkMetric & {promptVersion:string; modelName:string};
export type FormationBenchmark={
  title:'Formation Ground Truth Benchmark';
  caseCount:number;
  developmentCount:number;
  holdoutCount:number;
  unscorableReferenceCount:number;
  minimumForRate:number;
  metrics:BenchmarkMetric[];
  versionMetrics:BenchmarkVersionMetric[];
  cases:BenchmarkCase[];
  warning:string;
};
const AGENTS=['FILM_TAGGER','FORMATION_VERIFIER','QC_VALIDATOR'];
type MutableMetrics={agent:string;partition:BenchmarkPartition;samples:number;match:number;mismatch:number;abstain:number;internalConflict:number;missing:number};
const key=(agent:string,partition:string,version='')=>agent+'|'+partition+'|'+version;
function add(m:MutableMetrics,result:string) {
 m.samples++;
 if(result==='MATCH')m.match++;
 else if(result==='MISMATCH')m.mismatch++;
 else if(result==='INTERNAL_CONFLICT')m.internalConflict++;
 else if(result==='NOT_AVAILABLE')m.missing++;
 else m.abstain++;
}
function complete(m:MutableMetrics,minN:number):BenchmarkMetric {
 const scorable=m.match+m.mismatch;
 return {...m,scorable,agreementRate:scorable>=minN?Number((100*m.match/scorable).toFixed(1)):null,
   coverageRate:m.samples>=minN?Number((100*scorable/m.samples).toFixed(1)):null};
}
const empty=(agent:string,partition:BenchmarkPartition):MutableMetrics=>({
 agent,partition,samples:0,match:0,mismatch:0,abstain:0,internalConflict:0,missing:0
});
function groupRunsBySnap(runs:readonly AnalysisRunRecord[]) {
 const map=new Map<string,AnalysisRunRecord[]>();
 for(const r of runs){const arr=map.get(r.snapId)||[];arr.push(r);map.set(r.snapId,arr)}
 return map;
}
export function buildFormationBenchmark(
 snaps:readonly SnapMaster[],
 references:readonly CoachFormationReference[],
 allRuns:readonly AnalysisRunRecord[],
 minimumForRate=5
):FormationBenchmark {
 const refs=new Map<string,CoachFormationReference[]>();
 for(const r of references){const list=refs.get(r.snapId)||[];list.push(r);refs.set(r.snapId,list)}
 const runs=groupRunsBySnap(allRuns);
 const cases:BenchmarkCase[]=[];
 const current=new Map<string,MutableMetrics>();
 const versions=new Map<string,MutableMetrics & {promptVersion:string;modelName:string}>();
 let unscorableReferenceCount=0;
 for(const snap of snaps){
  const rawRefs=(refs.get(snap.snapId)||[]).filter(r=>
    r.gameId===snap.gameId&&(!snap.ownerId||r.ownerId===snap.ownerId));
  if(!rawRefs.length)continue;
  const valid=rawRefs.filter(r=>r.evidenceVersion===(snap.evidenceVersion??1)&&
    Math.abs(r.snapMomentSeconds-snap.snapMomentSeconds)<0.01);
  if(!valid.length || new Set(valid.map(r=>r.formation)).size>1 ||
     new Set(valid.map(r=>r.benchmarkPartition||'DEVELOPMENT')).size>1){
    unscorableReferenceCount++;continue;
  }
  const partition=valid[0].benchmarkPartition||'DEVELOPMENT';
  const ownerRuns=(runs.get(snap.snapId)||[]).filter(run=>run.gameId===snap.gameId&&
    (!snap.ownerId||run.ownerId===snap.ownerId)&&run.evidenceVersion===(snap.evidenceVersion??1));
  const compared=buildFormationCoachComparison(snap,valid,ownerRuns);
  if(compared.status!=='CURRENT_REFERENCE'){unscorableReferenceCount++;continue;}
  cases.push({snapId:snap.snapId,gameId:snap.gameId,opponent:snap.opponent,
    angle:snap.filmIngestContext?.cameraAngle||snap.filmAngle||'UNKNOWN',
    partition,formation:compared.coachFormation||'UNKNOWN',
    analysisRunId:snap.currentAnalysisRunId??null,evidenceVersion:snap.evidenceVersion??1,
    qcStatus:snap.qcStatus,statisticalWeight:snap.analyticsWeight,comparison:compared});
  for(const row of compared.agents) {
    const k=key(row.agent,partition);
    if(!current.has(k))current.set(k,empty(row.agent,partition));
    add(current.get(k)!,row.verdict);
  }
  // Historical prompt versions are reported separately. Same snap may appear in different
  // versions: never present those nonpaired cohorts as a proof of improvement.
  const historical=new Map<string,AnalysisRunRecord>();
  for(const run of ownerRuns.filter(r=>AGENTS.includes(r.agentName))){
    const k=key(run.agentName,partition,run.promptVersion||'UNVERSIONED')+'|'+(run.modelName||'UNKNOWN');
    const prev=historical.get(k);
    if(!prev||run.executedAt>prev.executedAt)historical.set(k,run);
  }
  for(const [k,run] of historical){
    const pseudoSnap={...snap,currentAnalysisRunId:run.analysisRunId};
    const compare=buildFormationCoachComparison(pseudoSnap,valid,ownerRuns);
    const score=compare.agents.find(a=>a.agent===run.agentName);
    if(!score)continue;
    if(!versions.has(k))versions.set(k,{...empty(run.agentName,partition),
      promptVersion:run.promptVersion||'UNVERSIONED',modelName:run.modelName||'UNKNOWN'});
    add(versions.get(k)!,score.verdict);
  }
 }
 const metrics:Array<BenchmarkMetric>=[];
 for(const partition of ['DEVELOPMENT','HOLDOUT'] as const){
  for(const agent of AGENTS){
    metrics.push(complete(current.get(key(agent,partition))||empty(agent,partition),minimumForRate));
  }
 }
 const versionMetrics=[...versions.values()].map(v=>({
  ...complete(v,minimumForRate),promptVersion:v.promptVersion,modelName:v.modelName
 })).sort((a,b)=>a.agent.localeCompare(b.agent)||a.promptVersion.localeCompare(b.promptVersion));
 return {title:'Formation Ground Truth Benchmark',caseCount:cases.length,
  developmentCount:cases.filter(c=>c.partition==='DEVELOPMENT').length,
  holdoutCount:cases.filter(c=>c.partition==='HOLDOUT').length,unscorableReferenceCount,
  minimumForRate,metrics,versionMetrics,cases:cases.sort((a,b)=>a.gameId.localeCompare(b.gameId)||a.snapId.localeCompare(b.snapId)),
  warning:'Agreement with coach annotations is not verified model accuracy; development cases may have influenced prompts. Rates are hidden for fewer than five scorable cases. Historical version cohorts may differ, and all outputs remain separate from scouting and AI evidence.'};
}
