# VQC Formation Census Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the football agents fail closed on personnel/alignment conflation and add adversarial tests for the Trips, TE, and two-RB failure class.

**Architecture:** Centralize formation-census invariants in `formationRules.ts`; reuse the assessment at every promotion/benchmark boundary; keep personnel independent from at-snap alignment; improve shared prompt terminology without adding a second formation taxonomy.

**Tech Stack:** TypeScript 5.8+, Zod 4, Node 22 test runner, Vertex structured-output contracts (not invoked in this work).

**Spec:** `docs/superpowers/specs/2026-10-24-formation-census-hardening-design.md`

## Constraints

- Do not access HOLDOUT or unknown-partition media.
- Do not call Vertex/Gemini, GCP/GCS, Firestore live, or any paid service.
- Do not configure write authorization, deploy, commit, or push.
- Preserve Firestore and export formats; new logic only validates existing formation geometry fields.
- Synthetic tests do not prove real-film accuracy.

### Task 1: Adversarial formation-census tests

**Files:**
- Create: `tests/vqc-v735-formation-census.test.ts`
- Modify: `tests/vqc-v71-agent-accuracy.test.ts`
- Modify: `tests/vqc-v73-formation-coach-comparison.test.ts`
- Modify: `tests/vqc-v73-benchmark-center.test.ts`

- [x] Add hand-derived positive cases for 21P/20P/12P Trips and Empty displaced personnel.
- [x] Add hard negatives for two backs still in the backfield, six counted eligibles, missing census, component mismatch, Empty conflict, side conflict, and missing evidence.
- [x] Run the focused tests and verify failures occur because the current gate accepts incomplete/contradictory geometry.

### Task 2: One strict geometry assessment

**Files:**
- Modify: `server/football/formationRules.ts`
- Modify: `server/ai/semanticValidator.ts`
- Modify: `server/analytics/formationCoachComparison.ts`

- [x] Implement issue-coded formation-census assessment using the existing geometry contract.
- [x] Normalize formation fields to `UNKNOWN` when the census is not classifiable.
- [x] Prevent invalid geometry from normalizing the backfield.
- [x] Make benchmark comparison reject incomplete or over-counted agent outputs.
- [x] Run focused tests to green.

### Task 3: Agent promotion gates and football language

**Files:**
- Modify: `server/ai/geminiClient.ts`
- Modify: `server/prompts/footballKnowledgeBase.ts`
- Modify: `server/prompts/formationOrientationProtocol.ts`
- Modify: `server/prompts/filmTagger.ts`
- Modify: `server/prompts/formationVerifier.ts`
- Modify: `server/prompts/tacticalAnalyst.ts`
- Modify: `server/prompts/qcValidator.ts`
- Create: `docs/GLOSSARY.md`

- [x] Reuse the strict assessment in Formation Verifier and QC promotion decisions.
- [x] State explicitly that personnel roles never determine alignment buckets; attached TE and flexed RB count where aligned.
- [x] Bump affected prompt versions so benchmark cohorts remain distinguishable.
- [x] Record the canonical domain terms and rejected synonyms.

### Task 4: Verification and capability report

**Files:**
- Modify only if verified milestone state changes: `docs/VQC_STATUS.md`

- [x] Run focused formation tests.
- [x] Run `npm run lint`, `npm test`, and `npm run build`.
- [x] Run `git diff --check` and inspect the final diff/status.
- [x] Report proven contract improvements separately from unproven real-film visual accuracy.
