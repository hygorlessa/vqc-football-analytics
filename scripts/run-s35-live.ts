import fs from 'node:fs';
import path from 'node:path';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { generateS35OperatorAuthorization } from '../server/staging/stagingAuthorizationService';
import { S35LiveExecutor, REQUIRED_LIVE_CONFIRMATION } from '../tools/staging-s35/s35-live-executor';

// Set mandatory staging environment variables
process.env.VQC_ENVIRONMENT = 'staging';
process.env.GCP_PROJECT_ID = 'analise-de-videos-vqc-staging';
process.env.GCP_PROJECT_NUMBER = '86434161634';
process.env.GOOGLE_CLOUD_PROJECT = 'analise-de-videos-vqc-staging';
process.env.GCLOUD_PROJECT = 'analise-de-videos-vqc-staging';
process.env.FIREBASE_PROJECT_ID = 'analise-de-videos-vqc-staging';
process.env.CLOUDSDK_CORE_PROJECT = 'analise-de-videos-vqc-staging';
process.env.GCS_BUCKET = 'vqc-film-analise-de-videos-vqc-staging';

async function main() {
  console.log('================================================================================');
  console.log('VQC 7.3 S3.5 — LIVE HOMOLOGATION RUNNER');
  console.log('================================================================================');

  const manifestPath = path.resolve(process.cwd(), 'tools/staging-s35/s35-execution-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  console.log(`Target Project: ${manifest.projectId} (${manifest.projectNumber})`);
  console.log(`Target Bucket:  ${manifest.bucket}`);
  console.log(`Run ID:         ${manifest.runId}`);

  // 1. Mint genuine Firebase ID tokens for Coach A and Coach B
  console.log('\n[1/4] Minting staging Firebase ID tokens via Firebase Auth...');
  const app = initializeApp({
    credential: applicationDefault(),
    serviceAccountId: 'vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com',
    projectId: 'analise-de-videos-vqc-staging'
  }, 's35-staging-auth-helper');

  const apiKey = 'AIzaSyAEECmN_WYgkrGDWlrsMGgw79CVDuXSRIw';

  // Coach A
  const customA = await getAuth(app).createCustomToken(manifest.authorizedOwners.primaryCoachUid);
  const respA = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: customA, returnSecureToken: true })
  });
  const dataA = await respA.json();
  if (!respA.ok) throw new Error(`Failed to mint Coach A ID token: ${JSON.stringify(dataA)}`);
  console.log(`  Coach A ID token minted successfully (UID: ${manifest.authorizedOwners.primaryCoachUid})`);

  // Coach B
  const customB = await getAuth(app).createCustomToken(manifest.authorizedOwners.intruderCoachUid);
  const respB = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: customB, returnSecureToken: true })
  });
  const dataB = await respB.json();
  if (!respB.ok) throw new Error(`Failed to mint Coach B ID token: ${JSON.stringify(dataB)}`);
  console.log(`  Coach B ID token minted successfully (UID: ${manifest.authorizedOwners.intruderCoachUid})`);

  // 2. Generate single-use authorization token strictly bound to manifest
  console.log('\n[2/4] Generating single-use operator authorization token...');
  const auth = generateS35OperatorAuthorization({
    manifest,
    operatorId: 'OPERATOR_HUMAN'
  });
  console.log(`  Operator token issued: ${auth.token}`);

  // 3. Instantiate live executor with real tokens and live mode
  console.log('\n[3/4] Instantiating live executor and verifying preflight safety...');
  const executor = new S35LiveExecutor({
    manifest,
    isDryRun: false,
    coachAToken: dataA.idToken,
    coachBToken: dataB.idToken
  });

  // Verify preflight and consume token in ledger
  executor.verifyEnvironmentSafety(auth.token);
  console.log('  Preflight verified and operator token atomically consumed in ledger.');

  // 4. Execute 14-scenario matrix live
  console.log('\n[4/4] Executing 14 scenarios live against staging GCP/Firestore/GCS...');
  const report = await executor.executeMatrix();

  console.log('\n================================================================================');
  console.log('FINAL EXECUTION REPORT:');
  console.log(`Mode:            ${report.mode}`);
  console.log(`Verdict:         ${report.verdict}`);
  console.log(`Run ID:          ${report.runId}`);
  console.log(`Manifest SHA256: ${report.manifestSha256}`);
  console.log(`Steps Executed:  ${report.executedSteps.length} / 14`);
  for (const step of report.executedSteps) {
    console.log(`  [Step ${step.step.toString().padStart(2, '0')}] ${step.status} - ${step.name}: ${step.details}`);
  }
  console.log(`Cleanup Confirmed: ${report.cleanupVerified}`);
  if (report.errors.length > 0) {
    console.error('Errors encountered:', report.errors);
    process.exit(1);
  }
  console.log('================================================================================');
}

main().catch(err => {
  console.error('\nFATAL ERROR DURING LIVE EXECUTION:', err);
  process.exit(1);
});
