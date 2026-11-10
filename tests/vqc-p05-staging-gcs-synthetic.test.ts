import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {
  PILOT_STAGING_PROJECT,PILOT_STAGING_PROJECT_NUMBER,
  PILOT_EXPECTED_LOCATION,PILOT_WRITE_CONFIRM,
  assertPilotConfiguration,assertPilotBucketPolicy,
  assertPilotImpersonatedAdc,assertPilotLocalAdc,
  pilotObjectPath,assertPilotMedia
} from '../server/staging/syntheticGcsPilotP05';

const bucket='vqc-film-'+PILOT_STAGING_PROJECT;
const env=()=>({
  VQC_ENVIRONMENT:'staging',
  GCP_PROJECT_ID:PILOT_STAGING_PROJECT,
  GOOGLE_CLOUD_PROJECT:PILOT_STAGING_PROJECT,
  GCP_PROJECT_NUMBER:PILOT_STAGING_PROJECT_NUMBER,
  GCS_BUCKET:bucket
});
const correctSa='vqc-staging-pilot@'+PILOT_STAGING_PROJECT+'.iam.gserviceaccount.com';
const adc=()=>({
  type:'impersonated_service_account',
  service_account_impersonation_url:
    'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
    correctSa+':generateAccessToken',
  source_credentials:{type:'authorized_user',client_id:'synthetic-ci-only',
    client_secret:'synthetic-not-a-token',refresh_token:'synthetic-not-a-token'}
});
const privateBucket=()=>({
  projectNumber:PILOT_STAGING_PROJECT_NUMBER,
  location:PILOT_EXPECTED_LOCATION,
  iamConfiguration:{
    uniformBucketLevelAccess:{enabled:true},
    publicAccessPrevention:'enforced'
  }
});
describe('P0.5 isolated staging GCS synthetic pilot — pure/offline',()=>{
  it('allows offline plan with pinned staging and no cloud credentials',()=>{
    assert.doesNotThrow(()=>assertPilotConfiguration(env(),bucket,'plan'));
    assert.doesNotThrow(()=>assertPilotConfiguration(env(),bucket,'inspect'));
    assert.throws(()=>assertPilotConfiguration(env(),bucket,'apply'),/WRITE_CONFIRM_REQUIRED/);
    assert.doesNotThrow(()=>assertPilotConfiguration({
      ...env(),VQC_STAGING_GCS_PILOT_CONFIRM:PILOT_WRITE_CONFIRM
    },bucket,'apply'));
  });
  it('blocks production project, project number, wrong bucket and mixed ADC',()=>{
    for(const patch of [
      {GCP_PROJECT_ID:'analise-de-videos-vqc'},
      {GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc'},
      {GCP_PROJECT_NUMBER:'706973594445'},
      {GCS_BUCKET:'analise-de-videos-vqc'},
      {GCS_BUCKET:'unapproved-bucket'},
      {CLOUDSDK_CORE_PROJECT:'analise-de-videos-vqc'},
      {GOOGLE_APPLICATION_CREDENTIALS:'/home/user/secret.json'},
      {GCP_SERVICE_ACCOUNT_KEY:'{"private_key":"x"}'},
      {FIRESTORE_EMULATOR_HOST:'127.0.0.1:8080'},
      {VQC_VERTEX_PAID_ADMISSION:'AUTHORIZED_STAGING_ONLY'}
    ])assert.throws(()=>assertPilotConfiguration({...env(),...patch},bucket,'plan'),
      /VQC_P05_/,'must reject '+JSON.stringify(patch));
    assert.throws(()=>assertPilotConfiguration(env(),'analise-de-videos-vqc','plan'));
    assert.throws(()=>assertPilotConfiguration({
      ...env(),VQC_STAGING_GCS_PILOT_CONFIRM:PILOT_WRITE_CONFIRM
    },bucket,'inspect'),/WRITE_CONFIRM_NOT_ALLOWED/);
  });
  it('requires the exact keyless impersonated staging service account',()=>{
    assert.doesNotThrow(()=>assertPilotImpersonatedAdc(adc(),correctSa));
    for(const [modified,sa] of [
      [{...adc(),type:'service_account'},correctSa],
      [{...adc(),private_key:'EXAMPLE'},correctSa],
      [{...adc(),service_account_impersonation_url:'https://attacker.invalid'},correctSa],
      [{...adc(),source_credentials:{type:'service_account'}},correctSa],
      [{...adc(),source_credentials:{...adc().source_credentials,private_key:'EXAMPLE'}},correctSa],
      [adc(),'vqc-runtime-sa@analise-de-videos-vqc.iam.gserviceaccount.com'],
      [null,correctSa]
    ] as [unknown,string][])assert.throws(()=>assertPilotImpersonatedAdc(modified,sa),/VQC_P05_/);
  });
  it('does not discover ADC outside the isolated staging-gcs profile',()=>{
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'vqc-p05-adc-test-'));
    try{
      const dir=path.join(root,'VQC','staging-gcs');
      fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,'application_default_credentials.json'),
        JSON.stringify(adc()));
      // On Windows the profile must sit under %LOCALAPPDATA%\VQC\staging-gcs, so the temp root plays that role here.
      const e={...env(),LOCALAPPDATA:root,CLOUDSDK_CONFIG:dir,
        VQC_STAGING_PILOT_SERVICE_ACCOUNT:correctSa};
      assert.equal(assertPilotLocalAdc(e),
        fs.realpathSync(path.join(dir,'application_default_credentials.json')));
      assert.throws(()=>assertPilotLocalAdc({...e,
        VQC_STAGING_PILOT_SERVICE_ACCOUNT:'another@'+PILOT_STAGING_PROJECT+
          '.iam.gserviceaccount.com'}),/IDENTITY_MISMATCH/);
      assert.throws(()=>assertPilotLocalAdc({...e,CLOUDSDK_CONFIG:root}),/PROFILE_REQUIRED/);
      if(process.platform==='win32')
        assert.throws(()=>assertPilotLocalAdc({...e,LOCALAPPDATA:path.join(root,'elsewhere')}),/ADC_OUTSIDE_LOCALAPPDATA/);
    }finally{fs.rmSync(root,{recursive:true,force:true});}
  });
  it('accepts only private São Paulo buckets in staging project',()=>{
    assert.doesNotThrow(()=>assertPilotBucketPolicy(privateBucket()));
    for(const patch of [
      {projectNumber:'706973594445'},
      {location:'us-central1'},
      {iamConfiguration:{uniformBucketLevelAccess:{enabled:false},publicAccessPrevention:'enforced'}},
      {iamConfiguration:{uniformBucketLevelAccess:{enabled:true},publicAccessPrevention:'inherited'}}
    ])assert.throws(()=>assertPilotBucketPolicy({...privateBucket(),...patch}),/VQC_P05_/);
  });
  it('isolates a single new object in fictional owner namespace and bounds media',()=>{
    const id='0123456789abcdef0123456789abcdef';
    const obj=pilotObjectPath(id);
    assert.match(obj,/^vqc-film\/users\/P05_SYNTHETIC_STAGING_ONLY\//);
    assert.ok(obj.includes('/clips/P05-'+id+'/original/p05-synthetic.mp4'));
    for(const id of ['../real','', 'a'.repeat(36),'A'.repeat(32)])
      assert.throws(()=>pilotObjectPath(id),/RUN_ID_INVALID/);
    const bytes=Buffer.alloc(300);
    bytes.write('ftyp',4,'ascii');
    assert.match(assertPilotMedia(bytes),/^[0-9a-f]{64}$/);
    for(const b of [Buffer.alloc(0),Buffer.alloc(128),Buffer.alloc(2*1024*1024+1)])
      assert.throws(()=>assertPilotMedia(b),/MEDIA_INVALID/);
  });
  it('runner is explicit, generation-conditional, no Vertex/Firestore side effects',()=>{
    const source=readFileSync(
      new URL('../tools/staging-synthetic-gcs-pilot/run.ts',import.meta.url),'utf8');
    assert.match(source,/if\(mode==='plan'\)/);
    assert.match(source,/if\(mode==='inspect'\)/);
    assert.match(source,/assertPilotLocalAdc\(/);
    assert.match(source,/bucket\.getMetadata\(\)/);
    assert.match(source,/resumable:true/);
    assert.match(source,/ifGenerationMatch:0/);
    assert.match(source,/generationPinnedCleanup:true/);
    assert.match(source,/ifGenerationMatch:generation/);
    assert.match(source,/assertPilotMedia\(remoteBytes\)/);
    assert.doesNotMatch(source,/\bgenerateContent\s*\(/);
    assert.doesNotMatch(source,/\bnew Firestore\s*\(/);
    assert.doesNotMatch(source,/\bdeploy\b|--allow-unauthenticated/);
  });
  it('runner --plan actually exits without a network or credential lookup',()=>{
    // This command exercises the executable entrypoint, not just its imported helpers.
    const result=execFileSync('node',[
      './node_modules/tsx/dist/cli.mjs',
      'tools/staging-synthetic-gcs-pilot/run.ts','--plan'
    ],{encoding:'utf8',timeout:20000,env:{
      ...process.env,...env(),GOOGLE_APPLICATION_CREDENTIALS:'',
      FIRESTORE_EMULATOR_HOST:'',FIREBASE_AUTH_EMULATOR_HOST:'',
      VQC_VERTEX_PAID_ADMISSION:'',VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS:'',
      VQC_STAGING_GCS_PILOT_CONFIRM:''
    }});
    const json=JSON.parse(result);
    assert.equal(json.status,'VQC_P05_OFFLINE_PLAN_PASS');
    assert.equal(json.realGcsContact,false);
    assert.equal(json.writes,false);
  });
});
