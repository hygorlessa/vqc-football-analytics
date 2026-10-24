/**
 * VQC v6.2 — Authoritative Deployment & Infrastructure Configuration
 * Single source of truth for Cloud Run, Cloud Storage, CORS, and synchronous processing limits.
 */

import { assertVqcServerIsolation } from './environmentIsolation';

export interface BucketCorsEntry {
  origin: string[];
  method: string[];
  responseHeader: string[];
  maxAgeSeconds: number;
}

export class DeploymentConfig {
  public static get APP_SERVICE_NAME(): string {
    return process.env.APP_SERVICE_NAME || 'vqc-app';
  }

  public static get GCP_PROJECT_ID(): string {
    assertVqcServerIsolation();
    return (
      process.env.GCP_PROJECT_ID ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      'analise-de-videos-vqc'
    );
  }

  public static get GCP_PROJECT_NUMBER(): string {
    assertVqcServerIsolation();
    return process.env.GCP_PROJECT_NUMBER || '706973594445';
  }

  public static get GCP_REGION(): string {
    return process.env.GCP_REGION || 'us-central1';
  }

  public static get GCS_BUCKET(): string {
    assertVqcServerIsolation();
    return (
      process.env.GCS_BUCKET ||
      process.env.GCS_BUCKET_NAME ||
      process.env.VQC_STORAGE_BUCKET ||
      'analise-de-videos-vqc'
    );
  }

  public static get PUBLIC_APP_ORIGIN(): string {
    assertVqcServerIsolation();
    return (
      process.env.PUBLIC_APP_ORIGIN ||
      `https://${this.APP_SERVICE_NAME}-${this.GCP_PROJECT_NUMBER}.${this.GCP_REGION}.run.app`
    );
  }

  public static get CUSTOM_PRODUCTION_ORIGIN(): string | undefined {
    const val = process.env.CUSTOM_PRODUCTION_ORIGIN?.trim();
    return val && val !== '*' ? val : undefined;
  }

  /**
   * Maximum file size (in bytes) allowed for synchronous in-instance ffmpeg processing on Cloud Run.
   * Default: 300 MiB (314,572,800 bytes). Files exceeding this threshold are marked
   * PROCESSING_REQUIRES_ASYNC_WORKER and dispatched to the durable async media queue.
   */
  public static get MAX_SYNC_PROCESSING_BYTES(): number {
    const envVal = Number(process.env.MAX_SYNC_PROCESSING_BYTES);
    if (!Number.isNaN(envVal) && envVal > 0) {
      return envVal;
    }
    return 300 * 1024 * 1024; // 300 MiB
  }

  /**
   * Maximum source clip duration (in seconds) allowed for synchronous processing.
   * Default: 180 seconds (3 minutes). Clips exceeding this threshold require async worker queueing.
   */
  public static get MAX_SYNC_DURATION_SECONDS(): number {
    const envVal = Number(process.env.MAX_SYNC_DURATION_SECONDS);
    if (!Number.isNaN(envVal) && envVal > 0) {
      return envVal;
    }
    return 180;
  }

  /**
   * Explicit Cloud Run resource & scaling contract for the unified Milestone 1 service.
   */
  public static get CLOUD_RUN_SPEC() {
    assertVqcServerIsolation();
    return {
      serviceName: this.APP_SERVICE_NAME,
      region: this.GCP_REGION,
      cpu: '2',
      memory: '2Gi',
      concurrency: 1,
      timeoutSeconds: 900,
      minInstances: 0,
      maxInstances: 5,
      runtimeServiceAccount: `vqc-runtime-sa@${this.GCP_PROJECT_ID}.iam.gserviceaccount.com`,
      vertexAiServiceAgent: `service-${this.GCP_PROJECT_NUMBER}@gcp-sa-aiplatform.iam.gserviceaccount.com`
    };
  }

  /**
   * Computes the authoritative list of allowed CORS origins for direct browser-to-GCS resumable uploads
   * and signed URL playback. Never includes wildcard '*'.
   */
  public static getAllowedCorsOrigins(extraOrigins: string[] = []): string[] {
    const origins = new Set<string>();

    // 1. Active Cloud Run production origin
    origins.add(this.PUBLIC_APP_ORIGIN);

    // 2. Configured custom domain / explicit env origins
    if (this.CUSTOM_PRODUCTION_ORIGIN) {
      origins.add(this.CUSTOM_PRODUCTION_ORIGIN);
    }

    const envAllowed = process.env.ALLOWED_CORS_ORIGIN;
    if (envAllowed) {
      for (const part of envAllowed.split(',')) {
        const trimmed = part.trim();
        if (trimmed && trimmed !== '*') {
          origins.add(trimmed);
        }
      }
    }

    // 3. Extra explicitly passed origins
    for (const extra of extraOrigins) {
      const trimmed = extra.trim();
      if (trimmed && trimmed !== '*') {
        origins.add(trimmed);
      }
    }

    // 4. Local development origins
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
    origins.add('http://localhost:5173');

    return Array.from(origins);
  }

  /**
   * Builds the canonical GCS bucket CORS configuration.
   * - Excludes 'OPTIONS' from method list (handled automatically by GCS preflight)
   * - Never uses '*' for origins
   * - Includes exact headers required by resumable PUT chunks, 308 resume queries, and range playback
   */
  public static buildBucketCorsConfiguration(extraOrigins: string[] = []): BucketCorsEntry[] {
    return [
      {
        origin: this.getAllowedCorsOrigins(extraOrigins),
        method: ['GET', 'HEAD', 'POST', 'PUT', 'DELETE'],
        responseHeader: [
          'Content-Type',
          'Content-Length',
          'Content-Range',
          'Content-Disposition',
          'Range',
          'Origin',
          'Authorization',
          'Location',
          'ETag',
          'x-goog-resumable',
          'x-goog-meta-*'
        ],
        maxAgeSeconds: 3600
      }
    ];
  }
}
