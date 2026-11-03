/**
 * P7-G10.46 — pure OIDC preflight for optional DEVELOPMENT *metadata*
 * inventory. Never creates identities/permissions, authenticates a person,
 * downloads media, connects to Firestore or attests deployed Cloud IAM.
 */
import {z} from 'zod';
import {VQC_STAGING} from '../config/environmentIsolation';

export const VQC_DEV_CENSUS_WIF_PROVIDER_P7G1046=
 'projects/86434161634/locations/global/workloadIdentityPools/vqc-dev-read/providers/github-main' as const;
export const VQC_DEV_CENSUS_WIF_AUDIENCE_P7G1046=
 '//iam.googleapis.com/'+VQC_DEV_CENSUS_WIF_PROVIDER_P7G1046;
export const VQC_DEV_CENSUS_SERVICE_ACCOUNT_P7G1046=
 'vqc-development-reader@analise-de-videos-vqc-staging.iam.gserviceaccount.com' as const;
export const VQC_DEV_CENSUS_WORKFLOW_REF_P7G1046=
 'hygorlessa/vqc-football-analytics/.github/workflows/vqc-development-readiness.yml@refs/heads/main' as const;
const OWNER=z.string().min(6).max(128).regex(/^[A-Za-z0-9_-]+$/);
type Vars=Record<string,string|undefined>;
export class ScoutRemoteReadinessBlockedP7G1046 extends Error{
 constructor(public readonly code:string){
  super(code);this.name='ScoutRemoteReadinessBlockedP7G1046';
 }
}
const deny=(code:string):never=>{throw new ScoutRemoteReadinessBlockedP7G1046(code);};

export function verifyScoutRemoteReadinessAdmissionP7G1046(input:{
 env:Vars;argv:readonly string[];platform:string;
}):{ownerUid:string;credentialPath:string}{
 const {env,argv,platform}=input;
 if(argv.length!==0)return deny('VQC_REMOTE_DEV_NO_CLI_INPUTS');
 if(platform!=='linux'||env.RUNNER_OS!=='Linux'||
    env.RUNNER_ENVIRONMENT!=='github-hosted'||
    env.CI!=='true'||env.GITHUB_ACTIONS!=='true')
  return deny('VQC_REMOTE_DEV_GITHUB_HOSTED_ONLY');
 if(env.GITHUB_REPOSITORY!=='hygorlessa/vqc-football-analytics'||
    env.GITHUB_REPOSITORY_ID!=='1410529518'||
    env.GITHUB_REPOSITORY_OWNER_ID!=='65521714'||
    env.GITHUB_EVENT_NAME!=='workflow_dispatch'||
    env.GITHUB_REF!=='refs/heads/main'||
    env.GITHUB_REF_PROTECTED!=='true'||
    env.GITHUB_WORKFLOW_REF!==VQC_DEV_CENSUS_WORKFLOW_REF_P7G1046||
    env.VQC_DEV_CENSUS_ENVIRONMENT!=='vqc-development-readonly')
  return deny('VQC_REMOTE_DEV_WORKFLOW_IDENTITY_INVALID');
 if(!/^\d{4,18}$/.test(env.GITHUB_RUN_ID||'')||
    !/^[1-9]\d{0,5}$/.test(env.GITHUB_RUN_ATTEMPT||'')||
    !/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||''))
  return deny('VQC_REMOTE_DEV_RUN_ID_INVALID');
 if(env.VQC_ENVIRONMENT!=='staging'||
    env.GCP_PROJECT_ID!==VQC_STAGING.projectId||
    env.GOOGLE_CLOUD_PROJECT!==VQC_STAGING.projectId||
    env.GCP_PROJECT_NUMBER!==VQC_STAGING.projectNumber||
    env.VQC_P7G1045_DEVELOPMENT_DISCOVERY!=='APPROVED_READ_ONLY_01'||
    env.VQC_DEV_CENSUS_LIVE_ENABLED!=='APPROVED_DEV_CENSUS_01')
  return deny('VQC_REMOTE_DEV_NO_EXPLICIT_STAGING_APPROVAL');
 for(const key of ['GCLOUD_PROJECT','FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_PROJECT_ID','CLOUDSDK_CORE_PROJECT',
  'GOOGLE_CLOUD_QUOTA_PROJECT']){
  if(env[key]&&env[key]!==VQC_STAGING.projectId)
   return deny('VQC_REMOTE_DEV_PROJECT_OVERRIDE');
 }
 for(const key of ['FIRESTORE_EMULATOR_HOST','FIRESTORE_HOST',
  'FIREBASE_AUTH_EMULATOR_HOST','GCP_SERVICE_ACCOUNT_KEY',
  'FIREBASE_TOKEN','VQC_S2_LIVE_WRITE_CONFIRM',
  'VQC_VERTEX_PAID_ADMISSION','VQC_VERTEX_PINNED_POLICY_SHA256',
  'GOOGLE_API_KEY','GEMINI_API_KEY']){
  if(env[key])return deny('VQC_REMOTE_DEV_UNSAFE_CLOUD_CONTEXT');
 }
 const owner=OWNER.safeParse(env.VQC_DEV_CENSUS_OWNER_UID);
 if(!owner.success)
  return deny('VQC_REMOTE_DEV_PROTECTED_OWNER_UID_REQUIRED');
 const file=env.GOOGLE_APPLICATION_CREDENTIALS;
 if(!file||!file.trim()||!env.GITHUB_WORKSPACE)
  return deny('VQC_REMOTE_DEV_WIF_CREDENTIAL_FILE_REQUIRED');
 return {ownerUid:owner.data,credentialPath:file};
}

/** Credentials format is inspected, not trusted as evidence of actual
 * token issuance, WIF provider attribute conditions or effective roles.
 * Only Google STS/IAM and an out-of-band Cloud IAM reviewer can do that.
 */
export function verifyScoutRemoteWifShapeP7G1046(raw:unknown):void{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))
  return deny('VQC_REMOTE_DEV_EXTERNAL_ACCOUNT_REQUIRED');
 const o=raw as Record<string,unknown>;
 const expected='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
   VQC_DEV_CENSUS_SERVICE_ACCOUNT_P7G1046+':generateAccessToken';
 if(o.type!=='external_account'||
    o.audience!==VQC_DEV_CENSUS_WIF_AUDIENCE_P7G1046||
    o.subject_token_type!=='urn:ietf:params:oauth:token-type:jwt'||
    o.token_url!=='https://sts.googleapis.com/v1/token'||
    o.service_account_impersonation_url!==expected||
    o.private_key!==undefined||
    o.delegates!==undefined||
    o.quota_project_id!==undefined&&o.quota_project_id!==VQC_STAGING.projectId)
  return deny('VQC_REMOTE_DEV_WRONG_WIF_AUDITOR');
 const src=o.credential_source;
 if(!src||typeof src!=='object'||Array.isArray(src))
  return deny('VQC_REMOTE_DEV_OIDC_SOURCE_REQUIRED');
 const s=src as Record<string,unknown>;
 if(typeof s.url!=='string'||
    !s.url.startsWith('https://pipelines.actions.githubusercontent.com/')||
    !s.format||typeof s.format!=='object'||Array.isArray(s.format)||
    (s.format as Record<string,unknown>).type!=='json'||
    (s.format as Record<string,unknown>).subject_token_field_name!=='value'||
    s.file!==undefined||s.executable!==undefined)
  return deny('VQC_REMOTE_DEV_UNSAFE_OIDC_SOURCE');
}
