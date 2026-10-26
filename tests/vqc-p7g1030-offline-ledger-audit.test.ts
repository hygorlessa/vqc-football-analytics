import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {auditVertexLedgerPagesP7G1030}
  from '../server/ai/vertexLedgerAuditP7G1030';

const ledger={
  contract:'VQC-P7G10.14-CONSERVATIVE-RESERVATION-01' as const,
  period:'2026-10',projectId:'analise-de-videos-vqc-staging' as const,
  operatorBudgetCapCents:200,settledCents:0,
  reservedCents:100,unresolvedChargeCount:1,usedRequestSha256:[]
};
const a='1'.repeat(64),b='2'.repeat(64);
const p1={
  contract:'VQC-P7G10.28-READ-ONLY-ORPHAN-PAGE-01' as const,
  period:'2026-10',fromCursor:null,scannedCount:1,
  hasMore:false,nextCursor:null,staleCandidates:[],
  quarantinedSeen:1,unsettledSeen:1,pageUnreconciledCents:100
};
const audit=(pages:readonly unknown[],otherLedger:unknown=ledger)=>
  auditVertexLedgerPagesP7G1030({pages,ledger:otherLedger});

describe('P7-G10.30 advisory-only ledger/receipt page audit',()=>{
  it('reports complete matching amount ONLY as diagnostic, never financial approval',()=>{
    const x=audit([p1]);
    assert.equal(x.state,'COMPLETE_MATCH_DIAGNOSTIC_ONLY');
    assert.equal(x.pageReportedUnreconciledCents,100);
    assert.equal(x.ledgerReservedCents,100);
    assert.equal(x.canSettle,false);assert.equal(x.canRefund,false);
    assert.equal(x.canInvokeVertex,false);
  });
  it('reports mismatches without attempting to repair or refund',()=>{
    const x=audit([{...p1,pageUnreconciledCents:99}]);
    assert.equal(x.state,'COMPLETE_LEDGER_MISMATCH');
    assert.equal(x.canRefund,false);
  });
  it('reports incomplete cursor pages rather than claiming coverage',()=>{
    const x=audit([{...p1,hasMore:true,nextCursor:a}]);
    assert.equal(x.state,'SCAN_INCOMPLETE');
    assert.equal(x.canSettle,false);
  });
  it('validates a two-page cursor chain with one quarantined and one pending hold',()=>{
    const first={...p1,hasMore:true,nextCursor:a,
      pageUnreconciledCents:40,quarantinedSeen:0,
      staleCandidates:[{requestSha256:a,period:'2026-10',
        reservedAt:'2026-10-20T11:00:00.000Z',heldCents:40,
        ageMilliseconds:1000000}]};
    const second={...p1,fromCursor:a,scannedCount:1,
      pageUnreconciledCents:60};
    assert.equal(audit([first,second]).state,'COMPLETE_MATCH_DIAGNOSTIC_ONLY');
    assert.throws(()=>audit([first,{...second,fromCursor:b}]),
      /CURSOR_CHAIN_BROKEN/);
  });
  it('rejects missing pages, invalid tokens, false endpoints and inflated counters',()=>{
    assert.throws(()=>audit([]),/INPUT_INVALID/);
    for(const pages of [
      [{...p1,fromCursor:a}],
      [{...p1,nextCursor:a}],
      [{...p1,scannedCount:51}],
      [{...p1,quarantinedSeen:2}],
      [{...p1,unsettledSeen:2}],
      [{...p1,period:'2026-09'}],
      [{...p1,pageUnreconciledCents:-1}],
      [{...p1,hasMore:true,nextCursor:b,scannedCount:0}]
    ])assert.throws(()=>audit(pages),/VQC_LEDGER_AUDIT_/);
  });
  it('is a read-only diagnostic with no settlement route or provider call',()=>{
    const source=readFileSync(new URL('../server/ai/vertexLedgerAuditP7G1030.ts',import.meta.url),'utf8');
    assert.doesNotMatch(source,/runTransaction|tx\.update\(|tx\.set\(|tx\.create\(|generateContent/);
    assert.doesNotMatch(source,/canSettle:true|canRefund:true|canInvokeVertex:true/);
  });
});
