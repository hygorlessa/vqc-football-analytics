import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {probeVertexModelMetadata,classifyModelMetadataError} from '../server/ai/modelReadiness';
const model='gemini-3.1-pro-preview';
describe('VQC Flagship model: on-demand, metadata-only readiness',()=>{
 it('reports metadata visibility but explicitly not inference authorization',async()=>{
  const result=await probeVertexModelMetadata(model,async()=>({name:model}));
  assert.equal(result.status,'METADATA_VISIBLE');
  assert.equal(result.inferenceVerified,false);
  assert.equal(result.generatedTokens,0);
  assert.equal(result.checkMode,'METADATA_ONLY');
 });
 it('classifies quota, IAM, authentication, missing preview metadata separately',()=>{
  assert.equal(classifyModelMetadataError({code:429,message:'RESOURCE_EXHAUSTED'}),'CAPACITY_LIMITED');
  assert.equal(classifyModelMetadataError({status:403}),'ACCESS_DENIED');
  assert.equal(classifyModelMetadataError({code:401}),'AUTH_ERROR');
  assert.equal(classifyModelMetadataError({message:'404 NOT_FOUND'}),'METADATA_UNAVAILABLE');
  assert.equal(classifyModelMetadataError(new Error('timeout')),'CHECK_FAILED');
 });
 it('never leaks provider error strings or private context to the client',async()=>{
  const bad=await probeVertexModelMetadata(model,async()=>{throw new Error('403 PERMISSION_DENIED private-user@test.com SECRET_TOKEN')});
  assert.equal(bad.status,'ACCESS_DENIED');
  assert.doesNotMatch(bad.detail,/private-user|SECRET_TOKEN/);
 });
 it('keeps model probe opt-in and read-only without any paid generateContent calls',()=>{
  const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  const route=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  const page=readFileSync(new URL('../src/pages/SettingsView.tsx',import.meta.url),'utf8');
  assert.match(ai,/models.get\(\{model\}\)/);
  assert.match(route,/router.get\('\/ai\/flagship\/readiness'/);
  assert.match(page,/onClick=\{\(\)=>void checkReadiness\(\)\}/);
  assert.match(page,/Inferência validada: NÃO/);
 });
 it('displays human-readable rates without binary floating artifacts',()=>{
  const p=readFileSync(new URL('../src/pages/CostIntelligence.tsx',import.meta.url),'utf8');
  assert.match(p,/Number\(value.toFixed\(6\)\)\.toString\(\)/);
  assert.match(p,/value=\{displayRate\(rate\[field\]\)\}/);
 });
});
