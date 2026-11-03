#!/usr/bin/env node
'use strict';
// Cloud Build runs this BEFORE Docker build/push/deploy. Offline only; no GCP requests.
const stage={project:'analise-de-videos-vqc-staging',number:'86434161634',
 domain:'analise-de-videos-vqc-staging.firebaseapp.com',
 app:'1:86434161634:web:229c86037422f9e5f50fbb'};
const prod={project:'analise-de-videos-vqc',number:'706973594445',
 domain:'analise-de-videos-vqc.firebaseapp.com',
 app:'1:706973594445:web:c9f2cac3bb3de05a183d04'};
function abort(reason){throw Error('VQC_S0_CLOUDBUILD_REJECTED: '+reason);}
function assertCloudBuildTarget(env){
 const mode=env.VQC_ENVIRONMENT;
 if(!['production','staging'].includes(mode))abort('explicit VQC_ENVIRONMENT required');
 const target=mode==='staging'?stage:prod;
 if(env.GCP_PROJECT_ID!==target.project||env.GCP_PROJECT_NUMBER!==target.number)abort('project id/number mismatch');
 if(env.VITE_FIREBASE_PROJECT_ID!==target.project||
    env.VITE_FIREBASE_AUTH_DOMAIN!==target.domain||
    env.VITE_FIREBASE_APP_ID!==target.app||
    !env.VITE_FIREBASE_API_KEY)abort('Firebase Web build target mismatch or incomplete');
 if(env.GCS_BUCKET!==target.project&&env.GCS_BUCKET!=='vqc-film-'+target.project)abort('bucket mismatch');
 if(!env.PUBLIC_APP_ORIGIN?.startsWith('https://'))abort('HTTPS application origin required');
 if(mode==='staging'&&(env.PUBLIC_APP_ORIGIN.includes(prod.number)||env.PUBLIC_APP_ORIGIN.includes(prod.project+'.')))
   abort('production origin used in staging');
 if(mode==='staging'&&env.VQC_ALLOW_PAID_DEPLOYMENT!=='true')
   abort('Spark staging: paid Cloud Run/GCS deploy not authorized');
 if(mode==='production'&&env.VQC_ALLOW_PRODUCTION_DEPLOYMENT!=='true')
   abort('production deployment requires explicit authorization');
 return true;
}
if(require.main===module){
 try{assertCloudBuildTarget(process.env);console.log('VQC_S0_CLOUDBUILD_ACCEPTED: explicit target verified');}
 catch(err){console.error(err.message);process.exitCode=1;}
}
module.exports={assertCloudBuildTarget};
