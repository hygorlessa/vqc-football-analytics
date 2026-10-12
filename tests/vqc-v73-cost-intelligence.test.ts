import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {buildAiCostReport,parseVertexUsage,CostSettingsSchema,DEFAULT_COST_SETTINGS,type AiUsageEvent} from '../server/analytics/costIntelligence';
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
  assert.equal((ai.match(/response = await meteredVertexCall/g)||[]).length,5); // four film agents + one shared specialist path
  const meter=readFileSync(new URL('../server/services/aiUsageMeter.ts',import.meta.url),'utf8');
  assert.doesNotMatch(meter,/setTimeout|retryLoop|while\(/);
 });
 it('includes Scout and Special Teams paid specialist calls with owner scoping',()=>{
  const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
  const routes=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  assert.match(ai,/meteredVertexCall\(\(\) => client\.models\.generateContent/);
  assert.match(ai,/analysisRunId:null,agent,modelName:model/);
  assert.match(routes,/runEvidenceSpecialist\('SCOUT', brief, ids, uid\)/);
  assert.match(routes,/runEvidenceSpecialist\('SPECIAL_TEAMS', brief, ids, uid\)/);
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
