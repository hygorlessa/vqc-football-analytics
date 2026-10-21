/**
 * Local Google Cloud ADC identity inspection (offline).
 * Never prints tokens or contents of application_default_credentials.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {S2_SERVICE_ACCOUNT} from '../../server/staging/s2ScopedFirestore';

const expectedUrl = 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
  S2_SERVICE_ACCOUNT + ':generateAccessToken';

export function checkS2ImpersonatedADC(obj:unknown): void {
 if(!obj || typeof obj!=='object')throw Error('VQC_S2_ADC_BLOCKED: invalid ADC');
 const fields=obj as Record<string,unknown>;
 if(fields.type!=='impersonated_service_account' ||
    fields.service_account_impersonation_url!==expectedUrl) {
   throw Error('VQC_S2_ADC_BLOCKED: ADC must impersonate the exclusive staging S2 service account');
 }
 if (!fields.source_credentials || typeof fields.source_credentials!=='object') {
   throw Error('VQC_S2_ADC_BLOCKED: invalid impersonation credential structure');
 }
}
export function assertLocalS2ADC(env:NodeJS.ProcessEnv=process.env):void {
 if(env.GOOGLE_APPLICATION_CREDENTIALS) {
   throw Error('VQC_S2_ADC_BLOCKED: no external JSON key paths permitted');
 }
 const dir=env.CLOUDSDK_CONFIG
   ? env.CLOUDSDK_CONFIG
   : process.platform==='win32'
     ? path.join(env.APPDATA||path.join(os.homedir(),'AppData','Roaming'),'gcloud')
     : path.join(os.homedir(),'.config','gcloud');
 const filename=path.join(dir,'application_default_credentials.json');
 let parsed:unknown;
 try{
   parsed=JSON.parse(fs.readFileSync(filename,'utf8'));
 }catch{
   throw Error('VQC_S2_ADC_BLOCKED: no valid local impersonated ADC found');
 }
 checkS2ImpersonatedADC(parsed);
}
