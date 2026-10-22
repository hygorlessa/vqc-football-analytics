/**
 * VQC S2 keyless impersonated ADC. Never logs file contents or OAuth tokens.
 * The Firestore client receives the *verified* file explicitly; relying on
 * CLOUDSDK_CONFIG auto-discovery is unsafe across library versions.
 */
import fs from 'node:fs';
import path from 'node:path';
import {S2_SERVICE_ACCOUNT} from '../../server/staging/s2ScopedFirestore';

const expectedUrl='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
  S2_SERVICE_ACCOUNT + ':generateAccessToken';

export function checkS2ImpersonatedADC(obj:unknown):void {
  if(!obj || typeof obj!=='object')throw Error('VQC_S2_ADC_BLOCKED: invalid ADC');
  const fields=obj as Record<string,unknown>;
  if(fields.type!=='impersonated_service_account' ||
     fields.service_account_impersonation_url!==expectedUrl ||
     'private_key' in fields) {
    throw Error('VQC_S2_ADC_BLOCKED: identity is not keyless S2 staging impersonation');
  }
  const source=fields.source_credentials;
  if(!source || typeof source!=='object' ||
     (source as {type?:unknown}).type!=='authorized_user' ||
     'private_key' in source) {
    throw Error('VQC_S2_ADC_BLOCKED: impersonation source must be an authorized user');
  }
}
/**
 * Returns the exact verified local ADC filename, never the credential.
 * Require the isolated VQC profile rather than silently falling back to
 * platform-default ADC, which could belong to another cloud project.
 */
export function assertLocalS2ADC(env:NodeJS.ProcessEnv=process.env):string {
  if(env.GOOGLE_APPLICATION_CREDENTIALS || env.GCP_SERVICE_ACCOUNT_KEY ||
     env.FIREBASE_TOKEN) {
    throw Error('VQC_S2_ADC_BLOCKED: external JSON credentials/tokens are forbidden');
  }
  const config=env.CLOUDSDK_CONFIG;
  if(!config || path.basename(config)!=='s2-gcloud' ||
     path.basename(path.dirname(config))!=='VQC') {
    throw Error('VQC_S2_ADC_BLOCKED: an isolated CLOUDSDK_CONFIG=.../VQC/s2-gcloud is required');
  }
  if(process.platform==='win32') {
    if(!env.LOCALAPPDATA ||
       path.resolve(config).toLowerCase() !==
       path.resolve(env.LOCALAPPDATA,'VQC','s2-gcloud').toLowerCase()) {
      throw Error('VQC_S2_ADC_BLOCKED: staging ADC path must be under LOCALAPPDATA/VQC');
    }
  }
  let file:string;
  let parsed:unknown;
  try{
    const realDir=fs.realpathSync(config);
    file=fs.realpathSync(path.join(config,'application_default_credentials.json'));
    if(path.dirname(file)!==realDir || !fs.statSync(file).isFile()) {
      throw Error('invalid ADC location');
    }
    parsed=JSON.parse(fs.readFileSync(file,'utf8'));
  }catch{
    throw Error('VQC_S2_ADC_BLOCKED: verified ADC file not found in isolated staging directory');
  }
  checkS2ImpersonatedADC(parsed);
  return file;
}
