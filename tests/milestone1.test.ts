import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createUnanalyzedSnap, buildClassificationEvidenceMap, SnapMaster } from '../server/types/football';
import {
  FilmTaggerResponseSchema,
  TacticalAnalystResponseSchema,
  QCValidatorResponseSchema
} from '../server/schemas/footballSchemas';
import { CloudStorageService } from '../server/services/cloudStorageService';
import {
  CANONICAL_SNAP_FRAME_SPECS,
  VideoProcessingService
} from '../server/services/videoProcessingService';
import { TendencyEngine } from '../server/analytics/tendencyEngine';
import { VulnerabilityEngine } from '../server/analytics/vulnerabilityEngine';
import { DEFAULT_ENGINE_CONFIG } from '../server/db/engineConfig';
import { INITIAL_RULE_LIBRARY } from '../server/db/ruleLibrarySeed';
import { requireAuth } from '../server/middleware/authMiddleware';

describe('VQC Production Migration — Milestone 1 Verification Suite', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('enforces Zero-Fabrication Invariant on newly created snaps (createUnanalyzedSnap)', () => {
    const snap = createUnanalyzedSnap({
      snapId: 'TEST-S001',
      gameId: 'GAME-001',
      clipId: 'CLIP-001',
      ownerId: 'coach_uid_123',
      clipFile: 'All22_Clip_001.mp4',
      opponent: 'Georgia Tech',
      targetUnit: 'DEFENSE'
    });

    // No fabricated football values (11P, Trips, OVER, 4-2-5 NICKEL, 2-HIGH, 4-MAN) may exist before analysis
    assert.equal(snap.offensivePersonnel, 'UNKNOWN');
    assert.equal(snap.formationFamily, 'UNKNOWN');
    assert.equal(snap.formation, 'UNKNOWN');
    assert.equal(snap.backfield, 'UNKNOWN');
    assert.equal(snap.motion, 'UNKNOWN');
    assert.equal(snap.playType, 'UNKNOWN');
    assert.equal(snap.defensivePersonnel, 'UNKNOWN');
    assert.equal(snap.front, 'UNKNOWN');
    assert.equal(snap.shellPre, 'UNKNOWN');
    assert.equal(snap.coverage, 'UNKNOWN');
    assert.equal(snap.pressureType, 'UNKNOWN');
    assert.equal(snap.resultType, 'UNKNOWN');

    // Quantitative fields default to null until measured
    assert.equal(snap.quarter, null);
    assert.equal(snap.down, null);
    assert.equal(snap.distance, null);
    assert.equal(snap.yardLine, null);
    assert.equal(snap.boxCount, null);
    assert.equal(snap.pressureCount, null);
    assert.equal(snap.yardsGained, null);
    assert.equal(snap.success, null);
    assert.equal(snap.explosive, null);

    // Unanalyzed snaps must never enter analytics denominators
    assert.equal(snap.qcStatus, 'UPLOADED');
    assert.equal(snap.useInAnalytics, 'NO');
    assert.equal(snap.analyticsWeight, 0);
  });

  it('defines 24 canonical high-density frame offsets around snapMomentSeconds (the original 12 are kept)', () => {
    assert.equal(CANONICAL_SNAP_FRAME_SPECS.length, 24);
    const offsets = CANONICAL_SNAP_FRAME_SPECS.map((s) => s.offsetFromSnapSeconds);
    assert.deepEqual(offsets, [-2.0, -1.75, -1.5, -1.25, -1.0, -0.75, -0.5, -0.25, 0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 1.0, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 3.5, 4.0]);
    for (const original of [-1.5, -0.75, -0.25, 0, 0.125, 0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0]) assert.ok(offsets.includes(original), String(original));
    assert.equal(offsets.filter((o) => o < 0).length, 8, 'eight pre-snap stills: the formation is read from them');
  });

  it('verifies real ffmpeg and ffprobe binaries are installed and executable via VideoProcessingService', async () => {
    const availability = await VideoProcessingService.checkAvailability();
    assert.equal(availability.available, true, `Expected ffmpeg/ffprobe available, got error: ${availability.error}`);
    assert.ok(availability.ffmpegVersion && availability.ffmpegVersion.includes('ffmpeg version'));
    assert.ok(availability.ffprobeVersion && availability.ffprobeVersion.includes('ffprobe version'));
  });

  it('builds canonical GCS object paths and refuses silent DEV_LOCAL_STORAGE fallback when GCS_BUCKET is unset', async () => {
    delete process.env.GCS_BUCKET;
    delete process.env.GCS_BUCKET_NAME;
    delete process.env.VQC_STORAGE_BUCKET;

    const status = CloudStorageService.getStatus();
    assert.equal(status.isConfigured, false);
    assert.equal(status.storageMode, 'MISCONFIGURED');

    await assert.rejects(
      async () => {
        await CloudStorageService.createResumableUploadSession({
          userId: 'coach_1',
          gameId: 'GAME-1',
          clipId: 'CLIP-1',
          originalFilename: 'Wide_01.mp4',
          mimeType: 'video/mp4',
          sizeBytes: 40 * 1024 * 1024
        });
      },
      /Missing required GCS_BUCKET/i
    );

    const clipPath = CloudStorageService.buildSnapClipObjectPath({
      userId: 'coach_1',
      gameId: 'GAME-1',
      snapId: 'SNAP-1'
    });
    assert.equal(clipPath, 'vqc-film/users/coach_1/games/GAME-1/snaps/SNAP-1/clip.mp4');

    const framePath = CloudStorageService.buildSnapFrameObjectPath({
      userId: 'coach_1',
      gameId: 'GAME-1',
      snapId: 'SNAP-1',
      frameIndex: 3
    });
    assert.equal(framePath, 'vqc-film/users/coach_1/games/GAME-1/snaps/SNAP-1/frames/frame_04.jpg');
  });

  it('validates Zod schemas for Film Tagger, Tactical Analyst, and QC Validator with UNKNOWN/null support', () => {
    const validTagger = FilmTaggerResponseSchema.safeParse({
      filmAngle: 'ENDZONE',
      filmQuality: 'CLEAN',
      offensivePersonnel: '12P',
      formationFamily: 'ACE',
      formation: 'Ace Pair',
      backfield: 'PISTOL',
      motion: 'NONE',
      formationGeometry: {
        classificationMoment: 'AT_SNAP',
        preMotionDistribution: '2X2',
        atSnapDistribution: '2X2',
        eligibleLeft: 2,
        eligibleRight: 2,
        backfieldEligibleCount: 1,
        attachedEligibleLeft: 1,
        attachedEligibleRight: 1,
        detachedEligibleLeft: 1,
        detachedEligibleRight: 1,
        emptyBackfield: false,
        tripsSide: 'NONE',
        bunchSide: 'NONE',
        stackSide: 'NONE',
        nubSide: 'NONE',
        presentation: 'NORMAL',
        evidenceFrameIndices: [0, 1, 2],
        confidence: 'HIGH',
        notes: []
      },
      defensivePersonnel: 'UNKNOWN',
      front: 'TITE',
      boxCount: 7,
      dlTechniques: '4i-0-4i',
      shellPre: 'UNKNOWN',
      rotation: 'UNKNOWN',
      playType: 'RUN',
      runFamily: 'INSIDE ZONE',
      passConcept: 'UNKNOWN',
      protection: 'UNKNOWN',
      pressureType: '4-MAN',
      pressureCount: 4,
      resultType: 'RUN_GAIN',
      yardsGained: null,
      confidence: 'HIGH',
      observations: [
        {
          phase: 'PRE-SNAP',
          unit: 'DEFENSE',
          observationType: 'FRONT_ALIGNMENT',
          observedFact: 'Interior DL aligned in 4i-0-4i Tite front.',
          confidence: 'CONFIRMED'
        }
      ],
      limitations: ['Endzone angle cuts off defensive backs; shell and coverage marked UNKNOWN.']
    });
    assert.equal(validTagger.success, true);

    const validTactical = TacticalAnalystResponseSchema.safeParse({
      primaryCoverageHypothesis: 'UNKNOWN',
      primaryCoverageConfidence: 'UNKNOWN',
      uncertaintyReason: 'Endzone camera angle does not show secondary.',
      primaryFrontHypothesis: 'TITE',
      primaryRunConceptHypothesis: 'INSIDE ZONE',
      primaryPassConceptHypothesis: 'UNKNOWN',
      schemeWin: false,
      executionWin: false,
      opponentError: false,
      observedAction: '4i-0-4i pinched interior gaps',
      resultingConflict: 'A and B gaps compressed',
      breakdownType: 'LEVERAGE',
      gamePlanNote: 'Avoid Inside Zone vs Tite without Pin & Pull constraint.'
    });
    assert.equal(validTactical.success, true);

    const validQC = QCValidatorResponseSchema.safeParse({
      formationRecount: {
        classificationMoment: 'AT_SNAP',
        preMotionDistribution: '2X2',
        atSnapDistribution: '2X2',
        eligibleLeft: 2,
        eligibleRight: 2,
        backfieldEligibleCount: 1,
        attachedEligibleLeft: 1,
        attachedEligibleRight: 1,
        detachedEligibleLeft: 1,
        detachedEligibleRight: 1,
        emptyBackfield: false,
        tripsSide: 'NONE',
        bunchSide: 'NONE',
        stackSide: 'NONE',
        nubSide: 'NONE',
        presentation: 'NORMAL',
        evidenceFrameIndices: [0, 1, 2],
        confidence: 'HIGH',
        notes: []
      },
      evidenceConflict: false,
      classificationConflict: false,
      cameraLimitation: true,
      assignmentAssumption: false,
      resultBias: false,
      confidenceInflation: false,
      concerns: ['Endzone camera angle limits coverage visibility; UNKNOWN properly preserved.'],
      recommendedAction: 'LOWER_CONFIDENCE',
      adjustedConfidence: 'MEDIUM',
      comment: 'Front is confirmed; coverage appropriately marked UNKNOWN.'
    });
    assert.equal(validQC.success, true);
  });

  it('rejects unauthenticated requests in requireAuth middleware (no coach_vqc_default fallback)', async () => {
    const req: any = { headers: {}, query: {} };
    let statusCode = 200;
    let bodyPayload: any = null;
    const res: any = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: any) {
        bodyPayload = payload;
        return this;
      }
    };
    let nextCalled = false;

    await requireAuth(req, res, () => {
      nextCalled = true;
    });

    assert.equal(nextCalled, false);
    assert.equal(statusCode, 401);
    assert.match(bodyPayload?.error || '', /Authentication required/i);
  });

  it('computes deterministic V5 Pattern Score, Identifiable Denominators, and VPS', () => {
    const score = TendencyEngine.calculatePatternScore(8, 0.75, 1.5);
    // sample = min(40, 8*5)=40, rate = min(35, 0.75*50)=35, lift = min(25, (1.5-1)*50)=25 => 100
    assert.equal(score, 100);

    const vpsResult = VulnerabilityEngine.calculateVPS(5, 4, 5, 4);
    assert.equal(vpsResult.vps, 18);
    assert.equal(vpsResult.priority, 'PRIMARY GAME PLAN TARGET');

    // Verify UNKNOWN coverage snaps are excluded from coverage denominator
    const baseSnap = createUnanalyzedSnap({
      snapId: 'S1',
      gameId: 'G1',
      ownerId: 'coach_uid_123',
      clipFile: 'All22_Clip_001.mp4',
      opponent: 'Georgia Tech',
      targetUnit: 'DEFENSE'
    });

    const makeVerifiedSnap = (overrides: Partial<SnapMaster>): SnapMaster => {
      const merged: SnapMaster = {
        ...baseSnap,
        finalConfidence: 'HIGH',
        ...overrides
      };
      merged.classificationEvidence = buildClassificationEvidenceMap(merged, 'TACTICAL_ANALYST');
      return merged;
    };

    const snaps: SnapMaster[] = [
      makeVerifiedSnap({
        snapId: 'S1',
        offensivePersonnel: '11P',
        coverage: 'COVER 3 SKY',
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES'
      }),
      makeVerifiedSnap({
        snapId: 'S2',
        offensivePersonnel: '11P',
        coverage: 'COVER 3 SKY',
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES'
      }),
      makeVerifiedSnap({
        snapId: 'S3',
        offensivePersonnel: '11P',
        coverage: 'COVER 3 SKY',
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES'
      }),
      makeVerifiedSnap({
        snapId: 'S4',
        offensivePersonnel: '11P',
        coverage: 'UNKNOWN', // Endzone clip where coverage is UNKNOWN -> must NOT dilute denominator!
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES'
      })
    ];

    const tendencies = TendencyEngine.computeTendencies(
      snaps,
      INITIAL_RULE_LIBRARY,
      DEFAULT_ENGINE_CONFIG,
      'Georgia Tech'
    );

    const persCov = tendencies.find(
      (t) => t.primaryDimension === 'Personnel → Coverage' && t.condition1Value === '11P'
    );
    assert.ok(persCov, 'Expected Personnel → Coverage tendency for 11P');
    assert.equal(persCov.numeratorN, 3);
    assert.equal(persCov.denominatorN, 3); // S4 (UNKNOWN) excluded from denominator!
    assert.equal(persCov.rate, 1);
  });
});
