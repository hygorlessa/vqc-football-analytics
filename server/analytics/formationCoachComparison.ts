import type { AnalysisRunRecord, FormationGeometry, SnapMaster } from '../types/football';
import type { CoachFormationReference } from './coachFormationReference';
import { assessFormationGeometry } from '../football/formationRules';

export type CoachComparisonVerdict =
  | 'MATCH' | 'MISMATCH' | 'INTERNAL_CONFLICT' | 'INDETERMINATE' | 'NOT_AVAILABLE';
export type CoachComparisonStatus =
  | 'CURRENT_REFERENCE' | 'NO_CURRENT_REFERENCE' | 'CONFLICTING_COACH_REFERENCES';
export interface FormationAgentComparison {
  agent: 'FILM_TAGGER' | 'FORMATION_VERIFIER' | 'QC_VALIDATOR';
  runRecordId: string | null;
  modelName: string | null;
  claimedDistribution: string;
  claimedTripsSide: string;
  verdict: CoachComparisonVerdict;
  reason: string;
  evidenceFrameIndices: number[];
}
export interface FormationCoachComparison {
  snapId: string;
  evidenceVersion: number;
  analysisRunId: string | null;
  snapMomentSeconds: number;
  qcStatus: SnapMaster['qcStatus'];
  analyticsWeight: number;
  status: CoachComparisonStatus;
  referenceId: string | null;
  coachFormation: string | null;
  coachDistribution: string | null;
  coachFrameCitationsCount: number;
  activeReferenceCount: number;
  historicalReferenceCount: number;
  agents: FormationAgentComparison[];
  note: string;
}
const AGENTS = ['FILM_TAGGER','FORMATION_VERIFIER','QC_VALIDATOR'] as const;
type AgentName = typeof AGENTS[number];
type GeometryAssessment =
 | { kind: 'USABLE'; distribution: string; side: string; indices: number[] }
 | { kind: 'INTERNAL_CONFLICT' | 'INDETERMINATE'; distribution: string; side: string; indices: number[]; reason: string };
const rec=(v:unknown):Record<string,unknown>|null=>
  v!==null && typeof v==='object' && !Array.isArray(v) ? v as Record<string,unknown> : null;

export function inspectFormationGeometry(raw:unknown):GeometryAssessment {
  const g=rec(raw);
  if(!g)return {kind:'INDETERMINATE',distribution:'UNKNOWN',side:'UNKNOWN',indices:[],reason:'No original geometry from this agent'};
  const distribution=typeof g.atSnapDistribution==='string'?g.atSnapDistribution:'UNKNOWN';
  const side=typeof g.tripsSide==='string'?g.tripsSide:'UNKNOWN';
  const indices=Array.isArray(g.evidenceFrameIndices)
    ? g.evidenceFrameIndices.filter((x):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=0) : [];
  const census=assessFormationGeometry(g as Partial<FormationGeometry>);
  if(!census.classifiable){
    const conflictCodes=new Set(['DISTRIBUTION_COUNT_MISMATCH','ELIGIBLE_TOTAL_MISMATCH',
      'EMPTY_BACKFIELD_CONFLICT','SIDE_COMPONENT_MISMATCH','TRIPS_SIDE_MISMATCH']);
    const kind=census.issues.some(issue=>conflictCodes.has(issue))?'INTERNAL_CONFLICT':'INDETERMINATE';
    return {kind,distribution,side,indices,reason:`Formation census: ${census.issues.join(', ')}`};
  }
  const counts:{[key:string]:[number,number,string]}={
    '3X1':[3,1,'LEFT'],'1X3':[1,3,'RIGHT'],
    '3X0':[3,0,'LEFT'],'0X3':[0,3,'RIGHT'],'2X2':[2,2,'NONE']
  };
  const expected=counts[distribution];
  if(!expected)return {kind:'INDETERMINATE',distribution,side,indices,reason:'Unsupported or unknown eligible distribution'};
  if(typeof g.eligibleLeft!=='number'||typeof g.eligibleRight!=='number')
    return {kind:'INDETERMINATE',distribution,side,indices,reason:'Eligible counts are not proven'};
  if(g.eligibleLeft!==expected[0]||g.eligibleRight!==expected[1] ||
      (side!=='UNKNOWN'&&side!==expected[2])) {
    return {kind:'INTERNAL_CONFLICT',distribution,side,indices,reason:'Declared side/counts disagree with distribution'};
  }
  if(side==='UNKNOWN'&&distribution!=='2X2')
    return {kind:'INDETERMINATE',distribution,side,indices,reason:'Offense-relative side not established'};
  // All fields are visual claims, not independently verified frame truth.
  return {kind:'USABLE',distribution,side,indices};
}
function getSourceGeometry(run:AnalysisRunRecord|null,agent:AgentName):unknown {
  const output=rec(run?.parsedModelOutput);
  if(!output)return null;
  return agent==='FILM_TAGGER'?output.formationGeometry:
    agent==='FORMATION_VERIFIER'?output.geometry:output.formationRecount;
}
function getAgentRow(agent:AgentName,run:AnalysisRunRecord|null,reference:CoachFormationReference|null):FormationAgentComparison {
  const geom=inspectFormationGeometry(getSourceGeometry(run,agent));
  const base={agent,runRecordId:run?.runId??null,modelName:run?.modelName??null,
    claimedDistribution:geom.distribution,claimedTripsSide:geom.side,evidenceFrameIndices:geom.indices};
  if(!run)return {...base,verdict:'NOT_AVAILABLE',reason:'No active-run artifact for this agent'};
  if(!reference)return {...base,verdict:'INDETERMINATE',reason:'No unique current coach reference'};
  if(geom.kind!=='USABLE')return {...base,verdict:geom.kind,reason:geom.reason};
  const match=geom.distribution===reference.atSnapDistribution&&geom.side===reference.tripsSide;
  return {...base,verdict:match?'MATCH':'MISMATCH',
    reason:match?'Structured geometry agrees with coach annotation':'Structured geometry differs from coach annotation'};
}
/** Read-only comparison of current analysis-run original model outputs against coach annotations.
 * Never infers that an agent is correct from QC recommendation, normalized snap fields or older runs.
 */
export function buildFormationCoachComparison(
  snap:SnapMaster, references:readonly CoachFormationReference[], runs:readonly AnalysisRunRecord[]
):FormationCoachComparison {
  const version=snap.evidenceVersion??1;
  const activeRun=snap.currentAnalysisRunId??null;
  const valid=references.filter(r=>r.snapId===snap.snapId&&r.gameId===snap.gameId&&
    (!snap.ownerId||r.ownerId===snap.ownerId)&&r.evidenceVersion===version&&
    Math.abs(r.snapMomentSeconds-snap.snapMomentSeconds)<=0.01);
  const distinct=new Set(valid.map(r=>r.formation));
  const status:CoachComparisonStatus=!valid.length?'NO_CURRENT_REFERENCE':
    distinct.size>1?'CONFLICTING_COACH_REFERENCES':'CURRENT_REFERENCE';
  const reference=status==='CURRENT_REFERENCE'
    ? [...valid].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0]:null;
  const active=runs.filter(run=>Boolean(activeRun)&&run.analysisRunId===activeRun&&
    run.evidenceVersion===version&&run.snapId===snap.snapId&&run.gameId===snap.gameId&&
    (!snap.ownerId||run.ownerId===snap.ownerId));
  const byAgent=(agent:AgentName)=>{
    const matches=active.filter(run=>run.agentName===agent);
    return matches.length?[...matches].sort((a,b)=>b.executedAt.localeCompare(a.executedAt))[0]:null;
  };
  return {
    snapId:snap.snapId,evidenceVersion:version,analysisRunId:activeRun,
    snapMomentSeconds:snap.snapMomentSeconds,qcStatus:snap.qcStatus,
    analyticsWeight:snap.analyticsWeight,
    status,referenceId:reference?.referenceId??null,
    coachFormation:reference?.formation??null,coachDistribution:reference?.atSnapDistribution??null,
    coachFrameCitationsCount:reference?.evidenceFrameIndices.length??0,
    activeReferenceCount:valid.length,historicalReferenceCount:references.length-valid.length,
    agents:AGENTS.map(agent=>getAgentRow(agent,byAgent(agent),reference)),
    note:'Diagnostic comparison only: coach annotation has not independently verified frame citations. This does not validate QC, change AI output, train weights or affect scouting denominators.'
  };
}
