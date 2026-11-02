# AI Specialist Orchestration & Validation

## Overview
Vertex AI Gemini client integration, multimodal specialist agent orchestration, semantic validation, and card claim verification.

## Interface
- `[claimValidator.ts:ClaimValidator]`: `validateCardClaims(card, snaps?, tendencies?)` validates opponent claims against deterministic metrics.
- `[geminiClient.ts:GeminiAIService]`: Multimodal Gemini API caller (`runFilmTagger`, `runFormationVerifier`, `runTacticalAnalyst`, `runQCValidator`, `runAdvanceScout`).
- `[semanticValidator.ts:SemanticValidator]`: `validateSnapClassifications(candidate, evidenceMap?)` audits football taxonomy contradictions.
- `[modelReadiness.ts:probeVertexModelMetadata]`: Read-only Model Garden metadata probe without inference quota consumption.
- `[flagshipInferenceSmoke.ts:verifyFlagshipSmokeOutput]`: Validates bounded smoke test JSON outputs against max token limits.

## Invariants
- `[claimValidator.ts:NUMERIC_CLAIM_REGEX]`: Any user-visible card field containing numeric opponent statistics must have non-empty `supportingSnapIds` and deterministic `metricLineage`.
- `[geminiClient.ts:CONFIDENCE_VALUES]`: AI agents may self-assign confidence up to `HIGH` but can never self-award `CONFIRMED` (reserved for coach verification or deterministic verifiers).
- `[semanticValidator.ts:SPLIT_SAFETY_COVERAGES]`: Formation geometry alignment census outranks descriptive labels.

## Side Effects
- `[geminiClient.ts:GoogleGenAI]`: Network requests to Google Cloud Vertex AI endpoint (`models.generateContent`, `models.get`).
- `[aiUsageMeter.ts:meteredVertexCall]`: Token usage metering and AI event logging.

## Verification
- Run: `npm test`

