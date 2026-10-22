import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
 S2_PROJECT,S2_PROJECT_NUMBER,verifyS2ReadOnlyEnvironment
} from '../server/staging/s2ScopedFirestore';
import {assertLocalS2ADC} from '../tools/staging-s2/adc';
import {probeS2MissingDocument} from '../tools/staging-s2/probe-readonly';

const valid=()=>({
 VQC_ENVIRONMENT:'staging',GCP_PROJECT_ID:S2_PROJECT,
 GOOGLE_CLOUD_PROJECT:S2_PROJECT,GCP_PROJECT_NUMBER:S2_PROJECT_NUMBER
});
test('S2 read-only rejects incorrect project, emulator, credentials and write authorization',()=>{
 assert.doesNotThrow(()=>verifyS2ReadOnlyEnvironment(valid()));
 for(const mismatch of [
  {GCP_PROJECT_ID:'analise-de-videos-vqc'},
  {GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc'},
  {GCP_PROJECT_NUMBER:'706973594445'},
  {VQC_ENVIRONMENT:'production'},
  {FIREBASE_PROJECT_ID:'analise-de-videos-vqc'},
  {GCLOUD_PROJECT:'analise-de-videos-vqc'},
  {FIRESTORE_EMULATOR_HOST:'127.0.0.1:8085'},
  {FIRESTORE_HOST:'malicious.example'},
  {GOOGLE_APPLICATION_CREDENTIALS:'C:\\prod.json'},
  {GCP_SERVICE_ACCOUNT_KEY:'fake'},
  {VQC_S2_LIVE_WRITE_CONFIRM:'I_AUTHORIZE_S2_SYNTHETIC_STAGING_WRITES'},
  {CI:'true'}, {GITHUB_ACTIONS:'true'}
 ]) assert.throws(()=>verifyS2ReadOnlyEnvironment({...valid(),...mismatch}),/VQC_S2_BLOCKED/);
});
test('S2 explicit keyFilename resolves only a verified isolated impersonated ADC',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vqc-s2-adc-unit-'));
 const dir=path.join(tmp,'VQC','s2-gcloud');
 fs.mkdirSync(dir,{recursive:true});
 const file=path.join(dir,'application_default_credentials.json');
 const expectedUrl='https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
 'vqc-s2-firestore@'+S2_PROJECT+'.iam.gserviceaccount.com:generateAccessToken';
 try{
  fs.writeFileSync(file,JSON.stringify({
   type:'impersonated_service_account',
   service_account_impersonation_url:expectedUrl,
   source_credentials:{type:'authorized_user'}
  }));
  const env={CLOUDSDK_CONFIG:dir,LOCALAPPDATA:tmp};
  assert.equal(assertLocalS2ADC(env),fs.realpathSync(file));
  assert.throws(()=>assertLocalS2ADC({...env,CLOUDSDK_CONFIG:''}),/VQC_S2_ADC_BLOCKED/);
  assert.throws(()=>assertLocalS2ADC({...env,GOOGLE_APPLICATION_CREDENTIALS:'C:\\keys.json'}),/VQC_S2_ADC_BLOCKED/);
  fs.writeFileSync(file,JSON.stringify({
   type:'impersonated_service_account',
   service_account_impersonation_url:expectedUrl,
   source_credentials:{type:'service_account',private_key:'fake'}
  }));
  assert.throws(()=>assertLocalS2ADC(env),/VQC_S2_ADC_BLOCKED/);
 }finally{fs.rmSync(tmp,{force:true,recursive:true});}
});
test('S2 probe executes exactly one document GET without any list/write',async()=>{
 const log:string[]=[];
 const mock={
  collection(collection:string){
   log.push('collection:'+collection);
   return {doc(id:string){
    log.push('doc:'+id);
    return {async get(){log.push('get');return {exists:false};}};
   }};
  }
 };
 await probeS2MissingDocument(mock,'vqc_s2_readonly_probe_0123456789abcdef');
 assert.deepEqual(log,[
  'collection:games','doc:vqc_s2_readonly_probe_0123456789abcdef','get'
 ]);
 await assert.rejects(
  probeS2MissingDocument({
   collection:()=>({doc:()=>({get:async()=>({exists:true})})})
  },'vqc_s2_readonly_probe_0123456789abcdef'),
  /VQC_S2_READ_ONLY_INCONCLUSIVE/
 );
});
