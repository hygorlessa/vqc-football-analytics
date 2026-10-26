import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {prepareAtomicAuditStageWrites,type AuditStageArtifactBundle}
  from '../server/football/atomicAuditStageP7G1023';
import type {RawObservation,AnalysisRunRecord,TacticalAnalysis,QCReview,SnapMaster}
  from '../server/types/football';

const OWNER='SYNTHETIC-OWNER',SNAP='SYNTHETIC-SNAP',GAME='SYNTHETIC-GAME',
  RUN='RUN-SYNTHETIC-001';
function record(source:'AI_FILM_TAGGER'|'AI_TACTICAL_ANALYST'|'AI_QC_VALIDATOR',
  collection:'obs'|'tac'|'qc'='obs'){
 return {ownerId:OWNER,snapId:SNAP,gameId:GAME,evidenceVersion:3,
  analysisRunId:RUN,source,
  ...(collection==='obs'?{observationId:'OBS-SYNTHETIC-001'}:
  collection==='tac'?{analysisId:'TAC-SYNTHETIC-001'}:
  {reviewId:'QC-SYNTHETIC-001'})};
}
function run(agent:AnalysisRunRecord['agentName']):AnalysisRunRecord{
 return {runId:RUN+'_'+agent,ownerId:OWNER,snapId:SNAP,gameId:GAME,
   evidenceVersion:3,analysisRunId:RUN,agentName:agent,
   modelName:'SYNTHETIC-MODEL',promptVersion:'synthetic',
   schemaVersion:'test',executedAt:'2026-10-26T00:00:00.000Z',latencyMs:0};
}
const updates=()=>({currentAnalysisRunId:RUN} as Partial<SnapMaster>);
const film=():AuditStageArtifactBundle=>({
 stage:'FILM_TAGGER',analysisRunId:RUN,
 observations:[record('AI_FILM_TAGGER') as RawObservation],
 analysisRuns:[run('FILM_TAGGER'),run('FORMATION_VERIFIER')]
});
describe('P7-G10.23 atomic AI stage bundle lineage and transaction publishing',()=>{
 it('writes a film observation plus both model run records, no implicit upserts',()=>{
   const artifacts=prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),film());
   assert.deepEqual(artifacts.map(x=>x.collection),
     ['observations','analysisRuns','analysisRuns']);
   assert.deepEqual(artifacts.map(x=>x.id),
     ['OBS-SYNTHETIC-001',RUN+'_FILM_TAGGER',RUN+'_FORMATION_VERIFIER']);
 });
 it('allows a valid tactical analysis and QC review with exactly one associated run each',()=>{
   const t:AuditStageArtifactBundle={stage:'TACTICAL_ANALYST',
     analysisRunId:RUN,analysisRuns:[run('TACTICAL_ANALYST')],
     tacticalAnalysis:record('AI_TACTICAL_ANALYST','tac') as TacticalAnalysis};
   const q:AuditStageArtifactBundle={stage:'QC_VALIDATOR',analysisRunId:RUN,
     analysisRuns:[run('QC_VALIDATOR')],
     qcReview:record('AI_QC_VALIDATOR','qc') as QCReview};
   assert.deepEqual(prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),t)
     .map(x=>x.collection),['tacticalAnalyses','analysisRuns']);
   assert.deepEqual(prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),q)
     .map(x=>x.collection),['qcReviews','analysisRuns']);
 });
 it('never accepts a different runId or evidenceVersion for a child artifact',()=>{
   const a=film();a.observations![0].analysisRunId='OTHER-RUN';
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),a),/LINEAGE_MISMATCH/);
   const b=film();b.analysisRuns[0].evidenceVersion=4;
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),b),/LINEAGE_MISMATCH/);
 });
 it('rejects cross-owner, cross-game and cross-snap artifact injection',()=>{
   for(const key of ['ownerId','gameId','snapId'] as const){
     const x=film();(x.observations![0] as any)[key]='FOREIGN';
     assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),x),/LINEAGE_MISMATCH/);
   }
 });
 it('requires a complete, stage-specific set of original-run artifacts',()=>{
   const a=film();a.analysisRuns.pop();
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),a),/SHAPE_INVALID/);
   const b=film();b.qcReview=record('AI_QC_VALIDATOR','qc') as QCReview;
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),b),/SHAPE_INVALID/);
   const c=film();c.analysisRuns=[run('FILM_TAGGER'),run('FILM_TAGGER')];
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),c),/RUN_AGENTS_INVALID/);
 });
 it('rejects duplicate artifact IDs within one transaction',()=>{
   const a=film();a.observations!.push({...a.observations![0]});
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),a),/DUPLICATE_ARTIFACT/);
 });
 it('rejects unsupported child provenance or run agent names',()=>{
   const a=film();a.observations![0].source='COACH_OBSERVATION';
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),a),/LINEAGE_MISMATCH/);
   const b=film();b.analysisRuns[0].agentName='QC_VALIDATOR';
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),b),/RUN_AGENTS_INVALID/);
 });
 it('cannot bypass provenance by injecting a matching agentName into a coach observation',()=>{
   const item=film();
   item.observations![0].source='COACH_OBSERVATION';
   (item.observations![0] as any).agentName='AI_FILM_TAGGER';
   assert.throws(()=>prepareAtomicAuditStageWrites(
     OWNER,SNAP,GAME,3,updates(),item),/LINEAGE_MISMATCH/);
 });
 it('refuses relative path / overlong identifiers and oversize batches',()=>{
   const a=film();a.analysisRuns[0].runId='FOREIGN/OVERWRITE';
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),a),/LINEAGE_MISMATCH/);
   const b=film();b.observations=Array.from({length:181},(_,i)=>({
     ...b.observations![0],observationId:'OBS-'+i
   }));
   assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),b),/TOO_MANY/);
 });
 it('cannot attach children if SnapMaster run transition does not match',()=>{
   assert.throws(()=>prepareAtomicAuditStageWrites(
     OWNER,SNAP,GAME,3,{currentAnalysisRunId:'A-DIFFERENT-RUN'},film()
   ),/CONTRACT_INVALID/);
 });
 it('preserves caller inputs and does not mutate original-run model evidence',()=>{
   const b=film(),saved=JSON.stringify(b);
   prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,3,updates(),b);
   assert.equal(JSON.stringify(b),saved);
 });
 it('source has create-only child records under the same Firestore transaction',()=>{
   const source=readFileSync(new URL('../server/db/firestoreRepository.ts',import.meta.url),'utf8');
   const start=source.indexOf('public static async updateSnap(');
   const end=source.indexOf('public static async deleteSnapChildArtifacts',start);
   const method=source.slice(start,end);
   assert.match(method,/if\(artifactBundle&&!leaseFence\)/);
   assert.match(method,/prepareAtomicAuditStageWrites\(/);
   assert.match(method,/validateLeaseOwner\(data,ownerId,leaseFence,Date\.now\(\)\)/);
   assert.match(method,/tx\.create\(this\.db\.collection\(artifact\.collection\)\.doc\(artifact\.id\)/);
   assert.match(method,/tx\.update\(ref,persisted\)/);
 });
 it('AI publication no longer calls the old separate child persistence methods',()=>{
   const src=readFileSync(new URL('../server/services/auditVerificationService.ts',import.meta.url),'utf8');
   const section=src.slice(src.indexOf('public static async resumeSnapFromFirstMissingStage('),
     src.indexOf('public static selectNextBatchTargets(',src.indexOf('public static async resumeSnapFromFirstMissingStage(')));
   for(const method of ['addObservations','addAnalysisRun','addTacticalAnalysis','addQCReview'])
     assert.doesNotMatch(section,new RegExp('FirestoreRepository\\.'+method+'\\('));
   for(const stage of ['FILM_TAGGER','TACTICAL_ANALYST','QC_VALIDATOR'])
     assert.match(section,new RegExp("stage:'"+stage+"'"));
 });
});
