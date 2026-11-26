/**
 * VQC P7-G10.25 — Firestore-backed, DEVELOPMENT-only spend reservation.
 *
 * Connected through meteredVertexCall only for explicitly authorized
 * staging inference. The fail-closed runtime reserves funds before provider
 * invocation and quarantines unknown charges until independent reconciliation.
 * An independently pinned operator policy and server-held Firestore are
 * mandatory. This is not Cloud Billing reconciliation or release approval.
 */
import {createHash} from 'node:crypto';
import {z} from 'zod';
import type {Firestore} from '@google-cloud/firestore';
import {
  VertexMoneyPolicySchemaP7G1014,
  VertexMoneyLedgerSchemaP7G1014,
  VertexMoneyRequestSchemaP7G1014,
  planVertexMoneyReservationP7G1014
} from './vertexMoneyPreflightP7G1014';
import type {VertexMoneyRequestP7G1014} from './vertexMoneyPreflightP7G1014';

import {VQC_FLAGSHIP_MODEL} from '../config/flagshipModelPricing';

const hash=z.string().regex(/^[0-9a-f]{64}$/);
const positiveSafeInt=z.number().int().min(1).max(10_000_000_000);
const utcPeriod=z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/);
const STATUS='RESERVED_PENDING_PROVIDER' as const;
const policyCollection='vertexBudgetPolicies';
const ledgerCollection='vertexBudgetLedgers';
const reservationCollection='vertexBudgetReservations';
const policyKey=`staging-${VQC_FLAGSHIP_MODEL}`;

function stableStringify(v:unknown):string {
  if(Array.isArray(v))return '['+v.map(stableStringify).join(',')+']';
  if(v!==null&&typeof v==='object')return '{'+Object.entries(v)
    .sort(([a],[b])=>a.localeCompare(b))
    .map(([k,val])=>JSON.stringify(k)+':'+stableStringify(val)).join(',')+'}';
  return JSON.stringify(v);
}
export function pinnedVertexPolicyDigestP7G1025(raw:unknown):string{
  const policy=VertexMoneyPolicySchemaP7G1014.parse(raw);
  return createHash('sha256').update(stableStringify(policy),'utf8').digest('hex');
}
export const VertexBudgetReservationRecordSchemaP7G1025=z.object({
  schema:z.literal('VQC-P7G10.25-ATOMIC-RESERVATION-01'),
  requestSha256:hash,requestId:z.string().min(12).max(220),
  ownerId:z.string().min(1).max(200),
  agent:VertexMoneyRequestSchemaP7G1014.shape.agent,
  period:utcPeriod,
  projectId:z.literal('analise-de-videos-vqc-staging'),
  modelName:z.literal(VQC_FLAGSHIP_MODEL),
  evidenceVersion:z.number().int().min(1),
  reservationCents:positiveSafeInt,
  policySha256:hash,
  status:z.literal(STATUS),chargeUnknown:z.boolean(),
  reservedAt:z.string().datetime()
}).strict();
export type VertexBudgetReservationP7G1025=z.infer<
  typeof VertexBudgetReservationRecordSchemaP7G1025>;

export class VertexMoneyAdmissionRejectedP7G1025 extends Error {
  constructor(public readonly code:string){
    super(code);this.name='VertexMoneyAdmissionRejected';
  }
}
const deny=(code:string):never=>{throw new VertexMoneyAdmissionRejectedP7G1025(code);};

export function validateVertexReservationOperatorConfigP7G1025(input:{
  expectedPolicySha256:unknown;
  maxMonthlyCapCents:unknown;
  period:unknown;
  atUtc:Date;
}):{expectedPolicySha256:string;maxMonthlyCapCents:number;period:string}{
  const pinned=hash.safeParse(input.expectedPolicySha256);
  const cap=positiveSafeInt.safeParse(input.maxMonthlyCapCents);
  const period=utcPeriod.safeParse(input.period);
  if(!pinned.success||!cap.success||!period.success||
     !(input.atUtc instanceof Date)||!Number.isFinite(input.atUtc.valueOf()))
    return deny('VQC_VERTEX_OPERATOR_CONFIG_MISSING');
  if(input.atUtc.toISOString().slice(0,7)!==period.data)
    return deny('VQC_VERTEX_PERIOD_MISMATCH');
  return {expectedPolicySha256:pinned.data,
    maxMonthlyCapCents:cap.data,period:period.data};
}

/**
 * All reads occur before the first write. Cloud Firestore serializes conflicts
 * on the common ledger doc across multiple processes/Cloud Run instances.
 * A separate immutable request document denies exactly repeated request IDs.
 * No auto-release, TTL refund, direct Vertex call or local-memory fallback.
 */
export async function reserveVertexBudgetAtomicP7G1025(input:{
  db:Firestore;
  request:VertexMoneyRequestP7G1014;
  expectedPolicySha256:string;
  maxMonthlyCapCents:number;
  /** Approved by the server staging operator envelope, never by client. */
  allowMultipleHeldReservations?:boolean;
  atUtc?:Date;
}):Promise<VertexBudgetReservationP7G1025>{
  const request=VertexMoneyRequestSchemaP7G1014.safeParse(input.request);
  if(!request.success) return deny('VQC_VERTEX_REQUEST_INVALID');
  const r=request.data;
  const operator=validateVertexReservationOperatorConfigP7G1025({
    expectedPolicySha256:input.expectedPolicySha256,
    maxMonthlyCapCents:input.maxMonthlyCapCents,
    period:r.period,atUtc:input.atUtc??new Date()
  });
  // Enforce the exact project/model/period at schema and operator boundaries.
  const policyRef=input.db.collection(policyCollection).doc(policyKey);
  const ledgerRef=input.db.collection(ledgerCollection).doc(r.projectId+'_'+r.period);
  return input.db.runTransaction(async tx=>{
    const [policyDoc,ledgerDoc]=await Promise.all([
      tx.get(policyRef),tx.get(ledgerRef)
    ]);
    if(!policyDoc.exists||!ledgerDoc.exists)
      return deny('VQC_VERTEX_NOT_PROVISIONED');
    const parsedPolicy=VertexMoneyPolicySchemaP7G1014.safeParse(policyDoc.data());
    const parsedLedger=VertexMoneyLedgerSchemaP7G1014.safeParse(ledgerDoc.data());
    if(!parsedPolicy.success||!parsedLedger.success)
      return deny('VQC_VERTEX_POLICY_LEDGER_INVALID');
    const policy=parsedPolicy.data,ledger=parsedLedger.data;
    if(pinnedVertexPolicyDigestP7G1025(policy)!==operator.expectedPolicySha256)
      return deny('VQC_VERTEX_POLICY_PIN_MISMATCH');
    if(ledger.operatorBudgetCapCents>operator.maxMonthlyCapCents)
      return deny('VQC_VERTEX_CAP_NOT_OPERATOR_PINNED');
    const proposal=planVertexMoneyReservationP7G1014({
      policy,ledger,request:r,
      allowMultipleHeldReservations:input.allowMultipleHeldReservations===true
    });
    if(proposal.status!=='PENDING_ATOMIC_SERVER_RESERVATION'||
       !proposal.requestSha256||proposal.reservationCents===null)
      return deny('VQC_VERTEX_'+proposal.code);
    // Default: only one fully held charge until reconciliation. An
    // explicit server-operator-approved staging mode permits concurrent
    // liabilities, but every one stays reserved against the global hard
    // cap. A crash never releases held cents.
    if(ledger.reservedCents>0&&input.allowMultipleHeldReservations!==true)
      return deny('VQC_VERTEX_PENDING_CHARGE_REQUIRES_RECONCILIATION');
    const requestSha256=proposal.requestSha256;
    const reservationRef=input.db.collection(reservationCollection).doc(requestSha256);
    const previous=await tx.get(reservationRef);
    if(previous.exists)return deny('VQC_VERTEX_REQUEST_REPLAY');
    const reservationCents=proposal.reservationCents;
    if(BigInt(ledger.reservedCents)+BigInt(ledger.settledCents)+
        BigInt(reservationCents)>BigInt(operator.maxMonthlyCapCents))
      return deny('VQC_VERTEX_HARD_CAP_EXHAUSTED');
    const record=VertexBudgetReservationRecordSchemaP7G1025.parse({
      schema:'VQC-P7G10.25-ATOMIC-RESERVATION-01',
      requestSha256,requestId:r.requestId,ownerId:r.ownerId,
      agent:r.agent,period:r.period,projectId:r.projectId,
      modelName:r.modelName,evidenceVersion:r.evidenceVersion,
      reservationCents,policySha256:operator.expectedPolicySha256,
      status:STATUS,chargeUnknown:false,reservedAt:(input.atUtc??new Date()).toISOString()
    });
    tx.create(reservationRef,record);
    tx.update(ledgerRef,{
      reservedCents:ledger.reservedCents+reservationCents
    });
    return record;
  });
}

/** Only a separately approved reconciliation flow may settle charges.
 * When provider outcome is uncertain, freeze new reservations while holding
 * all already reserved funds. This operation never refunds an unknown call.
 */
export async function freezeUnresolvedVertexChargeP7G1025(input:{
  db:Firestore;reservation:VertexBudgetReservationP7G1025;
}):Promise<void>{
  const r=VertexBudgetReservationRecordSchemaP7G1025.parse(input.reservation);
  const ledgerRef=input.db.collection(ledgerCollection).doc(r.projectId+'_'+r.period);
  const reserveRef=input.db.collection(reservationCollection).doc(r.requestSha256);
  await input.db.runTransaction(async tx=>{
    const [stored,ledgerDoc]=await Promise.all([tx.get(reserveRef),tx.get(ledgerRef)]);
    if(!stored.exists||!ledgerDoc.exists)
      return deny('VQC_VERTEX_RESERVATION_NOT_FOUND');
    const data=VertexBudgetReservationRecordSchemaP7G1025.safeParse(stored.data());
    const ledger=VertexMoneyLedgerSchemaP7G1014.safeParse(ledgerDoc.data());
    if(!data.success||!ledger.success||
       stableStringify({...data.data,chargeUnknown:false})!==
         stableStringify({...r,chargeUnknown:false}))
      return deny('VQC_VERTEX_RESERVATION_RECONCILIATION_MISMATCH');
    if(data.data.chargeUnknown===true)
      return; // retry idempotency: never increment the freeze counter twice
    tx.update(reserveRef,{chargeUnknown:true});
    tx.update(ledgerRef,{
      unresolvedChargeCount:ledger.data.unresolvedChargeCount+1
    });
  });
}
