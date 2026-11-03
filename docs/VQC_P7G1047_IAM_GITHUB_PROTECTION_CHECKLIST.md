# VQC P7-G10.47 — Cloud IAM & GitHub deployment-protection audit

**Status: NOT PROVISIONED OR ATTESTED. This draft change makes no
Google Cloud or GitHub administration calls. It does not enable the
P7-G10.46 live reader.**

## Findings that can be independently confirmed today

- The connected GitHub identity has repository **admin** permission,
  the canonical repository/owner numeric IDs are **1410529518**
  and **65521714**, and its visibility is **PRIVATE**.
- Current GitHub app exposes source/PR/workflow operations, but no
  authorized mutations for environments/branch rules/repository
  variables/secrets. A read of main branch protection returned
  **403 Resource not accessible by integration**. Therefore there is
  no evidence that the main branch/environment protections currently
  meet the P7-G10.46 contract.
- No connected Google Cloud IAM administrative API is available in
  this ChatGPT conversation. The installed Firebase plugin does
  **not** expose a usable Firestore/GCP IAM action on this surface.
  Any statement that a custom reader role, WIF provider, IAM binding,
  repo owner secret, or protected reviewers were already set up would
  be unsupported.

## IMPORTANT: private personal GitHub repository review limitation

The official GitHub documentation says deployment environments/secrets
may be used on eligible paid private repositories, but **required
deployment reviewers are generally only available to public
repositories for Free/Pro/Team plans**. Do not confuse an environment
*name* with enforced human approval. Do not make this private repo
public just to unlock required reviewers: the application source,
security model and private data boundary deserve privacy.

Before enabling the live workflow, confirm an actual independently
approved private-repository deployment gating capability (e.g., a
plan/environment where reviewers are enabled, an approved independent
service gate, or move to a protected private organization environment
with the required entitlement). Until then leave
`VQC_DEV_CENSUS_LIVE_ENABLED` **UNSET**, the environment secret
**UNSET** and the dedicated service account **UNPROVISIONED** or
restricted without WIF impersonation.

GitHub docs:
https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments

## Preliminary no-mutation Google Cloud Shell audit

A separate authorized Google IAM administrator can review the script

`tools/staging-development-readiness/check-cloud-iam-readonly.sh`

from this PR and execute it **without arguments** in an authenticated
Google Cloud Shell. It uses only `describe`, `get-iam-policy`, and
`keys list` calls. It does NOT create, delete, enable, disable or
change any Google resources. The first run should ordinarily
**BLOCK** if the dedicated identity/provider have not been
provisioned. This is expected and safer than silently using the
write-capable S2 identity.

The audit fails closed unless the following **direct configuration**
checks pass:

| Property | Required value |
|---|---|
| Project | `analise-de-videos-vqc-staging` / `86434161634` |
| Account | `vqc-development-reader@analise-de-videos-vqc-staging.iam.gserviceaccount.com` |
| User-managed service account keys | zero |
| Custom role | `projects/analise-de-videos-vqc-staging/roles/vqcDevelopmentReadOnly` |
| Exact included permissions | `datastore.entities.get`, `datastore.entities.list` |
| Direct project role for account | **only** the custom reader role, no conditional or duplicate bindings |
| WIF pool/provider | `vqc-dev-read/github-main` |
| GitHub issuer | `https://token.actions.githubusercontent.com` |
| WIF audience | `//iam.googleapis.com/projects/86434161634/locations/global/workloadIdentityPools/vqc-dev-read/providers/github-main` |
| WIF mapping | `google.subject` → `assertion.sub`; `attribute.repository_id` → `assertion.repository_id`; `attribute.repository_owner_id` → `assertion.repository_owner_id` |
| WIF conditions | exact immutable repo/owner IDs, repository name, `main` ref, `workflow_dispatch`, `vqc-development-readonly` environment, and exact workflow path on main, combined with AND |
| Service account impersonation policy | one `roles/iam.workloadIdentityUser` binding to the exact repository-ID principalSet; no other direct service-account IAM grant |

The Cloud IAM admin must separately inspect folder/organization
inherited permissions, group membership, conditional/deny bindings,
custom organization roles and external policy requirements. **Passing
this preliminary script does NOT prove effective no-write IAM.**
Firestore IAM roles can expose records outside the nominated
DEVELOPMENT collections; for hard collection-only restrictions,
isolate data into a separately restricted database/project or
introduce an approved scoped read broker.

The Google Cloud **custom role must be created by an authorized Cloud
IAM admin** after approval. The script intentionally does not create
it or perform a trial mutation on real records.

## GitHub configuration checks for a repository administrator

Open
`https://github.com/hygorlessa/vqc-football-analytics/settings`.
Confirm main branch protection and whether private-environment
required reviewers are available on the account plan.

If an eligible and genuinely protected environment is available,
configure `vqc-development-readonly` with required independent
reviewer(s), restricted deployment branches, and prevent self-review.
Do **not** enter a real UID in source or a workflow-dispatch input.
Keep `VQC_DEV_CENSUS_OWNER_UID` as a protected environment secret
only when an authorized coach has agreed to the specific scan.

Do not create/enable `VQC_DEV_CENSUS_LIVE_ENABLED` until IAM
independent review, cost boundaries, reviewer-gating tests, code
review/merge of the stacked draft PRs and issue #11 security review
are complete.

## Release state (unchanged)

- GitHub admin permission: **confirmed**.
- GitHub protected main policy: **unverified**.
- Independent private environment reviewers: **unverified; possibly
  unavailable** on current repo/plan.
- Google account/WIF/custom-role presence: **unverified**.
- Google IAM effective read-only scope: **unverified**.
- Firestore real owner-scope read: **not performed**.
- Live DEVELOP-MENT scan: **BLOCKED**.
- GOLD/HOLDOUT, paid Vertex, production, billing settlement: untouched.

If any required external control is unavailable, do not weaken
the role/claims or make the repository public. Return a clear
`BLOCKED` result and resolve the entitlement/admin capability first.
