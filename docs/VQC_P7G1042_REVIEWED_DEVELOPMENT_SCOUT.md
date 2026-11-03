# VQC P7-G10.42 — Trusted DEVELOPMENT coach-vs-model scout review

**Development-only review harness, not production rollout or ground-truth
publication. NO paid Vertex, real footage, GOLD/HOLDOUT, Cloud Firestore
queries, legacy snap writes or account/budget changes.**

The P7-G10.41 Advance Scout panel now exposes *current-run AI
geometry hypotheses* with exact frame/version/run provenance and
conservative UNKNOWN fields. P7-G10.42 connects that same read-only
projection to the existing P7-G10.5/10.6 DEVELOPMENT-only original
model-vs-coach comparison and P7-G10.40 precision/abstention scorer.

The function `reviewScoutDevelopmentCaseP7G1042` takes an **already
authorized server-loaded** original verifier model record, trusted
SnapMaster, signed-off coach annotation and trusted Firestore dataset
attestation. It does not accept a newly created coach assertion as an
independent reference or create/relabel dataset partitions.

The reference must pass all of the following:
- Strict P7-G10.4 coach annotation schema and
  `COACH_MANUAL + COACH_REVIEWED + DEVELOPMENT` state.
- Trusted P7-G10.6 dataset attestation binds owner, coach, game, snap,
  original analysis run, version and approved DEVELOPMENT partition.
- The original P7-G10.5 verifier comparison validates the **same**
  persisted original-run geometry, the coach reference and overlapping
  at-snap cited frames. HOLDOUT / deleted approval / stale run or
  mismatched reviewer are **blocked**, not counted as zeros.
- The P7-G10.41 presentation must establish its own current geometry
  provenance. Merely naming a formation or seeing a geometry from an
  obsolete run does not qualify.
- Only a comparable original-run numeric distribution contributes a
  single diagnostic case. Surface naming, personnel and motion remain
  unscored without independent per-field sources.

Each eligible output retains the original fieldwise verdicts,
coach-vs-geometry distribution result and a SHA-256 identifier for the
independent owner/game/snap tuple. **One snap is one sample**;
repeat reviewers or reruns are not independent samples. The
P7-G10.40 scorer's `INSUFFICIENT_CASES` status remains in effect
for a single case, even when its label happens to match.

Every result denies source rewriting, release, publication,
spending and HOLDOUT access. This is NOT an accuracy measurement of
real gameplay until genuine independently stored DEVELOPMENT cases
have been scored under the strict dataset admission rules.

This PR contains fabricated test records ONLY and does not add
a live HTTP route, a new training-data store, coach authority bypass
or a migration of existing tendencies. Next approval requires a trusted
server-side read path using the existing dataset gates, guarded cohort
size, measured false-label/abstention breakdown and coach inspection
before any deployed user-facing promotion.
