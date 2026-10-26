# VQC P7-G10.46 — Keyless, approval-gated staging DEVELOPMENT readiness inventory

**Draft, dormant by default. No real Firestore audit, IAM creation or live credentials.**

This prepares a manually dispatched remote reader for the bounded P7-G10.45
DEVELOPMENT metadata inventory. It does not replace the existing Firebase
authentication route. It does **not** use the personal Windows runner,
write cloud resources, run paid Vertex, read protected GOLD/HOLDOUT
annotations/videos, or perform reconciliation of held monetary reserves.

## Separation of identity and activation

Intended project: `analise-de-videos-vqc-staging`, project number
`86434161634`, Firestore database `(default)`.

Dedicated, **not yet provisioned** reader identity:
`vqc-development-reader@analise-de-videos-vqc-staging.iam.gserviceaccount.com`.

Intended **not yet provisioned** WIF provider:
`projects/86434161634/locations/global/workloadIdentityPools/vqc-dev-read/providers/github-main`.

This identity must be independent of:
- the S2 account authorized to perform synthetic writes;
- the Vertex financial ledger read-only auditor;
- any Firebase Admin/Editor/Owner account;
- the personal Windows self-hosted runner's credentials.

The new `.github/workflows/vqc-development-readiness.yml` has two jobs:

**CHECK_ONLY** is the default on a manual dispatch. Pull requests also
run its exact offline test. It receives **no GitHub OIDC token**, no
real service-account credentials and no protected environment secrets.

**LIVE_READ_ONLY** has *all* of these externally controlled prerequisites:
1. All stacked draft PRs reviewed and merged to the protected **main**
   through normal governance; no secret is exposed to draft PRs.
2. GitHub protected environment `vqc-development-readonly` created
   with **required reviewer(s)**, branch restriction to protected main,
   and organization policy prohibiting self-approval as applicable.
   This is an **external GitHub settings check**, not proved by a YAML
   environment name.
3. Independently reviewed dedicated **keyless** service account with
   narrowly scoped Firestore **read-only** IAM; no `datastore.entities.create`,
   `datastore.entities.update`, `datastore.entities.delete`, service account
   user/writer, Owner, Editor, Datastore User or Firebase Admin permissions
   on the reader identity. **Review effective IAM**, including inherited roles,
   groups, conditional bindings and project roles. A custom role only
   defines permissions, not collection-level access; project-level
   Firestore read permission can view more than this code intends.
   For enforced collection isolation consider a separate Firestore database
   or approved scoped read broker. No safe collection-specific IAM is
   claimed by this code.
4. WIF provider issuer `https://token.actions.githubusercontent.com`
   with restrictive GitHub attribute mapping and a **conjunctive**
   condition requiring:
   `assertion.repository_id == '1410529518'`,
   `assertion.repository_owner_id == '65521714'`,
   `assertion.repository == 'hygorlessa/vqc-football-analytics'`,
   `assertion.ref == 'refs/heads/main'`,
   `assertion.event_name == 'workflow_dispatch'`,
   `assertion.environment == 'vqc-development-readonly'` and
   `assertion.workflow_ref == 'hygorlessa/vqc-football-analytics/.github/workflows/vqc-development-readiness.yml@refs/heads/main'`.
   Require exact audience and map numeric repository IDs to the
   service account's `roles/iam.workloadIdentityUser` binding ONLY.
   The condition **must** be enforced by actual GCP WIF provider IAM;
   checking GitHub environment variables in Node is just defense in depth.
5. Protected environment secret `VQC_DEV_CENSUS_OWNER_UID`: authenticated
   staging Firebase UID of the consenting owner. **Do not** put the UID
   in workflow_dispatch, repository source, PR body, chat logs or a
   command-line argument; it is used only as the required exact owner
   filter. GitHub environment secret restrictions are a separate check.
6. After independent security/cost review, set repo-level variable
   `VQC_DEV_CENSUS_LIVE_ENABLED=APPROVED_DEV_CENSUS_01`.
   Without this specific variable the live job is omitted.
7. Manually dispatch `LIVE_READ_ONLY` from protected main. No cron,
   automatic approval, fork execution or runner escalation is built.

Only the `live-readiness` job receives `id-token: write` and invokes
the pinned, immutable Google GitHub auth action commit
`7c6bc770dae815cd3e89ee6cdf493a5fab2cc093`.
The short-lived workspace credentials are checked for expected WIF
issuer/source/target impersonation and cannot be swapped for JSON
private-key service accounts or S2/Vertex ledger accounts.

## Bound and classification limits

The existing P7-G10.45 metadata query scans only the first **20 owned snap
documents** by ID, with a 21st lookahead indicating truncation. A
DEVELOPMENT/HOLDOUT partition is established by checking the pre-existing
dataset-attestation document. Source snap **metadata** in the first
window is read even if its partition is not DEVELOPMENT; no unapproved
HOLDOUT human annotations, private video, GCS objects or GOLD files are
requested by the census. For approved DEVELOPMENT, the existing
P7-G10.44 comparator may query at most two matching coach-reference
records, validate run/version and yield aggregate readiness.

No raw snapshots, Firebase UIDs, formation notes, player names, clips,
original labels or individual IDs appear in CLI logs. Results contain
only bounded counts and explicit `coverageIsComplete` / truncation.
Even a "complete" current response is **not an atomic Cloud snapshot**.

Every response keeps `actualVisualAccuracyMeasured=false`,
`effectiveReadOnlyIamVerified=false`,
`canDeploy=false`, `canInvokeVertex=false`, `canSettle=false`.
Successful read proves the *ability* to read, not a negative IAM
write-permission assertion. A separate credential/IAM policy review
remains mandatory.

Although the inventory runs without paid Gemini, Firestore reads
can incur normal quota/billing costs. It is a manual bounded scan,
not guaranteed cost-free. Check account/project charges separately.

## Current operational state

- Branch/PR only, **not merged to main**, no live workflow dispatch.
- No WIF provider, service-account permissions, protected environment
  reviewers, secret or enable variable created by this change.
- No GCP project access available to this conversation for actual
  read-only IAM attestation or receipt count.
- Only synthetic contract/unit tests and existing offline CI can run
  without these prerequisites.
- After an approved first inventory, evaluate number of eligible
  DEVELOPMENT snaps, quality gaps, camera diversity and a
  coach-reviewed cohort before any real visual-accuracy claim.
- Existing issue **#11** remains a premerge blocker.

References:
- https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines
- https://docs.github.com/en/actions/concepts/security/openid-connect
- https://cloud.google.com/firestore/native/docs/security/iam

**Do not activate a live read on a writable principal merely to get a count.**
