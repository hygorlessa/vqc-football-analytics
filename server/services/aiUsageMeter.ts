import { CloudStorageService } from './cloudStorageService';
import crypto from 'crypto';
import {GCPConfig} from '../config/gcpConfig';
import {isVertexQuotaExhaustion} from '../errors/vertexQuotaHandling';
import {parseVertexUsage,type AiCostAgent,type AiUsageEvent} from '../analytics/costIntelligence';
import {
  reserveVertexBudgetAtomicP7G1025,
  freezeUnresolvedVertexChargeP7G1025
} from '../ai/vertexAtomicReservationP7G1025';
import {
  preparePaidVertexAdmissionP7G1026,type PaidVertexContextP7G1026
} from './paidVertexAdmissionP7G1026';
import {executeReservedVertexAttemptP7G1027} from './vertexReservedExecutorP7G1027';
import {verifyExactPaidMediaSelectionP7G1032,type ProposedPaidMediaP7G1032} from '../ai/vertexExactMediaBoundaryP7G1032';

export interface MeterContext extends PaidVertexContextP7G1026 {
  agent:AiCostAgent;
  /** Actual outgoing fileData parts, not a caller's 'passed' boolean. */
  media?:ProposedPaidMediaP7G1032;
}
/**
 * P7-G10.26: the central billable-model boundary, fail closed.
 *
 * No inference is attempted until an explicit staging operator policy and an
 * atomic, project-wide Firestore reservation succeed. Existing cost telemetry
 * is still best-effort, but is NEVER used for admission. Every successful
 * reservation remains financially held; provider success/errors/timeouts
 * enter unknown-charge freeze until independently reconciled.
 *
 * This branch does not activate staging. Missing flags, stable request IDs,
 * operator policy, owner or evidence => no paid provider invocation.
 */
export async function meteredVertexCall<T extends {usageMetadata?:unknown}>(
  invoke:()=>Promise<T>,ctx:MeterContext
):Promise<T>{
  // Local storage mode keeps media on this computer; Vertex reads gs:// objects only, so no paid call can be prepared from it.
  if(CloudStorageService.isLocalStorageMode())throw new Error('AI_REQUIRES_CLOUD_STORAGE');
  // Require exact media inspection for all billable visual agents,
  // including the opt-in single-frame benchmark. The source must be the
  // server-read SnapMaster, never a caller's "already verified" flag.
  if(['FILM_TAGGER','FORMATION_VERIFIER','FORMATION_TIEBREAK','TACTICAL_ANALYST','QC_VALIDATOR',
      'SINGLE_FRAME_BENCHMARK'].includes(ctx.agent)){
    if(!ctx.media)throw new Error('VQC_EXACT_MEDIA_REVIEW_REQUIRED');
    verifyExactPaidMediaSelectionP7G1032({
      proposed:ctx.media,trustedBucket:GCPConfig.getBucketName()
    });
  }
  const plan=preparePaidVertexAdmissionP7G1026({
    context:ctx,settings:process.env,
    actualProjectId:GCPConfig.getProjectId(),now:new Date()
  });
  const db=GCPConfig.getFirestore();
  // P7-G10.27: the exact runtime meter uses the same reserve/invoke/
  // quarantine algorithm as the offline fault-injection test runner.
  // Provider invocation is not possible without the real transaction.
  const started=Date.now();
  let providerInvoked=false;
  let result:T|undefined;
  let failure:unknown;
  let failed=false;
  let status:AiUsageEvent['status']='RESPONDED';
  try{
    result=await executeReservedVertexAttemptP7G1027({
      reserve:()=>reserveVertexBudgetAtomicP7G1025({
        db,request:plan.request,expectedPolicySha256:plan.policySha256,
        maxMonthlyCapCents:plan.maxMonthlyCapCents,
        allowMultipleHeldReservations:plan.allowMultipleHeldReservations
      }),
      invoke:async()=>{
        providerInvoked=true;
        try{return await invoke();}
        catch(e){
          status=isVertexQuotaExhaustion(e)?'QUOTA_REJECTED':'REQUEST_FAILED';
          throw e;
        }
      },
      quarantine:reservation=>freezeUnresolvedVertexChargeP7G1025({db,reservation})
    });
  }catch(e){
    failure=e;failed=true;
  }
  // Rejected admission is not a provider request and never creates a cost
  // telemetry event. Once the SDK was called, persist best-effort usage.
  if(providerInvoked&&ctx.ownerId){
    const record:AiUsageEvent={
      eventId:'COST-'+crypto.randomUUID(),ownerId:ctx.ownerId,
      gameId:ctx.gameId,snapId:ctx.snapId,analysisRunId:ctx.analysisRunId,
      agent:ctx.agent,modelName:ctx.modelName,status,
      occurredAt:new Date().toISOString(),
      latencyMs:Date.now()-started,...parseVertexUsage(result?.usageMetadata)
    };
    try {
      await db.collection('aiUsageEvents').doc(record.eventId).create(record);
    } catch(e) {
      console.error('[VQC cost telemetry] Write unavailable; billing view may be incomplete:',(e as Error)?.name||'Error');
    }
  }
  if(failed)throw failure;
  if(!result)throw new Error('VQC_VERTEX_PROVIDER_NO_RESULT');
  return result;
}
