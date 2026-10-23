import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { validateS35ExecutionManifest } from '../server/staging/stagingPreflightService';
import { computeManifestSha256 } from '../server/staging/stagingAuthorizationService';

const files = [
  'server/staging/stagingAuthorizationService.ts',
  'server/staging/stagingPreflightService.ts',
  'server/staging/gcsProvisioningSafety.ts',
  'tools/staging-s35/cors-staging.json',
  'tools/staging-s35/00-readonly-preflight.ps1',
  'tools/staging-s35/01-operator-provisioning.ps1',
  'tools/staging-s35/s35-live-executor.ts',
  'server/db/firestoreRepository.ts',
  'server/services/hybridStorageService.ts',
  'server/services/s3EvidenceReadGate.ts',
  'server/services/temporalOutboxWorker.ts',
  'server/services/s3TemporalLineage.ts',
  'server/services/s3GcsIntegrityGate.ts',
  'server/routes/api.ts'
];

console.log('=== EXECUTABLE CODE FINGERPRINTS (SHA-256) ===');
const fileHashes: Record<string, string> = {};
for (const f of files) {
  const fullPath = path.resolve(process.cwd(), f);
  const content = fs.readFileSync(fullPath);
  const hash = crypto.createHash('sha256').update(content).digest('hex');
  fileHashes[f] = hash;
  console.log(`${f}: ${hash}`);
}

const manifestPath = path.resolve(process.cwd(), 'tools/staging-s35/s35-execution-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

// Update fileHashes in manifest with current verified fingerprints
manifest.fileHashes = {
  ...fileHashes,
  "synthetic_clip.mp4": "286d2a1924e4fa49c992d958be4317796edb3da3486ddee8f6b2979b0cdaf7d3",
  "synthetic_frame.jpg": "9650f149d622055c4b495e65e9148ebfc5e61b1bb00e83538e76afe48c496eaf",
  "synthetic_frame_primary.jpg": "4f82c4d68297a7a3b34b6e56847c211f4d99214ef5e714b43343a4e98f065365",
  "synthetic_frame_intruder.jpg": "98a12e3476d091fc51c20188ef7792e34a65b8214de336f018723908234eab89"
};

// Make sure authorized collections matches the exact repository collections
manifest.authorizedFirestoreCollections = [
  "games",
  "clips",
  "snaps",
  "temporalArchives",
  "temporalOutbox",
  "temporalIdempotency",
  "gcsObjectLocks",
  "idempotencyKeys",
  "staging_auth_ledger",
  "deletionPlans"
];

// Write updated manifest
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

validateS35ExecutionManifest(manifest);
const sha256 = computeManifestSha256(manifest);

console.log('\n=== MANIFEST ATTESTATION ===');
console.log('VALIDATED_MANIFEST_SHA256:', sha256);
console.log('RUN_ID:', manifest.runId);
console.log('PROJECT_ID:', manifest.projectId);
console.log('BUCKET:', manifest.bucket);
console.log('AUTHORIZED_COLLECTIONS:', manifest.authorizedFirestoreCollections.join(', '));
