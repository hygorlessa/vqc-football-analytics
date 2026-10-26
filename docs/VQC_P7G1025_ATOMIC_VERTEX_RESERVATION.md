# VQC P7-G10.25 — Firestore monetary reservation prototype

**State:** DRAFT engineering gate; not integrated into the model invocation
path. No live inference, paid calls, billing integration, real footage,
GOLD/HOLDOUT access, deployment, or production Firestore changes.

## Why the current cost meter is insufficient

`server/services/aiUsageMeter.ts` currently calls the Vertex provider first
and records usage afterwards. Its logging failures are caught and ignored.
Thus the existing cost dashboard alerts do **not** prevent overspending and
do not enforce a cross-instance, pre-inference hard stop. P7-G10.14 was a
pure calculation; it had no atomic persistent admission.

## Implemented (isolated from inference)

`server/ai/vertexAtomicReservationP7G1025.ts` adds a Firestore transaction
that:

1. Fails closed unless a strict independently pinned operator policy, finite
   cap, current UTC period and trusted existing ledger document are present.
2. Verifies the policy's stable canonical SHA-256 against a separately
   provided trusted digest; does not accept coach-configured tariff/cap data.
3. Applies the conservative P7-G10.14 worst-case token-cost estimate (BRL
   cents, rounded up, including thinking/output maximum and safety buffer).
4. Reads the single period/project ledger and immutable nonce receipt inside
   **one Firestore transaction**, serializing concurrent worker reservations
   and preventing exact nonce replay.
5. Uses `tx.create` for the reservation receipt and updates reserved cents
   on the shared ledger. On abort, no partial receipt or monetary hold exists.
6. Never auto-refunds unknown provider outcomes. A separate idempotent
   `freezeUnresolvedVertexChargeP7G1025` call marks a reservation uncertain
   and increments an unknown-charge freeze counter, denying later admissions
   until independently reconciled.

The new CI tests run with the literal demo-only
`demo-vqc-offline-runner` project and local Firestore Emulator. They model
two concurrent synthetic calls competing for a budget that funds only one,
a wrong policy digest, exact request replay, unknown-charge freeze and no
automatic refund. They never contact Vertex or a real Google Cloud project.

## What this does NOT solve

**This is NOT yet a live pre-inference Vertex spending guard.** The new
reservation function is *not called* by `meteredVertexCall` or any API route;
therefore issue #11 remains **BLOCKING**. Before activating any paid route:

- Require an external trusted operator to provision pinned policy, finite
  project-wide cap and persistent ledger. Implement audited privileged
  provisioning, KMS-backed pin/signature or equivalent independently controlled
  configuration and a deployment guard; no self-approval from the coach UI.
- Wire a single, mandatory fail-closed reservation at the **central paid
  invocation boundary** and verify every Gemini generation route goes through
  it. No bypass by fallback, override or retry.
- Derive stable caller idempotency keys from authenticated request lifecycle;
  distinct new IDs on retries can cause extra reservations/charges. Bind
  nonce to snap/game owner, stage, analysis run and exact evidence version.
- Bound actual multimodal inputs, Vertex tools, streaming, output/thinking
  tokens, model selections, concurrency and all paid endpoints. A policy
  cap only works if all possible billable actions respect its envelope.
- Introduce safe two-phase settlement and reconciliation against genuine
  Vertex/Cloud Billing, including partial failures, timeouts, unreported
  tokens and durable crash recovery. Google Cloud Budgets alone are advisory,
  not instant hard billing cutoff.
- Require independent DEVELOPMENT admission, protected sample exclusion,
  Firestore permission/index/scale audit, load tests and separately
  authorized operator/go/no-go before staging or production activation.

This branch is a non-activated engineering prerequisite only.
