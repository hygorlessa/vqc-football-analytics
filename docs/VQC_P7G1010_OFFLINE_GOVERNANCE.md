# VQC P7-G10.10 — Offline governance and tamper-evident admission ledger

**Status: DRAFT / synthetic-only / read-only. Absolutely no DEVELOPMENT write admission.**

This branch extends [P7-G10.9](VQC_P7G109_SIGNED_DEVELOPMENT_ADMISSION.md) with the *planning and independent validation* of an offline decision ledger. It does not persist, sign, approve, deploy, provision or expose any real records, photos, clips, frames, GOLD or HOLDOUT.

## Threats addressed (within a separately controlled trust boundary)

1. **Replay**: each audit decision contains a unique 64-hex nonce digest. Within an externally checkpointed event history, reusing the nonce is rejected. Merely sending a different nonce does not make the same snap or source play independently eligible.
2. **Tampering**: Ed25519-signed event bodies bind sequence, previous event hash, action, original snap identity hash, canonical play and media hash, exact P7-G10.9 reviewer fingerprint, pinned trust registry and inventory snapshot, operator identity, nonce and timestamp. An event hash commits the signed event. Mutations, reordering and broken chains fail.
3. **Rollback**: the expected checkpoint sequence **and tip digest** are passed in a trust anchor that MUST be pinned independently of the ledger by an operator. A truncated or substituted history fails closed if the anchor is authentic and current.
4. **Revocation**: a reversal requires a prior recorded recommendation with the same signed review. Revocation creates a tombstone; the original snap/play/media remain claimed, and no new nonce can silently re-admit it.
5. **Key substitution**: the signing-key registry digest is independently pinned, and the operator Ed25519 public-key fingerprint is pinned separately. Package code cannot grant authority to keys submitted with the untrusted candidate.

All code is in `server/football/offlineGovernanceLedgerP7G1010.ts`. The output is **`PENDING_EXTERNAL_OPERATOR_SIGNATURE`** and an unsigned proposal. It does not produce an `APPROVED` Firestore attestation, use the Firestore Admin SDK or update the existing registry. The P7-G10.6 backend check continues to reject missing real-world attestation.

## Protocol sketch

The trusted operator must separately pin an `OfflineGovernanceAnchor` including:

- canonical SHA-256 of an independently reviewed Ed25519 key registry;
- SHA-256 of the fully independently sealed inventory manifest;
- Ed25519 operator public-key fingerprint and operator key ID;
- latest trusted checkpoint `sequence` and `eventHashSha256`.

A source candidate must first pass P7-G10.8 screening and P7-G10.9 signed inventory/dual independent reviewer verification. The governance validator then checks that the **complete** externally checkpointed signed event history is intact, enforces nonce and case/play/media uniqueness, and prepares the next unsigned event. Another trusted system would have to sign, commit with atomic compare-and-swap, durably store the new checkpoint and defend against replay and rollback. **That system does not exist in this PR and must not be inferred.**

## Important residual risks

- **Not WORM/immutable storage:** hash chains detect changes only against a separately preserved tip. A malicious caller can forge an entirely fresh ledger and matching anchor unless an independent trusted anchor is enforced. This pure function has no operator trust source of its own.
- **No atomic cross-process admission:** concurrent callers can plan from the same checkpoint. Signing and CAS/WORM append + durable nonce consumption must be designed as a **separate** explicitly authorized implementation.
- **No independent proof of inventory completeness:** even a valid custodian signature asserts — does not demonstrate — full GOLD/HOLDOUT coverage. Source-media duplicates with different hashes and inconsistent play identity may evade matching.
- **No signer hardware or PKI service:** this code neither creates/manages keys nor connects to cloud KMS. Only synthetic ephemeral Ed25519 test keys exist.
- **No claim of authenticated wall-clock time:** ordered timestamps are checked within a signed chain, but actual clock accuracy remains the operator's responsibility.
- **No real write capability:** no grant, no Firestore attestation, no staging writer enablement, no data migration, no invoiceable model calls.
- **No change to client-facing APIs** or releases; PR remains DRAFT.
- **No football classification accuracy claim:** only protocol integrity and offline mocks are tested.

## Next gate

Only after separately validating the sealed inventory custody and system authorization, design a *different* privileged, audited provisioning service with KMS, principal isolation, atomic checkpoint and nonce consumption, independent approval by security and coaching reviewers, refusal of unknown and protected media, idempotent revocation semantics, rollback and explicit operator approval. Until then, never treat an offline `PENDING` as `APPROVED`.
