# VQC P7-G10.24 — Atomic coach revision history (IN PROGRESS)

**Status:** Implementation integrated on a DRAFT DEVELOPMENT branch. Exact-head verification pending.
Parent: P7-G10.23 exact SHA `6e95e80010c9833d034d1a6c5dcf00cc6fddd4f9`.
No merge/deploy, real videos, GOLD/HOLDOUT, Vertex calls or Cloud writes.

## Verified problem

`FirestoreRepository.updateSnap` historically invokes `await this.addRevision`
for manual `coverage` and `front` changes **before** entering the guarded
SnapMaster Firestore transaction. If that transaction later fails due to an
owner/evidence/lease/field-CAS conflict, the revision row has already been
persisted, leaving misleading review history. P7-G10.23's atomic AI stage
publication did not address coach revision records.

## Implemented in this PR

- `planCoachRevisionRecords` is a pure, source- and owner-bound
  planner for coverage/front changes, with nonempty reviewed reason,
  immutable unique IDs and explicit old/new values.
- `FirestoreRepository.updateSnap` no longer publishes correction history
  with `await addRevision` before the SnapMaster update. It reserves IDs
  before Firestore retries and constructs `tx.create(revisions/...)` only
  inside the **same guarded Firestore transaction** as the snap patch
  and any same-stage AI children.
- Existing P7-G10.21 lease/evidence/owner checks and P7-G10.22 same-field
  CAS run before any revision creation. Failed commit = no change to
  SnapMaster and no new correction history.
- Real offline Auth + Firestore Emulator E2E covers successful two-field
  correction, accurate owner/game/snap provenance, no-op behavior and
  lost-lease rollback. All test records are synthetic.
- Additional pure tests cover changed/unchanged fields and invalid
  revision identity, metadata and reviewer inputs.

## Verification still required

The exact-HEAD `VQC Branch Verification` and
`Coach UI / Auth / API / Firestore Emulator E2E` must both report
**completed success** after the final commit. Green CI indicates
functional transaction invariants only, not real football accuracy
or staging/production authorization.

The older one-off `FirestoreRepository.addRevision` method remains a
separate public method for other usages. This PR fixes only the
`updateSnap` correction path: audit call sites and authorization before
assuming every revision write in the project is atomic.

## Remaining release gates

P7-G10.23 and earlier stacked branches remain unmerged. A real, globally
atomic and fail-closed pre-Vertex financial reservation (issue #11),
worker heartbeat/crash recovery, roll-forward schema/index audit,
full pipeline concurrency tests, and independent DEVELOPMENT admission
remain open. This branch does not grant staging or production deployment.
