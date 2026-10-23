#!/usr/bin/env tsx
/**
 * VQC 7.3 S3.5 — Dynamic Single-Use Operator Authorization Generator
 * Contract: VQC-S3.5-STORAGE-READINESS-01
 *
 * Generates an ephemeral authorization token bound to the exact execution manifest.
 * Does NOT perform any writes, network calls, or cloud operations.
 *
 * Usage:
 *   npx tsx scripts/generate-s35-staging-token.ts --manifest <path/to/manifest.json> --operator <operator-id> [--ttl-minutes 30]
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  generateS35OperatorAuthorization,
  computeManifestSha256,
  redactAuthToken
} from '../server/staging/stagingAuthorizationService';
import type { VqcS35ExecutionManifest } from '../server/staging/stagingPreflightService';

function parseArgs(): { manifestPath?: string; operatorId?: string; ttlMinutes: number } {
  const args = process.argv.slice(2);
  let manifestPath: string | undefined;
  let operatorId: string | undefined;
  let ttlMinutes = 30;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--manifest' && args[i + 1]) {
      manifestPath = args[++i];
    } else if (args[i] === '--operator' && args[i + 1]) {
      operatorId = args[++i];
    } else if (args[i] === '--ttl-minutes' && args[i + 1]) {
      ttlMinutes = parseInt(args[++i], 10) || 30;
    }
  }

  return { manifestPath, operatorId, ttlMinutes };
}

function main(): void {
  const { manifestPath, operatorId, ttlMinutes } = parseArgs();

  if (!manifestPath || !operatorId) {
    console.error('Usage: npx tsx scripts/generate-s35-staging-token.ts --manifest <manifest.json> --operator <operator-id> [--ttl-minutes 30]');
    process.exit(1);
  }

  const resolved = path.resolve(manifestPath);
  if (!fs.existsSync(resolved)) {
    console.error(`Error: Manifest file not found at ${resolved}`);
    process.exit(1);
  }

  let manifest: VqcS35ExecutionManifest;
  try {
    manifest = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch (err) {
    console.error(`Error: Could not parse JSON manifest: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  const manifestSha256 = computeManifestSha256(manifest);
  const ttlMs = ttlMinutes * 60 * 1000;
  const payload = generateS35OperatorAuthorization({
    manifest,
    operatorId,
    ttlMs
  });

  console.log('\n================================================================================');
  console.log('VQC S3.5 EPHEMERAL OPERATOR AUTHORIZATION TOKEN (SINGLE-USE)');
  console.log('--------------------------------------------------------------------------------');
  console.log(`Operator ID:     ${operatorId}`);
  console.log(`Run ID:          ${manifest.runId}`);
  console.log(`Manifest SHA256: ${manifestSha256}`);
  console.log(`Issued At:       ${payload.issuedAt}`);
  console.log(`Expires At:      ${payload.expiresAt} (${ttlMinutes} min TTL)`);
  console.log(`Token Digest:    ${redactAuthToken(payload.token)}`);
  console.log('--------------------------------------------------------------------------------');
  console.log(`TOKEN:\n${payload.token}`);
  console.log('================================================================================\n');
}

main();
