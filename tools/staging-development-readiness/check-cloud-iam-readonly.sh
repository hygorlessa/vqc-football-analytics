#!/usr/bin/env bash
# VQC P7-G10.47: Google Cloud READ-ONLY DIRECT IAM/WIF policy audit.
# Never creates roles/identities, alters Cloud, or reads Firestore records.
set -euo pipefail
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
PROJECT='analise-de-videos-vqc-staging'
NUMBER='86434161634'
SA="vqc-development-reader@$PROJECT.iam.gserviceaccount.com"
fail() { printf '%s\n' "VQC_IAM_AUDIT_BLOCKED $1" >&2; exit 2; }
[[ $# -eq 0 ]] || fail NO_ARGS_ALLOWED
command -v gcloud >/dev/null 2>&1 || fail GCLOUD_MISSING
command -v python3 >/dev/null 2>&1 || fail PYTHON_MISSING
[[ -z "${GOOGLE_APPLICATION_CREDENTIALS:-}" ]] || fail EXTERNAL_CREDENTIAL_FILES_DENIED
[[ -z "${GCP_SERVICE_ACCOUNT_KEY:-}" ]] || fail STATIC_CREDENTIAL_DENIED
[[ -z "${VQC_VERTEX_PAID_ADMISSION:-}" ]] || fail PAID_ADMISSION_DENIED
[[ -z "${VQC_S2_LIVE_WRITE_CONFIRM:-}" ]] || fail LIVE_WRITE_DENIED
[[ -z "${FIRESTORE_EMULATOR_HOST:-}" ]] || fail EMULATOR_DENIED
[[ -z "${CLOUDSDK_CORE_PROJECT:-}" || "${CLOUDSDK_CORE_PROJECT:-}" == "$PROJECT" ]] || fail CROSS_PROJECT
id="$(gcloud projects describe "$PROJECT" --format='value(projectId)')" || fail PROJECT_UNREADABLE
number="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" || fail NUMBER_UNREADABLE
[[ "$id" == "$PROJECT" && "$number" == "$NUMBER" ]] || fail WRONG_STAGING_PROJECT
echo VQC_IAM_PROJECT_MATCH=true

sa_json="$(gcloud iam service-accounts describe "$SA" --project="$PROJECT" --format=json)" || fail SERVICE_ACCOUNT_NOT_PROVISIONED
printf '%s' "$sa_json" | python3 -c '
import json,sys
s=json.load(sys.stdin)
assert s.get("email")=="vqc-development-reader@analise-de-videos-vqc-staging.iam.gserviceaccount.com"
assert not s.get("disabled",False)
print("VQC_IAM_DEDICATED_ACCOUNT_PRESENT=true")
' || fail SERVICE_ACCOUNT_IDENTITY_MISMATCH

keys="$(gcloud iam service-accounts keys list --iam-account="$SA" --managed-by=user --project="$PROJECT" --format='value(name)')" || fail USER_KEYS_UNREADABLE
[[ -z "$(printf '%s' "$keys" | tr -d '[:space:]')" ]] || fail LONG_LIVED_KEYS_PRESENT
echo VQC_IAM_NO_USER_MANAGED_KEYS=true

role_json="$(gcloud iam roles describe vqcDevelopmentReadOnly --project="$PROJECT" --format=json)" || fail MINIMAL_ROLE_NOT_PROVISIONED
printf '%s' "$role_json" | python3 -c '
import json,sys
d=json.load(sys.stdin)
assert not d.get("deleted",False)
assert set(d.get("includedPermissions",[]))=={"datastore.entities.get","datastore.entities.list"}
print("VQC_IAM_CUSTOM_ROLE_TWO_READ_PERMISSIONS=true")
' || fail CUSTOM_ROLE_PERMISSIONS_NOT_EXACT

policy_json="$(gcloud projects get-iam-policy "$PROJECT" --format=json)" || fail PROJECT_POLICY_UNREADABLE
printf '%s' "$policy_json" | python3 -c '
import json,sys
d=json.load(sys.stdin)
member="serviceAccount:vqc-development-reader@analise-de-videos-vqc-staging.iam.gserviceaccount.com"
found=[b for b in d.get("bindings",[]) if member in b.get("members",[])]
assert len(found)==1
assert found[0].get("role")=="projects/analise-de-videos-vqc-staging/roles/vqcDevelopmentReadOnly"
assert not found[0].get("condition")
print("VQC_IAM_DIRECT_PROJECT_ROLES_EXACT=true")
' || fail DIRECT_PROJECT_IAM_NOT_EXACT

provider_json="$(gcloud iam workload-identity-pools providers describe github-main --workload-identity-pool=vqc-dev-read --location=global --project="$PROJECT" --format=json)" || fail WIF_PROVIDER_NOT_PROVISIONED
printf '%s' "$provider_json" | python3 -c '
import json,sys
d=json.load(sys.stdin)
claims=[
"assertion.repository_id == \x271410529518\x27",
"assertion.repository_owner_id == \x2765521714\x27",
"assertion.repository == \x27hygorlessa/vqc-football-analytics\x27",
"assertion.ref == \x27refs/heads/main\x27",
"assertion.event_name == \x27workflow_dispatch\x27",
"assertion.environment == \x27vqc-development-readonly\x27",
"assertion.workflow_ref == \x27hygorlessa/vqc-football-analytics/.github/workflows/vqc-development-readiness.yml@refs/heads/main\x27"]
expected="//iam.googleapis.com/projects/86434161634/locations/global/workloadIdentityPools/vqc-dev-read/providers/github-main"
oidc=d.get("oidc") or {}
assert not d.get("disabled",False)
assert d.get("state","ACTIVE")=="ACTIVE"
assert oidc.get("issuerUri")=="https://token.actions.githubusercontent.com"
assert oidc.get("allowedAudiences")==[expected]
assert d.get("attributeMapping")=={
"google.subject":"assertion.sub",
"attribute.repository_id":"assertion.repository_id",
"attribute.repository_owner_id":"assertion.repository_owner_id"}
assert d.get("attributeCondition")==" && ".join(claims)
print("VQC_IAM_WIF_ATTRIBUTES_SCOPE_EXACT=true")
' || fail WIF_PROVIDER_SCOPE_NOT_EXACT

sa_policy="$(gcloud iam service-accounts get-iam-policy "$SA" --project="$PROJECT" --format=json)" || fail SERVICE_ACCOUNT_POLICY_UNREADABLE
printf '%s' "$sa_policy" | python3 -c '
import json,sys
p=json.load(sys.stdin)
member="principalSet://iam.googleapis.com/projects/86434161634/locations/global/workloadIdentityPools/vqc-dev-read/attribute.repository_id/1410529518"
b=p.get("bindings",[])
assert len(b)==1
assert b[0].get("role")=="roles/iam.workloadIdentityUser"
assert b[0].get("members")==[member]
assert not b[0].get("condition")
print("VQC_IAM_IMPERSONATION_SCOPE_EXACT=true")
' || fail WIF_SERVICE_ACCOUNT_IMPERSONATION_NOT_EXACT

echo VQC_IAM_PRELIMINARY_POLICY_CHECK=PASS
echo VQC_IAM_EFFECTIVE_INHERITED_PERMISSIONS_PROVEN=false
echo VQC_GITHUB_BRANCH_AND_REVIEWER_GATES_PROVEN=false
echo VQC_ALLOW_LIVE_DEVELOPMENT_READ=false
