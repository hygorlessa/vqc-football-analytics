/**
 * P7-G10.44 — Bounded, authenticated-owner DEVELOPMENT cohort Firestore
 * reader. An INJECTED server Firestore handle and server-authenticated UID
 * are required; this module NEVER obtains credentials, grants IAM, lists
 * all user films, changes money, or writes source records.
 *
 * Reads only fixed doc IDs in fixed collections. The dataset attestation is
 * checked BEFORE any coach annotation is queried. HOLDOUT source annotations
 * or frames are never read. Repeated optimistic version checks detect
 * mutations during each bounded row acquisition (NOT an atomic cross-row
 * snapshot). Real connection remains opt-in and disabled by default.
 */
import {z} from 'zod';
import type {Firestore} from '@google-cloud/firestore';
import type {SnapMaster} from '../types/football';
import type {StoredFormationOntologyAnnotation}
 from './formationOntologySubmissionP7G104';
import {assessDevelopmentPartitionAttestation}
 from './formationDatasetGateP7G106Audit';
import type {ModelFormationEvidence,DevelopmentBenchmarkScope}
 from './formationDevelopmentComparisonP7G105';
import {
 evaluateScoutDevelopmentCohortP7G1043,
 type ScoutCohortReportP7G1043
} from './scoutDevelopmentCohortP7G1043';

const staging='analise-de-videos-vqc-staging' as const;
const snapId=z.string().min(1).max(160).regex(/^[A-Za-z0-9_-]+$/);
export const ScoutCohortReadRequestSchemaP7G1044=z.object({
 snapIds:z.array(snapId).min(1).max(40)
}).strict().superRefine((v,ctx)=>{
 if(new Set(v.snapIds).size!==v.snapIds.length)ctx.addIssue({
   code:'custom',path:['snapIds'],message:'DUPLICATE_SNAP_ID'
 });
});
export class ScoutCohortReadDeniedP7G1044 extends Error{
 constructor(public readonly code:string){
  super(code);this.name='ScoutCohortReadDeniedP7G1044';
 }
}
const deny=(code:string):never=>{throw new ScoutCohortReadDeniedP7G1044(code);};
export function verifyScoutDevelopmentReadAdmissionP7G1044(input:{
 env:Record<string,string|undefined>;uid:string;request:unknown;
}):{uid:string;snapIds:string[]}{
 const {env,uid,request}=input;
 const valid=ScoutCohortReadRequestSchemaP7G1044.safeParse(request);
 if(!valid.success)return deny('VQC_COHORT_READ_INVALID_REQUEST');
 if(typeof uid!=='string'||uid.length<1||uid.length>200)
  return deny('VQC_COHORT_READ_AUTH_REQUIRED');
 if(env.VQC_ENVIRONMENT!=='staging'||
    env.GCP_PROJECT_ID!==staging||env.GOOGLE_CLOUD_PROJECT!==staging||
    env.VQC_P7G1044_DEVELOPMENT_COHORT_READ!=='APPROVED_READ_ONLY_01'||
    !!env.FIRESTORE_EMULATOR_HOST||!!env.VQC_VERTEX_PAID_ADMISSION||
    !!env.VQC_S2_LIVE_WRITE_CONFIRM)
  return deny('VQC_COHORT_READ_STAGING_NOT_APPROVED');
 return {uid,snapIds:valid.data.snapIds};
}
type ReadDB=Pick<Firestore,'collection'>;
const version=(d:{exists?:boolean;updateTime?:{seconds?:number;nanoseconds?:number}}):string=>{
 const sec=d.updateTime?.seconds,nsec=d.updateTime?.nanoseconds;
 if(!d.exists||typeof sec!=='number'||typeof nsec!=='number'||
    !Number.isSafeInteger(sec)||!Number.isSafeInteger(nsec))
  return deny('VQC_COHORT_READ_VERSION_UNAVAILABLE');
 return sec+':'+nsec;
};
type Row={
 coach:StoredFormationOntologyAnnotation;
 model:ModelFormationEvidence;
 scope:DevelopmentBenchmarkScope;
};
/** A hard fail for even ONE missing, ambiguous, HOLDOUT, unreviewed or
 * concurrently changing snap; no cherry-picked success denominators.
 * Result contains aggregate counts only, no UID, snap IDs, media or tokens.
 */
export async function loadAndEvaluateDevelopmentCohortP7G1044(input:{
 db:ReadDB;uid:string;snapIds:readonly string[];
}):Promise<ScoutCohortReportP7G1043>{
 const {db,uid,snapIds}=input;
 if(typeof uid!=='string'||!uid||uid.length>200||
    !Array.isArray(snapIds)||snapIds.length<1||snapIds.length>40||
    snapIds.some(id=>!snapId.safeParse(id).success)||
    new Set(snapIds).size!==snapIds.length)
  return deny('VQC_COHORT_READ_SCOPE_INVALID');
 const rows:Row[]=[];
 // Sequential by design: no parallel, unbounded Firestore fan-out.
 for(const id of snapIds){
  const snapRef=db.collection('snaps').doc(id);
  const doc=await snapRef.get();
  const snap=doc.exists?doc.data() as SnapMaster|undefined:undefined;
  if(!snap||snap.ownerId!==uid||snap.snapId!==id)
   return deny('VQC_COHORT_READ_SNAP_NOT_OWNED_OR_MISSING');
  const snapVersion=version(doc);
  const attRef=db.collection('formationDatasetAttestations').doc(id);
  const att=await attRef.get();
  const checked=assessDevelopmentPartitionAttestation(
    snap,uid,uid,att.data()
  );
  if(!checked.ok)
   return deny('VQC_COHORT_READ_DATASET_NOT_APPROVED');
  const attVersion=version(att);
  // Query only after trusted DEVELOPMENT attestation, never HOLDOUT rows.
  const query=()=>db.collection('formationOntologyDevelopmentAnnotations')
   .where('ownerId','==',uid).where('snapId','==',id).limit(2).get();
  const found=await query();
  if(found.docs.length!==1)
   return deny('VQC_COHORT_READ_ANNOTATION_MISSING_OR_AMBIGUOUS');
  const ref=found.docs[0];
  const coach=ref.data() as StoredFormationOntologyAnnotation;
  if(!coach||coach.annotationId!==ref.id||
     coach.ownerId!==uid||coach.reviewerUid!==uid||
     coach.snapId!==id||coach.gameId!==snap.gameId||
     coach.data?.reviewState!=='COACH_REVIEWED'||
     coach.data?.source!=='COACH_MANUAL'||
     coach.data?.partition!=='DEVELOPMENT')
   return deny('VQC_COHORT_READ_COACH_REVIEW_INVALID');
  const coachVersion=version(ref);
  const g=snap.formationVerification?.geometry;
  const model:ModelFormationEvidence={
   source:'AI_FORMATION_VERIFIER',snapId:id,
   evidenceVersion:snap.evidenceVersion??1,
   analysisRunId:snap.currentAnalysisRunId??null,geometry:g
  };
  const scope:DevelopmentBenchmarkScope={
   partition:'DEVELOPMENT',snapId:id,
   evidenceVersion:snap.evidenceVersion??1,
   analysisRunId:snap.currentAnalysisRunId??null,
   trustedSnap:snap,trustedDatasetAttestation:att.data(),
   validFrameIndices:(snap.extractedFrames??[])
    .filter(f=>(f.phase==='PRE-SNAP'||f.phase==='SNAP')&&
      (f.evidenceVersion===undefined||
       f.evidenceVersion===(snap.evidenceVersion??1)))
    .map(f=>f.index)
  };
  // Double read/optimistic reconciliation is not a multi-document
  // Firestore snapshot; race => reject, never assert completeness.
  const [snapAfter,attAfter,coachAfter,listAfter]=await Promise.all([
   snapRef.get(),attRef.get(),ref.ref.get(),query()
  ]);
  if(snapVersion!==version(snapAfter)||
     attVersion!==version(attAfter)||
     coachVersion!==version(coachAfter)||
     listAfter.docs.length!==1||
     listAfter.docs[0].id!==ref.id)
   return deny('VQC_COHORT_READ_CHANGED_DURING_SCAN');
  rows.push({coach,model,scope});
 }
 // All fields are passed to the existing pure cohort evaluator,
 // which rechecks exact current-run, coach and partition evidence.
 try{return evaluateScoutDevelopmentCohortP7G1043(rows);}
 catch{return deny('VQC_COHORT_READ_REVIEW_REJECTED');}
}
