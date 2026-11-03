# VQC P7-G10.35 — Keyless operator-only live ledger audit (DRAFT)

**This PR DOES NOT perform a live Firestore read or provision IAM.**
It prepares a constrained command for later **locally authorized Windows
operator** execution only, after an independently reviewed read-only
service account has been created.

## Hard identity separation

- Project: `analise-de-videos-vqc-staging` only; number `86434161634`.
- Database: `(default)` only.
- New intended identity (NOT created in this PR):
  `vqc-vertex-ledger-auditor@analise-de-videos-vqc-staging.iam.gserviceaccount.com`.
- **DO NOT reuse** the `vqc-s2-firestore` S2 writer, an admin
  service account, existing remote runner credentials or owner credentials.
- Use a separately controlled, keyless `impersonated_service_account`
  Application Default Credentials profile on the *operator's* Windows
  computer; no static JSON service account private keys.
- Pinned local `%LOCALAPPDATA%\VQC\vertex-audit-gcloud` for
  `CLOUDSDK_CONFIG`. The ADC file stays on the PC; never commit/upload it.
- The script refuses CI, GitHub Actions, emulator endpoints, write
  confirmation tokens, paid Vertex opt-in, external credentials, wrong
  project hints, unknown flags, arbitrary database URLs, and month
  requests older than two previous UTC calendar months.

## Required IAM review BEFORE live execution

An independent cloud administrator must create/provision the
**separate audit identity**, then verify its effective IAM policy. The
Google-managed `roles/datastore.viewer` has read methods (not entity
write) and is granted at project scope; it may permit viewing *other*
data in the project. **It is NOT collection-scoped**. For stronger
least privilege, consider a custom role limited to the minimum
Firestore entity read permissions and database metadata, and a
dedicated isolated database or brokered read-only service for truly
collection-specific access.

**Critically:** this code can inspect its impersonated credential
*shape*, but cannot prove that the identity has ONLY read permissions,
nor can it guarantee the GCP administrator has not granted extra
privileges via other roles. Confirm effective roles and deny write
permissions externally before any real cloud connection.

A credential source that can impersonate the auditor account must
hold the `iam.serviceAccounts.getAccessToken` permission on that
service account (normally granted with Token Creator on that account,
not project-wide). Configure the isolated profile ONLY after the IAM
review, using Google's documented keyless impersonation procedure:
https://cloud.google.com/docs/authentication/use-service-account-impersonation

## Operator-only example (NOT run in CI)

```powershell
# Run ONLY on the authorized operator's Windows PC, after IAM review.
$env:CLOUDSDK_CONFIG = Join-Path $env:LOCALAPPDATA 'VQC\vertex-audit-gcloud'
$env:VQC_ENVIRONMENT = 'staging'
$env:GCP_PROJECT_ID = 'analise-de-videos-vqc-staging'
$env:GOOGLE_CLOUD_PROJECT = 'analise-de-videos-vqc-staging'
$env:GCP_PROJECT_NUMBER = '86434161634'
$env:VQC_VERTEX_AUDIT_CONFIRM = 'VQC_VERTEX_STAGING_LEDGER_READ_ONLY_01'

# Separate identity; do not reuse the earlier writable S2 credentials.
# Prepare keyless ADC in the dedicated CLOUDSDK_CONFIG via gcloud:
# gcloud auth application-default login `
#   --impersonate-service-account=vqc-vertex-ledger-auditor@analise-de-videos-vqc-staging.iam.gserviceaccount.com

# When authorized and set up, explicitly name ONE UTC month:
npm run audit:vertex:readonly -- --period 2026-10
```

The command scans a maximum of ten pages with 25 receipts per page
plus lookaheads, using P7-G10.34. It can only query
`vertexBudgetLedgers` and `vertexBudgetReservations` through the
existing checker. The output is aggregates, digest and diagnostic
state; no owner, game, snap, request ID, original receipt, prompt,
media, tokens, refresh credentials or access-token values.

**The confirmation environment variable is only an explicit local
intent marker, NOT authentication or independent authorization.**

The process exits nonzero if the audit is incomplete or inconsistent.
The operator must separately verify that Firestore project billing for
read queries is acceptable; the audit performs Firestore reads only,
which can themselves be billable quota usage. It does not send AI
inference requests or change data.

## Real audit interpretation

A `COMPLETE_MATCH_DIAGNOSTIC_ONLY` value proves only the comparison
between that observed receipt scan and its matching ledger. It does
NOT mean a Google Cloud invoice is complete or that a promotional
credit authorizes settlement. All financial reservations remain held.

The P7-G10.33 billing export parser continues to be an offline,
unverified adapter; it cannot link Cloud Billing project charges to
each Vertex request in the absence of trusted per-request metadata.

No automation on the Windows self-hosted GitHub runner is added.
No new IAM bindings, billing account changes, activation flags,
GOLD/HOLDOUT access, production deployment, live ledger reads or
staging Gemini calls in this PR. Keep issue #11 open.

## Verification

The unit suite checks forced rejection of wrong project number, S2
writer credentials, arbitrary profiles, direct keys, CI, emulators,
production hosts, missing operator intent, invalid months, and
unapproved CLI flags. Existing synthetic Firestore Emulator E2E
continues to check the real SDK read-only data scan.
