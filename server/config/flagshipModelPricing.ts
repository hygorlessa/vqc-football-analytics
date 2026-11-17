/**
 * Official public Vertex AI standard prices (USD, 2026-10-12):
 * https://cloud.google.com/gemini-enterprise-agent-platform/generative-ai/pricing
 * BRL conversions are indicative only, using market USD/BRL 4.9872 on 2026-10-12.
 * Google Cloud Billing currency-local SKUs, promotions, caching and taxes can differ.
 */
/**
 * The model every paid agent uses and the only one the money gates accept. Switched from gemini-3.1-pro-preview to
 * gemini-4-carbon on 2026-11-17 at the operator's request (all four agents).
 */
export const VQC_FLAGSHIP_MODEL='gemini-4-carbon' as const;
/** Previous flagship, kept priced so earlier recorded calls still show a cost. */
export const VQC_PREVIOUS_FLAGSHIP_MODEL='gemini-3.1-pro-preview' as const;
export const VQC_USD_BRL_INDICATIVE_RATE=4.9872;
export const VQC_PRICE_REFERENCE_DATE='2026-10-12';
export const VQC_MODEL_PRICING_BRLS=[
 {
  // UNVERIFIED display estimate for gemini-4-carbon: a secondary source reported US$2/10 per million tokens (input/output)
  // until 2026-11-30 and US$4/20 afterwards on the Gemini Developer API; no Vertex price was confirmed. The post-promo
  // figures are used, with the long-context tier assumed at twice that. The spend gate does NOT use these numbers: it uses
  // the separately pinned, deliberately high ceilings in the operator policy (see docs/VQC_STATUS.md).
  modelName:VQC_FLAGSHIP_MODEL,
  inputBrlPerMillion:4*VQC_USD_BRL_INDICATIVE_RATE,
  outputBrlPerMillion:20*VQC_USD_BRL_INDICATIVE_RATE,
  longContextInputBrlPerMillion:8*VQC_USD_BRL_INDICATIVE_RATE,
  longContextOutputBrlPerMillion:40*VQC_USD_BRL_INDICATIVE_RATE,
  cachedInputBrlPerMillion:0.4*VQC_USD_BRL_INDICATIVE_RATE,
  longContextCachedInputBrlPerMillion:0.8*VQC_USD_BRL_INDICATIVE_RATE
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
