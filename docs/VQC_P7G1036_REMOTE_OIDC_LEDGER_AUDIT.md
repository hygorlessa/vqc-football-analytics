# P7-G10.36 — Remote OIDC ledger audit, safe-to-review activation plan

**DRAFT / NO LIVE CLOUD ACCESS / NO IAM CHANGES / NO MERGE / NO DEPLOY.**

## What has been implemented

- `vqc-vertex-ledger-audit.yml` separates a **cloud-free** PR/CHECK_ONLY
  job from a manually dispatched `LIVE_READ_ONLY` job.
- Live runs only on **GitHub-hosted Linux**, the protected **main** branch,
  the expected repository ID **1410529518** (owner ID **65521714**),
  manually launched with an explicit recent UTC month.
- A GitHub Actions environment called `vqc-ledger-readonly` is an
  external approval gate. Create it **with required reviewers** and
  **protected branch restrictions** before provisioning the identity.
  GitHub automatically creating an *unprotected* environment is NOT
  sufficient approval.
- An independent repository variable
  `VQC_VERTEX_AUDIT_LIVE_ENABLED=APPROVED_READONLY_V1` is required.
  It is intentionally **absent by default**.
- Only the live job has `id-token: write`. No persistent JSON key or
  GitHub Actions service account secret is used. The GitHub OIDC
  token is exchanged by `google-github-actions/auth` pinned to\n  commit `7c6bc770dae815cd3e89ee6cdf493a5fab2cc093` for
  short-lived credentials, impersonating a dedicated audit service
  account. The temporary credential file is checked for expected
  WIF audience/impersonation and must live directly in the job workspace.
- The Node.js CLI calls the P7-G10.34 bounded Firestore SDK *read-only*
  inventory. It does not run a paid model, change any budget,
  download video, inspect protected GOLD/HOLDOUT, settle or refund.
- Output is aggregate JSON only, including SHA-256 digest and
  `verifiedActualCloudBilling:false`.
- Any absence of IAM, unprotected ref, unknown repository, invalid
  month, missing billing ledger, invalid/changed receipts or
  truncated scan results in a blocked/failed audit, **never** in
  a presumption of zero liability.

## Hard external prerequisites — not yet performed

1. An authorized Google Cloud IAM administrator creates the
   **dedicated** service account
   `vqc-vertex-ledger-auditor@analise-de-videos-vqc-staging.iam.gserviceaccount.com`
   *without creating any long-lived account keys*.
2. Evaluate a minimal custom Firestore role with required read-only
   permissions (typically `datastore.entities.get` and
   `datastore.entities.list`, plus metadata-only permissions if
   independently confirmed necessary). **Do not grant**
   `datastore.entities.create/update/delete`, Datastore User,
   Owner, Editor, or Firebase Admin. Inspect effective IAM grants
   for inherited permissions.
3. IMPORTANT: the Firestore client SDK uses backend IAM, not
   Firebase Security Rules, for service accounts.
   IAM entity read access in the project is **not inherently scoped
   to just two Firestore collections**. Restrict to a
   database/isolated project or approved brokered API if actual
   collection-only access is mandatory. Do **not** assert that a
   custom role enforces collection paths by itself.
4. An IAM administrator provisions the exact WIF provider resource
   (a **future resource**, not provisioned by code):
   `projects/86434161634/locations/global/workloadIdentityPools/vqc-ledger-audit/providers/github-main`.
   Configure GitHub issuer `https://token.actions.githubusercontent.com`.
   WIF provider attribute conditions MUST validate numeric immutable
   `assertion.repository_id == '1410529518'`,
   `assertion.repository_owner_id == '65521714'`,
   `assertion.repository == 'hygorlessa/vqc-football-analytics'`,
   `assertion.ref == 'refs/heads/main'`,
   `assertion.event_name == 'workflow_dispatch'`,
   `assertion.environment == 'vqc-ledger-readonly'`, and
   `assertion.workflow_ref == 'hygorlessa/vqc-football-analytics/.github/workflows/vqc-vertex-ledger-audit.yml@refs/heads/main'`.
   **Reject every pull request, fork, mutable tag, self-hosted runner
   or alternate workflow.** Require a restrictive audience.
5. Grant `roles/iam.workloadIdentityUser` **on the dedicated auditor
   service account only** to the precise GitHub WIF principalSet
   permitted by the above resource attribute mapping. NEVER grant
   Token Creator across the whole project, never accept a generic
   GitHub repository owner principal, and do not bind production IAM.
6. Independently verify the GCP effective roles and WIF provider
   attribute conditions. Add a negative IAM test verifying that the
   auditor identity cannot create/update/delete Firestore records.
   Do not perform a damaging write as a test against real data:
   inspect effective IAM grants/policies and use an isolated
   test database if needed.
7. In GitHub, ensure `main` is protected and the
   `vqc-ledger-readonly` environment has required reviewers and
   branch restrictions. THEN, following explicit review and merge
   of stacked draft PRs into main, set the independent
   `VQC_VERTEX_AUDIT_LIVE_ENABLED` variable.
8. For an offline-only check, manually dispatch
   `VQC Vertex Ledger - OIDC Read-Only Audit` with
   `mode=CHECK_ONLY` and a valid period. This NEVER gets OIDC.
   Only after everything above is independently verified may an
   authorized operator manually choose `mode=LIVE_READ_ONLY`.
   **No periodic triggers, programmatic auto-dispatch or hidden
   escalation is implemented.**

Note: GitHub Actions `workflow_dispatch` normally needs the workflow
file on the repository's default branch. This draft PR intentionally
does not activate remote credentials on its own.

## Scope and reporting semantics

- Project only `analise-de-videos-vqc-staging` / project number
  `86434161634`; database `(default)`.
- Only current UTC month or the previous two UTC calendar months.
- P7-G10.34 scans at most 10 pages, 25 receipts each plus lookahead,
  and compares `vertexBudgetLedgers` with
  `vertexBudgetReservations`.
- Reports only counts/cents, scan completeness, digest and state;
  never logs user IDs, hashes of individual reservations,
  file paths, original billing CSVs, or credentials.
- Invoice reconciliation still needs credible Google Cloud Billing
  evidence. Promotional credit coverage is not request-level
  billing proof; settlement **remains blocked** under issue #11.
- Even read-only Firestore operations can accrue billable request
  quotas; the auditor limits scan size. This is not a way to
  bypass operator cost controls.

## Tests

`npm test` and the offline-only GitHub Actions job validate the
WIF configuration contract and deny forged GitHub actor/ref/workflow,
wrong project, CI outside GitHub-hosted protected main, keyfile
credential injection, service account substitution, paid settings,
excessive periods and user-controlled CLI flags. No cloud credentials
are used in these tests.

Sources:
- https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines
- https://docs.github.com/en/actions/concepts/security/openid-connect
- https://docs.cloud.google.com/iam/docs/roles-permissions/firestore
- https://github.com/google-github-actions/auth

**No activation without verified IAM + environment. No live run in this PR.**
