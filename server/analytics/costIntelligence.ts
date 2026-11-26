import { z } from 'zod';
import { VQC_MODEL_PRICING_BRLS } from '../config/flagshipModelPricing';
export type AiCostAgent='FILM_TAGGER'|'FORMATION_VERIFIER'|'FORMATION_TIEBREAK'|'TACTICAL_ANALYST'|'QC_VALIDATOR'|'SCOUT'|'SPECIAL_TEAMS'|'MODEL_SMOKE_TEST'|'SINGLE_FRAME_BENCHMARK';
export interface AiUsageEvent {
 eventId:string;ownerId:string;gameId:string|null;snapId:string|null;analysisRunId:string|null;
 agent:AiCostAgent;modelName:string;status:'RESPONDED'|'QUOTA_REJECTED'|'REQUEST_FAILED';
 occurredAt:string;latencyMs:number;inputTokens:number|null;outputTokens:number|null;
 totalTokens:number|null;thoughtsTokens?:number|null;cachedInputTokens?:number|null;usageSource:'VERTEX_USAGE_METADATA'|'NOT_REPORTED';
}
const nonnegative=z.number().finite().min(0);
export const CostSettingsSchema=z.object({
 currency:z.literal('BRL'),monthlyBudgetBrl:nonnegative.nullable(),
 creditsRemainingBrl:nonnegative.nullable(),
 creditsExpiryDate:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
 alertAtPercent:z.number().int().min(1).max(100),
 rates:z.array(z.object({
  modelName:z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9._/-]+$/),
  inputBrlPerMillion:nonnegative,outputBrlPerMillion:nonnegative,
  longContextInputBrlPerMillion:nonnegative.optional(),
  longContextOutputBrlPerMillion:nonnegative.optional(),
  cachedInputBrlPerMillion:nonnegative.optional(),
  longContextCachedInputBrlPerMillion:nonnegative.optional()
 }).strict()).max(30).refine(v=>new Set(v.map(r=>r.modelName)).size===v.length)
}).strict();
export type CostSettingsInput=z.infer<typeof CostSettingsSchema>;
export type StoredCostSettings=CostSettingsInput&{ownerId:string;updatedAt:string};
export const DEFAULT_COST_SETTINGS:CostSettingsInput={
 currency:'BRL',monthlyBudgetBrl:null,creditsRemainingBrl:null,
 creditsExpiryDate:null,alertAtPercent:80,rates:[]
};
/** Coach-provided balance and indicative dated FX; editable, not a billing synchronization. */
export const VQC_STARTER_FINANCIAL_PROFILE:CostSettingsInput={
 currency:'BRL',monthlyBudgetBrl:500,creditsRemainingBrl:1758.61,
 creditsExpiryDate:'2027-01-04',alertAtPercent:80,
 rates:VQC_MODEL_PRICING_BRLS.map(rate=>({...rate}))
};
export type CostRow={
 agent:AiCostAgent;modelName:string;gameId:string|null;snapId:string|null;
 calls:number;responded:number;quotaRejected:number;failed:number;
 inputTokens:number;outputTokens:number;unknownUsageCalls:number;unpricedCalls:number;
 knownEstimatedBrl:number;
};
export type GameCostSummary={
 gameId:string;calls:number;distinctSnaps:number;estimatedKnownBrl:number;
 missingUsageCalls:number;unpricedCalls:number;costPerSnapBrl:number|null;
};
export type AuditCostSummary={
 gameId:string|null;analysisRunId:string;calls:number;estimatedKnownBrl:number;
 missingUsageCalls:number;unpricedCalls:number;
};
export interface AiCostReport {
 period:string;currency:'BRL';totalCalls:number;responded:number;quotaRejected:number;failed:number;
 inputTokens:number;outputTokens:number;unknownUsageCalls:number;unpricedCalls:number;
 knownEstimatedBrl:number;estimatedCostComplete:boolean;gameTotals:GameCostSummary[];auditTotals:AuditCostSummary[];budgetUsePercent:number|null;
 budgetAlert:boolean;settings:CostSettingsInput;rows:CostRow[];warning:string;
}
const measurable=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
export function parseVertexUsage(raw:unknown):Pick<AiUsageEvent,'inputTokens'|'outputTokens'|'totalTokens'|'thoughtsTokens'|'cachedInputTokens'|'usageSource'>{
 const r=raw!==null&&typeof raw==='object'?raw as Record<string,unknown>:{};
 const get=(v:unknown)=>measurable(v)?Math.floor(v):null;
 const inputTokens=get(r.promptTokenCount),outputTokens=get(r.candidatesTokenCount),totalTokens=get(r.totalTokenCount);
 const explicitThoughts=get(r.thoughtsTokenCount);
 const thoughtsTokens=explicitThoughts!==null?explicitThoughts:
  (inputTokens!==null&&outputTokens!==null&&totalTokens===inputTokens+outputTokens?0:null);
 const cachedInputTokens=get(r.cachedContentTokenCount);
 return {inputTokens,outputTokens,totalTokens,thoughtsTokens,cachedInputTokens,
  usageSource:inputTokens!==null&&outputTokens!==null?'VERTEX_USAGE_METADATA':'NOT_REPORTED'};
}
export function buildAiCostReport(events:readonly AiUsageEvent[],rawSettings:CostSettingsInput,period:string):AiCostReport{
 if(!/^\d{4}-\d{2}$/.test(period))throw new Error('Invalid reporting month');
 const settings=CostSettingsSchema.parse(rawSettings),rates=new Map(settings.rates.map(x=>[x.modelName,x]));
 const scoped=events.filter(e=>e.occurredAt.startsWith(period+'-'));
 const rows=new Map<string,CostRow>();
 const byGame=new Map<string,{calls:number;snaps:Set<string>;estimatedKnownBrl:number;missingUsageCalls:number;unpricedCalls:number}>();
 const byAudit=new Map<string,AuditCostSummary>();
 let inputTokens=0,outputTokens=0,unknownUsageCalls=0,unpricedCalls=0,knownEstimatedBrl=0;
 for(const e of scoped){
  const key=[e.agent,e.modelName,e.gameId||'',e.snapId||''].join('|');
  if(!rows.has(key))rows.set(key,{agent:e.agent,modelName:e.modelName,gameId:e.gameId,snapId:e.snapId,calls:0,
   responded:0,quotaRejected:0,failed:0,inputTokens:0,outputTokens:0,unknownUsageCalls:0,unpricedCalls:0,knownEstimatedBrl:0});
  const row=rows.get(key)!;row.calls++;
  const gameKey=e.gameId||'UNKNOWN';
  if(!byGame.has(gameKey))byGame.set(gameKey,{calls:0,snaps:new Set(),estimatedKnownBrl:0,missingUsageCalls:0,unpricedCalls:0});
  const game=byGame.get(gameKey)!;game.calls++;if(e.snapId)game.snaps.add(e.snapId);
  const auditKey=[e.gameId||'',e.analysisRunId||'UNLINKED'].join('|');
  if(!byAudit.has(auditKey))byAudit.set(auditKey,{
   gameId:e.gameId,analysisRunId:e.analysisRunId||'UNLINKED',calls:0,estimatedKnownBrl:0,
   missingUsageCalls:0,unpricedCalls:0
  });
  const audit=byAudit.get(auditKey)!;audit.calls++;
  if(e.status==='RESPONDED')row.responded++;else if(e.status==='QUOTA_REJECTED')row.quotaRejected++;else row.failed++;
  const thoughts=e.thoughtsTokens;
  const ambiguousReasoning=/^gemini-[34]/.test(e.modelName) &&
    !measurable(thoughts) &&
    !(measurable(e.totalTokens)&&measurable(e.inputTokens)&&measurable(e.outputTokens)&&
      e.totalTokens===e.inputTokens+e.outputTokens);
  const cached=measurable(e.cachedInputTokens)?e.cachedInputTokens:0;
  if(!measurable(e.inputTokens)||!measurable(e.outputTokens)||ambiguousReasoning||
     (measurable(e.inputTokens)&&cached>e.inputTokens)){
    row.unknownUsageCalls++;unknownUsageCalls++;game.missingUsageCalls++;audit.missingUsageCalls++;continue;
  }
  const thinking=measurable(thoughts)?thoughts:0;
  const billedOutput=e.outputTokens+thinking;
  row.inputTokens+=e.inputTokens;row.outputTokens+=billedOutput;
  inputTokens+=e.inputTokens;outputTokens+=billedOutput;
  const rate=rates.get(e.modelName);
  if(!rate){row.unpricedCalls++;unpricedCalls++;game.unpricedCalls++;audit.unpricedCalls++;continue;}
  const isLong=e.inputTokens>200000;
  if(isLong&&(rate.longContextInputBrlPerMillion===undefined||rate.longContextOutputBrlPerMillion===undefined)){
    row.unpricedCalls++;unpricedCalls++;game.unpricedCalls++;audit.unpricedCalls++;continue;
  }
  const inRate=isLong?rate.longContextInputBrlPerMillion!:rate.inputBrlPerMillion;
  const outRate=isLong?rate.longContextOutputBrlPerMillion!:rate.outputBrlPerMillion;
  const cachedRate=isLong?rate.longContextCachedInputBrlPerMillion:rate.cachedInputBrlPerMillion;
  if(cached>0&&cachedRate===undefined){
    row.unpricedCalls++;unpricedCalls++;game.unpricedCalls++;audit.unpricedCalls++;continue;
  }
  const estimated=((e.inputTokens-cached)*inRate+cached*(cachedRate??inRate)+billedOutput*outRate)/1_000_000;
  row.knownEstimatedBrl+=estimated;knownEstimatedBrl+=estimated;game.estimatedKnownBrl+=estimated;audit.estimatedKnownBrl+=estimated;
 }
 const budgetUsePercent=settings.monthlyBudgetBrl&&settings.monthlyBudgetBrl>0?
  knownEstimatedBrl/settings.monthlyBudgetBrl*100:null;
 return {period,currency:'BRL',totalCalls:scoped.length,
  responded:scoped.filter(x=>x.status==='RESPONDED').length,quotaRejected:scoped.filter(x=>x.status==='QUOTA_REJECTED').length,
  failed:scoped.filter(x=>x.status==='REQUEST_FAILED').length,inputTokens,outputTokens,unknownUsageCalls,unpricedCalls,
  knownEstimatedBrl,estimatedCostComplete:unknownUsageCalls===0&&unpricedCalls===0,
  budgetUsePercent,budgetAlert:budgetUsePercent!==null&&budgetUsePercent>=settings.alertAtPercent,
  gameTotals:[...byGame].map(([gameId,g])=>({
    gameId,calls:g.calls,distinctSnaps:g.snaps.size,estimatedKnownBrl:g.estimatedKnownBrl,
    missingUsageCalls:g.missingUsageCalls,unpricedCalls:g.unpricedCalls,
    costPerSnapBrl:g.snaps.size>0&&g.missingUsageCalls===0&&g.unpricedCalls===0?
      g.estimatedKnownBrl/g.snaps.size:null
  })).sort((a,b)=>b.estimatedKnownBrl-a.estimatedKnownBrl),
  auditTotals:[...byAudit.values()].sort((a,b)=>b.estimatedKnownBrl-a.estimatedKnownBrl),
  settings,rows:[...rows.values()].sort((a,b)=>b.knownEstimatedBrl-a.knownEstimatedBrl||b.calls-a.calls),
  warning:'Estimated Vertex AI tokens, including reported thinking tokens and long-context/cached tiers. Indicative manually editable BRL rates dated 2026-10-12. NOT the Google Cloud invoice. Other services, promotions, tax and unmetered usage excluded. Budget alert is advisory and never blocks requests.'};
}
