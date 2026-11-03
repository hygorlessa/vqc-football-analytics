import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {compareClaimedGcpBillingExportP7G1033}
  from '../server/ai/vertexBillingExportComparisonP7G1033';

const ledger={
  contract:'VQC-P7G10.14-CONSERVATIVE-RESERVATION-01' as const,
  period:'2026-09',projectId:'analise-de-videos-vqc-staging' as const,
  operatorBudgetCapCents:10000,settledCents:500,
  reservedCents:3000,unresolvedChargeCount:1,usedRequestSha256:[]
};
const row=(i:number)=>({
  rowFingerprintSha256:String(i).repeat(64),
  claimedBillingAccountSha256:'a'.repeat(64),
  projectId:'analise-de-videos-vqc-staging' as const,
  currency:'BRL' as const,
  invoiceMonth:i===1?'202609':'202610',
  usageMonth:'2026-09',
  serviceDescription:'Vertex AI',
  skuDescription:'Synthetic token usage',
  costMicros:i===1?'1000001':'3000002',
  creditsMicros:i===1?'-100001':'0'
});
const envelope={
  contract:'VQC-P7G10.33-NORMALIZED-CLAIMED-GCP-BILLING-01' as const,
  claimedSource:'BIGQUERY_STANDARD_USAGE_COST' as const,
  exportSha256:'b'.repeat(64),
  claimedBillingAccountSha256:'a'.repeat(64),
  targetUsageMonth:'2026-09',
  exportedAt:'2026-10-26T10:00:00.000Z',
  rows:[row(1),row(2)]
};
const now=new Date('2026-10-26T16:00:00.000Z');
const report=(data:unknown=envelope,led:unknown=ledger)=>
  compareClaimedGcpBillingExportP7G1033({
    ledger:led,exportData:data,atUtc:now
  });
describe('P7-G10.33 claimed GCP Billing export comparison: NO settlement',()=>{
  it('separates September usage from September/October invoices and credits',()=>{
    const x=report();
    assert.deepEqual(x.invoiceMonths,['202609','202610']);
    assert.equal(x.usageMonth,'2026-09');
    assert.equal(x.costMicros,'4000003');
    assert.equal(x.creditsMicros,'-100001');
    assert.equal(x.netMicros,'3900002');
    assert.equal(x.rowsReviewed,2);
    assert.equal(x.ledgerReservedCents,3000);
    assert.equal(x.requestLevelAttribution,'NOT_POSSIBLE_WITH_THIS_EXPORT');
    assert.equal(x.exportCompletenessVerified,false);
    assert.equal(x.trustedBillingAccountVerified,false);
    assert.equal(x.canSettle,false);
    assert.equal(x.canRefund,false);
    assert.equal(x.canInvokeVertex,false);
  });
  it('never treats no invoice rows or net-zero billing as proof of zero charges',()=>{
    const noRows=report({...envelope,rows:[]});
    assert.equal(noRows.state,'NO_EXPORT_ROWS');
    assert.equal(noRows.netMicros,'0');
    assert.equal(noRows.canRefund,false);
    const zero=report({...envelope,rows:[{...row(1),
      costMicros:'1000000',creditsMicros:'-1000000'}]});
    assert.equal(zero.state,'UNVERIFIED_AGGREGATE_ONLY');
    assert.equal(zero.netMicros,'0');
    assert.equal(zero.canSettle,false);
  });
  it('rejects duplicate lines, altered billing accounts or cross-month usage',()=>{
    const duplicate=row(1);
    assert.throws(()=>report({...envelope,rows:[duplicate,duplicate]}),
      /DUPLICATE_LINE/);
    assert.throws(()=>report({...envelope,rows:[{...row(1),
      claimedBillingAccountSha256:'c'.repeat(64)}]}),
      /CROSS_SCOPE_ROW/);
    assert.throws(()=>report({...envelope,rows:[{...row(1),
      usageMonth:'2026-08'}]}),/CROSS_SCOPE_ROW/);
  });
  it('rejects invalid scopes, untrusted currency and floating-point amounts',()=>{
    assert.throws(()=>report({...envelope,targetUsageMonth:'2026-08'}),
      /LEDGER_SCOPE_MISMATCH/);
    for(const item of [
      {...row(1),currency:'USD'},
      {...row(1),costMicros:'1.50'},
      {...row(1),costMicros:'NaN'},
      {...row(1),projectId:'wrong'},
      {...row(1),rowFingerprintSha256:'invalid'},
      {...row(1),creditsMicros:'-00'}
    ])assert.throws(()=>report({...envelope,rows:[item]}),/INPUT_INVALID/);
  });
  it('rejects future invoice months even if usage month and totals are valid',()=>{
    assert.throws(()=>report({...envelope,rows:[{...row(1),
      invoiceMonth:'202611'}]}),/FUTURE_INVOICE_MONTH/);
  });
  it('refuses future export timestamps and report clocks',()=>{
    assert.throws(()=>report({...envelope,
      exportedAt:'2026-10-27T11:00:00.000Z'}),/FUTURE_SCOPE/);
    assert.throws(()=>compareClaimedGcpBillingExportP7G1033({
      ledger,exportData:envelope,atUtc:new Date('invalid')
    }),/CLOCK_INVALID/);
  });
  it('is strictly read-only without provider, invoice or ledger mutation',()=>{
    const original=JSON.stringify({ledger,envelope});
    report();
    assert.equal(JSON.stringify({ledger,envelope}),original);
    const s=readFileSync(new URL(
      '../server/ai/vertexBillingExportComparisonP7G1033.ts',import.meta.url),'utf8');
    assert.doesNotMatch(s,/runTransaction|tx\.update\(|tx\.create\(|generateContent|billing\.accounts\.get/);
    assert.doesNotMatch(s,/canSettle:true|canRefund:true|canInvokeVertex:true/);
  });
});
