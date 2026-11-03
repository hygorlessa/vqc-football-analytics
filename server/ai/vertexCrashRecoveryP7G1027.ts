/**
 * P7-G10.27 — Crash-safe quarantine of orphaned Vertex reservations.
 *
 * Not an automated refund or billing reconciliation. The only mutation
 * permitted is marking a stale, already-held liability as unknown, leaving
 * its reserved cents intact. No HTTP route, scheduler or paid service call.
 */
import type {Firestore} from '@google-cloud/firestore';
import {VertexBudgetReservationRecordSchemaP7G1025}
  from './vertexAtomicReservationP7G1025';
import {VertexMoneyLedgerSchemaP7G1014}
  from './vertexMoneyPreflightP7G1014';

export const VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027=15*60*1000;
const sha=/^[a-f0-9]{64}$/;
export type OrphanQuarantineResultP7G1027={
  status:'NOT_YET_STALE'|'QUARANTINED'|'ALREADY_QUARANTINED';
  requestSha256:string;
  heldCents:number;
  unresolvedChargeCount:number;
};
export class VertexOrphanQuarantineErrorP7G1027 extends Error{
  constructor(public readonly code:string){
    super(code);this.name='VertexOrphanQuarantineErrorP7G1027';
  }
}
const deny=(code:string):never=>{throw new VertexOrphanQuarantineErrorP7G1027(code);};

/**
 * For a trusted internal recovery worker holding the immutable receipt SHA.
 * All read/updates share one Firestore transaction, including the period
 * ledger, so two competing workers cannot increment its unknown counter twice.
 * A recovered receipt NEVER unblocks new inference: its full reservation stays
 * in reservedCents pending independent Cloud Billing reconciliation.
 */
export async function quarantineStaleVertexReservationP7G1027(input:{
  db:Firestore;
  requestSha256:string;
  atUtc?:Date;
}):Promise<OrphanQuarantineResultP7G1027>{
  if(!sha.test(input.requestSha256))
    return deny('VQC_VERTEX_ORPHAN_INVALID_RECEIPT_SHA');
  const atUtc=input.atUtc??new Date();
  if(!(atUtc instanceof Date)||!Number.isFinite(atUtc.valueOf()))
    return deny('VQC_VERTEX_ORPHAN_INVALID_CLOCK');

  const receiptRef=input.db.collection('vertexBudgetReservations')
    .doc(input.requestSha256);
  return input.db.runTransaction(async tx=>{
    const receiptDoc=await tx.get(receiptRef);
    if(!receiptDoc.exists)
      return deny('VQC_VERTEX_ORPHAN_RECEIPT_NOT_FOUND');
    const receipt=VertexBudgetReservationRecordSchemaP7G1025.safeParse(
      receiptDoc.data()
    );
    if(!receipt.success || receipt.data.requestSha256!==input.requestSha256)
      return deny('VQC_VERTEX_ORPHAN_RECEIPT_INVALID');
    const record=receipt.data;
    const ledgerRef=input.db.collection('vertexBudgetLedgers')
      .doc(record.projectId+'_'+record.period);
    const ledgerDoc=await tx.get(ledgerRef);
    const parsed=VertexMoneyLedgerSchemaP7G1014.safeParse(
      ledgerDoc.exists?ledgerDoc.data():null
    );
    if(!parsed.success ||
       parsed.data.period!==record.period ||
       parsed.data.projectId!==record.projectId ||
       parsed.data.reservedCents<record.reservationCents)
      return deny('VQC_VERTEX_ORPHAN_LEDGER_INCONSISTENT');
    const ledger=parsed.data;
    if(record.chargeUnknown)
      return {
        status:'ALREADY_QUARANTINED' as const,
        requestSha256:record.requestSha256,
        heldCents:record.reservationCents,
        unresolvedChargeCount:ledger.unresolvedChargeCount
      };
    const timestamp=Date.parse(record.reservedAt);
    if(!Number.isFinite(timestamp)||timestamp>atUtc.valueOf())
      return deny('VQC_VERTEX_ORPHAN_RECEIPT_CLOCK_INVALID');
    if(atUtc.valueOf()-timestamp<VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027)
      return {
        status:'NOT_YET_STALE' as const,
        requestSha256:record.requestSha256,
        heldCents:record.reservationCents,
        unresolvedChargeCount:ledger.unresolvedChargeCount
      };
    if(ledger.unresolvedChargeCount>=10_000)
      return deny('VQC_VERTEX_ORPHAN_UNKNOWN_COUNTER_EXHAUSTED');
    tx.update(receiptRef,{chargeUnknown:true});
    tx.update(ledgerRef,{unresolvedChargeCount:ledger.unresolvedChargeCount+1});
    return {
      status:'QUARANTINED' as const,
      requestSha256:record.requestSha256,
      heldCents:record.reservationCents,
      unresolvedChargeCount:ledger.unresolvedChargeCount+1
    };
  });
}
