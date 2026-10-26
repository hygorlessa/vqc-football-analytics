# VQC P7-G10.9 — Signed DEVELOPMENT Admission (offline review, DRAFT)

## Decision boundary

**Never authorizes use of a real film, writing Firestore or staging activation.** This gate verifies that a proposed developmental snap is *internally consistent* with an operator-provided, cryptographically signed inventory and two independently signed reviews. The only successful status is `PENDING_AUTHORIZED_PROVISIONING`, **not** `APPROVED`. Neither the server nor an API endpoint calls this module automatically.

The module is `server/football/signedDevelopmentAdmissionP7G109.ts` and runs exclusively on synthetic in-repository tests. No real GOLD, HOLDOUT or film metadata was accessed for this implementation.

## Signed data and immutable lineage

A custodian signs a `VQC-P7G10.9-INVENTORY-01` manifest using **Ed25519**, including inventory ID, generation, coverage declaration and the per-snap canonical play ID, exact owner/game/snap, media SHA-256, partition classification (`DEVELOPMENT`, `HOLDOUT`, `GOLD`, `UNKNOWN`). Only metadata is in the contract: no image/video bytes, frames or embeddings.

`developmentAdmissionSha256` computes the SHA-256 of recursively canonical JSON, with keys in lexical order. Signature messages have domain-separated prefixes (`INVENTORY-ED25519-V1` and `REVIEW-ED25519-V1`) to prevent reusing a signature for a different document or purpose.

The untrusted P7-G10.8 candidate packet must match an **exactly one** candidate snap in the signed inventory; the packet's SHA-256 of the *entire canonical inventory manifest* must match. Packet owner/game/snap and media SHA must equal the authoritative inventory entry. Any other listed snap sharing the candidate's **canonical play ID** or media SHA-256 blocks admission—even when footage was transcoded or renamed. The candidate cannot be classified as `HOLDOUT`, `GOLD` or `UNKNOWN` by the custodian.

## Independent authorization proof

Two signatures are required **on both the exact packet digest and inventory digest**:

- one `SECURITY_REVIEWER`, and
- one `FOOTBALL_QC_REVIEWER`.

Their unique public-key fingerprints, reviewer UIDs and key IDs must differ. Neither can be the candidate coach, owner, or inventory custodian. Each signature also binds the role, decision, reviewer and timestamp. All public keys must be separately pinned by the operator's trusted registry; keys provided alongside the untrusted submission **do not create trust**.

The key registry is **not supplied, persisted, generated or managed by VQC in this gate**. Key issuance, permission review, rotation, revocation and independent custody are future operational actions. Tests generate temporary synthetic Ed25519 keypairs in memory; no private key is committed.

The preexisting P7-G10.8 `independentlyReviewedBy` array is checked against the actual two signature-verified UIDs. A false self-declaration cannot substitute for a valid signature.

## Fail-closed cases and evidence limits

Rejects unsigned, malformed, revoked or substituted signers; duplicated key material under two IDs; non-Ed25519 public keys; packet/timestamp/role tampering; changed inventory generation or contents; missing or multiple source snap entries; HOLDOUT/GOLD/UNKNOWN classifications; reserved evaluation footage; duplicate same-play transcodes and copied exact media.

**Limits (deliberate):**
1. Signed inventory *asserts* full cross-partition lineage coverage. A valid signature proves the signer made that assertion, **not that it is true**. Independent dataset custody and a sealed full inventory audit are still required before provisioning.
2. Play identity may not catch a duplicate when an operator supplied two different canonical play IDs and media hashes for the same underlying video. Manual/video fingerprint reconciliation is a separate gate.
3. A read-only pure function cannot prevent replay. This requires durable append-only authorization history, atomic server registration, pinning inventory generation and one-time operations. **No provisioning path is created.**
4. The `reviewFingerprintSha256` result is diagnostic only; it is not a credential, a signed grant, a server trusted attestation or a bearer token.
5. Cryptographic correctness does not establish truthful training exposure, privacy consent, football label accuracy or compliance with any organizational policy.
6. The current Firestore `formationDatasetAttestations` schema is **unchanged**. No adapter automatically turns a successful offline review into an authorized document. The existing annotation writer still fails closed when the trusted registry is empty, and its staging switch remains off.

## Next explicit authorization decisions

The user/operator must separately authorize: collection of any **real** metadata; creation/management of custodian and independent reviewer identities; offline review of a sealed full protected-source registry; deduplication of play footage that differs in image/video transforms; a **server-only**, audited, append-only and replay-resistant provisioning workflow; and eventual DEVELOPMENT-only benchmark execution.

A safe integration audit also needs a real staging IAM/Firestore permission plan (without creating permissions in this gate). **No production deployment, paid inference, private film read, GOLD/HOLDOUT opening, source migration, or merge is authorized here.**
