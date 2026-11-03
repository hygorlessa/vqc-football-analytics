import { assertVqcWebIsolation, VQC_STAGING } from '../server/config/environmentIsolation';

const mode = process.env.VITE_VQC_ENVIRONMENT;
const config = {
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  appId: process.env.VITE_FIREBASE_APP_ID,
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET
};
// No staging bundle without an explicit marker and matching credentials.
// Production builds must be explicitly configured if a production marker is used.
assertVqcWebIsolation(mode, config);
if (mode === 'staging') {
  if (config.projectId !== VQC_STAGING.projectId || !config.appId || !config.apiKey) {
    throw new Error('VQC_S0_ISOLATION: staging build missing Firebase identity');
  }
}
console.log('VQC_S0_BUILD_PREFLIGHT: Firebase build target accepted');
