import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  VQC_S35_DEDICATED_GCS_CONFIG,
  GcsProvisioningSafetyError,
  validateGcsProvisioningPlan,
  handleBucketLookup,
  validateCorsRules,
  auditIamRoleSafety,
  auditReadOnlyScriptPurity,
  auditProvisioningScriptSafetyLock,
  sanitizeLogOutput,
  type GcsProvisioningPlanParams
} from '../server/staging/gcsProvisioningSafety';

describe('VQC 7.3 S3.5 — Dedicated GCS Staging Preparation & Safety Contracts (Offline)', () => {
  const toolsDir = path.resolve(process.cwd(), 'tools/staging-s35');
  const corsFilePath = path.join(toolsDir, 'cors-staging.json');
  const readOnlyScriptPath = path.join(toolsDir, '00-readonly-preflight.ps1');
  const provisioningScriptPath = path.join(toolsDir, '01-operator-provisioning.ps1');

  function getValidPlan(): GcsProvisioningPlanParams {
    return {
      projectId: VQC_S35_DEDICATED_GCS_CONFIG.projectId,
      projectNumber: VQC_S35_DEDICATED_GCS_CONFIG.projectNumber,
      bucketName: VQC_S35_DEDICATED_GCS_CONFIG.proposedBucket,
      region: VQC_S35_DEDICATED_GCS_CONFIG.region,
      storageClass: VQC_S35_DEDICATED_GCS_CONFIG.storageClass,
      uniformBucketLevelAccess: true,
      publicAccessPrevention: 'enforced',
      billingConfirmed: true,
      operatorAuthPhrase: VQC_S35_DEDICATED_GCS_CONFIG.requiredAuthPhrase,
      allowAutoExecution: false
    };
  }

  // 1. Projeto correto aceito
  it('1. Accepts canonical staging project (analise-de-videos-vqc-staging)', () => {
    const plan = getValidPlan();
    assert.doesNotThrow(() => validateGcsProvisioningPlan(plan));
  });

  // 2. Projeto de produção rejeitado
  it('2. Rejects production project (analise-de-videos-vqc)', () => {
    const plan = getValidPlan();
    plan.projectId = 'analise-de-videos-vqc';
    assert.throws(
      () => validateGcsProvisioningPlan(plan),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'PRODUCTION_PROJECT_REJECTED');
        return true;
      }
    );
  });

  // 3. Project number divergente rejeitado
  it('3. Rejects divergent project number (706973594445 / 841920491823)', () => {
    const plan1 = getValidPlan();
    plan1.projectNumber = '706973594445'; // Production number
    assert.throws(
      () => validateGcsProvisioningPlan(plan1),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'PROJECT_NUMBER_MISMATCH');
        return true;
      }
    );

    const plan2 = getValidPlan();
    plan2.projectNumber = '841920491823'; // Unhomologated number
    assert.throws(
      () => validateGcsProvisioningPlan(plan2),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'PROJECT_NUMBER_MISMATCH');
        return true;
      }
    );
  });

  // 4. Bucket de produção rejeitado
  it('4. Rejects production bucket (analise-de-videos-vqc)', () => {
    const plan = getValidPlan();
    plan.bucketName = 'analise-de-videos-vqc';
    assert.throws(
      () => validateGcsProvisioningPlan(plan),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'PRODUCTION_BUCKET_REJECTED');
        return true;
      }
    );
  });

  // 5. Região diferente de São Paulo rejeitada
  it('5. Rejects non-São Paulo region (must be southamerica-east1)', () => {
    const plan = getValidPlan();
    plan.region = 'us-central1';
    assert.throws(
      () => validateGcsProvisioningPlan(plan),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'REGION_MISMATCH');
        return true;
      }
    );
  });

  // 6. Configuração pública rejeitada
  it('6. Rejects public access (missing UBLA or unenforced PAP)', () => {
    const planNoUbla = getValidPlan();
    planNoUbla.uniformBucketLevelAccess = false;
    assert.throws(
      () => validateGcsProvisioningPlan(planNoUbla),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'PUBLIC_ACCESS_REJECTED');
        return true;
      }
    );

    const planNoPap = getValidPlan();
    planNoPap.publicAccessPrevention = 'inherited';
    assert.throws(
      () => validateGcsProvisioningPlan(planNoPap),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'PUBLIC_ACCESS_REJECTED');
        return true;
      }
    );
  });

  // 7. CORS wildcard rejeitado
  it('7. Rejects wildcard CORS and validates actual staging cors file', () => {
    assert.throws(
      () => validateCorsRules([{ origin: ['*'], method: ['GET'] }]),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'CORS_WILDCARD_REJECTED');
        return true;
      }
    );

    assert.throws(
      () => validateCorsRules([{ origin: ['http://unverified-domain.com'], method: ['GET'] }]),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'CORS_INVALID_ORIGIN');
        return true;
      }
    );

    // Validate the actual cors-staging.json in tools/staging-s35
    assert(fs.existsSync(corsFilePath), 'cors-staging.json must exist');
    const actualCors = JSON.parse(fs.readFileSync(corsFilePath, 'utf-8'));
    assert.doesNotThrow(() => validateCorsRules(actualCors));

    // Ensure it is a direct array and has only HTTPS origins
    assert(Array.isArray(actualCors), 'CORS must be a JSON array (no wrapper object)');
    for (const origin of actualCors[0].origin) {
      assert(origin.startsWith('https://'), `Origin ${origin} must be HTTPS`);
      assert(!origin.includes('*'), `Origin ${origin} cannot contain wildcards`);
    }
  });

  // 8. IAM excessivo detectado
  it('8. Detects and rejects excessive IAM privileges', () => {
    assert.throws(
      () => auditIamRoleSafety(['roles/owner']),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'EXCESSIVE_IAM_DETECTED');
        return true;
      }
    );

    assert.throws(
      () => auditIamRoleSafety(['roles/editor']),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'EXCESSIVE_IAM_DETECTED');
        return true;
      }
    );

    assert.throws(
      () => auditIamRoleSafety(['roles/storage.admin']),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'EXCESSIVE_IAM_DETECTED');
        return true;
      }
    );

    // Least-privilege roles pass
    const leastPrivilege = ['roles/storage.objectUser', 'roles/storage.objectViewer', 'roles/iam.serviceAccountTokenCreator'];
    const audit = auditIamRoleSafety(leastPrivilege);
    assert.equal(audit.safe, true);
    assert.equal(audit.excessiveRoles.length, 0);
  });

  // 9. Falta de confirmação de faturamento bloqueia alterações
  it('9. Lack of billing confirmation blocks any cloud provisioning', () => {
    const plan = getValidPlan();
    plan.billingConfirmed = false;
    assert.throws(
      () => validateGcsProvisioningPlan(plan),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'BILLING_CONFIRMATION_REQUIRED');
        return true;
      }
    );
  });

  // 10. Tentativa de auto-provisionamento rejeitada
  it('10. Auto-provisioning attempt is strictly rejected', () => {
    const plan = getValidPlan();
    plan.allowAutoExecution = true;
    assert.throws(
      () => validateGcsProvisioningPlan(plan),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'AUTO_PROVISIONING_FORBIDDEN');
        return true;
      }
    );

    const planNoPhrase = getValidPlan();
    planNoPhrase.operatorAuthPhrase = '';
    assert.throws(
      () => validateGcsProvisioningPlan(planNoPhrase),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'SAFETY_LOCK_MISSING');
        return true;
      }
    );
  });

  // 11. Ausência do bucket não causa fallback
  it('11. Missing bucket fails closed and forbids silent fallback to production', () => {
    assert.throws(
      () => handleBucketLookup(false, 'vqc-film-analise-de-videos-vqc-staging'),
      (err: unknown) => {
        assert(err instanceof GcsProvisioningSafetyError);
        assert.equal(err.code, 'FALLBACK_FORBIDDEN');
        return true;
      }
    );

    const found = handleBucketLookup(true, 'vqc-film-analise-de-videos-vqc-staging');
    assert.equal(found, 'vqc-film-analise-de-videos-vqc-staging');
  });

  // 12. Script read-only não contém operações mutativas
  it('12. Read-only script contains zero mutating cloud commands', () => {
    assert(fs.existsSync(readOnlyScriptPath), '00-readonly-preflight.ps1 must exist');
    const scriptContent = fs.readFileSync(readOnlyScriptPath, 'utf-8');
    const audit = auditReadOnlyScriptPurity(scriptContent);
    assert.equal(audit.readOnly, true);
    assert.equal(audit.mutatingMatches.length, 0);
  });

  // 13. Scripts permanecem desabilitados por padrão
  it('13. Provisioning script remains locked and disabled by default', () => {
    assert(fs.existsSync(provisioningScriptPath), '01-operator-provisioning.ps1 must exist');
    const scriptContent = fs.readFileSync(provisioningScriptPath, 'utf-8');
    const audit = auditProvisioningScriptSafetyLock(scriptContent);
    assert.equal(audit.lockedByDefault, true);
  });

  // 14. URLs assinadas e segredos não são expostos em logs
  it('14. Secrets, private keys, access tokens, and signed URL signatures are redacted in logs', () => {
    const fakePemHeader = '-----BEGIN ' + 'PRIVATE KEY-----';
    const rawLog = [
      'Generated V4 signed URL: https://storage.googleapis.com/vqc-film-staging/file.jpg?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Signature=abcdef1234567890deadbeef',
      'Bearer token ya29.a0AfH6SMBx1234567890abcdef obtained from ADC',
      `"private_key": "${fakePemHeader}\\nMIIEvgIBADANBgk---\\n-----END PRIVATE KEY-----\\n"`,
      'Operator token VQC-S35-STAGING-AUTH-20261023-A1B2C3D4-E5F6G7H8-1234-5678 utilized for session'
    ].join('\n');

    const sanitized = sanitizeLogOutput(rawLog);

    assert(!sanitized.includes('abcdef1234567890deadbeef'), 'Signature must be redacted');
    assert(sanitized.includes('X-Goog-Signature=[REDACTED]'), 'Redaction placeholder present');
    assert(!sanitized.includes('ya29.a0AfH6SMBx1234567890abcdef'), 'Access token must be redacted');
    assert(sanitized.includes('ya29.[REDACTED_ACCESS_TOKEN]'), 'Access token redacted');
    assert(!sanitized.includes(fakePemHeader), 'Private key must be redacted');
    assert(!sanitized.includes('1234-5678 utilized'), 'Full operator token must be redacted');
  });
});
