# VQC P7-G10.34 — Read-only Firestore liability/receipt inventory

**Status: DRAFT, development only.** This is a verified *software audit workflow*,
not an actual authenticated read of the user's Cloud Firestore database, a
reconciliation of each actual invoice charge, a live migration or a spending
authorization. No real Firestore credentials are configured in CI.

## Why this exists

P7-G10.28 lists stale reservations page by page; P7-G10.30 compares
reported page totals with a supplied ledger; P7-G10.33 summarizes an
**unverified normalized billing export**. Those processes are independent:
a promotional credit balance, a zero monthly bill or a zero-row export
cannot prove which VQC provider calls have been billed.

The P7-G10.34 server-only function
`auditVertexReservationsReadOnlyP7G1034({db,period,maxPages,maxDocsPerPage,atUtc})`
now independently reads a **real passed-in Firestore instance** (emulator
in tests) but never writes anything.

- Staging project is hard-pinned to `analise-de-videos-vqc-staging`.
- The UTC month cannot be in the future; limits: 1–20 pages of 1–50
  receipts, plus one lookahead per page (at most 1,020 Firestore receipt
  reads including lookaheads); no unlimited collection `.get()`.
- Both ledger snapshots must pass the existing strict money schema.
  Their Firestore document **updateTime seconds+nanoseconds** must match.
  Even if values return to the original (ABA), a write changes updateTime
  and rejects the apparent consistency.
- All encountered receipt records must have valid strict P7-G10.25 schema,
  matching document-ID SHA. The inventory is ordered by document SHA.
  Receipts from other billing periods are counted as *scanned* but do
  not contribute to the target-month reserve.
- BigInt totals the held funds without floating-point drift; checks
  ledger `reservedCents` against receipt sum, and
  `unresolvedChargeCount` against count of `chargeUnknown=true`
  receipts.
- Stale unquarantined reservations are **reported, not mutated**.
  They remain held until a trusted recovery worker or human financial
  reconciliation separately considers them.
- The inventory digest identifies the scan's observed receipt content
  and starting ledger version. This **is not an external signed
  attestation** of billing, Firestore data completeness or permissions.

## Interpretation

`COMPLETE_MATCH_DIAGNOSTIC_ONLY`: all documents in the bounded
scope were exhausted and ledger totals match the visible receipts;
this does **not** prove the Google invoice or any per-inference charge.

`COMPLETE_LEDGER_MISMATCH`: raw reserve cents or unknown-charge count
disagrees with persisted receipt documents; investigate, don't repair
automatically.

`INCOMPLETE_SCAN`: page cap was hit before the collection ended. Never
interpret an incomplete scan as zero liabilities or an "all clear".

`LEDGER_CHANGED_DURING_SCAN`: concurrent ledger modification; this
is not a consistent financial snapshot. Re-run by an independently
authorized read-only operator when changes stop.

Missing/invalid ledgers, malformed receipts, unsupported scope or
overflow throw an explicit error. None of these conditions authorizes
settlement, refund, paid Vertex inference, merging or deployment.

## Verification and privilege boundary

- Unit tests use in-memory fake Firestore documents. They cover
  exact match, mismatched cents/counts, cross-month entries, cursor
  truncation, metadata corruption, changed ledger version and limits.
- The existing isolated, synthetic CI Firestore Emulator integration
  test has additional P7-G10.34 assertions covering real Firestore SDK
  queries, in-flight liabilities and synthetic financial mismatches.
- No new public REST endpoint, job scheduler, Cloud IAM permissions,
  Cloud Billing network access or machine-wide remote runner command
  has been created. In particular, the runner does **not** expose
  general remote PowerShell or database access.

### Real staging execution is separately gated

A future read-only operator invocation must:
1. authenticate with a separately controlled read-only principal scoped
   to the two staging Vertex budget collections and current UTC period;
2. validate **actual** project, account, database and audit intent before
   opening a Firestore client; require an explicit scope/short TTL;
3. disable writes both through IAM and code; redact ownerId/requestId,
   never export media, prompts, keys or private footage;
4. run the bounded scan, save its digest and terminal state;
5. compare with authentic billing account/specific service evidence and
   verified promotional-credit types, recognizing that a billed project
   subtotal is not a mapping to a specific Vertex request.

No live read was carried out in this PR. The [release blocker
#11](https://github.com/hygorlessa/vqc-football-analytics/issues/11)
remains open. The approximately R$ 1.33 of previously reported staging
Vertex gross usage and account-wide promotional credits **do not certify
any current Firestore reservation as settled**.
