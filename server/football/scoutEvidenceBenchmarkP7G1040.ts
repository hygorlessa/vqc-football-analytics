/**
 * P7-G10.40 - Safe, deterministic offline scorer for coach-reviewed
 * DEVELOPMENT annotations and pure synthetic fixtures only.
 * No model inference, media files, I/O, remote APIs, GOLD or HOLDOUT reads.
 */
import {z} from 'zod';
import type {ScoutFormationBreakdownP7G1039}
 from './formationScoutVocabularyP7G1039';

const geometry=z.enum([
 'TRIPS','DOUBLES_2X2','QUADS','EMPTY','TWO_BY_ONE',
 'ONE_BY_ONE','THREE_BY_TWO','FIVE_BY_ZERO','OTHER','UNKNOWN'
]);
const digest=z.string().regex(/^[a-f0-9]{64}$/);
export const ScoutBenchmarkCaseSchemaP7G1040=z.object({
 caseSha256:digest,
 partition:z.enum(['SYNTHETIC','DEVELOPMENT']),
 annotationSource:z.enum(['SYNTHETIC_FIXTURE','COACH_REVIEWED_DEVELOPMENT']),
 annotatedVisibility:z.enum(['KNOWN','UNOBSERVABLE']),
 annotatedFamily:geometry,
 annotatedDistribution:z.string().regex(/^(?:[0-5]X[0-5]|UNKNOWN)$/),
 candidateStatus:z.enum(['SUPPORTED_GEOMETRY_ONLY','PARTIAL','CONTESTED','UNKNOWN']),
 candidateFamily:geometry,
 candidateDistribution:z.string().regex(/^(?:[0-5]X[0-5]|UNKNOWN)$/)
}).strict();
export type ScoutBenchmarkCaseP7G1040=z.infer<typeof ScoutBenchmarkCaseSchemaP7G1040>;
export type ScoutBenchmarkReportP7G1040={
 contract:'VQC-P7G10.40-DEVELOPMENT-SCOUT-DIAGNOSTIC-01';
 state:'INSUFFICIENT_CASES'|'DIAGNOSTIC_COMPLETE';
 numberOfCases:number;
 correctlyClassified:number;
 incorrectClassifications:number;
 abstentions:number;
 unsupportedClaims:number;
 precisionAmongPredictions:number|null;
 abstentionRate:number;
 reviewedDevelopmentCases:number;
 releaseStatus:'NOT_HOLDOUT_VALIDATED';
 canDeploy:false;
 canSpend:false;
 canPublishAsGroundTruth:false;
};
export class ScoutBenchmarkRejectedP7G1040 extends Error{
 constructor(public readonly code:string){super(code);this.name='ScoutBenchmarkRejectedP7G1040';}
}
const deny=(code:string):never=>{throw new ScoutBenchmarkRejectedP7G1040(code);};

/** Counts unsupported confident claims against obscured/unknown coach truth.
 * Always diagnostic; never changes application output or accepts HOLDOUT.
 */
export function scoreScoutFormationDiagnosticP7G1040(
 raw:readonly unknown[]
):ScoutBenchmarkReportP7G1040{
 if(!Array.isArray(raw)||raw.length===0||raw.length>100)
  return deny('VQC_SCOUT_BENCHMARK_SIZE_INVALID');
 const cases=raw.map(x=>ScoutBenchmarkCaseSchemaP7G1040.safeParse(x));
 if(cases.some(x=>!x.success))
  return deny('VQC_SCOUT_BENCHMARK_SCHEMA_INVALID');
 const rows=cases.map(x=>(x as {success:true;data:ScoutBenchmarkCaseP7G1040}).data);
 const seen=new Set<string>();
 let correct=0,incorrect=0,abstained=0,unsupported=0,dev=0;
 for(const row of rows){
  if(seen.has(row.caseSha256))
   return deny('VQC_SCOUT_BENCHMARK_DUPLICATE_CASE');
  seen.add(row.caseSha256);
  if(row.partition==='DEVELOPMENT'){
   if(row.annotationSource!=='COACH_REVIEWED_DEVELOPMENT')
    return deny('VQC_SCOUT_BENCHMARK_UNREVIEWED_DEVELOPMENT');
   dev++;
  }else if(row.annotationSource!=='SYNTHETIC_FIXTURE'){
   return deny('VQC_SCOUT_BENCHMARK_SOURCE_MISMATCH');
  }
  const truthKnown=row.annotatedVisibility==='KNOWN';
  if(truthKnown?
     row.annotatedFamily==='UNKNOWN'||row.annotatedDistribution==='UNKNOWN':
     row.annotatedFamily!=='UNKNOWN'||row.annotatedDistribution!=='UNKNOWN')
   return deny('VQC_SCOUT_BENCHMARK_VISIBILITY_CONTRADICTION');
  const predicts=row.candidateStatus==='SUPPORTED_GEOMETRY_ONLY'||
   row.candidateStatus==='PARTIAL';
  if(!predicts){
   // Contested or UNKNOWN output is an abstention, never a correct call.
   if(row.candidateStatus==='UNKNOWN'&&
     (row.candidateFamily!=='UNKNOWN'||row.candidateDistribution!=='UNKNOWN'))
    return deny('VQC_SCOUT_BENCHMARK_UNKNOWN_WITH_LABEL');
   abstained++;continue;
  }
  if(row.candidateFamily==='UNKNOWN'||row.candidateDistribution==='UNKNOWN')
   return deny('VQC_SCOUT_BENCHMARK_PREDICTION_MISSING_LABEL');
  if(!truthKnown){
   unsupported++;incorrect++;continue;
  }
  if(row.candidateFamily===row.annotatedFamily&&
     row.candidateDistribution===row.annotatedDistribution)correct++;
  else incorrect++;
 }
 const predictions=correct+incorrect;
 return {
  contract:'VQC-P7G10.40-DEVELOPMENT-SCOUT-DIAGNOSTIC-01',
  state:rows.length>=10?'DIAGNOSTIC_COMPLETE':'INSUFFICIENT_CASES',
  numberOfCases:rows.length,correctlyClassified:correct,
  incorrectClassifications:incorrect,abstentions:abstained,
  unsupportedClaims:unsupported,
  precisionAmongPredictions:predictions?correct/predictions:null,
  abstentionRate:abstained/rows.length,
  reviewedDevelopmentCases:dev,
  releaseStatus:'NOT_HOLDOUT_VALIDATED',
  canDeploy:false,canSpend:false,canPublishAsGroundTruth:false
 };
}
/** Extract only fields needed for offline comparisons. */
export function scoutBenchmarkCandidateP7G1040(
 b:ScoutFormationBreakdownP7G1039
):Pick<ScoutBenchmarkCaseP7G1040,
 'candidateStatus'|'candidateFamily'|'candidateDistribution'>{
 return {
  candidateStatus:b.status,candidateFamily:b.geometryFamily,
  candidateDistribution:b.distribution
 };
}
