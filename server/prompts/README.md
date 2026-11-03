# Prompts & Football Knowledge Bases

## Overview
System prompts, protocol definitions, and foundational coaching curriculum knowledge bases for multimodal AI agents.

## Interface
- `[filmTagger.ts:FILM_TAGGER_SYSTEM_PROMPT, PROMPT_VERSION]`: System prompt and version for Agent 1 Film Tagger.
- `[formationVerifier.ts:FORMATION_VERIFIER_SYSTEM_PROMPT, FORMATION_VERIFIER_PROMPT_VERSION]`: System prompt for Formation Verifier.
- `[tacticalAnalyst.ts:TACTICAL_ANALYST_SYSTEM_PROMPT, PROMPT_VERSION]`: System prompt for Agent 2 Tactical Analyst.
- `[qcValidator.ts:QC_VALIDATOR_SYSTEM_PROMPT, PROMPT_VERSION]`: System prompt for Agent 3 QC Validator.
- `[advanceScout.ts:ADVANCE_SCOUT_SYSTEM_PROMPT, SPECIAL_TEAMS_SYSTEM_PROMPT]`: Prompts for Advance Scout and Special Teams agents.
- `[footballKnowledgeBase.ts:VQC_FOOTBALL_KNOWLEDGE_BASE]`: Core coaching terminology and pass/run concept reference.
- `[nflProCoachingCurriculum.ts:VQC_PRO_COACHING_CURRICULUM]`: Pro coaching curriculum reference.

## Invariants
- `[filmTagger.ts:FILM_TAGGER_SYSTEM_PROMPT]`: Zero-Fabrication invariant: Observation precedes Classification; unobserved dimensions must be labeled `UNKNOWN`.
- `[filmTagger.ts:FILM_TAGGER_SYSTEM_PROMPT]`: Every observation must cite supporting frame indices (`evidenceFrameIndices`).

## Side Effects
- None

## Verification
- Run: `npm test`
