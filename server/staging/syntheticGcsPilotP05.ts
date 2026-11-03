/**
 * P0.5 — isolated, bounded and create-only staging GCS pilot contract.
 * Pure helpers run in CI; live I/O is confined to the opt-in runner.
 * NO Vertex, Firestore, production, GOLD or private video.
 */
import path from 'node:path';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {VQC_STAGING} from '../config/environmentIsolation';

export const PILOT_STAGING_PROJECT=VQC_STAGING.projectId;
export const PILOT_STAGING_PROJECT_NUMBER=VQC_STAGING.projectNumber;
export const PILOT_EXPECTED_LOCATION='southamerica-east1';
export const PILOT_MAX_MP4_BYTES=2*1024*1024;
export const PILOT_WRITE_CONFIRM='I_AUTHORIZE_ONE_SYNTHETIC_GCS_STAGING_WRITE_AND_DELETE';
export const PILOT_ADC_ACCOUNT_SUFFIX='@'+PILOT_STAGING_PROJECT+'.iam.gserviceaccount.com';
const allowedBuckets=new Set([
  PILOT_STAGING_PROJECT,
  'vqc-film-'+PILOT_STAGING_PROJECT,
  PILOT_STAGING_PROJECT+'.firebasestorage.app',
  PILOT_STAGING_PROJECT+'.appspot.com'
]);
export type PilotMode='plan'|'inspect'|'apply';
export type PilotEnvironment=Record<string,string|undefined>;

export function assertPilotConfiguration(
  env:PilotEnvironment,bucket:string,mode:PilotMode
):void {
  if(!['plan','inspect','apply'].includes(mode))
    throw Error('VQC_P05_MODE_INVALID');
  if(env.VQC_ENVIRONMENT!=='staging' ||
     env.GCP_PROJECT_ID!==PILOT_STAGING_PROJECT ||
     env.GOOGLE_CLOUD_PROJECT!==PILOT_STAGING_PROJECT ||
     env.GCP_PROJECT_NUMBER!==PILOT_STAGING_PROJECT_NUMBER)
    throw Error('VQC_P05_STAGING_PROJECT_NOT_PINNED');
  for(const [key,expected] of [
    ['GCLOUD_PROJECT',PILOT_STAGING_PROJECT],
    ['FIREBASE_PROJECT_ID',PILOT_STAGING_PROJECT],
    ['CLOUDSDK_CORE_PROJECT',PILOT_STAGING_PROJECT],
    ['GOOGLE_CLOUD_QUOTA_PROJECT',PILOT_STAGING_PROJECT]
  ])if(env[key] && env[key]!==expected)
    throw Error('VQC_P05_CONFLICTING_'+key);
  if(!allowedBuckets.has(bucket)||!bucket || env.GCS_BUCKET!==bucket)
    throw Error('VQC_P05_BUCKET_MISMATCH');
  if(env.GOOGLE_APPLICATION_CREDENTIALS ||
     env.GCP_SERVICE_ACCOUNT_KEY ||
     env.FIREBASE_TOKEN ||
     env.FIRESTORE_EMULATOR_HOST ||
     env.FIREBASE_AUTH_EMULATOR_HOST ||
     env.GOOGLE_APPLICATION_CREDENTIALS_JSON ||
     env.VQC_VERTEX_PAID_ADMISSION ||
     env.VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS)
    throw Error('VQC_P05_CREDENTIAL_OR_CLOUD_MODE_NOT_ISOLATED');
  if(mode==='apply' && env.VQC_STAGING_GCS_PILOT_CONFIRM!==PILOT_WRITE_CONFIRM)
    throw Error('VQC_P05_WRITE_CONFIRM_REQUIRED');
  if(mode!=='apply' && env.VQC_STAGING_GCS_PILOT_CONFIRM)
    throw Error('VQC_P05_WRITE_CONFIRM_NOT_ALLOWED_IN_READ_ONLY');
}
export function assertPilotImpersonatedAdc(
  raw:unknown, expectedEmail:string
):void {
  if(!/^[a-z][a-z0-9-]{3,60}@analise-de-videos-vqc-staging\.iam\.gserviceaccount\.com$/.test(expectedEmail))
    throw Error('VQC_P05_STAGING_SA_INVALID');
  if(!raw||typeof raw!=='object'||Array.isArray(raw))
    throw Error('VQC_P05_ADC_INVALID');
  const data=raw as Record<string,unknown>;
  const target='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
    expectedEmail+':generateAccessToken';
  if(data.type!=='impersonated_service_account' ||
     data.service_account_impersonation_url!==target ||
     'private_key' in data ||
     !data.source_credentials || typeof data.source_credentials!=='object' ||
     (data.source_credentials as Record<string,unknown>).type!=='authorized_user' ||
     'private_key' in (data.source_credentials as Record<string,unknown>))
    throw Error('VQC_P05_ADC_NOT_PINNED_KEYLESS_STAGING');
}
/** Do not silently discover ADC from a production profile or the machine default. */
export function assertPilotLocalAdc(env:PilotEnvironment=process.env):string{
  const sdk=env.CLOUDSDK_CONFIG;
  if(!sdk || path.basename(sdk)!=='staging-gcs' ||
     path.basename(path.dirname(sdk))!=='VQC')
    throw Error('VQC_P05_ISOLATED_ADC_PROFILE_REQUIRED');
  if(process.platform==='win32' &&
     (!env.LOCALAPPDATA ||
      path.resolve(sdk).toLowerCase()!==
      path.resolve(env.LOCALAPPDATA,'VQC','staging-gcs').toLowerCase()))
    throw Error('VQC_P05_ADC_OUTSIDE_LOCALAPPDATA');
  const email=env.VQC_STAGING_PILOT_SERVICE_ACCOUNT||'';
  try{
    const base=fs.realpathSync(sdk);
    const file=fs.realpathSync(path.join(sdk,'application_default_credentials.json'));
    if(path.dirname(file)!==base || !fs.statSync(file).isFile())
      throw Error('VQC_P05_ADC_FILE_OUTSIDE_PROFILE');
    const raw=JSON.parse(fs.readFileSync(file,'utf8'));
    assertPilotImpersonatedAdc(raw,email);
    return file;
  }catch{
    // Never print filenames, ADC content, tokens or user identities.
    throw Error('VQC_P05_ADC_MISSING_OR_IDENTITY_MISMATCH');
  }
}
export type PilotBucketMetadata={
  projectNumber?:string|number;
  location?:string;
  iamConfiguration?:{
    uniformBucketLevelAccess?:{enabled?:boolean};
    publicAccessPrevention?:string
  };
};
export function assertPilotBucketPolicy(raw:PilotBucketMetadata):void{
  if(String(raw.projectNumber||'')!==PILOT_STAGING_PROJECT_NUMBER ||
     raw.location?.toLowerCase()!==PILOT_EXPECTED_LOCATION)
    throw Error('VQC_P05_BUCKET_PROJECT_OR_REGION_NOT_APPROVED');
  if(raw.iamConfiguration?.uniformBucketLevelAccess?.enabled!==true ||
     raw.iamConfiguration?.publicAccessPrevention!=='enforced')
    throw Error('VQC_P05_BUCKET_NOT_PRIVATE');
}
export function pilotObjectPath(runId:string):string {
  if(!/^[0-9a-f]{32}$/.test(runId))
    throw Error('VQC_P05_RUN_ID_INVALID');
  // Dedicated fictional owner, separate from private coach namespaces.
  return 'vqc-film/users/P05_SYNTHETIC_STAGING_ONLY/teams/NO_REAL_TEAM/'+
    'opponents/NO_REAL_OPPONENT/games/P05-SYNTHETIC-'+runId+
    '/clips/P05-'+runId+'/original/p05-synthetic.mp4';
}
export function assertPilotMedia(bytes:Buffer):string{
  if(bytes.length<128 || bytes.length>PILOT_MAX_MP4_BYTES ||
     bytes.subarray(4,8).toString('ascii')!=='ftyp')
    throw Error('VQC_P05_MEDIA_INVALID_OR_OUT_OF_BOUNDS');
  return createHash('sha256').update(bytes).digest('hex');
}
