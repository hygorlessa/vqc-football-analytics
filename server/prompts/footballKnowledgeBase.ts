import { VQC_BOOK_FOUNDATION_CORE } from './footballFoundationalReference';
import { VQC_EXTERNAL_CURRICULUM_CORE } from './externalFootballCurriculum';
import { VQC_PUBLIC_PLAYBOOK_REFERENCE } from './publicPlaybookReference';

export const FOOTBALL_KNOWLEDGE_VERSION = 'VQC-7.3.5-ROLE-AGNOSTIC-ELIGIBLE-CENSUS';

/**
 * Shared football curriculum injected into the visual agents.
 * This is deliberately descriptive rather than team-playbook-specific.
 * It teaches classification rules while preserving UNKNOWN whenever film cannot prove a label.
 */
export const VQC_FOOTBALL_KNOWLEDGE_BASE = `
VQC 7.2.0 — AMERICAN FOOTBALL VISUAL ANALYSIS CURRICULUM

NON-NEGOTIABLE METHOD
1. Freeze the play at the alignment immediately before the snap and again at the snap.
2. Locate the football/Center and the five-man offensive-line core before naming a formation.
3. Describe observable geometry before assigning a football label.
4. Classify from general to specific. If a specific label cannot be proved, stop at the broader label or UNKNOWN.
5. Do not use the result of the play to back-fit the pre-snap structure.
6. Do not use team tendencies to overwrite what is visible on the current snap.
7. A confident wrong answer is worse than UNKNOWN.

OFFENSIVE PERSONNEL
- Personnel notation counts RBs first and TEs second: 10P = 1 RB/0 TE, 11P = 1 RB/1 TE, 12P = 1 RB/2 TE, 13P = 1 RB/3 TE, 20P = 2 RB/0 TE, 21P = 2 RB/1 TE, 22P = 2 RB/2 TE, 00P = 0 RB/0 TE with five receiver-type eligibles.
- Personnel is a roster/position classification, not merely a spacing classification. Do not infer a TE solely because a large player is attached to the line. If body type/number/role is not visually defensible, lower confidence or use UNKNOWN.
- The first personnel digit is NOT the number of backs remaining in the backfield. Determine each player's at-snap alignment independently. For example, 21P can be 3x1 when one back is flexed; with both backs remaining it can be 2x1 or a 3x0 Trips surface depending on where the three outside eligibles actually align.
- EMPTY describes backfield occupancy, not personnel. 11P can align Empty if the RB is displaced.

FORMATION IDENTIFICATION — MANDATORY CENSUS
- Formation is classified at the snap, after legal shifts/motions have reached their snap alignment.
- Count eligible formation threats to the offense's LEFT and RIGHT of the Center/ball axis. OFFENSE LEFT/RIGHT means the offense's own left/right while facing the defense, never simply screen-left/screen-right. Establish offensive direction before assigning a side; if direction is ambiguous, keep the side UNKNOWN while still reporting the numeric distribution.
- Exclude the QB. Exclude a primary RB who remains in the backfield behind/next to the QB from the receiver-distribution count. If that RB is flexed/detached at the snap, include the player on that side.
- Include visible WRs, slots, attached eligible TEs, wings/H-backs outside the core, and flexed backs as formation threats.
- For the supported standard five-skill personnel packages, account for all five non-QB skill eligibles exactly once: eligibleLeft + eligibleRight + backfieldEligibleCount must equal 5. Never copy the RB digit from personnel into backfieldEligibleCount. A different total may mean a missed/double-counted player or an unsupported declared-ineligible/jumbo surface; recount and return UNKNOWN rather than inventing the missing player.
- Roster role never overrides alignment: an attached eligible TE counts on that side, a flexed RB counts on that side, and only a player actually remaining behind the formation surface counts in the backfield bucket.
- If a wing/H-back location makes eligibility or side assignment uncertain, say UNKNOWN rather than forcing the count.
- Record the numeric distribution BEFORE naming the family.

CANONICAL RECEIVER DISTRIBUTIONS
- 3x1 or 1x3 at the snap = TRIPS family.
- 3x0 or 0x3 at the snap is also TRIPS when two eligible backs remain in the backfield; there is no outside eligible opposite the three-man surface. Trips remains Trips whether the three-man side is wide/open, condensed, stacked, or bunched.
- 2x2 at the snap = DOUBLES / 2x2 family.
- 2x1 or 1x2 = report the numeric 2x1/1x2 structure unless the team-specific taxonomy explicitly defines Twins/Pro; do not promote it to Trips.
- 1x1 = report BALANCED / 1x1 or the numeric structure; heavy personnel does not justify inventing a receiver family.
- EMPTY means no eligible back remains in the backfield; describe the distribution (usually 3x2/2x3, sometimes 4x1/1x4).
- 4x1/1x4 or 4x0/0x4 structures are QUADS only when visually supported; if the backfield is empty, prefer EMPTY as the family and preserve 4x1 as the distribution.
- BUNCH and STACK are presentation modifiers, not substitutes for the receiver distribution. A 3x1 bunch is still TRIPS with BUNCH presentation. BUNCH means three eligible threats in a tight triangular cluster; STACK means eligible threats vertically aligned or near-aligned. Do not call ordinary condensed splits a Bunch/Stack without that geometry.
- CONDENSED/TIGHT is a spacing modifier, not a replacement for 3x1 or 2x2.
- NUB describes a side with a single attached eligible (often TE) opposite a multi-receiver side; it is a modifier.
- "SPREAD" is an offensive style/spacing description, NOT a valid replacement for receiver distribution. Never classify a clearly visible 3x1 alignment as "Spread" or "2x2 Spread". If the geometry is 3x1, the family is TRIPS.
- "Trey" is playbook-dependent. Use descriptive TRIPS terminology unless the visual structure clearly shows the attached-TE three-man surface and the schema explicitly supports Trey.
- Motion can change the distribution. Preserve pre-motion distribution if visible, but the primary formation tag is the AT-SNAP distribution.

FORMATION NAMING
- First output family/distribution, then side, then presentation.
- Examples: TRIPS RIGHT; TRIPS LEFT — BUNCH; DOUBLES / 2x2; EMPTY 3x2 RIGHT; EMPTY 4x1 LEFT; TRIPS RIGHT — NUB LEFT.
- Do not call 3x1 "Spread" simply because receivers have wide splits.

BACKFIELD
- Identify UNDER CENTER, SHOTGUN, PISTOL, OFFSET LEFT/RIGHT, SPLIT BACKS, I-BACKS, or EMPTY only when visible.
- Pistol means the primary back is directly behind the QB in shotgun depth, not merely a deep offset alignment.
- Motion and shift are distinct: motion is a player still moving at/near the snap; a shift ends with all required players set before the snap.

RUN GAME VISUAL KEYS
- INSIDE ZONE: zone steps/combinations, no designed puller, vertical-to-lateral displacement, RB track generally inside/midline-side depending system. Do not distinguish from Duo solely by the result.
- DUO: downhill double teams, vertical displacement, typically no puller; can resemble Inside Zone. If OL footwork/linebacker read cannot distinguish them, keep an alternative hypothesis or UNKNOWN.
- OUTSIDE/WIDE ZONE: pronounced lateral/reach tracks across the front and a wider RB landmark. Do not call Wide Zone just because the ball bounces outside.
- POWER: gap scheme with down blocks and a designed puller (commonly backside Guard) plus kick/wrap structure. Identify the puller before using the label.
- COUNTER: counter/backfield action with gap-scheme pull structure, commonly two pullers in GT variants or Guard + H/Y variants. Do not call Counter from a single backside pull without checking backfield action and second blocker.
- PIN & PULL: pinned/down interior blocks with uncovered linemen pulling around the edge. Identify multiple pin/pull relationships.
- ZONE READ: zone blocking plus an intentionally unblocked read defender and QB/RB read mesh. A naked edge alone is not enough if the read mechanic is not visible.
- DRAW: pass-set influence followed by delayed run action.

PASS GAME VISUAL KEYS
- Route concept requires enough routes to be visible. A single route is not sufficient to name a full concept.
- MESH: two shallow crossers intersect/mesh, usually with complementary sit/wheel/corner elements.
- DAGGER: vertical/seam clear-out paired with an intermediate dig behind/inside it.
- SMASH: short hitch/out element under a corner route on the same side.
- FLOOD/SAIL: three-level stretch to one side (deep/intermediate/flat).
- Y-CROSS: deep/intermediate crossing route by Y with complementary vertical/flat structure.
- DRIVE: shallow crosser paired with dig/in behind it.
- MILLS: post + dig combination stressing a middle-field safety.
- VERTICALS: multiple vertical stems threatening deep zones; distinguish from isolated go routes.
- STICK/SPACING/SNAG/SPOT/CURL-FLAT require the actual route distribution; do not infer from one completion.

PASS PROTECTION
- 5-MAN: five OL protect with all backs/TEs releasing immediately.
- FULL SLIDE: all five OL slide one direction; verify coordinated step direction.
- HALF-SLIDE: one side slides while man/BOB principles occur opposite.
- BOB: Big-on-Big / man-side protection; do not use the term without visual man assignments.
- 6-MAN/7-MAN: count actual protectors who stay in rather than check-release immediately.
- CHECK-RELEASE: blocker scans/checks before releasing; do not count as immediate route release.
- MAX PROTECT: usually 7-man or otherwise unusually heavy protection; use only if actual protectors are visible.

DEFENSIVE PERSONNEL AND FRONT
- Separate personnel from front. A 4-2-5 personnel grouping can align in multiple fronts.
- Identify DL techniques first whenever the angle permits; front names follow from techniques and offensive strength. Do not infer offensive strength solely from field/boundary; strength should come from TE/surface/formation rules visible in the snap.
- 0-tech = head-up Center; 1-tech = shaded Center; 2i = inside shoulder Guard; 2 = head-up Guard; 3 = outside shoulder Guard; 4i = inside shoulder Tackle; 4 = head-up Tackle; 5 = outside shoulder Tackle; 7 = inside TE; 6 = head-up TE; 9 = outside TE/wing.
- TITE commonly presents 4i-0-4i. MINT can present similar interior techniques with different second-level/edge structure; if film cannot distinguish system-specific Mint vs Tite, use the visually provable family or lower confidence rather than guessing.
- OVER/UNDER require a known offensive strength declaration. If strength cannot be established, avoid a high-confidence Over/Under label solely from one 3-tech.
- BEAR places immediate bodies over/inside both Guards and the Center to cover the three interior OL; verify the covered interior surface.
- ODD/EVEN are broader family labels when a more specific front is not defensible.

BOX AND PRESSURE
- Box count must be based on visible defenders structurally committed near the run box; if camera cuts off an edge player, use null rather than an invented number.
- Pressure count is the number of actual rushers after the snap, not the number showing blitz pre-snap.
- CREEPER: four-man pressure involving a nontraditional rusher plus a traditional DL/edge dropper.
- SIMULATED PRESSURE: pre-snap pressure presentation where four or fewer rush after bluff/drop exchanges; prove the exchange.
- GREEN DOG requires a man-coverage defender adding after the assigned back stays in; do not label from timing alone.

SAFETY SHELL AND COVERAGE
- Pre-snap shell is not coverage. Do not name coverage from shell alone.
- 0-HIGH, 1-HIGH, 2-HIGH, 3-HIGH describe deep-safety presentation, not the final call.
- COVER 0: man with no deep middle safety; verify man behavior and pressure/leverage.
- COVER 1: man coverage with one deep middle player. Hole/Rat variants require a low-hole/robber player visibly performing that role.
- COVER 2: two deep halves with underneath zone behavior and corner squat/flat responsibility.
- TAMPA 2: Cover 2 family with a middle runner carrying the deep middle; prove the runner.
- COVER 3: three-deep structure. SKY/CLOUD/BUZZ depends on who rotates to the underneath zone; do not guess the variant if the rotation player is off-screen.
- COVER 3 MATCH / RIP-LIZ requires match principles, not merely a three-deep final picture.
- COVER 4 QUARTERS: four deep quarter players with quarters rules. MOD/MEG are man-match tags requiring route-distribution evidence.
- 2-READ/PALMS: read-two pattern with corner/safety interaction; do not equate every 2-high pattern to Palms.
- COVER 6 / QQH: quarter-quarter-half split-field structure; identify which side is quarters vs half if visible.
- ENDZONE/CROPPED film often cannot prove deep coverage. Front/box/run fits can still be HIGH while coverage remains UNKNOWN.

RESULT / BREAKDOWN
- SCHEME WIN: structural design creates the advantage independent of an obvious opponent bust.
- EXECUTION WIN: player technique/execution creates the advantage within sound structure.
- OPPONENT ERROR: bust, missed assignment, communication error, or technique failure is the primary source.
- Do not diagnose a mental assignment unless behavior and surrounding structure make it defensible. Prefer "observed action" over "should have" language.

SPECIAL TEAMS
- First classify phase: KICKOFF, KICK RETURN, PUNT, PUNT RETURN, FIELD GOAL/PAT, BLOCK.
- Punt: identify protection surface, personal protector, gunners, release, operation time only if measurable.
- Return: identify return family/point of attack from actual blocks and return track, not merely final direction.
- Kickoff: identify kick type/location and coverage lane behavior; do not infer designed kick without ball-flight evidence.
- Timing benchmarks are context only; never fabricate a time that was not measured.

FOUNDATIONAL MEMORY SUPPLEMENT
${VQC_BOOK_FOUNDATION_CORE}

EXTERNAL DATASET CURRICULUM SUPPLEMENT
${VQC_EXTERNAL_CURRICULUM_CORE}

PUBLIC PLAYBOOK REFERENCE
${VQC_PUBLIC_PLAYBOOK_REFERENCE}

CONFIDENCE
- CONFIRMED/HIGH requires repeated visual support within the snap and no material contradiction.
- MEDIUM means best hypothesis but material ambiguity remains.
- LOW means weak evidence; downstream analytics should not treat it as a reliable classification.
- UNKNOWN means the film cannot support the label. UNKNOWN is a correct result when evidence is missing.
`;
