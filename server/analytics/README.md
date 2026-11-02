# Analytics & Tactical Engines

## Overview
Deterministic analytical engines for tendency calculation, game planning, vulnerability prioritization (VPS), copilot reasoning, and multimodal evidence adjudication.

## Interface
- `[gamePlanEngine.ts:GamePlanEngine]`: `isSnapSuccessful(snap)`, `generateGamePlan(snaps, tendencies, vulnerabilities, config)`
- `[tendencyEngine.ts:TendencyEngine]`: `computeTendencies(snaps, library, config, opponent, isOpponentScouting)` with `CANONICAL_PATTERNS`
- `[vulnerabilityEngine.ts:VulnerabilityEngine]`: `calculateVPS(frequency, confidence, inducibility, exploitability, isProvisional)`
- `[copilotEngine.ts:CopilotEngine]`: `ask(query, opponent, snaps, tendencies, vulnerabilities)` tactical Q&A with Zero-Fabrication integrity
- `[multimodalReview.ts:buildMultimodalReview]`: Deterministic read-only adjudication of frame citations and timeline phases
- `[costIntelligence.ts:buildAiCostReport]`: Analyzes model token expenditures, billing profiles, and financial run rates

## Invariants
- `[gamePlanEngine.ts:isSnapSuccessful]`: Zero-Fabrication invariant: never fabricates `distance = 10` when distance is unknown; returns `null` instead.
- `[vulnerabilityEngine.ts:calculateVPS]`: Unverified provisional suggestions cannot be promoted to `PRIMARY GAME PLAN TARGET` (capped at `PROVISIONAL VPS`).
- `[tendencyEngine.ts:computeTendencies]`: Only snaps with `useInAnalytics !== 'NO'` and `auditVerified === true` contribute to tendency sample sizes.
- `[copilotEngine.ts:CopilotEngine]`: All cited supporting snap IDs must exist in the verified dataset.

## Side Effects
- None

## Verification
- Run: `npm test`

