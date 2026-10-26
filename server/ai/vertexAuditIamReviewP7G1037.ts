/**
 * P7-G10.37: OFFLINE review of proposed Google WIF + auditor service-account IAM.
 * It never fetches GCP policies and never asserts that proposed documents are
 * deployed/effective. No OAuth tokens, database access or IAM mutation.
 */
import {z} from 'zod';
import {
 VQC_VERTEX_AUDIT_WIF_PROVIDER_P7G1036,
 VQC_VERTEX_AUDIT_WIF_AUDIENCE_P7G1036
} from './vertexRemoteAuditAdmissionP7G1036';
import {VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035}
 from './vertexLiveAuditAdmissionP7G1035';

const expectedCondition=[
  "assertion.repository_id == '1410529518'",
  "assertion.repository_owner_id == '65521714'",
  "assertion.repository == 'hygorlessa/vqc-football-analytics'",
  "assertion.ref == 'refs/heads/main'",
  "assertion.event_name == 'workflow_dispatch'",
  "assertion.environment == 'vqc-ledger-readonly'",
  "assertion.workflow_ref == 'hygorlessa/vqc-football-analytics/.github/workflows/vqc-vertex-ledger-audit.yml@refs/heads/main'"
].join(' && ');
export const VQC_AUDIT_REQUIRED_WIF_CONDITION_P7G1037=expectedCondition;
const principal='principalSet://iam.googleapis.com/projects/86434161634/locations/global/workloadIdentityPools/vqc-ledger-audit/attribute.repository_id/1410529518' as const;
export const VQC_AUDIT_EXPECTED_IAM_PRINCIPAL_P7G1037=principal;
const provider=z.object({
 name:z.literal(VQC_VERTEX_AUDIT_WIF_PROVIDER_P7G1036),
 state:z.literal('ACTIVE'),
 oidc:z.object({
  issuerUri:z.literal('https://token.actions.githubusercontent.com'),
  allowedAudiences:z.tuple([z.literal(VQC_VERTEX_AUDIT_WIF_AUDIENCE_P7G1036)])
 }).strict(),
 attributeMapping:z.object({
  'google.subject':z.literal('assertion.sub'),
  'attribute.repository_id':z.literal('assertion.repository_id'),
  'attribute.repository_owner_id':z.literal('assertion.repository_owner_id')
 }).strict(),
 attributeCondition:z.literal(expectedCondition)
}).strict();
const binding=z.object({
 role:z.string().min(1),
 members:z.array(z.string().min(1)).min(1).max(3)
}).strict();
const policy=z.object({
 targetServiceAccount:z.literal(VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035),
 version:z.literal(3),
 bindings:z.tuple([
  z.object({
   role:z.literal('roles/iam.workloadIdentityUser'),
   members:z.tuple([z.literal(principal)])
  }).strict()
 ])
}).strict();
export class VertexAuditIamReviewRejectedP7G1037 extends Error {
 constructor(public readonly code:string){super(code);this.name='VertexAuditIamReviewRejectedP7G1037';}
}
const deny=(code:string):never=>{throw new VertexAuditIamReviewRejectedP7G1037(code);};
export type VertexAuditIamReviewP7G1037={
 contract:'VQC-P7G10.37-OFFLINE-PROPOSED-IAM-REVIEW-01';
 proposedProviderMatchesExpected:true;
 proposedImpersonationPolicyMatchesExpected:true;
 actualIamVerified:false;
 actualEnvironmentProtectionVerified:false;
 readOnlyFirestorePermissionVerified:false;
 remoteAuditCanRun:false;
 canSettle:false;canRefund:false;canInvokeVertex:false;
};
/**
 * Accept only an exactly specified proposed mapping and SA policy.
 * No flexible CEL parsing: a trailing "|| true" or a subtly different
 * condition MUST be refused.
 */
export function inspectProposedVertexAuditorIamP7G1037(input:{
 providerConfiguration:unknown;
 auditorServiceAccountPolicy:unknown;
}):VertexAuditIamReviewP7G1037{
 const proposedProvider=provider.safeParse(input.providerConfiguration);
 if(!proposedProvider.success)
  return deny('VQC_AUDITOR_WIF_PROPOSAL_MISMATCH');
 const proposedPolicy=policy.safeParse(input.auditorServiceAccountPolicy);
 if(!proposedPolicy.success)
  return deny('VQC_AUDITOR_SA_POLICY_PROPOSAL_MISMATCH');
 return {
  contract:'VQC-P7G10.37-OFFLINE-PROPOSED-IAM-REVIEW-01',
  proposedProviderMatchesExpected:true,
  proposedImpersonationPolicyMatchesExpected:true,
  actualIamVerified:false,
  actualEnvironmentProtectionVerified:false,
  readOnlyFirestorePermissionVerified:false,
  remoteAuditCanRun:false,
  canSettle:false,canRefund:false,canInvokeVertex:false
 };
}
/** Never trust this validator as proof of Firestore read-only IAM.
 * Effective project-level grants, deny policies, inherited groups, custom
 * roles and GitHub protected-environment settings are out-of-band.
 */
export const VQC_AUDIT_IAM_REVIEW_EXPECTATIONS_P7G1037={
 providerResource:VQC_VERTEX_AUDIT_WIF_PROVIDER_P7G1036,
 issuerUri:'https://token.actions.githubusercontent.com',
 audience:VQC_VERTEX_AUDIT_WIF_AUDIENCE_P7G1036,
 attributeCondition:expectedCondition,
 principalSet:principal,
 serviceAccount:VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035
} as const;
