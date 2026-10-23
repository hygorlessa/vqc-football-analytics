import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  StagingPreflightError,
  createS35ExecutionManifest,
  validateStagingPreflight,
  VQC_CANONICAL_STAGING,
  VQC_FORBIDDEN_PRODUCTION
} from '../server/staging/stagingPreflightService';
import {
  S35AuthorizationLedger,
  computeManifestSha256
} from '../server/staging/stagingAuthorizationService';
import {
  verifyAndConsumeExternalOperatorAuthorization,
  generateTestEd25519Keypair,
  signTestPayload,
  computeExecutableArtifactHash,
  getGitCommitAndStatus,
  REQUIRED_INTERACTIVE_TOKEN,
  CANONICAL_HARDENED_S35_PARAMS,
  type S35SignedAuthorizationPayload,
  type S35OperatorAuthorizationEnvelope
} from '../server/staging/stagingExternalAuthorizationService';

describe('VQC 7.3 S3.5 — Protected Execution Boundary & Pipeline Offline Adversarial Suite', () => {
  const primaryCoachUid = 'coach_staging_carlos_s35';
  const intruderCoachUid = 'coach_staging_intruder_s35';
  const bucket = 'vqc-film-analise-de-videos-vqc-staging';

  const operatorKeypair = generateTestEd25519Keypair();

  function createTestManifest() {
    return createS35ExecutionManifest({
      bucket,
      primaryCoachUid,
      intruderCoachUid
    });
  }

  function createValidPayload(manifest: any): S35SignedAuthorizationPayload {
    const gitInfo = getGitCommitAndStatus();
    const now = Date.now();
    return {
      contract: 'VQC-S3.5-LIVE-HOMOLOGATION',
      version: '2.0-ed25519',
      manifestSha256: computeManifestSha256(manifest),
      executableArtifactHash: computeExecutableArtifactHash(),
      gitCommit: gitInfo.commit,
      gitTreeClean: true,
      projectId: 'analise-de-videos-vqc-staging',
      projectNumber: '86434161634',
      bucket: 'vqc-film-analise-de-videos-vqc-staging',
      region: 'southamerica-east1',
      runId: manifest.runId,
      serviceAccountEmail: 'vqc-s35-storage-worker@analise-de-videos-vqc-staging.iam.gserviceaccount.com',
      scope: 'VQC-S3.5-LIVE-HOMOLOGATION-14-SCENARIOS',
      operatorId: 'operator_human_lead@vqc.example',
      nonce: crypto.randomBytes(16).toString('hex').toUpperCase(),
      validFrom: new Date(now - 10000).toISOString(),
      validUntil: new Date(now + 1800000).toISOString(),
      maxExecutions: 1
    };
  }

  function createValidEnvelope(payload: S35SignedAuthorizationPayload, keypair = operatorKeypair): S35OperatorAuthorizationEnvelope {
    const signatureHex = signTestPayload(payload, keypair.privateKeyPem);
    return {
      version: '2.0-ed25519',
      payload,
      signatureHex,
      operatorPublicKeySpki: keypair.publicKeyPem
    };
  }

  it('1. Pipeline rejects execution with altered or unapproved manifest', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);

    // Tamper with manifest in the pipeline
    const tamperedManifest = JSON.parse(JSON.stringify(manifest));
    tamperedManifest.scopedIds.clipId = 'tampered_clip_id_in_pipeline';

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest: tamperedManifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: true,
        skipCodeCheck: true
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'MANIFEST_INVALID');
        assert(err.message.includes('Manifest SHA-256 in authorization'));
        return true;
      }
    );
  });

  it('2. Pipeline rejects execution with substituted or modified executable code', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    // Tamper with executable artifact hash in payload
    payload.executableArtifactHash = 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
    const envelope = createValidEnvelope(payload);

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: true,
        skipCodeCheck: false // strictly enforce code check
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'SCOPE_BLOCKED');
        assert(err.message.includes('Unauthorized code mutation detected'));
        return true;
      }
    );
  });

  it('3. Pipeline rejects unauthorized service account identity or S2 fallback', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    // Attempt fallback to S2
    (payload as any).serviceAccountEmail = 'vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com';
    const envelope = createValidEnvelope(payload);

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: true,
        skipCodeCheck: true
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'CREDENTIALS_REJECTED');
        return true;
      }
    );
  });

  it('4. Pipeline rejects replay or recycling of an already consumed authorization', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);
    const ledger = new S35AuthorizationLedger();

    // 1st run: consumes token
    const firstRun = verifyAndConsumeExternalOperatorAuthorization({
      envelope,
      manifest,
      trustedPublicKeyPem: operatorKeypair.publicKeyPem,
      ledger,
      skipGitCheck: true,
      skipCodeCheck: true
    });
    assert.equal(firstRun.verified, true);

    // 2nd run with identical envelope: must fail closed
    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger,
        skipGitCheck: true,
        skipCodeCheck: true
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert(err.message.includes('ALREADY been consumed'));
        return true;
      }
    );
  });

  it('5. Pipeline rejects execution without operator confirmation phrase (unattended trigger)', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);

    // Missing confirmation token in unattended run
    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: true,
        skipCodeCheck: true,
        requireInteractiveConfirmation: true,
        interactiveConfirmationToken: undefined
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'SCOPE_BLOCKED');
        assert(err.message.includes('Interactive operator confirmation required'));
        return true;
      }
    );
  });

  it('6. Validates that the workflow definition enforces fail-closed branch, repo, and environment restrictions', () => {
    const workflowPath = path.resolve(process.cwd(), '.github/workflows/vqc-s35-protected-homologation.yml');
    assert.ok(fs.existsSync(workflowPath), 'Workflow file must exist');

    const content = fs.readFileSync(workflowPath, 'utf8');

    // 6a: Must require manual workflow_dispatch
    assert.match(content, /workflow_dispatch:/);
    assert.match(content, /operator_authorization_envelope:/);
    assert.match(content, /confirmation_phrase:/);

    // 6b: Must restrict repository and branch in preflight gate
    assert.match(content, /github\.repository != 'hygorlessa\/vqc-football-analytics'/);
    assert.match(content, /github\.ref != 'refs\/heads\/main'/);

    // 6c: Must NOT grant id-token permission globally
    const topLevelPermsMatch = content.match(/permissions:\s*\n\s*contents:\s*read\s*(?!\s*id-token)/);
    assert.ok(topLevelPermsMatch, 'Top-level permissions must be read-only (no id-token)');

    // 6d: Must require protected environment for live homologation
    assert.match(content, /environment:\s*\n\s*name:\s*staging-homologation/);

    // 6e: Must use Workload Identity Federation with dedicated service account
    assert.match(content, /workload_identity_provider:\s*'projects\/86434161634\/locations\/global\/workloadIdentityPools\/vqc-github-actions-pool\/providers\/vqc-github-oidc-provider'/);
    assert.match(content, /service_account:\s*'vqc-s35-storage-worker@analise-de-videos-vqc-staging\.iam\.gserviceaccount\.com'/);

    // 6f: Must enforce CODEOWNERS protection
    const codeownersPath = path.resolve(process.cwd(), '.github/CODEOWNERS');
    assert.ok(fs.existsSync(codeownersPath), 'CODEOWNERS file must exist');
    const codeowners = fs.readFileSync(codeownersPath, 'utf8');
    assert.match(codeowners, /\.github\/workflows\/\s*@hygorlessa/);
    assert.match(codeowners, /server\/staging\/\s*@hygorlessa/);
  });

  it('7. Pipeline rejects any attempt to access or target production resources', () => {
    const manifest = createTestManifest();

    // 7a: Production Project ID rejection
    const prodEnv1 = {
      VQC_ENVIRONMENT: 'staging',
      GCP_PROJECT_ID: VQC_FORBIDDEN_PRODUCTION.projectId,
      GCP_PROJECT_NUMBER: '86434161634',
      GCS_BUCKET: bucket
    };
    assert.throws(
      () => validateStagingPreflight({
        env: prodEnv1,
        manifest,
        operatorToken: 'VQC-S35-STAGING-AUTH-20261023-SINGLE-USE-TOKEN-902',
        allowOfflineMockBucket: true
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'PRODUCTION_TARGET_REJECTED');
        return true;
      }
    );

    // 7b: Production Bucket rejection
    const prodEnv2 = {
      VQC_ENVIRONMENT: 'staging',
      GCP_PROJECT_ID: VQC_CANONICAL_STAGING.projectId,
      GCP_PROJECT_NUMBER: VQC_CANONICAL_STAGING.projectNumber,
      GCS_BUCKET: VQC_FORBIDDEN_PRODUCTION.bucket
    };
    assert.throws(
      () => validateStagingPreflight({
        env: prodEnv2,
        manifest,
        operatorToken: 'VQC-S35-STAGING-AUTH-20261023-SINGLE-USE-TOKEN-902',
        allowOfflineMockBucket: true
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'PRODUCTION_BUCKET_REJECTED');
        return true;
      }
    );
  });
});
