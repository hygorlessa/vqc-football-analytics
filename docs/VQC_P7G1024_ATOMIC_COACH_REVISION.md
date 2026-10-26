# VQC P7-G10.24 — Atomic coach revision history (IN PROGRESS)

**Status:** preparation only, DRAFT branch; not a functional release fix.
Parent: P7-G10.23 exact SHA `6e95e80010c9833d034d1a6c5dcf00cc6fddd4f9`.
No merge/deploy, no real videos, GOLD/HOLDOUT, Vertex calls or Cloud writes.

## Verified problem

`FirestoreRepository.updateSnap` historically invokes `await this.addRevision`
for manual `coverage` and `front` changes **before** entering the guarded
SnapMaster Firestore transaction. If that transaction later fails due to an
owner/evidence/lease/field-CAS conflict, the revision row has already been
persisted, leaving misleading review history. P7-G10.23's atomic AI stage
publication did not address coach revision records.

## Implemented in this PR

- A *pure* `planCoachRevisionRecords` helper that does not access Firestore,
  accepts only coverage/front correction inputs, binds each record to a
  verified owner + snap + game, validates immutable revision IDs, and rejects
  duplicate IDs, empty revised values or excess reason length.
- Synthetic tests for dual edits, individual edits, unchanged values,
  missing review reason, owner/snap mismatches and duplicate revision IDs.

## Required integration (NOT YET IMPLEMENTED)

1. In `updateSnap`, remove both pre-transaction
   `await this.addRevision(ownerId, rev)` writes.
2. Reserve one unpredictable revision ID per candidate field *before*
   entering `runTransaction`. Include `qcStatus='RECLASSIFIED'` in the
   intended snap patch only for actual manual corrections with a reason.
3. After the transaction reads the current snap and validates ownership,
   evidence version, optional lease and same-field CAS, call
   `planCoachRevisionRecords` against that **current** snapshot.
4. `tx.create` every planned `revisions/{revisionId}` record *inside the
   same transaction* as the SnapMaster `tx.update` and any AI-stage
   child documents. Never call `addRevision` outside the transaction.
5. Test with **real local Firestore Emulator** that (a) successful
   coverage+front correction creates exactly two matching revision docs
   and the snap patch; (b) stale field/evidence or lost lease creates
   no revisions; (c) an existing revision ID aborts all writes; and
   (d) a no-op edit writes zero revisions. Confirm old coach history APIs
   and S1 auth/security regressions still pass.
6. Require exact HEAD hosted CI (Node/Python/Chromium/Firestore emulator)
   plus release review. None of this gives tactical accuracy certification.

## Remaining release gates

P7-G10.23 and earlier stacked branches remain unmerged. A real, globally
atomic and fail-closed pre-Vertex financial reservation (issue #11),
worker heartbeat/crash recovery, roll-forward schema/index audit,
full pipeline concurrency tests, and independent DEVELOPMENT admission
remain open. This branch does not grant staging or production deployment.
