# VQC P7-G10.40 — DEVELOPMENT-only scouting quality diagnostic

**No paid model, no real video, no live service, no HOLDOUT, no deployment.**

P7-G10.39 adds a compositional scout vocabulary; P7-G10.40
scores the classifier against *explicitly labeled*, strictly separate
SYNTHETIC and COACH_REVIEWED_DEVELOPMENT annotations.

The input schema refuses any partition other than SYNTHETIC or
DEVELOPMENT, demands coach-reviewed provenance on DEVELOPMENT rows,
requires one SHA-256 case identifier per record and checks coherent
visibility and formation distribution fields. An unobservable reviewed
case must be UNKNOWN on both label dimensions; otherwise it is
rejected. Promoting a confident guess against an unobservable case
counts as an **unsupported claim**, not a correct prediction.
UNKNOWN and CONTESTED predictions are reported as abstentions,
never silently counted as accuracy.

The evaluator reports correct / incorrect / abstained / unsupported
claims, precision among predictions, reviewed DEVELOPMENT count
and scan sufficiency. It accepts at most 100 cases per call.
**These are diagnostic metrics only, not an AI model benchmark.**

Every report says:
`releaseStatus=NOT_HOLDOUT_VALIDATED`,
`canDeploy=false`, `canSpend=false`,
`canPublishAsGroundTruth=false`.

Current automated tests intentionally use only synthetic geometry.
The offline evaluation harness has not run the VQC neural inference
pipeline and provides no evidence that formation prediction actually
improved. Coaching-reviewed DEVELOPMENT snapshots may be supplied
later under the existing partition and frozen-GOLD protections.

Before production rollout, run a multi-clip coach-reviewed DEVELOPMENT
evaluation with defined false-positive and abstention thresholds,
validate camera-angle strata and sample size, record deterministic
version hashes, and request separately authorized HOLDOUT assessment.
Keep issue #11 and paid provider access controls unchanged.
