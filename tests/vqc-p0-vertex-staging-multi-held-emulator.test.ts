/**
 * Explicitly local Firestore Emulator: no GCP credentials or Gemini calls.
 * Tests that operator-approved multiple held reservations NEVER exceed the
 * pinned monthly cap, even when two workers race.
 */
import assert from 'node:assert/strict';
import {test} from 'node:test';

const RUN=process.env.VQC_RUN_P7G106_EMULATOR_E2E==='1' &&
  !!process.env.FIRESTORE_EMULATOR_HOST;

test('P0: simultaneous operator-authorized staging holds remain within global hard cap',
  {skip:!RUN,timeout:120000},async()=>{
    assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',
      /^(127\.0\.0\.1|localhost):\d{4,5}$/);
    assert.ok(!process.env.GOOGLE_APPLICATION_CREDENTIALS);
    assert.ok(!process.env.GCP_SERVICE_ACCOUNT_KEY);
    const [{Firestore},{
      reserveVertexBudgetAtomicP7G1025,freezeUnresolvedVertexChargeP7G1025,
      pinnedVertexPolicyDigestP7G1025
    },{conservativeVertexLiabilityCentsP7G1014}]=await Promise.all([
      import('@google-cloud/firestore'),
      import('../server/ai/vertexAtomicReservationP7G1025'),
      import('../server/ai/vertexMoneyPreflightP7G1014')
    ]);
    const db=new Firestore({projectId:'demo-vqc-p0-parallel-held'});
    const period=new Date().toISOString().slice(0,7);
    const policy={
      contract:'VQC-P7G10.14-CONSERVATIVE-RESERVATION-01' as const,
      operatorApproved:true as const,environment:'staging' as const,
      projectId:'analise-de-videos-vqc-staging' as const,
      modelName:'gemini-3.1-pro-preview' as const,
      pricingReferenceId:'SYNTHETIC-EMULATOR-ONLY',
      maxInputCentsPerMillion:1000,maxOutputCentsPerMillion:1000,
      maxChargedInputTokens:1000,maxChargedOutputTokens:1000,
      safetyBufferBps:500
    };
    const cost=conservativeVertexLiabilityCentsP7G1014(policy);
    const cap=2*cost;
    const digest=pinnedVertexPolicyDigestP7G1025(policy);
    const ledger=db.collection('vertexBudgetLedgers')
      .doc('analise-de-videos-vqc-staging_'+period);
    try{
      await db.collection('vertexBudgetPolicies')
        .doc('staging-gemini-3.1-pro-preview').set(policy);
      await ledger.set({
        contract:policy.contract,projectId:policy.projectId,period,
        operatorBudgetCapCents:cap,settledCents:0,reservedCents:0,
        unresolvedChargeCount:0,usedRequestSha256:[]
      });
      const reserve=(id:string,allowMultipleHeldReservations=true)=>
        reserveVertexBudgetAtomicP7G1025({
          db,request:{
            contract:policy.contract,projectId:policy.projectId,period,
            ownerId:'SYNTHETIC-OWNER',evidenceVersion:1,
            modelName:policy.modelName,agent:'SCOUT' as const,
            knownInputCeilingTokens:1000,knownOutputCeilingTokens:1000,
            requestId:id
          },
          expectedPolicySha256:digest,maxMonthlyCapCents:cap,
          allowMultipleHeldReservations
        });
      const both=await Promise.allSettled([
        reserve('P0-PARALLEL-ONE'),reserve('P0-PARALLEL-TWO')
      ]);
      assert.equal(both.filter(x=>x.status==='fulfilled').length,2,
        'atomic Firestore ledger must permit two distinct fully funded holds');
      const receipts=both.flatMap(x=>x.status==='fulfilled'?[x.value]:[]);
      const l=(await ledger.get()).data()!;
      assert.equal(l.reservedCents,cap);
      assert.equal(l.settledCents,0);
      assert.equal((await db.collection('vertexBudgetReservations').get()).size,2);
      await assert.rejects(reserve('P0-PARALLEL-THIRD'),/BUDGET_EXHAUSTED|HARD_CAP_EXHAUSTED/);
      // The preflight hard-cap check can reject before the transaction's
      // replay lookup; either denial is valid and neither can bill twice.
      await assert.rejects(reserve('P0-PARALLEL-ONE'),
        /REPLAY|DUPLICATE|BUDGET_EXHAUSTED|HARD_CAP_EXHAUSTED/);
      assert.equal((await db.collection('vertexBudgetReservations').get()).size,2);
      await freezeUnresolvedVertexChargeP7G1025({db,reservation:receipts[0]});
      assert.equal((await ledger.get()).data()?.unresolvedChargeCount,1);
      assert.equal((await ledger.get()).data()?.reservedCents,cap);
      await assert.rejects(reserve('P0-PARALLEL-THIRD'),/BUDGET_EXHAUSTED|HARD_CAP_EXHAUSTED/);
      await assert.rejects(reserve('P0-DEFAULT-BLOCKED',false),
        /UNKNOWN_CHARGE_REQUIRES_RECONCILIATION/);
    }finally{
      await db.terminate();
    }
  });
