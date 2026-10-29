import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const ps1=readFileSync(new URL('../ops/staging/enable-capped-vertex.ps1',import.meta.url),'utf8');
const preflight=readFileSync(new URL('../tools/staging-vertex-activation/verify-pinned-staging-finance.ts',import.meta.url),'utf8');
test('P0 staging activation stays explicit and environment-isolated',()=>{
  assert.match(ps1,/\$project='analise-de-videos-vqc-staging'/);
  assert.match(ps1,/\$number='86434161634'/);
  assert.match(ps1,/\$region='us-central1'/);
  assert.match(ps1,/\$expectedRuntimeSa=/);
  assert.match(ps1,/if\(!\$Apply\)/);
  assert.match(ps1,/\$BillingConfirmation -cne 'STAGING_BILLING_AND_CAP_VERIFIED'/);
  assert.match(ps1,/--update-env-vars=\$envUpdate/);
  assert.match(ps1,/'--no-traffic'/);
  assert.match(ps1,/VQC_VERTEX_PAID_ADMISSION=AUTHORIZED_STAGING_ONLY/);
  assert.match(ps1,/VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS=AUTHORIZED_STAGING_WITHIN_HARD_CAP/);
  assert.match(ps1,/VQC_STAGING_RUNNING_IMAGE_SHA_MISMATCH/);
  assert.match(ps1,/VQC_STAGING_RUNTIME_SERVICE_ACCOUNT_MISMATCH/);
  assert.match(ps1,/VQC_STAGING_POST_UPDATE_VERIFY_FAILED/);
  assert.doesNotMatch(ps1,/gcloud.+(deploy|builds submit)/i);
});
test('P0 financial preflight reads existing policy and ledger without writes or paid calls',()=>{
  assert.match(preflight,/const PROJECT='analise-de-videos-vqc-staging'/);
  assert.match(preflight,/const PROJECT_NUMBER='86434161634'/);
  assert.match(preflight,/vertexBudgetPolicies/);
  assert.match(preflight,/vertexBudgetLedgers/);
  assert.match(preflight,/pinnedVertexPolicyDigestP7G1025/);
  assert.match(preflight,/ledger\.operatorBudgetCapCents!==cap/);
  assert.match(preflight,/maxChargedOutputTokens!==65_536/);
  assert.match(preflight,/VQC_STAGING_FINANCE_PREFLIGHT_PASS/);
  assert.doesNotMatch(preflight,/\.(create|set|update|delete|runTransaction)\s*\(/);
  assert.doesNotMatch(preflight,/generateContent\s*\(/);
});
