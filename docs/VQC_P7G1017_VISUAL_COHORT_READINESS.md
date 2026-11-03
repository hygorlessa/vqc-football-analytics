# VQC P7-G10.17 — Visual DEVELOPMENT cohort readiness

**Scope: offline, read-only, synthetic tests.** Source module:
`server/football/developmentVisualCohortP7G1017.ts`. A plausible JSON file is
**not** independent proof of film provenance. The caller must have already
validated source manifest, actual decoded frames, authentic independent
HUMAN-COACH development annotation and detector run using the existing
`evaluateDevelopmentVisualBenchmark` contract (P7-G7.3.3), plus trusted
DEVELOPMENT-only inventory admission. This module does not load, annotate or
approve real video or GOLD/HOLDOUT.

## Measurement

Existing per-clip benchmark measures IoU>=0.5 box matches and tracks
identity continuity. P7-G10.17 **pools verified report data across
independent canonical snaps**, without counting frames, multiple model runs,
or independent reviewer annotations as extra examples.

Always show:

- Number of **distinct** canonical snaps (owner+game+snap), games, cameras and
  distinct source-video hashes. The same complete-game film may contain
  multiple real distinct snaps; multiple hashes or camera angles of the
  **same snap** do not create a second independent sample.
- Pooled true positives, false positives and false negatives, micro-precision,
  micro-recall, micro-F1 and matched-box mean IoU. Empty denominators are
  **null/unknown**, not 100% success.
- Camera-angle and camera-state strata; each stratum `count` reports
  evaluated **frames** (not independent snaps).
- Missed gold detections by visibility state: CLEAR, PARTIAL and
  HEAVILY_OCCLUDED. Difficult occlusions and bad camera frames stay in the
  denominator.
- Coach-confirmed consecutive identity opportunities, comparable matched
  pairs, pair **coverage**, identity switches and switch rate. A model with 0
  switches because it tracks only 2% of possible transitions fails coverage.
  Claimed comparable pairs cannot exceed actually matched consecutive-frame
  detections. Identity metrics do not certify jersey numbers or assignments.

The aggregator checks frame-level arithmetic and report-level sums so a
model cannot silently exaggerate precision/F1 or remove difficult frame
results while retaining a flattering summary.

## Prospective pilot policy (not production acceptance)

Default engineering-study thresholds: >=50 unique DEVELOPMENT snaps,
>=5 distinct games, >=2 camera angles, >=500 human-annotated objects,
precision and recall >=0.8, >=100 independent coach-confirmed consecutive
identity opportunities, identity comparable-pair coverage >=0.8, and
conditional ID-switch rate <=0.05. All thresholds are *initial prospective
study-design proposals*, not scientifically established performance goals.
Passing yields `PILOT_THRESHOLDS_MET_NOT_RELEASE_CERTIFIED`, always with
`NOT_CERTIFIED_FOR_PRODUCTION_OR_HOLDOUT` and **never** an approval for
tactical decisions, model training, or holdout leakage.

Important limitations:
- Clips within games are correlated; pooled counts and per-frame samples are
  not an independence-based confidence interval. Need game-stratified /
  cluster-aware evaluation and multiple seasons, camera heights and opponents.
- Side effects and/or cross-camera identity switches require synchronized
  timestamp anchors and genuinely independent tracking references; not
  supplied here. A camera count of two does not prove out-of-sample
  generalization.
- This assesses detection and conditional tracking consistency, **not**
  formation assignment, receiver routes, QB progressions, Cover 0/1/2/3/4,
  safety rotation, blitz concepts, run fits or offensive play names. The
  P7-G10.15 formation scorecard covers separate *limited* pre-snap structural
  dimensions.
- Synthetic in-memory tests and GitHub Actions establish correctness of
  aggregates but not player vision quality on genuine match film.
- Original detector ID, run ID, manifest SHA and annotator SHA require
  independent signing and frozen inventory control. This aggregation layer
  intentionally does **not** treat its passed metadata as trusted authority.
- Frozen GOLD and HOLDOUT shall not be accessed, modified, calibrated against
  or used as extra samples to satisfy pilot gate counts.

## Next objective work

1. Independently admit a distinct, authorized DEVELOPMENT cohort with
   identity lineage, privacy clearance and human-reviewed frames.
2. Compute paired fixed-config detection reports over 50+ distinct snaps in
   5+ games / 2+ camera types and inspect both overall and worst stratum.
3. Build separate metrics for 22-player person/side labeling, identity
   switches under occlusion and motion-specific temporal tracking.
4. Improve the model on DEVELOPMENT, freeze settings, and request
   independent release evaluation only after leak checks and authorizations.
5. Resolve financial and concurrency release blockers from issues #11 and #12,
   before any unbounded live Vertex benchmarking.

No deployment, merge, production Firebase, real video, new paid inference or
GOLD/HOLDOUT access is part of this change.
