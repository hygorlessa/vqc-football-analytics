/**
 * P7-G10.34 — Read-only, bounded verification of the actual Firestore
 * reservation ledger against its stored receipt inventory.
 *
 * NO settlement, refund, debit, deploy, remote executor or model call.
 * Even a complete matching scan cannot prove Cloud Billing invoice
 * completeness, source custody or individual Vertex charge attribution.
 */
import {createHash} from 'node:crypto';
import {z} from 'zod';
import {FieldPath,type Firestore,type DocumentSnapshot} from '@google-cloud/firestore';
import {VertexMoneyLedgerSchemaP7G1014} from './vertexMoneyPreflightP7G1014';
import {VertexBudgetReservationRecordSchemaP7G1025}
  from './vertexAtomicReservationP7G1025';
import {VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027}
  from './vertexCrashRecoveryP7G1027';

const PROJECT='analise-de-videos-vqc-staging' as const;
const PERIOD=/^20\d\d-(?:0[1-9]|1[0-2])$/;
const MAX_PAGES=20;
const MAX_DOCS_PER_PAGE=50;
const contract='VQC-P7G10.34-FIRESTORE-READ-ONLY-LEDGER-SNAPSHOT-01' as const;

export type VertexLedgerSnapshotAuditP7G1034={
  contract:typeof contract;
  projectId:typeof PROJECT;
  period:string;
  state:'INCOMPLETE_SCAN'|'LEDGER_CHANGED_DURING_SCAN'|
    'COMPLETE_LEDGER_MISMATCH'|'COMPLETE_MATCH_DIAGNOSTIC_ONLY';
  inventoryDigestSha256:string;
  pagesRead:number;
  documentsScanned:number;
  scannedAllReceipts:boolean;
  matchingReceipts:number;
  staleUnquarantinedReceipts:number;
  quarantinedReceipts:number;
  summedReservedCents:number;
  ledgerReservedCents:number;
  ledgerSettledCents:number;
  ledgerUnresolvedChargeCount:number;
  /** Not a billing-certification or provider authorization. */
  verifiedActualCloudBilling:false;
  canSettle:false;canRefund:false;canInvokeVertex:false;
};

export class VertexLedgerSnapshotErrorP7G1034 extends Error {
  constructor(public readonly code:string){
    super(code);this.name='VertexLedgerSnapshotErrorP7G1034';
  }
}
const deny=(code:string):never=>{throw new VertexLedgerSnapshotErrorP7G1034(code);};
const version=(doc:DocumentSnapshot):string=>{
  if(!doc.exists||!doc.updateTime)return deny('VQC_LEDGER_SNAPSHOT_VERSION_UNAVAILABLE');
  const {seconds,nanoseconds}=doc.updateTime;
  if(!Number.isSafeInteger(seconds)||!Number.isSafeInteger(nanoseconds))
    return deny('VQC_LEDGER_SNAPSHOT_VERSION_INVALID');
  return seconds+':'+nanoseconds;
};
/**
 * Scans <= maxPages * maxDocsPerPage receipts and at most one lookahead
 * per page, in document-ID order. No indexes / cost-bearing queries outside
 * the single vertexBudgetReservations collection are needed.
 *
 * A concurrent ledger update (including ABA value changes) rejects a
 * complete diagnosis. Across multiple pages, a matching ledger is only a
 * consistency diagnostic, not a Firestore transaction or billing proof.
 */
export async function auditVertexReservationsReadOnlyP7G1034(input:{
  db:Firestore;
  period:string;
  maxPages?:number;
  maxDocsPerPage?:number;
  atUtc?:Date;
}):Promise<VertexLedgerSnapshotAuditP7G1034>{
  const at=input.atUtc??new Date();
  const maxPages=input.maxPages??10;
  const maxDocsPerPage=input.maxDocsPerPage??25;
  if(!PERIOD.test(input.period)||
    !(at instanceof Date)||!Number.isFinite(at.getTime())||
    input.period>at.toISOString().slice(0,7))
    return deny('VQC_LEDGER_SNAPSHOT_SCOPE_INVALID');
  if(!Number.isSafeInteger(maxPages)||maxPages<1||maxPages>MAX_PAGES||
     !Number.isSafeInteger(maxDocsPerPage)||maxDocsPerPage<1||
     maxDocsPerPage>MAX_DOCS_PER_PAGE)
    return deny('VQC_LEDGER_SNAPSHOT_UNBOUNDED_SCAN');

  const ledgerRef=input.db.collection('vertexBudgetLedgers')
    .doc(PROJECT+'_'+input.period);
  const initial=await ledgerRef.get();
  const parsed=VertexMoneyLedgerSchemaP7G1014.safeParse(
    initial.exists?initial.data():null
  );
  if(!parsed.success||parsed.data.projectId!==PROJECT||
     parsed.data.period!==input.period)
    return deny('VQC_LEDGER_SNAPSHOT_LEDGER_NOT_PROVISIONED');
  const firstVersion=version(initial);
  const ledger=parsed.data;
  if(BigInt(ledger.reservedCents)+BigInt(ledger.settledCents)>
     BigInt(ledger.operatorBudgetCapCents))
    return deny('VQC_LEDGER_SNAPSHOT_LEDGER_OVER_CAP');

  let cursor:string|undefined;
  let pagesRead=0,documentsScanned=0,matchingReceipts=0;
  let staleUnquarantinedReceipts=0,quarantinedReceipts=0;
  let sum=0n,finished=false;
  const fingerprint=createHash('sha256');
  fingerprint.update(contract+'|'+PROJECT+'|'+input.period+'|'+firstVersion+'|');
  for(let page=0;page<maxPages;page++){
    let query=input.db.collection('vertexBudgetReservations')
      .orderBy(FieldPath.documentId());
    if(cursor)query=query.startAfter(cursor);
    const snapshot=await query.limit(maxDocsPerPage+1).get();
    const docs=snapshot.docs.slice(0,maxDocsPerPage);
    pagesRead++;
    documentsScanned+=docs.length;
    for(const doc of docs){
      const parsedReceipt=VertexBudgetReservationRecordSchemaP7G1025.safeParse(
        doc.data()
      );
      if(!parsedReceipt.success||parsedReceipt.data.requestSha256!==doc.id)
        return deny('VQC_LEDGER_SNAPSHOT_INVALID_RECEIPT');
      const receipt=parsedReceipt.data;
      if(receipt.projectId!==PROJECT||receipt.period!==input.period)continue;
      const created=Date.parse(receipt.reservedAt);
      if(!Number.isFinite(created)||created>at.getTime())
        return deny('VQC_LEDGER_SNAPSHOT_RECEIPT_CLOCK_INVALID');
      matchingReceipts++;
      sum+=BigInt(receipt.reservationCents);
      if(receipt.chargeUnknown)quarantinedReceipts++;
      else if(at.getTime()-created>=VQC_VERTEX_MIN_ORPHAN_AGE_MS_P7G1027)
        staleUnquarantinedReceipts++;
      fingerprint.update(JSON.stringify([
        receipt.requestSha256,receipt.period,receipt.reservationCents,
        receipt.chargeUnknown,receipt.reservedAt
      ])+'|');
    }
    if(snapshot.docs.length<=maxDocsPerPage){
      finished=true;break;
    }
    const next=docs[docs.length-1]?.id;
    if(!next||cursor&&next<=cursor)
      return deny('VQC_LEDGER_SNAPSHOT_CURSOR_STALLED');
    cursor=next;
  }

  // Re-read the same ledger even after an incomplete scan: record changes
  // rather than accepting a stale page/ledger comparison.
  const last=await ledgerRef.get();
  const lastParsed=VertexMoneyLedgerSchemaP7G1014.safeParse(
    last.exists?last.data():null
  );
  if(!lastParsed.success||lastParsed.data.projectId!==PROJECT||
     lastParsed.data.period!==input.period)
    return deny('VQC_LEDGER_SNAPSHOT_LEDGER_CHANGED_OR_INVALID');
  const sameVersion=firstVersion===version(last);
  const mismatch=sum!==BigInt(ledger.reservedCents)||
    quarantinedReceipts!==ledger.unresolvedChargeCount;
  const state=!sameVersion?'LEDGER_CHANGED_DURING_SCAN':
    !finished?'INCOMPLETE_SCAN':
    mismatch?'COMPLETE_LEDGER_MISMATCH':
      'COMPLETE_MATCH_DIAGNOSTIC_ONLY';
  if(sum>BigInt(Number.MAX_SAFE_INTEGER))
    return deny('VQC_LEDGER_SNAPSHOT_AMOUNT_OVERFLOW');
  return {
    contract,projectId:PROJECT,period:input.period,
    state,
    inventoryDigestSha256:fingerprint.digest('hex'),
    pagesRead,documentsScanned,scannedAllReceipts:finished,
    matchingReceipts,staleUnquarantinedReceipts,quarantinedReceipts,
    summedReservedCents:Number(sum),ledgerReservedCents:ledger.reservedCents,
    ledgerSettledCents:ledger.settledCents,
    ledgerUnresolvedChargeCount:ledger.unresolvedChargeCount,
    verifiedActualCloudBilling:false,
    canSettle:false,canRefund:false,canInvokeVertex:false
  };
}

// ---------------------------------------------------------------------------
// Reconciliation-aware diagnostic (Audit C). Operator reconciliations release
// ledger.reservedCents / unresolvedChargeCount without mutating the immutable
// receipts, so the legacy comparison above reports a mismatch after them.
// This helper explains the gap using vertexBudgetReconciliations; it is
// read-only and never authorizes settlement, refund or Vertex calls.
// ---------------------------------------------------------------------------
const NonNegInt=z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const VertexBudgetReconciliationSchemaP7G1034=z.object({
  kind:z.literal('MANUAL_OPERATOR_RECONCILIATION'),
  ledger:z.string().min(1),
  releasedReservationCount:NonNegInt,
  reservedCentsBefore:NonNegInt,
  reservedCentsAfter:NonNegInt,
  settledCentsBefore:NonNegInt,
  settledCentsAfter:NonNegInt
}).passthrough().refine(r=>r.reservedCentsAfter<=r.reservedCentsBefore&&
  r.settledCentsAfter>=r.settledCentsBefore);

export type VertexReconciledAuditP7G1034=Omit<VertexLedgerSnapshotAuditP7G1034,
  'state'>&{
  state:VertexLedgerSnapshotAuditP7G1034['state'];
  reconciledState:'INCOMPLETE_SCAN'|'LEDGER_CHANGED_DURING_SCAN'|
    'COMPLETE_UNRECONCILED_MISMATCH'|'COMPLETE_RECONCILED_MATCH_DIAGNOSTIC_ONLY';
  reconciliationsScanned:number;
  reconciledReleasedCents:number;
  reconciledReleasedCount:number;
  reconciledSettledCents:number;
};

export async function auditVertexReservationsWithReconciliationsReadOnlyP7G1034(
  input:Parameters<typeof auditVertexReservationsReadOnlyP7G1034>[0]
):Promise<VertexReconciledAuditP7G1034>{
  const base=await auditVertexReservationsReadOnlyP7G1034(input);
  const maxPages=input.maxPages??10;
  const maxDocsPerPage=input.maxDocsPerPage??25;
  const ledgerId=PROJECT+'_'+input.period;
  const records:z.infer<typeof VertexBudgetReconciliationSchemaP7G1034>[]=[];
  let cursor:string|undefined,finished=false;
  for(let page=0;page<maxPages;page++){
    let query=input.db.collection('vertexBudgetReconciliations')
      .where('ledger','==',ledgerId).orderBy(FieldPath.documentId());
    if(cursor)query=query.startAfter(cursor);
    const snapshot=await query.limit(maxDocsPerPage+1).get();
    const docs=snapshot.docs.slice(0,maxDocsPerPage);
    for(const doc of docs){
      const parsed=VertexBudgetReconciliationSchemaP7G1034.safeParse(doc.data());
      if(!parsed.success||parsed.data.ledger!==ledgerId)
        return deny('VQC_LEDGER_SNAPSHOT_INVALID_RECONCILIATION');
      records.push(parsed.data);
    }
    if(snapshot.docs.length<=maxDocsPerPage){finished=true;break;}
    const next=docs[docs.length-1]?.id;
    if(!next||cursor&&next<=cursor)
      return deny('VQC_LEDGER_SNAPSHOT_CURSOR_STALLED');
    cursor=next;
  }
  let released=0n,count=0n,settled=0n,chainOk=true;
  const chain=[...records].sort((a,b)=>
    b.reservedCentsBefore-a.reservedCentsBefore||
    a.settledCentsBefore-b.settledCentsBefore);
  for(let i=0;i<chain.length;i++){
    const r=chain[i];
    released+=BigInt(r.reservedCentsBefore-r.reservedCentsAfter);
    count+=BigInt(r.releasedReservationCount);
    settled+=BigInt(r.settledCentsAfter-r.settledCentsBefore);
    const prev=chain[i-1];
    if(prev&&(r.reservedCentsBefore!==prev.reservedCentsAfter||
       r.settledCentsBefore!==prev.settledCentsAfter))chainOk=false;
  }
  const last=chain[chain.length-1];
  if(last&&(last.reservedCentsAfter!==base.ledgerReservedCents||
     last.settledCentsAfter!==base.ledgerSettledCents))chainOk=false;
  const matches=chainOk&&
    BigInt(base.summedReservedCents)-released===BigInt(base.ledgerReservedCents)&&
    BigInt(base.quarantinedReceipts)-count===
      BigInt(base.ledgerUnresolvedChargeCount)&&
    settled===BigInt(base.ledgerSettledCents);
  const reconciledState=base.state==='LEDGER_CHANGED_DURING_SCAN'||
      base.state==='INCOMPLETE_SCAN'?base.state:
    !finished?'INCOMPLETE_SCAN':
    matches?'COMPLETE_RECONCILED_MATCH_DIAGNOSTIC_ONLY':
      'COMPLETE_UNRECONCILED_MISMATCH';
  return {
    ...base,
    reconciledState,
    reconciliationsScanned:records.length,
    reconciledReleasedCents:Number(released),
    reconciledReleasedCount:Number(count),
    reconciledSettledCents:Number(settled)
  };
}
