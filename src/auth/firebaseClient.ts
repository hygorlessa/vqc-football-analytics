import { initializeApp, FirebaseApp, getApps } from 'firebase/app';
import { getAuth, connectAuthEmulator, Auth } from 'firebase/auth';
import { assertVqcWebIsolation } from '../../server/config/environmentIsolation';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  appId?: string;
}

let firebaseApp: FirebaseApp | null = null;
let firebaseAuth: Auth | null = null;
let configPromise: Promise<Auth | null> | null = null;
let missingConfigVars: string[] = [];

export function getMissingFirebaseVars(): string[] {
  return missingConfigVars;
}

export async function initFirebaseAuth(): Promise<Auth | null> {
  if (firebaseAuth) return firebaseAuth;
  if (configPromise) return configPromise;

  configPromise = (async () => {
    let config: Partial<FirebaseWebConfig> = {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
      appId: import.meta.env.VITE_FIREBASE_APP_ID
    };

    if (!config.apiKey || !config.projectId) {
      try {
        const res = await fetch('/api/public/firebase-config');
        if (res.ok) {
          const remote = await res.json();
          config = {
            apiKey: config.apiKey || remote.apiKey,
            authDomain: config.authDomain || remote.authDomain,
            projectId: config.projectId || remote.projectId,
            storageBucket: config.storageBucket || remote.storageBucket,
            appId: config.appId || remote.appId
          };
        }
      } catch {
        // Ignore network error during bootstrap
      }
    }

    const missing: string[] = [];
    if (!config.apiKey) missing.push('VITE_FIREBASE_API_KEY');
    if (!config.projectId) missing.push('VITE_FIREBASE_PROJECT_ID');

    missingConfigVars = missing;
    if (missing.length > 0) {
      return null;
    }

    const finalConfig: FirebaseWebConfig = {
      apiKey: config.apiKey!,
      authDomain: config.authDomain || `${config.projectId}.firebaseapp.com`,
      projectId: config.projectId!,
      storageBucket: config.storageBucket,
      appId: config.appId
    };

    assertVqcWebIsolation(import.meta.env.VITE_VQC_ENVIRONMENT, finalConfig);
    firebaseApp = getApps().length > 0 ? getApps()[0] : initializeApp(finalConfig);
    assertVqcWebIsolation(import.meta.env.VITE_VQC_ENVIRONMENT, firebaseApp.options);
    firebaseAuth = getAuth(firebaseApp);
    // dev only: use the local Auth Emulator when its host is set; production builds never connect.
    const emulatorHost = import.meta.env.DEV ? import.meta.env.VITE_FIREBASE_AUTH_EMULATOR_HOST : undefined;
    if (emulatorHost) connectAuthEmulator(firebaseAuth, `http://${emulatorHost}`, { disableWarnings: true });
    return firebaseAuth;
  })();

  return configPromise;
}

export async function getCurrentIdToken(forceRefresh = false): Promise<string | null> {
  const auth = await initFirebaseAuth();
  if (!auth || !auth.currentUser) return null;
  return auth.currentUser.getIdToken(forceRefresh);
}
