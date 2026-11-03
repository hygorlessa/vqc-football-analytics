import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {prepareVertexReconciliationCaseP7G1029}
  from '../server/ai/vertexReconciliationCaseP7G1029';

const receipt={
  schema:'VQC-P7G10.25-ATOMIC-RESERVATION-01' as const,
  requestSha256:'a'.repeat(64),requestId:'SYNTHETIC-CALL-000001',
  ownerId:'SYNTHETIC-OWNER',agent:'FILM_TAGGER' as const,
  period:'2026-10',projectId:'analise-de-videos-vqc-staging' as const,
  modelName:'gemini-3.1-pro-preview' as const,evidenceVersion:1,
  reservationCents:500,policySha256:'b'.repeat(64),
  status:'RESERVED_PENDING_PROVIDER' as const,chargeUnknown:true,
  reservedAt:'2026-10-23T15:00:00.000Z'
};
const ledger={
  contract:'VQC-P7G10.14-CONSERVATIVE-RESERVATION-01' as const,
  period:'2026-10',projectId:'analise-de-videos-vqc-staging' as const,
  operatorBudgetCapCents:2000,settledCents:100,
  reservedCents:500,unresolvedChargeCount:1,usedRequestSha256:[]
};
const billingClaim={
  claimedSource:'GOOGLE_CLOUD_BILLING_EXPORT' as const,
  projectId:'analise-de-videos-vqc-staging' as const,
  period:'2026-10',currency:'BRL' as const,
  claimedChargeCents:100,exportedStatementSha256:'c'.repeat(64),
  observedAt:'2026-10-25T15:00:00.000Z'
};
const atUtc=new Date('2026-10-26T15:00:00.000Z');
const plan=(overrides:Record<string,unknown>={})=>
  prepareVertexReconciliationCaseP7G1029({
    receipt,ledger,billingClaim,atUtc,...overrides
  });
describe('P7-G10.29 offline billing reconciliation CASE (no settlement)',()=>{
  it('binds an immutable fingerprint but never authorizes a refund or paid call',()=>{
    const a=plan(),b=plan();
    assert.deepEqual(a,b);
    assert.match(a.caseSha256,/^[a-f0-9]{64}$/);
    assert.equal(a.varianceFlag,'CLAIM_WITHIN_RESERVE');
    assert.equal(a.reserveStillHeldCents,500);
    assert.equal(a.state,'UNVERIFIED_EXTERNAL_CLAIM');
    assert.equal(a.canRefund,false);assert.equal(a.canSettle,false);
    assert.equal(a.canInvokeVertex,false);
    assert.equal(plan({billingClaim:{...billingClaim,
      exportedStatementSha256:'d'.repeat(64)}}).caseSha256===a.caseSha256,false);
  });
  it('does not treat a zero-charge claim as proof to release the hold',()=>{
    const x=plan({billingClaim:{...billingClaim,claimedChargeCents:0}});
    assert.equal(x.claimedChargeCents,0);
    assert.equal(x.reserveStillHeldCents,500);
    assert.equal(x.canRefund,false);assert.equal(x.canSettle,false);
  });
  it('flags over-reservation claims and unitemized billing evidence',()=>{
    assert.equal(plan({billingClaim:{...billingClaim,
      claimedChargeCents:501}}).varianceFlag,'CLAIM_EXCEEDS_RESERVE');
    assert.equal(plan({billingClaim:{...billingClaim,
      claimedChargeCents:null}}).varianceFlag,'CLAIM_NOT_ITEMIZED');
  });
  it('requires already-quarantined liability and coherent monetary ledger',()=>{
    for(const inputs of [
      {receipt:{...receipt,chargeUnknown:false}},
      {ledger:{...ledger,unresolvedChargeCount:0}}
    ])assert.throws(()=>plan(inputs),/CHARGE_NOT_QUARANTINED/);
    for(const inputs of [
      {ledger:{...ledger,reservedCents:499}},
      {ledger:{...ledger,settledCents:2000}}
    ])assert.throws(()=>plan(inputs),/LEDGER_INCONSISTENT/);
  });
  it('rejects wrong project, period, forged invoice hash or changed schema',()=>{
    assert.throws(()=>plan({billingClaim:{...billingClaim,period:'2026-09'}}),
      /PROJECT_PERIOD_MISMATCH/);
    for(const inputs of [
      {receipt:{...receipt,ownerId:''}},
      {billingClaim:{...billingClaim,exportedStatementSha256:'invalid'}},
      {billingClaim:{...billingClaim,currency:'USD'}},
      {billingClaim:{...billingClaim,claimedChargeCents:-1}},
      {billingClaim:{...billingClaim,verifiedByOperator:'self-approval'}},
      {ledger:{...ledger,unresolvedChargeCount:-1}}
    ])assert.throws(()=>plan(inputs),/INPUT_INVALID/);
  });
  it('rejects claimed billing evidence that predates the reservation',()=>{
    assert.throws(()=>plan({billingClaim:{...billingClaim,
      observedAt:'2026-10-22T15:00:00.000Z'}}),
    /EVIDENCE_CLOCK_INVALID/);
    assert.throws(()=>plan({billingClaim:{...billingClaim,
      observedAt:'2026-10-27T15:00:00.000Z'}}),
    /EVIDENCE_CLOCK_INVALID/);
    assert.throws(()=>plan({atUtc:new Date('invalid')}),/CLOCK_INVALID/);
  });
  it('is pure with no Firestore write, invoices fetch or paid model invocation',()=>{
    const old=JSON.stringify({receipt,ledger,billingClaim});
    plan();
    assert.equal(JSON.stringify({receipt,ledger,billingClaim}),old);
    const source=readFileSync(new URL(
      '../server/ai/vertexReconciliationCaseP7G1029.ts',import.meta.url),'utf8');
    assert.doesNotMatch(source,/runTransaction|tx\.update\(|tx\.set\(|tx\.create\(|generateContent/);
  });
});
