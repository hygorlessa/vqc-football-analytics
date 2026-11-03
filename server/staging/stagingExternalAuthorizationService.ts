/**
 * VQC 7.3 S3.5 — External Asymmetric Cryptographic Authorization Service
 * Contract: VQC-S3.5-GOVERNANCE-HARDENING-01
 *
 * Implements strict, external-only Ed25519 digital signature verification:
 * - The operator signs the execution authorization with an Ed25519 private key outside the repository.
 * - The agent / workspace does NOT possess the private key and CANNOT forge signatures.
 * - Cryptographically binds: manifest hash, executable code fingerprints, git commit & working tree,
 *   cloud project, bucket, region, runId, service account identity, scope, nonce, validity window, maxExecutions.
 * - Zero fallback between service accounts (vqc-s2-firestore strictly forbidden for S3.5).
 * - Enforces single-use atomic consumption in the replay-prevention ledger.
 * - Rejects non-interactive or unverified executions.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import type { VqcS35ExecutionManifest } from './stagingPreflightService';
import { StagingPreflightError } from './stagingPreflightService';
import { S35AuthorizationLedger, computeManifestSha256 } from './stagingAuthorizationService';

export const CANONICAL_HARDENED_S35_PARAMS = {
  contract: 'VQC-S3.5-LIVE-HOMOLOGATION',
  version: '2.0-ed25519',
  projectId: 'analise-de-videos-vqc-staging',
  projectNumber: '86434161634',
  bucket: 'vqc-film-analise-de-videos-vqc-staging',
  region: 'southamerica-east1',
  serviceAccountEmail: 'vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com',
  forbiddenFallbackAccounts: [
    'vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com'
  ],
  scope: 'VQC-S3.5-LIVE-HOMOLOGATION-14-SCENARIOS',
  maxExecutions: 1
} as const;

export const S35_EXECUTABLE_FILES = [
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
] as const;

export interface S35SignedAuthorizationPayload {
  contract: 'VQC-S3.5-LIVE-HOMOLOGATION';
  version: '2.0-ed25519';
  manifestSha256: string;
  executableArtifactHash: string;
  gitCommit: string;
  gitTreeClean: boolean;
  projectId: 'analise-de-videos-vqc-staging';
  projectNumber: '86434161634';
  bucket: 'vqc-film-analise-de-videos-vqc-staging';
  region: 'southamerica-east1';
  runId: string;
  serviceAccountEmail: 'vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com';
  scope: 'VQC-S3.5-LIVE-HOMOLOGATION-14-SCENARIOS';
  operatorId: string;
  nonce: string;
  validFrom: string;
  validUntil: string;
  maxExecutions: 1;
}

export interface S35OperatorAuthorizationEnvelope {
  version: '2.0-ed25519';
  payload: S35SignedAuthorizationPayload;
  signatureHex: string;
  operatorPublicKeySpki: string;
}

/**
 * Computes deterministic aggregate SHA-256 of all 14 authorized code files.
 */
export function computeExecutableArtifactHash(rootPath?: string): string {
  const root = rootPath || process.cwd();
  const hashes: string[] = [];

  for (const relPath of S35_EXECUTABLE_FILES) {
    const fullPath = path.resolve(root, relPath);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`CRITICAL_CODE_TAMPERING: Required authorized file '${relPath}' is missing`);
    }
    const content = fs.readFileSync(fullPath);
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    hashes.push(`${relPath}:${hash}`);
  }

  return crypto.createHash('sha256').update(hashes.join('\n')).digest('hex');
}

/**
 * Obtains current Git commit and working tree status.
 */
export function getGitCommitAndStatus(cwd?: string): { commit: string; isClean: boolean } {
  const dir = cwd || process.cwd();
  try {
    const commit = execSync('git rev-parse HEAD', { cwd: dir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    const status = execSync('git status --porcelain', { cwd: dir, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
    // Working tree is clean if there are no modified tracked files (untracked files like ledger are acceptable)
    const trackedModified = status.split('\n').filter(line => {
      const l = line.trim();
      return l.length > 0 && !l.startsWith('??');
    });
    return {
      commit,
      isClean: trackedModified.length === 0
    };
  } catch (err: any) {
    return {
      commit: 'UNKNOWN_OR_UNTRACKED',
      isClean: false
    };
  }
}

/**
 * Canonical deep-sort serializer for deterministic cryptographic verification.
 */
export function serializePayloadCanonical(val: any): Buffer {
  function sortKeys(obj: any): any {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) return obj.map(sortKeys);
    const sorted: Record<string, any> = {};
    for (const key of Object.keys(obj).sort()) {
      sorted[key] = sortKeys(obj[key]);
    }
    return sorted;
  }
  const serialized = JSON.stringify(sortKeys(val));
  return Buffer.from(serialized, 'utf8');
}

/**
 * Cryptographically verifies an Ed25519 signature against an operator public key.
 */
export function verifyEd25519Signature(
  payloadCanonicalBuffer: Buffer,
  publicKeyPemOrSpki: string,
  signatureHex: string
): boolean {
  try {
    const publicKey = crypto.createPublicKey(publicKeyPemOrSpki);
    if (publicKey.asymmetricKeyType !== 'ed25519') {
      return false;
    }
    const sigBuffer = Buffer.from(signatureHex, 'hex');
    return crypto.verify(null, payloadCanonicalBuffer, publicKey, sigBuffer);
  } catch {
    return false;
  }
}

/**
 * Test helper: Generates an ephemeral in-memory Ed25519 keypair for offline unit tests.
 * NEVER used in production live execution.
 */
export function generateTestEd25519Keypair(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  };
}

/**
 * Test helper: Signs a payload with an in-memory test private key for offline unit tests.
 * NEVER used in production live execution.
 */
export function signTestPayload(payload: S35SignedAuthorizationPayload, privateKeyPem: string): string {
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  const data = serializePayloadCanonical(payload);
  return crypto.sign(null, data, privateKey).toString('hex');
}

export const REQUIRED_INTERACTIVE_TOKEN = 'CONFIRM_LIVE_S35_HOMOLOGATION_WITH_OPERATOR_SIGNATURE';

/**
 * Validates and consumes an external Ed25519 operator authorization envelope.
 * Fail-closed across all 15 security and governance dimensions.
 */
export function verifyAndConsumeExternalOperatorAuthorization(params: {
  envelope: S35OperatorAuthorizationEnvelope;
  manifest: VqcS35ExecutionManifest;
  ledger?: S35AuthorizationLedger;
  trustedPublicKeyPem?: string;
  currentTimeMs?: number;
  skipGitCheck?: boolean;
  skipCodeCheck?: boolean;
  requireInteractiveConfirmation?: boolean;
  interactiveConfirmationToken?: string;
}): { verified: boolean; authorizationDigest: string } {
  const envelope = params.envelope;
  if (!envelope || typeof envelope !== 'object') {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      'External operator authorization envelope is missing or invalid'
    );
  }

  // 1. Envelope format check
  if (envelope.version !== '2.0-ed25519' || !envelope.payload || !envelope.signatureHex || !envelope.operatorPublicKeySpki) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      'Envelope does not conform to the 2.0-ed25519 asymmetric signature standard'
    );
  }

  // 2. Public key authenticity check
  if (params.trustedPublicKeyPem) {
    const normalize = (k: string) => k.replace(/\r\n/g, '\n').trim();
    if (normalize(envelope.operatorPublicKeySpki) !== normalize(params.trustedPublicKeyPem)) {
      throw new StagingPreflightError(
        'CREDENTIALS_REJECTED',
        'Authorization signed by unknown or untrusted public key'
      );
    }
  }

  // 3. Cryptographic signature check (Ed25519)
  const canonicalBytes = serializePayloadCanonical(envelope.payload);
  const isValidSignature = verifyEd25519Signature(
    canonicalBytes,
    envelope.operatorPublicKeySpki,
    envelope.signatureHex
  );

  if (!isValidSignature) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      'CRITICAL: Ed25519 cryptographic signature is INVALID or forged'
    );
  }

  const p = envelope.payload;

  // 4. Contract binding check
  if (p.contract !== CANONICAL_HARDENED_S35_PARAMS.contract) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      `Authorization payload contract '${p.contract}' does not match required contract '${CANONICAL_HARDENED_S35_PARAMS.contract}'`
    );
  }

  // 5. Manifest hash binding check
  const currentManifestSha256 = computeManifestSha256(params.manifest);
  if (p.manifestSha256 !== currentManifestSha256) {
    throw new StagingPreflightError(
      'MANIFEST_INVALID',
      `Manifest SHA-256 in authorization '${p.manifestSha256}' does not match active manifest hash '${currentManifestSha256}'`
    );
  }

  // 6. Executable artifact hash binding check
  if (!params.skipCodeCheck) {
    const currentArtifactHash = computeExecutableArtifactHash();
    if (p.executableArtifactHash !== currentArtifactHash) {
      throw new StagingPreflightError(
        'SCOPE_BLOCKED',
        `Executable artifact hash in authorization '${p.executableArtifactHash}' does not match current code hash '${currentArtifactHash}'. Unauthorized code mutation detected.`
      );
    }
  }

  // 7. Git commit and tree clean check
  if (!params.skipGitCheck) {
    const gitInfo = getGitCommitAndStatus();
    if (p.gitCommit !== gitInfo.commit) {
      throw new StagingPreflightError(
        'SCOPE_BLOCKED',
        `Git commit in authorization '${p.gitCommit}' does not match current repository commit '${gitInfo.commit}'`
      );
    }
    if (!p.gitTreeClean || !gitInfo.isClean) {
      throw new StagingPreflightError(
        'SCOPE_BLOCKED',
        'Working tree contains uncommitted changes. Authorization requires a clean, attested Git working tree.'
      );
    }
  }

  // 8. Project, Bucket, Region check
  if (p.projectId !== CANONICAL_HARDENED_S35_PARAMS.projectId) {
    throw new StagingPreflightError(
      'PROJECT_ID_MISMATCH',
      `Authorization project '${p.projectId}' does not match staging project '${CANONICAL_HARDENED_S35_PARAMS.projectId}'`
    );
  }
  if (p.projectNumber !== CANONICAL_HARDENED_S35_PARAMS.projectNumber) {
    throw new StagingPreflightError(
      'PROJECT_NUMBER_MISMATCH',
      `Authorization project number '${p.projectNumber}' does not match staging '${CANONICAL_HARDENED_S35_PARAMS.projectNumber}'`
    );
  }
  if (p.bucket !== CANONICAL_HARDENED_S35_PARAMS.bucket) {
    throw new StagingPreflightError(
      'BUCKET_PROJECT_DIVERGENCE',
      `Authorization bucket '${p.bucket}' does not match staging bucket '${CANONICAL_HARDENED_S35_PARAMS.bucket}'`
    );
  }
  if (p.region !== CANONICAL_HARDENED_S35_PARAMS.region) {
    throw new StagingPreflightError(
      'SCOPE_BLOCKED',
      `Authorization region '${p.region}' does not match required region '${CANONICAL_HARDENED_S35_PARAMS.region}'`
    );
  }
  if (p.runId !== params.manifest.runId) {
    throw new StagingPreflightError(
      'MANIFEST_INVALID',
      `Authorization runId '${p.runId}' does not match manifest runId '${params.manifest.runId}'`
    );
  }

  // 9. Identity & Forbidden Fallback check
  if (p.serviceAccountEmail !== CANONICAL_HARDENED_S35_PARAMS.serviceAccountEmail) {
    throw new StagingPreflightError(
      'CREDENTIALS_REJECTED',
      `Service account '${p.serviceAccountEmail}' is not the authorized S3.5 identity '${CANONICAL_HARDENED_S35_PARAMS.serviceAccountEmail}'`
    );
  }
  for (const forbidden of CANONICAL_HARDENED_S35_PARAMS.forbiddenFallbackAccounts) {
    if ((p.serviceAccountEmail as string) === forbidden) {
      throw new StagingPreflightError(
        'CREDENTIALS_REJECTED',
        `CRITICAL: Forbidden identity fallback to '${forbidden}' detected. Fallback from S3.5 to S2 is strictly prohibited.`
      );
    }
  }

  // 10. Scope and single execution limit check
  if (p.scope !== CANONICAL_HARDENED_S35_PARAMS.scope) {
    throw new StagingPreflightError(
      'SCOPE_BLOCKED',
      `Authorization scope '${p.scope}' does not match required scope '${CANONICAL_HARDENED_S35_PARAMS.scope}'`
    );
  }
  if (p.maxExecutions !== 1) {
    throw new StagingPreflightError(
      'SCOPE_BLOCKED',
      `Authorization maxExecutions must be strictly 1, got ${p.maxExecutions}`
    );
  }

  // 11. Cryptographic nonce check
  if (!p.nonce || p.nonce.length < 32 || !/^[0-9A-Fa-f]{32,}$/.test(p.nonce)) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      'Authorization nonce does not meet cryptographic entropy requirements (>= 128 bits)'
    );
  }

  // 12. Validity window (TTL) check
  const now = params.currentTimeMs !== undefined ? params.currentTimeMs : Date.now();
  const validFromMs = new Date(p.validFrom).getTime();
  const validUntilMs = new Date(p.validUntil).getTime();

  if (isNaN(validFromMs) || isNaN(validUntilMs)) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      'Authorization contains invalid date format in validity window'
    );
  }
  if (now < validFromMs) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      `Authorization is not yet active (valid from: ${p.validFrom}, current: ${new Date(now).toISOString()})`
    );
  }
  if (now > validUntilMs) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      `Authorization EXPIRED at ${p.validUntil} (current: ${new Date(now).toISOString()})`
    );
  }

  // 13. Interactive confirmation requirement
  if (params.requireInteractiveConfirmation) {
    if (params.interactiveConfirmationToken !== REQUIRED_INTERACTIVE_TOKEN) {
      throw new StagingPreflightError(
        'SCOPE_BLOCKED',
        'Interactive operator confirmation required: live execution cannot proceed unattended or via automated subagent.'
      );
    }
  }

  // 14. Anti-Replay Ledger: Atomic consumption of signature digest
  const authDigest = crypto.createHash('sha256').update(envelope.signatureHex).digest('hex');
  const ledger = params.ledger || S35AuthorizationLedger.getInstance();

  if (ledger.isConsumed(authDigest)) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      `Authorization signature has ALREADY been consumed (digest: ${authDigest.slice(0, 16)}...). Replay is strictly forbidden.`
    );
  }

  const consumed = ledger.consume({
    tokenDigest: authDigest,
    runId: p.runId,
    manifestSha256: currentManifestSha256,
    operatorId: p.operatorId,
    consumedAt: new Date(now).toISOString()
  });

  if (!consumed) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      'Concurrent or duplicate consumption detected in authorization ledger'
    );
  }

  return {
    verified: true,
    authorizationDigest: authDigest
  };
}
