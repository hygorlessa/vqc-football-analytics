import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {
  preparePaidVertexAdmissionP7G1026,derivePaidVertexStageRequestIdP7G1026
} from '../server/services/paidVertexAdmissionP7G1026';

const fixedDate=new Date('2026-10-26T16:05:00.000Z');
const context={
  ownerId:'SYNTHETIC-OWNER',gameId:'SYNTHETIC-GAME',
  snapId:'SYNTHETIC-SNAP',analysisRunId:'SYNTHETIC-ANALYSIS-RUN',
  agent:'FILM_TAGGER' as const,modelName:'claude-sonnet-5',
  evidenceVersion:1,requestId:'VQC-SYNTHETIC-STABLE-REQUEST-001'
};
const operator={
  VQC_ENVIRONMENT:'staging',GCP_PROJECT_ID:'analise-de-videos-vqc-staging',
  VQC_VERTEX_PAID_ADMISSION:'AUTHORIZED_STAGING_ONLY',
  VQC_VERTEX_PINNED_POLICY_SHA256:'a'.repeat(64),
  VQC_VERTEX_MONTHLY_HARD_CAP_CENTS:'125'
};
const run=(overrides:Record<string,unknown>={})=>preparePaidVertexAdmissionP7G1026({
  context,settings:operator,actualProjectId:'analise-de-videos-vqc-staging',
  now:fixedDate,...overrides
});
describe('P7-G10.26 central paid Vertex fail-closed admission',()=>{
  it('rejects unconfigured, production, non-staging or wrong project runtimes',()=>{
    const invalid=[
      {},{...operator,VQC_VERTEX_PAID_ADMISSION:''},
      {...operator,VQC_ENVIRONMENT:'production'},
      {...operator,GCP_PROJECT_ID:'malicious'}];
    for(const settings of invalid)
      assert.throws(()=>run({settings}),/NOT_AUTHORIZED_FOR_STAGING/);
    assert.throws(()=>run({actualProjectId:'fake'}),/NOT_AUTHORIZED_FOR_STAGING/);
  });
  it('rejects operator pin or hard cap that is absent, stale or unbounded',()=>{
    for(const settings of [
      {...operator,VQC_VERTEX_PINNED_POLICY_SHA256:''},
      {...operator,VQC_VERTEX_PINNED_POLICY_SHA256:'f'},
      {...operator,VQC_VERTEX_MONTHLY_HARD_CAP_CENTS:'0'},
      {...operator,VQC_VERTEX_MONTHLY_HARD_CAP_CENTS:'125.9'},
      {...operator,VQC_VERTEX_MONTHLY_HARD_CAP_CENTS:'9999999999999999'}
    ])assert.throws(()=>run({settings}),/TRUSTED_OPERATOR_POLICY_REQUIRED/);
  });
  it('keeps single-call lock by default and requires explicit trusted staging opt-in',()=>{
    assert.equal(run().allowMultipleHeldReservations,false);
    assert.equal(run({settings:{...operator,
      VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS:'maybe'}}).allowMultipleHeldReservations,false);
    assert.equal(run({settings:{...operator,
      VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS:'AUTHORIZED_STAGING_WITHIN_HARD_CAP'}})
      .allowMultipleHeldReservations,true);
    assert.throws(()=>run({settings:{...operator,
      VQC_ENVIRONMENT:'production',
      VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS:'AUTHORIZED_STAGING_WITHIN_HARD_CAP'}}),
      /NOT_AUTHORIZED_FOR_STAGING/);
  });
  it('requires a canonical stable idempotency and evidence version',()=>{
    for(const c of [
      {...context,requestId:undefined},
      {...context,requestId:'short'},
      {...context,ownerId:''},
      {...context,evidenceVersion:0},
      {...context,snapId:null},
      {...context,analysisRunId:null}
    ])assert.throws(()=>run({context:c}),
      /STABLE_REQUEST_EVIDENCE_REQUIRED|SNAP_RUN_LINEAGE_REQUIRED/);
  });
  it('rejects unreviewed model overrides and unknown agent values',()=>{
    assert.throws(()=>run({context:{...context,modelName:'gemini-2.5-pro'}}),
      /UNAPPROVED_MODEL/);
    assert.throws(()=>run({context:{...context,agent:'UNVERIFIED_AGENT'}}),
      /AGENT_UNAPPROVED/);
  });
  it('builds full fixed-cost ceiling from a staging operator config, not coach rates',()=>{
    const x=run();
    assert.equal(x.request.period,'2026-10');
    assert.equal(x.request.ownerId,context.ownerId);
    assert.equal(x.request.requestId,context.requestId);
    // Claude's input ceiling is real (the adapter refuses anything larger), so it reserves against 300K in / 20K out
    assert.equal(x.request.knownInputCeilingTokens,300_000);
    assert.equal(x.request.knownOutputCeilingTokens,20_000);
    assert.equal(x.maxMonthlyCapCents,125);
    assert.equal(x.policySha256,'a'.repeat(64));
  });
  it('derives a deterministic per-stage per-evidence nonce and blocks missing source',()=>{
    const snap={ownerId:context.ownerId,gameId:context.gameId,snapId:context.snapId};
    const build=(runId:string,version:number,agent:typeof context.agent=context.agent)=>
      derivePaidVertexStageRequestIdP7G1026(snap,runId,version,agent);
    const a=build('RUN-1',1);
    assert.equal(a,build('RUN-1',1));
    assert.match(a!,/^VQC-[a-f0-9]{64}$/);
    assert.notEqual(a,build('RUN-2',1));
    assert.notEqual(a,build('RUN-1',2));
    assert.equal(derivePaidVertexStageRequestIdP7G1026(snap,null,1,'FILM_TAGGER'),undefined);
  });
  it('routes all seven generateContent sites through the protected meter',()=>{
    const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
    const meter=readFileSync(new URL('../server/services/aiUsageMeter.ts',import.meta.url),'utf8');
    assert.equal((ai.match(/models\.generateContent\(/g)||[]).length+(ai.match(/this\.callModel\(client,/g)||[]).length-1,7);
    assert.equal((ai.match(/meteredVertexCall\(/g)||[]).length,7);
    assert.match(meter,/preparePaidVertexAdmissionP7G1026/);
    const executor=readFileSync(new URL('../server/services/vertexReservedExecutorP7G1027.ts',import.meta.url),'utf8');
    assert.match(meter,/reserve:\(\)=>reserveVertexBudgetAtomicP7G1025/);
    assert.match(meter,/executeReservedVertexAttemptP7G1027/);
    assert.match(meter,/freezeUnresolvedVertexChargeP7G1025/);
    assert.match(executor,/const receipt=await input.reserve\(\)/);
    assert.match(executor,/result=await input.invoke\(\)/);
    assert.match(executor,/await input.quarantine\(receipt\)/);
    assert.ok(executor.indexOf('const receipt=await input.reserve()')<
      executor.indexOf('result=await input.invoke()'));
    assert.ok(executor.indexOf('result=await input.invoke()')<
      executor.indexOf('await input.quarantine(receipt)'));
    for(const role of ['FILM_TAGGER','FORMATION_VERIFIER','TACTICAL_ANALYST','QC_VALIDATOR']){
      assert.match(ai,new RegExp(`derivePaidVertexStageRequestIdP7G1026\\(\\s*snap,analysisRunId,evidenceVersion,'${role}'\\)`));
    }
    // Specialist, smoke and frame study lack an authenticated stable ID,
    // intentionally DENIED until separate request lifecycle admission exists.
    assert.doesNotMatch(meter,/setTimeout|retryLoop|while\(/);
  });
  it('never invokes a synthetic provider without operator authorization',async()=>{
    const {meteredVertexCall}=await import('../server/services/aiUsageMeter');
    const old=process.env.VQC_VERTEX_PAID_ADMISSION;
    process.env.VQC_VERTEX_PAID_ADMISSION='';
    let invocationCount=0;
    try{
      await assert.rejects(meteredVertexCall(async()=>{
        invocationCount++;
        return {usageMetadata:{promptTokenCount:1}};
      },context));
      assert.equal(invocationCount,0,
        'provider closure must remain untouched when funds are not approved');
    } finally {
      if(old===undefined)delete process.env.VQC_VERTEX_PAID_ADMISSION;
      else process.env.VQC_VERTEX_PAID_ADMISSION=old;
    }
  });
  it('does not construct a valid paid request with invalid UTC clock',()=>{
    assert.throws(()=>run({now:new Date('invalid')}),/INVALID_UTC_TIME/);
  });
});
