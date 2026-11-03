# P7-G10.28 — Bounded read-only discovery of orphaned Vertex funds

**Status:** DRAFT DEVELOPMENT only. No public API route, UI, scheduled job,
Firestore release mutation, Vertex inference, operator credit assumptions,
production deployment or protected GOLD/HOLDOUT access.

## Scope

`discoverStaleVertexReservationsP7G1028` is an *internal* Firestore read-only
ledger inventory helper. It requires an existing valid operator-staging
project/month ledger and validates each immutable receipt against its document
ID and schema. The helper never accepts user-supplied owner IDs to search for
other tenants; it emits only receipt SHA, period, reservation amount, UTC age
and read-only page metadata. No original media, prompts or player details.

The scan reads receipts in stable document-ID order and limits each page to
**at most 50 processed receipts plus one lookahead**. It always exposes
`hasMore` and a deterministic SHA cursor, even when a page contains no
receipts from the requested month. It never claims the page total is a
complete financial balance. Malformed receipt/ledger or clock inconsistencies
stop the scan instead of skipping suspicious entries.

A stale receipt is a candidate when its last persisted
`reservedAt` timestamp is at least 15 minutes old and it has
`chargeUnknown=false`. Already quarantined rows are shown only as page
counts. Discovery never assumes an older receipt is free from charges.

`quarantineStaleVertexReservationP7G1027` remains the separately guarded
single-receipt write operation; this PR does **not** add an automated scanner
or background runner, nor does it create a bulk action that could
unexpectedly mutate production money balances.

## Verification

- New pure unit tests reject invalid periods, cursors, clocks, nonfinite caps
  and pages over 50. Static checks verify no Firestore writes in scanner.
- Extended local Firestore Emulator E2E creates a synthetic reservation,
  checks fresh receipt is excluded from stale discovery, checks a stale
  candidate appears with no ledger mutations, races two recovery workers
  and verifies that the quarantined receipt no longer appears as actionable.
- All emulator runs use only `demo-vqc-offline-runner` and never invoke
  Gemini or Google Billing.

## Still blocking release — issue #11

There is no independently authorized operator account/UI for money
reconciliation, no signed billing evidence, no invoiced cost reconciliation,
no privileged scanner scheduling, no authenticated crash-recovery
orchestrator, and no real paid call admission approval. Safe discovery does
not constitute a spending release. Pagination must be exhausted and
multiple pages may be needed. Only a privileged, independently reviewed
future component may consume this internal inventory.
