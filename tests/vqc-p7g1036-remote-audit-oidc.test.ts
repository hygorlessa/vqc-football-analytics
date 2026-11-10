import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {
  VQC_VERTEX_AUDIT_WIF_PROVIDER_P7G1036,
  VQC_VERTEX_AUDIT_WIF_AUDIENCE_P7G1036,
  VQC_VERTEX_AUDIT_REMOTE_WORKFLOW_P7G1036,
  validateRemoteLedgerAuditAdmissionP7G1036,
  verifyRemoteAuditExternalAccountP7G1036
} from '../server/ai/vertexRemoteAuditAdmissionP7G1036';
import {VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035}
  from '../server/ai/vertexLiveAuditAdmissionP7G1035';

const now=new Date('2026-10-26T18:00:00.000Z');
const env:Record<string,string>={
  GITHUB_REPOSITORY:'hygorlessa/vqc-football-analytics',
  GITHUB_REPOSITORY_ID:'1410529518',
  GITHUB_REPOSITORY_OWNER_ID:'65521714',
  GITHUB_EVENT_NAME:'workflow_dispatch',
  GITHUB_REF:'refs/heads/main',
  GITHUB_REF_PROTECTED:'true',
  GITHUB_WORKFLOW_REF:VQC_VERTEX_AUDIT_REMOTE_WORKFLOW_P7G1036,
  GITHUB_RUN_ID:'40381990878',
  GITHUB_RUN_ATTEMPT:'1',
  GITHUB_SHA:'d'.repeat(40),
  GITHUB_ACTIONS:'true',CI:'true',
  RUNNER_OS:'Linux',RUNNER_ENVIRONMENT:'github-hosted',
  VQC_ENVIRONMENT:'staging',
  GCP_PROJECT_ID:'analise-de-videos-vqc-staging',
  GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc-staging',
  GCP_PROJECT_NUMBER:'86434161634',
  VQC_VERTEX_AUDIT_ENVIRONMENT:'vqc-ledger-readonly',
  VQC_VERTEX_AUDIT_LIVE_ENABLED:'APPROVED_READONLY_V1',
  GOOGLE_APPLICATION_CREDENTIALS:'/fake/gha-creds-0123456789.json'
};
const check=(patch:Record<string,unknown>={})=>
  validateRemoteLedgerAuditAdmissionP7G1036({
    env,argv:['--period','2026-10'],now,platform:'linux',
    ...patch
  } as Parameters<typeof validateRemoteLedgerAuditAdmissionP7G1036>[0]);
const wif=()=>({
  type:'external_account',
  audience:VQC_VERTEX_AUDIT_WIF_AUDIENCE_P7G1036,
  subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
  token_url:'https://sts.googleapis.com/v1/token',
  service_account_impersonation_url:
    'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+
    VQC_VERTEX_AUDIT_PRINCIPAL_P7G1035+':generateAccessToken',
  credential_source:{
    url:'https://pipelines.actions.githubusercontent.com/a/b/c',
    format:{type:'json',subject_token_field_name:'value'},
    headers:{Authorization:'Bearer FAKE-CI-TEST-TOKEN'}
  }
});
describe('P7-G10.36 GitHub-hosted OIDC read-only ledger audit',()=>{
  it('accepts only a protected, manually dispatched, current staging month',()=>{
    assert.equal(check().period,'2026-10');
    assert.equal(check({argv:['--period','2026-09']}).period,'2026-09');
  });
  it('denies PR, tag, fork, runner, unprotected main and other workflow refs',()=>{
    for(const [key,value] of Object.entries({
      GITHUB_REPOSITORY:'fork/vqc-football-analytics',
      GITHUB_REPOSITORY_ID:'1234',
      GITHUB_REPOSITORY_OWNER_ID:'4321',
      GITHUB_EVENT_NAME:'pull_request',
      GITHUB_REF:'refs/heads/feature/audit',
      GITHUB_REF_PROTECTED:'false',
      GITHUB_WORKFLOW_REF:
        'hygorlessa/vqc-football-analytics/.github/workflows/vqc-verify.yml@refs/heads/main',
      RUNNER_ENVIRONMENT:'self-hosted',RUNNER_OS:'Windows',
      GITHUB_SHA:'not-commit',
      GITHUB_RUN_ID:'not-run',
      GITHUB_RUN_ATTEMPT:'0',
      VQC_VERTEX_AUDIT_ENVIRONMENT:'preview'
    })){
      assert.throws(()=>check({env:{...env,[key]:value}}),/VQC_REMOTE_AUDIT_/);
    }
    assert.throws(()=>check({platform:'win32'}),/NOT_GITHUB_HOSTED/);
  });
  it('rejects remote paid environment and all credential/routing overrides',()=>{
    for(const [key,value] of Object.entries({
      VQC_VERTEX_AUDIT_LIVE_ENABLED:'false',
      GCP_PROJECT_NUMBER:'706973594445',
      GCP_PROJECT_ID:'analise-de-videos-vqc',
      GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc',
      CLOUDSDK_CORE_PROJECT:'analise-de-videos-vqc',
      GOOGLE_CLOUD_QUOTA_PROJECT:'analise-de-videos-vqc',
      GCP_SERVICE_ACCOUNT_KEY:'fake-secret',
      FIREBASE_TOKEN:'fake-token',
      FIRESTORE_HOST:'invalid',
      FIRESTORE_EMULATOR_HOST:'localhost:8080',
      FIREBASE_AUTH_EMULATOR_HOST:'localhost:9099',
      VQC_S2_LIVE_WRITE_CONFIRM:'write',
      VQC_VERTEX_PAID_ADMISSION:'AUTHORIZED_STAGING_ONLY',
      VQC_VERTEX_PINNED_POLICY_SHA256:'a'.repeat(64),
      GOOGLE_APPLICATION_CREDENTIALS:''
    })){
      assert.throws(()=>check({env:{...env,[key]:value}}),/VQC_REMOTE_AUDIT_/);
    }
  });
  it('denies future, historical, malformed months and extra CLI flags',()=>{
    for(const argv of [
      [],['--period'],['--period','2026-11'],
      ['--period','2026-07'],['--period','2026/10'],
      ['--period','2026-10','--settle'],['--project','production']
    ]){
      assert.throws(()=>check({argv}),/VQC_REMOTE_AUDIT_/);
    }
    assert.throws(()=>check({now:new Date('invalid')}),/INVALID_CLOCK/);
  });
  it('checks exact workload provider and separate no-key SA impersonation',()=>{
    assert.equal(VQC_VERTEX_AUDIT_WIF_PROVIDER_P7G1036,
      'projects/86434161634/locations/global/workloadIdentityPools/vqc-ledger-audit/providers/github-main');
    assert.doesNotThrow(()=>verifyRemoteAuditExternalAccountP7G1036(wif()));
    for(const altered of [
      {...wif(),type:'service_account'},
      {...wif(),audience:'//iam.googleapis.com/projects/OTHER/providers/github'},
      {...wif(),service_account_impersonation_url:
        wif().service_account_impersonation_url.replace(
          'vqc-vertex-ledger-auditor','vqc-s2-firestore')},
      {...wif(),private_key:'FAKE_KEY'},
      {...wif(),token_url:'https://evil.example/token'},
      {...wif(),quota_project_id:'analise-de-videos-vqc'},
      {...wif(),credential_source:{url:'file:///tmp/oidc.jwt',
        format:{type:'json',subject_token_field_name:'value'}}},
      {...wif(),credential_source:{...wif().credential_source,file:'/secret'}},
      {...wif(),credential_source:{...wif().credential_source,
        format:{type:'text'}}}
    ])assert.throws(()=>verifyRemoteAuditExternalAccountP7G1036(altered),
      /VQC_REMOTE_AUDIT_/);
  });
  it('workflow keeps PR checks cloud-free, live OIDC manual-only and externally gated',()=>{
    const wf=readFileSync(new URL(
      '../.github/workflows/vqc-vertex-ledger-audit.yml',import.meta.url),'utf8').replace(/\r\n/g,'\n');
    const parts=wf.split('\n  live-audit:\n');
    assert.equal(parts.length,2);
    assert.doesNotMatch(parts[0],/id-token: write|google-github-actions\/auth/);
    const live=parts[1];
    for(const pattern of [
      /github\.event_name == 'workflow_dispatch'/,
      /github\.ref == 'refs\/heads\/main'/,
      /github\.ref_protected == true/,
      /vars\.VQC_VERTEX_AUDIT_LIVE_ENABLED == 'APPROVED_READONLY_V1'/,
      /environment: vqc-ledger-readonly/,
      /runs-on: ubuntu-latest/,
      /id-token: write/,
      /google-github-actions\/auth@7c6bc770dae815cd3e89ee6cdf493a5fab2cc093/,
      /workload_identity_provider: projects\/86434161634/,
      /service_account: vqc-vertex-ledger-auditor@/,
      /npm run audit:vertex:wif/,
      /persist-credentials: false/
    ])assert.match(live,pattern);
    assert.doesNotMatch(live,/runs-on: self-hosted|gcloud iam .*add-iam-policy-binding|firebase deploy|gcloud projects add-iam-policy-binding/);
  });
  it('remote CLI outputs aggregates only, forbids Firestore writes and paid calls',()=>{
    const cli=readFileSync(new URL(
      '../tools/staging-vertex-audit/run-vertex-ledger-wif.ts',
      import.meta.url),'utf8');
    assert.match(cli,/verifyRemoteAuditExternalAccountP7G1036/);
    assert.match(cli,/auditVertexReservationsReadOnlyP7G1034/);
    assert.match(cli,/maxPages:10,maxDocsPerPage:25/);
    assert.match(cli,/databaseId:'\(default\)'/);
    assert.doesNotMatch(cli,/\.runTransaction\(|\.create\(|\.update\(|\.set\(|\.delete\(|generateContent\(/);
    assert.doesNotMatch(cli,/console\.log\(.*(raw|receipt|ownerId|private_key)/);
    assert.doesNotMatch(cli,/canSettle:true|canRefund:true|canInvokeVertex:true/);
  });
});
