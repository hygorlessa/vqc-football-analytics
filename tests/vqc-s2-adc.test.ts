import test from 'node:test';
import assert from 'node:assert/strict';
import {checkS2ImpersonatedADC} from '../tools/staging-s2/adc';
import {S2_SERVICE_ACCOUNT} from '../server/staging/s2ScopedFirestore';
const correct='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+S2_SERVICE_ACCOUNT+':generateAccessToken';
test('S2 refuses user ADC and production service account',()=>{
 const impersonated=(url:string)=>({
  type:'impersonated_service_account',service_account_impersonation_url:url,
  source_credentials:{type:'authorized_user'}
 });
 assert.doesNotThrow(()=>checkS2ImpersonatedADC(impersonated(correct)));
 for(const bad of [
  {type:'authorized_user'},
  {type:'service_account',client_email:S2_SERVICE_ACCOUNT},
  impersonated('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/vqc-prod@analise-de-videos-vqc.iam.gserviceaccount.com:generateAccessToken'),
  impersonated('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/another@analise-de-videos-vqc-staging.iam.gserviceaccount.com:generateAccessToken'),
  {type:'impersonated_service_account',service_account_impersonation_url:correct},
  null
 ])assert.throws(()=>checkS2ImpersonatedADC(bad),/VQC_S2_ADC_BLOCKED/);
});
