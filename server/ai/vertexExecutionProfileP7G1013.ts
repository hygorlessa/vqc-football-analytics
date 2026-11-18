/**
 * VQC P7-G10.13 — audited per-agent Vertex output/thinking profiles.
 *
 * These caps improve bounded generation; they are NOT money, input-token,
 * thinking-token or total Vertex billing ceilings. A separate trusted
 * pre-inference reservation gate is required before enabling new paid tests.
 */
import {ThinkingLevel} from '@google/genai';
import type {AiCostAgent} from '../analytics/costIntelligence';

const OUTPUT_CAPS:Record<AiCostAgent,number>={
  MODEL_SMOKE_TEST:256,
  SINGLE_FRAME_BENCHMARK:1536,
  SCOUT:3072,
  SPECIAL_TEAMS:3072,
  // Gemini 3 with HIGH thinking spends part of this budget on thinking, so the answer needs headroom: a QC Validator
  // answer was cut mid-string at 4096. These are ceilings (billing follows tokens actually generated); the paid
  // admission gate reserves against its own fixed worst case, not against these values.
  FORMATION_VERIFIER:8192,
  FILM_TAGGER:16384,
  TACTICAL_ANALYST:8192,
  QC_VALIDATOR:8192
};
/**
 * Gemini 4 spends part of this budget on thinking too. The first gemini-4-carbon Film Tagger call (same Gemini 4 handling applies to hydrogen) used all 16384 tokens
 * and returned no answer, so Gemini 4 gets a larger ceiling AND a low thinking level (documented levels for Carbon:
 * LOW, MEDIUM default, HIGH; `thinking_budget` is rejected with 400 on Gemini 4). Ceilings only: billing follows tokens
 * actually generated, and the spend gate reserves against its own fixed worst case.
 */
const GEMINI_4_OUTPUT_CAPS:Partial<Record<AiCostAgent,number>>={
  FORMATION_VERIFIER:16384,
  FILM_TAGGER:32768,
  TACTICAL_ANALYST:16384,
  QC_VALIDATOR:16384
};
const MAX_OUTPUT_TOKENS_31_PRO=65536;

export type VertexExecutionProfileP7G1013={
  maxOutputTokens:number;
  thinkingConfig?:{thinkingLevel:ThinkingLevel};
};

/**
 * Builds only fields supported by the selected model family.
 * Gemini 3.1 Pro uses HIGH thinking for substantive football decisions;
 * trivial metadata/model smoke uses LOW. Gemini 2.5 does NOT support
 * `thinkingLevel`, so its native model-default thinking behavior is retained.
 */
export function buildVertexExecutionProfileP7G1013(
 modelName:string,agent:AiCostAgent
):VertexExecutionProfileP7G1013{
 if(!/^(gemini|claude)-[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(modelName) ||
    !Object.prototype.hasOwnProperty.call(OUTPUT_CAPS,agent))
   throw new Error('VQC_VERTEX_PROFILE_MODEL_OR_AGENT_NOT_ALLOWED');
 // Claude: effort and max_tokens are set by the Claude adapter, which ignores these Gemini config fields.
 if(modelName.startsWith('claude-'))return {maxOutputTokens:OUTPUT_CAPS[agent]};
 // gemini-3.8-flash is the reserve for Hydrogen: it gets the same large output caps and LOW thinking, so a switch changes the model, not the budget shape.
 const isGemini4=modelName.startsWith('gemini-4')||modelName.startsWith('gemini-3.8');
 const maxOutputTokens=(isGemini4&&GEMINI_4_OUTPUT_CAPS[agent])||OUTPUT_CAPS[agent];
 if(!Number.isSafeInteger(maxOutputTokens)||maxOutputTokens<128||
    maxOutputTokens>MAX_OUTPUT_TOKENS_31_PRO)
   throw new Error('VQC_VERTEX_PROFILE_OUTPUT_CAP_INVALID');
 // Gemini 3 and 4 take `thinkingLevel`; the 2.5 families do not support it and keep their native behavior.
 if(isGemini4)return {maxOutputTokens,thinkingConfig:{thinkingLevel:ThinkingLevel.LOW}};
 return modelName.startsWith('gemini-3') ? {
   maxOutputTokens,
   thinkingConfig:{thinkingLevel:agent==='MODEL_SMOKE_TEST'?ThinkingLevel.LOW:ThinkingLevel.HIGH}
 } : {maxOutputTokens};
}
export const VQC_VERTEX_PROFILE_VERSION='VQC-P7-G10.13-EXECUTION-PROFILE-01' as const;
