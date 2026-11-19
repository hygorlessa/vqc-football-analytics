import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {
  deriveWindowedPaidVertexRequestIdP0,
  fingerprintPaidVertexSourceP0
} from '../server/services/paidVertexRequestIdentityP0';

const ownerId='SYNTHETIC-OWNER';
const modelName='gemini-4-hydrogen';
const sourceSha256=fingerprintPaidVertexSourceP0({
  game:'synthetic-game',snap:'synthetic-snap',evidenceVersion:3
});
const id=(atUtc:Date,source=sourceSha256,agent:'SCOUT'|'SINGLE_FRAME_BENCHMARK'='SCOUT')=>
  deriveWindowedPaidVertexRequestIdP0({
    ownerId,modelName,sourceSha256:source,agent,atUtc
  });

describe('P0 paid Vertex request lineage, no live billing',()=>{
  it('reuses the same nonce across processes for a replay in one window',()=>{
    const date=new Date('2026-10-29T16:02:10.000Z');
    assert.equal(id(date),id(new Date('2026-10-29T16:08:59.000Z')));
    assert.match(id(date),/^VQC-[0-9a-f]{64}$/);
    assert.notEqual(id(date),id(new Date('2026-10-29T16:10:00.000Z')));
  });
  it('binds the nonce to owner, agent, model and source fingerprint',()=>{
    const date=new Date('2026-10-29T16:05:00.000Z');
    assert.notEqual(id(date),id(date,sourceSha256,'SINGLE_FRAME_BENCHMARK'));
    assert.notEqual(id(date),id(date,fingerprintPaidVertexSourceP0({
      game:'synthetic-game',snap:'synthetic-snap',evidenceVersion:4
    })));
    assert.notEqual(id(date),deriveWindowedPaidVertexRequestIdP0({
      ownerId:'OTHER-COACH',agent:'SCOUT',modelName,
      sourceSha256,atUtc:date
    }));
  });
  it('fails closed with invalid model, source fingerprint, source or clock',()=>{
    const date=new Date('2026-10-29T16:05:00.000Z');
    assert.throws(()=>deriveWindowedPaidVertexRequestIdP0({
      ownerId,agent:'SCOUT',modelName:'gemini-2.5-pro',
      sourceSha256,atUtc:date
    }),/IDENTITY_INVALID/);
    assert.throws(()=>id(date,'not-a-hash'),/IDENTITY_INVALID/);
    assert.throws(()=>id(new Date('invalid')),/IDENTITY_INVALID/);
    assert.throws(()=>fingerprintPaidVertexSourceP0(undefined),/FINGERPRINT_INVALID/);
  });
  it('connects all three formerly denied workflows to the protected central meter',()=>{
    const src=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
    const api=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
    const meter=readFileSync(new URL('../server/services/aiUsageMeter.ts',import.meta.url),'utf8');
    assert.equal((src.match(/models\.generateContent\(/g)||[]).length+(src.match(/this\.callModel\(client,/g)||[]).length-1,8);
    assert.equal((src.match(/meteredVertexCall\(/g)||[]).length,8);
    assert.match(src,/agent:'MODEL_SMOKE_TEST',modelName:model,evidenceVersion:1,requestId/);
    assert.match(src,/agent:'SINGLE_FRAME_BENCHMARK',[\s\S]{0,160}requestId:params\.requestId,media:/);
    assert.match(src,/sourceSha256:fingerprintPaidVertexSourceP0\(\{[\s\S]*?brief:validatedBrief/);
    assert.match(src,/agent,modelName:model,evidenceVersion:1,requestId/);
    assert.match(api,/typeof snap\.evidenceVersion!=='number'/);
    assert.match(api,/sourceSha256:fingerprintPaidVertexSourceP0\(\{[\s\S]*?referenceId:eligible\.reference\.referenceId/);
    assert.match(meter,/'SINGLE_FRAME_BENCHMARK'\]\.includes\(ctx\.agent\)/);
    assert.match(meter,/reserve:\(\)=>reserveVertexBudgetAtomicP7G1025/);
    assert.match(meter,/freezeUnresolvedVertexChargeP7G1025/);
  });
});
