# VQC P7-G10.33 — Google Cloud Billing comparison, read-only

**DRAFT / no money movement / no paid inference.**

The user requested actual financial reconciliation. At implementation time,
no authenticated Google Cloud Billing account export/invoice rows or trusted
Cloud Billing access were available to this development session. A sample
receipt or synthetic ledger is NOT actual billed money. Consequently the
project must **not claim any real period is reconciled**.

## Official export shape and limits

Google Cloud Billing standard/detailed usage-cost BigQuery exports expose
project identity, service/SKU, usage date, invoice month, billed cost,
credits and currency. The invoice month can differ from usage month.
Export data may arrive late, may include adjustments, and requires account
authentication and coverage checks before it can be called complete.

Official Google references:
- https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery
- https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery-tables/detailed-usage

P7-G10.33 defines a strictly normalized offline JSON input
`VQC-P7G10.33-NORMALIZED-CLAIMED-GCP-BILLING-01` for a separately
authorized, read-only BigQuery export adapter. It expects:
- Project locked to `analise-de-videos-vqc-staging`, BRL currency;
- SHA-256 of the claimed source export and billing account identifier;
- Separate `usageMonth` (YYYY-MM) and `invoiceMonth` (YYYYMM);
- Unique SHA-256 item fingerprints and bounded page count;
- Integer decimal strings representing micro-BRL cost and credits,
  independently converted by BigQuery NUMERIC arithmetic, avoiding
  JavaScript floating-point rounding.

`compareClaimedGcpBillingExportP7G1033` rejects duplicate rows,
account/project/currency/period mismatches, future export timestamps and
malformed money amounts. It reports precise signed gross/credit/net
micro-BRL totals plus **ledger-held reservation and settled cents**
without implying the totals can be directly subtracted per request.

## Critical non-authorities

Even a zero-row export (or a net-zero claim) returns no settlement power.
It might reflect delayed ingestion or wrong Billing-account scope.
The comparison always sets:
- `exportCompletenessVerified=false`
- `trustedBillingAccountVerified=false`
- `requestLevelAttribution=NOT_POSSIBLE_WITH_THIS_EXPORT`
- `canSettle=false`, `canRefund=false`,
  `canInvokeVertex=false`

A particular Gemini request cannot be attributed from a generic
project/SKU billed line unless independent request-level identifiers or
approved allocation evidence exist. A SHA-256 fingerprint helps detect
accidental change, **not** prove an export's authenticity, payer or
complete service coverage.

## Future authorized real reconciliation steps

1. Enable a read-only trusted Google Cloud Billing/BigQuery connector for
   the correct Billing account and project, or supply an original
   authenticated export with scope and provenance.
2. Verify account identity and invoice coverage independently, including
   late charges, adjustments, tax, credits, credits expiration and
   currency conversion before comparing to prior reservations.
3. Provision an independently signed, revocable approval and auditable
   case identity. Recheck the locked ledger and reservation receipts
   atomically at the moment of any future settlement; maintain a
   monotonic nonce to prevent double release/settlement.
4. Independently review the source of each charged request and avoid
   assigning unrelated project charges to VQC.
5. Keep #11 BLOCKING and all paid routes disabled until full security,
   authorization and budget reviews pass.

The new tests use **synthetic fabricated rows only**, including invoice
month rollover, negative credits, duplicate rows and zero-cost claims.
They do NOT establish actual October 2026 cost or remaining credits.
