import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertLoopbackOrigin, assertStagingIdentity, assertStagingToken,
  firestoreVerdict, validUid, isPermissionDenied, isWrongPassword,
  STAGING_PROJECT_ID, STAGING_WEB_APP_ID, STAGING_AUTH_DOMAIN
} from '../tools/staging-s1/contract';

const web={
  projectId:STAGING_PROJECT_ID,appId:STAGING_WEB_APP_ID,authDomain:STAGING_AUTH_DOMAIN
};
test('S1 Web: only dedicated staging web app identity is accepted',()=>{
 assert.doesNotThrow(()=>assertStagingIdentity(web));
 for(const override of [
  {projectId:'analise-de-videos-vqc'},
  {authDomain:'analise-de-videos-vqc.firebaseapp.com'},
  {appId:'1:706973594445:web:prod'},
  {projectId:undefined},{authDomain:''},{appId:''}
 ])assert.throws(()=>assertStagingIdentity({...web,...override}),/S1_PROJECT_DENIED/);
});
test('S1 Web: origin must be local-only and port must be exact',()=>{
 for(const address of [
  'http://127.0.0.1:4177/','http://localhost:4177/'
 ])assert.doesNotThrow(()=>assertLoopbackOrigin(address));
 for(const address of [
  'https://staging.example.com/','http://0.0.0.0:4177/',
  'http://localhost:3000/','https://localhost:4177/',
  'http://localhost:4177@evil.example/','file:///tmp/index.html',
  'https://vqc-app-706973594445.us-central1.run.app'
 ])assert.throws(()=>assertLoopbackOrigin(address),/S1_ORIGIN_DENIED/);
});
test('S1 Web: aud and iss of real token must be the staging project',()=>{
 const claims={aud:STAGING_PROJECT_ID,iss:'https://securetoken.google.com/'+STAGING_PROJECT_ID};
 assert.doesNotThrow(()=>assertStagingToken(claims));
 assert.throws(()=>assertStagingToken({...claims,aud:'analise-de-videos-vqc'}),/S1_TOKEN_DENIED/);
 assert.throws(()=>assertStagingToken({...claims,iss:'https://securetoken.google.com/analise-de-videos-vqc'}),/S1_TOKEN_DENIED/);
 assert.throws(()=>assertStagingToken({}),/S1_TOKEN_DENIED/);
});
test('S1 Web: offline evaluation never mistakes network errors for permission checks',()=>{
 assert.equal(firestoreVerdict('ALLOW','ALLOWED'),'PASS');
 assert.equal(firestoreVerdict('DENY','DENIED'),'PASS');
 assert.equal(firestoreVerdict('ALLOW','DENIED'),'FAIL');
 assert.equal(firestoreVerdict('DENY','ALLOWED'),'FAIL');
 assert.equal(firestoreVerdict('ALLOW','UNAVAILABLE'),'INCONCLUSIVE');
 assert.equal(firestoreVerdict('DENY','UNAVAILABLE'),'INCONCLUSIVE');
 assert.equal(isPermissionDenied({code:'permission-denied'}),true);
 assert.equal(isPermissionDenied({code:'unavailable'}),false);
});
test('S1 Web: only recognized wrong-password codes count as expected rejects',()=>{
 assert.equal(isWrongPassword({code:'auth/invalid-credential'}),true);
 assert.equal(isWrongPassword({code:'auth/wrong-password'}),true);
 assert.equal(isWrongPassword({code:'auth/network-request-failed'}),false);
 assert.equal(isWrongPassword(null),false);
});
test('S1 Web: no arbitrary Firestore path segments from tester UIDs',()=>{
 assert.equal(validUid('coach_a_test'),true);
 assert.equal(validUid('user/A'),false);
 assert.equal(validUid('../user'),false);
 assert.equal(validUid(''),false);
 assert.equal(validUid('x'.repeat(129)),false);
});
