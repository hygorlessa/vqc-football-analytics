/**
 * VQC P7-G10.33 — Pure comparison to normalized Google Cloud Billing export.
 *
 * Never fetches billing, certifies invoice completeness, attributes project
 * charges to a single Gemini call, releases reservations or authorizes Vertex.
 * A source label and SHA-256 are unverified caller declarations, not a Google
 * signature or proof of an independently controlled billing account.
 */
import {z} from 'zod';
import {VertexMoneyLedgerSchemaP7G1014}
  from './vertexMoneyPreflightP7G1014';

const project='analise-de-videos-vqc-staging' as const;
const sha=z.string().regex(/^[a-f0-9]{64}$/);
const period=z.string().regex(/^20\d\d-(?:0[1-9]|1[0-2])$/);
const micro=z.string().regex(/^-?(?:0|[1-9]\d{0,15})$/);
const rowSchema=z.object({
  rowFingerprintSha256:sha,
  claimedBillingAccountSha256:sha,
  projectId:z.literal(project),
  currency:z.literal('BRL'),
  // The Cloud Billing invoice month can differ from the USAGE month.
  invoiceMonth:z.string().regex(/^20\d\d(?:0[1-9]|1[0-2])$/),
  usageMonth:period,
  serviceDescription:z.string().min(1).max(200),
  skuDescription:z.string().min(1).max(200),
  // Export normalized by an external read-only BigQuery query using NUMERIC,
  // not JS floating-point conversion. Credits normally have negative sign.
  costMicros:micro,
  creditsMicros:micro
}).strict();

export const VertexBillingExportEnvelopeP7G1033=z.object({
  contract:z.literal('VQC-P7G10.33-NORMALIZED-CLAIMED-GCP-BILLING-01'),
  claimedSource:z.enum(['BIGQUERY_STANDARD_USAGE_COST','BIGQUERY_DETAILED_USAGE_COST']),
  exportSha256:sha,
  claimedBillingAccountSha256:sha,
  targetUsageMonth:period,
  exportedAt:z.string().datetime(),
  /** All rows may be incomplete or reported late, even when count = zero. */
  rows:z.array(rowSchema).max(10_000)
}).strict();
export type VertexBillingExportEnvelopeP7G1033=z.infer<
  typeof VertexBillingExportEnvelopeP7G1033>;

export type VertexBillingComparisonP7G1033={
  contract:'VQC-P7G10.33-UNVERIFIED-BILLING-COMPARISON-01';
  state:'NO_EXPORT_ROWS'|'UNVERIFIED_AGGREGATE_ONLY';
  usageMonth:string;
  invoiceMonths:string[];
  rowsReviewed:number;
  costMicros:string;
  creditsMicros:string;
  netMicros:string;
  /** Google billing project subtotal vs reservation is NOT call matching. */
  ledgerReservedCents:number;
  ledgerSettledCents:number;
  claimedExportSha256:string;
  claimedBillingAccountSha256:string;
  requestLevelAttribution:'NOT_POSSIBLE_WITH_THIS_EXPORT';
  exportCompletenessVerified:false;
  trustedBillingAccountVerified:false;
  canSettle:false;
  canRefund:false;
  canInvokeVertex:false;
};
export class VertexBillingComparisonErrorP7G1033 extends Error{
  constructor(public readonly code:string){
    super(code);this.name='VertexBillingComparisonErrorP7G1033';
  }
}
const deny=(code:string):never=>{throw new VertexBillingComparisonErrorP7G1033(code);};

/** Diagnostic reconciliation of claimed project/month totals only. */
export function compareClaimedGcpBillingExportP7G1033(input:{
  ledger:unknown;
  exportData:unknown;
  atUtc?:Date;
}):VertexBillingComparisonP7G1033{
  const ledger=VertexMoneyLedgerSchemaP7G1014.safeParse(input.ledger);
  const data=VertexBillingExportEnvelopeP7G1033.safeParse(input.exportData);
  if(!ledger.success||!data.success)
    return deny('VQC_BILLING_EXPORT_INPUT_INVALID');
  const now=input.atUtc??new Date();
  if(!(now instanceof Date)||!Number.isFinite(now.valueOf()))
    return deny('VQC_BILLING_EXPORT_CLOCK_INVALID');
  const envelope=data.data,l=ledger.data;
  if(envelope.targetUsageMonth!==l.period||l.projectId!==project)
    return deny('VQC_BILLING_EXPORT_LEDGER_SCOPE_MISMATCH');
  if(Date.parse(envelope.exportedAt)>now.valueOf()||
     envelope.targetUsageMonth>now.toISOString().slice(0,7))
    return deny('VQC_BILLING_EXPORT_FUTURE_SCOPE');
  const ids=new Set<string>();
  let cost=0n,credits=0n;
  const invoiceMonths=new Set<string>();
  for(const row of envelope.rows){
    if(ids.has(row.rowFingerprintSha256))
      return deny('VQC_BILLING_EXPORT_DUPLICATE_LINE');
    ids.add(row.rowFingerprintSha256);
    if(row.usageMonth!==envelope.targetUsageMonth||
       row.claimedBillingAccountSha256!==envelope.claimedBillingAccountSha256)
      return deny('VQC_BILLING_EXPORT_CROSS_SCOPE_ROW');
    // A claimed exported line cannot already be in a future invoice month.
    // Usage month and invoice month may legitimately differ across months.
    if(row.invoiceMonth>now.toISOString().slice(0,7).replace('-',''))
      return deny('VQC_BILLING_EXPORT_FUTURE_INVOICE_MONTH');
    cost+=BigInt(row.costMicros);
    credits+=BigInt(row.creditsMicros);
    invoiceMonths.add(row.invoiceMonth);
  }
  // No invoice amounts are converted through floating point or rounded.
  return {
    contract:'VQC-P7G10.33-UNVERIFIED-BILLING-COMPARISON-01',
    state:envelope.rows.length===0?'NO_EXPORT_ROWS':'UNVERIFIED_AGGREGATE_ONLY',
    usageMonth:l.period,invoiceMonths:[...invoiceMonths].sort(),
    rowsReviewed:envelope.rows.length,
    costMicros:cost.toString(),creditsMicros:credits.toString(),
    netMicros:(cost+credits).toString(),
    ledgerReservedCents:l.reservedCents,
    ledgerSettledCents:l.settledCents,
    claimedExportSha256:envelope.exportSha256,
    claimedBillingAccountSha256:envelope.claimedBillingAccountSha256,
    requestLevelAttribution:'NOT_POSSIBLE_WITH_THIS_EXPORT',
    exportCompletenessVerified:false,
    trustedBillingAccountVerified:false,
    canSettle:false,canRefund:false,canInvokeVertex:false
  };
}
