# P7-G10.21 — Transactional Snap processing lease with fencing (DRAFT)

## Actual improvement
An audit worker must acquire a **per-snap Firestore transaction lease** before a media, Film Tagger, Tactical Analyst or QC Validator stage. This revision hardens that lock against concurrency, stale completion and deletion.

- Strict tenant equality (`ownerId === ownerId`); an absent owner is **not** allowed.
- Token is an unpredictable `crypto.randomUUID()`, independent from the readable `lockedBy` worker name.
- `processingLeaseEpoch` is a monotonic integer **retained after release**. Fresh lease increments the epoch, renewal retains token and epoch, and a stale lease cannot clear a successor.
- Active locks cannot be reacquired solely by providing the same `lockedBy`; renewing requires the exact token/epoch, unexpired lease, original owner and unchanged evidenceVersion. Legacy active locks must expire before new acquisition.
- `releaseSnapLock` uses a transaction, only `tx.update` on an **existing document with the exact live fence**. Unlike the prior unguarded `set(..., {merge:true})`, it cannot resurrect deleted snaps or clear a new worker's lock.
- Every stage renewal is checked; refusal throws `VQC_SNAP_LEASE_LOST`. Three model-invocation sites also check the live lease again before adding child analysis artifacts; the stage's SnapMaster update is itself fenced in a Firestore transaction.
- The general `FirestoreRepository.updateSnap` commit now checks doc existence, owner and unchanged evidence version **inside** a Firestore transaction. When called by this audited pipeline, it additionally validates the fence just before writing. This closes the old read-check-then-set overwrite/deletion gap at the commit point and prevents a delayed old worker from committing AI results after its lease expired or the frame evidence changed.
- The audit stage no longer releases the lock **before** final audit verification and the last possible SnapMaster update. Failed workers attempt conditional status update/release only while they still hold their own valid lease.

## Honest remaining limits
1. This change protects SnapMaster commits. Child documents (observations, tactical analyses, QC reviews and analysis run records) are persisted separately and are not in one atomic transaction with the snap record. A lease can be revoked between the explicit pre-write check and a child write. The existing downstream evidence/run lineage gates still matter. **Atomic child artifact+snap commit and protected object cleanup remain follow-up release blockers.**
2. The original `updateSnap` method still derives its merged snapshot from a prior read before the final transaction. Although it now rejects removed docs, cross-owner access and evidenceVersion changes, **same-evidence concurrent edits to other snap fields can still be overwritten** if supplied by the prior merged document. The independent P7-G10.16 coach situation fields are deleted from unrelated update patches. Full field-granular CAS/atomic conflict detection for all other fields is a separate follow-up.
3. A fixed 20-minute lease is not a Cloud Run billing or execution-time quota. Long jobs that exceed the lease **fail closed** at renew/commit instead of silently overwriting a successor. A production worker should implement periodic heartbeat and idempotent paid model reservation; no heartbeat or cost cap was created in this PR.
4. Auth/Firestore Emulator concurrency E2E and real deployment verification must pass **separately** before merge. Pure in-memory tests cover decision invariants and static call-site coverage but are not proof of multi-instance safety. Never claim that CI certifies live IAM or Google Cloud billing.
5. The already-existing branch chain remains DRAFT. This change does NOT enable Firebase/GCP production, remote Windows execution, paid Vertex, GOLD/HOLDOUT reading, dataset admission, independent custodian signing or real football model accuracy.

## Tests and operational gates
`tests/vqc-p7g1021-audit-snap-lease.test.ts` covers empty owner, legacy locks, reentry without a token, exact renewal, stolen lock, expiry, stale successor, epoch rollback, evidence change, deleted document and audited pipeline source guards. Detailed emulator race tests with **two Firestore clients** and real runner integration are recommended before production approval.

Related release audit: https://github.com/hygorlessa/vqc-football-analytics/issues/12 . Hard paid inference budget: https://github.com/hygorlessa/vqc-football-analytics/issues/11 .
