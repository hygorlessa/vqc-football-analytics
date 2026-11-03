# P7-G10.22 — Field-granular SnapMaster transaction safety

The previous general `FirestoreRepository.updateSnap` built a complete merged
snapshot from a nontransactional prior read. Even after P7-G10.21 fenced the
lease and checked document existence/evidence version at commit, **another
coach could edit a different field at the same evidenceVersion**, and the
full merged snapshot could overwrite that unrelated edit.

## Change

- New pure `pickSnapAtomicPatch` composes **only intended fields**, a
  server-calculated `classificationEvidence` map, the evidenceVersion,
  `updatedAt` and optional derived down/distance buckets. It **never**
  updates the ownerId, snapId, processingLock or monotonic processingLeaseEpoch.
- `findConflictingSnapFields` compares the original read to the *latest*
  transaction snapshot **for all fields the writer will change**. If any of
  those fields changed concurrently, the commit rejects with
  `VQC_SNAP_CONCURRENT_FIELD_EDIT` rather than silently replacing a more
  recent value.
- Unrelated fields changed by another writer do not trigger a false
  conflict and cannot be overwritten by this patch. P7-G10.16 independent
  coach-provided Down/Distance edits therefore remain intact through AI/QC
  commits unless explicitly modified.
- Existing P7-G10.21 checks remain: owner must match, doc must exist,
  evidenceVersion must be the same, an active audited writer must hold its
  lease token/epoch and cannot write after lease expiry.
- The return value uses the latest transaction snapshot plus committed
  patch, not the old whole-document clone; game counts are recomputed
  only after successful commit.

## Limits and acceptance

This is a scoped transaction improvement, **not** a full distributed
multi-document transaction. Revisions appended by older, separate
`addRevision` calls can still leave orphan revision entries if an eventual
SnapMaster update fails; an atomic outbox/transactional revision log should
be added before general production release. Child AI artifacts and
SnapMaster commits remain separate writes; data quarantine/cleanup, request
idempotency, subscription and billing reservation controls are separate.

P7-G10.22 tests include *synthetic* same-field lost-update detection,
unrelated-field preservation, immutable lock/owner keys, and an end-to-end
Firestore Emulator patch-only write following an optional coach situation
edit. None of those tests proves actual model tactical accuracy or current
production deployment correctness. Frozen GOLD/HOLDOUT never used.

No merge, deployment, cloud credentials, paid inference, remote PC command
or real film access accompanies this change.
