import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VQC_CANONICAL_STAGING,
  VQC_FORBIDDEN_PRODUCTION,
  VQC_FORBIDDEN_UNHOMOLOGATED,
  createS35ExecutionManifest,
  validateS35ExecutionManifest,
  validateStagingPreflight,
  evaluateStagingPreflightScope,
  verifyManifestScopedCleanup,
  checkS35ImpersonatedADC,
  StagingPreflightError
} from '../server/staging/stagingPreflightService';

describe('VQC 7.3 S3.5 — Staging Scope Safety & Preflight Fail-Closed Suite', () => {
  const validToken = 'VQC-S35-STAGING-AUTH-20261023-SINGLE-USE-TOKEN-902';
  const primaryCoachUid = 'coach_staging_carlos_s35';
  const intruderCoachUid = 'coach_staging_intruder_s35';
  const validStagingBucket = 'vqc-film-analise-de-videos-vqc-staging';

  function createValidEnv(): Record<string, string> {
    return {
      VQC_ENVIRONMENT: 'staging',
      GCP_PROJECT_ID: VQC_CANONICAL_STAGING.projectId,
      GCP_PROJECT_NUMBER: VQC_CANONICAL_STAGING.projectNumber,
      GOOGLE_CLOUD_PROJECT: VQC_CANONICAL_STAGING.projectId,
      GCLOUD_PROJECT: VQC_CANONICAL_STAGING.projectId,
      FIREBASE_PROJECT_ID: VQC_CANONICAL_STAGING.projectId,
      CLOUDSDK_CORE_PROJECT: VQC_CANONICAL_STAGING.projectId,
      GCS_BUCKET: validStagingBucket
    };
  }

  function createValidAdc(): Record<string, unknown> {
    return {
      type: 'impersonated_service_account',
      service_account_impersonation_url:
        `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${VQC_CANONICAL_STAGING.serviceAccount}:generateAccessToken`,
      source_credentials: {
        type: 'authorized_user'
      }
    };
  }

  it('1. Rejects production project (analise-de-videos-vqc)', () => {
    const env = createValidEnv();
    env.GCP_PROJECT_ID = VQC_FORBIDDEN_PRODUCTION.projectId;
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    assert.throws(
      () => validateStagingPreflight({ env, manifest, operatorToken: validToken }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'PRODUCTION_TARGET_REJECTED');
        assert(err.message.includes('Production project'));
        return true;
      }
    );
  });

  it('2. Rejects production project number (706973594445)', () => {
    const env = createValidEnv();
    env.GCP_PROJECT_NUMBER = VQC_FORBIDDEN_PRODUCTION.projectNumber;
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    assert.throws(
      () => validateStagingPreflight({ env, manifest, operatorToken: validToken }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'PRODUCTION_TARGET_REJECTED');
        return true;
      }
    );
  });

  it('3. Rejects unhomologated project (vqc-staging-73-brazil / 841920491823)', () => {
    const env = createValidEnv();
    env.GCP_PROJECT_ID = VQC_FORBIDDEN_UNHOMOLOGATED.projectId;
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    assert.throws(
      () => validateStagingPreflight({ env, manifest, operatorToken: validToken }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'UNHOMOLOGATED_PROJECT_REJECTED');
        return true;
      }
    );
  });

  it('4. Rejects production bucket (analise-de-videos-vqc), even under staging prefix', () => {
    const env = createValidEnv();
    env.GCS_BUCKET = VQC_FORBIDDEN_PRODUCTION.bucket;

    assert.throws(
      () =>
        createS35ExecutionManifest({
          bucket: VQC_FORBIDDEN_PRODUCTION.bucket,
          primaryCoachUid,
          intruderCoachUid
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'PRODUCTION_BUCKET_REJECTED');
        return true;
      }
    );

    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    assert.throws(
      () => validateStagingPreflight({ env, manifest, operatorToken: validToken }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'PRODUCTION_BUCKET_REJECTED');
        return true;
      }
    );
  });

  it('5. Rejects divergence between bucket and staging project', () => {
    const env = createValidEnv();
    const divergentBucket = 'some-unrelated-external-bucket';
    env.GCS_BUCKET = divergentBucket;

    const manifest = createS35ExecutionManifest({
      bucket: divergentBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    assert.throws(
      () => validateStagingPreflight({ env, manifest, operatorToken: validToken }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'BUCKET_PROJECT_DIVERGENCE');
        return true;
      }
    );
  });

  it('6. Blocks when Firebase Client SDK and Admin SDK point to divergent projects', () => {
    const env = createValidEnv();
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    assert.throws(
      () =>
        validateStagingPreflight({
          env,
          manifest,
          operatorToken: validToken,
          clientWebConfig: {
            projectId: 'different-client-project',
            appId: VQC_CANONICAL_STAGING.appId,
            authDomain: VQC_CANONICAL_STAGING.authDomain
          }
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'CLIENT_ADMIN_PROJECT_DIVERGENCE');
        return true;
      }
    );
  });

  it('7. Blocks when execution manifest is missing or invalid', () => {
    const env = createValidEnv();

    assert.throws(
      () => validateStagingPreflight({ env, manifest: undefined, operatorToken: validToken }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'MANIFEST_REQUIRED');
        return true;
      }
    );

    // Invalid manifest with wildcard paths
    const badManifest: any = {
      manifestVersion: '1.0',
      runId: 'abcdef0123456789abcdef0123456789',
      generatedAt: new Date().toISOString(),
      targetEnvironment: 'staging',
      projectId: VQC_CANONICAL_STAGING.projectId,
      projectNumber: VQC_CANONICAL_STAGING.projectNumber,
      bucket: validStagingBucket,
      firestoreDatabase: '(default)',
      authorizedOwners: { primaryCoachUid, intruderCoachUid },
      fileHashes: {},
      scopedIds: {
        gameId: 'vqc_s35_game_abcdef0123456789abcdef0123456789',
        clipId: 'vqc_s35_clip_abcdef0123456789abcdef0123456789',
        snapId: 'vqc_s35_snap_abcdef0123456789abcdef0123456789',
        rawObsId: 'vqc_s35_rawobs_abcdef0123456789abcdef0123456789',
        tacticalAnalysisId: 'vqc_s35_tac_abcdef0123456789abcdef0123456789',
        gcsArtifactRefId: 'vqc_s35_gcsref_abcdef0123456789abcdef0123456789',
        outboxEventId: 'vqc_s35_outbox_abcdef0123456789abcdef0123456789',
        objectLockKey: 'lock_abcdef0123456789abcdef0123456789',
        deletionPlanId: 'del_abcdef0123456789abcdef0123456789'
      },
      scopedGcsPaths: ['vqc-film/users/*'] // ILLEGAL WILDCARD
    };

    assert.throws(
      () => validateS35ExecutionManifest(badManifest),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'MANIFEST_INVALID');
        assert(err.message.includes('wildcard'));
        return true;
      }
    );
  });

  it('8. Blocks execution without fresh single-use human authorization token', () => {
    const env = createValidEnv();
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    // Missing token
    assert.throws(
      () => validateStagingPreflight({ env, manifest, operatorToken: undefined }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        return true;
      }
    );

    // Recycled S2 token
    assert.throws(
      () =>
        validateStagingPreflight({
          env,
          manifest,
          operatorToken: 'I_AUTHORIZE_S2_SYNTHETIC_STAGING_WRITES'
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        assert(err.message.includes('Recycled'));
        return true;
      }
    );

    // Deprecated S3.5 unhomologated token
    assert.throws(
      () =>
        validateStagingPreflight({
          env,
          manifest,
          operatorToken: 'VQC-STAGING-AUTH-20261023-HOMOLOG-S35-SINGLE-USE-TOKEN-771'
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'OPERATOR_AUTH_MISSING_OR_RECYCLED');
        return true;
      }
    );
  });

  it('9. Blocks live execution when staging GCS bucket is not provisioned (zero auto-creation)', () => {
    const env = createValidEnv();
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    // Cloud discovery returned empty array (0 buckets exist in staging)
    assert.throws(
      () =>
        validateStagingPreflight({
          env,
          manifest,
          operatorToken: validToken,
          discoveredGcsBuckets: [] // 0 buckets
        }),
      (err: unknown) => {
        assert(err instanceof StagingPreflightError);
        assert.equal(err.code, 'BUCKET_NOT_PROVISIONED');
        assert(err.message.includes('Automatic bucket creation is strictly forbidden'));
        return true;
      }
    );
  });

  it('10. Validates keyless impersonated ADC credentials for staging service account', () => {
    const validAdc = createValidAdc();
    assert.doesNotThrow(() => checkS35ImpersonatedADC(validAdc));

    // Rejects credentials containing private_key (not keyless impersonation)
    const withKey = { ...validAdc, private_key: '-----BEGIN ' + 'PRIVATE KEY-----' };
    assert.throws(() => checkS35ImpersonatedADC(withKey), /CREDENTIALS_REJECTED/);

    // Rejects credentials impersonating production service account
    const wrongSa = {
      ...validAdc,
      service_account_impersonation_url:
        'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/sa@analise-de-videos-vqc.iam.gserviceaccount.com:generateAccessToken'
    };
    assert.throws(() => checkS35ImpersonatedADC(wrongSa), /CREDENTIALS_REJECTED/);
  });

  it('11. Confirms VQC_S3_5_STAGING_PREFLIGHT_READY when offline simulated or mock bucket provided', () => {
    const env = createValidEnv();
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });
    const adcObject = createValidAdc();

    const report = evaluateStagingPreflightScope({
      env,
      manifest,
      operatorToken: validToken,
      adcObject,
      allowOfflineMockBucket: true
    });

    assert.equal(report.verdict, 'VQC_S3_5_STAGING_PREFLIGHT_READY');
    assert.equal(report.preflightValid, true);
    assert.equal(report.operationalBlocked, false);
    assert.equal(report.blockReasons.length, 0);
  });

  it('12. Confirms VQC_S3_5_STAGING_SCOPE_BLOCKED when live GCS bucket is not provisioned on GCP', () => {
    const env = createValidEnv();
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });
    const adcObject = createValidAdc();

    const report = evaluateStagingPreflightScope({
      env,
      manifest,
      operatorToken: validToken,
      adcObject,
      discoveredGcsBuckets: [] // Represents actual read-only GCP check
    });

    assert.equal(report.verdict, 'VQC_S3_5_STAGING_SCOPE_BLOCKED');
    assert.equal(report.preflightValid, false);
    assert.equal(report.operationalBlocked, true);
    assert.equal(report.details.bucketStatus, 'MISSING_UNPROVISIONED');
    assert(report.blockReasons.some(r => r.includes('not provisioned')));
  });

  it('13. Manifest-scoped cleanup enforces exact ID match and rejects unmanifested deletions', () => {
    const manifest = createS35ExecutionManifest({
      bucket: validStagingBucket,
      primaryCoachUid,
      intruderCoachUid
    });

    const allManifestDocIds = Object.values(manifest.scopedIds);
    const allManifestGcsPaths = manifest.scopedGcsPaths;

    // Successful cleanup: exactly manifest IDs
    const cleanResult = verifyManifestScopedCleanup(
      manifest,
      allManifestDocIds,
      allManifestGcsPaths
    );
    assert.equal(cleanResult.success, true);
    assert.equal(cleanResult.illegalDeletions.length, 0);
    assert.equal(cleanResult.uncleanedDocIds.length, 0);

    // Illegal deletion attempt: an ID not present in manifest
    const illegalResult = verifyManifestScopedCleanup(
      manifest,
      [...allManifestDocIds, 'some_unrelated_game_id'],
      allManifestGcsPaths
    );
    assert.equal(illegalResult.success, false);
    assert.equal(illegalResult.illegalDeletions.length, 1);
    assert(illegalResult.illegalDeletions[0].includes('some_unrelated_game_id'));

    // Incomplete cleanup attempt: missed one document
    const missedResult = verifyManifestScopedCleanup(
      manifest,
      allManifestDocIds.slice(1),
      allManifestGcsPaths
    );
    assert.equal(missedResult.success, false);
    assert.equal(missedResult.uncleanedDocIds.length, 1);
  });
});
