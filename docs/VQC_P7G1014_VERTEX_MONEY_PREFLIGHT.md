# VQC P7-G10.14 — Offline conservative Vertex monetary envelope (DRAFT)

## What is implemented
`server/ai/vertexMoneyPreflightP7G1014.ts` is a *pure, read-only* planner for worst-case costs of Gemini 3.1 Pro. It validates a finite, staging-only, operator-approved BRL cap; immutable period/project/model; separately supplied conservative non-discounted rates and model maxima; existing committed/reserved funds; unresolved charges; and replayed request IDs. It uses integer-cent BigInt arithmetic with ceiling + a safety buffer. It always reserves using the **trusted maximum input/output token limits**, not a cheaper coach/AI request estimate, and includes the 65,536 maximum model output-token envelope to avoid undercounting hidden thinking usage.

A successful response is `PENDING_ATOMIC_SERVER_RESERVATION` only. This is **NOT** a server transaction, billing reconciliation, external proof of balance, signed admission, Cloud Billing hard budget, or permission to invoke Vertex. There is no call site in `GeminiAIService` and **no credentials, Firestore writes, model requests or real media access**.

The rate sheet in unit tests is **synthetic**, not a current or guaranteed Vertex tariff. The owner's confirmation that all promotional credits are available is acknowledged; it is not an independently authenticated billing balance. The example value must **never** be hardcoded as an operator cap. Actual rates, service credit coverage, future pricing changes, surcharges, grounding/tool charges and non-Vertex costs require separate checks.

## Blocked next: durable atomic reservation

Before paid inference can begin safely:
1. An authorized operator pins Cloud Billing project, Vertex service coverage, monthly finite budget, price source and age, and any Google service spend cap.
2. A privileged server-only Firestore transaction must atomically check committed and outstanding reservations across **every** Cloud Run instance, acquire a replay-safe request ID, and immediately persist a unique reservation **before** calling the provider. A pure function in an untrusted caller does not guarantee concurrency safety.
3. Inputs must be restricted to bounded DEVELOPMENT-only, no GOLD/HOLDOUT, and bounded number of frames, videos and timestamps. No request may use unbounded multimodal input, grounding, code execution or tool use.
4. On response, provider timeout, errors or missing usage, keep the full conservative reservation until actual invoice/usage reconciliation; do not automatically release an unknown charge. Stop further calls if charges or pricing cannot be established.
5. Tie billed result to canonical play, evidenceVersion, analysis run, exact model, nonce, monotonic ledger version, request idempotency and independent human authorization.
6. Under simulator/Firestore Emulator prove two concurrent workers cannot both reserve the final budget, replay cannot start a second billable call, high reasoning/output estimates remain within policy, unknown charges fail closed, and deleting/canceling a task does not erase unpaid liability.
7. Do not turn on cloud inference automatically when a test passes; require the verified operator config and explicit activation with spend monitoring.

## Integration state
P7-G10.13 separately defined reasoning/output profiles. This P7-G10.14 utility is an offline precursor, NOT the final [issue #11](https://github.com/hygorlessa/vqc-football-analytics/issues/11) distributed money guard. The project still needs a real Cloud Billing/KMS connection and independent protected DEVELOPMENT admission before using the approved promotional credits. All PRs remain drafts; no merge or deploy.
