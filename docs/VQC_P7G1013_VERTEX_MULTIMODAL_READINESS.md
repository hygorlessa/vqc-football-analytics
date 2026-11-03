# VQC P7-G10.13 — Vertex multimodal reasoning profiles (DRAFT)

## Scope and budget
The owner explicitly authorized using the available Google Cloud promotional credits for improving VQC, including possible paid Vertex inference. **This change does not initiate those calls**: no Cloud Billing, project credentials, private training media, or GCP execution connection is exposed to this GitHub-only development session. The previous illustrative credit figure of R$ 1,779.29 is a user-confirmed available balance, not an independent live billing read. Never substitute an editable VQC cost widget for a billing record.

Before any real invocation, implement and verify the distributed, fail-closed pre-inference money reservation in [issue #11](https://github.com/hygorlessa/vqc-football-analytics/issues/11); hard stop for unknown charged media length/input usage/thinking, Firestore failures or unavailable trusted rates, plus an independently set Google Cloud Vertex service spend cap where available. Paid inference is separately authorized by the owner but requires operational spend safeguards and proper credentials. Keep GOLD/HOLDOUT entirely unavailable.

## Current changes (CI-testable without paying)

- VQC continues to use `gemini-3.1-pro-preview` as its explicitly configured flagship model, through the Vertex `global` inference endpoint (no implicit switch to Developer API).
- A single, versioned, per-agent function `buildVertexExecutionProfileP7G1013` now explicitly sets `maxOutputTokens` for **all seven** `generateContent` call paths while preserving the previous smaller model smoke test output cap.
- For Gemini 3-family requests, substantive coaching/film agents use `thinkingLevel: HIGH`; a tiny authenticated smoke test uses `LOW`. Legacy Gemini 2.5 models continue with native thinking defaults rather than passing Gemini 3-only settings.
- Formation Verifier: 4,096 max output tokens; Film Tagger: 8,192; Tactical Analyst: 8,192; QC Validator: 4,096; Advance Scout & Special Teams specialist: 3,072; single frame benchmark: 1,536; model smoke: capped at existing value. These are **response+thinking-output request limits**, not billing reservations or complete video/input cost ceilings.
- All requests continue through `meteredVertexCall`, but it remains a **post-invocation** telemetry service that does NOT itself prevent charging. No budget gate is falsely marked as complete.
- No real prompts, videos, key files, test resources or customer data were committed.

## Tactical quality and formal evaluation

Before activating paid analysis on explicitly admitted DEVELOPMENT-only synthetic/test data:

1. Compare **native clip + dense timestamped frames** against **dense annotated frames only** on an owner-authorized DEVELOPMENT evaluation set. Existing Video understanding defaults may sample fast play events too sparsely; pre-snap motion and snap timestamp validation require dense observations and human review. Avoid asserting that a single video frame proves post-snap assignment.
2. Score primary formation geometry, personnel, eligible receivers, TE/wing/bunch/stack, strength, backfield, coverage shell vs post-snap rotations, front/gaps/leverage, run fits, concepts, pass-protection cues, motion and uncertainty **separately**. Never label all 3-receiver variants simply `Trips` nor mistake Spread for Trips. Use strict nested football taxonomy and evidence citations, no unsupported categorical predictions.
3. Run a true blinded, leakage-resistant paired model study: coach-reviewed DEVELOPMENT set only, one sample per canonical snap, fixed prompt/ontology/model/temperature/token settings, include abstain/CONTESTED and visible camera limitations; no GOLD/HOLDOUT peeking or model selection against the test set.
4. Log input, output, thinking and cached tokens, unknown pricing/usage, per-agent latency and schema/grounding/abstention error. Use **official billing** to reconcile estimated costs. Maintain a small pilot budget and stop the batch when it reaches its trusted limit; do not consume the entire promotional grant simply because it exists.
5. Preserve explicit schema validation and human edits; do not auto-promote model self-citations or generated trajectories to independently observed human ground truth.

## Future (not yet implemented or billed)
- High/medium media resolution A/B for dense frames, explicitly bounded FPS and clip window with evidence version.
- Controlled repeated static curriculum prefix / explicit caching only after privacy and Vertex TTL/cost check.
- Batch jobs for approved DEVELOPMENT examples only, with a bounded and cancelable job envelope; do not enqueue bulk jobs using the entire film library.
- Owner-readable budget ledger with transactionally reserved preflight spend, upper bounds and stale-work reconciliation across multiple Cloud Run instances.
- Dynamic engine per task after independent coach review and objective score; never downgrade flagship silently to an unevaluated cheaper model or change confidence calibration without evidence.

## Source documentation
- https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-1-pro — Gemini 3.1 Pro preview, 1M context and output limit, multimodal and thinking support.
- https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/thinking — `thinkingLevel` for Gemini 3; not both `thinkingLevel` and `thinkingBudget`.
- https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/capabilities/video-understanding — video timestamps, FPS and detail tradeoffs, dense frame needs.
- https://docs.cloud.google.com/billing/docs/how-to/budgets-spend-caps — scope and limitations of billing-side service spend caps.

## Release boundary

The above applies only to the VQC source branch and offline CI until integration is explicitly approved. No merge, deploy, actual paid request, Firestore writes, new source media, training, model fine-tuning or protected HOLDOUT/GOLD read occurs in this PR.
