# VQC v7.1.0 — Agent Accuracy Architecture

## Purpose

VQC 7.1 is an accuracy release. It addresses basic film-classification inconsistencies by changing the analysis method, not merely by adding more prompt text.

The release does **not** assume that a multimodal model can be made infallible. Instead, it makes basic mistakes much harder to survive the pipeline: the system requires observable geometry, independent verification, deterministic football rules, current-run lineage, and adversarial QC. When the evidence remains ambiguous, the correct output is `UNKNOWN`, `CONTESTED`, `LIMITED`, or `EXCLUDED` rather than a confident wrong label.

## Default film staff

1. **Film Tagger** — extracts observable evidence and performs the first formation census.
2. **Formation Verifier** — independently recounts the pre-snap/at-snap geometry from a narrow frame pack. It is intentionally not shown the Film Tagger's formation label.
3. **Tactical Analyst** — interprets only current-run observations plus verified geometry/frames.
4. **QC Validator** — receives video, frames, observations and Tactical Analysis, performs a third independent formation recount, and attempts to disprove the classification.

All four agents use the shared `VQC_FOOTBALL_KNOWLEDGE_BASE` curriculum. The visual agents default to the configured deep model and temperature `0` for consistency.

## The Trips-vs-Spread regression rule

The canonical family is derived from **at-snap numeric geometry**:

- `3x1` or `1x3` → `TRIPS`
- `2x2` → `DOUBLES / 2x2`
- `2x1` or `1x2` → preserve numeric `2x1 / 1x2`
- `1x1` → `BALANCED / 1x1`
- no eligible back in the backfield → `EMPTY` with distribution preserved
- BUNCH / STACK / CONDENSED / TIGHT / NUB are presentation modifiers, not replacements for the numeric receiver distribution.

`SPREAD` is treated as a style/spacing description and cannot override a visible numeric structure. A wide 3x1 is still Trips.

## Three formation checks

### Check 1 — Film Tagger

The Tagger must first identify the Center/ball axis and count eligible threats offense-left and offense-right at the snap. It stores `formationGeometry` with exact evidence-frame indices.

### Check 2 — Formation Verifier

A separate model call receives only the relevant pre-snap/snap frames. It performs a fresh census without being shown the Tagger's formation label. Deterministic `formationRules.ts` then reconciles the result.

If the verifier cannot establish trustworthy geometry, the formation becomes `UNKNOWN` / `CONTESTED` rather than retaining the Tagger's label.

### Check 3 — QC Validator

QC performs `formationRecount` from the actual video/frames. If its geometry disagrees with the Formation Verifier, `VALIDATE` is blocked and the snap is reclassified/contested or confidence is reduced.

## Grounded RawObservations

Every AI Film Tagger observation now carries `evidenceFrameIndices`. A fact that cannot point to supporting extracted frames should not become stored evidence.

This allows the Film Room and future Evidence Inspector to trace a claim such as:

> At snap: 1 eligible threat offense-left and 3 offense-right; back remains in the backfield.

back to the exact visual frame(s) that support it.

## Shared football curriculum

The curriculum re-teaches the visual agents, in evidence-first order:

- offensive personnel and the distinction between personnel and alignment;
- formations, receiver distribution, backfield, motion and shift;
- Inside Zone, Duo, Wide/Outside Zone, Power, Counter, Pin & Pull, Zone Read and Draw;
- Mesh, Dagger, Smash, Flood/Sail, Y-Cross, Drive, Mills, Verticals, Stick/Spacing/Snag and related route-family requirements;
- 5-man, full-slide, half-slide, BOB, 6/7-man, check-release and max protection;
- defensive personnel vs front;
- DL techniques 0/1/2i/2/3/4i/4/5/6/7/9;
- Tite/Mint, Over/Under, Bear and broader Odd/Even families;
- box count, actual pressure count, creepers and simulated pressures;
- 0/1/2/3-high shell vs actual coverage;
- Cover 0, Cover 1, Cover 2/Tampa 2, Cover 3 variants/Match Rip-Liz, Quarters/MOD/MEG, 2-Read/Palms and Cover 6/QQH;
- result/breakdown discipline;
- Special Teams phase basics;
- confidence discipline and camera-angle limitations.

## Snap timing gate

By default, AI film analysis is blocked until `segmentationStatus === COACH_CONFIRMED`.

This prevents high-density frame offsets from being anchored to a guessed T=0. An optional AI-assisted snap mode may be enabled only through explicit configuration and should still be reviewed by the coach before Evidence-Verified use.

## Deterministic semantic gates

`SemanticValidator` corrects or suppresses impossible combinations. Examples:

- 1x3 geometry tagged `Spread 2x2` → normalize to Trips;
- 2x2 tagged Trips → normalize to Doubles / 2x2;
- count/distribution disagreement → formation becomes UNKNOWN;
- `EMPTY` used as offensive personnel → personnel becomes UNKNOWN;
- RUN + Dagger → pass concept UNKNOWN;
- RUN + pass protection → protection UNKNOWN;
- PASS + run family → run family UNKNOWN;
- contested Formation Verifier → formation UNKNOWN;
- camera-limited deep coverage → confidence reduced/UNKNOWN;
- Tite/front-technique contradictions → QC warning / confidence restriction.

## Current-run lineage

The Tactical Analyst and QC Validator accept only artifacts with exact:

`artifact.evidenceVersion === snap.evidenceVersion`

and

`artifact.analysisRunId === snap.currentAnalysisRunId`.

The modern Film Tagger stage is considered complete only when current-run AI observations **and** current-run Formation Verification exist.

Changing the clip window/snap time invalidates the evidence version and requires a new analysis chain.

## Audit truth

An AI snap can become `AI_PIPELINE_AUDITED` only after strict persisted-artifact reconciliation confirms:

- current media/frame version;
- current-run Film Tagger observations;
- current-run Formation Verification;
- current-run Tactical Analysis linked to current observations;
- current-run QC Review linked to that Tactical Analysis;
- a terminal truthful QC outcome.

A manual coach override remains distinct from AI Evidence-Verified audit.

## Accuracy acceptance suite

At minimum, release certification must include real film examples of:

1. wide/open 3x1 Trips;
2. 3x1 Bunch;
3. 3x1 Stack;
4. motion from 2x2 into 3x1 at the snap;
5. true 2x2 Doubles;
6. 2x1 / heavy-personnel structure;
7. Empty 3x2 and Empty 4x1;
8. Nub / attached-TE presentation;
9. Endzone angle where formation is visible but deep coverage is not;
10. obscured/cropped film where the correct result must be UNKNOWN.

For every 3x1 case, no user-facing current-run artifact may finish as generic `Spread` or `2x2 Spread`.

## Cost and latency trade-off

VQC 7.1 intentionally spends more inference effort on film accuracy: Film Tagger + independent Formation Verifier + Tactical Analyst + QC Validator. This is a deliberate trade-off. The system should optimize cost only after the accuracy baseline is established.
