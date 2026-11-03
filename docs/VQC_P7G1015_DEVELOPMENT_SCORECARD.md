# VQC P7-G10.15 — DEVELOPMENT Visual/Tactical Readiness Scorecard

## Scope and trust boundary

**Offline and read-only.** This module does not inspect real film, re-open real GOLD/HOLDOUT, generate AI analysis, grant dataset admission, mutate a coach reference, or connect to Firebase/Vertex. It accepts only objects already passed through the P7-G10.5 fieldwise original-run compare pipeline. **The wrapper itself is not a new provenance gate**; trusted input provenance and server-side signed DEVELOPMENT admission remain independent prerequisites.

`server/football/developmentScorecardP7G1015.ts` adds a controlled report layer. A scorecard is **never** equivalent to certification, and a passing pilot gate must not turn on automatic tactical actions or merges.

## Why a 100% score can still be poor

A classical agreement metric (`MATCH / (MATCH + MISMATCH)`) can be 100% with **just 1 independently checked snap**, or while missing most TE/wing/motion observations. The new report always includes:

- independent snap count (unique owner+game+snap across all runs and reviewers, enforced by P7-G10.5);
- count of independent games (owner+game, to reveal concentration of many snaps in one game);
- scored, blocked and insufficient comparisons, and **all noncomparable/contested values**;
- per-axis scoring coverage (comparable snaps / all distinct submitted snaps);
- empirical agreement and **Wilson 95% lower bound**, not a false 100% certainty from tiny `n`;
- missing/blocked evidence count for all twelve P7-G10.5 formation dimensions;
- threshold failures with explicit axis and reason; strict enforcement that non-blocked comparisons include **all twelve** dimensions exactly once rather than cherry-picking matches.

By default a prospective DEVELOPMENT pilot requires at least 30 distinct snaps, 5 games, >=80% comparable coverage and Wilson lower 95% >=75% **for each** of these three currently independently scoreable axes: numeric receiver distribution, offense-relative side and backfield eligible count. The thresholds are initial **engineering study design assumptions**, *not* established accuracy standards or release criteria. Changed thresholds must be versioned, justified and approved before comparison.

All other dimensions — attached TE, wing/H, bunch/stack/grouping, spacing, specific playbook name — remain visible but **NOT_COMPARABLE** unless original-run, independent structural evidence is actually persisted and attested. The scorecard deliberately does not score those fields as correct based on generated/unproven surfaces.

## Never claim production-readiness from a pilot

The output field `certification` always equals `NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT`. Even `PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED` says nothing about generalization to other opponents/cameras, post-snap coverage, blocking/assignments, receivers' route responsibility, player tracking, trajectory motion accuracy, tactical game plans, model safety or real inference costs.

**Statistical caveat:** Wilson confidence intervals presume independent Bernoulli evidence; 30 snaps from five games are still clustered. Group counts are displayed, but the result is *not cluster-adjusted* and should not be used as a definitive inference claim. Future multi-game evaluation should apply game-level bootstrap confidence intervals before scientific performance conclusions.

The sample unit is a canonical snap, never frames, independent coaches, model runs, annotations or retries. HOLDOUT and frozen GOLD cannot be used to tune these gates.

## Next objective checks

1. Obtain an independently authorized DEVELOPMENT dataset inventory with provenance, coaching review, consent and frozen source-media hashes; do not use HOLDOUT or production data.
2. Run paired model vs coach comparisons using the same stable samples across vision configurations. Calibrate and report `UNKNOWN` and `CONTESTED` rather than cherry-picking easy snaps.
3. Add original-run surface provenance for attached TE, wing/H, grouping and spacing. Add per-game/camera stratification, then inspect error cases with visual evidence.
4. Separately measure player detection/identity metrics (`IoU >= 0.5`, F1, ID switches, track continuity and missing observations), then post-snap tactical concepts and play responsibility.
5. Fix deployment auth/lease and budget gates (issues #11 and #12). Synthetic CI does not mean the 45%-readiness product is ready for release.

No merge, deployment, real dataset registration, billed Vertex invocation or security relaxation is authorized by this development-only module.
