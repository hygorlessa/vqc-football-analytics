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
 if(!/^gemini-[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(modelName) ||
    !Object.prototype.hasOwnProperty.call(OUTPUT_CAPS,agent))
   throw new Error('VQC_VERTEX_PROFILE_MODEL_OR_AGENT_NOT_ALLOWED');
 const maxOutputTokens=OUTPUT_CAPS[agent];
 if(!Number.isSafeInteger(maxOutputTokens)||maxOutputTokens<128||
    maxOutputTokens>MAX_OUTPUT_TOKENS_31_PRO)
   throw new Error('VQC_VERTEX_PROFILE_OUTPUT_CAP_INVALID');
 // thinkingLevel is only sent to Gemini 3 models. Older 2.5 families do not support it, and for Gemini 4 no documented
 // thinking control was found, so it keeps its native default rather than risking a rejected request.
 return modelName.startsWith('gemini-3') ? {
   maxOutputTokens,
   thinkingConfig:{thinkingLevel:agent==='MODEL_SMOKE_TEST'?ThinkingLevel.LOW:ThinkingLevel.HIGH}
 } : {maxOutputTokens};
}
export const VQC_VERTEX_PROFILE_VERSION='VQC-P7-G10.13-EXECUTION-PROFILE-01' as const;
