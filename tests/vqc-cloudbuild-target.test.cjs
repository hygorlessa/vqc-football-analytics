const test=require('node:test');
const assert=require('node:assert/strict');
const {assertCloudBuildTarget}=require('../scripts/validate-cloudbuild-target.cjs');
const s={
 VQC_ENVIRONMENT:'staging',VQC_ALLOW_PAID_DEPLOYMENT:'true',
 GCP_PROJECT_ID:'analise-de-videos-vqc-staging',GCP_PROJECT_NUMBER:'86434161634',
 VITE_FIREBASE_PROJECT_ID:'analise-de-videos-vqc-staging',
 VITE_FIREBASE_AUTH_DOMAIN:'analise-de-videos-vqc-staging.firebaseapp.com',
 VITE_FIREBASE_APP_ID:'1:86434161634:web:229c86037422f9e5f50fbb',
 VITE_FIREBASE_API_KEY:'synthetic-only',
 GCS_BUCKET:'analise-de-videos-vqc-staging',
 PUBLIC_APP_ORIGIN:'https://vqc-staging.example.test'
};
test('S0 Cloud Build is blocked on Spark by default',()=>{
 assert.throws(()=>assertCloudBuildTarget({...s,VQC_ALLOW_PAID_DEPLOYMENT:'false'}),/not authorized/);
 assert.throws(()=>assertCloudBuildTarget({...s,VQC_ALLOW_PAID_DEPLOYMENT:undefined}),/not authorized/);
});
test('S0 Cloud Build requires explicit environment and project number',()=>{
 assert.throws(()=>assertCloudBuildTarget({...s,VQC_ENVIRONMENT:'unset'}),/explicit/);
 assert.throws(()=>assertCloudBuildTarget({...s,GCP_PROJECT_NUMBER:'706973594445'}),/mismatch/);
 assert.throws(()=>assertCloudBuildTarget({...s,GCP_PROJECT_ID:'analise-de-videos-vqc'}),/mismatch/);
});
test('S0 Cloud Build blocks production bucket/URL and mismatched Firebase Web',()=>{
 assert.throws(()=>assertCloudBuildTarget({...s,GCS_BUCKET:'analise-de-videos-vqc'}),/bucket/);
 assert.throws(()=>assertCloudBuildTarget({...s,PUBLIC_APP_ORIGIN:'https://vqc-app-706973594445.us-central1.run.app'}),/production origin/);
 assert.throws(()=>assertCloudBuildTarget({...s,VITE_FIREBASE_AUTH_DOMAIN:'analise-de-videos-vqc.firebaseapp.com'}),/Firebase Web/);
});
test('S0 Cloud Build requires a separate flag for production',()=>{
 const p={...s,VQC_ENVIRONMENT:'production',GCP_PROJECT_ID:'analise-de-videos-vqc',
 GCP_PROJECT_NUMBER:'706973594445',VITE_FIREBASE_PROJECT_ID:'analise-de-videos-vqc',
 VITE_FIREBASE_AUTH_DOMAIN:'analise-de-videos-vqc.firebaseapp.com',
 VITE_FIREBASE_APP_ID:'1:706973594445:web:c9f2cac3bb3de05a183d04',
 GCS_BUCKET:'analise-de-videos-vqc'};
 assert.throws(()=>assertCloudBuildTarget(p),/production deployment requires explicit authorization/);
 assert.equal(assertCloudBuildTarget({...p,VQC_ALLOW_PRODUCTION_DEPLOYMENT:'true'}),true);
});
test('S0 Cloud Build synthetic staging passes preflight only after deliberate paid opt-in',()=>{
 assert.equal(assertCloudBuildTarget(s),true); // No real deployment or network request.
});
