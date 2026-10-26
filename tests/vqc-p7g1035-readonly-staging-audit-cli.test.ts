import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {
  VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035,
  VQC_VERTEX_AUDIT_PROJECT_P7G1035,
  verifyVertexAuditEnvironmentP7G1035,
  verifyVertexAuditADCShapeP7G1035
} from '../server/ai/vertexLiveAuditAdmissionP7G1035';

const now=new Date('2026-10-26T15:00:00.000Z');
const env:Record<string,string>={
  VQC_ENVIRONMENT:'staging',
  GCP_PROJECT_ID:VQC_VERTEX_AUDIT_PROJECT_P7G1035,
  GOOGLE_CLOUD_PROJECT:VQC_VERTEX_AUDIT_PROJECT_P7G1035,
  GCP_PROJECT_NUMBER:'86434161634',
  VQC_VERTEX_AUDIT_CONFIRM:'VQC_VERTEX_STAGING_LEDGER_READ_ONLY_01',
  LOCALAPPDATA:'C:\\Users\\TestOperator\\AppData\\Local',
  CLOUDSDK_CONFIG:'C:\\Users\\TestOperator\\AppData\\Local\\VQC\\vertex-audit-gcloud'
};
const check=(input:Record<string,unknown>={})=>
  verifyVertexAuditEnvironmentP7G1035({
    env,platform:'win32',args:['--period','2026-10'],now,
    ...input
  } as Parameters<typeof verifyVertexAuditEnvironmentP7G1035>[0]);
const adc=()=>({
  type:'impersonated_service_account',
  service_account_impersonation_url:
    'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
    VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035+':generateAccessToken',
  quota_project_id:VQC_VERTEX_AUDIT_PROJECT_P7G1035,
  source_credentials:{
    type:'authorized_user',client_id:'FAKE-CLIENT-ID',
    refresh_token:'FAKE-TEST-REFRESH-TOKEN'
  }
});
describe('P7-G10.35 operator-only keyless readonly audit preflight',()=>{
  it('accepts a narrowly pinned local Windows staging audit profile',()=>{
    assert.equal(check().period,'2026-10');
    assert.equal(check({args:['--period','2026-09']}).period,'2026-09');
    assert.match(check().isolatedConfigDir,/vertex-audit-gcloud$/);
  });
  it('blocks production project hints, raw credentials and paid inference',()=>{
    for(const [key,value] of Object.entries({
      GCP_PROJECT_ID:'analise-de-videos-vqc',
      GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc',
      GCP_PROJECT_NUMBER:'706973594445',
      GOOGLE_CLOUD_QUOTA_PROJECT:'analise-de-videos-vqc',
      CLOUDSDK_CORE_PROJECT:'analise-de-videos-vqc',
      FIRESTORE_EMULATOR_HOST:'localhost:8085',
      GOOGLE_APPLICATION_CREDENTIALS:'key.json',
      GCP_SERVICE_ACCOUNT_KEY:'FAKE-KEY',
      VQC_S2_LIVE_WRITE_CONFIRM:'some-s2-token',
      VQC_VERTEX_PAID_ADMISSION:'AUTHORIZED_STAGING_ONLY',
      CI:'true',GITHUB_ACTIONS:'true'
    })){
      assert.throws(()=>check({env:{...env,[key]:value}}),
        /VQC_AUDIT_/);
    }
  });
  it('blocks untrusted SDK profiles, missing local data and alternative hosts',()=>{
    for(const invalid of [
      {...env,CLOUDSDK_CONFIG:'C:\\Users\\TestOperator\\.config\\gcloud'},
      {...env,CLOUDSDK_CONFIG:'C:\\Users\\TestOperator\\AppData\\Local\\VQC\\s2-gcloud'},
      {...env,LOCALAPPDATA:''},
      {...env,FIRESTORE_HOST:'external.example.com'},
      {...env,VQC_VERTEX_AUDIT_CONFIRM:'I_APPROVE_PAID_GEMINI'}
    ])assert.throws(()=>check({env:invalid}),/VQC_AUDIT_/);
    assert.throws(()=>check({platform:'linux'}),/WINDOWS_OPERATOR_ONLY/);
  });
  it('enforces an explicit month and bounded recent history without any extra flags',()=>{
    for(const args of [
      [],['--period'],['--period','2026-11'],['--period','2026-07'],
      ['--period','2026-10','--write'],['--project','production'],
      ['--period','2026/10'],['--period','2026-10','--limit','999']
    ])assert.throws(()=>check({args}),/VQC_AUDIT_/);
    assert.throws(()=>check({now:new Date('bad')}),/CLOCK_INVALID/);
  });
  it('accepts only keyless auditor service-account impersonation ADC',()=>{
    assert.doesNotThrow(()=>verifyVertexAuditADCShapeP7G1035(adc()));
    for(const bad of [
      null,{...adc(),type:'service_account'},
      {...adc(),service_account_impersonation_url:
        adc().service_account_impersonation_url.replace(
          'vqc-vertex-ledger-auditor','vqc-s2-firestore')},
      {...adc(),quota_project_id:'analise-de-videos-vqc'},
      {...adc(),private_key:'FAKE-PRIVATE-KEY'},
      {...adc(),credential_source:{file:'metadata'}},
      {...adc(),delegates:['some-principal']},
      {...adc(),source_credentials:{type:'service_account'}},
      {...adc(),source_credentials:{type:'authorized_user',
        client_id:'abc',refresh_token:'abc',private_key:'fake'}}
    ])assert.throws(()=>verifyVertexAuditADCShapeP7G1035(bad),/VQC_AUDIT_/);
  });
  it('live CLI never exposes write operations, arbitrary credentials or paid calls',()=>{
    const code=readFileSync(new URL(
      '../tools/staging-vertex-audit/run-vertex-ledger-audit.ts',
      import.meta.url),'utf8');
    assert.match(code,/databaseId:'\(default\)'/);
    assert.match(code,/keyFilename,ignoreUndefinedProperties:true/);
    assert.match(code,/auditVertexReservationsReadOnlyP7G1034/);
    assert.match(code,/maxPages:10,maxDocsPerPage:25/);
    assert.doesNotMatch(code,/\.runTransaction\(|\.create\(|\.update\(|\.set\(|\.delete\(|generateContent\(/);
    assert.doesNotMatch(code,/\.github\/workflows|billing\.accounts|\.print-access-token/);
  });
});
