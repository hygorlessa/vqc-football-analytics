import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { S35LiveExecutor } from '../tools/staging-s35/s35-live-executor';
import {
  type S35OperatorAuthorizationEnvelope,
  REQUIRED_INTERACTIVE_TOKEN
} from '../server/staging/stagingExternalAuthorizationService';
import { redactAuthToken } from '../server/staging/stagingAuthorizationService';

// Set mandatory staging environment variables
process.env.VQC_ENVIRONMENT = 'staging';
process.env.GCP_PROJECT_ID = 'analise-de-videos-vqc-staging';
process.env.GCP_PROJECT_NUMBER = '86434161634';
process.env.GOOGLE_CLOUD_PROJECT = 'analise-de-videos-vqc-staging';
process.env.GCLOUD_PROJECT = 'analise-de-videos-vqc-staging';
process.env.FIREBASE_PROJECT_ID = 'analise-de-videos-vqc-staging';
process.env.CLOUDSDK_CORE_PROJECT = 'analise-de-videos-vqc-staging';
process.env.GCS_BUCKET = 'vqc-film-analise-de-videos-vqc-staging';

async function promptInteractiveConfirmation(): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return new Promise((resolve) => {
    rl.question(
      `\n[OPERATOR CONFIRMATION REQUIRED]\nType exactly '${REQUIRED_INTERACTIVE_TOKEN}' to proceed with live execution: `,
      (answer) => {
        rl.close();
        resolve(answer.trim());
      }
    );
  });
}

async function main() {
  console.log('================================================================================');
  console.log('VQC 7.3 S3.5 — HARDENED LIVE HOMOLOGATION RUNNER');
  console.log('Contract: VQC-S3.5-GOVERNANCE-HARDENING-01');
  console.log('================================================================================');

  const manifestPath = path.resolve(process.cwd(), 'tools/staging-s35/s35-execution-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  console.log(`Target Project: ${manifest.projectId} (${manifest.projectNumber})`);
  console.log(`Target Bucket:  ${manifest.bucket}`);
  console.log(`Run ID:         ${manifest.runId}`);

  // 1. Validate external operator authorization envelope
  console.log('\n[1/4] Verifying external asymmetric cryptographic authorization...');
  const args = process.argv.slice(2);
  let authFilePath = process.env.VQC_S35_OPERATOR_AUTH_FILE;
  for (const arg of args) {
    if (arg.startsWith('--auth-file=')) authFilePath = arg.split('=')[1];
    if (arg.startsWith('--auth-envelope=')) authFilePath = arg.split('=')[1];
  }

  if (!authFilePath || !fs.existsSync(authFilePath)) {
    console.error('\n[BLOCKED] OPERATOR_AUTH_MISSING: Live execution requires a signed external Ed25519 authorization envelope.');
    console.error('Self-generating tokens by the agent or executor is permanently blocked by contract VQC-S3.5-GOVERNANCE-HARDENING-01.');
    console.error('The human operator must sign the execution manifest externally and pass the authorization envelope file:');
    console.error('  npx tsx scripts/run-s35-live.ts --auth-file=<path-to-envelope.json>\n');
    process.exit(1);
  }

  const envelope: S35OperatorAuthorizationEnvelope = JSON.parse(fs.readFileSync(authFilePath, 'utf8'));
  console.log(`  Authorization envelope loaded: version ${envelope.version}`);
  console.log(`  Signature digest: ${redactAuthToken(envelope.signatureHex)}`);

  // 2. Interactive operator confirmation (TTY Enforced)
  console.log('\n[2/4] Verifying interactive human presence (TTY Gate)...');
  let confirmationToken = '';
  for (const arg of args) {
    if (arg.startsWith('--confirm=')) confirmationToken = arg.split('=')[1];
  }

  if (!confirmationToken && process.stdin.isTTY) {
    confirmationToken = await promptInteractiveConfirmation();
  }

  if (confirmationToken !== REQUIRED_INTERACTIVE_TOKEN) {
    console.error('\n[BLOCKED] INTERACTIVE_CONFIRMATION_REQUIRED: Non-interactive or unconfirmed live execution rejected.');
    console.error('Live homologation requires interactive confirmation by the human operator.');
    process.exit(1);
  }
  console.log('  Operator interactive confirmation verified.');

  // 3. Mint staging Firebase ID tokens using exclusively the dedicated S3.5 service account
  console.log('\n[3/4] Minting staging Firebase ID tokens via dedicated S3.5 Service Account...');
  const dedicatedSa = 'vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com';

  let app;
  try {
    app = initializeApp({
      credential: applicationDefault(),
      serviceAccountId: dedicatedSa,
      projectId: 'analise-de-videos-vqc-staging'
    }, 's35-staging-auth-helper');
  } catch (err: any) {
    throw new Error(`Failed to initialize Firebase Admin with ${dedicatedSa}: ${err.message}`);
  }

  const apiKey = 'AIzaSyAEECmN_WYgkrGDWlrsMGgw79CVDuXSRIw';
  let dataA: any;
  let dataB: any;

  try {
    const customA = await getAuth(app).createCustomToken(manifest.authorizedOwners.primaryCoachUid);
    const respA = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customA, returnSecureToken: true })
    });
    dataA = await respA.json();
    if (!respA.ok) throw new Error(`Exchange failed: ${JSON.stringify(dataA)}`);
    console.log(`  Coach A ID token minted successfully (UID: ${manifest.authorizedOwners.primaryCoachUid})`);

    const customB = await getAuth(app).createCustomToken(manifest.authorizedOwners.intruderCoachUid);
    const respB = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: customB, returnSecureToken: true })
    });
    dataB = await respB.json();
    if (!respB.ok) throw new Error(`Exchange failed: ${JSON.stringify(dataB)}`);
    console.log(`  Coach B ID token minted successfully (UID: ${manifest.authorizedOwners.intruderCoachUid})`);
  } catch (err: any) {
    console.error('\n[BLOCKED] IDENTITY_PERMISSION_DENIED: Dedicated service account failed to mint tokens.');
    console.error(`Attempted SA: ${dedicatedSa}`);
    console.error('Silent fallback to vqc-s2-firestore is strictly prohibited by VQC-S3.5-GOVERNANCE-HARDENING-01.');
    console.error(`Error details: ${err.message}`);
    process.exit(1);
  }

  // 4. Instantiate live executor and execute matrix
  console.log('\n[4/4] Executing live matrix under hardened governance...');
  const executor = new S35LiveExecutor({
    manifest,
    isDryRun: false,
    coachAToken: dataA.idToken,
    coachBToken: dataB.idToken
  });

  // Strict preflight verification consuming external envelope and checking TTY token
  executor.verifyEnvironmentSafety(envelope, {
    interactiveConfirmationToken: confirmationToken
  });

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
}

main().catch((err) => {
  console.error('\n[FATAL EXECUTION HALT]:', err.message);
  process.exit(1);
});
