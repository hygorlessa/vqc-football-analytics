# Team Identity and Playbook End Zones Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a team master create and brand a shared VQC team, invite coaches with safe collaborative access, and show the team's color on correctly positioned playbook end zones.

**Architecture:** Persist `masterUserId` and a validated `primaryColor` on `Team`; persist only hashed, expiring invitation tokens and enforce team/master permissions on the server. After authentication, users without a team create one or accept an invitation. A shared team context selects among memberships and passes team branding into the editor; the tactical SVG projects the existing LOS-relative player/routes into an exact-yard viewport when a goal line is visible.

**Tech Stack:** React 19, TypeScript 5.8+, Vite 6, Express 4, Zod, Firebase Auth, Firestore, `tsx --test`.

**Spec:** [2026-10-30-team-identity-and-playbook-invites-design.md](../specs/2026-10-30-team-identity-and-playbook-invites-design.md)

## Global Constraints

- Never infer a team's color or an exact ball position; unset color/location stays unset.
- Existing teams and play diagrams remain readable when new optional fields are absent.
- Only the team's master may change team identity, memberships, invitations, and master ownership.
- Invitees join as `COORDINATOR`, can edit team tactical content, and do not become master.
- Invitation acceptance and master claims/transfers must be atomic and tenant-isolated.
- Preserve the field orientation: attack at the bottom and advance toward the opponent at the top.
- Add no dependencies.

## Review Focus

- **Token exposure:** malformed, expired, revoked, or guessed invite tokens return no team details and create no membership; test in `teamManagementApi.test.ts`.
- **Membership preservation:** an existing member accepting an invite keeps their exact role and does not create duplicate membership; test in `teamManagementApi.test.ts`.
- **Concurrent governance changes:** concurrent master claims or transfer accepts never leave two masters; test Firestore repository transactions against a local Firestore emulator in `teamManagementRepository.test.ts` (the test must skip with a clear reason when `FIRESTORE_EMULATOR_HOST` is unset).
- **Color and rendering safety:** invalid color input is rejected, contrast labels stay readable, and missing color/position renders no fabricated team color/end zone; test `teamBranding.test.ts` and `playFieldViewport.test.ts`.
- **Geometry stability:** viewport expansion/inversion preserves LOS-relative player and route points and pointer edits round-trip; test `playFieldViewport.test.ts`.

---

### Task 1: Team contracts and atomic membership/invitation persistence

**Files:**
- Modify: `server/types/football.ts`
- Modify: `server/schemas/mutationDtoSchemas.ts`
- Modify: `server/db/firestoreRepository.ts`
- Create: `server/playbooks/teamInvitations.ts`
- Test: `tests/teamManagementRepository.test.ts`
- Test: `tests/teamManagementSchemas.test.ts`

**Interfaces:**
- `Team`: add optional legacy-compatible `masterUserId?: string` and `primaryColor?: string`.
- `TeamInvitation`: `{ invitationId: string; teamId: string; tokenHash: string; createdBy: string; createdAt: string; expiresAt: string; revokedAt?: string; useCount: number }`.
- `TeamOwnershipTransfer`: `{ transferId: string; teamId: string; fromUserId: string; toUserId: string; createdAt: string; expiresAt: string; acceptedAt?: string; revokedAt?: string }`.
- `listTeamMembershipsForUser(userId: string): Promise<TeamMembership[]>`.
- `claimTeamMaster(teamId: string, userId: string): Promise<Team | null>` succeeds only when the team has no master and the user is an active `HEAD_COACH`.
- `updateTeamIdentity(teamId: string, updates: { name?: string; primaryColor?: string }): Promise<Team | null>` does not authorize by itself; routes enforce master ownership.
- `createTeamInvitation(input: TeamInvitation): Promise<void>`, `getTeamInvitationByTokenHash(tokenHash: string): Promise<TeamInvitation | null>`, `acceptTeamInvitation(tokenHash: string, member: TeamMembership, now: Date): Promise<TeamMembership>`.
- `createOwnershipTransfer(input: TeamOwnershipTransfer): Promise<void>`, `acceptOwnershipTransfer(transferId: string, userId: string, now: Date): Promise<Team | null>`.
- `generateInvitationToken(): { token: string; tokenHash: string }` uses a cryptographically secure random token and SHA-256 digest; only the digest is persisted.
- Schemas validate team colors as exactly `#RRGGBB`; invite TTL is seven days; ownership transfer targets an active team member and expires after seven days.

- [ ] **Step 1: Write failing schema/token tests**

Add `team color accepts six-digit hex and rejects other CSS values` (accept `#1A2B3C`; reject `red`, `url(...)`, `#12345`, `#1234567`), `invitation token is returned once while only its digest is persisted` (raw token differs from SHA-256 digest), and `team invite expires seven days after creation` (assert exact milliseconds).

Repository tests named `first eligible head coach atomically claims an unowned legacy team`, `second concurrent claim cannot replace the master`, `expired or revoked invitation cannot create membership`, `accepting an invitation twice preserves one membership and its original role`, and `ownership transfer changes master only after target acceptance` assert both returned records and persisted membership roles using isolated emulator document IDs.

- [ ] **Step 2: Run focused tests to verify RED**

Run: `npx tsx --test tests/teamManagementSchemas.test.ts tests/teamManagementRepository.test.ts`
Expected: schema tests fail because the team color/invitation contracts do not exist; repository tests skip clearly unless a local Firestore emulator is configured.

- [ ] **Step 3: Add team, invite, and transfer types plus strict Zod inputs**

Implement the contracts in `server/types/football.ts` and `server/schemas/mutationDtoSchemas.ts`; generate and digest tokens in `server/playbooks/teamInvitations.ts`.

- [ ] **Step 4: Add repository queries and transactions**

Use Firestore transactions for master claim, invite acceptance, and ownership transfer. A repeated invite acceptance is a no-op that preserves the existing role. A successful transfer promotes the accepting member to `HEAD_COACH` and demotes the old master to `COORDINATOR` atomically. Preserve absent new fields on legacy team records.

- [ ] **Step 5: Run focused repository/schema tests**

Run: `npx tsx --test tests/teamManagementSchemas.test.ts tests/teamManagementRepository.test.ts`
Expected: schema tests pass; repository tests pass against the local emulator, including concurrent claim/transfer, replay, existing-member, expired-token, and revoked-token cases. With no emulator, report the repository tests as skipped rather than claiming those transaction guarantees were verified.

### Task 2: Secure team, onboarding, and invitation APIs

**Files:**
- Modify: `server/routes/api.ts`
- Modify: `server/middleware/teamAuth.ts`
- Modify: `src/api/client.ts`
- Test: `tests/teamManagementApi.test.ts`
- Test: `tests/multiTenantIsolation.test.ts`

**Interfaces:**
- `GET /api/me/teams` returns `{ team: Team; membership: TeamMembership }[]` for the authenticated user only.
- `POST /api/teams` accepts `{ name: string; primaryColor: string; programLevel?: Team['programLevel']; season?: string }`; the server generates `teamId`, sets `masterUserId = req.user.uid`, and creates one active `HEAD_COACH` membership.
- `PATCH /api/teams/:teamId` accepts `{ name?: string; primaryColor?: string }`; only a `HEAD_COACH` whose UID equals `Team.masterUserId` may update it.
- `POST /api/teams/:teamId/master-claim` allows an active `HEAD_COACH` on a legacy team to claim it once, transactionally.
- `POST /api/teams/:teamId/invitations` creates/replaces the team's reusable seven-day link and returns the raw token once; `GET` returns non-secret metadata; `DELETE` revokes it.
- `POST /api/team-invitations/:token/accept` requires an authenticated user and returns `{ team, membership }`; it never returns another team's membership list.
- `POST /api/teams/:teamId/ownership-transfers` creates a seven-day pending transfer for an active member; `POST /api/ownership-transfers/:transferId/accept` requires the target UID and performs the repository transaction.
- Add matching `api.getMyTeams`, `api.createTeam`, `api.updateTeam`, invite, master-claim, and transfer client methods in `src/api/client.ts`.

- [ ] **Step 1: Write failing route authorization tests**

Add `create team assigns the authenticated creator as the sole master`, `non-master cannot update team identity or manage invitations`, `invalid expired and revoked invitations fail without team details`, `invite acceptance is idempotent for an existing member`, `only the nominated member can accept a master transfer`, and `foreign team IDs are denied`.

- [ ] **Step 2: Run focused API tests to verify RED**

Run: `npx tsx --test tests/teamManagementApi.test.ts tests/multiTenantIsolation.test.ts`
Expected: FAIL because the new endpoints and ownership checks do not exist.

- [ ] **Step 3: Implement server endpoints and master checks**

All identity, membership, invite, and transfer mutations resolve the team from the route and verify both `HEAD_COACH` and `team.masterUserId === req.user.uid`. Invite tokens are hashed before lookup and never logged. Existing `COORDINATOR` write routes remain usable for team content.

- [ ] **Step 4: Add client request methods**

Implement the exact methods listed in Interfaces with typed response shapes; keep team IDs URL-encoded.

- [ ] **Step 5: Run focused API and tenant isolation tests**

Run: `npx tsx --test tests/teamManagementApi.test.ts tests/multiTenantIsolation.test.ts`
Expected: PASS; non-master identity/governance requests fail with 403 and cross-tenant requests reveal no team data.

### Task 3: Shared team access, creation, and management screens

**Files:**
- Create: `src/teams/TeamContext.tsx`
- Create: `src/pages/TeamAccess.tsx`
- Modify: `src/App.tsx`
- Modify: `src/pages/TeamSettings.tsx`
- Modify: `src/components/LoginView.tsx`
- Modify: `src/api/client.ts`
- Test: `tests/teamAccessUi.test.ts`

**Interfaces:**
- `TeamContext` exposes `teams: Array<{ team: Team; membership: TeamMembership }>`, `activeTeam: Team | null`, `activeMembership: TeamMembership | null`, `selectTeam(teamId: string): void`, and `reloadTeams(): Promise<void>`.
- A teamless authenticated user sees `TeamAccess`; it offers team creation (name/color) or invitation acceptance. An invite token in the URL is retained through sign-up/sign-in and accepted after authentication.
- `TeamSettings` reads teams from context, edits name/color only for the master, shows other members read-only, and provides master-only invite create/copy/rotate/revoke and ownership-transfer controls.
- Non-master coaches can use team tactical-content controls but do not see team identity, membership, or invitation mutation controls.

- [ ] **Step 1: Write failing team context/access tests**

Add `teamless user can create or join after authentication`, `invite token survives sign-up until authenticated acceptance`, `active team selector contains only current memberships`, and `non-master sees shared identity but no identity or invite controls`. Follow the repository's server-rendered component test pattern and extract/test only small URL or access-display helpers; assert the create form markup includes required name/color controls, and cover active-team switching after successful API confirmation in a pure context reducer/helper test (do not assume a DOM test library is installed).

- [ ] **Step 2: Run focused UI tests to verify RED**

Run: `npx tsx --test tests/teamAccessUi.test.ts`
Expected: FAIL because shared team context and access screens do not exist.

- [ ] **Step 3: Add TeamContext and post-auth access flow**

Load `GET /api/me/teams`, retain the last selected team only if still a member, and route users without a membership to `TeamAccess`. Preserve the invite token in `window.location.search` until the signed-in user accepts or dismisses it. Keep account creation itself unchanged; team creation occurs immediately after sign-in.

- [ ] **Step 4: Implement master team settings and invitation controls**

Replace fixed team IDs in `TeamSettings` with the memberships from context. Use `<input type="color">` plus a visible validated hex value; display the current color to non-masters without edit controls. Copy/rotate/revoke actions call the secured APIs and show success/error states.

- [ ] **Step 5: Run focused UI and existing team tests**

Run: `npx tsx --test tests/teamAccessUi.test.ts tests/multiTenantIsolation.test.ts`
Expected: PASS; create/join/settings flows use only teams in the signed-in user's membership list.

### Task 4: Team-colored end zones and exact-position viewport

**Files:**
- Create: `src/components/playbook/playFieldViewport.ts`
- Modify: `src/components/playbook/playFieldMarkings.ts`
- Modify: `src/components/playbook/TacticalFieldSvg.tsx`
- Modify: `src/components/playbook/PlayDiagramEditor.tsx`
- Modify: `src/components/playbook/InstallBuilder.tsx`
- Modify: `src/pages/PlaybookStudio.tsx`
- Test: `tests/playFieldViewport.test.ts`
- Test: `tests/playbookRouteTools.test.ts`

**Interfaces:**
- `getTacticalFieldViewport(position: PlayFieldPosition | null): { topDepthYards: number; bottomDepthYards: number; losY: number; pixelsPerYard: number; endZones: Array<{ startOffset: number; endOffset: number }> }`.
- `projectPlayY(normalizedY: number, viewport): number` and `unprojectPlayY(svgY: number, viewport): number` map normalized player/route points to the variable yard viewport and back.
- `getTeamColorText(hex: string): '#FFFFFF' | '#07111F'` chooses readable foreground from relative luminance.
- `TacticalFieldSvg` accepts optional `teamColor?: string`; null color leaves the existing neutral field appearance.
- When the ball is on opponent territory at `DEFENSE` yardline `<= 20`, show the opponent goal line and complete 10-yard end zone above the LOS. When it is on attack territory at `ATTACK` yardline `<= 13`, show the own goal line/end zone below the LOS. Expand only the relevant end of the view far enough to include the exact goal line and all ten end-zone yards, while retaining the existing 13-yard view on the other side. Otherwise retain the current ±13-yard view. These thresholds make the full end zone visible without guessing a field location; the expanded viewport may exceed 26 yards total.
- Playbook Studio loads team color by active `teamId` and passes it to the editor and install previews. Add `data-playbook-field` to the SVG and use it for SVG/PNG export so export does not depend on a stale accessible name.

- [ ] **Step 1: Write failing viewport/color tests**

Add `opponent end zone includes ten yards beyond the goal line at DEFENSE 20`, `own end zone includes ten yards behind the goal line at ATTACK 13`, `unknown and distant ball positions keep the 26-yard viewport`, `Y projection and inverse round-trip LOS and endpoints`, and `team labels choose the higher-contrast black or white`. Assert the expanded viewport includes both the exact goal line and the full ten-yard end zone, and that routes and player starts project to the same relative yards before/after viewport expansion.

- [ ] **Step 2: Run focused field tests to verify RED**

Run: `npx tsx --test tests/playFieldViewport.test.ts tests/playbookRouteTools.test.ts`
Expected: FAIL because dynamic viewport and team color projection are not implemented.

- [ ] **Step 3: Implement viewport geometry and invertible projection**

Keep authored player and route coordinates normalized around the LOS. Render them through `projectPlayY`; convert pointer positions with `unprojectPlayY`. Generate yard/hash markings from the new top/bottom depth so every visible yard retains the configured hash profile.

- [ ] **Step 4: Render colored end-zone panels and pass team color through previews/export**

Draw the goal line and exact 10-yard end-zone rectangle only from `fieldPosition`; use the shared primary color for every visible end zone and `getTeamColorText` for its label. Pass the color to editor and install SVGs, and export the element marked `data-playbook-field`.

- [ ] **Step 5: Run focused field and editor tests**

Run: `npx tsx --test tests/playFieldViewport.test.ts tests/playFieldMarkings.test.ts tests/playDiagramState.test.ts tests/playbookRouteTools.test.ts tests/playbookStudioApi.test.ts`
Expected: PASS, including yard numbering orientation, unchanged route geometry, correct end-zone depth/color, and existing route-tool behavior.

### Task 5: Integrated regression verification

**Files:**
- Test: `tests/teamManagementApi.test.ts`
- Test: `tests/teamAccessUi.test.ts`
- Test: `tests/playFieldViewport.test.ts`
- Test: `tests/playbookStudioApi.test.ts`

- [ ] **Step 1: Run the full test suite**

Run: `npm test`
Expected: all new team, invite, and field tests pass; report any pre-existing unrelated failures by name.

- [ ] **Step 2: Run typecheck and production build**

Run: `npm run lint`
Expected: exit code 0.

Run: `npm run build`
Expected: exit code 0 and bundled server/client output is generated.

- [ ] **Step 3: Review the integrated team flow in the local site**

Create a temporary team, set a color, copy and accept its invite with a second account, verify both accounts see the same branding and playbook, verify the coach cannot edit identity/governance, and verify master transfer requires recipient acceptance. Delete the temporary test records only if the local app supports a safe test workspace; do not use production team data for this review.
