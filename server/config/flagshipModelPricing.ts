/**
 * Official public Vertex AI standard prices (USD, 2026-10-12):
 * https://cloud.google.com/gemini-enterprise-agent-platform/generative-ai/pricing
 * BRL conversions are indicative only, using market USD/BRL 4.9872 on 2026-10-12.
 * Google Cloud Billing currency-local SKUs, promotions, caching and taxes can differ.
 */
export const VQC_FLAGSHIP_MODEL='gemini-3.1-pro-preview' as const;
export const VQC_USD_BRL_INDICATIVE_RATE=4.9872;
export const VQC_PRICE_REFERENCE_DATE='2026-10-12';
export const VQC_MODEL_PRICING_BRLS=[
 {
  modelName:VQC_FLAGSHIP_MODEL,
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
