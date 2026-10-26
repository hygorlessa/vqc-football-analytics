# P7-G10.29 — Offline BILLING CASE preparation (not settlement)

**Status: DRAFT DEVELOPMENT. No financial ledger writes or authority to
release funds, refund, enable paid Vertex, or trust a raw invoice claim.**

P7-G10.28 finds candidate liabilities without mutation. This stage
constructs a deterministic *unverified* reconciliation case for a
previously quarantined receipt only. Inputs include:

- The immutable P7-G10.25 reservation receipt and its existing period
  ledger, both parsed with their strict existing schemas.
- A caller-*claimed* Google Cloud Billing export containing a document
  SHA-256, claimed BRL charge cents (or unknown), project/period and
  observation timestamp. The source label is not authenticity proof.
- A trusted server clock for chronology checks.

The pure helper rejects mismatched project/month, malformed hash/currency,
inconsistent budget, unquarantined charges, future invoices or exports
dated before the reservation. The output includes a stable SHA-256 case
fingerprint; a summary of reserve still held, claimed charge and one of
`CLAIM_NOT_ITEMIZED`, `CLAIM_EXCEEDS_RESERVE` or
`CLAIM_WITHIN_RESERVE`. It ALWAYS returns:
`state=UNVERIFIED_EXTERNAL_CLAIM`,
`canSettle=false`, `canRefund=false`, `canInvokeVertex=false`.

**Even a claimed BRL 0.00 invoice does NOT unlock reserved cents.**
Verifying Cloud Billing export authenticity, account ownership, invoice
coverage, credit offsets, token charges, service taxes, other services
and double-counting requires independent privileged evidence; a hash is
integrity identification, not cryptographic origin attestation.

This module creates no Firestore transactions, Cloud calls, API endpoints,
reviewer roles, signed approvals, Cloud Billing connections, recovery
scheduler or paid experiments. The tests are synthetic and verify that
a forged or incomplete invoice does not produce a settlement. The
financial ledger remains frozen until independent operator-reviewed
reconciliation is designed, implemented and separately approved.

Issue #11 remains BLOCKING. Keep stacked PRs DRAFT; no merge or deploy,
no real films/GOLD/HOLDOUT and no unverified spend.
