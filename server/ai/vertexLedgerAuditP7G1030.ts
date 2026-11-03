/**
 * P7-G10.30 — offline-only bounded cursor/ledger diagnostic.
 *
 * The persisted ledger and paged read-only inventory cannot prove charges
 * or a globally consistent snapshot across concurrent Firestore writes.
 * The result is NEVER authorization to settle, refund, deploy or invoke AI.
 */
import {z} from 'zod';
import {VertexMoneyLedgerSchemaP7G1014}
  from './vertexMoneyPreflightP7G1014';
import {MAX_VERTEX_ORPHAN_PAGE_P7G1028}
  from './vertexOrphanDiscoveryP7G1028';

const sha=z.string().regex(/^[a-f0-9]{64}$/);
const positiveCent=z.number().int().nonnegative().max(10_000_000_000);
const page=z.object({
  contract:z.literal('VQC-P7G10.28-READ-ONLY-ORPHAN-PAGE-01'),
  period:z.string().regex(/^20[0-9]{2}-(?:0[1-9]|1[0-2])$/),
  fromCursor:sha.nullable(),
  scannedCount:z.number().int().min(0).max(MAX_VERTEX_ORPHAN_PAGE_P7G1028),
  hasMore:z.boolean(),
  nextCursor:sha.nullable(),
  staleCandidates:z.array(z.object({
    requestSha256:sha,period:z.string(),
    reservedAt:z.string().datetime(),
    heldCents:positiveCent,ageMilliseconds:z.number().nonnegative()
  }).strict()).max(MAX_VERTEX_ORPHAN_PAGE_P7G1028),
  quarantinedSeen:z.number().int().nonnegative(),
  unsettledSeen:z.number().int().nonnegative(),
  pageUnreconciledCents:positiveCent
}).strict();

export type VertexLedgerAuditP7G1030={
  contract:'VQC-P7G10.30-READ-ONLY-LEDGER-DIAGNOSTIC-01';
  state:'SCAN_INCOMPLETE'|'COMPLETE_MATCH_DIAGNOSTIC_ONLY'|'COMPLETE_LEDGER_MISMATCH';
  period:string;
  pagesReviewed:number;
  receiptsScanned:number;
  countedUnreconciledReceipts:number;
  countedQuarantinedReceipts:number;
  pageReportedUnreconciledCents:number;
  ledgerReservedCents:number;
  canSettle:false;canRefund:false;canInvokeVertex:false;
};
export class VertexLedgerAuditErrorP7G1030 extends Error{
  constructor(public readonly code:string){
    super(code);this.name='VertexLedgerAuditErrorP7G1030';
  }
}
const deny=(code:string):never=>{throw new VertexLedgerAuditErrorP7G1030(code);};

/**
 * REVIEW-ONLY evaluation of pages returned from the internal read-only scanner.
 * Inputs cannot be treated as authenticated snapshots or Cloud Billing proof.
 */
export function auditVertexLedgerPagesP7G1030(input:{
  ledger:unknown;pages:readonly unknown[];
}):VertexLedgerAuditP7G1030{
  const l=VertexMoneyLedgerSchemaP7G1014.safeParse(input.ledger);
  if(!l.success||!Array.isArray(input.pages)||
     input.pages.length<1||input.pages.length>20)
    return deny('VQC_LEDGER_AUDIT_INPUT_INVALID');
  const pages=input.pages.map(p=>page.safeParse(p));
  if(pages.some(p=>!p.success))
    return deny('VQC_LEDGER_AUDIT_PAGE_INVALID');
  const rows=pages.map(p=>(p as {success:true;data:z.infer<typeof page>}).data);
  if(rows[0].fromCursor!==null)
    return deny('VQC_LEDGER_AUDIT_CURSOR_CHAIN_BROKEN');
  let cents=0n, scanned=0,unsettled=0,quarantined=0;
  for(let i=0;i<rows.length;i++){
    const p=rows[i];
    if(p.period!==l.data.period||
       p.unsettledSeen>p.scannedCount||
       p.quarantinedSeen>p.unsettledSeen||
       p.staleCandidates.length>p.unsettledSeen-p.quarantinedSeen)
      return deny('VQC_LEDGER_AUDIT_PAGE_COUNTER_INVALID');
    if(p.staleCandidates.some(c=>c.period!==l.data.period))
      return deny('VQC_LEDGER_AUDIT_MIXED_PERIOD');
    if(p.hasMore&&
       (p.scannedCount===0||!p.nextCursor||
        p.fromCursor!==null&&p.nextCursor<=p.fromCursor))
      return deny('VQC_LEDGER_AUDIT_INVALID_NEXT_CURSOR');
    if(!p.hasMore&&p.nextCursor!==null)
      return deny('VQC_LEDGER_AUDIT_TERMINAL_CURSOR_INVALID');
    if(i>0&&rows[i-1].nextCursor!==p.fromCursor)
      return deny('VQC_LEDGER_AUDIT_CURSOR_CHAIN_BROKEN');
    if(i<rows.length-1&&!p.hasMore)
      return deny('VQC_LEDGER_AUDIT_CURSOR_CHAIN_EARLY_END');
    cents+=BigInt(p.pageUnreconciledCents);
    scanned+=p.scannedCount;unsettled+=p.unsettledSeen;
    quarantined+=p.quarantinedSeen;
  }
  if(cents>BigInt(Number.MAX_SAFE_INTEGER))
    return deny('VQC_LEDGER_AUDIT_AMOUNT_OVERFLOW');
  const complete=!rows[rows.length-1].hasMore;
  return {
    contract:'VQC-P7G10.30-READ-ONLY-LEDGER-DIAGNOSTIC-01',
    state:!complete?'SCAN_INCOMPLETE':
      cents===BigInt(l.data.reservedCents)?
        'COMPLETE_MATCH_DIAGNOSTIC_ONLY':'COMPLETE_LEDGER_MISMATCH',
    period:l.data.period,pagesReviewed:rows.length,
    receiptsScanned:scanned,countedUnreconciledReceipts:unsettled,
    countedQuarantinedReceipts:quarantined,
    pageReportedUnreconciledCents:Number(cents),
    ledgerReservedCents:l.data.reservedCents,
    canSettle:false,canRefund:false,canInvokeVertex:false
  };
}
