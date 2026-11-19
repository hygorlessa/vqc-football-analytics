import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {ThinkingLevel} from '@google/genai';
import {
 buildVertexExecutionProfileP7G1013,
 VQC_VERTEX_PROFILE_VERSION
} from '../server/ai/vertexExecutionProfileP7G1013';
import type {AiCostAgent} from '../server/analytics/costIntelligence';

const ALL_AGENTS:AiCostAgent[]=[
 'FILM_TAGGER','FORMATION_VERIFIER','FORMATION_TIEBREAK','TACTICAL_ANALYST','QC_VALIDATOR',
 'SCOUT','SPECIAL_TEAMS','MODEL_SMOKE_TEST','SINGLE_FRAME_BENCHMARK'
];

describe('P7-G10.13 Vertex multimodal model execution profiles',()=>{
 it('provides finite explicit output bounds for every VQC paid agent',()=>{
   for(const agent of ALL_AGENTS){
     const profile=buildVertexExecutionProfileP7G1013('gemini-3.1-pro-preview',agent);
     assert.ok(profile.maxOutputTokens>=128);
     assert.ok(profile.maxOutputTokens<=65536);
     assert.ok(Number.isSafeInteger(profile.maxOutputTokens));
   }
   assert.match(VQC_VERTEX_PROFILE_VERSION,/^VQC-P7-G10\.13-/);
 });
 it('assigns deep reasoning to tactical decisions, conservative level to smoke only',()=>{
   for(const agent of ALL_AGENTS){
     const p=buildVertexExecutionProfileP7G1013('gemini-3.1-pro-preview',agent);
     assert.equal(p.thinkingConfig?.thinkingLevel,
       agent==='MODEL_SMOKE_TEST'?ThinkingLevel.LOW:ThinkingLevel.HIGH,agent);
   }
 });
 it('never passes newer thinkingLevel to Gemini 2.5',()=>{
   for(const agent of ALL_AGENTS){
     const p=buildVertexExecutionProfileP7G1013('gemini-2.5-pro',agent);
     assert.equal(p.thinkingConfig,undefined,agent);
   }
 });
 it('allocates more output to technical tagging and tactical reasoning',()=>{
   const model='gemini-3.1-pro-preview';
   const p=(agent:AiCostAgent)=>buildVertexExecutionProfileP7G1013(model,agent).maxOutputTokens;
   assert.ok(p('FILM_TAGGER')>p('MODEL_SMOKE_TEST'));
   assert.ok(p('TACTICAL_ANALYST')>=p('QC_VALIDATOR'));
   assert.ok(p('FORMATION_VERIFIER')>p('SINGLE_FRAME_BENCHMARK'));
 });
 it('runs Gemini 4 at a low thinking level with a larger output ceiling',()=>{
   for(const agent of ALL_AGENTS){
     const p=buildVertexExecutionProfileP7G1013('gemini-4-carbon',agent);
     assert.equal(p.thinkingConfig?.thinkingLevel,ThinkingLevel.LOW,agent);
     assert.ok(p.maxOutputTokens>=128,agent);
   }
   const cap=(agent:AiCostAgent)=>buildVertexExecutionProfileP7G1013('gemini-4-carbon',agent).maxOutputTokens;
   // the first Carbon Film Tagger call used all 16384 tokens and answered nothing
   assert.ok(cap('FILM_TAGGER')>16384);
   assert.ok(cap('FORMATION_VERIFIER')>=16384&&cap('QC_VALIDATOR')>=16384&&cap('TACTICAL_ANALYST')>=16384);
 });
 it('rejects malformed or alternate provider model identifiers',()=>{
   for(const value of ['', 'models/gemini-3.1-pro-preview',
     'javascript:evil','gemini-3.1-pro-preview;injection',
     ' gemini-3.1-pro-preview ']){
     assert.throws(()=>buildVertexExecutionProfileP7G1013(value,'FILM_TAGGER'),
       /MODEL_OR_AGENT_NOT_ALLOWED/,value);
   }
 });
 it('rejects unknown agent instead of allowing unbounded output',()=>{
   assert.throws(()=>buildVertexExecutionProfileP7G1013('gemini-3.1-pro-preview',
     'UNBOUNDED' as AiCostAgent),/MODEL_OR_AGENT_NOT_ALLOWED/);
 });
 it('every direct generateContent has a paired versioned profile and cost meter',()=>{
   const source=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
   const generators=source.match(/\.models\.generateContent\(/g)||[];
   const meters=source.match(/meteredVertexCall\(/g)||[];
   const profiles=source.match(/buildVertexExecutionProfileP7G1013\(/g)||[];
   // the four agents reach the provider through one dispatcher (this.callModel), which holds a single generateContent
   const sites=generators.length+(source.match(/this\.callModel\(client,/g)||[]).length-1;
   assert.equal(sites,8); // the four agents, the formation tie-break read and three others
   assert.equal(meters.length,sites);
   assert.equal(profiles.length,sites);
   for(const agent of ALL_AGENTS){
     // SCOUT / SPECIAL_TEAMS are selected dynamically by the shared specialist.
     if(agent==='SPECIAL_TEAMS')continue;
     assert.ok(source.includes(agent)||agent==='SCOUT',agent);
   }
 });
 it('keeps existing tiny smoke-output ceiling and image-only benchmark guard',()=>{
   const source=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
   assert.match(source,/maxOutputTokens:MAX_FLAGSHIP_SMOKE_OUTPUT_TOKENS/);
   assert.match(source,/runSingleFrameVision/);
   assert.match(source,/buildVertexExecutionProfileP7G1013\(params\.modelName,'SINGLE_FRAME_BENCHMARK'\)/);
 });
});
