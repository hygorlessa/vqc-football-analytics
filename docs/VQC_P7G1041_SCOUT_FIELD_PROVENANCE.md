# VQC P7-G10.41 — Read-only per-field scouting provenance

**Status: DEVELOPMENT DRAFT.** This is an additive presentation layer,
not a successful machine-vision benchmark or a promoted coach review.

## What has been integrated

The existing **Advance Scout** page now includes a clearly labeled
"AI hypotheses only" read-only section, for at most eight already fetched
snaps for the selected opponent. No additional Firestore, video, Cloud
Billing, GCS or model requests are issued. The project retains every
existing SnapMaster, report, tendency, vulnerability and export.

`projectScoutPresentationP7G1041(snap)` uses the previously approved
P7-G10.39 compositional taxonomy **only** when:

- A coach-confirmed T=0 exists and the snap has the current evidence
  version and current analysis-run ID.
- An original Formation Verifier record is VERIFIED/CORRECTED and
  matches the current run/version and geometry distribution.
- Geometric counts match the announced distribution; the eligible
  census is not self-contradictory.
- Every cited frame is a current-version PRE-SNAP/SNAP frame, and at
  least one is an exact SNAP phase. Invalid, missing or stale frame
  evidence denies all fields.
- No coach-reviewed reference or data-partition claim is inferred from
  historical/current model metadata.

The panel exposes separate fields with `value`, `source`,
`certainty`, `evidenceFrameIndices`, `evidenceVersion` and
`analysisRunId`. Display status is **AI_PROVISIONAL**, not
`COACH_REVIEWED`. It promotes only narrow current-run numeric
distribution/family and independently constrained EMPTY backfield.
Offense-relative direction, tight-end surface specifics, personnel,
motion and defensive coverage remain UNKNOWN until independently
verified. It NEVER changes saved legacy formation names, tactical
claims, or tendency denominators.

The UI is a current-run **review preview**, not published
ground truth or an upgrade to the production classifier.

## Validation and future DEVELOPMENT comparisons

Synthetic tests cover current-run geometry, stale run/version,
missing/incorrect SNAP citations, unknown orientation, bad timing,
geometry conflicts, invalid six-eligible configurations and unchanged
historical classification. No real video/GOLD/HOLDOUT is used.

Next: P7-G10.42 should connect an independently loaded, pre-existing
coach-reviewed DEVELOPMENT annotation and trusted dataset attestation,
using the P7-G10.5/P7-G10.6 guards. It should score reviewable per-field
disagreements **without rewriting AI observations or ground truth**.
The existing P7-G10.40 synthetic scorer alone cannot prove accuracy.

Any real model evaluation or cloud inference remains gated. No
merge, deploy, IAM permission changes or financial settlement.
Issue #11 remains blocking.
