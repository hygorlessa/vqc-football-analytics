'use strict';
/**
 * P0.6 staging *build-only* admission. NO network and NO Docker operations.
 * Cloud Build invokes this before any billable image construction.
 * NEVER reuse scripts/validate-cloudbuild-target.cjs for this operation:
 * that older deploy preflight assumes a public Cloud Run deployment.
 */
const STAGE='analise-de-videos-vqc-staging';
const PROD='analise-de-videos-vqc';
const STAGE_NUMBER='86434161634';
const STAGE_AUTH_DOMAIN=STAGE+'.firebaseapp.com';
const STAGE_APP_ID='1:86434161634:web:229c86037422f9e5f50fbb';
const CONSENT='I_AUTHORIZE_ONE_STAGING_IMAGE_BUILD_WITH_COST';

function assertStagingBuildOnly(env){
  const fail=(code)=>{throw Error('VQC_P06_BUILD_ONLY_REJECTED: '+code);};
  if(env.VQC_ENVIRONMENT!=='staging' ||
     env.GCP_PROJECT_ID!==STAGE ||
     env.GCP_PROJECT_NUMBER!==STAGE_NUMBER)
    fail('STAGING_PROJECT_OR_NUMBER_MISMATCH');
  if(env.VQC_BUILD_SOURCE_SHA===undefined ||
     !/^[0-9a-f]{40}$/.test(env.VQC_BUILD_SOURCE_SHA) ||
     /^0{40}$/.test(env.VQC_BUILD_SOURCE_SHA))
    fail('PINNED_SOURCE_SHA40_REQUIRED');
  if(env.VQC_ALLOW_PAID_BUILD!==CONSENT)
    fail('EXPLICIT_BUILD_COST_CONSENT_REQUIRED');
  if(env.VITE_FIREBASE_PROJECT_ID!==STAGE ||
     env.VITE_FIREBASE_AUTH_DOMAIN!==STAGE_AUTH_DOMAIN ||
     env.VITE_FIREBASE_APP_ID!==STAGE_APP_ID ||
     !env.VITE_FIREBASE_API_KEY?.trim())
    fail('STAGING_WEB_IDENTITY_INCOMPLETE');
  if(env.VITE_FIREBASE_STORAGE_BUCKET!==STAGE+'.firebasestorage.app')
    fail('STAGING_STORAGE_BUCKET_MISMATCH');
  for(const key of [
    'GOOGLE_APPLICATION_CREDENTIALS','GCP_SERVICE_ACCOUNT_KEY',
    'VQC_VERTEX_PAID_ADMISSION','VQC_VERTEX_ALLOW_MULTIPLE_HELD_RESERVATIONS',
    'VQC_ALLOW_PRODUCTION_DEPLOYMENT','VQC_ALLOW_PAID_DEPLOYMENT'
  ])if(env[key])fail('UNEXPECTED_CREDENTIAL_OR_PAID_RUNTIME_FLAG');
  for(const key of ['GOOGLE_CLOUD_PROJECT','GCLOUD_PROJECT',
    'CLOUDSDK_CORE_PROJECT','GOOGLE_CLOUD_QUOTA_PROJECT'])
    if(env[key]&&env[key]!==STAGE)fail('CONFLICTING_'+key);
  if(env.PUBLIC_APP_ORIGIN?.includes(PROD))
    fail('PRODUCTION_ORIGIN_FORBIDDEN');
  return true;
}
if(require.main===module){
  try {
    assertStagingBuildOnly(process.env);
    console.log('VQC_P06_STAGING_BUILD_ONLY_PREFLIGHT_PASS: paid build authorized; no deploy or Vertex admission');
  }catch(e){
    // No user-supplied keys, account or credential contents are displayed.
    console.error(e.message);
    process.exitCode=1;
  }
}
module.exports={assertStagingBuildOnly,CONSENT};
