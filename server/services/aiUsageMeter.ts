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

export interface MeterContext extends PaidVertexContextP7G1026 {
  agent:AiCostAgent;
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
  const plan=preparePaidVertexAdmissionP7G1026({
    context:ctx,settings:process.env,
    actualProjectId:GCPConfig.getProjectId(),now:new Date()
  });
  const db=GCPConfig.getFirestore();
  const reservation=await reserveVertexBudgetAtomicP7G1025({
    db,request:plan.request,
    expectedPolicySha256:plan.policySha256,
    maxMonthlyCapCents:plan.maxMonthlyCapCents
  });
  // The *only* invocation site is after the transaction commits.
  const started=Date.now();
  let result:T|undefined;
  let failed=false;
  let providerError:unknown;
  let status:AiUsageEvent['status']='RESPONDED';
  try {
    result=await invoke();
  } catch(e) {
    failed=true;
    providerError=e;
    status=isVertexQuotaExhaustion(e)?'QUOTA_REJECTED':'REQUEST_FAILED';
  }

  // Never refund after a network error or even a successful reply: the
  // amount genuinely charged can differ from reported tokens, and billing
  // reconciliation is not implemented. A failed freeze cannot release the
  // reserved liability; the ledger's reservedCents still blocks admission.
  let freezeError:unknown;
  try {
    await freezeUnresolvedVertexChargeP7G1025({db,reservation});
  } catch(e) {
    freezeError=e;
    console.error('[VQC Vertex budget] Pending charge freeze failed; operator reconciliation required');
  }

  if(ctx.ownerId){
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
  if(freezeError) throw new Error('VQC_VERTEX_PENDING_CHARGE_FREEZE_UNCONFIRMED');
  if(failed) throw providerError;
  if(!result)throw new Error('VQC_VERTEX_PROVIDER_NO_RESULT');
  return result;
}
