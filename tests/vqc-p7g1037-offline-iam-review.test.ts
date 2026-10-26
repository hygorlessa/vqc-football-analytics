import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {
 inspectProposedVertexAuditorIamP7G1037,
 VQC_AUDIT_IAM_REVIEW_EXPECTATIONS_P7G1037 as expected
} from '../server/ai/vertexAuditIamReviewP7G1037';

const proposedProvider=()=>({
 name:expected.providerResource,state:'ACTIVE',
 oidc:{issuerUri:expected.issuerUri,allowedAudiences:[expected.audience]},
 attributeMapping:{
  'google.subject':'assertion.sub',
  'attribute.repository_id':'assertion.repository_id',
  'attribute.repository_owner_id':'assertion.repository_owner_id'
 },
 attributeCondition:expected.attributeCondition
});
const proposedPolicy=()=>({
 targetServiceAccount:expected.serviceAccount,
 version:3,
 bindings:[{role:'roles/iam.workloadIdentityUser',
            members:[expected.principalSet]}]
});
const verify=(provider:unknown=proposedProvider(),policy:unknown=proposedPolicy())=>
 inspectProposedVertexAuditorIamP7G1037({
  providerConfiguration:provider,auditorServiceAccountPolicy:policy
 });
describe('P7-G10.37 offline proposed IAM/WIF contract: no activation',()=>{
 it('accepts only a canonical proposed configuration, not actual deployed IAM',()=>{
  const x=verify();
  assert.equal(x.proposedProviderMatchesExpected,true);
  assert.equal(x.proposedImpersonationPolicyMatchesExpected,true);
  assert.equal(x.actualIamVerified,false);
  assert.equal(x.actualEnvironmentProtectionVerified,false);
  assert.equal(x.readOnlyFirestorePermissionVerified,false);
  assert.equal(x.remoteAuditCanRun,false);
  assert.equal(x.canSettle,false);
  assert.equal(x.canRefund,false);
  assert.equal(x.canInvokeVertex,false);
 });
 it('refuses WIF conditions with OR, incomplete checks and mutable names',()=>{
  for(const condition of [
   expected.attributeCondition+' || true',
   expected.attributeCondition.replace(" && assertion.ref == 'refs/heads/main'",""),
   expected.attributeCondition.replace("assertion.repository_id == '1410529518'","assertion.repository_id == '999'"),
   expected.attributeCondition.replace("assertion.event_name == 'workflow_dispatch'","assertion.event_name == 'pull_request'"),
   expected.attributeCondition.replace("assertion.environment == 'vqc-ledger-readonly'","assertion.environment == 'production'"),
   expected.attributeCondition.replace("assertion.workflow_ref == 'hygorlessa/vqc-football-analytics/.github/workflows/vqc-vertex-ledger-audit.yml@refs/heads/main'","true"),
   "true"
  ])assert.throws(()=>verify({...proposedProvider(),attributeCondition:condition}),
    /WIF_PROPOSAL_MISMATCH/);
 });
 it('refuses non-GitHub issuers, unrelated audiences and permissive mappings',()=>{
  const base=proposedProvider();
  for(const p of [
   {...base,state:'DISABLED'},
   {...base,oidc:{...base.oidc,issuerUri:'https://evil.example'}},
   {...base,oidc:{...base.oidc,allowedAudiences:['*']}},
   {...base,attributeMapping:{...base.attributeMapping,
    'attribute.repository_id':'assertion.repository'}},
   {...base,attributeMapping:{...base.attributeMapping,
    'attribute.owner':'assertion.repository_owner'}},
   {...base,name:'projects/OTHER/providers/github-main'}
  ])assert.throws(()=>verify(p),/WIF_PROPOSAL_MISMATCH/);
 });
 it('rejects broad service-account impersonation principals and Editor/Owner',()=>{
  const base=proposedPolicy();
  for(const p of [
   {...base,targetServiceAccount:'vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com'},
   {...base,version:1},
   {...base,bindings:[{role:'roles/iam.workloadIdentityUser',members:['allUsers']}]},
   {...base,bindings:[{role:'roles/iam.workloadIdentityUser',members:[expected.principalSet,
    'principalSet://iam.googleapis.com/projects/86434161634/locations/global/workloadIdentityPools/vqc-ledger-audit/*']}]},
   {...base,bindings:[...base.bindings,{role:'roles/editor',members:['allUsers']}]},
   {...base,bindings:[{role:'roles/iam.serviceAccountTokenCreator',members:[expected.principalSet]}]}
  ])assert.throws(()=>verify(undefined,p),/SA_POLICY_PROPOSAL_MISMATCH/);
 });
 it('the review refuses to claim real permissions or trigger any financial operation',()=>{
  const y=verify();
  assert.equal(JSON.stringify(y).includes('true'),true);
  assert.equal(y.actualIamVerified,false);
  assert.equal(y.remoteAuditCanRun,false);
 });
});
