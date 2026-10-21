import test from 'node:test';
import assert from 'node:assert/strict';
import {assertVqcServerIsolation,assertVqcWebIsolation,resolveVqcEnvironment,VQC_PRODUCTION,VQC_STAGING} from '../server/config/environmentIsolation';
import {GCPConfig} from '../server/config/gcpConfig';
import {DeploymentConfig} from '../server/config/deploymentConfig';

const env=()=>({
 VQC_ENVIRONMENT:'staging',GCP_PROJECT_ID:VQC_STAGING.projectId,
 GCP_PROJECT_NUMBER:VQC_STAGING.projectNumber,VITE_FIREBASE_PROJECT_ID:VQC_STAGING.projectId,
 VITE_FIREBASE_APP_ID:VQC_STAGING.appId,VITE_FIREBASE_AUTH_DOMAIN:VQC_STAGING.authDomain,
 PUBLIC_APP_ORIGIN:'https://staging.example.test'
});
const web=()=>({
 apiKey:'test-only',projectId:VQC_STAGING.projectId,
 authDomain:VQC_STAGING.authDomain,appId:VQC_STAGING.appId,
 storageBucket:VQC_STAGING.projectId+'.firebasestorage.app'
});

test('S0 allows isolated staging on Spark without GCS or cloud requests',()=>{
 assert.doesNotThrow(()=>assertVqcServerIsolation(env()));
 assert.doesNotThrow(()=>assertVqcWebIsolation('staging',web()));
});
test('S0 rejects incomplete project marker, project number and unknown environment',()=>{
 assert.throws(()=>assertVqcServerIsolation({...env(),VQC_ENVIRONMENT:''}),/VQC_S0_ISOLATION/);
 assert.throws(()=>assertVqcServerIsolation({...env(),GCP_PROJECT_NUMBER:''}),/GCP_PROJECT_NUMBER/);
 assert.throws(()=>assertVqcServerIsolation({...env(),VQC_ENVIRONMENT:'testing'}),/VQC_ENVIRONMENT/);
});
test('S0 blocks every alternate production GCP target',()=>{
 for(const key of ['GOOGLE_CLOUD_PROJECT','GCLOUD_PROJECT','FIREBASE_PROJECT_ID','VITE_FIREBASE_PROJECT_ID','CLOUDSDK_CORE_PROJECT','GOOGLE_CLOUD_QUOTA_PROJECT']){
  assert.throws(()=>assertVqcServerIsolation({...env(),[key]:VQC_PRODUCTION.projectId}),new RegExp(key));
 }
 assert.throws(()=>assertVqcServerIsolation({...env(),GCP_PROJECT_ID:VQC_PRODUCTION.projectId}),/GCP_PROJECT_ID/);
});
test('S0 blocks production buckets, URLs, auth domains and app IDs',()=>{
 for(const key of ['GCS_BUCKET','GCS_BUCKET_NAME','VQC_STORAGE_BUCKET','VITE_FIREBASE_STORAGE_BUCKET']){
  assert.throws(()=>assertVqcServerIsolation({...env(),[key]:VQC_PRODUCTION.projectId}),new RegExp(key));
 }
 for(const key of ['PUBLIC_APP_ORIGIN','CUSTOM_PRODUCTION_ORIGIN','ALLOWED_CORS_ORIGIN']){
  assert.throws(()=>assertVqcServerIsolation({...env(),[key]:'https://vqc-app-'+VQC_PRODUCTION.projectNumber+'.us-central1.run.app'}),new RegExp(key));
 }
 assert.throws(()=>assertVqcServerIsolation({...env(),FIREBASE_AUTH_DOMAIN:VQC_PRODUCTION.authDomain}),/FIREBASE_AUTH_DOMAIN/);
 assert.throws(()=>assertVqcServerIsolation({...env(),VITE_FIREBASE_APP_ID:'1:706973594445:web:invalid'}),/VITE_FIREBASE_APP_ID/);
});
test('S0 rejects foreign credentials without displaying private keys',()=>{
 const key=JSON.stringify({project_id:VQC_PRODUCTION.projectId,client_email:'fake@'+VQC_PRODUCTION.projectId+'.iam.gserviceaccount.com',private_key:'SECRET-DO-NOT-LOG'});
 assert.throws(()=>assertVqcServerIsolation({...env(),GCP_SERVICE_ACCOUNT_KEY:key}),/another project/);
 assert.throws(()=>assertVqcServerIsolation({...env(),GOOGLE_APPLICATION_CREDENTIALS:'/tmp/prod.json'}),/external credentials/);
});
test('S0 rejects mismatched Firebase web config and reused app identities',()=>{
 assert.throws(()=>assertVqcWebIsolation('',web()),/VITE_VQC_ENVIRONMENT/);
 assert.throws(()=>assertVqcWebIsolation('staging',{...web(),projectId:VQC_PRODUCTION.projectId}),/identity/);
 assert.throws(()=>assertVqcWebIsolation('staging',{...web(),authDomain:VQC_PRODUCTION.authDomain}),/identity/);
 assert.throws(()=>assertVqcWebIsolation('staging',{...web(),appId:'1:wrong:web:invalid'}),/appId/);
 assert.throws(()=>assertVqcWebIsolation('staging',{...web(),storageBucket:VQC_PRODUCTION.projectId+'.firebasestorage.app'}),/storage bucket/);
});
test('S0 protects SDK entry points before cloud clients initialize',()=>{
 const local=env(),keys=[...Object.keys(local),'GCS_BUCKET'];
 const previous=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 try{
  for(const [k,v] of Object.entries({...local,GCS_BUCKET:VQC_PRODUCTION.projectId}))process.env[k]=v;
  assert.throws(()=>GCPConfig.getFirestore(),/VQC_S0_ISOLATION/);
  assert.throws(()=>GCPConfig.getFirebaseAdmin(),/VQC_S0_ISOLATION/);
  assert.throws(()=>GCPConfig.getStorage(),/VQC_S0_ISOLATION/);
  assert.throws(()=>DeploymentConfig.GCS_BUCKET,/VQC_S0_ISOLATION/);
  assert.throws(()=>DeploymentConfig.PUBLIC_APP_ORIGIN,/VQC_S0_ISOLATION/);
 }finally{
  for(const [k,v] of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
 }
});
test('S0 preserves explicitly unmarked legacy dev behavior',()=>{
 assert.equal(resolveVqcEnvironment({}),'legacy');
 assert.doesNotThrow(()=>assertVqcServerIsolation({}));
});
