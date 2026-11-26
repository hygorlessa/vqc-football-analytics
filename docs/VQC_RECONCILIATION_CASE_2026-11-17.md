# Reconciliation case — staging Vertex ledger, 2026-11 (prepared 2026-11-17)

**Status: EVIDENCE ONLY. This document releases nothing and changes no ledger.** It follows the vocabulary of
`docs/VQC_P7G1029_OFFLINE_BILLING_CASE.md`: every number below is an unverified external claim measured by the operator's
own read-only tooling, not a Cloud Billing invoice, and it does not by itself unlock any reserved cents.

## What the ledger holds

Ledger `analise-de-videos-vqc-staging_2026-11` (read-only):

| Field | Value |
|---|---|
| operatorBudgetCapCents | 150000 (R$ 1.500) |
| reservedCents | 117960 (R$ 1.179,60) |
| settledCents | 0 |
| unresolvedChargeCount | 40 |

The 40 reservation receipts (`vertexBudgetReservations`) are all dated 2026-11-17, all `RESERVED_PENDING_PROVIDER` with
`chargeUnknown=true`, all for `gemini-3.1-pro-preview` under policy digest prefix `c86a625f`, 2949 cents each:
FILM_TAGGER 13, FORMATION_VERIFIER 13, TACTICAL_ANALYST 7, QC_VALIDATOR 7.

## What Vertex actually served for the same period

Cloud Monitoring, project `analise-de-videos-vqc-staging`, metrics
`aiplatform.googleapis.com/publisher/online_serving/{model_invocation_count,token_count}`, interval from
2026-11-17T00:00:00Z to the time of the query, read with the operator's own gcloud credentials:

| Model | Invocations (HTTP 200) | Input tokens | Output tokens |
|---|---|---|---|
| gemini-3.1-pro-preview | 40 | 967,979 | 145,974 |

The count matches the receipts one to one: 40 reservations, 40 successful invocations, no other model that day.

## Bounds on what those calls can have cost

Public prices known to the repo (`server/config/flagshipModelPricing.ts`, US$ per million tokens, input/output):
standard 2/12, long-context 4/18, converted at 4.9872.

- Measured tokens at the standard tier: 0.968 × 2 + 0.146 × 12 = US$ 3.69, about R$ 18.
- Same tokens at the long-context tier: 0.968 × 4 + 0.146 × 18 = US$ 6.50, about R$ 32.
- Unmeasured thinking tokens: the output metric may not include them. Each agent's `maxOutputTokens` (thinking and answer
  share it) was at most 8192 at the time, so 40 calls cannot exceed 327,680 output tokens: with the long-context output
  price that adds at most US$ 5.90. A hard upper bound is therefore 0.968 × 4 + 0.328 × 18 = US$ 9.78, **about R$ 49**.

So the 40 calls cost between roughly R$ 18 and R$ 49, against R$ 1.179,60 held.

## Limits of this evidence

- Monitoring metrics are not an invoice. Late or missing data, adjustments, taxes and credits are not visible here.
- Request-level attribution is not possible: the bound uses the whole project's traffic for the day, which only
  over-states the gated calls.
- The Cloud Billing API and a BigQuery billing export are not enabled in the project, so no billed line exists to compare.
- Calls made on earlier days (2026-11-02 to 2026-11-10) went through no gate and are outside this ledger.

## What would be needed to release the held cents

The repo's design keeps the ledger frozen until a reconciliation is separately approved (docs P7G1029 and P7G1033). The
smallest change that keeps the cap protective is to move the 40 holds from `reserved` to `settled` at the evidence's upper
bound instead of the worst-case reservation, leaving the cap, the request nonces and the receipts untouched. This is an
operator decision and has not been made.

## Applied (2026-11-17)

The operator approved the proposal in chat and it was applied directly in Firestore with the account owner's credentials, with a precondition on the document's update time so a concurrent change would have aborted it. Ledger `analise-de-videos-vqc-staging_2026-11`: `reservedCents` 117960 to 0, `settledCents` 0 to 4900, `unresolvedChargeCount` 40 to 0. The cap (150000), the 40 receipts in `vertexBudgetReservations` and the request nonces were not touched, so the receipts still read `RESERVED_PENDING_PROVIDER` while the ledger no longer holds them: a ledger-versus-receipts audit will report that difference, which is expected. The change is recorded in `vertexBudgetReconciliations/2026-11-17-manual-operator`. The 4900 cents are the upper bound of measured usage, not an invoice. Offline check with the repo's own preflight and the gemini-4-carbon policy: the corrected ledger admits 16 calls of 9061 cents before `GLOBAL_OPERATOR_BUDGET_EXHAUSTED`.

## Second round (2026-11-18)

After the first reconciliation the ledger held 22 further reservations (10 gemini-4-carbon at 9061 cents, 12 gemini-4-hydrogen at 4531 cents, 144982 cents in total), settled 4900, cap 150000, and the next Film Tagger call was refused with `VQC_VERTEX_GLOBAL_OPERATOR_BUDGET_EXHAUSTED`. Cloud Monitoring from 2026-11-17T20:00Z to 2026-11-18T03:00Z: gemini-4-carbon 7 invocations answered 200 and 3 answered 429 (177,907 input and 25,537 output tokens), gemini-4-hydrogen 12 invocations answered 200 (292,024 input and 30,514 output tokens): 22 calls against 22 receipts, the 429s not executed. The output metric includes thinking tokens (the first Carbon call stopped exactly at its 16384 cap). Upper bound: Carbon at the 12/60 US$ ceiling about US$ 3.7, Hydrogen at the 6/30 ceiling about US$ 2.7, together about US$ 6.4, about R$ 32. Applied with the operator's approval, same method and precondition as the first round: `reservedCents` 144982 to 0, `settledCents` 4900 to 8100, `unresolvedChargeCount` 22 to 0; cap, receipts and nonces untouched; recorded in `vertexBudgetReconciliations/2026-11-18-manual-operator`. The 8100 cents are an upper bound of measured usage, not an invoice. Offline check with the repo's own preflight and the Hydrogen policy: the corrected ledger admits calls until `GLOBAL_OPERATOR_BUDGET_EXHAUSTED`, see the count below.


## Third round (2026-11-24)

The ledger held 29 further reservations (all gemini-4-hydrogen at 4531 cents, 131399 cents in total, 2026-11-19T12:26Z to 2026-11-24T00:42Z), settled 16100, cap 150000, and a Tactical Analyst call was refused with `VQC_VERTEX_GLOBAL_OPERATOR_BUDGET_EXHAUSTED`. Cloud Monitoring from 2026-11-19T12:00Z to 2026-11-24T00:45Z: gemini-4-hydrogen 33 invocations answered 200 and 41 answered 429 (806,391 input and 83,282 output tokens; the 33 exceed the 29 receipts, so the bound also covers calls outside the gate). Upper bound at the 6/30 US$ ceiling: about US$ 7.34, about R$ 36.6, rounded up to 3700 cents. Applied with the operator's approval, same method and update-time precondition as the earlier rounds, in one atomic commit: `reservedCents` 131399 to 0, `settledCents` 16100 to 19800, `unresolvedChargeCount` 29 to 0; cap, receipts and nonces untouched; recorded in `vertexBudgetReconciliations/2026-11-24-manual-operator`. The ledger before the change is saved outside Git on the operator machine. The 3700 cents are an upper bound of measured usage, not an invoice. Note: settled moved from 8100 (end of the second round) to 16100 before this round with no record in this document.
