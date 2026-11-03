/** Gate S0: no I/O; fail closed on mismatched staging cloud identities. */
export const VQC_PRODUCTION = {
  projectId: 'analise-de-videos-vqc',
  projectNumber: '706973594445',
  authDomain: 'analise-de-videos-vqc.firebaseapp.com'
} as const;
export const VQC_STAGING = {
  projectId: 'analise-de-videos-vqc-staging',
  projectNumber: '86434161634',
  authDomain: 'analise-de-videos-vqc-staging.firebaseapp.com',
  appId: '1:86434161634:web:229c86037422f9e5f50fbb'
} as const;

export type EnvironmentVars = Record<string,string|undefined>;
export type WebConfig = {
  apiKey?: string;
  projectId?: string;
  authDomain?: string;
  appId?: string;
  storageBucket?: string;
};
const projectFields = [
  'GCP_PROJECT_ID','GOOGLE_CLOUD_PROJECT','GCLOUD_PROJECT','FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_PROJECT_ID','CLOUDSDK_CORE_PROJECT','GOOGLE_CLOUD_QUOTA_PROJECT'
];
const bucketFields = ['GCS_BUCKET','GCS_BUCKET_NAME','VQC_STORAGE_BUCKET','VITE_FIREBASE_STORAGE_BUCKET'];
const originFields = ['PUBLIC_APP_ORIGIN','CUSTOM_PRODUCTION_ORIGIN','ALLOWED_CORS_ORIGIN'];
const bad = (reason: string): never => { throw new Error('VQC_S0_ISOLATION: ' + reason); };
const has = (v: string|undefined) => Boolean(v?.trim());
const otherProjectOrigin = (s: string) =>
  s.includes(VQC_PRODUCTION.projectNumber) ||
  s.split(/[\s,/:@]+/).some(t => t === VQC_PRODUCTION.projectId || t === VQC_PRODUCTION.authDomain);

export function resolveVqcEnvironment(env: EnvironmentVars): 'staging'|'production'|'legacy' {
  const mode=env.VQC_ENVIRONMENT?.trim().toLowerCase();
  if (mode && mode!=='staging' && mode!=='production') bad('VQC_ENVIRONMENT must be staging or production');
  const stageTarget = projectFields.some(k=>env[k]?.trim()===VQC_STAGING.projectId) ||
    env.GCP_PROJECT_NUMBER?.trim()===VQC_STAGING.projectNumber;
  if(stageTarget && mode!=='staging') bad('VQC_ENVIRONMENT=staging required for staging project');
  return mode === 'staging' ? 'staging' : mode === 'production' ? 'production' : 'legacy';
}

export function assertVqcServerIsolation(env: EnvironmentVars = process.env): void {
  const mode=resolveVqcEnvironment(env);
  if(mode==='legacy') return; // Keep existing explicitly unmarked local/production operation.
  const wanted=mode==='staging'?VQC_STAGING:VQC_PRODUCTION;
  if(env.GCP_PROJECT_ID?.trim()!==wanted.projectId) bad('GCP_PROJECT_ID missing or mismatched');
  if(env.GCP_PROJECT_NUMBER?.trim()!==wanted.projectNumber) bad('GCP_PROJECT_NUMBER missing or mismatched');
  for(const key of projectFields) {
    if(has(env[key]) && env[key]!.trim()!==wanted.projectId) bad(key+' mismatch');
  }
  for(const key of ['VITE_FIREBASE_AUTH_DOMAIN','FIREBASE_AUTH_DOMAIN']) {
    if(has(env[key]) && env[key]!.trim()!==wanted.authDomain) bad(key+' mismatch');
  }
  if(mode==='staging' && has(env.VITE_FIREBASE_APP_ID) &&
     env.VITE_FIREBASE_APP_ID!==VQC_STAGING.appId) bad('VITE_FIREBASE_APP_ID mismatch');
  for(const key of bucketFields){
    const bucket=env[key]?.trim();if(!bucket)continue; // Spark has no GCS.
    if(![wanted.projectId,'vqc-film-'+wanted.projectId,wanted.projectId+'.firebasestorage.app',wanted.projectId+'.appspot.com'].includes(bucket)){
      bad(key+' mismatch');
    }
  }
  if(mode==='staging') {
    for(const key of originFields) if(has(env[key]) && otherProjectOrigin(env[key]!))bad(key+' points to production');
    if(has(env.GOOGLE_APPLICATION_CREDENTIALS))bad('external credentials JSON file not allowed in staging');
  }
  if(has(env.GCP_SERVICE_ACCOUNT_KEY)) {
    let value: {project_id?:string;client_email?:string};
    try{value=JSON.parse(env.GCP_SERVICE_ACCOUNT_KEY!);}catch{bad('invalid service account JSON');}
    if(value!.project_id!==wanted.projectId ||
       !value!.client_email?.endsWith('@'+wanted.projectId+'.iam.gserviceaccount.com')) {
      bad('service account belongs to another project');
    }
  }
}

export function assertVqcWebIsolation(modeHint:string|undefined,config:WebConfig):void {
  const mode=modeHint?.trim().toLowerCase();
  if(mode && mode!=='staging' && mode!=='production')bad('VITE_VQC_ENVIRONMENT invalid');
  if(config.projectId===VQC_STAGING.projectId && mode!=='staging'){
    bad('VITE_VQC_ENVIRONMENT=staging required for Web app');
  }
  if(!mode)return;
  const expected=mode==='staging'?VQC_STAGING:VQC_PRODUCTION;
  if(!config.apiKey?.trim() || config.projectId!==expected.projectId ||
     config.authDomain!==expected.authDomain)bad('Firebase Web identity mismatched or incomplete');
  if(mode==='staging' && config.appId!==VQC_STAGING.appId)bad('Firebase Web appId mismatch');
  if(config.storageBucket && ![
    expected.projectId,expected.projectId+'.firebasestorage.app',
    expected.projectId+'.appspot.com','vqc-film-'+expected.projectId
  ].includes(config.storageBucket))bad('Firebase Web storage bucket mismatch');
}
