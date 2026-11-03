# EGM Goldfish Review: Consolidated Audit Report
**Target Document**: [`docs/designs/formation_counter_matrix_multi_team.md`](file:///c:/Users/hygor/Downloads/vqc/docs/designs/formation_counter_matrix_multi_team.md)  
**Date**: 2026-10-28  
**Audit Protocol**: EGM Uninterrupted Full Flow (Stages 5, 6, 7, 9)  
**Reviewers Represented**:
- `egm-zoom-out` (Skeptical Architect — High-Altitude Simplicity & YAGNI)
- `egm-comprehension` (Naive Reader — Comprehension & Precision)
- `egm-design` (Hostile Design Critic — Architecture & Threat Modeling)
- `egm-structural` (Structural Layout Validator — Blueprint & Formatting)
- `egm-style` (Technical Copy Editor — Style & Plain English)
- `egm-implementation-readiness` (Pragmatic Tech Lead — Execution Feasibility)
- `egm-codebase-details` (Pedantic Codebase Details Auditor — Code Fidelity)

---

## Executive Summary

The proposed **Adaptive Formation Counter-Matrix & Multi-Team Platform** addresses a critical operational coaching need: mapping opponent formation geometries directly to installed defensive counters, run-fit conflict warnings, and game-day call sheets.

However, the independent Goldfish audit surfaced **7 Blockers**, **11 Major Issues**, and **5 Nits**. The primary systemic flaw is **monolithic scope conflation**: attempting to bundle deep tactical football analysis with an enterprise SaaS administrative overhaul (5-role RBAC, invitations, organization nesting, and mobile player portals). In addition, several proposed components duplicate logic that already exists in the repository (specifically the 8-gap Hat-on-a-Hat box solver in `TacticalField2D.tsx` and the `teamId` attribute on `SnapMaster`), while introducing collection path contradictions and direct client-write security violations against project invariant **P0-02**.

---

## Actionable Findings by Priority

### 🔴 Blockers (Must Resolve Before Implementation)

| ID | Title | Affected Scope | Root Cause & Resolution |
| :--- | :--- | :--- | :--- |
| **B1** | **Firestore Path Contradiction & Route Mismatch** | Lines 103–109, 145, 343, 362–365 | Document diagrams root `/teams/{teamId}`, but lines 145 & 343 mandate `/organizations/{orgId}/teams/{teamId}`, while API routes omit `:orgId`. **Fix**: Standardize on root `/teams/{teamId}` with `orgId?: string` as a document attribute. |
| **B2** | **8-Gap Solver Contract Mismatch (Missing D-Gaps)** | Lines 168–175, 226, 358 | Text mandates verifying 8 gaps (`A_L` through `D_R`), but `PlaybookCall.gapAssignments` only defines 6 gaps (`A_L` through `C_R`), permanently dropping tight-end edge containment. **Fix**: Expand `PlaybookCall.gapAssignments` to declare all 8 gap keys (`A_L, B_L, A_R, B_R, C_L, C_R, D_L, D_R`). |
| **B3** | **Security Rules Direct Client-Write Contradiction (P0-02)** | Lines 146, 323 | Claimed `firestore.rules` would allow client writes partitioned by `teamId`. In VQC, all domain collections enforce `allow create, update, delete: if false;`. **Fix**: Clarify that client writes remain strictly disabled; multi-tenant rules apply only to reads, while mutation RBAC is enforced in server middleware `teamAuth.ts`. |
| **B4** | **Non-Existent `geometry` and Event Properties on `SnapMaster`** | Lines 346, 350 | `SnapMaster` does not have a string property `geometry` (it has `formationFamily` and `formationGeometry` object). It also lacks event-level fields `targetedReceiver` and `primaryRunningBack`. **Fix**: Correct the composite signature to `${offensivePersonnel}_${formationFamily}_${backfield}_${strength}` and source player targets from `RawObservation` / `PlayerProfile`. |
| **B5** | **Missing Root `TeamPlaybook` Interface & DTO Storage Contracts** | Lines 319, 340, 362 | The design defines child items (`PlaybookCall`, `FormationCounterRule`) but omits the root `TeamPlaybook` container interface, leaving storage structure and API request payloads undefined. **Fix**: Formally specify `TeamPlaybook` with embedded or subcollection arrays and define request schemas. |
| **B6** | **Missing Repository Method for Team/Opponent Snap Queries** | Lines 322, 346, 363 | Existing repository methods only query snaps by `ownerId`. The plan lacks `getSnapsByTeamAndOpponent(teamId, opponent)`. **Fix**: Add `getSnapsByTeamAndOpponent` to `FirestoreRepository` inventory and Phase 1 tasks. |
| **B7** | **Monolithic Scope Conflation & YAGNI Violation** | Lines 99–148, 255–264, 316–333 | Welds tactical coaching features to enterprise multi-tenant administrative overhead (organizations, memberships, 5 RBAC roles, invite flows, `TeamSettings.tsx`, mobile player views). **Fix**: Decouple administrative SaaS overhead. Leverage existing `teamId` on `SnapMaster` and `req.user.teamId` for data partitioning, focusing this RFC strictly on the tactical formation counter engine. |

---

### 🟡 Major Findings (Architectural, Algorithmic & Structural)

| ID | Title | Affected Scope | Root Cause & Resolution |
| :--- | :--- | :--- | :--- |
| **M1** | **Reinventing the 8-Gap Solver (Codebase Reuse)** | Lines 201–208, 324, 354–358 | The 8-gap spatial assignment and Hat-on-a-Hat box advantage solver is already fully implemented in `src/components/field/TacticalField2D.tsx` and tested in `tests/gap-matrix.test.ts`. **Fix**: Extract this solver into `server/analytics/boxAdvantage.ts` as a single shared source of truth. |
| **M2** | **Insecure Direct Object Reference (IDOR) on Playbooks** | Lines 178–193, 257–263 | Endpoints accept client-supplied `teamId` and `playbookId` without verifying parent-child ownership, risking cross-team tampering. **Fix**: Enforce in middleware and Zod that `body.teamId` is strictly bound to `req.teamContext.teamId` and verify playbook ownership in Firestore. |
| **M3** | **Missing `src/App.tsx` in Inventory & Undefined Client State** | Lines 329, 373 | VQC routes views via `AppTab` in `src/App.tsx`. Adding views without modifying `src/App.tsx` leaves them unmounted and unreachable. **Fix**: Add `src/App.tsx` to File Modification Inventory and define team context state. |
| **M4** | **Omission of Audited Snap Eligibility Filters (Zero-Fabrication)** | Lines 346–350 | Tendencies are calculated without filtering out unverified, media-failed, or `useInAnalytics === 'NO'` snaps. **Fix**: Mandate standard snap eligibility predicate (`auditVerified`, `qcStatus in ['VALIDATED', 'RECLASSIFIED']`). |
| **M5** | **Combinatorial Over-Partitioning & Sample Starvation** | Lines 213–219, 230–250 | Rigid 4-tuple creates micro-clusters where 70%+ of buckets have $N=1$, showing misleading 100% tendencies. **Fix**: Implement hierarchical rollup to formation family when $N < 3$ and add `sampleSizeAlert: boolean`. |
| **M6** | **Synchronous Event-Loop Blocking & Caching** | Lines 201–210, 259 | Computing matrix synchronously on every `GET` request will block Node's single-threaded event loop. **Fix**: Materialize matchup snapshots under `/teams/{teamId}/gamePlans` or cache with cache-invalidation on new snap ingestion. |
| **M7** | **Unauthenticated Video Media Egress on Mobile Scout Packets** | Lines 88–94, 261 | Returning raw video URLs across 25+ formations crashes mobile browser memory and leaks film. **Fix**: Return lightweight card metadata with lazy-loaded, short-lived signed URLs on-demand. |
| **M8** | **Playbook Initialization Deadlock & Null-State Behavior** | Lines 138, 220–222 | When a team has no active playbook, the engine has no fallback and crashes or fabricates defaults. **Fix**: Ship built-in standard defensive presets (e.g. 4-2-5 Over Quarters) and return `UNASSIGNED` with `requiresPlaybookInstall: true` if unconfigured. |
| **M9** | **Structural Blueprint Layout Defects** | Lines 22, 64–68, 97, 201–210 | `## Open Questions` placed prematurely before CUJs; unquoted `&` in Mermaid diagrams; non-standard headers (`## The Problem`, `## Technical Plan (Architecture)`). **Fix**: Relocate Open Questions to the end, quote Mermaid node labels, standardize headers, and add explicit RBAC table. |
| **M10** | **Statistical Metric "Lift" Undefined & Threshold Conflict** | Lines 42, 204, 225, 357 | "Lift" formula not defined; `LIGHT_BOX` run threat threshold contradictory (50% vs 60%). **Fix**: Define Lift formula explicitly and harmonize threshold to `RUN_THREAT_MIN_PCT = 0.55`. |
| **M11** | **Separation of Mutation DTO Schemas (`mutationDtoSchemas.ts`)** | Lines 320, 341 | Client request validation schemas belong in `server/schemas/mutationDtoSchemas.ts`, not `footballSchemas.ts`. **Fix**: Route client request validation DTOs to `mutationDtoSchemas.ts`. |

---

### 🟢 Nit Findings (Clarity, Conventions & Polish)

| ID | Title | Affected Scope | Root Cause & Resolution |
| :--- | :--- | :--- | :--- |
| **N1** | **Technical Style & Promotional Language** | Lines 28, 60, 80, 269, 296 | Replace promotional phrases ("with one click", "tactically naive", "hardware partition") with objective engineering descriptions. |
| **N2** | **Acknowledge Existing `teamId` on `SnapMaster`** | Lines 319, 340 | `teamId?: string` already exists on `SnapMaster` (line 566); update instructions to focus on index creation and legacy backfills. |
| **N3** | **Handling of Unclassified Formations** | Lines 346, 381 | Group snaps with incomplete formation data under a dedicated `UNCLASSIFIED_FORMATION` card with warning indicators. |
| **N4** | **Seed Data Fixtures in `server/db/seedData.ts`** | Section 1, Phase 5 | Add `SEED_PLAYBOOKS` and `SEED_COUNTER_RULES` (4-2-5 Base) to `server/db/seedData.ts` to ensure fresh developer onboarding passes. |
| **N5** | **Heading Formatting, Dividers & Link Polish** | Lines 117, 144, 211, 268 | Remove trailing colons from headings, standardize dividers to `---`, and link symbols to code locations. |

---

## Traceability Matrix

| Reviewer Persona | Raw Finding Ref | Consolidated Item | Final Classification |
| :--- | :--- | :--- | :--- |
| `egm-comprehension` | Finding 1 (Firestore Paths) | **B1** | 🔴 Blocker |
| `egm-comprehension` | Finding 2 (Missing D-Gaps) | **B2** | 🔴 Blocker |
| `egm-comprehension` | Finding 3 (Lift Formula) | **M10** | 🟡 Major |
| `egm-comprehension` | Finding 4 (Undefined Types) | **N5** | 🟢 Nit |
| `egm-comprehension` | Finding 5 (Box Thresholds) | **M10** | 🟡 Major |
| `egm-comprehension` | Finding 6 (Custom Claims) | **M2** | 🟡 Major |
| `egm-comprehension` | Finding 7 (Signature Keys) | **B4** | 🔴 Blocker |
| `egm-comprehension` | Finding 8 (Football Jargon) | **N1** | 🟢 Nit |
| `egm-comprehension` | Finding 9 (Legacy Snaps) | **N2** | 🟢 Nit |
| `egm-design` | Finding 1 (Path & Leakage) | **B1**, **M2** | 🔴 Blocker / 🟡 Major |
| `egm-design` | Finding 2 (D-Gaps & Direction) | **B2** | 🔴 Blocker |
| `egm-design` | Finding 3 (Combinatorial Starvation) | **M5** | 🟡 Major |
| `egm-design` | Finding 4 (Synchronous Pipeline) | **M6** | 🟡 Major |
| `egm-design` | Finding 5 (IDOR Vulnerability) | **M2** | 🟡 Major |
| `egm-design` | Finding 6 (Mobile Media Overload) | **M7** | 🟡 Major |
| `egm-design` | Finding 7 (Playbook Null State) | **M8** | 🟡 Major |
| `egm-design` | Finding 8 (Box Threshold & Boundaries) | **M10** | 🟡 Major |
| `egm-zoom-out` | Finding 1 (Scope Conflation / YAGNI) | **B7** | 🔴 Blocker |
| `egm-zoom-out` | Finding 2 (Reinventing 8-Gap Solver) | **M1** | 🟡 Major |
| `egm-zoom-out` | Finding 3 (Playbook Over-Engineering) | **M8** | 🟡 Major |
| `egm-zoom-out` | Finding 4 (Speculative Requirements) | **B7**, **M7** | 🔴 Blocker / 🟡 Major |
| `egm-zoom-out` | Finding 5 (Gap Contradiction) | **B2** | 🔴 Blocker |
| `egm-structural` | Finding 1 (Open Questions Placement) | **M9** | 🟡 Major |
| `egm-structural` | Finding 2 (Mermaid Syntax `&`) | **M9** | 🟡 Major |
| `egm-structural` | Finding 3 (Header Naming) | **M9** | 🟡 Major |
| `egm-structural` | Finding 4 (RBAC Matrix Table) | **M9** | 🟡 Major |
| `egm-structural` | Finding 5 (Heading Colons) | **N5** | 🟢 Nit |
| `egm-structural` | Finding 6 (Divider Syntax) | **N5** | 🟢 Nit |
| `egm-structural` | Finding 7 (Metadata Header) | **N5** | 🟢 Nit |
| `egm-structural` | Finding 8 (Symbol Links) | **N5** | 🟢 Nit |
| `egm-style` | Findings 1–10 (Copy & Jargon) | **N1**, **B7** | 🟢 Nit / 🔴 Blocker |
| `egm-implementation-readiness` | Finding 1 (Collection Paths) | **B1** | 🔴 Blocker |
| `egm-implementation-readiness` | Finding 2 (Missing TeamPlaybook) | **B5** | 🔴 Blocker |
| `egm-implementation-readiness` | Finding 3 (Missing Repository Query) | **B6** | 🔴 Blocker |
| `egm-implementation-readiness` | Finding 4 (8-Gap Contract Mismatch) | **B2** | 🔴 Blocker |
| `egm-implementation-readiness` | Finding 5 (Missing ScoutPacket DTO) | **M7** | 🟡 Major |
| `egm-implementation-readiness` | Finding 6 (Missing `src/App.tsx`) | **M3** | 🟡 Major |
| `egm-implementation-readiness` | Finding 7 (Security Rules vs Admin SDK) | **B3** | 🔴 Blocker |
| `egm-implementation-readiness` | Finding 8 (teamId Redundancy) | **N2** | 🟢 Nit |
| `egm-implementation-readiness` | Finding 9 (Unclassified Formations) | **N3** | 🟢 Nit |
| `egm-implementation-readiness` | Finding 10 (Missing Seed Fixtures) | **N4** | 🟢 Nit |
| `egm-codebase-details` | Finding 1 (Rules Client Direct Write) | **B3** | 🔴 Blocker |
| `egm-codebase-details` | Finding 2 (Partition Path Discrepancy) | **B1** | 🔴 Blocker |
| `egm-codebase-details` | Finding 3 (Non-Existent SnapMaster Props) | **B4** | 🔴 Blocker |
| `egm-codebase-details` | Finding 4 (teamId Already Exists) | **N2** | 🟢 Nit |
| `egm-codebase-details` | Finding 5 (Missing `src/App.tsx`) | **M3** | 🟡 Major |
| `egm-codebase-details` | Finding 6 (Duplication of 8-Gap Solver) | **M1** | 🟡 Major |
| `egm-codebase-details` | Finding 7 (Audited Snap Eligibility) | **M4** | 🟡 Major |
| `egm-codebase-details` | Finding 8 (Middleware Stacking) | **M2** | 🟡 Major |
| `egm-codebase-details` | Finding 9 (Mutation DTOs Separation) | **M11** | 🟡 Major |
| `egm-codebase-details` | Finding 10 (Coverage Literals) | **N5** | 🟢 Nit |

---

## Recommended Next Steps

Para aplicar as remediações aprovadas no documento [`docs/designs/formation_counter_matrix_multi_team.md`](file:///c:/Users/hygor/Downloads/vqc/docs/designs/formation_counter_matrix_multi_team.md), execute o comando de resolução automática:

```markdown
/egm-resolve docs/designs/formation_counter_matrix_multi_team.md
```

