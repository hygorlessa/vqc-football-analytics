# Team Identity, Invitations, and Playbook End Zones

## Intent

Give each VQC team a shared identity and a safe way to collaborate. A designated master creates the team, sets its name and primary color, and invites coaches. Team members share playbooks and installs. Play diagrams use the team's color for the end zones so exported and on-screen boards retain that identity.

## Current state

- `Team` has a name but no primary color or explicit owner/master field.
- Team creation already creates a `HEAD_COACH` membership, but registration creates only a staff account.
- Team settings lists fixed example team IDs; Playbook Studio asks for a team ID.
- Membership roles include `HEAD_COACH` and `COORDINATOR`; team identity and invite APIs do not exist.
- The tactical SVG is a 26-yard view centered on the line of scrimmage. It does not show goal lines or end zones, and exact ball position is optional.

## Proposed behavior

### Team creation and identity

- After sign-in, a user may create a team or accept an invitation. Creating a team requires a team name and one validated primary color (`#RRGGBB`). The creator becomes the team's only master and receives the existing `HEAD_COACH` role.
- Store `masterUserId` and `primaryColor` on the shared `Team` record. A team has one master at a time; an explicit ownership transfer changes both the record and memberships atomically.
- Existing teams without a master remain readable. A current `HEAD_COACH` must explicitly claim master status; the server permits only the first successful claim. Existing teams without a color retain the current neutral field appearance until the master chooses one.
- The master can edit team name and color. Other members see these values as read-only.
- To transfer ownership, the master selects an existing active member; ownership changes only after that member accepts. The transfer updates the master field and memberships atomically.

### Invitations and permissions

- Only the master can create, rotate, revoke, or inspect the active invitation link and manage memberships/roles.
- An invitation link contains an unguessable random token. Store only its digest with team ID, creator, creation time, expiry, revocation state, and use count.
- A link is reusable for multiple staff, expires after seven days, and can be revoked or rotated by the master. Accepting it requires an authenticated VQC account and creates an active `COORDINATOR` membership; the link never grants master status.
- If an existing team member accepts a link, acceptance is idempotent and preserves the member's current role.
- Invited coaches can create and edit team play diagrams, formation templates, installs, and other team tactical content. They cannot edit team name/color, manage memberships, or control invitation links. Existing role-specific read restrictions remain in force.
- Unauthorized team IDs and invalid, expired, revoked, or already accepted memberships fail closed without exposing team data.

### End zones

- Playbook diagrams load the shared team's primary color. Both end-zone panels use it, with a computed high-contrast label; the same appearance is included in SVG/PNG export.
- Preserve the current 26-yard editor view around the line of scrimmage. When an exact ball position places a goal line and its 10-yard end zone in the view, draw the real goal line and end-zone depth and adjust the viewport while keeping player and route geometry aligned. When location is unknown or too far away, do not invent an end-zone location; keep the existing field view and prompt for exact field position when the coach wants to place it.
- A team without a configured color keeps the existing neutral turf/end-zone treatment; do not assign a guessed team color.

## Scope

Included: team creation/onboarding after account sign-in, membership listing and team selection for Playbook Studio/Team Settings, master-only identity editing and invites, accepting invitations, team-colored end zones in the editor and SVG/PNG exports, validation and authorization tests.

Not included: subscription/billing, public team discovery, email delivery, external roster systems, changing analytical permissions, or making a coach's individual color override the shared team color.

## Decisions made for this draft

- Use `HEAD_COACH` as the master and `COORDINATOR` as the invited collaborative coach rather than adding a role, subject to verifying all relevant write routes.
- Invitation links are multi-use for seven days and master-revocable/rotatable.
- An ownership transfer requires acceptance by an existing active member; reusing an invite for an existing member does not change their role.
- Team color is one primary color, shared across members and both end zones.
- Keep team identity outside individual play diagrams; diagrams resolve color from their shared `teamId`.

## Acceptance criteria

1. A signed-in user can create a named team with a validated color and becomes its sole master.
2. The master can update team name/color and create, revoke, or rotate an invitation.
3. An authenticated invitee joins the intended team as a non-master coach; team data remains tenant-isolated.
4. A non-master coach can edit team tactical content but cannot change team identity, memberships, or invitations.
5. Team members see the same team name/color and the same colored end zones in the Playbook editor and exports.
6. Existing teams and play diagrams remain readable; absent color/field position never fabricates a team color or end-zone location.
7. The play diagram preserves attack-at-bottom orientation and player/route positions as the viewport reveals an end zone.

## Open implementation choices

- Verify route-by-route that `COORDINATOR` can perform the intended team content edits; add the narrowest role grants needed without granting governance.
- Select an atomic Firestore claim/transfer and invitation-acceptance implementation consistent with the repository's storage adapters.
- Resolve end-zone viewport geometry against current normalized play coordinates and cover it with SVG/state tests before exposing it.
