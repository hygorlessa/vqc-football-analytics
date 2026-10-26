# VQC P7-G10.27 — Synthetic provider failure and crash quarantine

**Status:** development-only DRAFT. Based on P7-G10.26, no live Vertex,
production Firestore, paid request, operator activation, real media,
GOLD/HOLDOUT, merge or deployment.

## Design

This milestone validates the lifecycle of an already-authorized potential
Vertex call without permitting one:

1. `executeReservedVertexAttemptP7G1027` is the exact shared
   **reserve → invoke → quarantine** helper now used by the real
   `meteredVertexCall`. It can accept injected synthetic dependencies in
   offline unit tests, but the production wrapper always binds `reserve`
   to the Firestore P7-G10.25 monetary transaction, not a mock.
2. A failed reservation prevents the provider callback entirely. A
   successful or failed provider response always enters
   `freezeUnresolvedVertexChargeP7G1025` before returning/rethrowing.
   Failure to persist this freeze returns a fail-closed error; reserved
   cents remain held and the P7-G10.26 ledger-level pending-reservation
   lock continues blocking new spending.
3. A process can terminate before reaching the freeze. For such an
   orphan, `quarantineStaleVertexReservationP7G1027` accepts a SHA-256
   receipt ID **internally only**, validates the original receipt and
   project-month ledger, and uses a single Firestore transaction to set
   `chargeUnknown=true` and increment the ledger unknown-charge count
   after the receipt has aged at least **15 minutes**.
4. Duplicate recovery workers serialize on the same ledger and receipt,
   so only one increments the unknown-charge count. Early invocations
   leave the receipt unchanged. An existing late worker's own freeze
   is idempotent after recovery.
5. Most critically, recovery **never refunds, settles, deletes,
   reissues, retries, invokes the provider, or unlocks reserved cents.**
   The project remains frozen until independent billing reconciliation.
   No timer is used to infer that a provider call was never charged.

## Synthetic tests

- `tests/vqc-p7g1027-provider-failure-cycle.test.ts`: successful
  invocation ordering, reservation denied before provider, timeout
  quarantine before error propagation, freezer unavailability even after
  provider success, both failures together, and no implicit retries.
- The isolated Firestore Emulator budget E2E test additionally simulates
  an abandoned receipt, premature recovery, two concurrent recovery
  workers, and a late original worker. It verifies the unknown-charge
  counter and that reserved cents remain unchanged.
- The existing P7-G10.26 callsite coverage test was updated to
  validate the helper's literal reserve-before-invoke ordering.

All tests use synthetic text/data and a local `demo-` project. They
are **not** actual paid Vertex tests, nor evidence of tactical AI quality.

## Remaining blockers

- The orphan API is **not wired to an automatic scheduler or scanner**:
  recovery requires a trusted coordinator to supply an authentic
  immutable receipt SHA. Build a bounded, auditable recovery discovery
  procedure and privileged operator console *without allowing user-supplied
  receipt IDs through public routes*.
- The 15-minute age is a *quarantine marking threshold*, never a payment
  settlement/expiry/retry period. A provider might remain live longer.
- Implement genuine Cloud Billing reconciliation, verified operator
  signatures/config, safe bounded input media, authenticated stable
  job identity, credential-scoped roles, cross-process test with process
  termination, time skew/delayed SDK responses, and independent staging
  security review.
- Issue #11 remains BLOCKING for any real paid inference.
