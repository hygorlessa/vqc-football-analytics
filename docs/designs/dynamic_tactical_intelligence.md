# Dynamic Tactical Intelligence & Grounded Scheme Benchmarking

- **Author:** VQC Engineering & Tactical Architecture
- **Status:** Approved / Resolved (EGM Review Complete)
- **Date:** 2026-10-28

---

## Overview

The VQC Football Intelligence platform currently classifies pre-snap and at-snap static geometry (5-man eligible receiver census, receiver distribution families like Trips and Doubles, defensive fronts, and 8-gap run-fit box ratios). However, post-snap tactical intelligence remains constrained by discontinuous temporal sampling across 12 discrete frames.

This design document establishes the architecture for integrating dynamic post-snap intelligence into the Tactical Analyst pipeline. By processing snap MP4 clips with Gemini 3.1 Pro Preview alongside targeted frame-delta keying, the system classifies dynamic route concepts, split-field match coverage rotations, and offensive line pass protections without deploying an external computer vision tracking pipeline or violating the Zero-Fabrication Invariant.

---

## Problem Statement

The current analysis engine exhibits four post-snap classification limitations:

1. **Information Loss Across Discrete Frame Intervals**: Route breaks (e.g., Dig, Out, Corner), mesh crossing points, defensive line stunt exchanges (T/E, E/T twists), and delayed second-level blitzes occur during the intervals between the 12 static extracted JPEG frames.
2. **Pre-Snap Shell vs. Post-Snap Match Coverage Divergence**: Defensive coordinators frequently align in static two-high (MOFO) or single-high (MOFC) shells before the snap, but rotate into complex split-field match coverages post-snap (e.g., Cover 4 MEG vs. MOD vs. Palms, Cover 3 Rip/Liz, Cover 6 Quarter-Quarter-Half). Without dynamic receiver distribution tracking and defensive back leverage analysis, the engine misclassifies or marks coverage as `UNKNOWN`.
3. **Absence of Pass Protection Schemes**: While rushers are counted, offensive line protection calls (Full Slide, Half-Slide, Big-on-Big/Man, Dual-Read RB release) are unclassified. Coaches cannot evaluate pass protection vulnerabilities or identify unblocked free rushers versus deliberate hot-throw reads.
4. **Systematic Bias and Error Propagation in Self-Supervised Benchmarks**: Past proposals suggested autonomous model self-scoring. Without an independent, coach-verified ground-truth dataset, autonomous validation codifies model classification errors as ground truth, directly violating the platform's Zero-Fabrication Invariant.

---

## Goals & Non-Goals

### Goals

- **Goal 1: Native Temporal Reasoning**: Pass subclip MP4 video streams directly to Gemini 3.1 Pro Preview (`includeVideo: true, includeFrames: false` in [`GeminiAIService.runTacticalAnalyst`](../../server/ai/geminiClient.ts)) paired with targeted milestone text anchors across canonical snap milestones (`T+0.00s` to `T+3.00s`).
- **Goal 2: Canonical Scheme Taxonomy Reuse**: Leverage existing, battle-tested domain types from [`server/types/football.ts`](../../server/types/football.ts)—specifically [`PassConcept`](../../server/types/football.ts#L142-L160) for route concepts, [`CoverageCall`](../../server/types/football.ts#L100-L116) for coverage match rules, and [`PassProtection`](../../server/types/football.ts#L118-L128) for pass protection schemes—preserving single source of truth and database indexing.
- **Goal 3: Grounded Tactical Benchmark Engine**: Build `TacticalSchemeBenchmark` modeled directly on [`formationBenchmark.ts`](../../server/analytics/formationBenchmark.ts) to evaluate model predictions against coach-verified gold ground-truth references (`CoachTacticalReference`) across strict `DEVELOPMENT` vs. `HOLDOUT` partitions, surfacing metrics in [`BenchmarkCenter.tsx`](../../src/pages/BenchmarkCenter.tsx).
- **Goal 4: Temporal Evidence Seam & Invariant Preservation**: Refactor the inline censorship gate in [`GeminiAIService.runTacticalAnalyst`](../../server/ai/geminiClient.ts) to whitelist post-snap observations that carry milestone-keyed provenance ([`FrameDeltaCitation`](../../server/types/football.ts)) under status `'PROVISIONAL_MODEL_CITED'`, preventing false-positive redaction without treating model self-attestation as confirmed truth.
- **Goal 5: Storage & Token Discipline**: Store compact `frameDeltaCitations: FrameDeltaCitation[]` directly in `SnapMaster` and `AnalysisRunRecord` (~3 KB), keeping Firestore documents well below the 1 MB ceiling without external sidecars. Restrict input token consumption to ≤ 10,000 tokens per snap by omitting redundant static frames in video mode.

### Non-Goals

- **Non-Goal 1: Custom 22-Player Optical Tracker**: Building an optical player detector/tracker from scratch (YOLO/ByteTrack) in screen-space coordinates without camera homography calibration is explicitly out of scope.
- **Non-Goal 2: Autonomous Self-Grading Benchmarks**: The system will never allow AI predictions to serve as ground truth for scoring itself.
- **Non-Goal 3: Real-Time In-Game Broadcast Tracking**: Focus remains strictly on high-fidelity post-game film breakdown; live sub-second broadcast streaming is not supported.
- **Non-Goal 4: Compromising Zero-Fabrication**: Unobserved route stems or ambiguous protections must continue to fail closed to `UNKNOWN`.

---

## Critical User Journeys (CUJs)

### CUJ 1: Coach Audits Complex Split-Field Coverage
- **Given**: A coach uploads an All-22 film clip where the defense shows a two-high safety shell pre-snap, but rotates safety into the boundary on snap while the field corner plays MEG (Man Everywhere he Goes) on #1.
- **When**: The coach triggers tactical analysis for the snap in the Film Room.
- **Then**: The Tactical Analyst ingests the subclip MP4 with frame milestone anchors, correctly classifies `COVER 4 MEG` (or split-field family `COVER 4`) with supporting frame citations (`T+0.50s` and `T+1.50s`), and stores the analysis in `SnapMaster` without temporal redaction.

### CUJ 2: Automated Blitz Vulnerability Attribution via Pass Protection Breakdown
- **Given**: An opponent generates pressure on 3rd & 8 with a five-man fire zone blitz.
- **When**: The Tendency and Vulnerability Engines run on the audited game.
- **Then**: The system attributes the pressure to a pass protection breakdown (`HALF-SLIDE` left with RB missing the dual-read blitzing nickel back), elevating the specific stunt/blitz vulnerability in the Game Plan Board with cited snap lineage.

### CUJ 3: Engineering Team Executes Headless Tactical Benchmark Regression Run
- **Given**: A newly updated prompt protocol or fine-tuned model checkpoint for the Tactical Analyst.
- **When**: An engineer executes `npm run test:benchmark:tactical` in CI/CD.
- **Then**: The headless benchmark runner evaluates predictions against the 50-snap `HOLDOUT` partition of coach-verified play call cards from `tests/fixtures/tactical_gold_benchmark.json`, asserting ≥ 85% route concept accuracy and ≥ 80% coverage match concordance without opening a browser or mutating production scouting data.

---

## Proposed Architecture

### 1. High-Level Data Flow

```mermaid
graph TD
    subgraph Video Ingestion & Slicing
        Upload[Coach Uploads Video] --> GCS_Raw[GCS Raw Video Storage]
        GCS_Raw --> Slicer[VideoProcessingService / ffmpeg]
        Slicer --> Subclip[Clipped Snap MP4 gs://.../subclips/]
        Slicer --> Frames[Extracted Frames T+0.00s to T+3.00s]
    end

    subgraph Multimodal AI Orchestration
        Subclip -->|includeVideo: true, includeFrames: false| Gemini[GeminiAIService.runTacticalAnalyst]
        Frames -.->|Automatic Fallback if Video Times Out| Gemini
        FilmTaggerOut[Film Tagger Observations] --> Gemini
        Gemini --> RawTactical[Raw Tactical Analyst JSON]
    end

    subgraph Temporal Validation & Invariants
        RawTactical --> InlineGate[runTacticalAnalyst Inline Gate]
        InlineGate -- Unanchored Narrative --> Redact[Redact temporal claim to UNKNOWN]
        InlineGate -- Valid FrameDeltaCitation --> Pass[Stamp as PROVISIONAL_MODEL_CITED]
        Pass --> ValidTactical[TacticalAnalysis Document]
    end

    subgraph Persistence
        ValidTactical --> Firestore[Firestore SnapMaster Summary < 1MB]
    end

    subgraph Headless Benchmark Engine
        ValidTactical & CoachRef[CoachTacticalReference Store / Fixture] --> BenchEngine[TacticalSchemeBenchmark Runner]
        BenchEngine --> Telemetry[Benchmark Agreement Scorecards]
        Telemetry --> UI[BenchmarkCenter.tsx Scheme Sub-Tab]
    end
```

### 2. Native Video Ingestion & Frame-Delta Milestone Anchoring

In [`server/ai/geminiClient.ts`](../../server/ai/geminiClient.ts), `GeminiAIService.runTacticalAnalyst` currently passes:
```typescript
const mediaParts = this.buildMediaParts({ 
  snap, 
  includeVideo: false, 
  includeFrames: true 
});
```

To enable dynamic post-snap comprehension without inflating visual tokens:
1. **Video Stream Mode**: When `VQC_ENABLE_DYNAMIC_TACTICAL === 'true'`, pass `{ snap, includeVideo: true, includeFrames: false }`. `buildMediaParts` streams the authenticated GCS signed URI of the clipped snap MP4 (`snap.snapClipGcsUri`) directly to Vertex AI. Gemini 3.1 Pro Preview's native video encoder analyzes the 4–8 second clip with continuous spatio-temporal attention tokens.
2. **Milestone Anchoring**: To prevent temporal hallucination, the prompt instructs the model to anchor dynamic claims against canonical milestone timestamps:
   - `CANONICAL_MILESTONE_OFFSETS_SECONDS = [0.0, 0.25, 0.50, 0.75, 1.0, 1.5, 2.0, 3.0]`
   - `T+0.00s` (Snap) vs `T+0.25s` (Key Steps): Offensive line initial set (vertical pass set vs run drive) and DL initial charge.
   - `T+0.50s` vs `T+0.75s` (Secondary Movement): Safeties opening hips, boundary safety driving downhill (Cover 3 Sky/Buzz) or dropping to half-field (Cover 4 / Cover 2).
   - `T+1.00s` vs `T+1.50s` (Route Stems & Breaks): Receiver stem inflection (in-cut, out-cut, vertical break) and pass protection slide consolidation.
   - `T+2.00s` vs `T+3.00s` (Finish): Ball release point, scramble containment, and catch/breakup finish.
3. **Resilient Static Fallback**: If video ingestion times out or triggers Vertex AI HTTP 429 (`RESOURCE_EXHAUSTED`), `runTacticalAnalyst` intercepts the error and immediately re-executes with `{ snap, includeVideo: false, includeFrames: true }`, stamping `aiLineage.semanticValidationWarnings` with `'VIDEO_INGESTION_FALLBACK_STATIC'`.

### 3. Data Contracts & Domain Model Reuse

Rather than duplicating schemas, the architecture leverages existing canonical types in [`server/types/football.ts`](../../server/types/football.ts) and [`server/schemas/footballSchemas.ts`](../../server/schemas/footballSchemas.ts):

| Domain Dimension | Canonical TypeScript Type | Canonical Zod Schema | Existing Property on `SnapMaster` |
| :--- | :--- | :--- | :--- |
| **Route Concept** | [`PassConcept`](../../server/types/football.ts#L142-L160) | [`PassConceptSchema`](../../server/schemas/footballSchemas.ts#L148-L168) | `snap.passConcept` |
| **Coverage Match Rule** | [`CoverageCall`](../../server/types/football.ts#L100-L116) | [`CoverageCallSchema`](../../server/schemas/footballSchemas.ts#L97-L116) | `snap.coverage` |
| **Pass Protection** | [`PassProtection`](../../server/types/football.ts#L118-L128) | [`PassProtectionSchema`](../../server/schemas/footballSchemas.ts#L118-L130) | `snap.protection` |

#### Provenance & Frame-Delta Evidence Interface
```typescript
export interface FrameDeltaCitation {
  startFrameOffsetSeconds: number; // e.g. 0.50
  endFrameOffsetSeconds: number;   // e.g. 1.50
  observedEntity: string;          // e.g. "Field Safety #22" or "Center & Left Guard"
  kinematicObservation: string;    // e.g. "Safety opened hips to boundary and drove downhill 6 yards"
  evidenceStatus: 'PROVISIONAL_MODEL_CITED';
}
```

`TacticalAnalysis` and `SnapMaster` are augmented with a single compact evidence field:
```typescript
export interface TacticalAnalysis {
  // Existing properties...
  frameDeltaCitations?: FrameDeltaCitation[];
}
```

### 4. Temporal Evidence Gate Refactoring

1. In [`server/analytics/temporalMotionEvidence.ts`](../../server/analytics/temporalMotionEvidence.ts), lines 82–85 already exempt post-snap observations (`EARLY POST-SNAP`, `POST-SNAP DEVELOPMENT`, `CONCEPT DEVELOPMENT`, etc.) from pre-snap motion redaction. This pre-snap gate remains untouched.
2. In [`server/ai/geminiClient.ts`](../../server/ai/geminiClient.ts) (`runTacticalAnalyst`, lines 1173–1190), the inline redaction gate is updated:
   - When an observation text triggers `hasPositiveTemporalClaim(text)`, the system checks if the structured model response includes a corresponding `FrameDeltaCitation` anchored to canonical milestones.
   - If a valid citation exists, the observation is retained and tagged with `evidenceStatus: 'PROVISIONAL_MODEL_CITED'`.
   - If no citation is present, the narrative claim is sanitized to avoid unanchored movement hallucinations.

### 5. Storage Architecture (Firestore Direct)

Because 22-player raw coordinate tracking is explicitly excluded (Non-Goal 1), the dynamic tactical payload consists purely of scheme enum hypotheses and 2–4 text citations (`FrameDeltaCitation[]`), totaling ~2–3 KB.
- **Persistence**: Persisted directly inside `SnapMaster` and `AnalysisRunRecord`.
- **Firestore Headroom**: Firestore documents have a 1,048,576-byte ceiling; 3 KB represents < 0.3% of document capacity.
- **Simplicity**: Completely eliminates external GCS sidecars, distributed state transactions, multi-tenant path bugs, and N+1 network waterfalls during game film loading.

### 6. Headless Tactical Benchmark Engine

To ensure reproducible accuracy measurement without UI overhead:
1. [`server/analytics/tacticalSchemeBenchmark.ts`](../../server/analytics/tacticalSchemeBenchmark.ts) follows the architectural pattern of [`formationBenchmark.ts`](../../server/analytics/formationBenchmark.ts).
2. It compares predictions against independent coach references (`CoachTacticalReference`):
   ```typescript
   export interface CoachTacticalReference {
     snapId: string;
     ownerId: string;
     passConcept?: PassConcept | null;
     coverage?: CoverageCall | null;
     protection?: PassProtection | null;
     partition: 'DEVELOPMENT' | 'HOLDOUT';
     provenance: 'COACH_VERIFIED_INDEPENDENT';
   }
   ```
3. Metrics computed across development and holdout splits:
   - **Route Concept Agreement**: Exact match % on primary `PassConcept`.
   - **Coverage Match Concordance**: Family match % (e.g. Cover 4 match variants) and exact `CoverageCall` %.
   - **Pass Protection Accuracy**: Protection scheme identification accuracy.
4. CLI execution via `npm run test:benchmark:tactical` runs offline against `tests/fixtures/tactical_gold_benchmark.json` in CI/CD.
5. In the UI, [`src/pages/BenchmarkCenter.tsx`](../../src/pages/BenchmarkCenter.tsx) renders cached scorecards under a dedicated tab.

---

## Risks & Mitigations

| Risk / Failure Mode | Severity | Probability | Architectural Mitigation |
| :--- | :--- | :--- | :--- |
| **Video Slicing Failure or Corrupted MP4** | High | Low | Catch-and-fallback: If `snap.snapClipGcsUri` is missing or unreadable, `runTacticalAnalyst` automatically executes static 12-frame analysis without failing the snap batch. |
| **Vertex AI 429 (`RESOURCE_EXHAUSTED`) Storm** | High | Medium | If Vertex AI rejects video requests during game film processing, intercept the 429 error and immediately fall back to static 12-frame analysis, recording a validation warning. |
| **Interior Line Scrum Occlusion** | Medium | High | Model prompt instructs the model to evaluate pass protection at the collective unit level (Slide Left/Right vs. Big-on-Big) rather than predicting individual interior lineman block assignments. |
| **Epistemic Model Drift / False Ground Truth** | High | Low | Enforce `provenance: 'COACH_VERIFIED_INDEPENDENT'`. Unedited AI suggestions are strictly barred from populating benchmark sets; holdout partition snaps are blacklisted from prompt curriculum injection. |
| **Split-Field Coverage Asymmetry** | Medium | Medium | Benchmark engine computes coverage concordance at both the exact rule level and the coverage family level (`COVER_RULE_TO_FAMILY_MAP`), preventing false penalties on split-field concepts. |

---

## Alternatives Considered

### Alternative A: Custom 22-Player Optical Tracker (YOLO / ByteTrack in Screen Coordinates)
- **Description**: Build a dedicated computer vision pipeline in Python to detect and track all 22 players continuously across frames, exporting bounding box centroids $(x, y)$ to an intermediate dataset.
- **Pros**: Provides per-player trajectory coordinates; runs locally without consuming external LLM tokens for tracking.
- **Cons**:
  1. *Screen-Space Perspective Drift*: Stationary athletes appear to displace across screen coordinates during camera panning without homography calibration.
  2. *Interior Line Occlusion*: Linemen overlap in the tackle box, causing tracker identity swaps and broken tracks.
  3. *Operational Overhead*: Requires Python/CUDA dependencies, GPU infrastructure, and separate microservices outside the standard Express/Node.js stack.
- **Reason for Rejection**: High complexity with low reliability on standard All-22 film. Gemini 3.1 Pro Preview processes raw video frames directly without requiring dedicated player tracking services.

### Alternative B: Prompt-Only Expansion on Static 12 Frames
- **Description**: Expand `server/prompts/tacticalAnalyst.ts` and `footballKnowledgeBase.ts` with hundreds of lines of scheme rules without altering media ingestion (retaining 12 discrete frames).
- **Pros**: Zero changes to the media pipeline; zero new database collections or storage services.
- **Cons**: Prompt expansion cannot reconstruct events occurring between extracted frame intervals (route breaks, switch releases, delayed stunts).
- **Reason for Rejection**: Fails to solve the root problem of temporal discontinuity.

### Alternative C: Autonomous Self-Supervised AI Benchmarking
- **Description**: Allow the AI model to evaluate its own scheme predictions and generate synthetic validation sets without requiring coach reference annotations.
- **Pros**: Eliminates the human bottleneck of auditing game film; enables instant benchmark runs across thousands of unverified snaps.
- **Cons**: Systematic classification errors (e.g., misidentifying Cover 4 MEG as Palms) are codified as correct answers rather than flagged as defects.
- **Reason for Rejection**: Violates the Zero-Fabrication Invariant by using model predictions as ground truth rather than evaluating against independent coach annotations.

---

## Non-Functional Requirements

### 1. Security & Privacy
- **Tenant Isolation**: All tactical scheme predictions, coach ground-truth references, and snap documents must enforce strict multi-tenant ownership by user `ownerId`.
- **Zero Credential Exposure in URLs**: Authenticated GCS media signed URLs and API endpoints must never leak bearer tokens, private keys, or API secrets in query parameters.
- **Blob Access**: Video clips inherit uniform bucket-level access and are accessible only via time-bounded signed URLs or authenticated server credentials.

### 2. Performance, Quotas & Token Economics
- **Token Budget Ceiling**: Total input tokens for the Tactical Analyst invocation (System Prompt + Football Curriculum + MP4 Video Clip) must remain strictly ≤ 10,000 tokens per snap.
- **Rate Limiting & Concurrency**: Per-UID rate limits (`MAX_CONCURRENT_PER_UID = 4` in `server/routes/api.ts`) prevent concurrent requests from exhausting Vertex AI API quotas.
- **Database Protection**: Storage remains strictly within Firestore documents (< 1 MB ceiling), avoiding external sidecar overhead.
- **Analysis Latency**: End-to-end tactical scheme analysis with video ingestion must complete within a P95 latency threshold of ≤ 20,000 ms per snap.

### 3. Reliability & Rollout Safety
- **Fail-Closed Fallback (Non-Starvation)**: If video subclip ingestion fails or times out, the pipeline cleanly falls back to 12-frame static analysis without aborting the snap batch.
- **Backward Compatibility**: All new fields (`frameDeltaCitations`) initialize as optional/nullable with default `'UNKNOWN'` or `[]`, ensuring legacy snap records deserialize without error.
- **Phased Rollout Flag**: The dynamic scheme feature is guarded by feature flag `VQC_ENABLE_DYNAMIC_TACTICAL=false` by default until gold evaluation sets are fully calibrated.

---

## Detailed Implementation Plan

The implementation is structured into 4 sequential, test-bracketed phases to preserve continuous compilation and regression resistance.

### Phase 1: Domain Models, Schemas & Anchor Constants

#### 1. [`server/types/football.ts`](../../server/types/football.ts) (Modify)
- **Scope**: Core Domain Model & TypeScript Interfaces
- **Proposed Changes**:
  - Export `CANONICAL_MILESTONE_OFFSETS_SECONDS = [0.0, 0.25, 0.50, 0.75, 1.0, 1.5, 2.0, 3.0] as const`.
  - Export interface `FrameDeltaCitation`:
    ```typescript
    export interface FrameDeltaCitation {
      startFrameOffsetSeconds: number;
      endFrameOffsetSeconds: number;
      observedEntity: string;
      kinematicObservation: string;
      evidenceStatus: 'PROVISIONAL_MODEL_CITED';
    }
    ```
  - Augment `TacticalAnalysis` and `SnapMaster` with optional field `frameDeltaCitations?: FrameDeltaCitation[]`.
  - Reuse canonical `PassConcept`, `CoverageCall`, and `PassProtection` (no duplicate types).
- **Rationale**: Establishes type-safe evidence citations while preserving existing domain contracts.

#### 2. [`server/schemas/footballSchemas.ts`](../../server/schemas/footballSchemas.ts) (Modify)
- **Scope**: Zod Schemas & Vertex AI Structured Output Definitions
- **Proposed Changes**:
  - Export `FrameDeltaCitationSchema = z.object({ ... })`.
  - Augment `TacticalAnalystResponseSchema` (Zod) and `TacticalAnalystVertexResponseSchema` (`@google/genai` `Schema`) with `frameDeltaCitations: z.array(FrameDeltaCitationSchema).optional().default([])`.
- **Rationale**: Enforces structured response validation on Gemini 3.1 Pro Preview outputs.

* **Phase 1 Checkpoint**: `npm run lint` (`tsc --noEmit`) and `npm test` must pass with 0 errors.

---

### Phase 2: Multimodal Video Ingestion, Prompting & Resilient Fallback

#### 3. [`server/prompts/tacticalAnalyst.ts`](../../server/prompts/tacticalAnalyst.ts) (Modify)
- **Scope**: Specialist Agent Prompt Curriculum
- **Proposed Changes**:
  - Increment version to `PROMPT_VERSION = 'VQC-8.0.0-DYNAMIC-SCHEMES'`.
  - Inject explicit instructions for video timeline milestone anchoring (`T+0.00s` to `T+3.00s`) and structured `frameDeltaCitations` output.
- **Rationale**: Guides the model to produce verifiable frame-delta keys from video attention.

#### 4. [`server/ai/geminiClient.ts`](../../server/ai/geminiClient.ts) (Modify)
- **Scope**: Multimodal AI Orchestrator & Inline Censorship Gate
- **Proposed Changes**:
  - In `runTacticalAnalyst`:
    - Check feature flag `process.env.VQC_ENABLE_DYNAMIC_TACTICAL === 'true' && Boolean(snap.snapClipGcsUri)`.
    - If active, pass `{ snap, includeVideo: true, includeFrames: false }` to `buildMediaParts`.
    - Catch video timeout / HTTP 429 quota errors and retry automatically with `{ snap, includeVideo: false, includeFrames: true }`, tagging `aiLineage.semanticValidationWarnings` with `'VIDEO_INGESTION_FALLBACK_STATIC'`.
  - Update inline censorship gate (lines 1173–1190) to whitelist observations accompanied by valid `FrameDeltaCitation` records under status `'PROVISIONAL_MODEL_CITED'`.
- **Rationale**: Activates video ingestion with resilient fallback and resolves false-positive redaction.

* **Phase 2 Checkpoint**: Unit test verifying `runTacticalAnalyst` fallback behavior and structured citation parsing.

---

### Phase 3: Headless Benchmark Engine & Test Fixtures

#### 5. `tests/fixtures/tactical_gold_benchmark.json` (Create)
- **Scope**: Gold Benchmark Test Dataset
- **Proposed Changes**:
  - Create static JSON fixture containing 50 coach-verified snap reference cards partitioned into `DEVELOPMENT` (25 snaps) and `HOLDOUT` (25 snaps) with verified `passConcept`, `coverage`, and `protection`.
- **Rationale**: Provides offline ground truth for regression testing without network dependencies.

#### 6. [`server/analytics/tacticalSchemeBenchmark.ts`](../../server/analytics/tacticalSchemeBenchmark.ts) (Create)
- **Scope**: Headless Benchmark Engine
- **Proposed Changes**:
  - Define `CoachTacticalReference` interface (`snapId`, `ownerId`, `passConcept`, `coverage`, `protection`, `partition`, `provenance`).
  - Implement `computeTacticalSchemeBenchmark(snaps: SnapMaster[], references: CoachTacticalReference[]): TacticalBenchmarkReport`.
  - Calculate exact agreement, coverage family concordance (`COVER_RULE_TO_FAMILY_MAP`), and protection type accuracy.
- **Rationale**: Reuses the architecture of `formationBenchmark.ts` for objective tactical scheme evaluation.

#### 7. `scripts/benchmark-tactical-schemes.ts` (Create)
- **Scope**: CLI Benchmark Runner Script
- **Proposed Changes**:
  - Standalone script loading fixtures from `tests/fixtures/tactical_gold_benchmark.json`, executing `computeTacticalSchemeBenchmark`, and formatting an ASCII scorecard with pass/fail evaluation gates.
- **Rationale**: Powers automated CI/CD benchmark verification.

#### 8. [`package.json`](../../package.json) (Modify)
- **Scope**: Script Registry
- **Proposed Changes**:
  - Register `"test:benchmark:tactical": "tsx scripts/benchmark-tactical-schemes.ts"`.
- **Rationale**: Provides canonical npm command per project harness.

* **Phase 3 Checkpoint**: `npm run test:benchmark:tactical` executes cleanly in terminal.

---

### Phase 4: API Endpoints, Frontend Telemetry & Verification Suite

#### 9. [`server/db/firestoreRepository.ts`](../../server/db/firestoreRepository.ts) (Modify)
- **Scope**: Persistence Layer
- **Proposed Changes**:
  - Add `saveCoachTacticalReference(ref: CoachTacticalReference): Promise<void>`.
  - Add `getCoachTacticalReferences(ownerId: string): Promise<CoachTacticalReference[]>`.
- **Rationale**: Persists coach gold references under multi-tenant scoping.

#### 10. [`server/routes/api.ts`](../../server/routes/api.ts) (Modify)
- **Scope**: REST API Endpoints
- **Proposed Changes**:
  - Mount `GET /api/benchmark/tactical-schemes` returning cached benchmark metrics.
  - Mount `POST /api/snaps/:id/coach-tactical-references` to record coach ground truth.
- **Rationale**: Standardized REST endpoints matching existing `/benchmark/formation` routes.

#### 11. [`src/api/client.ts`](../../src/api/client.ts) (Modify)
- **Scope**: Frontend API Client Helper
- **Proposed Changes**:
  - Export `getTacticalSchemeBenchmark(): Promise<TacticalBenchmarkReport>`.
- **Rationale**: Type-safe frontend client consumption.

#### 12. [`src/pages/BenchmarkCenter.tsx`](../../src/pages/BenchmarkCenter.tsx) (Modify)
- **Scope**: Frontend Benchmark Dashboard
- **Proposed Changes**:
  - Add tab discriminator state: `activeTab: 'FORMATIONS' | 'DYNAMIC_SCHEMES'`.
  - Render KPI cards for Route Concept Agreement, Coverage Match Concordance, and Protection Accuracy.
- **Rationale**: Gives coaches and engineers visual oversight into scheme performance.

#### 13. `tests/tacticalSchemeBenchmark.test.ts` (Create)
- **Scope**: Automated Test Suite
- **Proposed Changes**:
  - Test `FrameDeltaCitationSchema` validation.
  - Test inline censorship gate bypass for cited observations.
  - Test static fallback behavior on video timeout.
  - Test benchmark calculation math across development and holdout splits.
- **Rationale**: Enforces invariant preservation and regression resistance.

#### 14. [`docs/architecture.md`](../../docs/architecture.md) (Modify)
- **Scope**: Architecture Documentation
- **Proposed Changes**:
  - Document multimodal video ingestion, fallback interceptor, and scheme benchmarking.
- **Rationale**: Keeps repository architecture documentation in sync with production code.

* **Phase 4 Checkpoint**: `npm run build && npm test` passes with 0 errors.

---

## Verification Plan

- **Lint & Typecheck**: `npm run lint` (`tsc --noEmit`) must complete with 0 errors.
- **Unit & Integration Tests**: `npm test` (`tsx --test tests/*.test.ts`) must pass with 100% success across all existing suites plus `tacticalSchemeBenchmark.test.ts`.
- **Benchmark Regression Thresholds**:
  - Route Concept Agreement on Holdout: ≥ 85%
  - Coverage Match Concordance on Holdout: ≥ 80%
  - Pass Protection Type Accuracy: ≥ 82%
  - Zero-Fabrication Invariant: 0 ungrounded claims promoted to `CONFIRMED`.
- **Latency & Quota Smoke**: Verify P95 latency remains ≤ 20,000 ms per snap and token consumption remains ≤ 10,000 tokens per call during single-game batch execution.
