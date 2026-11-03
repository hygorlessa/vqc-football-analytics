/**
 * VQC P7-G10.36 - pure OIDC/GitHub hosted audit admission.
 * NO IAM provisioning, Firestore I/O, stored keys, settlement or inference.
 * The Cloud-side WIF provider must INDEPENDENTLY validate matching claims.
 */
import {
  VQC_VERTEX_AUDIT_PROJECT_P7G1035,
  VQC_VERTEX_AUDIT_NUMBER_P7G1035,
  VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035
} from './vertexLiveAuditAdmissionP7G1035';

export const VQC_VERTEX_AUDIT_WIF_PROVIDER_P7G1036=
  'projects/86434161634/locations/global/workloadIdentityPools/vqc-ledger-audit/providers/github-main' as const;
export const VQC_VERTEX_AUDIT_WIF_AUDIENCE_P7G1036=
  '//iam.googleapis.com/'+VQC_VERTEX_AUDIT_WIF_PROVIDER_P7G1036;
export const VQC_VERTEX_AUDIT_REMOTE_WORKFLOW_P7G1036=
  'hygorlessa/vqc-football-analytics/.github/workflows/vqc-vertex-ledger-audit.yml@refs/heads/main' as const;
export const VQC_VERTEX_AUDIT_REMOTE_REPO_P7G1036=
  'hygorlessa/vqc-football-analytics' as const;
const periodPattern=/^20\d\d-(?:0[1-9]|1[0-2])$/;
type Env=Record<string,string|undefined>;
export class VertexRemoteAuditDeniedP7G1036 extends Error{
  constructor(public readonly code:string){super(code);this.name='VertexRemoteAuditDeniedP7G1036';}
}
const deny=(code:string):never=>{throw new VertexRemoteAuditDeniedP7G1036(code);};

export function validateRemoteLedgerAuditAdmissionP7G1036(input:{
  env:Env;argv:readonly string[];now:Date;platform:string;
}):{period:string;projectId:typeof VQC_VERTEX_AUDIT_PROJECT_P7G1035}{
  const {env,argv,now,platform}=input;
  if(!(now instanceof Date)||!Number.isFinite(now.getTime()))
    return deny('VQC_REMOTE_AUDIT_INVALID_CLOCK');
  if(argv.length!==2||argv[0]!=='--period'||!periodPattern.test(argv[1]))
    return deny('VQC_REMOTE_AUDIT_EXACT_PERIOD_REQUIRED');
  const period=argv[1];
  const earliest=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-2,1))
    .toISOString().slice(0,7);
  if(period<earliest||period>now.toISOString().slice(0,7))
    return deny('VQC_REMOTE_AUDIT_PERIOD_OUT_OF_RANGE');
  if(platform!=='linux'||env.RUNNER_OS!=='Linux'||
     env.RUNNER_ENVIRONMENT!=='github-hosted'||
     env.CI!=='true'||env.GITHUB_ACTIONS!=='true')
    return deny('VQC_REMOTE_AUDIT_NOT_GITHUB_HOSTED');
  if(env.GITHUB_REPOSITORY!==VQC_VERTEX_AUDIT_REMOTE_REPO_P7G1036||
     env.GITHUB_REPOSITORY_ID!=='1410529518'||
     env.GITHUB_REPOSITORY_OWNER_ID!=='65521714'||
     env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
     env.GITHUB_REF!=='refs/heads/main'||
     env.GITHUB_REF_PROTECTED!=='true'||
     env.GITHUB_WORKFLOW_REF!==VQC_VERTEX_AUDIT_REMOTE_WORKFLOW_P7G1036||
     env.VQC_VERTEX_AUDIT_ENVIRONMENT!=='vqc-ledger-readonly')
    return deny('VQC_REMOTE_AUDIT_GITHUB_IDENTITY_INVALID');
  if(!/^\d{4,18}$/.test(env.GITHUB_RUN_ID||'')||
     !/^[1-9]\d{0,5}$/.test(env.GITHUB_RUN_ATTEMPT||'')||
     !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||''))
    return deny('VQC_REMOTE_AUDIT_RUN_IDENTITY_INVALID');
  if(env.VQC_ENVIRONMENT!=='staging'||
     env.GCP_PROJECT_ID!==VQC_VERTEX_AUDIT_PROJECT_P7G1035||
     env.GOOGLE_CLOUD_PROJECT!==VQC_VERTEX_AUDIT_PROJECT_P7G1035||
     env.GCP_PROJECT_NUMBER!==VQC_VERTEX_AUDIT_NUMBER_P7G1035||
     env.VQC_VERTEX_AUDIT_LIVE_ENABLED!=='APPROVED_READONLY_V1')
    return deny('VQC_REMOTE_AUDIT_NOT_OPERATOR_ENABLED');
  for(const key of ['GCLOUD_PROJECT','FIREBASE_PROJECT_ID',
    'CLOUDSDK_CORE_PROJECT','GOOGLE_CLOUD_QUOTA_PROJECT']){
    if(env[key]&&env[key]!==VQC_VERTEX_AUDIT_PROJECT_P7G1035)
      return deny('VQC_REMOTE_AUDIT_CROSS_PROJECT_HINT');
  }
  for(const key of ['FIRESTORE_EMULATOR_HOST','FIRESTORE_HOST',
     'FIREBASE_AUTH_EMULATOR_HOST','GCP_SERVICE_ACCOUNT_KEY','FIREBASE_TOKEN',
     'VQC_S2_LIVE_WRITE_CONFIRM','VQC_VERTEX_PAID_ADMISSION',
     'VQC_VERTEX_PINNED_POLICY_SHA256']){
    if(env[key])return deny('VQC_REMOTE_AUDIT_UNSAFE_OPERATOR_SETTINGS');
  }
  if(!env.GOOGLE_APPLICATION_CREDENTIALS||!env.GOOGLE_APPLICATION_CREDENTIALS.trim())
    return deny('VQC_REMOTE_AUDIT_WIF_CREDENTIALS_REQUIRED');
  return {period,projectId:VQC_VERTEX_AUDIT_PROJECT_P7G1035};
}

/** Structural check only: DOES NOT attest the actual IAM bindings,
 * audience token, authorization, or GitHub OIDC signature. Google STS/WIF
 * and the dedicated project identity must independently enforce those.
 */
export function verifyRemoteAuditExternalAccountP7G1036(raw:unknown):void{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))
    return deny('VQC_REMOTE_AUDIT_EXTERNAL_ACCOUNT_REQUIRED');
  const obj=raw as Record<string,unknown>;
  const expectedImpersonation=
    'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
    VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035+':generateAccessToken';
  if(obj.type!=='external_account'||
     obj.audience!==VQC_VERTEX_AUDIT_WIF_AUDIENCE_P7G1036||
     obj.subject_token_type!=='urn:ietf:params:oauth:token-type:jwt'||
     obj.token_url!=='https://sts.googleapis.com/v1/token'||
     obj.service_account_impersonation_url!==expectedImpersonation||
     obj.private_key!==undefined||
     obj.quota_project_id!==undefined&&
       obj.quota_project_id!==VQC_VERTEX_AUDIT_PROJECT_P7G1035)
    return deny('VQC_REMOTE_AUDIT_WIF_BINDING_MISMATCH');
  const source=obj.credential_source;
  if(!source||typeof source!=='object'||Array.isArray(source))
    return deny('VQC_REMOTE_AUDIT_GITHUB_OIDC_SOURCE_REQUIRED');
  const src=source as Record<string,unknown>;
  if(typeof src.url!=='string'||!src.url.startsWith(
       'https://pipelines.actions.githubusercontent.com/')||
     src.format===null||typeof src.format!=='object'||
     (src.format as Record<string,unknown>).type!=='json'||
     (src.format as Record<string,unknown>).subject_token_field_name!=='value')
    return deny('VQC_REMOTE_AUDIT_GITHUB_OIDC_SOURCE_INVALID');
  // No paths to other credential files, executables or arbitrary URLs.
  if(src.file!==undefined||src.executable!==undefined)
    return deny('VQC_REMOTE_AUDIT_EXTERNAL_CREDENTIAL_SOURCE_FORBIDDEN');
}
