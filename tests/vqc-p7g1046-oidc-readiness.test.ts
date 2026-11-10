import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,symlinkSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {describe,it} from 'node:test';
import {
 verifyScoutRemoteReadinessAdmissionP7G1046,
 verifyScoutRemoteWifShapeP7G1046,
 VQC_DEV_CENSUS_WIF_AUDIENCE_P7G1046,
 VQC_DEV_CENSUS_SERVICE_ACCOUNT_P7G1046,
 VQC_DEV_CENSUS_WORKFLOW_REF_P7G1046
} from '../server/football/scoutRemoteReadinessAdmissionP7G1046';
import {readScoutReadinessWifCredentialP7G1046}
 from '../tools/staging-development-readiness/run-wif-readiness';

const good:Record<string,string>={
 CI:'true',GITHUB_ACTIONS:'true',RUNNER_OS:'Linux',
 RUNNER_ENVIRONMENT:'github-hosted',
 GITHUB_REPOSITORY:'hygorlessa/vqc-football-analytics',
 GITHUB_REPOSITORY_ID:'1410529518',
 GITHUB_REPOSITORY_OWNER_ID:'65521714',
 GITHUB_EVENT_NAME:'workflow_dispatch',
 GITHUB_REF:'refs/heads/main',GITHUB_REF_PROTECTED:'true',
 GITHUB_WORKFLOW_REF:VQC_DEV_CENSUS_WORKFLOW_REF_P7G1046,
 GITHUB_RUN_ID:'40400637630',GITHUB_RUN_ATTEMPT:'1',
 GITHUB_SHA:'a'.repeat(40),
 VQC_DEV_CENSUS_ENVIRONMENT:'vqc-development-readonly',
 VQC_ENVIRONMENT:'staging',
 GCP_PROJECT_ID:'analise-de-videos-vqc-staging',
 GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc-staging',
 GCP_PROJECT_NUMBER:'86434161634',
 VQC_P7G1045_DEVELOPMENT_DISCOVERY:'APPROVED_READ_ONLY_01',
 VQC_DEV_CENSUS_LIVE_ENABLED:'APPROVED_DEV_CENSUS_01',
 VQC_DEV_CENSUS_OWNER_UID:'SIMULATED_UID_123456',
 GITHUB_WORKSPACE:'/tmp/synthetic-github-workspace',
 GOOGLE_APPLICATION_CREDENTIALS:'/tmp/synthetic-github-workspace/gha-creds-test.json'
};
const check=(changes:Record<string,string|undefined>={},args:readonly string[]=[],
  platform='linux')=>verifyScoutRemoteReadinessAdmissionP7G1046({
  env:{...good,...changes},argv:args,platform
});
const cred=()=>({
 type:'external_account',
 audience:VQC_DEV_CENSUS_WIF_AUDIENCE_P7G1046,
 subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
 token_url:'https://sts.googleapis.com/v1/token',
 service_account_impersonation_url:
  'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
  VQC_DEV_CENSUS_SERVICE_ACCOUNT_P7G1046+':generateAccessToken',
 credential_source:{
  url:'https://pipelines.actions.githubusercontent.com/example',
  format:{type:'json',subject_token_field_name:'value'},
  headers:{Authorization:'Bearer FAKE_NOT_A_REAL_TOKEN'}
 }
});
describe('P7-G10.46 dedicated staging DEVELOPMENT WIF census preflight',()=>{
 it('admits only the exact protected manually dispatched GitHub-hosted identity',()=>{
  const x=check();
  assert.equal(x.ownerUid,'SIMULATED_UID_123456');
  assert.equal(x.credentialPath,good.GOOGLE_APPLICATION_CREDENTIALS);
 });
 it('refuses fork, branch, tag, non-protected or self-hosted runner',()=>{
  for(const [key,value] of Object.entries({
   GITHUB_REPOSITORY:'another/vqc-football-analytics',
   GITHUB_REPOSITORY_ID:'999',
   GITHUB_REPOSITORY_OWNER_ID:'999',
   GITHUB_EVENT_NAME:'pull_request',
   GITHUB_REF:'refs/heads/feature/unsafe',
   GITHUB_REF_PROTECTED:'false',
   GITHUB_WORKFLOW_REF:'hygorlessa/vqc-football-analytics/.github/workflows/vqc-vertex-ledger-audit.yml@refs/heads/main',
   VQC_DEV_CENSUS_ENVIRONMENT:'vqc-ledger-readonly',
   RUNNER_ENVIRONMENT:'self-hosted',
   RUNNER_OS:'Windows',
   GITHUB_RUN_ID:'fake',
   GITHUB_RUN_ATTEMPT:'0',
   GITHUB_SHA:'invalid',
   GITHUB_ACTIONS:'false',CI:'false'
  }))assert.throws(()=>check({[key]:value}),/VQC_REMOTE_DEV_/);
  assert.throws(()=>check({},[],'win32'),/GITHUB_HOSTED_ONLY/);
 });
 it('never allows production, indirect project hints, paid AI, writable S2 or emulator',()=>{
  for(const [key,value] of Object.entries({
   VQC_ENVIRONMENT:'production',
   GCP_PROJECT_ID:'analise-de-videos-vqc',
   GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc',
   GCP_PROJECT_NUMBER:'706973594445',
   VQC_P7G1045_DEVELOPMENT_DISCOVERY:'',
   VQC_DEV_CENSUS_LIVE_ENABLED:'',
   GOOGLE_CLOUD_QUOTA_PROJECT:'analise-de-videos-vqc',
   FIREBASE_PROJECT_ID:'analise-de-videos-vqc',
   FIRESTORE_EMULATOR_HOST:'localhost:8080',
   FIRESTORE_HOST:'attacker.example',
   FIREBASE_AUTH_EMULATOR_HOST:'localhost:9099',
   VQC_S2_LIVE_WRITE_CONFIRM:'S2_WRITES_ALLOWED',
   VQC_VERTEX_PAID_ADMISSION:'TRUE',
   VQC_VERTEX_PINNED_POLICY_SHA256:'f'.repeat(64),
   GEMINI_API_KEY:'FAKE_KEY',
   GCP_SERVICE_ACCOUNT_KEY:'FAKE_SERVICE_KEY'
  }))assert.throws(()=>check({[key]:value}),/VQC_REMOTE_DEV_/);
 });
 it('refuses caller selectors, missing protected UID and raw credentials',()=>{
  assert.throws(()=>check({},['--uid','OTHER']),/NO_CLI_INPUTS/);
  assert.throws(()=>check({VQC_DEV_CENSUS_OWNER_UID:''}),/OWNER_UID_REQUIRED/);
  assert.throws(()=>check({VQC_DEV_CENSUS_OWNER_UID:'u/unsafe'}),/OWNER_UID_REQUIRED/);
  assert.throws(()=>check({GOOGLE_APPLICATION_CREDENTIALS:''}),/WIF_CREDENTIAL_FILE_REQUIRED/);
  assert.throws(()=>check({GITHUB_WORKSPACE:''}),/WIF_CREDENTIAL_FILE_REQUIRED/);
 });
 it('accepts only a separate dedicated keyless GitHub WIF credential',()=>{
  assert.doesNotThrow(()=>verifyScoutRemoteWifShapeP7G1046(cred()));
  for(const x of [
   null,{}, {...cred(),type:'service_account'},
   {...cred(),private_key:'FAKE'},
   {...cred(),audience:'//iam.googleapis.com/projects/other'},
   {...cred(),service_account_impersonation_url:cred().service_account_impersonation_url.replace('vqc-development-reader','vqc-s2-firestore')},
   {...cred(),service_account_impersonation_url:cred().service_account_impersonation_url.replace('vqc-development-reader','vqc-vertex-ledger-auditor')},
   {...cred(),token_url:'https://example.com/token'},
   {...cred(),quota_project_id:'analise-de-videos-vqc'},
   {...cred(),credential_source:{url:'file:///private/oidc-token',format:{type:'json',subject_token_field_name:'value'}}},
   {...cred(),credential_source:{...cred().credential_source,file:'/etc/passwd'}},
   {...cred(),credential_source:{...cred().credential_source,format:{type:'text'}}}
  ])assert.throws(()=>verifyScoutRemoteWifShapeP7G1046(x),/VQC_REMOTE_DEV_/);
 });
 it('pins credential file within job workspace, denies arbitrary files or symlinks',()=>{
  const dir=mkdtempSync(path.join(tmpdir(),'vqc-p7g1046-synthetic-'));
  const file=path.join(dir,'gha-creds-test.json');
  const bad=path.join(dir,'random-credential.json');
  const linked=path.join(dir,'gha-creds-symlink.json');
  try{
   writeFileSync(file,JSON.stringify(cred()),'utf8');
   writeFileSync(bad,JSON.stringify(cred()),'utf8');
   assert.equal(readScoutReadinessWifCredentialP7G1046({
    path:file,workspace:dir
   }),file);
   assert.throws(()=>readScoutReadinessWifCredentialP7G1046({
    path:bad,workspace:dir
   }),/CREDENTIAL_PATH_BLOCKED/);
   symlinkSync(file,linked);
   assert.throws(()=>readScoutReadinessWifCredentialP7G1046({
    path:linked,workspace:dir
   }),/CREDENTIAL_PATH_BLOCKED/);
   writeFileSync(file,JSON.stringify({...cred(),type:'service_account'}));
   assert.throws(()=>readScoutReadinessWifCredentialP7G1046({
    path:file,workspace:dir
   }),/WRONG_WIF_AUDITOR/);
  }finally{rmSync(dir,{recursive:true,force:true});}
 });
 it('requires cloud-free PR tests and a separate protected manual-only job',()=>{
  const text=readFileSync(new URL(
   '../.github/workflows/vqc-development-readiness.yml',import.meta.url
  ),'utf8').replace(/\r\n/g,'\n');
  const sections=text.split('\n  live-readiness:\n');
  assert.equal(sections.length,2);
  assert.match(sections[0],/if: github\.event_name == 'pull_request' \|\| inputs\.mode == 'CHECK_ONLY'/);
  assert.doesNotMatch(sections[0],/id-token: write|google-github-actions\/auth/);
  for(const required of [
   /environment: vqc-development-readonly/,
   /github\.ref == 'refs\/heads\/main'/,
   /github\.ref_protected == true/,
   /inputs\.mode == 'LIVE_READ_ONLY'/,
   /vars\.VQC_DEV_CENSUS_LIVE_ENABLED == 'APPROVED_DEV_CENSUS_01'/,
   /RUNNER_ENVIRONMENT/,
   /runs-on: ubuntu-latest/,
   /id-token: write/,
   /google-github-actions\/auth@7c6bc770dae815cd3e89ee6cdf493a5fab2cc093/,
   /VQC_DEV_CENSUS_OWNER_UID: \$\{\{ secrets\.VQC_DEV_CENSUS_OWNER_UID \}\}/,
   /vqc-development-reader@analise-de-videos-vqc-staging/,
   /npm run audit:dev:readiness:wif/
  ])assert.match(sections[1],required);
  assert.doesNotMatch(sections[1],/runs-on: self-hosted|gcloud .*add-iam-policy-binding|firebase deploy/);
 });
 it('exposes aggregate-only CLI with 20-snap cap and never any writing or paid inference',()=>{
  const source=readFileSync(new URL(
   '../tools/staging-development-readiness/run-wif-readiness.ts',
   import.meta.url
  ),'utf8');
  assert.match(source,/verifyScoutRemoteReadinessAdmissionP7G1046/);
  assert.match(source,/verifyScoutReadinessAdmissionP7G1045/);
  assert.match(source,/inspectScoutDevelopmentReadinessP7G1045/);
  assert.match(source,/databaseId:'\(default\)'/);
  assert.doesNotMatch(source,/\.create\(|\.update\(|\.delete\(|generateContent\(|\.runTransaction\(/);
  assert.doesNotMatch(source,/console\.log\(.*ownerUid|console\.log\(.*credentialPath/);
 });
});
