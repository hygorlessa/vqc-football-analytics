import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {isVertexQuotaExhaustion,asVertexInvocationError} from '../server/errors/vertexQuotaHandling';
import {VertexQuotaExhaustedError,VertexAIError} from '../server/errors/vqcErrors';
describe('VQC v7.3 Vertex 429 capacity failures — zero automatic retries',()=>{
 it('recognizes screenshot 429 nested JSON / resource exhausted',()=>{
  const err={message:'{"error":{"code":429,"message":"TPM quota exhausted. No spare capacity","status":"RESOURCE_EXHAUSTED"}}'};
  assert.equal(isVertexQuotaExhaustion(err),true);
  const wrapped=asVertexInvocationError(err,'FORMATION_VERIFIER','gemini-2.5-pro','S001');
  assert.ok(wrapped instanceof VertexQuotaExhaustedError);
  assert.equal(wrapped.errorCode,'VERTEX_QUOTA_EXHAUSTED');
  assert.equal(wrapped.httpStatus,429);
  assert.equal(wrapped.context?.modelName,'gemini-2.5-pro');
  assert.doesNotMatch(wrapped.message,/No spare capacity/);
 });
 it('accepts SDK status number and nested code',()=>{
  assert.equal(isVertexQuotaExhaustion({status:429}),true);
  assert.equal(isVertexQuotaExhaustion({error:{code:429}}),true);
  assert.equal(isVertexQuotaExhaustion({status:'RESOURCE_EXHAUSTED'}),true);
 });
 it('does not misclassify invalid prompts or authentication as quota',()=>{
  for(const e of [{status:400,message:'invalid argument'},
    {status:401,message:'unauthenticated'},{code:403,message:'Forbidden'},
    {message:'malformed JSON output'}]){
   assert.equal(isVertexQuotaExhaustion(e),false);
  }
  assert.ok(asVertexInvocationError({status:400,message:'bad'},'FILM_TAGGER','model','S001') instanceof VertexAIError);
 });
 it('maps all four visual agents and full/resume route responses',()=>{
  const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  for(const name of ['FORMATION_VERIFIER','FILM_TAGGER','TACTICAL_ANALYST','QC_VALIDATOR'])
    assert.match(ai,new RegExp("asVertexInvocationError\\(apiErr,'"+name+"'"));
  const routes=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  assert.match(routes,/sendAIError\(res,err,'Full VQC pipeline execution failed'\)/);
  assert.match(routes,/sendAIError\(res,err,'Failed to resume snap audit'\)/);
 });
 it('never activates automatic model switching or repeated paid requests',()=>{
  const source=readFileSync(new URL('../server/errors/vertexQuotaHandling.ts',import.meta.url),'utf8');
  assert.doesNotMatch(source,/generateContent\(/);
  assert.doesNotMatch(source,/setTimeout\(/);
  const room=readFileSync(new URL('../src/pages/FilmRoom.tsx',import.meta.url),'utf8');
  assert.match(room,/Limite temporário do Vertex AI/);
  assert.match(room,/Resume \(\{firstMissingStage\}\)/);
 });
 it('retains incomplete evidence stage when quota prevents verifier completion',()=>{
  const s=readFileSync(new URL('../server/services/auditVerificationService.ts',import.meta.url),'utf8');
  assert.match(s,/VERTEX_QUOTA_EXHAUSTED/);
  assert.match(s,/AI_PENDING/);
  assert.match(s,/firstMissingStage: currentStage/);
 });
});
