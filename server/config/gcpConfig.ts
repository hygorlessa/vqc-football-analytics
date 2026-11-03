import { applicationDefault, cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app';
import { Firestore } from '@google-cloud/firestore';
import { Storage } from '@google-cloud/storage';
import { assertVqcServerIsolation, resolveVqcEnvironment, VQC_PRODUCTION, VQC_STAGING } from './environmentIsolation';

export class GCPConfig {
  private static firebaseApp: App | null = null;
  private static firestoreInstance: Firestore | null = null;
  private static storageInstance: Storage | null = null;

  public static getProjectId(): string | undefined {
    assertVqcServerIsolation();
    if (process.env.GCP_PROJECT_ID) return process.env.GCP_PROJECT_ID;
    if (process.env.GOOGLE_CLOUD_PROJECT) return process.env.GOOGLE_CLOUD_PROJECT;
    if (process.env.VITE_FIREBASE_PROJECT_ID) return process.env.VITE_FIREBASE_PROJECT_ID;
    if (process.env.GCP_SERVICE_ACCOUNT_KEY) {
      try {
        const parsed = JSON.parse(process.env.GCP_SERVICE_ACCOUNT_KEY);
        if (parsed.project_id) return parsed.project_id;
      } catch {
        // Ignore parse error here; surfaced in credential loader
      }
    }
    return undefined;
  }

  public static getRegion(): string {
    return process.env.GCP_REGION || process.env.GOOGLE_CLOUD_REGION || 'us-central1';
  }

  public static getVertexLocation(): string {
    return process.env.VERTEX_LOCATION || this.getRegion();
  }

  public static getBucketName(): string | undefined {
    assertVqcServerIsolation();
    return (
      process.env.GCS_BUCKET ||
      process.env.GCS_BUCKET_NAME ||
      process.env.VQC_STORAGE_BUCKET
    );
  }

  public static getDiagnostics() {
    const projectId = this.getProjectId() || null;
    const bucketName = this.getBucketName() || null;
    const region = this.getRegion();
    const vertexLocation = this.getVertexLocation();
    const hasServiceAccountKey = Boolean(process.env.GCP_SERVICE_ACCOUNT_KEY);
    const missingVars: string[] = [];
    if (!projectId) missingVars.push('GCP_PROJECT_ID');
    if (!bucketName) missingVars.push('GCS_BUCKET');
    return {
      isConfigured: missingVars.length === 0,
      missingVars,
      projectId,
      bucketName,
      region,
      vertexLocation,
      hasServiceAccountKey,
      firestoreReady: Boolean(projectId),
      storageReady: Boolean(projectId && bucketName),
      vertexAiReady: Boolean(projectId || process.env.GEMINI_API_KEY)
    };
  }

  public static getPublicFirebaseClientConfig() {
    assertVqcServerIsolation();
    const projectId =
      process.env.VITE_FIREBASE_PROJECT_ID ||
      process.env.FIREBASE_PROJECT_ID ||
      this.getProjectId() ||
      '';
    const apiKey =
      process.env.VITE_FIREBASE_API_KEY ||
      process.env.FIREBASE_API_KEY ||
      '';
    const authDomain =
      process.env.VITE_FIREBASE_AUTH_DOMAIN ||
      process.env.FIREBASE_AUTH_DOMAIN ||
      (projectId ? `${projectId}.firebaseapp.com` : '');
    return {
      apiKey,
      authDomain,
      projectId,
      configured: Boolean(apiKey && projectId)
    };
  }

  public static getServiceAccountCredentials(): Record<string, any> | undefined {
    assertVqcServerIsolation();
    const raw = process.env.GCP_SERVICE_ACCOUNT_KEY;
    if (!raw) return undefined;
    try {
      return JSON.parse(raw);
    } catch (err: any) {
      throw new Error(`Invalid GCP_SERVICE_ACCOUNT_KEY JSON: ${err.message}`);
    }
  }

  public static getFirebaseAdmin(): App {
    assertVqcServerIsolation();
    if (this.firebaseApp) {
      const mode = resolveVqcEnvironment(process.env);
      const wanted = mode === 'staging' ? VQC_STAGING.projectId :
        mode === 'production' ? VQC_PRODUCTION.projectId : undefined;
      if (wanted && this.firebaseApp.options.projectId !== wanted) {
        throw new Error('VQC_S0_ISOLATION: cached Firebase Admin app belongs to another project');
      }
      return this.firebaseApp;
    }

    const projectId = this.getProjectId();
    const creds = this.getServiceAccountCredentials();

    const existingApp = getApps()[0];
    if (existingApp) {
      const mode = resolveVqcEnvironment(process.env);
      const wanted = mode === 'staging' ? VQC_STAGING.projectId :
        mode === 'production' ? VQC_PRODUCTION.projectId : undefined;
      if (wanted && existingApp.options.projectId !== wanted) {
        throw new Error('VQC_S0_ISOLATION: existing Firebase Admin app belongs to another project');
      }
      this.firebaseApp = existingApp;
      return existingApp;
    }

    if (creds) {
      this.firebaseApp = initializeApp({
        credential: cert(creds as ServiceAccount),
        projectId: projectId || creds.project_id
      });
    } else if (projectId) {
      this.firebaseApp = initializeApp({
        credential: applicationDefault(),
        projectId
      });
    } else {
      this.firebaseApp = initializeApp();
    }

    return this.firebaseApp;
  }

  public static getFirestore(): Firestore {
    assertVqcServerIsolation();
    if (this.firestoreInstance) return this.firestoreInstance;

    const projectId = this.getProjectId();
    const creds = this.getServiceAccountCredentials();

    if (creds) {
      this.firestoreInstance = new Firestore({
        projectId: projectId || creds.project_id,
        credentials: {
          client_email: creds.client_email,
          private_key: creds.private_key
        },
        ignoreUndefinedProperties: true
      });
    } else {
      this.firestoreInstance = new Firestore({
        projectId,
        ignoreUndefinedProperties: true
      });
    }

    return this.firestoreInstance;
  }

  public static getStorage(): Storage {
    assertVqcServerIsolation();
    if (this.storageInstance) return this.storageInstance;

    const projectId = this.getProjectId();
    const creds = this.getServiceAccountCredentials();

    if (creds) {
      this.storageInstance = new Storage({
        projectId: projectId || creds.project_id,
        credentials: creds
      });
    } else {
      this.storageInstance = new Storage({
        projectId
      });
    }

    return this.storageInstance;
  }
}
