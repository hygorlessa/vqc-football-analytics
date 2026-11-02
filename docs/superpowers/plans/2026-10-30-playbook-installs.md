# VQC Playbook and Installs Implementation Plan

> **For agentic workers:** Use the native Codex workflow to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a team-scoped playbook studio for creating 11-vs-11 plays across all three units, validating offensive nomenclature with existing VQC formation rules, and assembling, presenting, and exporting installs.

**Architecture:** Add separate versioned `PlayDiagram`, `FormationTemplate`, and `PlayInstall` models so authored diagrams do not alter snap analytics or the existing counter-matrix `TeamPlaybook` contract. Enforce team authorization, payload validation, 11-player readiness, and revision conflicts at the server boundary; expose these through a focused studio page and a normalized SVG field editor.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4, Express, Zod, Firestore repository, existing VQC `formationRules.ts`, Node test runner via `tsx`.

**Spec:** `docs/superpowers/specs/2026-10-30-playbook-installs-design.md`

## Global Constraints

- **Zero-Fabrication Invariant**: Never invent, hallucinate, or hardcode tactical football defaults. All unanalyzed fields must initialize strictly to `UNKNOWN` or `null` with explicit `classificationEvidence` maps.
- **Evidence-First Analytics**: Every analytical insight, vulnerability score (VPS), or game plan recommendation must be backed by concrete snap IDs and visual lineage.
- **Preserve Existing Contracts**: Retain Firestore schemas, Excel export formats (12 sheets for V4, 18 sheets including `FIELD_CONFIDENCE` for V5), and Cloud Run deployment specs.
- **Smallest Sufficient Change (Ponytail Philosophy)**: Complete requests with minimal, surgical diffs. Do not add speculative abstractions, mock frameworks, or unrequested features.
- **Non-Starvation & Error Isolation**: Failures in one video clip, snap, or stage must be isolated (`failedSnapIds`) without starving the remaining pipeline.
- Keep authored playbook diagrams distinct from observations, snap geometry, and the existing counter-matrix `TeamPlaybook` schema.
- Only expose a predefined formation when it has eleven explicitly named, positioned, and located players plus source and review status; no AI/default completion.
- `UNKNOWN`/`null` classification is preserved when the existing canonical rules cannot assess a formation. Defensive fronts and special teams are never inferred from offensive census rules.
- Keep all edits in the active root `C:/Users/hygor/Downloads/vqc`; do not initialize Git, publish, deploy, or mutate the Hudl account.

## Review Focus

- **Player-count boundary:** 10/11, 11/10, 11/11, 12/11, duplicate IDs, missing labels, and nonfinite/out-of-range coordinates; incomplete drafts persist, while ready plays/install items reject. *(Tasks 1–2: domain and API tests.)*
- **Unit mismatch:** offense, defense, and special-teams diagram/template references are not interchangeable. *(Tasks 1–2: Zod and domain tests.)*
- **Formation/name mismatch:** 2x2/doubles may agree; a declared doubles/spread name against 3x1 must warn and remain coach-owned; unknown/ambiguous evidence stays unknown. *(Task 1: compatibility tests.)*
- **Tenant and role boundary:** foreign team IDs and read-only memberships cannot read or mutate another team’s diagrams/templates/installs. *(Task 2: route/repository authorization tests.)*
- **Revision or item preservation:** stale revision, duplicate install item, failed reorder, and archived play references must not silently overwrite or break a saved install. *(Task 2 and Task 5: persistence and install tests.)*

---

### Task 1: Domain models, readiness rules, and formation compatibility

**Files:**
- Create: `server/playbooks/playDiagram.ts`
- Create: `server/playbooks/formationCompatibility.ts`
- Modify: `server/types/football.ts`
- Create: `tests/playDiagramDomain.test.ts`

**Interfaces:**
- `PlayUnit = 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS'`.
- `FormationTemplate`: stable ID, team/unit, name, orientation, 11 stable player IDs with labels and normalized coordinates, source, `DRAFT | COACH_REVIEWED`, author and timestamps.
- `PlayDiagram`: stable ID, team/unit, own and opponent sides, routes/annotations, author-selected formation labels, classification evidence/status, `DRAFT | READY | ARCHIVED`, revision and timestamps.
- `PlayDiagramReadiness`: exact counts and issues; pure function `assessPlayDiagramReadiness(diagram): PlayDiagramReadiness` permits saved drafts, but `READY` requires 11 distinct IDs, nonempty names/positions, valid finite normalized coordinates for each side.
- `FormationCompatibility`: pure function `assessAuthoredFormationCompatibility(input): FormationCompatibility`; for eligible offensive geometry, construct only the census fields explicitly present and use `assessFormationGeometry` plus `canonicalFormationNameFromGeometry`. Preserve authored strings; report match, conflict, or `UNKNOWN`. Defense/ST return `NOT_APPLICABLE`, never inferred.

- [ ] **Step 1: Write failing tests** for draft-vs-ready counts (10/11, 11/10, 11/11, 12/11), duplicate IDs, blank labels, invalid coordinates, 2x2/doubles agreement, 3x1/doubles conflict, and unsupported/unknown geometry.
- [ ] **Step 2: Run** `npx tsx --test tests/playDiagramDomain.test.ts`; confirm failures for missing exports and behavior.
- [ ] **Step 3: Implement** the plain domain types/functions, reusing the existing canonical formation rules without deriving missing labels, player locations, eligibility, defense fronts, or ST assignments.
- [ ] **Step 4: Run** `npx tsx --test tests/playDiagramDomain.test.ts`; all cases pass.

### Task 2: Zod boundary, team-scoped persistence, and revision-safe API

**Files:**
- Modify: `server/schemas/mutationDtoSchemas.ts` and `server/schemas/footballSchemas.ts`
- Modify: `server/db/firestoreRepository.ts`
- Modify: `server/routes/api.ts`
- Create: `tests/playbookStudioApi.test.ts`

**Interfaces:**
- Schemas validate text and point-count limits, normalized finite coordinates, unit enum, unique exactly-eleven player IDs per complete side, explicit status/provenance, install references and all resource ownership fields.
- Repository methods: list/get/save diagram, list/save/delete-with-archive template, list/get/save install; scope every query/document path to the authorized team. Use bounded documents and subcollections for unbounded install items.
- Routes: `/api/teams/:teamId/play-diagrams`, `/formation-templates`, and `/play-installs`; use existing team-auth middleware and role checks. Saves compare `expectedRevision` atomically; stale writes return 409 with the current revision and do not overwrite. The server, not the client, sets author, timestamps, ID, and next revision.
- [ ] **Step 1: Write failing tests** for schema bounds, incomplete draft vs ready rejection, duplicate/nonfinite/foreign references, cross-team reads/writes, read-only mutation rejection, and stale-revision 409.
- [ ] **Step 2: Run** `npx tsx --test tests/playbookStudioApi.test.ts`; confirm failures.
- [ ] **Step 3: Implement** Zod schemas, Firestore methods, authorized handlers, atomic revision checks, and structured errors without changing existing PlaybookCall/TeamPlaybook routes.
- [ ] **Step 4: Run** `npx tsx --test tests/playbookStudioApi.test.ts`; all cases pass.

### Task 3: Studio navigation, library, search, and template selection

**Files:**
- Modify: `src/components/Navigation.tsx`
- Modify: `src/App.tsx`
- Modify: `src/api/client.ts`
- Create: `src/pages/PlaybookStudio.tsx`
- Create: `src/components/playbook/PlayLibrary.tsx`
- Create: `src/components/playbook/FormationTemplatePicker.tsx`
- Create: `tests/playbookLibrary.test.ts`

**Interfaces:**
- Client methods call the team-scoped endpoints from Task 2 and expose server conflict/error responses to the UI.
- `PlaybookStudio` owns selected authorized team, unit (`OFFENSE`, `DEFENSE`, `SPECIAL_TEAMS`), and section (`PLAYS`, `INSTALLS`); no hardcoded team fallback.
- `PlayLibrary` searches name, formation, tags and notes; supports unit filters, compact/list layout and selecting multiple ready diagrams. Archived items are excluded by default.
- `FormationTemplatePicker` loads only explicitly structured templates; applying one copies player IDs and coordinates into the selected side, never changes the other side, and requires confirmation before replacing edited data.
- [ ] **Step 1: Write failing pure filtering/selection tests** for unit isolation, search fields, archive filtering, incomplete play exclusion from selection, and immutable side-copy application.
- [ ] **Step 2: Run** `npx tsx --test tests/playbookLibrary.test.ts`; confirm failures.
- [ ] **Step 3: Implement** client bindings, VQC navigation entry, responsive library, empty/loading/error/conflict states, and model picker in current VQC shell style.
- [ ] **Step 4: Run** `npx tsx --test tests/playbookLibrary.test.ts`; all cases pass.

### Task 4: Two-side SVG play editor and 11-vs-11 guarantees

**Files:**
- Create: `src/components/playbook/PlayDiagramEditor.tsx`
- Create: `src/components/playbook/TacticalFieldSvg.tsx`
- Create: `src/components/playbook/PlayerProperties.tsx`
- Create: `src/components/playbook/playDiagramState.ts`
- Modify: `src/pages/PlaybookStudio.tsx`
- Create: `tests/playDiagramState.test.ts`

**Interfaces:**
- Editor state is independent from persisted author data and uses normalized 0–1 coordinates; player identity is stable through move, mirror, undo, and redo.
- Reducer actions: add/remove/move/rename player, set/replace one side, add/edit/remove route point, add/edit annotation, mirror, undo, redo, apply readiness/compatibility result.
- SVG maps the 0–1 field to view dimensions without changing stored geometry; drag/pointer events handle mouse and touch. Own and opponent use distinct visible marks/legends.
- Draft may start with empty sides. Add-player stops at 11 on that side. A 12th, duplicated ID, invalid point, or incomplete side cannot be saved as `READY`. Both unit-specific sides remain independently editable.
- [ ] **Step 1: Write failing reducer tests** for exact 11 slots, own/opponent isolation, coordinate normalization, mirror preserving labels/routes with reversed x, stable IDs through history, and readiness enforcement.
- [ ] **Step 2: Run** `npx tsx --test tests/playDiagramState.test.ts`; confirm failures.
- [ ] **Step 3: Implement** reducer, keyboard-accessible player/route controls, responsive field, visible `n/11` counters, properties panel, undo/redo, save status, and the explicit offensive nomenclature compatibility panel.
- [ ] **Step 4: Run** `npx tsx --test tests/playDiagramState.test.ts`; all cases pass.

### Task 5: Install creation, ordering, presentation, and export

**Files:**
- Create: `src/components/playbook/InstallBuilder.tsx`
- Create: `src/components/playbook/InstallPresentation.tsx`
- Create: `src/components/playbook/installState.ts`
- Modify: `src/pages/PlaybookStudio.tsx`
- Create: `tests/playInstallState.test.ts`

**Interfaces:**
- `PlayInstall`: team, name/description, ordered sections and ordered references to ready play revisions, authoring/recipient metadata, revision and timestamps.
- Pure operations `addInstallItem`, `removeInstallItem`, `moveInstallItem`, `duplicateInstall`; reorder is atomic and preserves all item IDs/revisions. Saving server-validates same-team scope and each referenced ready revision; archived plays retain references and render as archived.
- Presentation uses saved section/item order. Browser print supports portrait/landscape. Export functions produce SVG/PNG of the two-side diagrams without loss of labels or coordinates; no external renderer dependency unless the existing stack lacks a safe way to do this.
- [ ] **Step 1: Write failing install state tests** for duplicate prevention, selected-play bulk addition, ordering, removal, section move, and preservation of source diagram revisions.
- [ ] **Step 2: Run** `npx tsx --test tests/playInstallState.test.ts`; confirm failures.
- [ ] **Step 3: Implement** install builder, server save flow, conflicts, print/presentation view, and diagram export.
- [ ] **Step 4: Run** `npx tsx --test tests/playInstallState.test.ts`; all cases pass.

### Task 6: Safe legacy import, integrated verification, and visual review

**Files:**
- Create: `src/components/playbook/LegacyPlayImport.tsx`
- Modify: `src/pages/PlaybookStudio.tsx`
- Create: `tests/playbookLegacyImport.test.ts`
- Modify any route/style issues found in the preceding tasks.

**Interfaces:**
- Import reads the existing `vqc_custom_play_designs` local-storage data once and never deletes or rewrites it. A source fingerprint prevents repeat imports. Unsupported/missing fields and player counts remain visibly incomplete drafts; no coordinates/routes/lineups are synthesized. User explicitly confirms each imported item before server save.
- End-to-end page smoke verifies create draft, select one model per side, edit, save, reload, promote to ready when valid, create install, reorder, present, and export; confirm mobile layout and failure/conflict messages.
- [ ] **Step 1: Write failing import tests** for repeat detection, preserved raw source, incomplete/unsupported values remaining `UNKNOWN`, and no fabricated completion.
- [ ] **Step 2: Run** `npx tsx --test tests/playbookLegacyImport.test.ts`; confirm failures.
- [ ] **Step 3: Implement** isolated importer and fix integrated browser issues.
- [ ] **Step 4: Run** `npx tsx --test tests/playbookLegacyImport.test.ts`, `npm test`, `npm run lint`, and `npm run build`; report failures that predate this work separately.
- [ ] **Step 5: Review** all acceptance criteria in the spec, check the active diff, and provide the user a visual route to the implemented Playbook Studio.
