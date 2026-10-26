# VQC P7-G10.44 — Controlled Firestore DEVELOPMENT Cohort Reader

**DRAFT; NOT ENABLED; NO LIVE FIRESTORE DATA FETCHED IN THIS PR.**

The pure P7-G10.43 cohort evaluator previously accepted only preloaded,
independently verified synthetic/DEVELOPMENT inputs. P7-G10.44 adds a
server-side read path using the existing authenticated VQC API and its
existing FirestoreRepository client. This provides the **code connection**
to the real collections but does not grant or execute real cloud access.

## Fixed read order, per explicit snap ID

1. Existing `requireAuth` middleware validates Firebase login. The
   request has ONLY `snapIds` (1–40 fixed document IDs); the UID comes
   from the verified server session, never from request JSON.
2. The endpoint is **disabled by default** and only admits explicit
   `VQC_ENVIRONMENT=staging`,
   `GCP_PROJECT_ID=analise-de-videos-vqc-staging`,
   `GOOGLE_CLOUD_PROJECT=analise-de-videos-vqc-staging`, and
   `VQC_P7G1044_DEVELOPMENT_COHORT_READ=APPROVED_READ_ONLY_01`.
   Emulator and paid/write override signals are rejected in the live
   admission path. This environment flag is NOT an IAM permission.
3. Read `snaps/{snapId}` as a single document. Abort immediately on
   missing ID or mismatched owner; **do not** read attestation or
   annotation documents for cross-owner records.
4. Read `formationDatasetAttestations/{snapId}`. Existing P7-G10.6
   checks APPROVED DEVELOPMENT, exact snap/game/owner/run/version and
   the owning coach. A HOLDOUT attestation aborts **before** any
   reference/annotation query; no HOLDOUT footage or annotation loaded.
5. Only after successful DEVELOPMENT admission query
   `formationOntologyDevelopmentAnnotations` with both exact
   `ownerId` and `snapId` filters and **limit(2)**. Require EXACTLY
   ONE coach-reviewed human annotation with a matching stored ID and
   owner/game/snap; multiple revisions are intentionally an
   ambiguous **BLOCK**, never a convenient "pick the best" result.
   Coaches can curate ambiguous references through an independent
   separately approved process; this evaluation never mutates them.
6. Re-read the same snap, attestation, annotation and bounded query to
   detect modifications and newly appended references during each
   row acquisition. A mismatch aborts the whole cohort. This is NOT
   a Firestore cross-document atomic snapshot; global consistency
   remains a separate production proof requirement.
7. Construct a model evidence object ONLY from the snap's persisted
   current Formation Verifier and a scope derived from its current
   PRE-SNAP/SNAP indices. Call P7-G10.43, which reuses strict P7-G10.42
   coach/model source validation, P7-G10.5 original-run matching,
   and P7-G10.6 exact-partition admission. Every scored snap remains
   independently tracked and protected against duplicates.

## Authenticated staging route, disabled by default

`POST /api/benchmark/scout-development-cohort`

Example JSON body (illustrative synthetic IDs only):

```json
{"snapIds":["SYNTHETIC-SNAP-01","SYNTHETIC-SNAP-02"]}
```

- Requires the ordinary Firebase-authenticated VQC user, just like
  other protected /api routes.
- Returns ONLY aggregate cohort metrics, camera-hint strata and
  diagnostic status. No owners, snap IDs, source files, frame URLs,
  coach text, access tokens, session cookies or billing records.
- A failed admission yields HTTP 403 **before Firestore I/O**;
  missing/ambiguous/stale/forbidden cohort yields HTTP 409 with
  generalized errors, not a per-snap cross-owner oracle.
- Bounded 40 snaps per request with sequential SDK reads, fixed
  collection names and limit(2) annotation queries. Firestore reads
  may incur ordinary query charges; no Vertex or media generation
  requests are made.
- Existing backend SDK credentials may carry rights beyond the
  read-only code path. **A strict read-only IAM role is NOT
  independently verified by this PR**. No code or feature flag can
  substitute for effective IAM review.

## Tests and release boundary

Tests use fabricated in-memory Firestore implementations and real
existing DEVELOPMENT validator contracts. Test coverage includes:
owner separation, HOLDOUT refusal before annotations, exact record
uniqueness, stale/ambiguous human references, change detection,
auth/env blocking, MAX 40, and no writes/provider calls.

**There has been no authenticated actual-data Firestore execution.**
The external provisioned identity, staging enablement, costs and
operational approval must be separately reviewed before enabling
a live read. The real dataset may contain zero matching or multiple
coach references; in that case the output remains blocked rather
than fabricating accuracy. Nothing in this PR promotes a synthetic
test percentage to accuracy on actual user videos.

No deployment, merge to main, IAM grants, GOLD/HOLDOUT access, paid
Vertex activation, financial settlement or changes to issue #11.
