/**
 * VQC P7-G10.29 — OFFLINE reconciliation CASE PREPARATION ONLY.
 *
 * This is never proof of billing, authorization to release a monetary hold,
 * settlement, operator identity, or permission to invoke Vertex.
 * Claimed invoice amounts MUST be validated independently before any
 * future ledger settlement pathway could be designed or activated.
 */
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {
  VertexBudgetReservationRecordSchemaP7G1025
} from './vertexAtomicReservationP7G1025';
import {VertexMoneyLedgerSchemaP7G1014}
  from './vertexMoneyPreflightP7G1014';

const hex=z.string().regex(/^[0-9a-f]{64}$/);
const maxCents=z.number().int().min(0).max(10_000_000_000);
export const VertexExternalBillingClaimSchemaP7G1029=z.object({
  // Caller declaration: a source label does NOT prove external billing.
  claimedSource:z.literal('GOOGLE_CLOUD_BILLING_EXPORT'),
  projectId:z.literal('analise-de-videos-vqc-staging'),
  period:z.string().regex(/^20[0-9]{2}-(?:0[1-9]|1[0-2])$/),
  currency:z.literal('BRL'),
  claimedChargeCents:maxCents.nullable(),
  exportedStatementSha256:hex,
  observedAt:z.string().datetime()
}).strict();
export type VertexExternalBillingClaimP7G1029=z.infer<
  typeof VertexExternalBillingClaimSchemaP7G1029>;

export type VertexReconciliationCaseP7G1029={
  contract:'VQC-P7G10.29-UNVERIFIED-BILLING-CASE-01';
  caseSha256:string;
  requestSha256:string;
  period:string;
  projectId:'analise-de-videos-vqc-staging';
  reserveStillHeldCents:number;
  ledgerReservedCents:number;
  ledgerUnresolvedChargeCount:number;
  claimedChargeCents:number|null;
  exportedStatementSha256:string;
  varianceFlag:'CLAIM_NOT_ITEMIZED'|'CLAIM_EXCEEDS_RESERVE'|'CLAIM_WITHIN_RESERVE';
  state:'UNVERIFIED_EXTERNAL_CLAIM';
  // Deliberately carries no write instruction, credit release, or approval.
  canSettle:false;
  canRefund:false;
  canInvokeVertex:false;
};
export class VertexReconciliationCaseErrorP7G1029 extends Error{
  constructor(public readonly code:string){
    super(code);this.name='VertexReconciliationCaseErrorP7G1029';
  }
}
const deny=(code:string):never=>{throw new VertexReconciliationCaseErrorP7G1029(code);};

export function prepareVertexReconciliationCaseP7G1029(input:{
  receipt:unknown;ledger:unknown;billingClaim:unknown;atUtc?:Date;
}):VertexReconciliationCaseP7G1029{
  const receipt=VertexBudgetReservationRecordSchemaP7G1025.safeParse(input.receipt);
  const ledger=VertexMoneyLedgerSchemaP7G1014.safeParse(input.ledger);
  const claim=VertexExternalBillingClaimSchemaP7G1029.safeParse(input.billingClaim);
  const now=input.atUtc??new Date();
  if(!receipt.success||!ledger.success||!claim.success)
    return deny('VQC_RECONCILIATION_INPUT_INVALID');
  if(!(now instanceof Date)||!Number.isFinite(now.valueOf()))
    return deny('VQC_RECONCILIATION_CLOCK_INVALID');
  const r=receipt.data,l=ledger.data,c=claim.data;
  if(r.projectId!==l.projectId||r.projectId!==c.projectId||
     r.period!==l.period||r.period!==c.period)
    return deny('VQC_RECONCILIATION_PROJECT_PERIOD_MISMATCH');
  if(!r.chargeUnknown||l.unresolvedChargeCount<1)
    return deny('VQC_RECONCILIATION_CHARGE_NOT_QUARANTINED');
  if(l.reservedCents<r.reservationCents||
     BigInt(l.reservedCents)+BigInt(l.settledCents)>
       BigInt(l.operatorBudgetCapCents))
    return deny('VQC_RECONCILIATION_LEDGER_INCONSISTENT');
  const invoiceAt=Date.parse(c.observedAt),reservedAt=Date.parse(r.reservedAt);
  if(!Number.isFinite(invoiceAt)||!Number.isFinite(reservedAt)||
     reservedAt>invoiceAt||invoiceAt>now.valueOf())
    return deny('VQC_RECONCILIATION_EVIDENCE_CLOCK_INVALID');

  const flag=c.claimedChargeCents===null?'CLAIM_NOT_ITEMIZED':
    c.claimedChargeCents>r.reservationCents?
      'CLAIM_EXCEEDS_RESERVE':'CLAIM_WITHIN_RESERVE';
  const fingerprint=[
    'VQC-P7G10.29-UNVERIFIED-BILLING-CASE-01',
    r.requestSha256,r.policySha256,r.reservationCents,r.reservedAt,
    l.period,l.projectId,l.reservedCents,l.settledCents,
    l.unresolvedChargeCount,c.claimedSource,c.currency,
    c.claimedChargeCents,c.exportedStatementSha256,c.observedAt,flag
  ];
  return {
    contract:'VQC-P7G10.29-UNVERIFIED-BILLING-CASE-01',
    caseSha256:createHash('sha256').update(
      JSON.stringify(fingerprint),'utf8').digest('hex'),
    requestSha256:r.requestSha256,
    period:r.period,projectId:r.projectId,
    reserveStillHeldCents:r.reservationCents,
    ledgerReservedCents:l.reservedCents,
    ledgerUnresolvedChargeCount:l.unresolvedChargeCount,
    claimedChargeCents:c.claimedChargeCents,
    exportedStatementSha256:c.exportedStatementSha256,
    varianceFlag:flag,state:'UNVERIFIED_EXTERNAL_CLAIM',
    canSettle:false,canRefund:false,canInvokeVertex:false
  };
}
