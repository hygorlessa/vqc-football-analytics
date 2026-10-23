import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  StagingPreflightError,
  createS35ExecutionManifest,
  validateStagingPreflight,
  VQC_CANONICAL_STAGING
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
import { S35LiveExecutor } from '../tools/staging-s35/s35-live-executor';

describe('VQC 7.3 S3.5 — Governance Hardening Adversarial Test Suite', () => {
  const primaryCoachUid = 'coach_staging_carlos_s35';
  const intruderCoachUid = 'coach_staging_intruder_s35';
  const bucket = 'vqc-film-analise-de-videos-vqc-staging';

  // Generate test operator keypairs for adversarial tests
  const operatorKeypair = generateTestEd25519Keypair();
  const unknownKeypair = generateTestEd25519Keypair();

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

  it('1. Rejects missing signature (envelope without signature)', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);
    // Remove signature
    (envelope as any).signatureHex = '';

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger()
      }),
      /OPERATOR_AUTH_MISSING_OR_RECYCLED/
    );
  });

  it('2. Rejects forged or tampered cryptographic signature', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);
    // Tamper with one character of the signature hex
    const originalChar = envelope.signatureHex[0];
    const tamperedChar = originalChar === 'a' ? 'b' : 'a';
    envelope.signatureHex = tamperedChar + envelope.signatureHex.slice(1);

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger()
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert(err.message.includes('INVALID or forged'));
        return true;
      }
    );
  });

  it('3. Rejects signature emitted by unknown / untrusted public key', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    // Signed by unknown keypair
    const envelope = createValidEnvelope(payload, unknownKeypair);

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem, // requires operatorKeypair
        ledger: new S35AuthorizationLedger()
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'CREDENTIALS_REJECTED');
        assert(err.message.includes('unknown or untrusted public key'));
        return true;
      }
    );
  });

  it('4. Rejects tampered manifest (1 byte change in manifest)', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);

    // Tamper with manifest by changing one scoped ID
    const tamperedManifest = JSON.parse(JSON.stringify(manifest));
    tamperedManifest.scopedIds.gameId += '_tampered';

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest: tamperedManifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger()
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'MANIFEST_INVALID');
        assert(err.message.includes('Manifest SHA-256 in authorization'));
        return true;
      }
    );
  });

  it('5. Rejects altered executable code file (code hash mismatch)', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    // Alter executable artifact hash in payload
    payload.executableArtifactHash = '0000000000000000000000000000000000000000000000000000000000000000';
    const envelope = createValidEnvelope(payload);

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipCodeCheck: false
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'SCOPE_BLOCKED');
        assert(err.message.includes('Unauthorized code mutation detected'));
        return true;
      }
    );
  });

  it('6. Rejects Git commit mismatch', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    // Fake commit
    payload.gitCommit = 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef';
    const envelope = createValidEnvelope(payload);

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: false
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'SCOPE_BLOCKED');
        assert(err.message.includes('Git commit in authorization'));
        return true;
      }
    );
  });

  it('7. Rejects dirty working tree authorization (gitTreeClean is false)', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    payload.gitTreeClean = false;
    const envelope = createValidEnvelope(payload);

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: false
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'SCOPE_BLOCKED');
        assert(err.message.includes('clean, attested Git working tree'));
        return true;
      }
    );
  });

  it('8. Rejects wrong project, bucket, or region', () => {
    const manifest = createTestManifest();

    // 8a: Wrong project
    const p1 = createValidPayload(manifest);
    (p1 as any).projectId = 'analise-de-videos-vqc'; // Production!
    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope: createValidEnvelope(p1),
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: true,
        skipCodeCheck: true
      }),
      /PROJECT_ID_MISMATCH/
    );

    // 8b: Wrong bucket
    const p2 = createValidPayload(manifest);
    (p2 as any).bucket = 'vqc-film-wrong-bucket';
    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope: createValidEnvelope(p2),
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: true,
        skipCodeCheck: true
      }),
      /BUCKET_PROJECT_DIVERGENCE/
    );

    // 8c: Wrong region
    const p3 = createValidPayload(manifest);
    (p3 as any).region = 'us-central1';
    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope: createValidEnvelope(p3),
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: true,
        skipCodeCheck: true
      }),
      /SCOPE_BLOCKED/
    );
  });

  it('9. Rejects unauthorized cloud service account identity', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    (payload as any).serviceAccountEmail = 'unauthorized-sa@analise-de-videos-vqc-staging.iam.gserviceaccount.com';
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
        assert(err.message.includes('is not the authorized S3.5 identity'));
        return true;
      }
    );
  });

  it('10. Rejects expired authorization (validUntil in past)', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const past = Date.now() - 60000;
    payload.validFrom = new Date(past - 120000).toISOString();
    payload.validUntil = new Date(past).toISOString();
    const envelope = createValidEnvelope(payload);

    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        currentTimeMs: Date.now(),
        skipGitCheck: true,
        skipCodeCheck: true
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert(err.message.includes('EXPIRED'));
        return true;
      }
    );
  });

  it('11. Rejects replay or reuse of already consumed authorization', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);
    const ledger = new S35AuthorizationLedger();

    // First consumption: succeeds
    const res = verifyAndConsumeExternalOperatorAuthorization({
      envelope,
      manifest,
      trustedPublicKeyPem: operatorKeypair.publicKeyPem,
      ledger,
      skipGitCheck: true,
      skipCodeCheck: true
    });
    assert.equal(res.verified, true);

    // Second consumption with identical envelope: MUST fail closed with anti-replay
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

  it('12. Rejects concurrent race consumption across processes', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);
    const ledger = new S35AuthorizationLedger();

    // Consume once
    verifyAndConsumeExternalOperatorAuthorization({
      envelope,
      manifest,
      trustedPublicKeyPem: operatorKeypair.publicKeyPem,
      ledger,
      skipGitCheck: true,
      skipCodeCheck: true
    });

    // Simulate parallel process attempting consumption with same signature digest
    const authDigest = crypto.createHash('sha256').update(envelope.signatureHex).digest('hex');
    const consumedAgain = ledger.consume({
      tokenDigest: authDigest,
      runId: manifest.runId,
      manifestSha256: computeManifestSha256(manifest),
      operatorId: 'CONCURRENT_PROCESS',
      consumedAt: new Date().toISOString()
    });
    assert.equal(consumedAgain, false, 'Concurrent consumption must fail closed');
  });

  it('13. Strictly rejects attempted fallback from S3.5 to S2 service account', () => {
    // 13a: Attempt in authorization payload
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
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

    // 13b: Attempt in preflight environment variable
    assert.throws(
      () => validateStagingPreflight({
        env: {
          VQC_ENVIRONMENT: 'staging',
          GCP_PROJECT_ID: VQC_CANONICAL_STAGING.projectId,
          GCP_PROJECT_NUMBER: VQC_CANONICAL_STAGING.projectNumber,
          GCS_BUCKET: bucket,
          VQC_SERVICE_ACCOUNT: 'vqc-s2-firestore@analise-de-videos-vqc-staging.iam.gserviceaccount.com'
        },
        manifest,
        operatorToken: 'VQC-S35-STAGING-AUTH-20261023-SINGLE-USE-TOKEN-902',
        allowOfflineMockBucket: true
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'CREDENTIALS_REJECTED');
        assert(err.message.includes('Forbidden identity fallback'));
        return true;
      }
    );
  });

  it('14. Rejects live execution without interactive operator confirmation', () => {
    const manifest = createTestManifest();
    const payload = createValidPayload(manifest);
    const envelope = createValidEnvelope(payload);

    // Call with requireInteractiveConfirmation: true but missing token
    assert.throws(
      () => verifyAndConsumeExternalOperatorAuthorization({
        envelope,
        manifest,
        trustedPublicKeyPem: operatorKeypair.publicKeyPem,
        ledger: new S35AuthorizationLedger(),
        skipGitCheck: true,
        skipCodeCheck: true,
        requireInteractiveConfirmation: true,
        interactiveConfirmationToken: 'WRONG_CONFIRMATION'
      }),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'SCOPE_BLOCKED');
        assert(err.message.includes('Interactive operator confirmation required'));
        return true;
      }
    );

    // Succeeds when valid interactive token is supplied
    const res = verifyAndConsumeExternalOperatorAuthorization({
      envelope,
      manifest,
      trustedPublicKeyPem: operatorKeypair.publicKeyPem,
      ledger: new S35AuthorizationLedger(),
      skipGitCheck: true,
      skipCodeCheck: true,
      requireInteractiveConfirmation: true,
      interactiveConfirmationToken: REQUIRED_INTERACTIVE_TOKEN
    });
    assert.equal(res.verified, true);
  });

  it('15. Rejects attempt to bypass preflight by direct call to executor.executeMatrix()', async () => {
    const manifest = createTestManifest();
    // Instantiate executor in LIVE mode (isDryRun: false)
    const executor = new S35LiveExecutor({
      manifest,
      isDryRun: false
    });

    // DO NOT call verifyEnvironmentSafety()
    // Directly invoke executeMatrix() - must reject immediately
    await assert.rejects(
      () => executor.executeMatrix(),
      (err: any) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'SCOPE_BLOCKED');
        assert(err.message.includes('Direct call to executeMatrix() blocked'));
        return true;
      }
    );
  });
});
