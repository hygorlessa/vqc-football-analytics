# P7-G10.30 — Paged ledger consistency diagnostic (READ ONLY)

**Status:** DRAFT DEVELOPMENT. This is an advisory review of persisted
reservation receipts, NOT an independent billing reconciliation or
permission to release reserved funds. No Cloud Billing connection, money
mutation, provider invocation, API route, scheduler, deploy or real media.

## Implementation

The bounded P7-G10.28 orphan scanner now exposes `fromCursor` (the
exact SHA cursor used to read the page). The new pure function
`auditVertexLedgerPagesP7G1030` accepts a strictly validated series
of at most **20** pages and the period's persisted ledger. It:

- Rejects malformed pages, incorrect period, contradictory counters,
  pages exceeding the 50-document scan cap, invalid SHA cursors,
  broken forward cursor chains and premature page termination.
- Totals only the **page-reported** held liability cents. It explicitly
  reports `SCAN_INCOMPLETE` if a cursor indicates more pages.
- For a syntactically complete scan, reports
  `COMPLETE_MATCH_DIAGNOSTIC_ONLY` or
  `COMPLETE_LEDGER_MISMATCH` against the ledger's `reservedCents`.
  A match is **not** a provider invoice, a transactionally stable
  multi-page snapshot or external bill certification.
- Always returns `canSettle=false`, `canRefund=false` and
  `canInvokeVertex=false`. It cannot create a write instruction.

Unit tests validate matching, mismatched and incomplete scans, cursor
integrity and denial of mutation permissions. Isolated Firestore
Emulator tests audit a real read-only scan before and after orphan
quarantine, ensuring reserved cents stay held.

## Release blockers

Paginated reads can race concurrent Firestore writes and page counts do
not prove absence of hidden unscanned receipts. A future diagnostic
could take dual ledger snapshots and detect changing versions but
would still not be equivalent to Cloud Billing reconciliation. Before
any actual release of reserved cents, require genuine externally
verified project billing coverage, detached evidence signatures,
operator roles and authorization, idempotent audited settlement and
separately approved staging activation.

Issue #11 remains BLOCKING; all stacked PRs remain drafts.
