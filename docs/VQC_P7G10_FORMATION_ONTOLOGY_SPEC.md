# VQC P7-G10 — Formation Ontology v0.1

**Status:** PROTOTYPE ONLY — isolated, additive, offline. NOT integrated into production agents or deployed.

**Project:** VQC 7.3.5. **Scope:** offensive formations in DEVELOPMENT. No calls to Vertex, GCS, Firestore or any paid service. No private video, raw frames, GOLD or HOLDOUT may be bundled or committed.

## Architectural reason

The existing geometry rules map 3X1/1X3 to Trips and 2X2 to Doubles / 2x2. This is a useful coarse numerical classification, **not a complete offensive-formation vocabulary**. Personnel, attachment, grouping, spacing, backfield, motion, formation names and playbook-specific meanings must be treated as distinct dimensions. A coach may properly describe a 2X2 geometry as Double Tight rather than call the playbook formation Doubles.

The pilot is stored in:
- server/football/formationOntologyV1.ts
- tests/vqc-p7g10-formation-ontology.test.ts

Neither file modifies the existing formationRules.ts, schemas or agent prompts.

## Model: separate dimensions

1. **Camera/offense direction:** BOTTOM_TO_TOP, TOP_TO_BOTTOM, LEFT_TO_RIGHT, RIGHT_TO_LEFT, UNKNOWN. Left/right are relative to an offensive player facing the defense, never simply frame coordinates.
2. **Player census:** five offensive linemen, QB, potential receiver threats on either side of the ball/Center axis and eligible players remaining in the backfield. Unknown does not equal zero.
3. **Spatial distribution:** 3X1, 1X3, 2X2, 3X2, 2X3, 4X1, 1X4, 2X1 and others as observed. Preserve the numeric count separately from the formation name.
4. **Personnel:** 00, 10, 11, 12, 13, 20, 21, 22 and other verified personnel families, not inferred solely from apparent body size.
5. **Eligible surfaces:** attached TE, detached Y/U, wing, H-back, nub, over/covered alignment. Roster position and eligible-at-snap legality are distinct from mere geometry.
6. **Spacing:** wide, condensed, tight, nasty and measured split when image geometry permits.
7. **Grouping:** bunch, stack, cluster, double stack. These are simultaneous modifiers, not replacements for 3X1 or 2X2.
8. **Backfield:** under center, shotgun, pistol, split backs, I, full house; offset side when visible.
9. **Time:** AT_SNAP description distinct from verified pre-motion structure. Motion/shift requires independent temporal evidence of the same player's displacement.
10. **Playbook nomenclature:** term, domain, system/program scope, evidence prerequisites, source, verification grade, and alternative possible senses.

## Dictionary and limits in v0.1

The initial dictionary contains 13 documented **term senses**, not 13 universally defined formations: Trips, Bunch, Trey, Trio, Deuce (formation senses in more than one system and a blocking sense), Trey (also a blocking call), Ace (blocking), Doubles, Double Tight, Double-Tie and Y-Off. An ambiguous term is not guessed from geometric distribution. **Double-Tie remains UNVERIFIED** until a named playbook or source supports its meaning.

The model exposes offenseSideOnScreen, lookupTerm and analyzeFormationObservation. Spatial families include TRIPS, BALANCED_2X2, EMPTY, QUADS, TWO_BY_ONE, ONE_BY_ONE, OTHER_DISTRIBUTION and UNKNOWN. These are numeric families, not a claim to have recognized Trey, Deuce or any playbook-specific call. Lookup returns multiple senses where needed. UNKNOWN and PARTIAL are valid outcomes.

**Known prototype limitation:** its family inference consumes structured observations and has no image recognition, model integration, schema migration, team-playbook mapping or provenance-to-pixels verification. Features in a supplied list have not been automatically detected.

## Next implementation stages

**B — Additive schema, versioned:** introduce optional ontology fields alongside the current formationGeometry; preserve backward compatibility and atSnapDistribution. Allow multiple qualifiers with side, evidence and uncertainty.

**C — Agents:** Film Tagger extracts visible attributes first. Formation Verifier checks independent numeric and surface counts and calls a contextual term lookup. QC Validator flags unsupported certainty/term ambiguity. Tactical Analyst receives facts, not unjustified names.

**D — Coach review UI:** searchable formation vocabulary and multi-attribute tagging, side-relative camera control, numeric field serialization, evidence references and independent annotation snapshots. Do not force Other merely because a formation name is not predefined.

**E — Evaluation:** compare numeric distribution, offensive side, TE surfaces, backfield, grouping and nomenclature separately; track abstention, calibration, errors by viewpoint and recording-session leakage. D01 was already exposed to Gemini output, and must not be represented as a fully blind human assessment.

## Protection of frozen data

The P7-G8 predictions and P7-G9.2 coach reference remain unmodified. Previously explained human-description errata for D03 and D06 must be separate addenda; original hashes remain valid. The DEVELOPMENT cases can be reviewed after freeze, but cannot be treated as independent HOLDOUT nor used to fabricate pixel-grounded improvements. Never include the private video, frame bytes, private raw annotations or model keys in the source tree.

## Acceptance gates

- All old geometry rules continue to work unchanged.
- 2X2 with DOUBLE_TIGHT is representable without automatic Doubles naming.
- TRIPS+BUNCH+CONDENSED can coexist.
- Deuce and Trey distinguish FORMATION from BLOCKING and system context.
- Double-Tie is not silently equated with Double Tight.
- Four camera directions correctly map to offense-relative left/right.
- Partial counts and ambiguous orientation produce UNKNOWN/PARTIAL.
- Passing synthetic tests is **not** proof of tactical recognition accuracy.
- Full npm test/lint/build and exact-SHA CI are needed before integration or merge.

## Sources for further verification (links, not reproduced text)

- The Scouting Academy: https://scoutingacademy.com/itp-glossary-trips/
- Ohio State terminology: https://www.elevenwarriors.com/ohio-state-football/film-study/2021/03/121508/film-study-a-quick-primer-on-all-the-different-terms-and-phrases-that-make-up-ohio-states-playbook
- X&O Labs / Butte College: https://www.xandolabs.com/the-lab/offense/run-game/gap-run-concepts/the-12-personnel-gap-scheme-and-complementary-rpo-package/
- Football Toolbox: https://footballtoolbox.net/the-running-game-fold-schemes
- USA Football: https://blogs.usafootball.com/blog/959/make-your-offensive-system-player-friendly-through-terminology
- The Late Thirds: https://thelatethirds.com/football-room/understanding-football-speech/

**Rights:** no third-party playbook pages, PDFs, images, diagrams or other copyrighted source materials embedded. The terminology index is a reference-oriented starting point, subject to ongoing source audit.
