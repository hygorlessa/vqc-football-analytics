import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
const require=createRequire(import.meta.url);
const {assertStagingBuildOnly,CONSENT}=require('../scripts/validate-cloudbuild-buildonly.cjs');
const cfg=readFileSync(new URL('../cloudbuild.staging.build-only.yaml',import.meta.url),'utf8');
const accepted=()=>({
  VQC_ENVIRONMENT:'staging',GCP_PROJECT_ID:'analise-de-videos-vqc-staging',
  GCP_PROJECT_NUMBER:'86434161634',
  VQC_BUILD_SOURCE_SHA:'8390fd7fa1a6823916f33774c3bb692c4690d040',
  VQC_ALLOW_PAID_BUILD:CONSENT,
  VITE_FIREBASE_PROJECT_ID:'analise-de-videos-vqc-staging',
  VITE_FIREBASE_AUTH_DOMAIN:'analise-de-videos-vqc-staging.firebaseapp.com',
  VITE_FIREBASE_APP_ID:'1:86434161634:web:229c86037422f9e5f50fbb',
  VITE_FIREBASE_STORAGE_BUCKET:'analise-de-videos-vqc-staging.firebasestorage.app',
  VITE_FIREBASE_API_KEY:'SYNTHETIC_PUBLIC_TEST_KEY_ONLY'
});
test('P0.6 staging build gate accepts only the exact pinned environment with explicit cost authorization',()=>{
  assert.equal(assertStagingBuildOnly(accepted()),true);
  for(const [key,value] of [
    ['VQC_ENVIRONMENT','production'],
    ['GCP_PROJECT_ID','analise-de-videos-vqc'],
    ['GCP_PROJECT_NUMBER','706973594445'],
    ['VQC_BUILD_SOURCE_SHA','latest'],
    ['VQC_BUILD_SOURCE_SHA','0'.repeat(40)],
    ['VQC_BUILD_SOURCE_SHA','BADBADBAD'],
    ['VQC_ALLOW_PAID_BUILD','true'],
    ['VQC_ALLOW_PAID_BUILD',''],
    ['VITE_FIREBASE_PROJECT_ID','analise-de-videos-vqc'],
    ['VITE_FIREBASE_AUTH_DOMAIN','analise-de-videos-vqc.firebaseapp.com'],
    ['VITE_FIREBASE_APP_ID','1:706973594445:web:unknown'],
    ['VITE_FIREBASE_STORAGE_BUCKET','vqc-film-analise-de-videos-vqc'],
    ['VITE_FIREBASE_STORAGE_BUCKET','vqc-film-analise-de-videos-vqc-staging'],
    ['VITE_FIREBASE_API_KEY',''],
    ['GOOGLE_APPLICATION_CREDENTIALS','C:/secret.json'],
    ['GCP_SERVICE_ACCOUNT_KEY','{"private_key":"test"}'],
    ['VQC_VERTEX_PAID_ADMISSION','AUTHORIZED_STAGING_ONLY'],
    ['VQC_ALLOW_PRODUCTION_DEPLOYMENT','true'],
    ['VQC_ALLOW_PAID_DEPLOYMENT','true'],
    ['CLOUDSDK_CORE_PROJECT','analise-de-videos-vqc']
  ])assert.throws(()=>assertStagingBuildOnly({...accepted(),[key]:value}),
      /VQC_P06_BUILD_ONLY_REJECTED/,key);
});
test('P0.6 standalone Cloud Build config uses dedicated SA, isolated SHA tag, Cloud Logging, and NO deploy',()=>{
  assert.match(cfg,/serviceAccount: 'projects\/analise-de-videos-vqc-staging\/serviceAccounts\/vqc-build-sa@/);
  assert.match(cfg,/logging: CLOUD_LOGGING_ONLY/);
  assert.match(cfg,/substitutionOption: MUST_MATCH/);
  assert.match(cfg,/scripts\/validate-cloudbuild-buildonly\.cjs/);
  assert.match(cfg,/VQC_ALLOW_PAID_BUILD=\$\{_ALLOW_PAID_BUILD\}/);
  assert.match(cfg,/VQC_BUILD_SOURCE_SHA=\$\{_SOURCE_SHA\}/);
  assert.match(cfg,/VITE_FIREBASE_STORAGE_BUCKET=analise-de-videos-vqc-staging\.firebasestorage\.app/);
  assert.doesNotMatch(cfg,/VITE_FIREBASE_STORAGE_BUCKET=vqc-film-analise-de-videos-vqc-staging/);
  assert.match(cfg,/org\.opencontainers\.image\.revision=\$\{_SOURCE_SHA\}/);
  assert.match(cfg,/vqc-staging\/vqc-app:\$\{_SOURCE_SHA\}/);
  assert.match(cfg,/waitFor: \['staging-build-admission'\]/);
  assert.match(cfg,/waitFor: \['docker-build-staging-sha'\]/);
  assert.doesNotMatch(cfg,/cloud-run-source-deploy/);
  assert.doesNotMatch(cfg,/\b(allow-unauthenticated|run deploy|run services update|roles\/run\.admin)\b/i);
  assert.doesNotMatch(cfg,/:latest\b/);
  assert.doesNotMatch(cfg,/gcloud.*(run|deploy)/i);
  assert.doesNotMatch(cfg,/VQC_VERTEX_PAID_ADMISSION=AUTHORIZED_STAGING_ONLY/);
  const actualSteps=cfg.match(/^- id:|^  - id:/gm)||[];
  assert.equal(actualSteps.length,3,'exactly admission, build, push');
});
test('P0.6 CLI admission fails closed before cost; valid command performs zero network operations',()=>{
  const exe=fileURLToPath(new URL('../scripts/validate-cloudbuild-buildonly.cjs',import.meta.url));
  const rejected=spawnSync(process.execPath,[exe],{env:{
    ...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{}),
    ...accepted(),VQC_ALLOW_PAID_BUILD:''
  },encoding:'utf8',timeout:10000});
  assert.equal(rejected.status,1);
  assert.match(rejected.stderr,/EXPLICIT_BUILD_COST_CONSENT_REQUIRED/);
  const approved=spawnSync(process.execPath,[exe],{
    env:{...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{}),...accepted()},encoding:'utf8',timeout:10000
  });
  assert.equal(approved.status,0,approved.stderr);
  assert.match(approved.stdout,/VQC_P06_STAGING_BUILD_ONLY_PREFLIGHT_PASS/);
});
