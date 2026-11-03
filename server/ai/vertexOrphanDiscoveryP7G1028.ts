/**
 * VQC P7-G10.28 — Bounded, read-only discovery of orphaned Vertex liabilities.
 *
 * This is INTERNAL ONLY: no HTTP route, scheduler, cloud credentials or model
 * call. Scan receipts in deterministic document-ID order with a hard page cap.
 * Discovery NEVER settles, refunds, deletes, extends or invokes a request.
 */
import {FieldPath,type Firestore} from '@google-cloud/firestore';
import {VertexBudgetReservationRecordSchemaP7G1025}
  from './vertexAtomicReservationP7G1025';
import {VertexMoneyLedgerSchemaP7G1014}
  from './vertexMoneyPreflightP7G1014';
import {VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027}
  from './vertexCrashRecoveryP7G1027';

const PROJECT='analise-de-videos-vqc-staging' as const;
const sha=/^[0-9a-f]{64}$/;
const periodPattern=/^20[0-9]{2}-(?:0[1-9]|1[0-2])$/;
export const MAX_VERTEX_ORPHAN_PAGE_P7G1028=50;
export type VertexOrphanCandidateP7G1028={
  requestSha256:string;
  period:string;
  reservedAt:string;
  heldCents:number;
  ageMilliseconds:number;
};
export type VertexOrphanDiscoveryPageP7G1028={
  contract:'VQC-P7G10.28-READ-ONLY-ORPHAN-PAGE-01';
  period:string;
  fromCursor:string|null;
  scannedCount:number;
  hasMore:boolean;
  nextCursor:string|null;
  staleCandidates:VertexOrphanCandidateP7G1028[];
  quarantinedSeen:number;
  unsettledSeen:number;
  /** Monies represented by this PAGE only, NOT a billing ledger total. */
  pageUnreconciledCents:number;
};
export class VertexOrphanDiscoveryErrorP7G1028 extends Error{
  constructor(public readonly code:string){
    super(code);this.name='VertexOrphanDiscoveryErrorP7G1028';
  }
}
const deny=(code:string):never=>{throw new VertexOrphanDiscoveryErrorP7G1028(code);};
export function validateVertexOrphanPageInputP7G1028(input:{
  period:string;
  maxScan?:number;
  afterRequestSha256?:string;
  atUtc?:Date;
}):{period:string;maxScan:number;afterRequestSha256:string|null;atUtc:Date}{
  const now=input.atUtc??new Date();
  if(!(now instanceof Date)||!Number.isFinite(now.valueOf()))
    return deny('VQC_ORPHAN_INVALID_CLOCK');
  if(!periodPattern.test(input.period)||
     input.period>now.toISOString().slice(0,7))
    return deny('VQC_ORPHAN_INVALID_PERIOD');
  const maxScan=input.maxScan??25;
  if(!Number.isSafeInteger(maxScan)||maxScan<1||
     maxScan>MAX_VERTEX_ORPHAN_PAGE_P7G1028)
    return deny('VQC_ORPHAN_PAGE_CAP_INVALID');
  if(input.afterRequestSha256!==undefined &&
     !sha.test(input.afterRequestSha256))
    return deny('VQC_ORPHAN_CURSOR_INVALID');
  return {period:input.period,maxScan,
    afterRequestSha256:input.afterRequestSha256??null,atUtc:now};
}
/**
 * A read-only inventory, without a trusted per-user / public entry point.
 * Scans at most 51 receipts/page (including a lookahead document); it never
 * promises completeness until hasMore=false. Cross-period pages may contain
 * fewer matches than maxScan, so the caller must advance nextCursor even
 * when staleCandidates=[] and hasMore=true.
 */
export async function discoverStaleVertexReservationsP7G1028(input:{
  db:Firestore;period:string;maxScan?:number;
  afterRequestSha256?:string;atUtc?:Date;
}):Promise<VertexOrphanDiscoveryPageP7G1028>{
  const params=validateVertexOrphanPageInputP7G1028(input);
  const ledgerDoc=await input.db.collection('vertexBudgetLedgers')
    .doc(PROJECT+'_'+params.period).get();
  const ledger=VertexMoneyLedgerSchemaP7G1014.safeParse(
    ledgerDoc.exists?ledgerDoc.data():null
  );
  if(!ledger.success||ledger.data.period!==params.period||
     ledger.data.projectId!==PROJECT)
    return deny('VQC_ORPHAN_LEDGER_INVALID_OR_UNPROVISIONED');

  let q=input.db.collection('vertexBudgetReservations')
    .orderBy(FieldPath.documentId());
  if(params.afterRequestSha256)q=q.startAfter(params.afterRequestSha256);
  const snapshot=await q.limit(params.maxScan+1).get();
  const docs=snapshot.docs.slice(0,params.maxScan);
  const staleCandidates:VertexOrphanCandidateP7G1028[]=[];
  let quarantinedSeen=0,unsettledSeen=0,pageUnreconciledCents=0;
  for(const doc of docs){
    const receipt=VertexBudgetReservationRecordSchemaP7G1025.safeParse(doc.data());
    if(!receipt.success||doc.id!==receipt.data.requestSha256)
      return deny('VQC_ORPHAN_INVALID_RECEIPT_DOCUMENT');
    const record=receipt.data;
    if(record.projectId!==PROJECT||record.period!==params.period)
      continue;
    if(ledger.data.reservedCents<record.reservationCents)
      return deny('VQC_ORPHAN_LEDGER_RECEIPT_MISMATCH');
    const at=Date.parse(record.reservedAt);
    if(!Number.isFinite(at)||at>params.atUtc.valueOf())
      return deny('VQC_ORPHAN_RECEIPT_CLOCK_INVALID');
    const age=params.atUtc.valueOf()-at;
    unsettledSeen++;
    pageUnreconciledCents+=record.reservationCents;
    if(record.chargeUnknown){quarantinedSeen++;continue;}
    if(age>=VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027){
      staleCandidates.push({
        requestSha256:record.requestSha256,
        period:record.period,reservedAt:record.reservedAt,
        heldCents:record.reservationCents,ageMilliseconds:age
      });
    }
  }
  return {
    contract:'VQC-P7G10.28-READ-ONLY-ORPHAN-PAGE-01',
    period:params.period,fromCursor:params.afterRequestSha256,
    scannedCount:docs.length,
    hasMore:snapshot.docs.length>params.maxScan,
    nextCursor:snapshot.docs.length>params.maxScan&&docs.length>0?
      docs[docs.length-1].id:null,
    staleCandidates,quarantinedSeen,unsettledSeen,pageUnreconciledCents
  };
}
