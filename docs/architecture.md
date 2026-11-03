# VQC Football Intelligence — Architecture & System Design

## System Overview

VQC combines a modern single-page web interface with a high-performance Express/Node.js backend, Google Cloud native services, multimodal Gemini LLM agents, and local media processing binaries.

```mermaid
graph TD
    UI[Frontend: React 19 + Vite 6 + Tailwind v4] <--> API[Backend: Express 4 TypeScript server.ts]
    API <--> GCS[Google Cloud Storage gs://analise-de-videos-vqc]
    API <--> FS[Firebase Firestore Database]
    API <--> AI[Vertex AI Gemini Multimodal API]
    API <--> Media[ffmpeg / ffprobe / Python Offline Processing]
    API <--> Export[Excel Export Service V4 / V5]
```

## Directory Structure & Responsibilities

- **`src/`**: Frontend React application
  - `components/`: UI components (FilmPlayer, VideoUploadZone, Navigation, etc.)
  - `pages/`: Route views (FilmRoom, Tendencies, PatternLab, Vulnerabilities, GamePlan, Players)
  - `services/`: Client-side services (resumable uploader, API client)
- **`server/`**: Backend Express architecture
  - `routes/`: API endpoint definitions (`api.ts`)
  - `services/`: Cloud storage, video processing (`ffmpeg`/`ffprobe`), cleanup, export
  - `ai/`: Gemini multimodal client, semantic validator, claim validator, agent prompts
  - `analytics/`: Tendency engine, vulnerability engine, game plan engine
  - `db/`: Firestore repository and migration services
- **`scripts/`**: Automation and verification
  - Offline video annotation (`annotate-tracking-clip-anchor-offline.py`)
  - Smoke tests, release packaging, curriculum builders
- **`tests/`**: Comprehensive automated test suites (Milestone 1, Hardening, Memory, Curriculum, Comprehensive v7.2.1)

## Data & Security Boundaries

- **Authentication**: Firebase Authentication. All client requests pass `Authorization: Bearer <token>` headers (tokens never appear in URL query strings).
- **GCS Media Streaming**: Secure V4 signed URLs with bounded expiry for video streams and high-resolution frames.
- **State Machine**: Strict transition lifecycle:
  `UPLOADED` → `PROCESSING_MEDIA` → `MEDIA_READY` | `MEDIA_PROCESSING_FAILED`  
  `AI_PENDING` → `AI_PROCESSING` → `AI_READY` | `AI_FAILED`

## Dynamic Tactical Intelligence & Scheme Benchmarking (v8.0)

### Native Multimodal Video Ingestion
The Tactical Analyst agent (`GeminiAIService.runTacticalAnalyst`) processes dynamic post-snap action via native subclip video ingestion (`includeVideo: true, includeFrames: false`) on Gemini 3.1 Pro Preview (`gemini-3.1-pro-preview-custom-001`). Rather than relying solely on static pre-snap frames, the multimodal stream provides direct visual reasoning over:
- Route concept stem-and-break declarations (e.g. DAGGER, SMASH, FLOOD, SHALLOW CROSS).
- Split-field match coverage safety rotations and leverage adjustments (e.g. Cover 4 MOD, 2-Read / Palms, Cover 3 Match).
- Pass protection schemes and slide calls (e.g. FULL SLIDE, HALF-SLIDE, BOB, 5-MAN).

Continuous video is **opt-in**: it is attached only when `VQC_ENABLE_DYNAMIC_TACTICAL=true` (exact value; sampling `VQC_TACTICAL_VIDEO_FPS`, integer 1-24, default 4) and the snap has a `gs://` sub-clip. It adds paid Vertex input on top of the canonical frames, so enabling it needs the owner's cost authorization. By default the analyst reads the canonical timestamped frames alone and abstains on temporal behavior they cannot establish.

### Milestone Text Anchoring & Frame-Delta Citations
To preserve the **Zero-Fabrication Invariant** while enabling kinematic analysis:
- **Canonical Milestone Anchors**: `CANONICAL_MILESTONE_OFFSETS_SECONDS` (`[0.0, 0.25, 0.50, 0.75, 1.0, 1.5, 2.0, 3.0]` seconds relative to snap).
- **Structured FrameDeltaCitation**:
  ```ts
  interface FrameDeltaCitation {
    startFrameOffsetSeconds: number;
    endFrameOffsetSeconds: number;
    observedEntity: string;
    kinematicObservation: string;
    evidenceStatus: 'PROVISIONAL_MODEL_CITED';
  }
  ```
- **Inline Censorship Gate Whitelisting**: If a model observation is accompanied by a valid, timestamped `FrameDeltaCitation`, the observation passes the inline gate without synthetic fallback masking, maintaining full lineage. AI self-attestation is strictly tagged `PROVISIONAL_MODEL_CITED` and never elevated to confirmed ground truth without independent coach verification.

### Tactical Scheme Benchmark Engine
- **Headless Evaluator**: `server/analytics/tacticalSchemeBenchmark.ts` computes agreement rates across `passConcept`, `coverage`, `coverageFamily`, and `protection`.
- **Split-Field Coverage Family Normalization**: `COVERAGE_RULE_TO_FAMILY_MAP` resolves nuanced coverage techniques into root families (`COVER_0`, `COVER_1`, `COVER_2`, `COVER_3`, `COVER_4`, `COVER_6`) to reward scheme-accurate matching.
- **Partitioning & Verification Gates**: Data is partitioned into `DEVELOPMENT` and `HOLDOUT`. Production promotion requires passing holdout gates:
  - Route Concept Agreement: $\ge 85.0\%$
  - Coverage Family Match: $\ge 80.0\%$
  - Pass Protection Match: $\ge 80.0\%$
- **Storage & Inspection**: Frame-delta citations persist directly on `SnapMaster.frameDeltaCitations` in Firestore. Ground-truth references are managed via `CoachTacticalReference` records, surfaced via `GET /api/benchmark/tactical-schemes` and visualised in `src/pages/BenchmarkCenter.tsx`.



## Adaptive Formation Counter-Matrix & Multi-Team Scouting Platform (v8.1)

### Multi-Tenant Organization & RBAC Model
The platform introduces first-class multi-tenancy partitioned under `/teams/{teamId}` with role-based access control (RBAC):
- **Domain Entities**: `Team`, `TeamMembership`, `TeamPlaybook`, `PlaybookCall`, `FormationCounterRule`, `FormationCounterCard`, `ScoutPacket`.
- **RBAC Roles**:
  - `HEAD_COACH`: Staff role management, full playbook editing, check overrides, and game plan publication.
  - `COORDINATOR`: Playbook editing, formation check overrides, and game plan publication.
  - `POSITION_COACH`: Film review, unit-specific notes, and player assignment tagging.
  - `SCOUT`: Film ingestion, snap clipping, and AI quality control tagging.
  - `PLAYER`: Read-only access to published opponent matchup scout packets.
- **Tenancy Enforcement & Invariant P0-02**:
  - Downstream of `requireAuth`, the `requireTeamAuth(allowedRoles?)` middleware verifies membership in `/teams/{teamId}/memberships/{uid}` and attaches `req.teamContext`.
  - IDOR prevention enforces that mutated payload `body.teamId === req.teamContext.teamId`.
  - Client writes to Firestore remain strictly forbidden (`allow create, update, delete: if false;`). Tenant isolation on reads is enforced via `request.auth.token.teamId`.

### Deterministic Formation Counter-Matrix Engine
`FormationCounterMatrixEngine` indexes an opponent's scout film by structural pre-snap triggers and pairs them with installed team answers:
- **Audited Snap Filter**: Strictly filters by `s.auditVerified === true && ['VALIDATED', 'RECLASSIFIED'].includes(s.qcStatus) && s.useInAnalytics !== 'NO' && ['RUN', 'PASS'].includes(s.playType)`.
- **Signature Grouping**: Groups snaps into composite signatures `(offensivePersonnel, formationFamily, backfield, strength)`.
- **Hierarchical Rollup ($N < 3$)**: If a granular cluster has $N < 3$, metrics roll up to `(offensivePersonnel, formationFamily)` while preserving exact snap citations and setting `sampleSizeAlert: true`.
- **Statistical Lift**: Computes $P(\text{RUN} \mid \text{Formation}) / P(\text{RUN} \mid \text{Overall})$.
- **Hat-on-a-Hat 8-Gap Solver**: Reusable analytical engine (`server/analytics/boxAdvantage.ts`) calculates box blocker-to-defender ratio ($N_{\text{blockers}} - N_{\text{defenders}}$) and maps leverages across Over, Under, Tite, Bear, and Odd fronts.
- **Automated Conflict Detection**:
  - **High-Threat Run Alert**: Triggered when a formation presents a `LIGHT_BOX` while the opponent's run tendency $\ge 55\%$.
  - **Unaccounted Gap Conflict**: Triggered when an attached Tight End creates a D-gap unassigned to any line or apex defender.
- **Playbook Grounding**: Matches against installed `TeamPlaybook` rules (rule override $\to$ family rule $\to$ personnel default $\to$ base system $\to$ `UNASSIGNED`).
