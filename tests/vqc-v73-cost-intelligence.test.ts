import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {buildAiCostReport,parseVertexUsage,CostSettingsSchema,DEFAULT_COST_SETTINGS,VQC_STARTER_FINANCIAL_PROFILE,type AiUsageEvent} from '../server/analytics/costIntelligence';
import { VQC_FLAGSHIP_MODEL,VQC_MODEL_PRICING_BRLS,VQC_USD_BRL_INDICATIVE_RATE } from '../server/config/flagshipModelPricing';
import {GeminiAIService,samplingFor} from '../server/ai/geminiClient';
const event=(partial:Partial<AiUsageEvent>={}):AiUsageEvent=>({
 eventId:'COST-1',ownerId:'coach-1',gameId:'BAYLOR',snapId:'S001',analysisRunId:'RUN-1',
 agent:'FORMATION_VERIFIER',modelName:'gemini-2.5-pro',status:'RESPONDED',
 occurredAt:'2026-10-12T18:00:00.000Z',latencyMs:1000,
 inputTokens:100000,outputTokens:20000,totalTokens:120000,usageSource:'VERTEX_USAGE_METADATA',...partial
});
const settings={...DEFAULT_COST_SETTINGS,rates:[{modelName:'gemini-2.5-pro',inputBrlPerMillion:12,outputBrlPerMillion:48}]};
describe('VQC 7.3 Cost & Token Intelligence — no external billing assumptions',()=>{
 it('counts only measured tokens and computes explicitly configured BRL model prices',()=>{
  const r=buildAiCostReport([event()],settings,'2026-10');
  assert.equal(r.totalCalls,1);assert.equal(r.inputTokens,100000);
  assert.equal(r.outputTokens,20000);assert.equal(r.knownEstimatedBrl,2.16);
  assert.equal(r.estimatedCostComplete,true);assert.equal(r.quotaRejected,0);
 });
 it('groups usage by game and audit, reporting average only when complete',()=>{
  const r=buildAiCostReport([
    event(),event({eventId:'T2',snapId:'S002',analysisRunId:'RUN-2'})
  ],settings,'2026-10');
  assert.equal(r.gameTotals.length,1);
  assert.equal(r.gameTotals[0].distinctSnaps,2);
  assert.equal(r.gameTotals[0].costPerSnapBrl,2.16);
  assert.equal(r.auditTotals.length,2);
  const partial=buildAiCostReport([
    event(),event({eventId:'T2',status:'QUOTA_REJECTED',inputTokens:null,outputTokens:null})
  ],settings,'2026-10');
  assert.equal(partial.gameTotals[0].costPerSnapBrl,null);
 });
 it('does not pretend missing pricing means no cost',()=>{
  const r=buildAiCostReport([event()],DEFAULT_COST_SETTINGS,'2026-10');
  assert.equal(r.knownEstimatedBrl,0);assert.equal(r.unpricedCalls,1);
  assert.equal(r.estimatedCostComplete,false);
 });
 it('records quota exhaustion as unknown usage, never zero billed tokens',()=>{
  const r=buildAiCostReport([event({status:'QUOTA_REJECTED',inputTokens:null,
   outputTokens:null,totalTokens:null,usageSource:'NOT_REPORTED'})],settings,'2026-10');
  assert.equal(r.quotaRejected,1);assert.equal(r.unknownUsageCalls,1);
  assert.equal(r.estimatedCostComplete,false);
 });
 it('does not include other months or round up fractional token cost',()=>{
  const r=buildAiCostReport([event(),event({eventId:'OLD',occurredAt:'2026-09-01T00:00:00Z'})],settings,'2026-10');
  assert.equal(r.totalCalls,1);assert.equal(r.rows.length,1);
 });
 it('shows a budget warning only for known estimated spend, not an automatic payment halt',()=>{
  const r=buildAiCostReport([event()],{...settings,monthlyBudgetBrl:2,alertAtPercent:80},'2026-10');
  assert.equal(r.budgetAlert,true);assert.ok(r.budgetUsePercent!>100);
  assert.match(r.warning,/never blocks/);
 });
 it('parses only Vertex usageMetadata values without estimating missing tokens',()=>{
  const r=parseVertexUsage({promptTokenCount:102.9,candidatesTokenCount:33,totalTokenCount:140});
  assert.equal(r.inputTokens,102);assert.equal(r.outputTokens,33);
  assert.equal(parseVertexUsage({}).usageSource,'NOT_REPORTED');
  assert.equal(parseVertexUsage({promptTokenCount:1}).outputTokens,null);
 });
 it('rejects negative prices, duplicate price books, invalid dates and forged settings',()=>{
  assert.equal(CostSettingsSchema.safeParse({...settings,monthlyBudgetBrl:-1}).success,false);
  assert.equal(CostSettingsSchema.safeParse({...settings,rates:[...settings.rates,...settings.rates]}).success,false);
  assert.equal(CostSettingsSchema.safeParse({...settings,creditsExpiryDate:'today'}).success,false);
  assert.equal(CostSettingsSchema.safeParse({...settings,ownerId:'another-user'}).success,false);
 });
 it('restricts the owner on reads and writes and never stores prompt text in metered events',()=>{
  const repo=readFileSync(new URL('../server/db/firestoreRepository.ts',import.meta.url),'utf8');
  const meter=readFileSync(new URL('../server/services/aiUsageMeter.ts',import.meta.url),'utf8');
  assert.match(repo,/collection\('aiUsageEvents'\)\.where\('ownerId',\s*'==',\s*ownerId\)/);
  assert.match(repo,/collection\('aiCostSettings'\)\.doc\(ownerId\)/);
  assert.match(meter,/status=isVertexQuotaExhaustion/);
  assert.doesNotMatch(meter,/requestPrompt:|frameBytes:|modelResponse:/);
 });
 it('instruments each visual-agent call once, including verifier, without retrying Vertex',()=>{
  const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  assert.equal((ai.match(/response = await meteredVertexCall/g)||[]).length,6); // four film agents + the formation tie-break read + one shared specialist path
  assert.equal((ai.match(/const response = await meteredVertexCall\(\(\) => retryOnVertexQuota\(\(\) => this\.callModel\(client, 'FORMATION_TIEBREAK'/g)||[]).length,1);
  const meter=readFileSync(new URL('../server/services/aiUsageMeter.ts',import.meta.url),'utf8');
  assert.doesNotMatch(meter,/setTimeout|retryLoop|while\(/);
 });
 it('includes Scout and Special Teams paid specialist calls with owner scoping',()=>{
  const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  const routes=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  assert.match(ai,/meteredVertexCall\(\(\) => (retryOnVertexQuota\(\(\) => this\.callModel\(client|client\.models\.generateContent)/);
  assert.match(ai,/agent,modelName:model,evidenceVersion:1,requestId/);
  assert.match(routes,/runEvidenceSpecialist\('SCOUT', brief, ids, uid\)/);
  assert.match(routes,/runEvidenceSpecialist\('SPECIAL_TEAMS', brief, ids, uid\)/);
 });
 it('uses genuine Pro 3.1 preview, preserves explicit model overrides and uses 3.x temperature',()=>{
  assert.equal(VQC_FLAGSHIP_MODEL,'gemini-4-hydrogen');
  assert.equal(GeminiAIService.resolveVertexModel(undefined,'TAGGER'),VQC_FLAGSHIP_MODEL);
  assert.equal(GeminiAIService.resolveVertexModel('gemini-4-hydrogen','QC'),VQC_FLAGSHIP_MODEL);
  assert.equal(GeminiAIService.resolveVertexModel('gemini-2.5-pro','TAGGER'),'gemini-2.5-pro');
  const gemini=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  assert.match(gemini,/VQC_VERTEX_INFERENCE_LOCATION \|\| 'global'/);
  // every paid call takes its sampling settings from the per-family helper
  assert.equal((gemini.match(/\.\.\.samplingFor\(/g)||[]).length,8);
  assert.deepEqual(samplingFor('gemini-3.1-pro-preview'),{temperature:1},'Gemini 3 runs at temperature 1');
  assert.deepEqual(samplingFor('gemini-4-hydrogen'),{},'no temperature is forced on Gemini 4');
  assert.deepEqual(samplingFor('gemini-2.5-pro'),{temperature:0});
 });
 it('prefills the owner-specific cost profile from public price list and indicative FX',()=>{
  assert.equal(VQC_STARTER_FINANCIAL_PROFILE.creditsRemainingBrl,1758.61);
  assert.equal(VQC_STARTER_FINANCIAL_PROFILE.creditsExpiryDate,'2027-01-04');
  assert.equal(VQC_STARTER_FINANCIAL_PROFILE.alertAtPercent,80);
  // previous flagship keeps the official price it was recorded with
  const pro=VQC_MODEL_PRICING_BRLS.find(x=>x.modelName==='gemini-3.1-pro-preview')!;
  assert.equal(pro.inputBrlPerMillion,2*VQC_USD_BRL_INDICATIVE_RATE);
  assert.equal(pro.outputBrlPerMillion,12*VQC_USD_BRL_INDICATIVE_RATE);
  assert.equal(pro.longContextInputBrlPerMillion,4*VQC_USD_BRL_INDICATIVE_RATE);
  // the current flagship and the model used for 7 calls on 2026-11-17 carry UNVERIFIED estimates, so recorded calls still show a cost
  const flagship=VQC_MODEL_PRICING_BRLS.find(x=>x.modelName===VQC_FLAGSHIP_MODEL)!;
  const carbon=VQC_MODEL_PRICING_BRLS.find(x=>x.modelName==='gemini-4-carbon')!;
  assert.ok(flagship&&carbon);
  assert.ok(flagship.inputBrlPerMillion>0&&flagship.outputBrlPerMillion>flagship.inputBrlPerMillion);
  assert.ok(carbon.inputBrlPerMillion>0&&carbon.outputBrlPerMillion>carbon.inputBrlPerMillion);
 });
 it('adds Gemini 3.1 Pro thinking tokens to billable output',()=>{
  const usage=parseVertexUsage({promptTokenCount:100000,candidatesTokenCount:1000,thoughtsTokenCount:9000,totalTokenCount:110000});
  assert.equal(usage.thoughtsTokens,9000);
  const pro=VQC_STARTER_FINANCIAL_PROFILE;
  const priced=buildAiCostReport([event({
    modelName:VQC_FLAGSHIP_MODEL,inputTokens:usage.inputTokens,outputTokens:usage.outputTokens,
    totalTokens:usage.totalTokens,thoughtsTokens:usage.thoughtsTokens,cachedInputTokens:0
  })],pro,'2026-10');
  const expected=(100000*pro.rates[0].inputBrlPerMillion+10000*pro.rates[0].outputBrlPerMillion)/1000000;
  assert.ok(Math.abs(priced.knownEstimatedBrl-expected)<0.00000001);
 });
 it('applies long-context rates to all tokens when input exceeds 200k',()=>{
  const pro=VQC_STARTER_FINANCIAL_PROFILE;
  const r=buildAiCostReport([event({
    modelName:VQC_FLAGSHIP_MODEL,inputTokens:250000,outputTokens:1000,thoughtsTokens:0
  })],pro,'2026-10');
  const rate=pro.rates[0];
  const expected=(250000*rate.longContextInputBrlPerMillion!+1000*rate.longContextOutputBrlPerMillion!)/1000000;
  assert.ok(Math.abs(r.knownEstimatedBrl-expected)<0.00000001);
 });
 it('discounts cached inputs separately and hides totals when 3.x thoughts are unreported',()=>{
  const pro=VQC_STARTER_FINANCIAL_PROFILE;
  const row=event({modelName:VQC_FLAGSHIP_MODEL,inputTokens:100000,outputTokens:2000,
    thoughtsTokens:1000,cachedInputTokens:30000,totalTokens:103000});
  const r=buildAiCostReport([row],pro,'2026-10');
  const rate=pro.rates[0];
  const expected=(70000*rate.inputBrlPerMillion+30000*rate.cachedInputBrlPerMillion!+
    3000*rate.outputBrlPerMillion)/1000000;
  assert.ok(Math.abs(r.knownEstimatedBrl-expected)<0.00000001);
  // Gemini 3/4 report thinking separately; when it is missing the total cannot be trusted.
  const unknown=buildAiCostReport([event({modelName:'gemini-3.1-pro-preview',
    inputTokens:100000,outputTokens:2000,totalTokens:130000,thoughtsTokens:null})],pro,'2026-10');
  assert.equal(unknown.unknownUsageCalls,1);
  assert.equal(unknown.estimatedCostComplete,false);
 });
 it('does not execute paid AI or read Cloud Billing inside the cost dashboard',()=>{
  const panel=readFileSync(new URL('../src/pages/CostIntelligence.tsx',import.meta.url),'utf8');
  assert.match(panel,/getCostOverview/);assert.match(panel,/saveCostSettings/);
  assert.doesNotMatch(panel,/runFullAudit\(|generateContent\(/);
  const routes=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  assert.match(routes,/router\.get\('\/cost\/overview'/);
  assert.match(routes,/router\.put\('\/cost\/settings'/);
 });
});
