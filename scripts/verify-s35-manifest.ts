import fs from 'node:fs';
import path from 'node:path';
import { validateS35ExecutionManifest } from '../server/staging/stagingPreflightService';
import { computeManifestSha256 } from '../server/staging/stagingAuthorizationService';

const manifestPath = path.resolve(process.cwd(), 'tools/staging-s35/s35-execution-manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

validateS35ExecutionManifest(manifest);
const sha256 = computeManifestSha256(manifest);

console.log('VALIDATED_MANIFEST_SHA256:', sha256);
console.log('RUN_ID:', manifest.runId);
console.log('PROJECT_ID:', manifest.projectId);
console.log('BUCKET:', manifest.bucket);
