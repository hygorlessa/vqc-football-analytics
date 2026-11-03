# VQC P7-G10.43 — Attributed DEVELOPMENT scout cohort diagnostics

**DRAFT / OFFLINE.** No actual DEVELOPMENT footage, live coach records,
Firestore documents or Vertex calls are read in this change. No HOLDOUT
access, dataset relabeling, model training, deployment or financial settlement.

## Why P7-G10.42 single-case "matches" cannot establish performance

The prior P7-G10.42 adapter compares **one** authenticated/reviewed snap
against its original Formation Verifier record. A single matching label is
a useful QA datum, **not** a model accuracy rate. P7-G10.43 adds a bounded,
deterministic cohort evaluator and explicitly measures selective agreement
**and** refusal/abstention. The base model has not been benchmarked against
real coach-reviewed data by this PR.

Use `evaluateScoutDevelopmentCohortP7G1043(rows)` on no more than 100
*server-loaded and independently admitted* sets of:
- trusted SnapMaster and dataset-attestation document;
- persisted original-run model evidence;
- matching coach-reviewed DEVELOPMENT annotation.

Each item is **re-reviewed** by P7-G10.42 (which calls the P7-G10.5
source verifier and P7-G10.6 trusted partition gate). Any blocked
item, wrong owner, missing attestation, stale run, revoked approval,
HOLDOUT reference, or duplicate `ownerId + gameId + snapId` **rejects
the whole cohort**. The evaluator never drops difficult cases to
inflate precision. Reprocessing or a second reviewer of the same snap
does not create new independent data.

## Outcome metrics

- **Correct:** both numeric eligible-side split and compositional
  family match the coach reference on shared, current SNAP evidence.
- **Wrong:** comparable original model classification disagrees.
- **Abstain:** reviewed case cannot be compared, without pretending
  this is a correct identification.
- **Selective exact-match rate:** correct / (correct + wrong);
  **null** with zero predictions, NEVER 100%.
- **Prediction coverage:** (correct + wrong) / all reviewed rows,
  including abstentions.
- **Wilson 95% lower bound:** a conservative confidence bound for the
  conditional exact-match rate; does not compensate for nonrandom
  source footage, multiple correlated plays or human reviewer bias.
- **Per-camera and per-family diagnostics:** counts, errors,
  abstentions, coverage, selective agreement and Wilson lower bound.
  Camera groups are based on optional `COACH_PREUPLOAD` metadata;
  they are **not** independently verified camera-type ground truth.
  Unsupported/malformed metadata becomes UNKNOWN.
- **Backfield groups:** independently separate coach-reviewed EMPTY,
  NONEMPTY and UNKNOWN, not as if EMPTY were exclusively a receiver
  distribution such as Trips or 3x2.

## Provisional thresholds (engineering diagnostics, not rollout gates)

All numbers are **declared engineering hypotheses**, not proven
clinical/statistical guarantees or actual model results:

- At least **30** independent snaps from at least **3** games.
- At least **2** coach-declared camera types with >=10 snaps each.
  Every known-angle stratum must have >=10 samples; UNKNOWN <=10%.
- At least **2** formation families with >=8 snaps each. Each present
  known formation family must have >=5 samples.
- Overall selective agreement >=90%; coverage >=85%.
- Overall Wilson 95% lower confidence bound >=80%.
- For each supported camera stratum (>=10 cases), coverage >=80%
  and selective agreement >=85%.

Low sample size, insufficient game diversity, angle unknowns or
underpowered strata => `INSUFFICIENT_SUPPORT`. Well-powered cohorts
with weak quality => `QUALITY_CONCERNS`. A cohort satisfying every
diagnostic emits `DEVELOPMENT_DIAGNOSTIC_THRESHOLDS_MET`: this is
**NOT** an authorization to deploy, infer paid media, retrain, export
individual coach records or consume HOLDOUT.

Every result explicitly includes:
`evaluationScope=OFFLINE_DEVELOPMENT_CONTRACT_ONLY`,
`cameraProvenance=COACH_PREUPLOAD_HINT_UNVERIFIED`,
`coachReviewAttestation=VALIDATED_CONTRACT_NOT_LIVE_DATABASE_CUSTODY`,
`releaseStatus=NOT_HOLDOUT_VALIDATED`, and all
`canDeploy`/`canSpend`/`canRetrain`/`canAccessHoldout` false.

## Scope and known limitations

- No authentic DEVELOPMENT cohort was loaded; the CI fixtures are
  **fabricated synthetic inputs** that exercise contract enforcement.
  Even when these synthetic rows produce a perfect 36/36 result, that
  is not a VQC vision-model precision or visual correctness claim.
- The P7-G10.42 review only scores a class when the coach's full
  receiver census is established. It cannot yet calculate a
  real-world false confident label rate on genuinely **unobservable**
  footage; a future separate visibility-reviewed negative cohort is
  needed. Do not report zero false positives from this evaluator.
- Per-camera stratification is self-reported/upload metadata, not an
  independent viewing-angle audit. Calibrate camera type against
  footage through an authorized, reviewed protocol before considering
  production accuracy claims.
- Stratified plays may be correlated within one game. Three distinct
  games is an engineering minimum, not proof of independence or
  cross-team generalization. Report the distributions.
- This module is pure; no API/job/storage integration is introduced.
  Next, wire a bounded **read-only** server authorization layer with
  preserved dataset attestation and auditable, coach-reviewed source
  provenance before measuring true DEVELOPMENT behavior.

**No merge, deployment, paid Vertex, change to existing GOLDs/HOLDOUT,
or financial cap changes. Release blocker #11 remains open.**
