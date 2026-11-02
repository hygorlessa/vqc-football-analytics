# Adaptive Formation Counter-Matrix & Multi-Team Scouting Platform

*   **Author:** VQC Engineering & Coaching Architecture
*   **Status:** Approved / Resolved (EGM Review Complete)
*   **Date:** 2026-10-28
*   **Reviewers:** EGM Goldfish Review Swarm (`egm-zoom-out`, `egm-comprehension`, `egm-design`, `egm-structural`, `egm-style`, `egm-implementation-readiness`, `egm-codebase-details`)
*   **Target Milestone:** Milestone 3 (Formation Counter-Matrix & Team Workspaces)

---

## Overview

Football coaching staffs spend 20 to 30 hours per game week breaking down opponent film to answer one fundamental operational question: *When the opponent comes out in formation X, what is our installed answer, what are their primary tendencies from that look, and who has the conflict?*

While VQC currently analyzes discrete snaps, extracts post-snap schemes, and calculates statistical tendencies, two structural deficiencies prevent it from operating as a complete game-planning platform across multiple teams:

1.  **Absence of an Explicit Formation Counter-Matrix**: The existing `GamePlanEngine` outputs high-level situational cards (e.g. 3rd Down & 4-6) rather than an actionable, formation-indexed defensive/offensive call sheet that pairs every opponent alignment geometry with an installed counter, run-fit assignment, and pass coverage check.
2.  **Single-User / Flat Tenancy Architecture**: The current storage model indexes snaps strictly by `ownerId: string`. There is no first-class representation of `Team`, `Program`, `StaffRole` (Coordinator, Position Coach, Scout, Player), or team-scoped playbook libraries. Expanding the product to multiple coaching staffs requires strict tenant isolation, role-based access control (RBAC), and team-specific playbook grounding to ensure recommendations only propose plays that the specific coaching staff actually runs.

This design specifies the **Adaptive Formation Counter-Matrix** and the **Multi-Team Scouting Architecture** to turn raw film breakdowns into actionable, team-tailored game plans across multiple organizations.

---

## Problem Statement

### 1. The Formation-to-Answer Disconnect
Coaches do not call plays based solely on down-and-distance; they match defensive checks and offensive designs to specific pre-snap structural triggers:
- If the opponent lines up in `21P Trips Right` (`21P` = 2 Running Backs, 1 Tight End), the defense must automatically determine whether to play Over or Under front, who sets the edge against outside zone, and whether to play Palms or Cover 3 Sky to the 3-receiver side.
- No existing automated pipeline ingests an opponent's formation catalog and generates a counter-sheet with automated gap and leverage conflict detection. Coaches must manually cross-reference VQC's tendency tables with their own paper playbook sheets.

### 2. Lack of Playbook Grounding
Generic AI recommendations often suggest concepts that a team does not run (e.g. suggesting an Odd Front Tite Mint check to an Under 4-3 coaching staff, or proposing a Dagger concept to a Triple Option offense). Without an explicit **Team Playbook Install Schema**, recommendations risk proposing uninstalled plays that lack coaching trust.

### 3. Multi-Team Tenancy & Scouting Privacy Risks
Coaching staffs consider their scouting reports, self-scout film, and game plans to be confidential intellectual property. The current flat Firestore schema lacks organizational partitioning:
- If Coach A and Coach B both scout the same opponent, their annotations, custom tendencies, and tactical counter-sheets must be completely isolated.
- Coaches need to delegate film tagging and scout card preparation to assistants and student scouts without granting full administrative privileges or export rights.

> [!NOTE]
> **Football Personnel Notation Glossary**:
> - Personnel groupings are coded as `[RB count][TE count]P`. Remaining non-QB offensive skill players are Wide Receivers ($5 - \text{RB} - \text{TE}$).
> - `11P`: 1 RB, 1 TE, 3 WR (Standard spread/pro personnel).
> - `12P`: 1 RB, 2 TE, 2 WR (Ace/Heavy surface).
> - `21P`: 2 RB, 1 TE, 2 WR (Two-back personnel).
> - `20P`: 2 RB, 0 TE, 3 WR (Pistol/Split-back spread).
> - `10P`: 1 RB, 0 TE, 4 WR (Four-wide spread).

---

## Goals

1.  **Deterministic Formation Counter-Matrix**: Build a matrix engine that indexes every unique formation signature (`personnel`, `formationFamily`, `backfield`, `strength`) observed in an opponent's scout film and pairs it with:
    - Top opponent play tendencies (run concept, pass concept, primary target) with sample size and lift.
    - Assigned team defensive front, strength call, coverage check, and run-fit conflict warning.
    - Verified snap lineage backing every recommendation.
2.  **Team Playbook Grounding Engine**: Implement a structured `TeamPlaybook` domain model allowing coaches to register their installed base fronts, coverages, blitz packages, and gap assignments, pre-seeded with standard system presets (e.g. "4-2-5 Over Quarters", "3-4 Under Cover 3"). All game-plan suggestions must strictly constrain themselves to this registered vocabulary.
3.  **Multi-Tenant Workspace & RBAC**: Establish strict organizational boundaries (`Team` -> `Membership`) with 5 standard roles:
    - `HEAD_COACH`: Full administrative access, staff invitation, playbook authoring, game plan publication.
    - `COORDINATOR`: Playbook authoring, formation check overrides, game plan publication.
    - `POSITION_COACH`: Film review, unit game-plan notes, player assignment tagging.
    - `SCOUT`: Snap tagging, quality control, data entry.
    - `PLAYER`: Read-only access to published matchup scout packets and assigned cutups.
4.  **Zero-Fabrication Matchup Scouting Packets**: Automated generation of printable and interactive opponent scouting packets featuring 2D formation diagrams, tendency percentages, top player alerts, and lazy-loaded video cutup bookmarks.

---

## Non-Goals

1.  **Live In-Game Sideline Play Calling**: This system is designed for weekly pre-game preparation, scout meetings, and self-scouting. It is not an in-game headset assistant.
2.  **Automated Play-Calling Replacement**: The engine suggests optimal counters and highlights conflicts; it never replaces human coaching judgment or overrides coach game-day calls.
3.  **Cross-Team Game Film Pooling without Consent**: Film uploaded by one team remains strictly private to that team unless an explicit mutual film exchange (inter-program trade) protocol is authenticated by both head coaches.
4.  **Full Physics Simulation**: We do not run physical simulation models; tactical matching evaluates spatial alignments, gap assignments, and coverage rules.
5.  **Autonomous Native Mobile Applications**: Native iOS/Android apps are out of scope; player scout packet viewing is supported via standard mobile web browsers.

---

## Critical User Journeys (CUJs)

### CUJ 1: Coordinator Builds Formation Counter Rules
- **Given**: Defensive Coordinator logs in with `COORDINATOR` role for team "Locomotiva" and has an active 4-2-5 Base playbook installed.
- **When**: Coordinator navigates to the Opponent Matchup Center for upcoming opponent "Spartans" and opens the **Formation Counter-Matrix**.
- **Then**: The engine displays all unique formations Spartans ran in their last 4 games, sorted by frequency. For each formation (e.g. `11P Trey Open`), the system shows:
  - Opponent top run and pass tendencies with success rates.
  - Default team base check (e.g. Over Front + 2-Read / Palms Coverage).
  - An interactive 8-gap fit warning highlighting if the boundary B-gap is vulnerable to QB counter.
  - The Coordinator can override the check to "Cover 3 Sky" and save it to the team's official game plan.

### CUJ 2: Scout Ingests Film with Multi-Tenant Isolation
- **Given**: Assistant coach / student scout logs in with `SCOUT` role under team "Locomotiva".
- **When**: Scout uploads game film, clips snaps, and runs automated taggers.
- **Then**: Every created snap is strictly tagged with `teamId: "locomotiva_2026"`. The scout can annotate and run AI QC, but the UI disables playbook rule editing and prevents publishing the finalized game plan. No data or video references leak to other teams on the platform.

### CUJ 3: Player Reviews Weekly Matchup Scout Packet
- **Given**: Starting Safety logs into VQC on a mobile browser with `PLAYER` role.
- **When**: Safety opens the published Week 4 Game Plan.
- **Then**: Safety sees a simplified, mobile-responsive Call Sheet grouped by opponent formation. Tapping `20P 2x2 Pistol` shows:
  - Lightweight poster thumbnail and tendency breakdown ("Run alert: 82% Zone Read to the boundary").
  - Their specific coverage responsibility ("Apex player: carry #2 vertical, re-route #1 if underneath").
  - On-demand, lazy-loaded 3-second video clips of opponent running their primary concept.

---

## Technical Architecture

### 1. Multi-Tenant Organization & Access Control Model

To preserve backward compatibility with existing Firestore root collections (`/snaps`, `/games`, `/gameAuditJobs`) while adding multi-tenant team capabilities, we retain root document collections with indexed `teamId` fields, while nesting team-specific configuration under `/teams`:

```text
/teams/{teamId}
  ├── memberships/{userId}        (maps userId -> TeamStaffRole)
  ├── playbooks/{playbookId}      (team playbook installs)
  └── gamePlans/{gamePlanId}      (published team game plans)

/games/{gameId}                   (existing root collection, indexed with teamId)
/snaps/{snapId}                   (existing root collection, indexed with teamId and opponent)
```

This prevents destructive database migrations and preserves existing queries (`where('ownerId', '==', uid)`), while enabling team-scoped queries (`where('teamId', '==', teamId)`). Legacy snaps lacking a `teamId` fall back to the creator's `ownerId` context without data corruption.

#### Role-Based Access Control (RBAC) Matrix Table

| Operation / Capability | HEAD_COACH | COORDINATOR | POSITION_COACH | SCOUT | PLAYER |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Invite & Manage Staff Roles** | ✅ | ❌ | ❌ | ❌ | ❌ |
| **Create & Edit Playbooks** | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Override Formation Checks** | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Publish Game Plan** | ✅ | ✅ | ❌ | ❌ | ❌ |
| **Tag & Annotate Snaps** | ✅ | ✅ | ✅ | ✅ | ❌ |
| **View Film & QC Queue** | ✅ | ✅ | ✅ | ✅ | ❌ |
| **View Formation Matrix** | ✅ | ✅ | ✅ | ✅ | ❌ |
| **View Published Scout Packet** | ✅ | ✅ | ✅ | ✅ | ✅ |

#### Core Data Interfaces
```typescript
export type TeamStaffRole = 'HEAD_COACH' | 'COORDINATOR' | 'POSITION_COACH' | 'SCOUT' | 'PLAYER';

export interface TeamMembership {
  membershipId: string;
  teamId: string;
  userId: string;
  email: string;
  role: TeamStaffRole;
  unit?: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  status: 'ACTIVE' | 'INVITED' | 'SUSPENDED';
  joinedAt: string;
}

export interface Team {
  teamId: string;
  orgId?: string;
  name: string;
  programLevel: 'PRO' | 'COLLEGE' | 'HIGH_SCHOOL' | 'AMATEUR';
  season: string;
  activeDefensivePlaybookId?: string;
  activeOffensivePlaybookId?: string;
  createdAt: string;
}
```

#### Tenancy Middleware & Security Architecture
- **Server-Side Enforcement**: `requireTeamAuth(allowedRoles?: TeamStaffRole[])`: Express middleware downstream of `requireAuth`. Consumes verified `req.user`, checks user membership in `/teams/{req.params.teamId}/memberships/{req.user.uid}`, and attaches `req.teamContext = { teamId, role }`.
- **IDOR Prevention**: Handlers assert that any mutated payload `body.teamId === req.teamContext.teamId` and verify `playbookId` belongs to the requesting team.
- **Firestore Invariant P0-02**: Client-side writes remain strictly disabled (`allow create, update, delete: if false;`). Firestore security rules enforce tenant isolation on client reads:
  ```firestore
  match /snaps/{snapId} {
    allow read: if isOwner(resource.data) || resource.data.teamId == request.auth.token.teamId;
    allow write: if false;
  }
  ```

---

### 2. Team Playbook & 8-Gap Counter-Rule Domain Model

Coaching staffs register their tactical library so AI recommendations stay grounded in real installs:

```typescript
export interface PlaybookCall {
  callId: string;
  teamId: string;
  playbookId: string;
  name: string; // e.g. "OVER 4 PALMS", "UNDER 3 BUZZ"
  unit: 'DEFENSE' | 'OFFENSE';
  baseFront: DefensiveFront;
  baseCoverage: CoverageCall;
  secondaryCoverage?: CoverageCall;
  blitzPackage?: {
    pressureType: PressureType;
    rusherPositions: string[]; // e.g. ["WILL", "NICKEL"]
  };
  gapAssignments: {
    A_L: string; // e.g. "NOSE"
    B_L: string; // e.g. "WILL"
    C_L: string; // e.g. "DE"
    D_L?: string; // e.g. "SAM" (when tight-end is attached to Left)
    A_R: string; // e.g. "MIKE"
    B_R: string; // e.g. "3-TECH"
    C_R: string; // e.g. "DE"
    D_R?: string; // e.g. "SAM" (when tight-end is attached to Right)
  };
}

export interface FormationCounterRule {
  ruleId: string;
  teamId: string;
  playbookId: string;
  opponentFormationFamily: string; // e.g. "TRIPS", "SPREAD", "BUNCH", "HEAVY"
  personnelGroup?: OffensivePersonnel; // e.g. "11P", "12P", "21P"
  backfieldAlignment?: string; // e.g. "PISTOL", "SHOTGUN_OFFSET", "UNDER_CENTER"
  strengthSide?: 'FIELD' | 'BOUNDARY' | 'LEFT' | 'RIGHT';
  
  // Assigned Answers
  primaryDefensiveCallId: string;
  coverageCheck: CoverageCall;
  runFitAlertNotes: string;
  priorityOrder: number;
}

export interface TeamPlaybook {
  playbookId: string;
  teamId: string;
  name: string;
  unit: 'DEFENSE' | 'OFFENSE';
  isDefault: boolean;
  calls: PlaybookCall[];
  counterRules: FormationCounterRule[];
  createdAt: string;
  updatedAt: string;
}
```

---

### 3. The Formation Counter-Matrix Engine (`FormationCounterMatrixEngine`)

The engine computes an aggregated matrix pairing every observed opponent look with a team counter:

```mermaid
graph TD
    Snaps["Opponent Snaps with teamId"] --> SnapFilter["Audited Snap Eligibility Filter"]
    SnapFilter --> Grouping["Formation Signature Grouping"]
    Grouping --> Tendencies["Tendency & Lift Calculator"]
    Tendencies --> PlaybookMatcher["Team Playbook Rule Matcher"]
    PlaybookMatcher --> GapSolver["8-Gap Run-Fit & Box Advantage Solver"]
    GapSolver --> ConflictDetector["Leverage & Assignment Conflict Detector"]
    ConflictDetector --> MatrixCards["FormationCounterCard Collection"]
    MatrixCards --> Cache["Materialized Matchup Cache"]
    Cache --> CallSheet["Printable Call Sheet & Interactive UI"]
```

#### Analytical Execution Pipeline
1.  **Audited Snap Ingestion & Filtering (Zero-Fabrication)**:
    - Query snaps via `FirestoreRepository.getSnapsByTeamAndOpponent(teamId, opponent)`.
    - Retain only snaps satisfying: `s.auditVerified === true && ['VALIDATED', 'RECLASSIFIED'].includes(s.qcStatus) && s.useInAnalytics !== 'NO' && ['RUN', 'PASS'].includes(s.playType)`.
    - Snaps with incomplete formation data are routed to a dedicated `UNCLASSIFIED_FORMATION` card with warning flags.
2.  **Signature Grouping & Hierarchical Rollup**:
    - Group by composite signature:
      $$\text{FormationSignature} = (\text{offensivePersonnel}, \text{formationFamily}, \text{backfield}, \text{strength})$$
    - If sample count $N < 3$ for a granular signature, roll up statistical metrics to the broader `(offensivePersonnel, formationFamily)` signature while retaining individual snap IDs, and set `sampleSizeAlert: true`.
3.  **Tendency & Threat Scoring**:
    - Calculate Run/Pass frequencies: $P(\text{RUN})$ and $P(\text{PASS})$.
    - Calculate statistical Lift against overall opponent baseline:
      $$\text{Lift} = \frac{P(\text{RUN} \mid \text{Formation})}{P(\text{RUN} \mid \text{Overall})}$$
    - Identify top 3 run concepts and top 3 pass concepts with frequency and average yards gained.
    - Identify primary targeted receiver and primary running back by joining with `RawObservation` (`observationType: 'TARGET'`) and `PlayerProfile`.
4.  **Playbook Rule Resolution**:
    - Match `FormationSignature` against team's installed `FormationCounterRule` entries.
    - If explicit coach rule exists, apply it.
    - If no explicit rule exists, fallback to base defensive call for that personnel grouping.
    - If team has no active playbook, return `teamCallName: "UNASSIGNED"` and set `requiresPlaybookInstall: true`.
5.  **8-Gap Box & Run-Fit Conflict Check (Codebase Reuse)**:
    - Leverage the shared box solver extracted from [`TacticalField2D.tsx`](file:///c:/Users/hygor/Downloads/vqc/src/components/field/TacticalField2D.tsx) into `server/analytics/boxAdvantage.ts`.
    - Offensive Box Blockers: $5 \text{ (OL)} + \text{TE count} + (\text{backfield} \neq \text{'EMPTY'} \ ? \ \text{RB count} : 0)$. Shotgun QBs are strictly excluded.
    - Defensive Box Defenders: Defenders aligned within 7 yards of LOS and within 3 yards of offensive tackles.
    - If $\text{BoxRatio} = N_{\text{blockers}} - N_{\text{defenders}} > 0$ (`LIGHT_BOX`) while opponent run tendency $\ge \text{RUN\_THREAT\_MIN\_PCT} = 0.55$, generate an immediate **HIGH THREAT RUN-ALERT**.
    - If an unassigned gap exists (e.g. attached tight end creates an unassigned D-gap), flag an **UNACCOUNTED GAP CONFLICT**.
6.  **Output Structure (`FormationCounterCard`)**:
    ```typescript
    export interface FormationCounterCard {
      cardId: string;
      formationKey: string;
      personnel: string;
      formationFamily: string;
      backfield: string;
      strength: string;
      snapCount: number;
      frequencyPct: number;
      sampleSizeAlert: boolean;
      runPassRatio: { runPct: number; passPct: number };
      runLift: number;
      topRunConcept: { name: string; pct: number; avgYards: number };
      topPassConcept: { name: string; pct: number; avgYards: number };
      primaryTarget?: string;
      primaryCarrier?: string;
      
      // Installed Team Answer
      teamCallName: string;
      checkedFront: DefensiveFront;
      checkedCoverage: CoverageCall;
      boxAdvantageStatus: 'LIGHT_BOX' | 'NEUTRAL_BOX' | 'LOADED_BOX';
      coachingCheckNote: string;
      identifiedVulnerabilities: string[];
      supportingSnapIds: string[];
    }
    ```

---

### 4. API Endpoints & State Boundaries

- `GET /api/teams/:teamId/playbooks`: List active offensive and defensive playbooks.
- `POST /api/teams/:teamId/playbooks`: Create or import playbook with call library (validated via `mutationDtoSchemas.ts`).
- `GET /api/teams/:teamId/formation-matrix?opponent=:opponent`: Compute and return the cached `FormationCounterCard` list for an opponent.
- `POST /api/teams/:teamId/formation-matrix/rules`: Save coordinator-defined counter rules and check overrides.
- `GET /api/teams/:teamId/scout-packet/:opponent`: Generate player-ready compact scout data payload with thumbnail bookmarks.
- `GET /api/teams/:teamId/snaps/:snapId/stream-url`: Lazy-load short-lived (15-min) GCS signed streaming URL for a specific concept cutup.

---

### 5. Frontend Presentation

- **Formation Matrix Tab in [`src/pages/GamePlanBoard.tsx`](file:///c:/Users/hygor/Downloads/vqc/src/pages/GamePlanBoard.tsx)**:
  - Interactive grid displaying all opponent formations sorted by snap frequency.
  - Split 2D Tactical View: Left side renders opponent alignment; Right side renders assigned team counter, gap arrows, and coverage zones (reusing [`TacticalField2D.tsx`](file:///c:/Users/hygor/Downloads/vqc/src/components/field/TacticalField2D.tsx) coordinates and field markers).
  - Real-time rule override drawer allowing coaches to change the check for that formation.
- **Team Settings View in `src/pages/TeamSettings.tsx`**:
  - Mounted via `AppTab` in [`src/App.tsx`](file:///c:/Users/hygor/Downloads/vqc/src/App.tsx).
  - Manage team membership, roles, and default active playbook.
- **Scout Packet Export**:
  - Direct PDF and Excel export formatted for game-day wristbands and coordinator call sheets.

---

## Alternatives Considered

### Alternative 1: Unconstrained LLM-Generated Counters (Pure Prompting)
- **Description**: Ingest opponent formation data directly into Gemini 3.1 Pro and prompt the model to generate the "best" defensive counter or offensive play call on the fly, without binding to an installed team playbook.
- **Pros**: Requires zero upfront setup; coaches do not need to register their playbooks or define checks before seeing suggestions.
- **Cons**: High hallucination risk: the model frequently suggests exotic front checks (e.g. Mint Tite, Okie Eagle) or coverage variants (e.g. Cover 6 QQH, Robber) that the team does not have installed. Coaches reject recommendations outside their practiced scheme.
- **Reason for Rejection**: Proposing uninstalled schemes violates the Zero-Fabrication Invariant. Every tactical suggestion must be grounded strictly within the team's installed `TeamPlaybook`.

---

### Alternative 2: Flat Global Database with Client-Side Team Filtering
- **Description**: Maintain the existing flat Firestore collection structure (`/snaps/{snapId}` and `/games/{gameId}`) and rely on client-side query filters (`where('teamId', '==', activeTeamId)`) without re-architecting security rules or server middleware.
- **Pros**: Avoids database schema migrations; minimal engineering changes to existing Firestore collection paths.
- **Cons**: Severe security and privacy risk: any client-side vulnerability, token manipulation, or malformed API request could expose proprietary scouting reports, self-scout vulnerabilities, and game plans to competing programs. Fails institutional data isolation requirements for proprietary team scouting assets.
- **Reason for Rejection**: Multi-tenant team distribution requires logical tenant isolation enforced by Firestore Security Rules and server-side RBAC middleware.

---

### Alternative 3: Static 1:1 Formation-to-Coverage Lookup Table
- **Description**: Use a hardcoded, static relational mapping table (e.g., `TRIPS -> 2-READ / PALMS`, `SPREAD -> COVER 4 QUARTERS`, `BUNCH -> COVER 3 SKY`) without factoring in personnel grouping, backfield depth, or empirical opponent tendency data.
- **Pros**: Extremely low complexity; deterministic $O(1)$ key-value lookup.
- **Cons**:
  - Does not account for backfield depth or personnel variations (for example, `11P Trips Gun Offset` versus `21P Trips Under Center`).
  - Ignores empirical play-frequency distributions: if an opponent runs 90% run concepts from a spread look, static coverage checks leave the box unadjusted.
- **Reason for Rejection**: Static key-value mapping fails to account for backfield geometry and empirical tendency distributions.

---

## Open Questions

1.  **Hybrid vs. Pure Rule-Based Counter Generation**: Should the formation counter-matrix rely 100% on a deterministic rule-engine configured by the coordinator (e.g. "If Trips, always check Palms"), or should it allow Gemini 3.1 Pro to propose adaptive adjustments when the opponent's tendency deviates significantly from standard league baselines?
2.  **Conference Film Trade Federation**: In future milestones, should authenticated cross-program film exchange agreements allow shared access to raw video streams while keeping all team annotations, custom tags, and game plans strictly partitioned?

---

## Detailed Implementation Plan

The implementation is structured into a single, unified execution sequence across backend domain modeling, analytical engine implementation, API routes, multi-tenant security, and user-facing frontend components.

### 1. File Modification & Creation Inventory

| File Path | Action | Rationale |
| :--- | :--- | :--- |
| `server/types/football.ts` | **Modify** | Define TypeScript interfaces for multi-tenant entities (`Team`, `TeamMembership`, `TeamStaffRole`), playbook contracts (`TeamPlaybook`, `PlaybookCall` with 8-gap assignments, `FormationCounterRule`), matrix output contracts (`FormationCounterCard`), and `ScoutPacket`. (Note: `teamId?: string` already exists on `SnapMaster`). |
| `server/schemas/footballSchemas.ts` | **Modify** | Implement Zod runtime validation schemas for core domain entities (`TeamSchema`, `TeamMembershipSchema`, `TeamPlaybookSchema`, `FormationCounterCardSchema`). |
| `server/schemas/mutationDtoSchemas.ts` | **Modify** | Implement client request mutation DTO schemas for playbook creation, rule overrides, and staff role assignments. |
| `server/analytics/boxAdvantage.ts` | **Create** | Extract the 8-gap spatial assignment and Hat-on-a-Hat box advantage solver from `TacticalField2D.tsx` into a single, shared server/client analytics module. |
| `server/middleware/teamAuth.ts` | **Create** | Implement Express RBAC middleware (`requireTeamAuth`) verifying user membership and role permissions (`HEAD_COACH`, `COORDINATOR`, `POSITION_COACH`, `SCOUT`, `PLAYER`) downstream of `requireAuth`. |
| `server/db/firestoreRepository.ts` | **Modify** | Add multi-tenant persistence methods: `getSnapsByTeamAndOpponent(teamId, opponent)`, `getTeam`, `createTeam`, `getTeamMemberships`, `getPlaybook`, `savePlaybook`, `getFormationCounterRules`, and `saveFormationCounterRule`. |
| `server/db/seedData.ts` | **Modify** | Add `SEED_PLAYBOOKS` and `SEED_COUNTER_RULES` (4-2-5 Base defense preset) for local development and test stability. |
| `firestore.rules` | **Modify** | Update database access rules to enforce tenant-level read isolation (`allow read: if isOwner(...) || resource.data.teamId == request.auth.token.teamId`) while preserving `allow write: if false;` on client mutations (P0-02). |
| `server/analytics/formationCounterMatrixEngine.ts` | **Create** | Core analytical engine that ingests audited snaps, performs signature grouping and hierarchical rollup, resolves playbook rules, executes the 8-gap box solver, and outputs `FormationCounterCard[]`. |
| `server/routes/api.ts` | **Modify** | Register REST endpoints for team management, playbook retrieval/updates, formation matrix computation, rule overrides, and player scout packets with lazy-loaded stream URLs. |
| `src/api/client.ts` | **Modify** | Add typed client communication methods: `getTeamPlaybooks`, `saveTeamPlaybook`, `getFormationCounterMatrix`, `saveFormationCounterRule`, and `getScoutPacket`. |
| `src/App.tsx` | **Modify** | Register `'team-settings'` in `AppTab` and mount `<TeamSettings />`. |
| `src/components/FormationCounterCardView.tsx` | **Create** | Reusable UI component displaying opponent formation geometry, tendency split (run vs. pass), assigned team front/coverage check, and 8-gap conflict alerts. |
| `src/pages/GamePlanBoard.tsx` | **Modify** | Integrate a dedicated `FORMATION_MATRIX` tab alongside existing situational cards, allowing coaches to view and override formation checks. |
| `src/pages/TeamSettings.tsx` | **Create** | Administrative page for inviting staff, assigning RBAC roles, selecting active team playbooks, and managing program preferences. |
| `src/components/Navigation.tsx` | **Modify** | Add links and role-aware badges for Team Settings and the Formation Counter-Matrix. |
| `tests/formationCounterMatrixEngine.test.ts` | **Create** | Comprehensive unit test suite validating clustering logic, run/pass tendency calculations, playbook matching, 8-gap conflict triggers, and unclassified snap handling. |
| `tests/multiTenantIsolation.test.ts` | **Create** | Automated security verification suite asserting cross-tenant data leakage prevention, RBAC authorization blocks, and tenant ID tamper rejection. |
| `docs/architecture.md` | **Modify** | Document the multi-tenant architecture, RBAC authorization flow, and `FormationCounterMatrixEngine` data pipeline in the canonical architecture spec. |

---

### 2. Detailed Technical Execution Steps

#### Phase 1: Domain Entities, Schemas & Multi-Tenant Infrastructure
1.  **Define Domain Types**: In `server/types/football.ts`, specify `Team`, `TeamMembership`, `TeamStaffRole`, `TeamPlaybook`, `PlaybookCall` (with 8 gaps `A_L` through `D_R`), `FormationCounterRule`, `FormationCounterCard`, and `ScoutPacket`.
2.  **Define Zod Schemas**: Author core domain schemas in `server/schemas/footballSchemas.ts` and client request mutation schemas in `server/schemas/mutationDtoSchemas.ts`.
3.  **Implement RBAC Middleware**: Create `server/middleware/teamAuth.ts` exposing `requireTeamAuth(allowedRoles?: TeamStaffRole[])`. Validate membership in `/teams/{teamId}/memberships/{uid}` and bind `req.teamContext`.
4.  **Firestore Multi-Tenant Methods**: In `server/db/firestoreRepository.ts`, implement `getSnapsByTeamAndOpponent(teamId, opponent)` and document retrieval/updates partitioned under `/teams/{teamId}/`.
5.  **Seed Data**: Add `SEED_PLAYBOOKS` and `SEED_COUNTER_RULES` (4-2-5 Base) in `server/db/seedData.ts`.

#### Phase 2: Formation Counter-Matrix Analytical Engine
1.  **Extract Shared 8-Gap Box Solver**: Create `server/analytics/boxAdvantage.ts` by extracting the Hat-on-a-Hat and 8-gap solver from `src/components/field/TacticalField2D.tsx`.
2.  **Audited Snap Ingestion & Signature Grouping**: In `FormationCounterMatrixEngine`, filter snaps by `s.auditVerified === true && ['VALIDATED', 'RECLASSIFIED'].includes(s.qcStatus) && s.useInAnalytics !== 'NO' && ['RUN', 'PASS'].includes(s.playType)`. Group by `${offensivePersonnel}_${formationFamily}_${backfield}_${strength}`. Route incomplete snaps to `UNCLASSIFIED_FORMATION`.
3.  **Hierarchical Rollup & Threat Metrics**:
    - If cluster $N < 3$, roll up tendencies to `(offensivePersonnel, formationFamily)` and set `sampleSizeAlert: true`.
    - Compute run/pass frequency, average yards, and $\text{Lift} = P(\text{RUN} \mid \text{Formation}) / P(\text{RUN} \mid \text{Overall})$.
    - Cross-reference `RawObservation` to identify primary target and runner.
4.  **Playbook Rule Matcher & Box Solver**:
    - Match signatures against active `TeamPlaybook` rules, falling back to personnel defaults or standard built-in presets.
    - Run the shared 8-gap solver. If $\text{BoxRatio} > 0$ (`LIGHT_BOX`) with run tendency $\ge 0.55$, flag a **HIGH THREAT RUN-ALERT**.
    - If an attached tight end leaves an unassigned D-gap, flag an **UNACCOUNTED GAP CONFLICT**.
5.  **Output Generation**: Build typed `FormationCounterCard` objects containing full supporting snap IDs and visual citations.

#### Phase 3: API Endpoints & Multi-Tenant Routing
1.  **Playbook Endpoints**: Expose `GET /api/teams/:teamId/playbooks` and `POST /api/teams/:teamId/playbooks` guarded by `requireTeamAuth(['HEAD_COACH', 'COORDINATOR'])`. Assert `body.teamId === req.teamContext.teamId`.
2.  **Matrix Computation Endpoint**: Expose `GET /api/teams/:teamId/formation-matrix?opponent=:opponent`, computing and returning cached `FormationCounterCard[]`.
3.  **Rule Override Endpoint**: Expose `POST /api/teams/:teamId/formation-matrix/rules` allowing coordinators to persist custom check overrides.
4.  **Scout Packet & Streaming Endpoints**: Expose `GET /api/teams/:teamId/scout-packet/:opponent` returning lightweight card metadata, and `GET /api/teams/:teamId/snaps/:snapId/stream-url` generating short-lived signed URLs on-demand.

#### Phase 4: Frontend Implementation & User Experience
1.  **API Client Layer**: Update `src/api/client.ts` with typed methods for all new endpoints.
2.  **App View Routing**: Update `src/App.tsx` to add `'team-settings'` in `AppTab` and mount `<TeamSettings />`.
3.  **Formation Matrix View**: In `src/pages/GamePlanBoard.tsx`, build the `FORMATION_MATRIX` tab containing:
    - Summary KPI cards (total opponent formations, top run formation, top pass threat).
    - Responsive formation cards (`FormationCounterCardView.tsx`) with 2D football alignment previews.
    - Check override drawer allowing live tactical adjustments.
4.  **Team & Roster Management**: Create `src/pages/TeamSettings.tsx` to view team members, invite staff, assign RBAC roles, and set the default playbook.
5.  **Navigation & Badges**: Update `src/components/Navigation.tsx` with role-aware visibility.

#### Phase 5: Verification, Quality Assurance & Security Gates
1.  **Unit Tests (`tests/formationCounterMatrixEngine.test.ts`)**:
    - Verify accurate clustering across mixed formation variations (Trips, Spread, Empty, Heavy).
    - Verify hierarchical rollup for small samples ($N < 3$) and `sampleSizeAlert` triggers.
    - Verify Hat-on-a-Hat box calculations and unassigned D-gap detection.
    - Verify rule precedence (specific formation override takes priority over general personnel base).
    - Verify Zero-Fabrication Invariant (unverified snaps excluded from tendencies).
2.  **Security & Tenancy Tests (`tests/multiTenantIsolation.test.ts`)**:
    - Verify cross-team data access requests are strictly rejected with HTTP 403 Forbidden.
    - Verify IDOR attempts (mismatched `body.teamId` or cross-team `playbookId`) are rejected.
    - Verify `PLAYER` and `SCOUT` roles cannot alter team playbooks or published counter rules.
3.  **Canonical Verification Pipeline**:
    - Run `npm run lint` (`tsc --noEmit`).
    - Run `npm test` verifying all 364 tests pass alongside new unit and security test suites.
    - Run `npm run build` validating production bundles.
