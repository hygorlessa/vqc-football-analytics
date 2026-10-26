/**
 * P7-G10.23 — validate immutable, create-only stage artifacts BEFORE
 * entering the Firestore transaction that also updates SnapMaster.
 *
 * No I/O, no inference. This validation never substitutes for signed
 * developmental provenance, verified provider billing, or ownership checks.
 */
import type {
  RawObservation,TacticalAnalysis,QCReview,AnalysisRunRecord,SnapMaster
} from '../types/football';

export type AtomicAuditStage='FILM_TAGGER'|'TACTICAL_ANALYST'|'QC_VALIDATOR';
export type AuditStageArtifactBundle={
  stage:AtomicAuditStage;
  analysisRunId:string;
  analysisRuns:AnalysisRunRecord[];
  observations?:RawObservation[];
  tacticalAnalysis?:TacticalAnalysis;
  qcReview?:QCReview;
};
export type AuditStageArtifactWrite={
  collection:'observations'|'tacticalAnalyses'|'qcReviews'|'analysisRuns';
  id:string;
  data:Record<string,unknown>;
};
const goodId=(x:unknown):x is string=>
  typeof x==='string'&&x.length>0&&x.length<=240&&
  !x.includes('/')&&!x.includes('..');
export function prepareAtomicAuditStageWrites(
  ownerId:string,snapId:string,gameId:string,evidenceVersion:number,
  updates:Partial<SnapMaster>,bundle:AuditStageArtifactBundle
):AuditStageArtifactWrite[]{
  if(!goodId(ownerId)||!goodId(snapId)||!goodId(gameId)||
     !Number.isSafeInteger(evidenceVersion)||evidenceVersion<1||
     !goodId(bundle?.analysisRunId)||
     !['FILM_TAGGER','TACTICAL_ANALYST','QC_VALIDATOR'].includes(bundle.stage)||
     updates.currentAnalysisRunId!==bundle.analysisRunId||
     !Array.isArray(bundle.analysisRuns))
    throw Error('VQC_ATOMIC_STAGE_CONTRACT_INVALID');
  const tag=bundle.stage==='FILM_TAGGER';
  const tac=bundle.stage==='TACTICAL_ANALYST';
  const qc=bundle.stage==='QC_VALIDATOR';
  if((tag&&
       (bundle.analysisRuns.length!==2||
        bundle.tacticalAnalysis!==undefined||bundle.qcReview!==undefined||
        !Array.isArray(bundle.observations)))||
     (tac&&(bundle.analysisRuns.length!==1||!bundle.tacticalAnalysis||
        !!bundle.qcReview||bundle.observations!==undefined))||
     (qc&&(bundle.analysisRuns.length!==1||!bundle.qcReview||
        !!bundle.tacticalAnalysis||bundle.observations!==undefined)))
    throw Error('VQC_ATOMIC_STAGE_ARTIFACT_SHAPE_INVALID');
  if((bundle.observations?.length??0)>180)
    throw Error('VQC_ATOMIC_STAGE_TOO_MANY_ARTIFACTS');
  const out:AuditStageArtifactWrite[]=[],seen=new Set<string>();
  const push=(collection:AuditStageArtifactWrite['collection'],
    docId:string,record:Record<string,unknown>,sourceOrAgent?:string)=>{
    if(!goodId(docId)||record.ownerId!==ownerId||
       record.snapId!==snapId||record.gameId!==gameId||
       record.evidenceVersion!==evidenceVersion||
       record.analysisRunId!==bundle.analysisRunId||
       (sourceOrAgent!==undefined&&
        (collection==='analysisRuns'?record.agentName!==sourceOrAgent:
         record.source!==sourceOrAgent)))
      throw Error('VQC_ATOMIC_STAGE_ARTIFACT_LINEAGE_MISMATCH');
    const key=collection+'/'+docId;
    if(seen.has(key))throw Error('VQC_ATOMIC_STAGE_DUPLICATE_ARTIFACT');
    seen.add(key);
    out.push({collection,id:docId,data:{...record}});
  };
  const obs=bundle.observations??[];
  for(const item of obs)
    push('observations',item.observationId,item as unknown as Record<string,unknown>,'AI_FILM_TAGGER');
  if(bundle.tacticalAnalysis)
    push('tacticalAnalyses',bundle.tacticalAnalysis.analysisId,
      bundle.tacticalAnalysis as unknown as Record<string,unknown>,'AI_TACTICAL_ANALYST');
  if(bundle.qcReview)
    push('qcReviews',bundle.qcReview.reviewId,
      bundle.qcReview as unknown as Record<string,unknown>,'AI_QC_VALIDATOR');
  const agents=tag?['FILM_TAGGER','FORMATION_VERIFIER']:
    tac?['TACTICAL_ANALYST']:['QC_VALIDATOR'];
  const actual=bundle.analysisRuns.map(r=>r.agentName).sort();
  if(JSON.stringify(actual)!==JSON.stringify([...agents].sort()))
    throw Error('VQC_ATOMIC_STAGE_RUN_AGENTS_INVALID');
  for(const run of bundle.analysisRuns)
    push('analysisRuns',run.runId,run as unknown as Record<string,unknown>,
      run.agentName);
  return out;
}
