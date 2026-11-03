import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {
  VQC_STAGING,
  resolveVqcEnvironment,
  assertVqcServerIsolation,
  assertVqcWebIsolation
} from '../server/config/environmentIsolation';

const dockerfile=readFileSync(new URL('../Dockerfile',import.meta.url),'utf8');
const fullCi=readFileSync(new URL('../.github/workflows/vqc-verify.yml',import.meta.url),'utf8');

test('P0.6 bounded Docker smoke cannot inherit staging-only Firebase frontend build arguments',()=>{
  const args=[
    'VITE_VQC_ENVIRONMENT','VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN','VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_STORAGE_BUCKET','VITE_FIREBASE_APP_ID'
  ];
  const testStart=dockerfile.indexOf('    && env -u VITE_VQC_ENVIRONMENT');
  const testEnd=dockerfile.indexOf('timeout 180s ./node_modules/.bin/tsx --test --test-concurrency=1',testStart);
  assert.ok(testStart>0 && testEnd>testStart,'must scope -u to test subprocess');
  const testCommand=dockerfile.slice(testStart,testEnd);
  for(const key of args){
    assert.match(testCommand,new RegExp('(?:^|\\s)-u '+key+'(?:\\s|$)'),key+' missing');
  }
  const stagingValidation=dockerfile.indexOf('scripts/validate-staging-build.ts');
  const lint=dockerfile.indexOf('npm run lint',stagingValidation);
  const stagingBuild=dockerfile.indexOf('npm run build',testEnd);
  assert.doesNotMatch(dockerfile,/&&\s+npm test\b/,'full npm test belongs to approved CI, not image build');
  for(const filename of [
    'tests/vqc-staging-isolation.test.ts',
    'tests/vqc-cloudbuild-target.test.cjs',
    'tests/vqc-p0-private-media-error-redaction.test.ts',
    'tests/vqc-p0-auth-query-error-sanitization.test.ts',
    'tests/vqc-p06-staging-build-only.test.ts',
    'tests/vqc-p06-docker-staging-unit-env.test.ts'
  ]) assert.ok(dockerfile.includes(filename),filename+' missing from fail-closed smoke');
  assert.match(dockerfile,/timeout 180s .*tsx --test --test-concurrency=1/);
  assert.ok(stagingValidation<lint && lint<testStart && testEnd<stagingBuild,
    'validate configured staging target, run bounded offline smoke, then compile actual staging target');
  assert.match(dockerfile,/ENV VITE_FIREBASE_PROJECT_ID=\$\{VITE_FIREBASE_PROJECT_ID\}/);
  assert.match(dockerfile,/ENV VITE_VQC_ENVIRONMENT=\$\{VITE_VQC_ENVIRONMENT\}/);
  assert.doesNotMatch(dockerfile,/VQC_ENVIRONMENT=legacy|VQC_ENVIRONMENT=production/);
});
test('P0.6 full CI remains mandatory and reproduces the exact bounded Docker security suite',()=>{
  assert.match(fullCi,/^\s+- run: npm test$/m,'the full Node unit suite must remain in CI');
  assert.match(fullCi,/name: P0\.6 emulate bounded Docker security gate/);
  assert.match(fullCi,/VITE_VQC_ENVIRONMENT: staging/);
  assert.match(fullCi,/VITE_FIREBASE_PROJECT_ID: analise-de-videos-vqc-staging/);
  assert.match(fullCi,/scripts\/validate-staging-build\.ts/);
  assert.match(fullCi,/timeout 180s .*tsx --test --test-concurrency=1/);
  assert.match(fullCi,/python -m unittest discover/);
  assert.match(fullCi,/Test real offline annotation interfaces in Chromium/);
  for(const filename of [
    'tests/vqc-staging-isolation.test.ts',
    'tests/vqc-cloudbuild-target.test.cjs',
    'tests/vqc-p0-private-media-error-redaction.test.ts',
    'tests/vqc-p0-auth-query-error-sanitization.test.ts',
    'tests/vqc-p06-staging-build-only.test.ts',
    'tests/vqc-p06-docker-staging-unit-env.test.ts'
  ]) {
    assert.ok(fullCi.includes(filename) && dockerfile.includes(filename),
      'CI/image critical smoke parity missing '+filename);
  }
});
test('P0.6 reproduction: a bare staging Web project breaks the server isolation gate, clean unit environment does not',()=>{
  const inherited={
    VITE_FIREBASE_PROJECT_ID:VQC_STAGING.projectId,
    VITE_VQC_ENVIRONMENT:'staging',
    VITE_FIREBASE_APP_ID:VQC_STAGING.appId,
    VITE_FIREBASE_AUTH_DOMAIN:VQC_STAGING.authDomain
  };
  assert.throws(()=>resolveVqcEnvironment(inherited),
    /VQC_ENVIRONMENT=staging required/);
  const testEnvironment={...inherited};
  for(const key of [
    'VITE_VQC_ENVIRONMENT','VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_APP_ID','VITE_FIREBASE_AUTH_DOMAIN'
  ])delete (testEnvironment as Record<string,string>)[key];
  assert.equal(resolveVqcEnvironment(testEnvironment),'legacy');
  assert.doesNotThrow(()=>assertVqcServerIsolation(testEnvironment));
  const isolated={
    ...inherited,
    VQC_ENVIRONMENT:'staging',
    GCP_PROJECT_ID:VQC_STAGING.projectId,
    GCP_PROJECT_NUMBER:VQC_STAGING.projectNumber
  };
  assert.doesNotThrow(()=>assertVqcServerIsolation(isolated));
  assert.doesNotThrow(()=>assertVqcWebIsolation('staging',{
    apiKey:'NON_SECRET_FAKE_KEY_FOR_TESTS',
    authDomain:VQC_STAGING.authDomain,
    projectId:VQC_STAGING.projectId,
    appId:VQC_STAGING.appId,
    storageBucket:VQC_STAGING.projectId+'.firebasestorage.app'
  }));
  assert.throws(()=>assertVqcServerIsolation({
    ...isolated,GCP_PROJECT_ID:'analise-de-videos-vqc'
  }),/VQC_S0_ISOLATION/);
});
