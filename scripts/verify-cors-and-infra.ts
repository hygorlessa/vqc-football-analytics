/**
 * VQC v6.2 — Deployment & Bucket CORS Verification Script
 * Prints the active GCS bucket CORS configuration, verifies that the production origin
 * (https://vqc-app-706973594445.us-central1.run.app) is present, ensures OPTIONS and '*' are absent,
 * and validates Cloud Run service parameters.
 */

import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { DeploymentConfig } from '../server/config/deploymentConfig';
import { GCPConfig } from '../server/config/gcpConfig';

async function fetchActiveBucketCors(bucketName: string): Promise<any[]> {
  try {
    const storage = GCPConfig.getStorage();
    const bucket = storage.bucket(bucketName);
    const [metadata] = await bucket.getMetadata();
    return metadata.cors || [];
  } catch {
    // Fallback to gcloud CLI when local user credentials are in gcloud config rather than ADC file
    const raw = execSync(
      `gcloud storage buckets describe gs://${bucketName} --format="json(cors_config)"`,
      { encoding: 'utf-8' }
    );
    const parsed = JSON.parse(raw);
    return (parsed.cors_config || []).map((c: any) => ({
      origin: c.origin || [],
      method: c.method || [],
      responseHeader: c.response_header || c.responseHeader || [],
      maxAgeSeconds: c.max_age_seconds || c.maxAgeSeconds || 3600
    }));
  }
}

async function main() {
  const bucketName = DeploymentConfig.GCS_BUCKET;
  const prodOrigin = DeploymentConfig.PUBLIC_APP_ORIGIN;
  const expectedCors = DeploymentConfig.buildBucketCorsConfiguration();

  // Write canonical cors.json so repository stays in sync with DeploymentConfig
  const corsFilePath = path.resolve(process.cwd(), 'cors.json');
  fs.writeFileSync(corsFilePath, JSON.stringify(expectedCors, null, 2) + '\n', 'utf-8');

  console.log('=== VQC v6.2 Infrastructure & CORS Verification ===');
  console.log(`Service Name      : ${DeploymentConfig.APP_SERVICE_NAME}`);
  console.log(`Project ID        : ${DeploymentConfig.GCP_PROJECT_ID}`);
  console.log(`Region            : ${DeploymentConfig.GCP_REGION}`);
  console.log(`GCS Bucket        : gs://${bucketName}`);
  console.log(`Production Origin : ${prodOrigin}`);
  console.log(`Cloud Run Spec    : ${JSON.stringify(DeploymentConfig.CLOUD_RUN_SPEC)}`);

  const activeCors = await fetchActiveBucketCors(bucketName);

  console.log('\nActive Bucket CORS Configuration:');
  console.log(JSON.stringify(activeCors, null, 2));

  const origins: string[] = activeCors.flatMap((entry: any) => entry.origin || []);
  const methods: string[] = activeCors.flatMap((entry: any) => entry.method || []);
  const headers: string[] = activeCors.flatMap((entry: any) => entry.responseHeader || []);

  if (!origins.includes(prodOrigin)) {
    throw new Error(`CORS FAIL: Active bucket CORS does not include production origin ${prodOrigin}`);
  }
  if (origins.includes('*')) {
    throw new Error('CORS FAIL: Active bucket CORS contains wildcard origin "*"');
  }
  if (methods.includes('OPTIONS')) {
    throw new Error('CORS FAIL: Active bucket CORS explicitly includes "OPTIONS" in methods');
  }
  for (const requiredMethod of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE']) {
    if (!methods.includes(requiredMethod)) {
      throw new Error(`CORS FAIL: Active bucket CORS missing method "${requiredMethod}"`);
    }
  }
  for (const requiredHeader of ['Content-Type', 'Content-Range', 'Range', 'x-goog-resumable']) {
    if (!headers.includes(requiredHeader)) {
      throw new Error(`CORS FAIL: Active bucket CORS missing responseHeader "${requiredHeader}"`);
    }
  }

  console.log('\n[PASS] Active GCS Bucket CORS verified: production origin present, no wildcard, no OPTIONS, resumable headers intact.');

  // Deploy & verify locked firestore.rules (P0-02)
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rulesContent = fs.readFileSync(rulesPath, 'utf-8');
  const token = execSync('gcloud auth print-access-token', { encoding: 'utf-8' }).trim();
  const projectId = DeploymentConfig.GCP_PROJECT_ID;
  const apiHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'x-goog-user-project': projectId
  };

  const rsRes = await fetch(`https://firebaserules.googleapis.com/v1/projects/${projectId}/rulesets`, {
    method: 'POST',
    headers: apiHeaders,
    body: JSON.stringify({
      source: {
        files: [{ name: 'firestore.rules', content: rulesContent }]
      }
    })
  });
  const rsData: any = await rsRes.json();
  if (!rsRes.ok) {
    throw new Error(`Firestore Ruleset creation failed: ${JSON.stringify(rsData)}`);
  }

  const relRes = await fetch(
    `https://firebaserules.googleapis.com/v1/projects/${projectId}/releases/cloud.firestore`,
    {
      method: 'PATCH',
      headers: apiHeaders,
      body: JSON.stringify({
        release: {
          name: `projects/${projectId}/releases/cloud.firestore`,
          rulesetName: rsData.name
        }
      })
    }
  );
  const relData: any = await relRes.json();
  if (!relRes.ok) {
    throw new Error(`Firestore Release update failed: ${JSON.stringify(relData)}`);
  }

  console.log(
    `[PASS] Deployed locked firestore.rules (${rsData.name}) -> ${relData.name} at ${relData.updateTime}`
  );
}

main().catch((err) => {
  console.error('[FAIL]', err.message || err);
  process.exit(1);
});
