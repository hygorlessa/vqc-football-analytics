/**
 * P7-G10.45: owner-scoped, bounded, read-only staging diagnostic.
 * This is NOT a report of proven model precision or all production snaps.
 * No HOLDOUT annotations, media/GOLD, writes, paid calls, or IAM changes.
 */
import {FieldPath,type Firestore} from '@google-cloud/firestore';
import {assessDevelopmentPartitionAttestation}
  from './formationDatasetGateP7G106Audit';
import {loadAndEvaluateDevelopmentCohortP7G1044,
  ScoutCohortReadDeniedP7G1044}
  from './scoutDevelopmentFirestoreReadP7G1044';
import type {SnapMaster} from '../types/football';

const STAGING='analise-de-videos-vqc-staging';
const PROJECT_NUMBER='86434161634';
const ENABLED='APPROVED_READ_ONLY_01';
export const VQC_COHORT_READINESS_SCAN_LIMIT_P7G1045=20;
export class ScoutReadinessDeniedP7G1045 extends Error {
 constructor(public readonly code:string){super(code);this.name='ScoutReadinessDeniedP7G1045';}
}
const deny=(code:string):never=>{throw new ScoutReadinessDeniedP7G1045(code);};
export function verifyScoutReadinessAdmissionP7G1045(input:{
 env:Record<string,string|undefined>;uid:unknown;request:unknown;
}):{uid:string}{
 const {env,uid,request}=input;
 if(!uid||typeof uid!=='string'||uid.length>200)
  return deny('VQC_READINESS_AUTH_REQUIRED');
 if(!request||typeof request!=='object'||Array.isArray(request)||
    Object.keys(request).length!==0)
  return deny('VQC_READINESS_NO_USER_SCOPES_ALLOWED');
 if(env.VQC_ENVIRONMENT!=='staging'||
    env.GCP_PROJECT_ID!==STAGING||
    env.GOOGLE_CLOUD_PROJECT!==STAGING||
    env.GCP_PROJECT_NUMBER!==PROJECT_NUMBER||
    env.VQC_P7G1045_DEVELOPMENT_DISCOVERY!==ENABLED||
    (env.VITE_FIREBASE_PROJECT_ID&&env.VITE_FIREBASE_PROJECT_ID!==STAGING)||
    (env.FIREBASE_PROJECT_ID&&env.FIREBASE_PROJECT_ID!==STAGING)||
    (env.CLOUDSDK_CORE_PROJECT&&env.CLOUDSDK_CORE_PROJECT!==STAGING)||
    !!env.FIRESTORE_EMULATOR_HOST||!!env.FIRESTORE_HOST||
    !!env.VQC_VERTEX_PAID_ADMISSION||!!env.VQC_S2_LIVE_WRITE_CONFIRM)
  return deny('VQC_READINESS_STAGING_NOT_APPROVED');
 return {uid};
}
export type ScoutReadinessReportP7G1045={
 contract:'VQC-P7G10.45-BOUNDED-OWNER-DEVELOPMENT-READINESS-01';
 state:'NO_SNAP_DOCUMENTS_OBSERVED'|'SCANNED_BOUNDED_PREFIX'|'SCAN_WINDOW_EXHAUSTED';
 scanLimit:20;
 scannedSnaps:number;
 approvedDevelopmentSnaps:number;
 excludedByDatasetGate:number;
 currentComparableReviewedSnaps:number;
 reviewedButNotComparableSnaps:number;
 missingAmbiguousOrInvalidReviewSnaps:number;
 coverageIsComplete:boolean;
 estimatedFullDatasetSize:null;
 actualVisualAccuracyMeasured:false;
 effectiveReadOnlyIamVerified:false;
 notAProductionOrHoldoutAudit:true;
 canInvokeVertex:false;canDeploy:false;canSettle:false;
};
type Db=Pick<Firestore,'collection'>;
const invalidReviewCodes=new Set([
 'VQC_COHORT_READ_ANNOTATION_MISSING_OR_AMBIGUOUS',
 'VQC_COHORT_READ_COACH_REVIEW_INVALID',
 'VQC_COHORT_READ_REVIEW_REJECTED'
]);
/**
 * Reads <=21 OWNER-FILTERED SnapMaster metadata documents; a max of 20
 * DEVELOPMENT attestation documents; then calls the strict existing
 * P7-G10.44 single-case admission ONLY for approved DEVELOPMENT snaps.
 * HOLDOUT/non-approved rows are not passed to annotation/AI reads.
 * The single query is not a repeatable cross-document Firestore snapshot:
 * totals describe observed documents only, and are not release evidence.
 */
export async function inspectScoutDevelopmentReadinessP7G1045(input:{
 db:Db;uid:string;
}):Promise<ScoutReadinessReportP7G1045>{
 if(typeof input.uid!=='string'||!input.uid||input.uid.length>200)
  return deny('VQC_READINESS_AUTH_REQUIRED');
 const found=await input.db.collection('snaps')
  .where('ownerId','==',input.uid)
  .orderBy(FieldPath.documentId())
  .limit(VQC_COHORT_READINESS_SCAN_LIMIT_P7G1045+1).get();
 if(found.docs.length>VQC_COHORT_READINESS_SCAN_LIMIT_P7G1045+1)
  return deny('VQC_READINESS_QUERY_NOT_BOUNDED');
 const docs=found.docs.slice(0,VQC_COHORT_READINESS_SCAN_LIMIT_P7G1045);
 let approved=0,excluded=0,comparable=0,abstained=0,notReady=0;
 let last='';
 for(const doc of docs){
  const snap=doc.data() as SnapMaster|undefined;
  if(!snap||!snap.snapId||snap.snapId!==doc.id||
     snap.ownerId!==input.uid||doc.id<=last)
   return deny('VQC_READINESS_OWNER_OR_ORDER_INVALID');
  last=doc.id;
  const att=await input.db.collection('formationDatasetAttestations')
   .doc(doc.id).get();
  const checked=assessDevelopmentPartitionAttestation(
   snap,input.uid,input.uid,att.data()
  );
  if(!checked.ok){excluded++;continue;}
  approved++;
  try{
   const single=await loadAndEvaluateDevelopmentCohortP7G1044({
    db:input.db,uid:input.uid,snapIds:[doc.id]
   });
   if(single.caseCount!==1||
      single.correct+single.wrong+single.abstained!==1)
    return deny('VQC_READINESS_SINGLE_CASE_INVARIANT');
   if(single.abstained)abstained++;
   else comparable++;
  }catch(e){
   if(e instanceof ScoutCohortReadDeniedP7G1044&&
      invalidReviewCodes.has(e.code))notReady++;
   else return deny('VQC_READINESS_READ_OR_CONSISTENCY_FAILED');
  }
 }
 if(approved!==comparable+abstained+notReady||
    docs.length!==approved+excluded)
  return deny('VQC_READINESS_ACCOUNTING_INVARIANT');
 return {
  contract:'VQC-P7G10.45-BOUNDED-OWNER-DEVELOPMENT-READINESS-01',
  state:docs.length===0?'NO_SNAP_DOCUMENTS_OBSERVED':
   found.docs.length>VQC_COHORT_READINESS_SCAN_LIMIT_P7G1045?
    'SCAN_WINDOW_EXHAUSTED':'SCANNED_BOUNDED_PREFIX',
  scanLimit:20,scannedSnaps:docs.length,
  approvedDevelopmentSnaps:approved,
  excludedByDatasetGate:excluded,
  currentComparableReviewedSnaps:comparable,
  reviewedButNotComparableSnaps:abstained,
  missingAmbiguousOrInvalidReviewSnaps:notReady,
  coverageIsComplete:found.docs.length<=VQC_COHORT_READINESS_SCAN_LIMIT_P7G1045,
  estimatedFullDatasetSize:null,
  actualVisualAccuracyMeasured:false,
  effectiveReadOnlyIamVerified:false,
  notAProductionOrHoldoutAudit:true,
  canInvokeVertex:false,canDeploy:false,canSettle:false
 };
}
