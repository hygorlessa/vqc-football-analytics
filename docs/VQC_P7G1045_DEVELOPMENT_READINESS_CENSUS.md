# VQC P7-G10.45 — Bounded DEVELOPMENT readiness census

**DRAFT, disabled by default. No actual Google Cloud Firestore scan has run.**

## Purpose

Determine how many snaps **observed in the first small, owner-scoped
read window** could enter the strict P7-G10.44 coach-vs-model comparison.
Do not infer completeness, claim model accuracy, or read protected
HOLDOUT coach annotations. This is a readiness diagnostic, not the
actual visual performance evaluation or a release criterion.

## Existing authentication and exact fixed budget

`POST /api/benchmark/scout-development-readiness` under existing
server-side Firebase `requireAuth` accepts exactly an EMPTY JSON
object (`{}`). No owner, user, project, clip, game, partition, model,
frame, page, timestamp or other selector is accepted in the request.
The UID comes ONLY from the authenticated server session.

The new admission remains **OFF** until independently authorized:
- `VQC_ENVIRONMENT=staging`
- `GCP_PROJECT_ID=analise-de-videos-vqc-staging`
- `GOOGLE_CLOUD_PROJECT=analise-de-videos-vqc-staging`
- `GCP_PROJECT_NUMBER=86434161634`
- `VQC_P7G1045_DEVELOPMENT_DISCOVERY=APPROVED_READ_ONLY_01`

No production, emulator host, paid model or S2-write flags accepted.
An enable variable is **not authentication or proof of least privilege**.
A separately reviewed principal with only Firestore read privileges
is required for live operation. Do not enable this on the existing
broad writable service account without an explicit security review.

One call performs one owner-filtered, document-ID-ordered Firestore
query `limit(21)` and processes **at most 20 snaps**. For each owned
snap, it fetches only its exact dataset attestation document; failing
the APPROVED/DEVELOPMENT gate excludes the case without querying
its human annotations. After a passing attestation, it invokes the
existing strictly bounded P7-G10.44 single-case loader and P7-G10.43
comparator. All its ownership, coach-review, latest-run, version and
source-evidence rules remain effective.

## Output: only coarse aggregate readiness

- `scannedSnaps` and `approvedDevelopmentSnaps`
- `excludedByDatasetGate` (combines missing/REVOKED/HOLDOUT etc;
  never reveals individual partition membership)
- `currentComparableReviewedSnaps`
- `reviewedButNotComparableSnaps`
- `missingAmbiguousOrInvalidReviewSnaps`
- `state`: zero snaps, bounded prefix, or scan window exhausted
- `coverageIsComplete` may be true if the initial first query has
  at most 20 matching docs. **It still does NOT prove an atomic,
  consistent Firestore snapshot.**
- `estimatedFullDatasetSize` is always null.
- Every permission to deploy, settle, run inference or claim visual
  accuracy is permanently false in this report.

No owner UIDs, game names, snap IDs, coach notes, individual labels,
HOLDOUT member list, file paths, media URIs, or hashes are returned.

## Cautions and remaining operational controls

**The presence of an installed Firebase integration in the assistant
does not supply an authenticated callable Firestore operation here.**
These commits and tests do not perform a live GCP read; enabling a
production/staging environment requires independent review and an
authorized execution environment.

The server SDK's effective IAM permissions are NOT proven by code.
A Firebase-authenticated HTTP user controls only the owner ID; the
backend itself may still be using a broader service account. A
dedicated audited read-only identity should be a condition for first
execution.

Firestore read queries can incur ordinary per-document or minimum
read charges even without Vertex inference. The bounded first pass
is intended to cap the request footprint, not to waive that cost.
The existing API has per-user rate controls for expensive endpoints;
this new route also requires an external production rate policy before
any live activation, especially on multi-instance Cloud Run.

No source data is modified. Concurrency across different rows is not
a single atomic multi-document snapshot. The P7-G10.44 loader checks
optimistic read versions within each candidate; results still do not
prove global cohort stability.

If >20 snaps exist, `SCAN_WINDOW_EXHAUSTED` and
`coverageIsComplete=false` make it explicit that this is NOT a full
census, regardless of how many eligible cases were found.

The first real read should occur only after:
1. Independently verified read-only IAM and staging identity.
2. Known authenticated owner identity and protected GitHub/server
   approval or approved isolated local operator mechanism.
3. Cost/rate bounds and review of any real Firestore read charges.
4. Deliberate activation of only the specific readiness endpoint,
   never a broad paid Vertex gate.
5. Capture of the diagnostic state (not sensitive source records),
   followed by disabling the opt-in.

No merge/deploy, IAM provision, real Firestore request, paid Vertex
inference, protected HOLDOUT/GOLD reads or ledger mutation occurs here.
Issue #11 stays open.
