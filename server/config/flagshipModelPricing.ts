/**
 * Official public Vertex AI standard prices (USD, 2026-10-12):
 * https://cloud.google.com/gemini-enterprise-agent-platform/generative-ai/pricing
 * BRL conversions are indicative only, using market USD/BRL 4.9872 on 2026-10-12.
 * Google Cloud Billing currency-local SKUs, promotions, caching and taxes can differ.
 */
/**
 * The model every paid agent uses and the only one the money gates accept. History: gemini-3.1-pro-preview, then
 * gemini-4-carbon and gemini-4-hydrogen (2026-11-17), then claude-sonnet-5 on Vertex (2026-11-18), each at the operator's
 * request for all four agents.
 */
export const VQC_HYDROGEN_MODEL='gemini-4-hydrogen' as const;
export const VQC_CLAUDE_MODEL='claude-sonnet-5' as const;
/** The reserve for when Hydrogen answers 429 (shared capacity): a GA model on its own capacity pool, switched in at deploy time. */
export const VQC_GEMINI_38_FLASH_MODEL='gemini-3.8-flash' as const;
/** The only models the paid gates may be pointed at; anything else falls back to the default (Claude). */
export const VQC_PAID_MODEL_CHOICES=[VQC_CLAUDE_MODEL,VQC_HYDROGEN_MODEL,VQC_GEMINI_38_FLASH_MODEL] as const;
export type VqcPaidModel=(typeof VQC_PAID_MODEL_CHOICES)[number];
export function resolvePaidModel(requested:string|undefined):VqcPaidModel{
 return (VQC_PAID_MODEL_CHOICES as readonly string[]).includes(String(requested))?requested as VqcPaidModel:VQC_CLAUDE_MODEL;
}
/**
 * Chosen at deploy time with VQC_PAID_MODEL (the spend policy and its pinned digest must be switched together). Staging
 * runs gemini-4-hydrogen while the project has no Claude request quota (limit 0 on 2026-11-18), so switching back to
 * Claude is an environment change, not a code change.
 */
export const VQC_FLAGSHIP_MODEL:VqcPaidModel=resolvePaidModel(process.env.VQC_PAID_MODEL);
/**
 * Token ceilings the spend gate reserves against, per model family. The Claude input ceiling is real: the Claude adapter
 * refuses to send a request whose estimated input exceeds it. Gemini keeps the full 1M context / 64K output envelope.
 */
export function gateCeilingsFor(model:string):{input:number;output:number}{
 return /^claude-/.test(model)?{input:300_000,output:20_000}:{input:1_048_576,output:65_536};
}
/** Earlier flagships, kept priced so recorded calls still show a cost, and migrated away from in stored settings. */
export const VQC_PREVIOUS_FLAGSHIP_MODEL='gemini-3.1-pro-preview' as const;
export const VQC_CARBON_MODEL='gemini-4-carbon' as const;
export const VQC_USD_BRL_INDICATIVE_RATE=4.9872;
export const VQC_PRICE_REFERENCE_DATE='2026-10-12';
export const VQC_MODEL_PRICING_BRLS=[
 {
  // UNVERIFIED display estimate for claude-sonnet-5 on Vertex: Anthropic's own price is US$2 input and US$10 output per
  // million tokens, flat across the 1M context; Vertex partner pricing is separate and was not confirmed. The spend gate
  // does NOT use these numbers: it uses the separately pinned, higher ceilings in the operator policy.
  modelName:VQC_FLAGSHIP_MODEL,
  inputBrlPerMillion:2*VQC_USD_BRL_INDICATIVE_RATE,
  outputBrlPerMillion:10*VQC_USD_BRL_INDICATIVE_RATE,
  longContextInputBrlPerMillion:2*VQC_USD_BRL_INDICATIVE_RATE,
  longContextOutputBrlPerMillion:10*VQC_USD_BRL_INDICATIVE_RATE,
  cachedInputBrlPerMillion:0.2*VQC_USD_BRL_INDICATIVE_RATE,
  longContextCachedInputBrlPerMillion:0.2*VQC_USD_BRL_INDICATIVE_RATE
 },
 {
  // UNVERIFIED display estimate for gemini-4-hydrogen: a secondary aggregator lists US$1.50 input and US$7.50 output per
  // million tokens (cache read 0.075) on Vertex; the long-context tier is assumed at twice that. The spend gate does NOT
  // use these numbers: it uses the separately pinned, deliberately higher ceilings in the operator policy.
  modelName:VQC_HYDROGEN_MODEL,
  inputBrlPerMillion:1.5*VQC_USD_BRL_INDICATIVE_RATE,
  outputBrlPerMillion:7.5*VQC_USD_BRL_INDICATIVE_RATE,
  longContextInputBrlPerMillion:3*VQC_USD_BRL_INDICATIVE_RATE,
  longContextOutputBrlPerMillion:15*VQC_USD_BRL_INDICATIVE_RATE,
  cachedInputBrlPerMillion:0.075*VQC_USD_BRL_INDICATIVE_RATE,
  longContextCachedInputBrlPerMillion:0.15*VQC_USD_BRL_INDICATIVE_RATE
 },
 {
  // UNVERIFIED display estimate for gemini-4-carbon (used for 7 calls on 2026-11-17): US$2/10 per million until
  // 2026-11-30 and US$4/20 afterwards on the Gemini Developer API; no Vertex price confirmed. Post-promo figures used.
  modelName:VQC_CARBON_MODEL,
  inputBrlPerMillion:4*VQC_USD_BRL_INDICATIVE_RATE,
  outputBrlPerMillion:20*VQC_USD_BRL_INDICATIVE_RATE,
  longContextInputBrlPerMillion:8*VQC_USD_BRL_INDICATIVE_RATE,
  longContextOutputBrlPerMillion:40*VQC_USD_BRL_INDICATIVE_RATE,
  cachedInputBrlPerMillion:0.4*VQC_USD_BRL_INDICATIVE_RATE,
  longContextCachedInputBrlPerMillion:0.8*VQC_USD_BRL_INDICATIVE_RATE
 },
 {
  // UNVERIFIED display estimate for gemini-3.8-flash: search results quote Google's Vertex page at US$0.75 input and
  // US$3.75 output per million tokens until 2026-12-31 and US$1.50 / US$7.50 from 2027-01-01; the post-promo figures are
  // used. Long-context tier assumed at twice that and cache read at the Hydrogen ratio. The spend gate does NOT use these
  // numbers: it uses the separately pinned, deliberately higher ceilings in the operator policy.
  modelName:VQC_GEMINI_38_FLASH_MODEL,
  inputBrlPerMillion:1.5*VQC_USD_BRL_INDICATIVE_RATE,
  outputBrlPerMillion:7.5*VQC_USD_BRL_INDICATIVE_RATE,
  longContextInputBrlPerMillion:3*VQC_USD_BRL_INDICATIVE_RATE,
  longContextOutputBrlPerMillion:15*VQC_USD_BRL_INDICATIVE_RATE,
  cachedInputBrlPerMillion:0.15*VQC_USD_BRL_INDICATIVE_RATE,
  longContextCachedInputBrlPerMillion:0.3*VQC_USD_BRL_INDICATIVE_RATE
 },
 {
  modelName:VQC_PREVIOUS_FLAGSHIP_MODEL,
  inputBrlPerMillion:2*VQC_USD_BRL_INDICATIVE_RATE,
  outputBrlPerMillion:12*VQC_USD_BRL_INDICATIVE_RATE,
  longContextInputBrlPerMillion:4*VQC_USD_BRL_INDICATIVE_RATE,
  longContextOutputBrlPerMillion:18*VQC_USD_BRL_INDICATIVE_RATE,
  cachedInputBrlPerMillion:0.2*VQC_USD_BRL_INDICATIVE_RATE,
  longContextCachedInputBrlPerMillion:0.4*VQC_USD_BRL_INDICATIVE_RATE
 },
 {
  modelName:'gemini-2.5-pro',
  inputBrlPerMillion:1.25*VQC_USD_BRL_INDICATIVE_RATE,
  outputBrlPerMillion:10*VQC_USD_BRL_INDICATIVE_RATE,
  longContextInputBrlPerMillion:2.5*VQC_USD_BRL_INDICATIVE_RATE,
  longContextOutputBrlPerMillion:15*VQC_USD_BRL_INDICATIVE_RATE,
  cachedInputBrlPerMillion:0.125*VQC_USD_BRL_INDICATIVE_RATE,
  longContextCachedInputBrlPerMillion:0.25*VQC_USD_BRL_INDICATIVE_RATE
 }
] as const;
