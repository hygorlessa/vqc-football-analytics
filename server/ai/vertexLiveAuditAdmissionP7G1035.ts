/**
 * P7-G10.35 - pure, fail-closed identity and scope preflight.
 * No credentials, IAM bindings or cloud calls are created here.
 * Only a separate READ-ONLY impersonated identity is permitted.
 */
import path from 'node:path';

export const VQC_VERTEX_AUDIT_PROJECT_P7G1035=
  'analise-de-videos-vqc-staging' as const;
export const VQC_VERTEX_AUDIT_NUMBER_P7G1035='86434161634' as const;
export const VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035=
  'vqc-vertex-ledger-auditor@analise-de-videos-vqc-staging.iam.gserviceaccount.com' as const;
const CONFIRM='VQC_VERTEX_STAGING_LEDGER_READ_ONLY_01';
const PERIOD=/^20\d\d-(?:0[1-9]|1[0-2])$/;
type Env=Record<string,string|undefined>;

export class VertexLiveLedgerAuditBlockedP7G1035 extends Error {
  constructor(public readonly code:string){super(code);this.name='VertexLiveLedgerAuditBlockedP7G1035';}
}
const deny=(code:string):never=>{throw new VertexLiveLedgerAuditBlockedP7G1035(code);};
export function verifyVertexAuditEnvironmentP7G1035(input:{
  env:Env; platform:string; args:readonly string[]; now:Date;
}):{period:string;isolatedConfigDir:string}{
  const {env,platform,args,now}=input;
  if(platform!=='win32')return deny('VQC_AUDIT_WINDOWS_OPERATOR_ONLY');
  if(!(now instanceof Date)||!Number.isFinite(now.getTime()))
    return deny('VQC_AUDIT_CLOCK_INVALID');
  if(args.length!==2||args[0]!=='--period'||!PERIOD.test(args[1]))
    return deny('VQC_AUDIT_EXACT_PERIOD_REQUIRED');
  const period=args[1],utc=now.toISOString().slice(0,7);
  const oldest=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-2,1))
    .toISOString().slice(0,7);
  if(period<oldest||period>utc)
    return deny('VQC_AUDIT_PERIOD_OUT_OF_BOUNDS');
  if(env.VQC_ENVIRONMENT!=='staging'||
     env.GCP_PROJECT_ID!==VQC_VERTEX_AUDIT_PROJECT_P7G1035||
     env.GOOGLE_CLOUD_PROJECT!==VQC_VERTEX_AUDIT_PROJECT_P7G1035||
     env.GCP_PROJECT_NUMBER!==VQC_VERTEX_AUDIT_NUMBER_P7G1035||
     env.VQC_VERTEX_AUDIT_CONFIRM!==CONFIRM)
    return deny('VQC_AUDIT_STAGING_OPERATOR_SCOPE_INVALID');
  for(const key of ['GCLOUD_PROJECT','FIREBASE_PROJECT_ID','CLOUDSDK_CORE_PROJECT',
    'GOOGLE_CLOUD_QUOTA_PROJECT']){
    if(env[key]&&env[key]!==VQC_VERTEX_AUDIT_PROJECT_P7G1035)
      return deny('VQC_AUDIT_ADDITIONAL_PROJECT_MISMATCH');
  }
  const prohibited=[
    'CI','GITHUB_ACTIONS','FIRESTORE_EMULATOR_HOST','FIREBASE_AUTH_EMULATOR_HOST',
    'FIRESTORE_HOST','GOOGLE_APPLICATION_CREDENTIALS','GCP_SERVICE_ACCOUNT_KEY',
    'FIREBASE_TOKEN','VQC_S2_LIVE_WRITE_CONFIRM','VQC_VERTEX_PAID_ADMISSION',
    'VQC_VERTEX_PINNED_POLICY_SHA256'
  ];
  if(prohibited.some(k=>Boolean(env[k])&&env[k]!=='false'))
    return deny('VQC_AUDIT_UNSAFE_EXECUTION_CONTEXT');
  if(!env.LOCALAPPDATA||!env.CLOUDSDK_CONFIG)
    return deny('VQC_AUDIT_ISOLATED_CREDENTIAL_PROFILE_REQUIRED');
  const expected=path.win32.resolve(env.LOCALAPPDATA,'VQC','vertex-audit-gcloud');
  const actual=path.win32.resolve(env.CLOUDSDK_CONFIG);
  if(actual.toLowerCase()!==expected.toLowerCase())
    return deny('VQC_AUDIT_CLOUDSDK_PROFILE_NOT_PINNED');
  return {period,isolatedConfigDir:expected};
}

/** This checks structural identity only, never actual IAM grants.
 * The identity is a *separate* audit principal, not the S2 writer.
 */
export function verifyVertexAuditADCShapeP7G1035(raw:unknown):void{
  if(raw===null||typeof raw!=='object'||Array.isArray(raw))
    return deny('VQC_AUDIT_IMPERSONATED_ADC_REQUIRED');
  const obj=raw as Record<string,unknown>;
  const url='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
    VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035+':generateAccessToken';
  if(obj.type!=='impersonated_service_account'||
     obj.service_account_impersonation_url!==url||
     obj.delegates!==undefined||obj.private_key!==undefined||
     obj.credential_source!==undefined||
     (obj.quota_project_id!==undefined&&
      obj.quota_project_id!==VQC_VERTEX_AUDIT_PROJECT_P7G1035))
    return deny('VQC_AUDIT_WRONG_IMPERSONATED_IDENTITY');
  const source=obj.source_credentials;
  if(!source||typeof source!=='object'||Array.isArray(source))
    return deny('VQC_AUDIT_USER_SOURCE_REQUIRED');
  const fields=source as Record<string,unknown>;
  if(fields.type!=='authorized_user'||typeof fields.client_id!=='string'||
     typeof fields.refresh_token!=='string'||!fields.client_id||
     !fields.refresh_token||fields.private_key!==undefined||
     fields.service_account_impersonation_url!==undefined)
    return deny('VQC_AUDIT_USER_SOURCE_INVALID');
}

export function verifyVertexAuditCLIArgsP7G1035(argv:readonly string[]):void {
  if(argv.length!==2||argv[0]!=='--period'||!PERIOD.test(argv[1]))
    return deny('VQC_AUDIT_EXACT_PERIOD_REQUIRED');
}
