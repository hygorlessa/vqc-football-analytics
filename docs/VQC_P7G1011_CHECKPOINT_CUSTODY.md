# VQC P7-G10.11 — Independent checkpoint custody + synthetic CAS

**Release decision:** DRAFT only. This gate provides offline cryptographic verification and a concurrency test demonstration. It **does not** create trusted infrastructure, KMS keys, Firestore writes, a real append-only ledger, an admission, or a runtime endpoint.

## A. Architectural fault eliminated in the protocol

P7-G10.10 takes a `trustedAnchor` as an argument. If the caller invents that anchor and signing keys, a self-consistent but fabricated ledger passes. P7-G10.11 introduces `offlinePinnedCustodyP7G1011.ts` to verify a **separately pinned root**:

- Exact independent custody signing public-key fingerprint, distinct from the audit operator, dataset custodian and security/football reviewers.
- Exact audit operator public-key fingerprint and identity.
- Exact independently reviewed key-registry digest, inventory digest and epoch.
- Latest sequence AND last event hash, signed by the independent custody key.
- An independent Ed25519 custody signature over the entire canonical checkpoint envelope, including observed-at timestamp.

The parser is strict; keys cannot be injected from a reviewed admission packet. Tampering, stale registry, revoked reviewers, wrong epoch and rewritten checkpoint tip are rejected. The new function returns `PINNED_CHECKPOINT_VERIFIED_OFFLINE` only, with an audited *read-only* anchor, **never** a grant.

**Critical trust assumption:** the independently pinned root *must be acquired over a channel controlled separately from submissions and checked against real organizational custody*. Passing the supplied root from the same untrusted caller alongside a newly signed checkpoint proves nothing. Code by itself cannot create independence.

## B. Concurrent-write model — deliberately not deployable

`tools/p7g1011/offlineCasSimulator.ts` is a single-process, ephemeral test-only sandbox. Its `attempt()` shows a minimal compare-and-swap invariant:
1. Check expected sequence AND previous tip hash against state now.
2. Verify the externally signed event is bytewise-equivalent (canonical JSON hash) to the previously reviewed proposal and matches the previous tip, correct next sequence and independent operator public key.
3. Reject reused nonce, replayed case/play/media, missing or mismatched revocation, or bad signature.
4. Only within the ephemeral test instance, update the tip and retain irrevocable tombstones.

Two synthetic callers can read the same checkpoint: only the first commit can win. A second caller must revalidate a fresh proposal; assigning a new nonce does not permit duplicating the sample.

**Hard warning:** this toy single-process CAS does NOT implement cross-process transactions, real Firestore/Multi-Region concurrency, WORM retention, cloud IAM permissions, or a legitimate source of operator key trust. It is only a regression model to guide a separately authorized future implementation.

## C. Proposed *future* privileged architecture — NOT implemented

1. **Identity:** separate operator, inventory custodian, security reviewer, football-QC reviewer and checkpoint custodian principals. Hardware/cloud KMS–protected signing keys; prohibit one principal having admission write, key administration and checkpoint custody simultaneously.
2. **Trusted roots:** distribute root fingerprints/epoch out of band, with review records and independently signed root evolution. Refuse epoch changes absent dual approval and pre-registered last sequence/head.
3. **Inventory:** sealed, complete cross-partition manifest (DEVELOPMENT, GOLD, HOLDOUT, UNKNOWN), canonical play ID and recorded-video equivalence inventory. Independent verifier must check completeness, leakage across splits and supported consent/privacy basis before admitting even one sample.
4. **Atomic mutation (future):** one privileged server-only transaction validates the current checkpoint, request nonce, exact signed review, immutable source identity, and compare-and-swap. Create a single audit event and assignment only on success; all alternative paths fail closed. Revocation must be idempotent but never free source IDs. Use durable unique nonce and play identity constraints and a WORM copy outside mutation privileges.
5. **Recovery:** signed and independently backed-up checkpoint after each commit; high-water monotonic sequence replicated separately. Fail closed if copies disagree; no silent rewind, reset, automatic DEVELOPMENT backfill or migration from legacy user-selected HOLDOUT values.
6. **Operations:** explicit runbook for credential compromise, loss, rotation, emergency freeze, reviewer separation, replay response, incident response, DDoS/rate limits, IAM drift, rollback by container digest, and paid inference limits.

These are **requirements**, not operational claims; any live IAM/KMS/Firestore provisioning will require separate informed authorization.

## D. Exact work scope

- New pure `server/football/offlinePinnedCustodyP7G1011.ts`: no I/O or signing.
- New **tools-only** single-process `SyntheticOnlyCasSandbox`, with no production import path.
- Adversarial tests create all signing keys ephemerally in memory, using synthetic labels and no private football media.
- Existing `formationDatasetAttestations` trusted collection and `VQC_P7G104_DEVELOPMENT_WRITES` remain untouched.
- No changes to real GOLD/HOLDOUT, real model runs, runtime API, production Firestore, branch protection or deployments.

## E. Next independent gates

A final pre-merge security/compatibility review of the 151-commit base PR #1 is still required. No claim of football tactical model accuracy can be made from the synthetic governance tests.
