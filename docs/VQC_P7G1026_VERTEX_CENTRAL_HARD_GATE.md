# VQC P7-G10.26 — Mandatory pre-Vertex financial admission (DRAFT)

**Scope:** development branch only. Do not merge, deploy, provision actual
billing policies, invoke a paid model, admit real video, touch GOLD/HOLDOUT,
or interpret these synthetic tests as accuracy validation.

## Implemented

- All seven known `models.generateContent` usages in
  `server/ai/geminiClient.ts` go through `meteredVertexCall`.
- This centralized service now calls `preparePaidVertexAdmissionP7G1026`
  then `reserveVertexBudgetAtomicP7G1025` BEFORE invoking the closure.
  If admission or Firestore fails, the provider closure is never called.
- Paid admission requires an *explicit* staging-only flag, a matching
  staging project, an independently supplied SHA-256 pin for a strict
  operator policy document, a finite monthly BRL-cent cap, model
  `gemini-3.1-pro-preview`, stable request ID, owner and evidence version.
- Each Film Tagger, Formation Verifier, Tactical Analyst and QC Validator
  computes a deterministic nonce from owner/game/snap/run/agent/version.
  Same in-flight analysis-run retries cannot double-reserve.
- Smoke-test, single-frame benchmark and specialist calls still go
  through the same protected meter. They lack complete trusted request
  identity on this branch, so they **fail closed** (not live-enabled).
- A reserved charge becomes an unresolved liability whether Vertex
  reports success, failure or timeout. No automatic refund is possible.
  Before the next admission, the shared ledger rejects *any* pending
  reserved amount; a provider crash before freeze cannot silently allow
  another paid call. Even if cost telemetry is unavailable, admission
  is not weakened.

## Operational boundary

Nothing in this PR sets `VQC_VERTEX_PAID_ADMISSION`, pins or provisions
the finance policy, grants role permissions, or activates Google Cloud.
Current deployments and their costs are unchanged unless a separately
approved release changes these runtime controls.

The accepted staging-only values are intentionally restrictive:
`VQC_VERTEX_PAID_ADMISSION=AUTHORIZED_STAGING_ONLY`,
`VQC_ENVIRONMENT=staging`, exact project
`analise-de-videos-vqc-staging`, pinned SHA-256 and finite
`VQC_VERTEX_MONTHLY_HARD_CAP_CENTS`.

**Do not turn these settings on without independent operator review.**
An environment variable is not an independently authenticated financial
approval or evidence of billing-credit coverage.

## Outstanding blockers before an actual paid inference

1. Prove independent trusted DEVELOPMENT media admission and verified
   input-token/media-length upper bounds for video, JPEG and prompt
   content. P7-G10.14 reserves the model's full conservative envelope,
   but a production-grade per-request media bound and tool restrictions
   are not yet audited.
2. Bind the canonical request ID to authenticated HTTP idempotency,
   upload/media custody, durable game audit job and stable run recovery;
   regenerating an analysis run ID is a different operation.
3. Add privilege separation for policy provisioning, price/rate freshness,
   funding-source checks and Cloud billing invoice reconciliation.
   Every successful attempt currently locks conservative reserved funds
   until a human reconciles it (at most one pending globally).
4. Handle worker lease renewal, cancellation, provider crash/unknown
   usage, collision/replay, rate limits across replicas and full
   auth/ownership review for every paid endpoint.
5. Add comprehensive synthetic provider injection tests and emulator
   integration for the **central invocation boundary**, followed by
   load/staging go/no-go. Pure preflight and P7-G10.25 emulator tests
   alone do not establish live billing safety.

## Synthetic verification scope

The gate test verifies default denial, wrong project/model/pin/cap,
missing evidence IDs, deterministic stage nonce, staging-only exact
policy envelope, static absence of known bypasses in the seven
generateContent callsites, and ordering in the central meter.
The preexisting P7-G10.25 Firestore Emulator tests verify monetary
reservation concurrency, replay and charge freeze. Neither calls
actual Vertex or attests to real financial balances.

Issue #11 remains a release blocker; all PRs stay DRAFT.
