/**
 * VQC 7.3 S3.5 — Dedicated GCS Staging Provisioning Safety Gate
 * Contract: VQC-S3.5-DEDICATED-GCS-PREP-01 & VQC-S3.5-FINAL-STORAGE-SAFETY-01
 *
 * Implements strict offline validation for GCS dedicated staging provisioning:
 * - Canonical target: analise-de-videos-vqc-staging / 86434161634
 * - Region: southamerica-east1 (São Paulo) strictly required
 * - Class: STANDARD
 * - Security: Uniform Bucket-Level Access (UBLA), Public Access Prevention (PAP) enforced
 * - Rejects production target (analise-de-videos-vqc / 706973594445) and production bucket
 * - Rejects wildcard CORS or non-HTTPS origins
 * - Rejects excessive IAM privileges (roles/owner, roles/editor, roles/storage.admin)
 * - Fails closed on unconfirmed billing
 * - Rejects automatic provisioning and unconfirmed scripts
 * - Forbids silent fallback on missing bucket
 * - Audits PowerShell scripts for read-only purity and disabled-by-default locks
 */

import { VQC_CANONICAL_STAGING, VQC_FORBIDDEN_PRODUCTION, VQC_FORBIDDEN_UNHOMOLOGATED } from './stagingPreflightService';

export const VQC_S35_DEDICATED_GCS_CONFIG = {
  projectId: VQC_CANONICAL_STAGING.projectId,
  projectNumber: VQC_CANONICAL_STAGING.projectNumber,
  proposedBucket: 'vqc-film-analise-de-videos-vqc-staging',
  region: 'southamerica-east1',
  storageClass: 'STANDARD',
  uniformBucketLevelAccess: true,
  publicAccessPrevention: 'enforced',
  dedicatedServiceAccount: `vqc-s35-storage-worker@${VQC_CANONICAL_STAGING.projectId}.iam.gserviceaccount.com`,
  requiredAuthPhrase: 'I_AUTHORIZE_MANUAL_STAGING_STORAGE_PROVISIONING'
} as const;

export class GcsProvisioningSafetyError extends Error {
  readonly code:
    | 'PRODUCTION_PROJECT_REJECTED'
    | 'PROJECT_NUMBER_MISMATCH'
    | 'PRODUCTION_BUCKET_REJECTED'
    | 'REGION_MISMATCH'
    | 'PUBLIC_ACCESS_REJECTED'
    | 'CORS_WILDCARD_REJECTED'
    | 'CORS_INVALID_ORIGIN'
    | 'EXCESSIVE_IAM_DETECTED'
    | 'BILLING_CONFIRMATION_REQUIRED'
    | 'AUTO_PROVISIONING_FORBIDDEN'
    | 'FALLBACK_FORBIDDEN'
    | 'MUTATING_COMMAND_DETECTED'
    | 'SAFETY_LOCK_MISSING'
    | 'CREDENTIAL_OR_TOKEN_LEAKED';

  constructor(code: GcsProvisioningSafetyError['code'], message: string) {
    super(`VQC_GCS_SAFETY_BLOCKED: [${code}] ${message}`);
    this.code = code;
    this.name = 'GcsProvisioningSafetyError';
  }
}

export interface GcsProvisioningPlanParams {
  projectId: string;
  projectNumber: string;
  bucketName: string;
  region: string;
  storageClass: string;
  uniformBucketLevelAccess: boolean;
  publicAccessPrevention: 'enforced' | 'inherited' | string;
  billingConfirmed: boolean;
  operatorAuthPhrase?: string;
  allowAutoExecution?: boolean;
}

/**
 * Validates GCS staging infrastructure plan parameters fail-closed.
 */
export function validateGcsProvisioningPlan(params: GcsProvisioningPlanParams): void {
  // 1. Project ID
  if (params.projectId === VQC_FORBIDDEN_PRODUCTION.projectId) {
    throw new GcsProvisioningSafetyError(
      'PRODUCTION_PROJECT_REJECTED',
      `Production project '${params.projectId}' is strictly forbidden for staging storage provisioning.`
    );
  }
  if (params.projectId !== VQC_S35_DEDICATED_GCS_CONFIG.projectId) {
    throw new GcsProvisioningSafetyError(
      'PRODUCTION_PROJECT_REJECTED',
      `Project '${params.projectId}' does not match canonical staging '${VQC_S35_DEDICATED_GCS_CONFIG.projectId}'.`
    );
  }

  // 2. Project Number
  if (params.projectNumber === VQC_FORBIDDEN_PRODUCTION.projectNumber || params.projectNumber === VQC_FORBIDDEN_UNHOMOLOGATED.projectNumber) {
    throw new GcsProvisioningSafetyError(
      'PROJECT_NUMBER_MISMATCH',
      `Project number '${params.projectNumber}' is rejected. Expected canonical '${VQC_S35_DEDICATED_GCS_CONFIG.projectNumber}'.`
    );
  }
  if (params.projectNumber !== VQC_S35_DEDICATED_GCS_CONFIG.projectNumber) {
    throw new GcsProvisioningSafetyError(
      'PROJECT_NUMBER_MISMATCH',
      `Project number '${params.projectNumber}' does not match canonical staging '${VQC_S35_DEDICATED_GCS_CONFIG.projectNumber}'.`
    );
  }

  // 3. Bucket Name
  if (params.bucketName === VQC_FORBIDDEN_PRODUCTION.bucket || params.bucketName.includes('analise-de-videos-vqc') && !params.bucketName.includes('staging')) {
    throw new GcsProvisioningSafetyError(
      'PRODUCTION_BUCKET_REJECTED',
      `Production bucket '${params.bucketName}' is strictly forbidden.`
    );
  }
  if (params.bucketName !== VQC_S35_DEDICATED_GCS_CONFIG.proposedBucket) {
    throw new GcsProvisioningSafetyError(
      'PRODUCTION_BUCKET_REJECTED',
      `Bucket name '${params.bucketName}' does not match dedicated staging bucket '${VQC_S35_DEDICATED_GCS_CONFIG.proposedBucket}'.`
    );
  }

  // 4. Region
  if (params.region !== VQC_S35_DEDICATED_GCS_CONFIG.region) {
    throw new GcsProvisioningSafetyError(
      'REGION_MISMATCH',
      `Region '${params.region}' is rejected. Staging bucket must reside in São Paulo ('${VQC_S35_DEDICATED_GCS_CONFIG.region}').`
    );
  }

  // 5. Security & Public Access
  if (!params.uniformBucketLevelAccess) {
    throw new GcsProvisioningSafetyError(
      'PUBLIC_ACCESS_REJECTED',
      'Uniform Bucket-Level Access (UBLA) must be enabled.'
    );
  }
  if (params.publicAccessPrevention !== 'enforced') {
    throw new GcsProvisioningSafetyError(
      'PUBLIC_ACCESS_REJECTED',
      `Public Access Prevention must be 'enforced', got '${params.publicAccessPrevention}'.`
    );
  }

  // 6. Billing Confirmation
  if (!params.billingConfirmed) {
    throw new GcsProvisioningSafetyError(
      'BILLING_CONFIRMATION_REQUIRED',
      'Cloud Billing confirmation is required before any cloud resources can be provisioned.'
    );
  }

  // 7. Auto Provisioning Guard
  if (params.allowAutoExecution) {
    throw new GcsProvisioningSafetyError(
      'AUTO_PROVISIONING_FORBIDDEN',
      'Automatic or unattended provisioning is strictly forbidden. Human operator confirmation required.'
    );
  }

  if (params.operatorAuthPhrase !== VQC_S35_DEDICATED_GCS_CONFIG.requiredAuthPhrase) {
    throw new GcsProvisioningSafetyError(
      'SAFETY_LOCK_MISSING',
      `Missing or invalid operator authorization phrase. Required: '${VQC_S35_DEDICATED_GCS_CONFIG.requiredAuthPhrase}'.`
    );
  }
}

/**
 * Validates that missing bucket never triggers silent fallback.
 */
export function handleBucketLookup(bucketExists: boolean, targetBucket: string): string {
  if (!bucketExists) {
    throw new GcsProvisioningSafetyError(
      'FALLBACK_FORBIDDEN',
      `Bucket '${targetBucket}' does not exist. Silent fallback to default or production bucket is forbidden.`
    );
  }
  return targetBucket;
}

/**
 * Validates CORS rules array format required by `gcloud storage buckets update --cors-file`.
 */
export function validateCorsRules(corsRules: unknown): void {
  if (!Array.isArray(corsRules)) {
    throw new GcsProvisioningSafetyError(
      'CORS_INVALID_ORIGIN',
      'CORS configuration must be a JSON array of rule objects, without a top-level wrapper.'
    );
  }

  for (const rule of corsRules) {
    if (!rule || typeof rule !== 'object') {
      throw new GcsProvisioningSafetyError('CORS_INVALID_ORIGIN', 'Invalid CORS rule entry');
    }

    const origins = (rule as { origin?: string[] }).origin;
    if (!Array.isArray(origins) || origins.length === 0) {
      throw new GcsProvisioningSafetyError('CORS_INVALID_ORIGIN', 'CORS rule must specify non-empty origin array');
    }

    for (const origin of origins) {
      if (typeof origin !== 'string') {
        throw new GcsProvisioningSafetyError('CORS_INVALID_ORIGIN', 'Origin must be a string');
      }
      if (origin.trim() === '*' || origin.includes('*')) {
        throw new GcsProvisioningSafetyError(
          'CORS_WILDCARD_REJECTED',
          `Wildcard CORS origin '${origin}' is strictly forbidden for VQC staging storage.`
        );
      }
      if (!origin.startsWith('https://')) {
        throw new GcsProvisioningSafetyError(
          'CORS_INVALID_ORIGIN',
          `CORS origin '${origin}' must be a verified HTTPS URL.`
        );
      }
    }
  }
}

/**
 * Audits IAM roles assigned to ensure least privilege and flag excessive roles.
 */
export function auditIamRoleSafety(roles: string[]): { safe: boolean; excessiveRoles: string[] } {
  const FORBIDDEN_EXCESSIVE_ROLES = [
    'roles/owner',
    'roles/editor',
    'roles/storage.admin',
    'roles/resourcemanager.organizationAdmin',
    'roles/iam.securityAdmin'
  ];

  const excessiveRoles = roles.filter(role =>
    FORBIDDEN_EXCESSIVE_ROLES.includes(role.trim().toLowerCase())
  );

  if (excessiveRoles.length > 0) {
    throw new GcsProvisioningSafetyError(
      'EXCESSIVE_IAM_DETECTED',
      `Excessive IAM role(s) detected: ${excessiveRoles.join(', ')}. Must adhere to least privilege.`
    );
  }

  return { safe: true, excessiveRoles: [] };
}

/**
 * Static audit of PowerShell scripts to guarantee read-only purity.
 */
export function auditReadOnlyScriptPurity(scriptContent: string): { readOnly: boolean; mutatingMatches: string[] } {
  // Regex to detect mutating commands in gcloud/gsutil/PowerShell
  const mutatingPatterns = [
    /\bgcloud\s+(storage\s+buckets\s+(create|delete|update)|storage\s+rm|storage\s+cp|billing\s+projects\s+link|services\s+enable|iam\s+service-accounts\s+create|projects\s+add-iam-policy-binding)\b/i,
    /\bgsutil\s+(cp|rm|mb|rb|iam\s+set|cors\s+set)\b/i,
    /\bRemove-Item\b/i,
    /\bSet-Content\b/i,
    /\bOut-File\b/i
  ];

  const mutatingMatches: string[] = [];
  const lines = scriptContent.split('\n');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    // Ignore comments
    if (line.startsWith('#') || line.startsWith('<#') || line.startsWith('*')) {
      continue;
    }
    for (const pattern of mutatingPatterns) {
      if (pattern.test(line)) {
        mutatingMatches.push(`Line ${i + 1}: ${line}`);
      }
    }
  }

  if (mutatingMatches.length > 0) {
    throw new GcsProvisioningSafetyError(
      'MUTATING_COMMAND_DETECTED',
      `Mutating command(s) detected in read-only script: ${mutatingMatches.join('; ')}`
    );
  }

  return { readOnly: true, mutatingMatches: [] };
}

/**
 * Static audit of provisioning script to guarantee disabled-by-default safety lock.
 */
export function auditProvisioningScriptSafetyLock(scriptContent: string): { lockedByDefault: boolean } {
  const requiresAuthPhrase = scriptContent.includes('I_AUTHORIZE_MANUAL_STAGING_STORAGE_PROVISIONING');
  const hasDryRunDefault = /\$DryRunOnly\s*=\s*\$true/i.test(scriptContent);
  const blocksProdProject = scriptContent.includes('analise-de-videos-vqc') && scriptContent.includes('706973594445');

  if (!requiresAuthPhrase || !hasDryRunDefault || !blocksProdProject) {
    throw new GcsProvisioningSafetyError(
      'SAFETY_LOCK_MISSING',
      'Provisioning script is missing mandatory safety lock: DryRunOnly default, operator auth phrase, or prod blocks.'
    );
  }

  return { lockedByDefault: true };
}

/**
 * Validates that log entries never expose signed URLs with access tokens or secrets.
 */
export function sanitizeLogOutput(logText: string): string {
  // Redact Google signed URL signature parameters and access tokens
  let sanitized = logText.replace(/X-Goog-Signature=[a-f0-9]+/gi, 'X-Goog-Signature=[REDACTED]');
  sanitized = sanitized.replace(/ya29\.[a-zA-Z0-9_-]+/g, 'ya29.[REDACTED_ACCESS_TOKEN]');
  sanitized = sanitized.replace(/"private_key":\s*"[^"]+"/g, '"private_key": "[REDACTED_PRIVATE_KEY]"');
  sanitized = sanitized.replace(/VQC-S35-STAGING-AUTH-[A-Za-z0-9_-]+/g, (match) => {
    return match.length > 25 ? `${match.substring(0, 25)}...[REDACTED]` : '[REDACTED_AUTH_TOKEN]';
  });
  return sanitized;
}
