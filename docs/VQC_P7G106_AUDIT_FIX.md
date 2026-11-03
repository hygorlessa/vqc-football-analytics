# P7-G10.6 AUDIT-FIX — Partition, provenance, temporal evidence

**Development branch only; no merge, staging activation, production deployment, or release.**
This is a fail-closed security/metric correctness patch atop P7-G10.6.

## Server-administered dataset and reviewer admission

The user-provided `annotation.partition=DEVELOPMENT` is *not* an authoritative dataset assignment. The append-only POST now requires `formationDatasetAttestations/{snapId}` inside the *same Firestore transaction* as the new annotation, matching:

- contract `VQC-P7G10.6-AUDIT-PARTITION-01`, `source=TRUSTED_OFFLINE_ASSIGNMENT`;
- `partition=DEVELOPMENT` and `status=APPROVED`;
- exact snap/game/owner, evidence version, and analysis-run identity;
- `approvedCoachUid` matching the authenticated reviewer.

Missing, stale, invalid, revoked, or HOLDOUT admission always rejects (HTTP 422); no default DEVELOPMENT mapping. The new collection is denied by direct Firestore client rules; **no provisioning/assignment endpoint is introduced here**. A future approved offline dataset-admission operation must separately establish trustworthy partition assignment and reviewer authorization before staging writes can be enabled. Even in staging, `VQC_P7G104_DEVELOPMENT_WRITES` remains OFF by default. No existing GOLD, HOLDOUT, frozen references or other records are migrated.

## Provenance and time-safe comparison

The read-only fieldwise comparator now requires a trusted snap snapshot (loaded by trusted server-side code), the corresponding dataset attestation, and the persisted `formationVerification` original-run geometry with matching `analysisRunId`, `evidenceVersion`, and `classificationMoment=AT_SNAP`. A model argument alone cannot establish origin. Until original independent model surface observations are captured with authoritative lineage, TE, wing/H, grouping and spacing remain `NOT_COMPARABLE` and cannot inflate agreement percentages.

Only observations citing the **same trusted SNAP frame** across model geometry and human-reviewed left/right surfaces can score geometry axes. Comparing an earlier PRE-SNAP frame with a later SNAP frame abstains, avoiding false agreement across motion or shift. Unknown remains unknown; there is no interpolation or synthetic certainty.

The comparer's `trustedSnap` and `trustedDatasetAttestation` must never be populated directly from a client request, browser, coach form, or untrusted media. It is an internal pure evaluator, not an exposed API. It should be wired to the server repository only after a separate review.

## CI / operational constraints

- Regression tests exercise missing, HOLDOUT, revoked, stale, and wrong-reviewer admission.
- Emulator E2E seeds the authoritative record through disposable emulator Admin SDK only; validates rejection after HOLDOUT/reviewer/revoked/missing changes.
- Specialized E2E workflow reacts to relevant auth, client, Firestore rules, provenance and benchmark changes.
- Hosted full verification required on the *exact* audit-fix SHA, including lint, Node, FFmpeg, Python, Chromium and build.
- This work does **not** validate visual football recognition or approve real dataset use.
