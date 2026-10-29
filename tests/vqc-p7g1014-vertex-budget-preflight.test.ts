import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {
 planVertexMoneyReservationP7G1014,conservativeVertexLiabilityCentsP7G1014,
 type VertexMoneyPolicyP7G1014,type VertexMoneyLedgerP7G1014,
 type VertexMoneyRequestP7G1014
} from '../server/ai/vertexMoneyPreflightP7G1014';

const c='VQC-P7G10.14-CONSERVATIVE-RESERVATION-01' as const;
function synthetic(){
 const policy:VertexMoneyPolicyP7G1014={
  contract:c,operatorApproved:true,environment:'staging',
  projectId:'analise-de-videos-vqc-staging',
  modelName:'gemini-3.1-pro-preview',pricingReferenceId:'SYNTHETIC-NEVER-INVOICE',
  maxInputCentsPerMillion:2000,maxOutputCentsPerMillion:9000,
  maxChargedInputTokens:1_048_576,maxChargedOutputTokens:65_536,
  safetyBufferBps:2000
 };
 const ledger:VertexMoneyLedgerP7G1014={
  contract:c,period:'2026-10',projectId:'analise-de-videos-vqc-staging',
  operatorBudgetCapCents:5000,settledCents:0,reservedCents:0,
  unresolvedChargeCount:0,usedRequestSha256:[]
 };
 const request:VertexMoneyRequestP7G1014={
  contract:c,period:'2026-10',projectId:'analise-de-videos-vqc-staging',
  ownerId:'SYNTHETIC-COACH',requestId:'SYNTHETIC-01-EVIDENCE-TEST',
  evidenceVersion:1,modelName:'gemini-3.1-pro-preview',agent:'FILM_TAGGER',
  knownInputCeilingTokens:1,knownOutputCeilingTokens:1
 };
 const plan=()=>planVertexMoneyReservationP7G1014({policy,ledger,request});
 return {policy,ledger,request,plan};
}
describe('P7-G10.14 read-only conservative paid Vertex preflight',()=>{
 it('only proposes a reservation; does not spend, authorize or persist it',()=>{
   const x=synthetic(),v=x.plan();
   assert.equal(v.status,'PENDING_ATOMIC_SERVER_RESERVATION');
   assert.match(v.requestSha256!,/^[a-f0-9]{64}$/);
   assert.equal(v.reservationCents,conservativeVertexLiabilityCentsP7G1014(x.policy));
   assert.ok(!('approvedAt' in v));
   assert.ok(!('providerToken' in v));
 });
 it('reserves worst-case model input+thinking output, never self-claimed one token',()=>{
   const x=synthetic();
   const before=x.plan().reservationCents;
   x.request.knownInputCeilingTokens=1_048_576;
   x.request.knownOutputCeilingTokens=65_536;
   assert.equal(x.plan().reservationCents,before);
   assert.ok(before!>=3000);
 });
 it('fails closed when global remaining funds cannot cover a single reserved call',()=>{
   const x=synthetic(),r=x.plan().reservationCents!;
   x.ledger.operatorBudgetCapCents=r-1;
   assert.equal(x.plan().code,'GLOBAL_OPERATOR_BUDGET_EXHAUSTED');
 });
 it('counts pending reservations and settled spending together',()=>{
   const x=synthetic(),r=x.plan().reservationCents!;
   x.ledger.operatorBudgetCapCents=r+5;
   x.ledger.reservedCents=4;x.ledger.settledCents=2;
   assert.equal(x.plan().code,'GLOBAL_OPERATOR_BUDGET_EXHAUSTED');
 });
 it('blocks any unknown charge until independent billing reconciliation',()=>{
   const x=synthetic();x.ledger.unresolvedChargeCount=1;
   assert.equal(x.plan().code,'UNKNOWN_CHARGE_REQUIRES_RECONCILIATION');
 });
 it('opt-in staging mode allows additional fully held liabilities only below hard cap',()=>{
   const x=synthetic(),r=x.plan().reservationCents!;
   x.ledger.operatorBudgetCapCents=r*3;
   x.ledger.reservedCents=r;
   x.ledger.unresolvedChargeCount=1;
   assert.equal(x.plan().code,'UNKNOWN_CHARGE_REQUIRES_RECONCILIATION');
   const operatorApproved=()=>planVertexMoneyReservationP7G1014({
     policy:x.policy,ledger:x.ledger,request:x.request,
     allowMultipleHeldReservations:true
   });
   assert.equal(operatorApproved().status,'PENDING_ATOMIC_SERVER_RESERVATION');
   assert.equal(operatorApproved().reservationCents,r);
   x.ledger.operatorBudgetCapCents=r*2-1;
   assert.equal(operatorApproved().code,'GLOBAL_OPERATOR_BUDGET_EXHAUSTED');
   assert.equal(x.ledger.reservedCents,r,
     'no unknown charge may be automatically refunded');
 });
 it('rejects replayed request identifiers regardless of remaining funds',()=>{
   const x=synthetic(),first=x.plan();
   x.ledger.usedRequestSha256.push(first.requestSha256!);
   assert.equal(x.plan().code,'DUPLICATE_PAID_REQUEST_REQUIRES_EXISTING_RECEIPT');
 });
 it('rejects corrupted replay ledger instead of silently ignoring duplicates',()=>{
   const x=synthetic(),hash='a'.repeat(64);
   x.ledger.usedRequestSha256=[hash,hash];
   assert.equal(x.plan().code,'CORRUPTED_MONEY_NONCE_LEDGER');
 });
 it('requires exact period/project/model identity',()=>{
   const x=synthetic();x.request.period='2026-11';
   assert.equal(x.plan().code,'MONEY_PROJECT_PERIOD_MODEL_MISMATCH');
 });
 it('rejects user attempts to raise trusted output limits',()=>{
   const x=synthetic();x.policy.maxChargedOutputTokens=1024;
   x.request.knownOutputCeilingTokens=1025;
   assert.equal(x.plan().code,'REQUEST_EXCEEDS_TRUSTED_TOKEN_ENVELOPE');
 });
 it('does not accept a fabricated or empty operator price sheet',()=>{
   const x=synthetic();x.policy.maxOutputCentsPerMillion=0;
   assert.equal(x.plan().status,'REJECTED');
   x.policy.maxOutputCentsPerMillion=9000;
   x.policy.operatorApproved=false as true;
   assert.equal(x.plan().status,'REJECTED');
 });
 it('rejects production config, injected project and alternate models',()=>{
   const x=synthetic();
   for(const altered of [
     {...x.policy,environment:'production'},
     {...x.policy,projectId:'fake-project'},
     {...x.policy,modelName:'gemini-unknown'}
   ])assert.equal(planVertexMoneyReservationP7G1014({
     policy:altered,ledger:x.ledger,request:x.request
   }).status,'REJECTED');
 });
 it('uses exact integer-ceiling arithmetic with configurable buffer',()=>{
   const x=synthetic(),a=conservativeVertexLiabilityCentsP7G1014(x.policy);
   x.policy.safetyBufferBps=0;
   const b=conservativeVertexLiabilityCentsP7G1014(x.policy);
   assert.ok(a>b);
   assert.equal(b,Math.ceil((1048576*2000+65536*9000)/1e6));
 });
 it('keeps all inputs unchanged and never creates a Firestore record',()=>{
   const x=synthetic(),snapshot=JSON.stringify(x);
   const v=x.plan();assert.equal(v.status,'PENDING_ATOMIC_SERVER_RESERVATION');
   assert.equal(JSON.stringify(x),snapshot);
 });
});
