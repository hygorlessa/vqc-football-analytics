import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  generateS35OperatorAuthorization,
  verifyAndConsumeS35AuthorizationToken,
  computeManifestSha256,
  redactAuthToken,
  S35AuthorizationLedger
} from '../server/staging/stagingAuthorizationService';
import {
  createS35ExecutionManifest,
  validateStagingPreflight,
  VQC_CANONICAL_STAGING,
  StagingPreflightError
} from '../server/staging/stagingPreflightService';

describe('VQC 7.3 S3.5 — Dynamic Single-Use Operator Authorization Suite', () => {
  let ledger: S35AuthorizationLedger;
  const primaryCoachUid = 'coach_staging_carlos_s35';
  const intruderCoachUid = 'coach_staging_intruder_s35';
  const bucket = 'vqc-film-analise-de-videos-vqc-staging';

  beforeEach(() => {
    ledger = new S35AuthorizationLedger();
    ledger.clear();
  });

  function createValidEnv(): Record<string, string> {
    return {
      VQC_ENVIRONMENT: 'staging',
      GCP_PROJECT_ID: VQC_CANONICAL_STAGING.projectId,
      GCP_PROJECT_NUMBER: VQC_CANONICAL_STAGING.projectNumber,
      GOOGLE_CLOUD_PROJECT: VQC_CANONICAL_STAGING.projectId,
      GCLOUD_PROJECT: VQC_CANONICAL_STAGING.projectId,
      FIREBASE_PROJECT_ID: VQC_CANONICAL_STAGING.projectId,
      CLOUDSDK_CORE_PROJECT: VQC_CANONICAL_STAGING.projectId,
      GCS_BUCKET: bucket
    };
  }

  it('1. Generates unique dynamic token with cryptographic nonce bound to manifest SHA-256', () => {
    const manifest = createS35ExecutionManifest({ bucket, primaryCoachUid, intruderCoachUid });
    const manifestSha = computeManifestSha256(manifest);

    const auth1 = generateS35OperatorAuthorization({ manifest, operatorId: 'OPERATOR_HUMAN' });
    const auth2 = generateS35OperatorAuthorization({ manifest, operatorId: 'OPERATOR_HUMAN' });

    assert.notEqual(auth1.nonce, auth2.nonce);
    assert.notEqual(auth1.token, auth2.token);
    assert.equal(auth1.manifestSha256, manifestSha);
    assert.equal(auth2.manifestSha256, manifestSha);
    assert(auth1.token.startsWith('VQC-S35-STAGING-AUTH-20261023-'));
    assert(auth1.token.includes(manifestSha.slice(0, 8).toUpperCase()));
  });

  it('2. Successfully verifies and consumes valid dynamic token within TTL window', () => {
    const manifest = createS35ExecutionManifest({ bucket, primaryCoachUid, intruderCoachUid });
    const auth = generateS35OperatorAuthorization({ manifest, operatorId: 'HEAD_COACH', ttlMs: 1800000 });

    const result = verifyAndConsumeS35AuthorizationToken({
      token: auth.token,
      manifest,
      ledger
    });

    assert.equal(result.verified, true);
    assert.equal(typeof result.operatorDigest, 'string');
    assert.equal(result.operatorDigest.length, 12);
  });

  it('3. Rejects token when TTL expires (time window elapsed)', () => {
    const manifest = createS35ExecutionManifest({ bucket, primaryCoachUid, intruderCoachUid });
    const auth = generateS35OperatorAuthorization({ manifest, operatorId: 'HEAD_COACH', ttlMs: 60000 }); // 1 min TTL

    const nowAfterExpiry = Date.now() + 120000; // 2 minutes later

    assert.throws(
      () =>
        verifyAndConsumeS35AuthorizationToken({
          token: auth.token,
          manifest,
          ledger,
          currentTimeMs: nowAfterExpiry
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert(err.message.includes('expired'));
        return true;
      }
    );
  });

  it('4. Rejects token when manifest content is altered (binding divergence)', () => {
    const manifestOriginal = createS35ExecutionManifest({ bucket, primaryCoachUid, intruderCoachUid });
    const auth = generateS35OperatorAuthorization({ manifest: manifestOriginal, operatorId: 'QA_LEAD' });

    // Slightly altered manifest (e.g. different bucket or different primary coach)
    const manifestTampered = createS35ExecutionManifest({
      bucket: 'analise-de-videos-vqc-staging.appspot.com',
      primaryCoachUid: 'different_coach_uid',
      intruderCoachUid
    });

    assert.throws(
      () =>
        verifyAndConsumeS35AuthorizationToken({
          token: auth.token,
          manifest: manifestTampered,
          ledger
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert(err.message.includes('Manifest integrity divergence'));
        return true;
      }
    );
  });

  it('5. Prevents replay attack: second consumption of same token is rejected', () => {
    const manifest = createS35ExecutionManifest({ bucket, primaryCoachUid, intruderCoachUid });
    const auth = generateS35OperatorAuthorization({ manifest, operatorId: 'DEV_LEAD' });

    // First consumption succeeds
    const firstAttempt = verifyAndConsumeS35AuthorizationToken({
      token: auth.token,
      manifest,
      ledger
    });
    assert.equal(firstAttempt.verified, true);

    // Second consumption must fail closed
    assert.throws(
      () =>
        verifyAndConsumeS35AuthorizationToken({
          token: auth.token,
          manifest,
          ledger
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert(err.message.includes('ALREADY been consumed'));
        return true;
      }
    );
  });

  it('6. Rejects deprecated, template, and S2 authorization tokens', () => {
    const manifest = createS35ExecutionManifest({ bucket, primaryCoachUid, intruderCoachUid });

    const invalidTokens = [
      'I_AUTHORIZE_S2_SYNTHETIC_STAGING_WRITES',
      'I_AUTHORIZE_S2_CLIENT_CROSS_USER_LIVE',
      'VQC-STAGING-AUTH-20261023-HOMOLOG-S35-SINGLE-USE-TOKEN-771',
      'VQC-S35-STAGING-AUTH-20261023-SINGLE-USE-TOKEN-902'
    ];

    for (const badToken of invalidTokens) {
      assert.throws(
        () =>
          verifyAndConsumeS35AuthorizationToken({
            token: badToken,
            manifest,
            ledger
          }),
        (err: unknown) => {
          assert(err instanceof StagingPreflightError);
          assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
          assert(err.message.includes('Recycled, template, or deprecated'));
          return true;
        }
      );
    }
  });

  it('7. Redacts sensitive tokens and nonces in logs', () => {
    const rawToken = 'VQC-S35-STAGING-AUTH-20261023-ABCDEF12-SECRETNONCE99-EXPIRES-SIGNATURE';
    const redacted = redactAuthToken(rawToken);

    assert(!redacted.includes('SECRETNONCE99'));
    assert(!redacted.includes('SIGNATURE'));
    assert(redacted.startsWith('VQC-AUTH-'));
    assert(redacted.endsWith('-REDACTED'));
  });

  it('8. Integrates with validateStagingPreflight in dynamic single-use mode', () => {
    const env = createValidEnv();
    const manifest = createS35ExecutionManifest({ bucket, primaryCoachUid, intruderCoachUid });
    const auth = generateS35OperatorAuthorization({ manifest, operatorId: 'HEAD_COACH' });

    // Validate passes with dynamic token
    assert.doesNotThrow(() =>
      validateStagingPreflight({
        env,
        manifest,
        operatorToken: auth.token,
        ledger,
        allowOfflineMockBucket: true
      })
    );

    // Replay attempt within preflight fails
    assert.throws(
      () =>
        validateStagingPreflight({
          env,
          manifest,
          operatorToken: auth.token,
          ledger,
          allowOfflineMockBucket: true
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert(err.message.includes('ALREADY been consumed'));
        return true;
      }
    );
  });
});
