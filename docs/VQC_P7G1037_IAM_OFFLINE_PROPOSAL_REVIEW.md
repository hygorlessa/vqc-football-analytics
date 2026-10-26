# VQC P7-G10.37 — Independent review of *proposed* Cloud WIF/IAM

**Status:** DRAFT/OFFLINE. Does not create Google IAM accounts, access billing
or Firestore, issue OAuth tokens, run paid AI, or activate audit credentials.

P7-G10.36 has a hosted GitHub OIDC workflow with deliberate opt-in gates.
P7-G10.37 adds an exact-match validator for a **proposed** GitHub WIF
provider configuration and proposed dedicated auditor service-account IAM
impersonation policy. This prevents reviewers from accidentally approving
provider conditions with `|| true`, wildcard repository membership, wrong
audience/issuer, another repository owner, tag/PR events, an alternate
workflow, a production service account or broad Owner/Editor/Token Creator
access via that service-account policy.

Checks include the repository's immutable numeric identity, the protected
main ref, manual dispatch, an explicit protected GitHub environment and the
expected workflow file. Only the dedicated staging audit service account
and a single fixed repository-ID principalSet can be present in the proposed
impersonation policy.

**Important limitation:** a pure offline verifier is not proof of actual
effective Google Cloud IAM permissions, account creation, production isolation,
GitHub environment reviewers, WIF resource policy, denied permissions,
Firestore list/read results, or the completeness of a billed invoice.
It does not inspect inherited IAM grants or policy group membership.
A formally conforming proposed document may never have been deployed.
Every result explicitly has:
`actualIamVerified=false`,
`readOnlyFirestorePermissionVerified=false`,
`actualEnvironmentProtectionVerified=false`,
`remoteAuditCanRun=false`, and all monetary/payment flags false.

This exact allowlist is an opinionated profile, not an IAM policy generator.
Before any GCP live read, an independently authorized administrator must
inspect effective Cloud IAM permissions (including inherited bindings),
verify GitHub protected environment reviewers and WIF attribute conditions,
provision/review the identities, and enable a manual read-only audit only
after peer review. Collection-level least-privilege limitations still apply.

Issue #11 remains open. No deployment, merge, source media, GOLD/HOLDOUT,
real Firestore query, or paid Vertex call.
