/**
 * VQC 7.3 S3.5 — Staging Scope Safety Preflight Service
 * Contract: VQC-S3.5-STAGING-SCOPE-FIX-01
 *
 * Implements strict, fail-closed validation for staging execution:
 * - Validates exact canonical staging project (analise-de-videos-vqc-staging / 86434161634).
 * - Forbids production project (analise-de-videos-vqc / 706973594445) and production bucket (analise-de-videos-vqc).
 * - Forbids unhomologated project (vqc-staging-73-brazil / 841920491823).
 * - Requires explicit, single-use, non-recycled operator authorization token.
 * - Requires unique runId execution manifest with exact scoped IDs and paths.
 * - Forbids broad prefix deletes, wildcard deletions, and automatic cloud resource mutations.
 * - Enforces zero auto-creation: if staging bucket does not exist, reports scope blocked.
 */

import { randomUUID, createHash } from 'node:crypto';
import {
  computeManifestSha256,
  generateS35OperatorAuthorization,
  verifyAndConsumeS35AuthorizationToken,
  S35AuthorizationLedger,
  redactAuthToken,
  type S35AuthorizationPayload
} from './stagingAuthorizationService';

export {
  computeManifestSha256,
  generateS35OperatorAuthorization,
  verifyAndConsumeS35AuthorizationToken,
  S35AuthorizationLedger,
  redactAuthToken
};
export type { S35AuthorizationPayload };
export * from './stagingExternalAuthorizationService';

export const VQC_CANONICAL_STAGING = {
  projectId: 'analise-de-videos-vqc-staging',
  projectNumber: '86434161634',
  authDomain: 'analise-de-videos-vqc-staging.firebaseapp.com',
  appId: '1:86434161634:web:229c86037422f9e5f50fbb',
  firestoreDatabase: '(default)',
  serviceAccount: 'vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com',
  s2ServiceAccount: 'vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com',
  forbiddenFallbackAccounts: [
    'vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com'
  ],
  allowedBucketPatterns: [
    'vqc-film-analise-de-videos-vqc-staging',
    'analise-de-videos-vqc-staging.firebasestorage.app',
    'analise-de-videos-vqc-staging.appspot.com'
  ]
} as const;

export const VQC_FORBIDDEN_PRODUCTION = {
  projectId: 'analise-de-videos-vqc',
  projectNumber: '706973594445',
  authDomain: 'analise-de-videos-vqc.firebaseapp.com',
  bucket: 'analise-de-videos-vqc'
} as const;

export const VQC_FORBIDDEN_UNHOMOLOGATED = {
  projectId: 'vqc-staging-73-brazil',
  projectNumber: '841920491823'
} as const;

export const S35_OPERATOR_AUTH_TOKEN_PATTERN = /^VQC-S35-STAGING-AUTH-20261023-[A-Z0-9_-]+$/;

export const RECYCLED_OR_INVALID_TOKENS = [
  'I_AUTHORIZE_S2_SYNTHETIC_STAGING_WRITES',
  'I_AUTHORIZE_S2_CLIENT_CROSS_USER_LIVE',
  'VQC-STAGING-AUTH-20261023-HOMOLOG-S35-SINGLE-USE-TOKEN-771'
] as const;

export class StagingPreflightError extends Error {
  readonly code:
    | 'PRODUCTION_TARGET_REJECTED'
    | 'UNHOMOLOGATED_PROJECT_REJECTED'
    | 'PROJECT_ID_MISMATCH'
    | 'PROJECT_NUMBER_MISMATCH'
    | 'PRODUCTION_BUCKET_REJECTED'
    | 'BUCKET_PROJECT_DIVERGENCE'
    | 'CLIENT_ADMIN_PROJECT_DIVERGENCE'
    | 'OPERATOR_AUTH_MISSING_OR_RECYCLED'
    | 'MANIFEST_REQUIRED'
    | 'MANIFEST_INVALID'
    | 'BUCKET_NOT_PROVISIONED'
    | 'CREDENTIALS_REJECTED'
    | 'SCOPE_BLOCKED';

  constructor(code: StagingPreflightError['code'], message: string) {
    super(`VQC_S35_PREFLIGHT_BLOCKED: [${code}] ${message}`);
    this.code = code;
    this.name = 'StagingPreflightError';
  }
}

export interface VqcS35ExecutionManifest {
  manifestVersion: '1.0';
  runId: string;
  generatedAt: string;
  targetEnvironment: 'staging';
  projectId: string;
  projectNumber: string;
  bucket: string;
  firestoreDatabase: string;
  authorizedOwners: {
    primaryCoachUid: string;
    intruderCoachUid: string;
  };
  fileHashes: Record<string, string>;
  scopedIds: {
    gameId: string;
    clipId: string;
    snapId: string;
    rawObsId: string;
    tacticalAnalysisId: string;
    gcsArtifactRefId: string;
    outboxEventId: string;
    objectLockKey: string;
    deletionPlanId: string;
  };
  scopedGcsPaths: string[];
  authorizedFirestoreCollections?: string[];
  scopedAuxiliaryDocIds?: Record<string, string>;
}

export interface StagingPreflightContext {
  env: Record<string, string | undefined>;
  manifest?: VqcS35ExecutionManifest;
  operatorToken?: string;
  clientWebConfig?: {
    apiKey?: string;
    projectId?: string;
    authDomain?: string;
    appId?: string;
    storageBucket?: string;
  };
  adcObject?: unknown;
  discoveredGcsBuckets?: string[];
  allowOfflineMockBucket?: boolean;
  strictManifestBinding?: boolean;
  currentTimeMs?: number;
  ledger?: S35AuthorizationLedger;
}

export interface StagingPreflightStatusReport {
  preflightValid: boolean;
  verdict: 'VQC_S3_5_STAGING_PREFLIGHT_READY' | 'VQC_S3_5_STAGING_SCOPE_BLOCKED';
  operationalBlocked: boolean;
  blockReasons: string[];
  details: {
    canonicalStagingProject: string;
    canonicalProjectNumber: string;
    canonicalServiceAccount: string;
    bucketStatus: 'VERIFIED' | 'MISSING_UNPROVISIONED' | 'PRODUCTION_REJECTED' | 'NOT_CHECKED';
    manifestVerified: boolean;
    credentialsVerified: boolean;
  };
}

/**
 * Creates an immutable execution manifest with distinct, collision-free scoped IDs.
 */
export function createS35ExecutionManifest(params: {
  runId?: string;
  bucket: string;
  primaryCoachUid: string;
  intruderCoachUid: string;
  fileHashes?: Record<string, string>;
}): VqcS35ExecutionManifest {
  const runId = params.runId && /^[0-9a-f]{32}$/i.test(params.runId)
    ? params.runId.toLowerCase()
    : randomUUID().replace(/-/g, '').toLowerCase();

  const primaryCoachUid = params.primaryCoachUid.trim();
  const intruderCoachUid = params.intruderCoachUid.trim();

  if (!primaryCoachUid || !intruderCoachUid || primaryCoachUid === intruderCoachUid) {
    throw new StagingPreflightError(
      'MANIFEST_INVALID',
      'Primary coach UID and intruder coach UID must be distinct non-empty strings'
    );
  }

  const bucket = params.bucket.trim();
  if (bucket === VQC_FORBIDDEN_PRODUCTION.bucket) {
    throw new StagingPreflightError(
      'PRODUCTION_BUCKET_REJECTED',
      `Production bucket ${bucket} cannot be used in execution manifest`
    );
  }

  const clipId = `vqc_s35_clip_${runId}`;
  const framePrimaryPath = `vqc-film/users/${primaryCoachUid}/clips/${clipId}/frame_${runId}.jpg`;
  const frameIntruderPath = `vqc-film/users/${intruderCoachUid}/clips/${clipId}/frame_${runId}.jpg`;

  return {
    manifestVersion: '1.0',
    runId,
    generatedAt: new Date().toISOString(),
    targetEnvironment: 'staging',
    projectId: VQC_CANONICAL_STAGING.projectId,
    projectNumber: VQC_CANONICAL_STAGING.projectNumber,
    bucket,
    firestoreDatabase: VQC_CANONICAL_STAGING.firestoreDatabase,
    authorizedOwners: {
      primaryCoachUid,
      intruderCoachUid
    },
    fileHashes: params.fileHashes || {},
    scopedIds: {
      gameId: `vqc_s35_game_${runId}`,
      clipId,
      snapId: `vqc_s35_snap_${runId}`,
      rawObsId: `vqc_s35_rawobs_${runId}`,
      tacticalAnalysisId: `vqc_s35_tac_${runId}`,
      gcsArtifactRefId: `vqc_s35_gcsref_${runId}`,
      outboxEventId: `vqc_s35_outbox_${runId}`,
      objectLockKey: `${bucket}__${framePrimaryPath}`,
      deletionPlanId: `vqc_s35_del_${runId}`
    },
    scopedGcsPaths: [framePrimaryPath, frameIntruderPath]
  };
}

/**
 * Validates manifest structure and ensures no broad or wildcard patterns exist.
 */
export function validateS35ExecutionManifest(manifest: unknown): VqcS35ExecutionManifest {
  if (!manifest || typeof manifest !== 'object') {
    throw new StagingPreflightError('MANIFEST_REQUIRED', 'Execution manifest must be a non-null object');
  }

  const m = manifest as Partial<VqcS35ExecutionManifest>;
  if (m.manifestVersion !== '1.0' || m.targetEnvironment !== 'staging') {
    throw new StagingPreflightError('MANIFEST_INVALID', 'Manifest target environment must be staging');
  }

  if (!m.runId || !/^[0-9a-f]{32}$/i.test(m.runId)) {
    throw new StagingPreflightError('MANIFEST_INVALID', 'Manifest runId must be a 32-character hexadecimal string');
  }

  if (m.projectId !== VQC_CANONICAL_STAGING.projectId) {
    throw new StagingPreflightError(
      'PROJECT_ID_MISMATCH',
      `Manifest projectId '${m.projectId}' must match canonical '${VQC_CANONICAL_STAGING.projectId}'`
    );
  }

  if (m.projectNumber !== VQC_CANONICAL_STAGING.projectNumber) {
    throw new StagingPreflightError(
      'PROJECT_NUMBER_MISMATCH',
      `Manifest projectNumber '${m.projectNumber}' must match canonical '${VQC_CANONICAL_STAGING.projectNumber}'`
    );
  }

  if (m.bucket === VQC_FORBIDDEN_PRODUCTION.bucket) {
    throw new StagingPreflightError(
      'PRODUCTION_BUCKET_REJECTED',
      `Manifest references production bucket '${m.bucket}'`
    );
  }

  if (!m.authorizedOwners?.primaryCoachUid || !m.authorizedOwners?.intruderCoachUid ||
      m.authorizedOwners.primaryCoachUid === m.authorizedOwners.intruderCoachUid) {
    throw new StagingPreflightError(
      'MANIFEST_INVALID',
      'Manifest authorizedOwners must contain distinct primary and intruder UIDs'
    );
  }

  const ids = m.scopedIds;
  if (!ids || !ids.gameId || !ids.clipId || !ids.snapId || !ids.rawObsId ||
      !ids.tacticalAnalysisId || !ids.gcsArtifactRefId || !ids.outboxEventId ||
      !ids.objectLockKey || !ids.deletionPlanId) {
    throw new StagingPreflightError('MANIFEST_INVALID', 'Manifest scopedIds is incomplete');
  }

  // Ensure every synthetic ID includes the runId
  for (const [key, value] of Object.entries(ids)) {
    if (typeof value !== 'string' || !value.includes(m.runId)) {
      throw new StagingPreflightError(
        'MANIFEST_INVALID',
        `Scoped ID '${key}' (${value}) must strictly include runId '${m.runId}'`
      );
    }
  }

  if (!Array.isArray(m.scopedGcsPaths) || m.scopedGcsPaths.length === 0) {
    throw new StagingPreflightError('MANIFEST_INVALID', 'Manifest scopedGcsPaths cannot be empty');
  }

  for (const path of m.scopedGcsPaths) {
    if (typeof path !== 'string' || path.includes('*') || path.includes('?') || !path.includes(m.runId)) {
      throw new StagingPreflightError(
        'MANIFEST_INVALID',
        `Scoped GCS path '${path}' cannot contain wildcards and must incorporate runId '${m.runId}'`
      );
    }
  }

  return manifest as VqcS35ExecutionManifest;
}

/**
 * Validates keyless impersonated ADC credential object without logging secrets.
 */
export function checkS35ImpersonatedADC(obj: unknown): void {
  if (!obj || typeof obj !== 'object') {
    throw new StagingPreflightError('CREDENTIALS_REJECTED', 'Invalid ADC credential payload');
  }
  const fields = obj as Record<string, unknown>;
  const expectedUrl = `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${VQC_CANONICAL_STAGING.serviceAccount}:generateAccessToken`;

  if (
    fields.type !== 'impersonated_service_account' ||
    fields.service_account_impersonation_url !== expectedUrl ||
    'private_key' in fields
  ) {
    throw new StagingPreflightError(
      'CREDENTIALS_REJECTED',
      'Identity is not keyless S2/S3.5 staging impersonation of the canonical service account'
    );
  }

  const source = fields.source_credentials;
  if (
    !source ||
    typeof source !== 'object' ||
    (source as { type?: unknown }).type !== 'authorized_user' ||
    'private_key' in source
  ) {
    throw new StagingPreflightError(
      'CREDENTIALS_REJECTED',
      'Impersonation source must be an authorized user without embedded private keys'
    );
  }
}

/**
 * Comprehensive preflight validator that fails closed on any scope, project,
 * bucket, identity, manifest, or authorization anomaly.
 */
export function validateStagingPreflight(context: StagingPreflightContext): void {
  const { env, manifest, operatorToken, clientWebConfig, adcObject, discoveredGcsBuckets, allowOfflineMockBucket } = context;

  // 1. Production Project & Number Rejection (Absolute Fail-Closed)
  const envProjectValues = [
    env.GCP_PROJECT_ID,
    env.GOOGLE_CLOUD_PROJECT,
    env.GCLOUD_PROJECT,
    env.FIREBASE_PROJECT_ID,
    env.VITE_FIREBASE_PROJECT_ID,
    env.CLOUDSDK_CORE_PROJECT,
    env.GOOGLE_CLOUD_QUOTA_PROJECT,
    manifest?.projectId,
    clientWebConfig?.projectId
  ].filter(Boolean) as string[];

  for (const proj of envProjectValues) {
    if (proj.trim() === VQC_FORBIDDEN_PRODUCTION.projectId) {
      throw new StagingPreflightError(
        'PRODUCTION_TARGET_REJECTED',
        `Production project '${VQC_FORBIDDEN_PRODUCTION.projectId}' detected in scope. Live execution aborted.`
      );
    }
  }

  const envProjectNumbers = [
    env.GCP_PROJECT_NUMBER,
    manifest?.projectNumber
  ].filter(Boolean) as string[];

  for (const num of envProjectNumbers) {
    if (num.trim() === VQC_FORBIDDEN_PRODUCTION.projectNumber) {
      throw new StagingPreflightError(
        'PRODUCTION_TARGET_REJECTED',
        `Production project number '${VQC_FORBIDDEN_PRODUCTION.projectNumber}' detected in scope. Live execution aborted.`
      );
    }
  }

  // 2. Unhomologated Staging Project Rejection
  for (const proj of envProjectValues) {
    if (proj.trim() === VQC_FORBIDDEN_UNHOMOLOGATED.projectId) {
      throw new StagingPreflightError(
        'UNHOMOLOGATED_PROJECT_REJECTED',
        `Unhomologated project '${VQC_FORBIDDEN_UNHOMOLOGATED.projectId}' rejected. Canonical staging is '${VQC_CANONICAL_STAGING.projectId}'.`
      );
    }
  }

  for (const num of envProjectNumbers) {
    if (num.trim() === VQC_FORBIDDEN_UNHOMOLOGATED.projectNumber) {
      throw new StagingPreflightError(
        'UNHOMOLOGATED_PROJECT_REJECTED',
        `Unhomologated project number '${VQC_FORBIDDEN_UNHOMOLOGATED.projectNumber}' rejected. Canonical staging is '${VQC_CANONICAL_STAGING.projectNumber}'.`
      );
    }
  }

  // 3. Exact Canonical Staging Environment Requirements
  if (env.VQC_ENVIRONMENT?.trim().toLowerCase() !== 'staging') {
    throw new StagingPreflightError(
      'PROJECT_ID_MISMATCH',
      "Environment variable VQC_ENVIRONMENT must be strictly set to 'staging'"
    );
  }

  if (env.GCP_PROJECT_ID?.trim() !== VQC_CANONICAL_STAGING.projectId) {
    throw new StagingPreflightError(
      'PROJECT_ID_MISMATCH',
      `GCP_PROJECT_ID '${env.GCP_PROJECT_ID}' does not match canonical staging '${VQC_CANONICAL_STAGING.projectId}'`
    );
  }

  if (env.GCP_PROJECT_NUMBER?.trim() !== VQC_CANONICAL_STAGING.projectNumber) {
    throw new StagingPreflightError(
      'PROJECT_NUMBER_MISMATCH',
      `GCP_PROJECT_NUMBER '${env.GCP_PROJECT_NUMBER}' does not match canonical staging '${VQC_CANONICAL_STAGING.projectNumber}'`
    );
  }

  // Check any additional project fields in env
  for (const key of ['GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'FIREBASE_PROJECT_ID', 'CLOUDSDK_CORE_PROJECT']) {
    const val = env[key]?.trim();
    if (val && val !== VQC_CANONICAL_STAGING.projectId) {
      throw new StagingPreflightError(
        'PROJECT_ID_MISMATCH',
        `Environment variable ${key}='${val}' does not match canonical staging '${VQC_CANONICAL_STAGING.projectId}'`
      );
    }
  }

  // 4. Firebase Client SDK Alignment
  if (clientWebConfig) {
    if (clientWebConfig.projectId && clientWebConfig.projectId !== VQC_CANONICAL_STAGING.projectId) {
      throw new StagingPreflightError(
        'CLIENT_ADMIN_PROJECT_DIVERGENCE',
        `Client SDK projectId '${clientWebConfig.projectId}' diverges from Admin SDK '${VQC_CANONICAL_STAGING.projectId}'`
      );
    }
    if (clientWebConfig.appId && clientWebConfig.appId !== VQC_CANONICAL_STAGING.appId) {
      throw new StagingPreflightError(
        'CLIENT_ADMIN_PROJECT_DIVERGENCE',
        `Client SDK appId '${clientWebConfig.appId}' does not match canonical staging appId '${VQC_CANONICAL_STAGING.appId}'`
      );
    }
    if (clientWebConfig.authDomain && clientWebConfig.authDomain !== VQC_CANONICAL_STAGING.authDomain) {
      throw new StagingPreflightError(
        'CLIENT_ADMIN_PROJECT_DIVERGENCE',
        `Client SDK authDomain '${clientWebConfig.authDomain}' does not match canonical staging authDomain '${VQC_CANONICAL_STAGING.authDomain}'`
      );
    }
  }

  // 5. Manifest Validation
  if (!manifest) {
    throw new StagingPreflightError('MANIFEST_REQUIRED', 'Execution manifest is mandatory for staging execution');
  }
  validateS35ExecutionManifest(manifest);

  // 6. GCS Bucket Scope & Production Bucket Rejection
  const bucketCandidates = [
    manifest.bucket,
    env.GCS_BUCKET,
    env.GCS_BUCKET_NAME,
    env.VQC_STORAGE_BUCKET,
    env.VITE_FIREBASE_STORAGE_BUCKET,
    clientWebConfig?.storageBucket
  ].filter(Boolean) as string[];

  for (const b of bucketCandidates) {
    if (b.trim() === VQC_FORBIDDEN_PRODUCTION.bucket) {
      throw new StagingPreflightError(
        'PRODUCTION_BUCKET_REJECTED',
        `Production bucket '${VQC_FORBIDDEN_PRODUCTION.bucket}' is strictly forbidden in staging scope, even under subprefixes.`
      );
    }
  }

  // Verify manifest bucket belongs to staging
  const bucket = manifest.bucket.trim();
  const isAllowedPattern =
    (VQC_CANONICAL_STAGING.allowedBucketPatterns as readonly string[]).includes(bucket) ||
    bucket.includes(VQC_CANONICAL_STAGING.projectId);

  if (!isAllowedPattern) {
    throw new StagingPreflightError(
      'BUCKET_PROJECT_DIVERGENCE',
      `Bucket '${bucket}' does not belong to staging project '${VQC_CANONICAL_STAGING.projectId}'`
    );
  }

  // 6b. Service Account Fallback Rejection
  const saEnvValues = [
    env.VQC_SERVICE_ACCOUNT,
    env.GCP_SERVICE_ACCOUNT,
    env.GOOGLE_SERVICE_ACCOUNT
  ].filter(Boolean) as string[];
  for (const sa of saEnvValues) {
    if ((VQC_CANONICAL_STAGING.forbiddenFallbackAccounts as readonly string[]).includes(sa)) {
      throw new StagingPreflightError(
        'CREDENTIALS_REJECTED',
        `Forbidden identity fallback: Service account '${sa}' is not permitted for S3.5 operations. Fallback from S3.5 to S2 is strictly prohibited.`
      );
    }
  }

  // 7. ADC Credential Check
  if (adcObject) {
    checkS35ImpersonatedADC(adcObject);
  }

  // 8. Fail-closed on missing GCS cloud bucket (No Auto-Creation)
  if (discoveredGcsBuckets !== undefined) {
    const bucketExists = discoveredGcsBuckets.includes(bucket);
    if (!bucketExists && !allowOfflineMockBucket) {
      throw new StagingPreflightError(
        'BUCKET_NOT_PROVISIONED',
        `Staging GCS bucket '${bucket}' is not provisioned or not accessible in '${VQC_CANONICAL_STAGING.projectId}'. Automatic bucket creation is strictly forbidden.`
      );
    }
  }

  // 9. Operator Authorization Token Check
  if (!operatorToken || typeof operatorToken !== 'string') {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      'Explicit operator authorization token is missing'
    );
  }

  if (RECYCLED_OR_INVALID_TOKENS.includes(operatorToken as any)) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      `Recycled or deprecated authorization token rejected: '${operatorToken}'. Fresh single-use S3.5 token required.`
    );
  }

  if (!S35_OPERATOR_AUTH_TOKEN_PATTERN.test(operatorToken)) {
    throw new StagingPreflightError(
      'OPERATOR_AUTH_MISSING_OR_RECYCLED',
      `Authorization token '${operatorToken}' does not conform to pattern 'VQC-S35-STAGING-AUTH-20261023-*'`
    );
  }

  // Dynamic manifest binding token validation (strictly structured dynamic token)
  const isDynamicToken = /^VQC-S35-STAGING-AUTH-20261023-[0-9A-F]{8}-[0-9A-F]{32,}-[0-9A-F]+-[0-9A-F]{16}$/i.test(operatorToken);
  if (context.strictManifestBinding || isDynamicToken) {
    verifyAndConsumeS35AuthorizationToken({
      token: operatorToken,
      manifest,
      ledger: context.ledger,
      currentTimeMs: context.currentTimeMs
    });
  }
}

/**
 * Diagnostic scope evaluator that returns structured verdict without throwing,
 * allowing safe status reporting and circuit-breaker diagnostics.
 */
export function evaluateStagingPreflightScope(
  context: StagingPreflightContext
): StagingPreflightStatusReport {
  const blockReasons: string[] = [];
  let bucketStatus: StagingPreflightStatusReport['details']['bucketStatus'] = 'NOT_CHECKED';
  let manifestVerified = false;
  let credentialsVerified = false;

  // Check manifest
  if (context.manifest) {
    try {
      validateS35ExecutionManifest(context.manifest);
      manifestVerified = true;
    } catch (e) {
      blockReasons.push(e instanceof Error ? e.message : String(e));
    }
  } else {
    blockReasons.push('Execution manifest missing');
  }

  // Check credentials
  if (context.adcObject) {
    try {
      checkS35ImpersonatedADC(context.adcObject);
      credentialsVerified = true;
    } catch (e) {
      blockReasons.push(e instanceof Error ? e.message : String(e));
    }
  }

  // Check bucket existence against discovered buckets
  if (context.discoveredGcsBuckets !== undefined) {
    const targetBucket = context.manifest?.bucket || context.env.GCS_BUCKET || '';
    if (targetBucket === VQC_FORBIDDEN_PRODUCTION.bucket) {
      bucketStatus = 'PRODUCTION_REJECTED';
      blockReasons.push(`Target bucket '${targetBucket}' is the production bucket`);
    } else if (!context.discoveredGcsBuckets.includes(targetBucket)) {
      bucketStatus = 'MISSING_UNPROVISIONED';
      blockReasons.push(
        `Target staging bucket '${targetBucket}' is not provisioned in project '${VQC_CANONICAL_STAGING.projectId}'`
      );
    } else {
      bucketStatus = 'VERIFIED';
    }
  }

  // Run full validation
  try {
    validateStagingPreflight(context);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!blockReasons.includes(msg)) {
      blockReasons.push(msg);
    }
  }

  const preflightValid = blockReasons.length === 0;

  return {
    preflightValid,
    verdict: preflightValid ? 'VQC_S3_5_STAGING_PREFLIGHT_READY' : 'VQC_S3_5_STAGING_SCOPE_BLOCKED',
    operationalBlocked: !preflightValid,
    blockReasons,
    details: {
      canonicalStagingProject: VQC_CANONICAL_STAGING.projectId,
      canonicalProjectNumber: VQC_CANONICAL_STAGING.projectNumber,
      canonicalServiceAccount: VQC_CANONICAL_STAGING.serviceAccount,
      bucketStatus,
      manifestVerified,
      credentialsVerified
    }
  };
}

/**
 * Manifest-scoped cleanup and audit validator.
 * Ensures cleanup and residual verification operate exclusively on manifest-declared IDs.
 */
export function verifyManifestScopedCleanup(
  manifest: VqcS35ExecutionManifest,
  deletedDocIds: string[],
  deletedGcsPaths: string[]
): {
  success: boolean;
  uncleanedDocIds: string[];
  uncleanedGcsPaths: string[];
  illegalDeletions: string[];
} {
  const allowedDocIds = new Set(Object.values(manifest.scopedIds));
  if (manifest.scopedIds.snapId) {
    allowedDocIds.add(`archive_${manifest.scopedIds.snapId}_v1`);
  }
  if (manifest.scopedIds.gameId) {
    allowedDocIds.add(`DEL-PLAN-${manifest.scopedIds.gameId}`);
  }
  if (manifest.scopedAuxiliaryDocIds) {
    for (const auxId of Object.values(manifest.scopedAuxiliaryDocIds)) {
      allowedDocIds.add(auxId);
    }
  }
  const allowedGcsPaths = new Set(manifest.scopedGcsPaths);

  const deletedDocsSet = new Set(deletedDocIds);
  const deletedGcsSet = new Set(deletedGcsPaths);

  const illegalDeletions: string[] = [];

  // Verify that all attempted document deletes belong to the manifest
  for (const docId of deletedDocIds) {
    if (!allowedDocIds.has(docId)) {
      illegalDeletions.push(`Document ID '${docId}' not in execution manifest`);
    }
  }

  // Verify that all attempted GCS deletes belong to the manifest
  for (const gcsPath of deletedGcsPaths) {
    if (!allowedGcsPaths.has(gcsPath)) {
      illegalDeletions.push(`GCS path '${gcsPath}' not in execution manifest`);
    }
  }

  // Verify that all manifest documents were deleted
  const uncleanedDocIds: string[] = [];
  for (const docId of Object.values(manifest.scopedIds)) {
    if (!deletedDocsSet.has(docId)) {
      uncleanedDocIds.push(docId);
    }
  }

  // Verify that all manifest GCS paths were deleted
  const uncleanedGcsPaths: string[] = [];
  for (const gcsPath of allowedGcsPaths) {
    if (!deletedGcsSet.has(gcsPath)) {
      uncleanedGcsPaths.push(gcsPath);
    }
  }

  return {
    success: illegalDeletions.length === 0 && uncleanedDocIds.length === 0 && uncleanedGcsPaths.length === 0,
    uncleanedDocIds,
    uncleanedGcsPaths,
    illegalDeletions
  };
}
