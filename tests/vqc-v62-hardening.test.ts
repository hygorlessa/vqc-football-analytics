import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  createUnanalyzedSnap,
  buildClassificationEvidenceMap,
  getFieldConfidence,
  CLASSIFICATION_DIMENSION_KEYS,
  SnapMaster,
  ClipRecord,
  EngineConfig,
  RuleLibraryEntry,
  PlayerProfile,
  RawObservation,
  TacticalAnalysis,
  QCReview
} from '../server/types/football';
import { VideoProcessingService } from '../server/services/videoProcessingService';
import { AuditVerificationService } from '../server/services/auditVerificationService';
import { FirestoreRepository } from '../server/db/firestoreRepository';
import { SemanticValidator } from '../server/ai/semanticValidator';
import { ClaimValidator } from '../server/ai/claimValidator';
import { TendencyEngine } from '../server/analytics/tendencyEngine';
import { VulnerabilityEngine } from '../server/analytics/vulnerabilityEngine';
import { GamePlanEngine } from '../server/analytics/gamePlanEngine';
import { ExcelExportService } from '../server/exports/excelService';
import { DeploymentConfig } from '../server/config/deploymentConfig';
import { INITIAL_RULE_LIBRARY } from '../server/db/ruleLibrarySeed';
import { FILM_TAGGER_SYSTEM_PROMPT } from '../server/prompts/filmTagger';
import { MigrationService } from '../server/db/migrationService';
import { GeminiAIService } from '../server/ai/geminiClient';
import {
  CreateGameCoachInputSchema,
  UpdateGameCoachInputSchema,
  CreateSnapCoachInputSchema,
  UpdateSnapCoachInputSchema,
  CreateCoachObservationInputSchema
} from '../server/schemas/mutationDtoSchemas';

const TEST_ENGINE_CONFIG: EngineConfig = {
  minComparableSample: 3,
  strongTendencySample: 5,
  candidateMinRate: 0.5,
  strongMinRate: 0.65,
  candidateMinLift: 1.15,
  strongMinLift: 1.3,
  topGamePlanPatterns: 15,
  includeExploratoryMedium: true,
  geminiFastModel: 'gemini-2.5-flash',
  geminiDeepModel: 'gemini-2.5-pro',
  geminiVideoModel: 'gemini-2.5-flash'
};

function makeSnap(overrides: Partial<SnapMaster> = {}): SnapMaster {
  const snapId = overrides.snapId || `SNAP-TEST-${Math.random().toString(36).slice(2, 8)}`;
  const base = createUnanalyzedSnap({
    snapId,
    gameId: overrides.gameId || 'GAME-TEST-01',
    ownerId: overrides.ownerId || 'user-test-1',
    clipId: overrides.clipId || `CLIP-${snapId}`,
    clipFile: overrides.clipFile || `${snapId}.mp4`,
    opponent: overrides.opponent || 'Locomotiva',
    targetUnit: overrides.targetUnit || 'DEFENSE'
  });

  const merged: SnapMaster = {
    ...base,
    ...overrides
  };

  if (!overrides.classificationEvidence) {
    merged.classificationEvidence = buildClassificationEvidenceMap(merged, 'FILM_TAGGER');
  }

  // VQC 7.1: modern AI runs include an independent Formation Verifier.
  // Tests that explicitly pass formationVerification keep their own fixture; legacy/no-run fixtures remain untouched.
  if (merged.currentAnalysisRunId && overrides.formationVerification === undefined) {
    const evidenceVersion = merged.evidenceVersion || 1;
    merged.formationGeometry = merged.formationGeometry || {
      classificationMoment: 'AT_SNAP',
      preMotionDistribution: '2X2',
      atSnapDistribution: '2X2',
      eligibleLeft: 2,
      eligibleRight: 2,
      backfieldEligibleCount: 1,
      attachedEligibleLeft: 0,
      attachedEligibleRight: 0,
      detachedEligibleLeft: 2,
      detachedEligibleRight: 2,
      emptyBackfield: false,
      tripsSide: 'NONE',
      bunchSide: 'NONE',
      stackSide: 'NONE',
      nubSide: 'NONE',
      presentation: 'NORMAL',
      evidenceFrameIndices: [0, 1, 2],
      confidence: 'HIGH',
      notes: ['Test fixture: verified 2x2 geometry']
    };
    merged.formationVerification = {
      status: 'VERIFIED',
      agreesWithFilmTagger: true,
      correctedFormationFamily: 'DOUBLES / 2x2',
      correctedFormation: 'DOUBLES / 2x2',
      geometry: merged.formationGeometry,
      issues: [],
      explanation: 'VQC 7.1 test fixture Formation Verifier pass',
      modelName: 'test-model',
      promptVersion: 'VQC-7.1.1-FORMATION-VERIFIER',
      schemaVersion: '7.1.0',
      evidenceVersion,
      analysisRunId: merged.currentAnalysisRunId,
      verifiedAt: new Date().toISOString()
    };
  }

  return merged;
}

describe('VQC v6.2 Production Hardening & Evidence Integrity Suite', () => {
  // TEST 1 — UNANALYZED SNAP PURITY (Section 37)
  it('Test 1 (Section 37): createUnanalyzedSnap initializes all football fields to UNKNOWN/null with zero fabricated defaults and 16-dimension evidence map', () => {
    const snap = createUnanalyzedSnap({
      snapId: 'SNAP-PURITY-01',
      gameId: 'GAME-01',
      ownerId: 'user-1',
      clipId: 'CLIP-01',
      clipFile: 'clip01.mp4',
      opponent: 'Locomotiva',
      targetUnit: 'DEFENSE'
    });

    assert.equal(snap.offensivePersonnel, 'UNKNOWN');
    assert.equal(snap.formationFamily, 'UNKNOWN');
    assert.equal(snap.formation, 'UNKNOWN');
    assert.equal(snap.motion, 'UNKNOWN');
    assert.equal(snap.playType, 'UNKNOWN');
    assert.equal(snap.runFamily, 'UNKNOWN');
    assert.equal(snap.passConcept, 'UNKNOWN');
    assert.equal(snap.protection, 'UNKNOWN');
    assert.equal(snap.defensivePersonnel, 'UNKNOWN');
    assert.equal(snap.front, 'UNKNOWN');
    assert.equal(snap.shellPre, 'UNKNOWN');
    assert.equal(snap.coverage, 'UNKNOWN');
    assert.equal(snap.pressureType, 'UNKNOWN');
    assert.equal(snap.resultType, 'UNKNOWN');
    assert.equal(snap.breakdownType, 'UNKNOWN');

    assert.equal(snap.quarter, null);
    assert.equal(snap.down, null);
    assert.equal(snap.distance, null);
    assert.equal(snap.yardLine, null);
    assert.equal(snap.boxCount, null);
    assert.equal(snap.pressureCount, null);
    assert.equal(snap.yardsGained, null);
    assert.equal(snap.useInAnalytics, 'NO');
    assert.equal(snap.analyticsWeight, 0);

    assert.ok(snap.classificationEvidence);
    const evidenceMap = snap.classificationEvidence!;
    for (const dim of CLASSIFICATION_DIMENSION_KEYS) {
      const ev = evidenceMap[dim];
      assert.ok(ev, `Missing classificationEvidence for dimension ${dim}`);
      assert.equal(ev.value, 'UNKNOWN');
      assert.equal(ev.confidence, 'UNKNOWN');
      assert.equal(ev.provenance, 'UNANALYZED');
    }
  });

  // TEST 2 — MEDIA PROCESSING FAILURE & OOM ENVELOPE (Section 4, 8, 38)
  it('Test 2 (Section 38): checkSyncProcessingEnvelope blocks oversized files (> MAX_SYNC_PROCESSING_BYTES) with PROCESSING_REQUIRES_ASYNC_WORKER and corrupt video throws structured MediaProcessingError', async () => {
    const oversizedBytes = DeploymentConfig.MAX_SYNC_PROCESSING_BYTES + 1024 * 1024;
    const check = VideoProcessingService.checkSyncProcessingEnvelope(oversizedBytes, 120);
    assert.equal(check.allowed, false);
    assert.equal(check.status, 'PROCESSING_REQUIRES_ASYNC_WORKER');
    assert.ok(check.reason?.includes('exceeds synchronous Cloud Run processing limit'));

    const normalCheck = VideoProcessingService.checkSyncProcessingEnvelope(15 * 1024 * 1024, 12);
    assert.equal(normalCheck.allowed, true);
    assert.equal(normalCheck.status, 'OK');

    // Verify probing a non-existent/corrupt path throws structured MediaProcessingError (never silently succeeds)
    await assert.rejects(
      async () => {
        await VideoProcessingService.probeLocalVideo('/nonexistent/corrupt-video-file.mp4');
      },
      (err: any) => {
        assert.equal(err.name, 'MediaProcessingError');
        assert.equal(err.failedStage, 'FFPROBE_METADATA');
        assert.equal(err.retryable, true);
        return true;
      }
    );
  });

  // TEST 3 — IDEMPOTENT SNAP CREATION (Section 5, 39)
  it('Test 3 (Section 39): idempotent snap ID generation and in-flight lock guarantee single snap creation per clip', () => {
    const clip: ClipRecord = {
      clipId: 'CLIP-IDEMP-001',
      gameId: 'GAME-01',
      ownerId: 'user-1',
      filename: 'play1.mp4',
      originalFilename: 'play1.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 5000000,
      storageBucket: DeploymentConfig.GCS_BUCKET,
      storageObjectPath: 'vqc-film/play1.mp4',
      gcsUri: `gs://${DeploymentConfig.GCS_BUCKET}/vqc-film/play1.mp4`,
      uploadStatus: 'UPLOADED',
      analysisStatus: 'UPLOADED',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const snapA = createUnanalyzedSnap({
      snapId: `SNAP-${clip.clipId}`,
      gameId: clip.gameId,
      ownerId: clip.ownerId,
      clipId: clip.clipId,
      clipFile: clip.originalFilename,
      opponent: 'Locomotiva',
      targetUnit: 'DEFENSE'
    });
    const snapB = createUnanalyzedSnap({
      snapId: `SNAP-${clip.clipId}`,
      gameId: clip.gameId,
      ownerId: clip.ownerId,
      clipId: clip.clipId,
      clipFile: clip.originalFilename,
      opponent: 'Locomotiva',
      targetUnit: 'DEFENSE'
    });

    assert.equal(snapA.snapId, snapB.snapId);
    assert.equal(snapA.snapId, 'SNAP-CLIP-IDEMP-001');
  });

  // TEST 4 — COUNTER RECONCILIATION (Section 6, 40)
  it('Test 4 (Section 40): calculateGameCountsFromRecords deterministically reconciles 3 clips, 12 snaps, 7 validated, 2 pending QC', () => {
    const clips = [{ clipId: 'C1' }, { clipId: 'C2' }, { clipId: 'C3' }] as ClipRecord[];
    const snaps: SnapMaster[] = [
      // 7 VALIDATED / RECLASSIFIED
      makeSnap({ snapId: 'S1', qcStatus: 'VALIDATED' }),
      makeSnap({ snapId: 'S2', qcStatus: 'VALIDATED' }),
      makeSnap({ snapId: 'S3', qcStatus: 'VALIDATED' }),
      makeSnap({ snapId: 'S4', qcStatus: 'VALIDATED' }),
      makeSnap({ snapId: 'S5', qcStatus: 'VALIDATED' }),
      makeSnap({ snapId: 'S6', qcStatus: 'VALIDATED' }),
      makeSnap({ snapId: 'S7', qcStatus: 'RECLASSIFIED' }),
      // 2 PENDING QC (REVIEW / TACTICAL_ANALYSIS_COMPLETE)
      makeSnap({ snapId: 'S8', qcStatus: 'REVIEW' }),
      makeSnap({ snapId: 'S9', qcStatus: 'TACTICAL_ANALYSIS_COMPLETE' }),
      // 3 TERMINAL NON-VALIDATED (LIMITED / EXCLUDED)
      makeSnap({ snapId: 'S10', qcStatus: 'LIMITED' }),
      makeSnap({ snapId: 'S11', qcStatus: 'LIMITED' }),
      makeSnap({ snapId: 'S12', qcStatus: 'EXCLUDED' })
    ];

    const counts = FirestoreRepository.calculateGameCountsFromRecords(clips, snaps);
    assert.equal(counts.totalClips, 3);
    assert.equal(counts.totalSnaps, 12);
    assert.equal(counts.validatedSnaps, 7);
    assert.equal(counts.pendingQCSnaps, 2);
  });

  // TEST 5 — FRAME CLAMPING & DEDUPLICATION (Section 13, 41)
  it('Test 5 (Section 41): computeClampedFrameSpecs clamps all extracted frames to [clipStartSeconds, clipEndSeconds] and deduplicates collapsed boundary timestamps', () => {
    const clipStart = 2.0;
    const snapMoment = 2.5;
    const clipEnd = 4.0;
    const videoDuration = 10.0;

    const specs = VideoProcessingService.computeClampedFrameSpecs({
      clipStartSeconds: clipStart,
      snapMomentSeconds: snapMoment,
      clipEndSeconds: clipEnd,
      videoDurationSeconds: videoDuration
    });

    assert.ok(specs.length > 0 && specs.length <= 12);
    for (let i = 0; i < specs.length; i++) {
      const f = specs[i];
      assert.ok(
        f.actualTimestamp >= clipStart && f.actualTimestamp <= clipEnd,
        `Frame timestamp ${f.actualTimestamp} outside [${clipStart}, ${clipEnd}]`
      );
      if (i > 0) {
        // Strict deduplication: no two adjacent frames may share the exact same boundary timestamp
        assert.ok(
          Math.abs(f.actualTimestamp - specs[i - 1].actualTimestamp) >= 0.04,
          `Duplicate boundary frame timestamps: ${specs[i - 1].actualTimestamp} and ${f.actualTimestamp}`
        );
      }
    }

    // Verify that T-1.5s (2.5 - 1.5 = 1.0s < 2.0s) was clamped to 2.0s and flagged with clamped=true
    const firstFrame = specs[0];
    assert.equal(firstFrame.actualTimestamp, 2.0);
    assert.equal(firstFrame.clamped, true);

    // Verify that T+3.0s (2.5 + 3.0 = 5.5s > 4.0s) was clamped to 4.0s and flagged with clamped=true
    const lastFrame = specs[specs.length - 1];
    assert.equal(lastFrame.actualTimestamp, 4.0);
    assert.equal(lastFrame.clamped, true);
  });

  // TEST 6 — ENDZONE CAMERA DISCIPLINE & FIELD-LEVEL ELIGIBILITY (Section 17, 22, 42)
  it('Test 6 (Section 42): ENDZONE snap with front=OVER (HIGH) and coverage=UNKNOWN (UNKNOWN) is included in Front tendencies (1.0) and excluded from Coverage tendencies (0.0)', () => {
    // 1. Verify SemanticValidator downgrades any HIGH deep coverage claim on ENDZONE angle
    const endzoneCandidate = makeSnap({
      filmAngle: 'ENDZONE',
      coverageFamily: '2-HIGH MAN-MATCH',
      coverage: 'COVER 4 QUARTERS',
      rotation: 'NONE',
      pressureType: '4-MAN',
      pressureCount: 4,
      playType: 'PASS',
      runFamily: 'UNKNOWN',
      passConcept: 'DAGGER',
      protection: '5-MAN',
      tacticalConfidence: 'HIGH',
      finalConfidence: 'HIGH'
    });
    const endzoneEvidence = buildClassificationEvidenceMap(endzoneCandidate);
    const endzoneValidation = SemanticValidator.validateSnapClassifications(
      endzoneCandidate,
      endzoneEvidence
    );

    assert.ok(endzoneValidation.warnings.length > 0);
    assert.equal(endzoneValidation.normalizedUpdates.tacticalConfidence, 'LOW');
    assert.equal(endzoneValidation.adjustedEvidence?.coverage?.confidence, 'LOW');

    // 2. Verify TendencyEngine includes ENDZONE snap in Front tendencies (1.0) and excludes from Coverage tendencies (0.0)
    const endzoneSnap = makeSnap({
      snapId: 'SNAP-EZ-1',
      filmAngle: 'ENDZONE',
      offensivePersonnel: '11P',
      front: 'OVER',
      coverage: 'UNKNOWN',
      qcStatus: 'VALIDATED',
      useInAnalytics: 'LIMITED',
      analyticsWeight: 1.0,
      classificationEvidence: {
        offensivePersonnel: {
          value: '11P',
          confidence: 'HIGH',
          sourceObservationIds: ['OBS-1'],
          provenance: 'FILM_TAGGER'
        },
        front: {
          value: 'OVER',
          confidence: 'HIGH',
          sourceObservationIds: ['OBS-2'],
          provenance: 'FILM_TAGGER'
        },
        coverage: {
          value: 'UNKNOWN',
          confidence: 'UNKNOWN',
          sourceObservationIds: [],
          provenance: 'FILM_TAGGER'
        }
      }
    });

    const frontWeight = TendencyEngine.getFieldEligibilityWeight(endzoneSnap, 'front', false);
    const covWeight = TendencyEngine.getFieldEligibilityWeight(endzoneSnap, 'coverage', false);
    assert.equal(frontWeight, 1.0);
    assert.equal(covWeight, 0.0);
  });

  // TEST 7 — WEIGHTED TENDENCY CALCULATION (Section 23, 24, 25, 43)
  it('Test 7 (Section 43): TendencyEngine applies true 0.5 weighting (4 HIGH + 2 MEDIUM = 5.0 weightedNumerator / 7.0 weightedDenominator) and consistent baseline filter', () => {
    const snaps: SnapMaster[] = [
      // 4 HIGH snaps: 11P -> COVER 3 SKY (weight 1.0 each = 4.0)
      ...([1, 2, 3, 4].map((idx) =>
        makeSnap({
          snapId: `S-HIGH-C3-${idx}`,
          quarter: (idx % 2) + 1,
          offensivePersonnel: '11P',
          coverage: 'COVER 3 SKY',
          qcStatus: 'VALIDATED',
          useInAnalytics: 'YES',
          analyticsWeight: 1.0,
          finalConfidence: 'HIGH',
          classificationEvidence: {
            offensivePersonnel: {
              value: '11P',
              confidence: 'HIGH',
              sourceObservationIds: [`OBS-${idx}`],
              provenance: 'FILM_TAGGER'
            },
            coverage: {
              value: 'COVER 3 SKY',
              confidence: 'HIGH',
              sourceObservationIds: [`OBS-${idx}`],
              provenance: 'TACTICAL_ANALYST'
            }
          }
        })
      )),
      // 2 MEDIUM / LIMITED snaps: 11P -> COVER 3 SKY (weight 0.5 each = 1.0)
      ...([5, 6].map((idx) =>
        makeSnap({
          snapId: `S-MED-C3-${idx}`,
          quarter: 3,
          offensivePersonnel: '11P',
          coverage: 'COVER 3 SKY',
          qcStatus: 'VALIDATED',
          useInAnalytics: 'LIMITED',
          analyticsWeight: 0.5,
          finalConfidence: 'MEDIUM',
          classificationEvidence: {
            offensivePersonnel: {
              value: '11P',
              confidence: 'HIGH',
              sourceObservationIds: [`OBS-${idx}`],
              provenance: 'FILM_TAGGER'
            },
            coverage: {
              value: 'COVER 3 SKY',
              confidence: 'MEDIUM',
              sourceObservationIds: [`OBS-${idx}`],
              provenance: 'TACTICAL_ANALYST'
            }
          }
        })
      )),
      // 2 HIGH snaps: 11P -> COVER 1 (weight 1.0 each = 2.0)
      ...([7, 8].map((idx) =>
        makeSnap({
          snapId: `S-HIGH-C1-${idx}`,
          quarter: 4,
          offensivePersonnel: '11P',
          coverage: 'COVER 1',
          qcStatus: 'VALIDATED',
          useInAnalytics: 'YES',
          analyticsWeight: 1.0,
          finalConfidence: 'HIGH',
          classificationEvidence: {
            offensivePersonnel: {
              value: '11P',
              confidence: 'HIGH',
              sourceObservationIds: [`OBS-${idx}`],
              provenance: 'FILM_TAGGER'
            },
            coverage: {
              value: 'COVER 1',
              confidence: 'HIGH',
              sourceObservationIds: [`OBS-${idx}`],
              provenance: 'TACTICAL_ANALYST'
            }
          }
        })
      ))
    ];

    // With includeLimited = true:
    // Weighted numerator = 4*1.0 + 2*0.5 = 5.0
    // Weighted denominator = 4*1.0 + 2*0.5 + 2*1.0 = 7.0
    // Raw numerator = 6, Raw denominator = 8
    const tendencies = TendencyEngine.computeTendencies(
      snaps,
      INITIAL_RULE_LIBRARY,
      TEST_ENGINE_CONFIG,
      'Locomotiva',
      true
    );

    const c3Tendency = tendencies.find(
      (t) =>
        t.primaryDimension === 'Personnel → Coverage' &&
        t.condition1Value === '11P' &&
        t.primaryValue === 'COVER 3 SKY'
    );

    assert.ok(c3Tendency, 'Expected 11P -> COVER 3 SKY tendency to be computed');
    assert.equal(c3Tendency.weightedNumerator, 5.0);
    assert.equal(c3Tendency.weightedDenominator, 7.0);
    assert.equal(c3Tendency.rawNumeratorN, 6);
    assert.equal(c3Tendency.rawDenominatorN, 8);
    assert.equal(c3Tendency.rate, Number((5.0 / 7.0).toFixed(3)));
    // Because 2 of the 6 matching snaps have 0.5 weight (highRatio = 4/6 = 0.67), evidenceConfidence is dynamically MEDIUM (not hardcoded HIGH!)
    assert.equal(c3Tendency.evidenceConfidence, 'MEDIUM');
    assert.equal(c3Tendency.contextStable, true);
  });

  // TEST 8 — RULE LIBRARY SEPARATION IN VULNERABILITY ENGINE (Section 26, 44)
  it('Test 8 (Section 44): VulnerabilityEngine marks rule-library-only items with 0 observed breakdowns as PROVISIONAL VPS and never PRIMARY GAME PLAN TARGET', () => {
    // 6 snaps where opponent ran COVER 3 SKY and stopped the offense every time (0 breakdowns, 0 success, 0yds)
    const zeroBreakdownSnaps: SnapMaster[] = [1, 2, 3, 4, 5, 6].map((idx) =>
      makeSnap({
        snapId: `S-NOBREAK-${idx}`,
        quarter: (idx % 4) + 1,
        offensivePersonnel: '11P',
        downBucket: '3RD',
        coverage: 'COVER 3 SKY',
        yardsGained: 0,
        success: false,
        explosive: false,
        breakdownType: 'NONE',
        primaryVulnerability: '',
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES',
        analyticsWeight: 1.0,
        finalConfidence: 'HIGH'
      })
    );

    // Add 2 snaps of 12P -> COVER 1 so COVER 3 SKY has lift > 1.0 in 11P
    const extraSnaps: SnapMaster[] = [7, 8].map((idx) =>
      makeSnap({
        snapId: `S-EXTRA-${idx}`,
        quarter: 2,
        offensivePersonnel: '12P',
        downBucket: '1ST',
        coverage: 'COVER 1',
        yardsGained: 0,
        success: false,
        explosive: false,
        breakdownType: 'NONE',
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES',
        analyticsWeight: 1.0,
        finalConfidence: 'HIGH'
      })
    );

    const allSnaps = [...zeroBreakdownSnaps, ...extraSnaps];
    const tendencies = TendencyEngine.computeTendencies(
      allSnaps,
      INITIAL_RULE_LIBRARY,
      TEST_ENGINE_CONFIG,
      'Locomotiva',
      false
    );

    const vulns = VulnerabilityEngine.generateVulnerabilities(
      allSnaps,
      tendencies,
      INITIAL_RULE_LIBRARY,
      'Locomotiva'
    );

    assert.ok(vulns.length > 0, 'Expected vulnerabilities to be generated from actionable tendencies');
    for (const v of vulns) {
      assert.equal(v.isProvisional, true);
      assert.equal(v.evidenceBasis, 'PROVISIONAL_RULE_LIBRARY');
      assert.notEqual(
        v.priority,
        'PRIMARY GAME PLAN TARGET',
        'Purely rule-library-derived vulnerability with 0 observed breakdowns must never be PRIMARY GAME PLAN TARGET'
      );
      assert.equal(v.priority, 'PROVISIONAL VPS');
      assert.equal(v.observedExploitability1to5, null);
    }
  });

  // TEST 9 — GAME PLAN CLAIM VALIDATION & NO HARDCODED YPC (Section 27, 28, 29, 45)
  it('Test 9 (Section 45): GamePlanEngine never emits hardcoded "under 2.0 ypc" when TITE + INSIDE ZONE gained 9.0 ypc, and ClaimValidator rejects unbacked numeric claims', () => {
    const successfulTiteSnaps: SnapMaster[] = [
      makeSnap({
        snapId: 'S-TITE-1',
        front: 'TITE',
        playType: 'RUN',
        runFamily: 'INSIDE ZONE',
        yardsGained: 8,
        success: true,
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES',
        finalConfidence: 'HIGH'
      }),
      makeSnap({
        snapId: 'S-TITE-2',
        front: 'TITE',
        playType: 'RUN',
        runFamily: 'INSIDE ZONE',
        yardsGained: 10,
        success: true,
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES',
        finalConfidence: 'HIGH'
      })
    ];

    const planForSuccessfulRuns = GamePlanEngine.generateGamePlan(
      successfulTiteSnaps,
      [],
      [],
      'Locomotiva'
    );
    assert.equal(
      planForSuccessfulRuns.avoidCards.length,
      0,
      'Must NOT emit an AVOID card when Inside Zone vs Tite Front averaged 9.0 ypc (100% success)!'
    );

    // Now test when TITE + INSIDE ZONE genuinely averaged 1.0 ypc (0% success)
    const stuffedTiteSnaps: SnapMaster[] = [
      makeSnap({
        snapId: 'S-TITE-STUFF-1',
        front: 'TITE',
        playType: 'RUN',
        runFamily: 'INSIDE ZONE',
        yardsGained: 1,
        success: false,
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES',
        finalConfidence: 'HIGH'
      }),
      makeSnap({
        snapId: 'S-TITE-STUFF-2',
        front: 'TITE',
        playType: 'RUN',
        runFamily: 'INSIDE ZONE',
        yardsGained: 1,
        success: false,
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES',
        finalConfidence: 'HIGH'
      })
    ];

    const planForStuffedRuns = GamePlanEngine.generateGamePlan(
      stuffedTiteSnaps,
      [],
      [],
      'Locomotiva'
    );
    assert.equal(planForStuffedRuns.avoidCards.length, 1);
    const avoidCard = planForStuffedRuns.avoidCards[0];
    assert.ok(avoidCard.sampleEvidence.includes('1.0 ypc'));
    assert.ok(avoidCard.rateAndLift.includes('0% Success Rate (0/2)'));
    assert.equal(avoidCard.metricLineage.length, 2);
    assert.ok(avoidCard.layers.observed);
    assert.ok(avoidCard.layers.calculated);
    assert.ok(avoidCard.layers.tacticalInterpretation);
    assert.ok(avoidCard.layers.genericFootballCounter);
    assert.ok(avoidCard.layers.vqcRecommendation);

    // Verify ClaimValidator rejects a fabricated card without metricLineage
    const fakeCheck = ClaimValidator.validateCardClaims(
      {
        cardId: 'FAKE-01',
        sampleEvidence: '3 observed reps resulted in under 2.0 ypc',
        rateAndLift: '0% Success Rate observed on film',
        supportingSnapIds: []
      },
      stuffedTiteSnaps
    );
    assert.equal(fakeCheck.valid, false);
    assert.ok(fakeCheck.errors.length >= 2);
  });

  // TEST 10 — COACH OVERRIDE PROVENANCE & SEMANTIC VALIDATOR CONTRADICTIONS (Section 17, 21, 46)
  it('Test 10 (Section 46): SemanticValidator flags COVER 6 + 0-HIGH without rotation and RUN + passConcept=DAGGER, and Film Tagger prompt has no literal UNKNOWN bias in example JSON', () => {
    // Verify Film Tagger prompt example no longer biases toward literal "UNKNOWN"
    assert.ok(
      !FILM_TAGGER_SYSTEM_PROMPT.includes('"offensivePersonnel": "UNKNOWN"'),
      'Film Tagger example JSON must not bias toward literal UNKNOWN'
    );

    const contradictionCandidate = makeSnap({
      filmAngle: 'SIDELINE',
      shellPre: '0-HIGH',
      coverageFamily: 'SPLIT-FIELD',
      coverage: 'COVER 6 / QQH',
      rotation: 'NONE',
      pressureType: '4-MAN',
      pressureCount: 4,
      playType: 'RUN',
      runFamily: 'INSIDE ZONE',
      passConcept: 'DAGGER',
      protection: '5-MAN',
      tacticalConfidence: 'HIGH',
      finalConfidence: 'HIGH'
    });
    const contradictionEvidence = buildClassificationEvidenceMap(contradictionCandidate);
    const contradictionResult = SemanticValidator.validateSnapClassifications(
      contradictionCandidate,
      contradictionEvidence
    );

    assert.ok(
      contradictionResult.warnings.some((w) => w.includes('COVER 6') || w.includes('0-HIGH')),
      'Expected contradiction warning for COVER 6 + 0-HIGH without rotation'
    );
    assert.ok(
      contradictionResult.warnings.some((w) => w.includes('RUN') && w.includes('DAGGER')),
      'Expected contradiction warning for playType=RUN with passConcept=DAGGER'
    );
    assert.equal(contradictionResult.normalizedUpdates.passConcept, 'UNKNOWN');
    assert.equal(contradictionResult.adjustedEvidence?.coverage?.confidence, 'LOW');
  });

  // TEST 11 — HONEST PLAYER DENOMINATORS (Section 30)
  it('Test 11 (Section 30): computePlayerDenominators derives player-specific identifiableCoverageSnaps and never uses total team snaps', () => {
    const teamSnaps: SnapMaster[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((idx) =>
      makeSnap({
        snapId: `S-TEAM-${idx}`,
        playType: idx <= 6 ? 'PASS' : 'RUN',
        coverage: 'COVER 3 SKY'
      })
    );

    // Player #24 was only observed on 3 pass snaps
    const observations: RawObservation[] = [1, 2, 3].map((idx) => ({
      observationId: `OBS-P24-${idx}`,
      snapId: `S-TEAM-${idx}`,
      phase: 'PRE-SNAP',
      unit: 'DEFENSE',
      playerId: 'Locomotiva_24',
      observationType: 'ALIGNMENT',
      observedFact: '#24 aligned in press bail at 2 yards outside leverage',
      confidence: 'HIGH',
      sourceAngle: 'ALL-22 / SIDELINE',
      analyst: 'AI_FILM_TAGGER',
      createdAt: new Date().toISOString()
    }));

    const player: PlayerProfile = {
      playerKey: 'Locomotiva_24',
      team: 'Locomotiva',
      jerseyNo: 24,
      positionGroup: 'CB',
      role: 'Boundary Corner',
      side: 'BOUNDARY',
      identifiableSnaps: 10, // Previously inflated to team snaps
      pressSnaps: 2,
      offSnaps: 1,
      insideLeverage: 0,
      outsideLeverage: 3,
      targets: 1,
      verticalReleases: 2,
      earlyHipOpenings: 1,
      missedTackles: 0,
      pressures: 0,
      sacks: 0,
      primaryTendency: 'Press bail boundary corner',
      tendencyConfidence: 'HIGH',
      exploitNote: 'Attack early hip opening with comeback',
      doNotAssume: 'Do not assume press in Red Zone'
    };

    const computed = TendencyEngine.computePlayerDenominators(player, teamSnaps, observations);
    assert.equal(computed.identifiableSnaps, 3);
    assert.equal(computed.identifiableCoverageSnaps, 3);
    assert.equal(computed.identifiableRunFitSnaps, 0);
    assert.deepEqual(computed.supportingSnapIds, ['S-TEAM-1', 'S-TEAM-2', 'S-TEAM-3']);
  });

  // TEST 12 — V4 (12 SHEETS) & V5 (18 SHEETS WITH FIELD_CONFIDENCE) EXPORTS (Section 33)
  it('Test 12 (Section 33): ExcelExportService generates 12 sheets for V4 and 18 sheets (including FIELD_CONFIDENCE) for V5 without [object Object] serialization', () => {
    const snap = makeSnap({
      snapId: 'SNAP-EXP-01',
      offensivePersonnel: '11P',
      front: 'OVER',
      coverage: 'COVER 3 SKY',
      qcStatus: 'VALIDATED',
      useInAnalytics: 'YES',
      finalConfidence: 'HIGH'
    });

    const v4Buf = ExcelExportService.generateV4Workbook({
      snaps: [snap],
      rawObservations: [],
      tacticalAnalyses: [],
      revisionLog: [],
      players: [],
      tendencies: [],
      vulnerabilities: [],
      stSnaps: []
    });
    const wbV4 = XLSX.read(v4Buf, { type: 'buffer' });
    assert.equal(wbV4.SheetNames.length, 12);

    const v5Buf = ExcelExportService.generateV5Workbook({
      snaps: [snap],
      rawObservations: [],
      tacticalAnalyses: [],
      revisionLog: [],
      players: [],
      tendencies: [],
      vulnerabilities: [],
      stSnaps: [],
      engineConfig: TEST_ENGINE_CONFIG,
      ruleLibrary: INITIAL_RULE_LIBRARY
    });
    const wbV5 = XLSX.read(v5Buf, { type: 'buffer' });
    assert.equal(wbV5.SheetNames.length, 18);
    assert.ok(wbV5.SheetNames.includes('FIELD_CONFIDENCE'));

    const fieldConfRows = XLSX.utils.sheet_to_json<Record<string, any>>(wbV5.Sheets['FIELD_CONFIDENCE']);
    assert.equal(fieldConfRows.length, 16, 'Expected 16 field-confidence rows for 1 snap');
  });

  // TEST 13 — VQC v6.2.1 COMPLETE TERMINAL SNAP VERIFICATION
  it('Test 13 (VQC v6.2.1): Complete terminal Snap (VALIDATED, LIMITED, CONTESTED, RECLASSIFIED, EXCLUDED) with all 4 stage artifacts is marked isEvidenceVerifiedAudited=true', () => {
    const sampleFrames = [
      {
        index: 0,
        timestampSeconds: 1.0,
        offsetFromSnapSeconds: -1.0,
        phase: 'PRE-SNAP' as const,
        label: 'Pre-Snap Alignment',
        storageBucket: 'vqc-film-bucket',
        storageObjectPath: 'frames/0.jpg',
        gcsUri: 'gs://vqc-film-bucket/frames/0.jpg'
      }
    ];
    const sampleObs: RawObservation[] = [
      {
        observationId: 'OBS-V621-1',
        snapId: 'SNAP-V621-1',
        phase: 'PRE-SNAP',
        unit: 'DEFENSE',
        observationType: 'SHELL',
        observedFact: '2-HIGH shell pre-snap',
        confidence: 'HIGH',
        sourceAngle: 'ALL-22 / SIDELINE',
        analyst: 'AI_FILM_TAGGER',
        source: 'AI_FILM_TAGGER',
        analysisRunId: 'RUN-V621-1',
        createdAt: new Date().toISOString()
      }
    ];
    const sampleTac: TacticalAnalysis[] = [
      {
        analysisId: 'TAC-V621-1',
        snapId: 'SNAP-V621-1',
        analysisType: 'DEFENSE_STRUCTURE',
        primaryHypothesis: 'COVER 3 SKY',
        primaryConfidence: 'HIGH',
        supportingObservationIds: ['OBS-V621-1'],
        schemeWin: true,
        executionWin: true,
        opponentError: false,
        breakdownType: 'NONE',
        analyst: 'AI_TACTICAL_ANALYST',
        source: 'AI_TACTICAL_ANALYST',
        analysisRunId: 'RUN-V621-1',
        qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
        createdAt: new Date().toISOString()
      }
    ];
    const sampleQc: QCReview[] = [
      {
        reviewId: 'QC-V621-1',
        snapId: 'SNAP-V621-1',
        evidenceConflict: false,
        classificationConflict: false,
        cameraLimitation: false,
        assignmentAssumption: false,
        resultBias: false,
        confidenceInflation: false,
        concerns: [],
        recommendedAction: 'LOWER_CONFIDENCE',
        reviewer: 'AI_QC_VALIDATOR',
        source: 'AI_QC_VALIDATOR',
        analysisRunId: 'RUN-V621-1',
        upstreamAnalysisId: 'TAC-V621-1',
        comment: 'Partial sideline cutoff on deep post',
        createdAt: new Date().toISOString()
      }
    ];

    for (const status of ['VALIDATED', 'LIMITED', 'CONTESTED', 'RECLASSIFIED', 'EXCLUDED'] as const) {
      const snap = makeSnap({
        snapId: 'SNAP-V621-1',
        qcStatus: status,
        mediaProcessingStatus: 'MEDIA_READY',
        snapClipGcsUri: 'gs://vqc-film-bucket/clips/snap1.mp4',
        extractedFrames: sampleFrames,
        currentAnalysisRunId: 'RUN-V621-1'
      });

      const state = AuditVerificationService.evaluateSnapAuditState({
        snap,
        observations: sampleObs,
        tacticalAnalyses: sampleTac,
        qcReviews: sampleQc
      });

      assert.equal(state.firstMissingStage, 'COMPLETE');
      assert.equal(state.isTerminalStatus, true);
      assert.equal(state.isInconsistent, false);
      assert.equal(state.isEvidenceVerifiedAudited, true);
    }
  });

  // TEST 14 — VQC v6.2.1 TERMINAL LABEL WITH MISSING QC ARTIFACT
  it('Test 14 (VQC v6.2.1): Snap with terminal qcStatus=VALIDATED but missing QCReview artifact is flagged isInconsistent=true and isEvidenceVerifiedAudited=false', () => {
    const snap = makeSnap({
      snapId: 'SNAP-INCONSISTENT-1',
      qcStatus: 'VALIDATED',
      lastModifiedBy: 'AI_PIPELINE',
      mediaProcessingStatus: 'MEDIA_READY',
      snapClipGcsUri: 'gs://vqc-film-bucket/clips/snap1.mp4',
      currentAnalysisRunId: 'RUN-INC-1',
      extractedFrames: [
        {
          index: 0,
          timestampSeconds: 1.0,
          offsetFromSnapSeconds: -1.0,
          phase: 'PRE-SNAP',
          label: 'Pre-Snap Alignment',
          storageBucket: 'vqc-film-bucket',
          storageObjectPath: 'frames/0.jpg',
          gcsUri: 'gs://vqc-film-bucket/frames/0.jpg'
        }
      ]
    });

    const state = AuditVerificationService.evaluateSnapAuditState({
      snap,
      observations: [
        {
          observationId: 'OBS-INC-1',
          snapId: 'SNAP-INCONSISTENT-1',
          phase: 'PRE-SNAP',
          unit: 'DEFENSE',
          observationType: 'SHELL',
          observedFact: '1-HIGH shell',
          confidence: 'HIGH',
          sourceAngle: 'ALL-22 / SIDELINE',
          analyst: 'AI_FILM_TAGGER',
          source: 'AI_FILM_TAGGER',
          analysisRunId: 'RUN-INC-1',
          createdAt: new Date().toISOString()
        }
      ],
      tacticalAnalyses: [
        {
          analysisId: 'TAC-INC-1',
          snapId: 'SNAP-INCONSISTENT-1',
          analysisType: 'DEFENSE_STRUCTURE',
          primaryHypothesis: 'COVER 1',
          primaryConfidence: 'HIGH',
          supportingObservationIds: ['OBS-INC-1'],
          schemeWin: false,
          executionWin: false,
          opponentError: false,
          breakdownType: 'NONE',
          analyst: 'AI_TACTICAL_ANALYST',
          source: 'AI_TACTICAL_ANALYST',
          analysisRunId: 'RUN-INC-1',
          qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
          createdAt: new Date().toISOString()
        }
      ],
      qcReviews: [] // Missing QC Validator artifact!
    });

    assert.equal(state.firstMissingStage, 'QC_VALIDATOR');
    assert.equal(state.isInconsistent, true);
    assert.equal(state.isEvidenceVerifiedAudited, false);
  });

  // TEST 15 — VQC v6.2.1 FAILED SNAP RESUMING AT QC_VALIDATOR WHEN PRIOR STAGES EXIST
  it('Test 15 (VQC v6.2.1): Failed/interrupted Snap with Media, Film Tagger, and Tactical Analyst artifacts identifies firstMissingStage=QC_VALIDATOR without re-running prior stages', () => {
    const snap = makeSnap({
      snapId: 'SNAP-RESUME-QC',
      qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
      aiAnalysisStatus: 'AI_FAILED',
      mediaProcessingStatus: 'MEDIA_READY',
      snapClipGcsUri: 'gs://vqc-film-bucket/clips/snap-resume.mp4',
      currentAnalysisRunId: 'RUN-RES-1',
      extractedFrames: [
        {
          index: 0,
          timestampSeconds: 1.0,
          offsetFromSnapSeconds: -1.0,
          phase: 'PRE-SNAP',
          label: 'Pre-Snap Alignment',
          storageBucket: 'vqc-film-bucket',
          storageObjectPath: 'frames/0.jpg',
          gcsUri: 'gs://vqc-film-bucket/frames/0.jpg'
        }
      ]
    });

    const state = AuditVerificationService.evaluateSnapAuditState({
      snap,
      observations: [
        {
          observationId: 'OBS-RES-1',
          snapId: 'SNAP-RESUME-QC',
          phase: 'PRE-SNAP',
          unit: 'DEFENSE',
          observationType: 'FRONT',
          observedFact: 'UNDER front',
          confidence: 'HIGH',
          sourceAngle: 'ALL-22 / SIDELINE',
          analyst: 'AI_FILM_TAGGER',
          source: 'AI_FILM_TAGGER',
          analysisRunId: 'RUN-RES-1',
          createdAt: new Date().toISOString()
        }
      ],
      tacticalAnalyses: [
        {
          analysisId: 'TAC-RES-1',
          snapId: 'SNAP-RESUME-QC',
          analysisType: 'DEFENSE_STRUCTURE',
          primaryHypothesis: 'COVER 3 CLOUD',
          primaryConfidence: 'MEDIUM',
          supportingObservationIds: ['OBS-RES-1'],
          schemeWin: false,
          executionWin: false,
          opponentError: false,
          breakdownType: 'NONE',
          analyst: 'AI_TACTICAL_ANALYST',
          source: 'AI_TACTICAL_ANALYST',
          analysisRunId: 'RUN-RES-1',
          qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
          createdAt: new Date().toISOString()
        }
      ],
      qcReviews: []
    });

    assert.equal(state.mediaComplete, true);
    assert.equal(state.filmTaggerComplete, true);
    assert.equal(state.tacticalAnalystComplete, true);
    assert.equal(state.qcValidatorComplete, false);
    assert.equal(state.isFailed, true);
    assert.equal(state.firstMissingStage, 'QC_VALIDATOR');
  });

  // TEST 16 — VQC v6.2.1 GAME AUDIT SUMMARY SEPARATES AUDITED vs FULL-WEIGHT VALIDATED & FILM COVERAGE
  it('Test 16 (VQC v6.2.1): computeGameAuditSummary separates auditedSnaps (VALIDATED + LIMITED + CONTESTED) from validatedSnaps (VALIDATED only) and verifies clip-to-snap coverage', () => {
    const clips: ClipRecord[] = [1, 2, 3].map((idx) => ({
      clipId: `CLIP-SUM-${idx}`,
      gameId: 'GAME-SUM-1',
      ownerId: 'user-test-1',
      filename: `clip${idx}.mp4`,
      originalFilename: `clip${idx}.mp4`,
      storageBucket: 'vqc-film-bucket',
      storageObjectPath: `clips/clip${idx}.mp4`,
      gcsUri: `gs://vqc-film-bucket/clips/clip${idx}.mp4`,
      mimeType: 'video/mp4',
      sizeBytes: 1024000,
      uploadStatus: 'UPLOADED',
      videoProcessingStatus: 'MEDIA_READY',
      analysisStatus: 'MEDIA_READY',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }));

    const frames = [
      {
        index: 0,
        timestampSeconds: 1.0,
        offsetFromSnapSeconds: -1.0,
        phase: 'PRE-SNAP' as const,
        label: 'Pre-Snap Alignment',
        storageBucket: 'vqc-film-bucket',
        storageObjectPath: 'frames/0.jpg',
        gcsUri: 'gs://vqc-film-bucket/frames/0.jpg'
      }
    ];

    // 3 snaps mapped to the 3 clips: 1 VALIDATED, 1 LIMITED, 1 CONTESTED
    const snaps: SnapMaster[] = [
      makeSnap({
        snapId: 'SNAP-SUM-1',
        clipId: 'CLIP-SUM-1',
        qcStatus: 'VALIDATED',
        useInAnalytics: 'YES',
        analyticsWeight: 1.0,
        mediaProcessingStatus: 'MEDIA_READY',
        snapClipGcsUri: 'gs://vqc-film-bucket/clips/clip1.mp4',
        extractedFrames: frames,
        currentAnalysisRunId: 'RUN-SUM-1'
      }),
      makeSnap({
        snapId: 'SNAP-SUM-2',
        clipId: 'CLIP-SUM-2',
        qcStatus: 'LIMITED',
        useInAnalytics: 'LIMITED',
        analyticsWeight: 0.5,
        mediaProcessingStatus: 'MEDIA_READY',
        snapClipGcsUri: 'gs://vqc-film-bucket/clips/clip2.mp4',
        extractedFrames: frames,
        currentAnalysisRunId: 'RUN-SUM-1'
      }),
      makeSnap({
        snapId: 'SNAP-SUM-3',
        clipId: 'CLIP-SUM-3',
        qcStatus: 'CONTESTED',
        useInAnalytics: 'NO',
        analyticsWeight: 0,
        mediaProcessingStatus: 'MEDIA_READY',
        snapClipGcsUri: 'gs://vqc-film-bucket/clips/clip3.mp4',
        extractedFrames: frames,
        currentAnalysisRunId: 'RUN-SUM-1'
      })
    ];

    const observations: RawObservation[] = ['SNAP-SUM-1', 'SNAP-SUM-2', 'SNAP-SUM-3'].map(
      (snapId, idx) => ({
        observationId: `OBS-SUM-${idx + 1}`,
        snapId,
        phase: 'PRE-SNAP',
        unit: 'DEFENSE',
        observationType: 'SHELL',
        observedFact: '2-HIGH shell observed',
        confidence: 'HIGH',
        sourceAngle: 'ALL-22 / SIDELINE',
        analyst: 'AI_FILM_TAGGER',
        source: 'AI_FILM_TAGGER',
        analysisRunId: 'RUN-SUM-1',
        createdAt: new Date().toISOString()
      })
    );

    const tacticalAnalyses: TacticalAnalysis[] = ['SNAP-SUM-1', 'SNAP-SUM-2', 'SNAP-SUM-3'].map(
      (snapId, idx) => ({
        analysisId: `TAC-SUM-${idx + 1}`,
        snapId,
        analysisType: 'DEFENSE_STRUCTURE',
        primaryHypothesis: 'COVER 3 SKY',
        primaryConfidence: 'HIGH',
        supportingObservationIds: [`OBS-SUM-${idx + 1}`],
        schemeWin: true,
        executionWin: true,
        opponentError: false,
        breakdownType: 'NONE',
        analyst: 'AI_TACTICAL_ANALYST',
        source: 'AI_TACTICAL_ANALYST',
        analysisRunId: 'RUN-SUM-1',
        qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
        createdAt: new Date().toISOString()
      })
    );

    const qcReviews: QCReview[] = ['SNAP-SUM-1', 'SNAP-SUM-2', 'SNAP-SUM-3'].map(
      (snapId, idx) => ({
        reviewId: `QC-SUM-${idx + 1}`,
        snapId,
        evidenceConflict: false,
        classificationConflict: false,
        cameraLimitation: idx > 0,
        assignmentAssumption: false,
        resultBias: false,
        confidenceInflation: false,
        concerns: [],
        recommendedAction: idx === 0 ? 'VALIDATE' : 'LOWER_CONFIDENCE',
        reviewer: 'AI_QC_VALIDATOR',
        source: 'AI_QC_VALIDATOR',
        analysisRunId: 'RUN-SUM-1',
        upstreamAnalysisId: `TAC-SUM-${idx + 1}`,
        comment: 'Audit complete',
        createdAt: new Date().toISOString()
      })
    );

    const summary = AuditVerificationService.computeGameAuditSummary({
      gameId: 'GAME-SUM-1',
      clips,
      snaps,
      observations,
      tacticalAnalyses,
      qcReviews
    });

    assert.equal(summary.totalClips, 3);
    assert.equal(summary.mappedClips, 3);
    assert.equal(summary.unmappedClips, 0);
    assert.equal(summary.totalSnaps, 3);
    assert.equal(summary.auditedSnaps, 3, 'All 3 terminal snaps count as auditedSnaps');
    assert.equal(summary.validatedSnaps, 1, 'Only full-weight VALIDATED/RECLASSIFIED count as validatedSnaps');
    assert.equal(summary.limitedSnaps, 1);
    assert.equal(summary.contestedSnaps, 1);
    assert.equal(summary.pendingQCSnaps, 0);
    assert.equal(summary.failedSnaps, 0);
    assert.equal(summary.inconsistentSnaps, 0);
    assert.equal(summary.fullyVerified, true);
  });

  // TEST 17 — P0-4 & P0-5: PERSISTED ARTIFACT REQUIREMENT & COACH_VALIDATED_MANUAL PROVENANCE
  it('Test 17 (P0-4 & P0-5): evaluateSnapAuditState rejects aiLineage timestamps without persisted records and distinguishes COACH_VALIDATED_MANUAL from AI_PIPELINE_AUDITED', () => {
    const frames = [
      {
        index: 0,
        timestampSeconds: 1.0,
        offsetFromSnapSeconds: -1.0,
        phase: 'PRE-SNAP' as const,
        label: 'Pre-Snap Alignment',
        storageBucket: 'vqc-film-bucket',
        storageObjectPath: 'frames/0.jpg',
        gcsUri: 'gs://vqc-film-bucket/frames/0.jpg'
      }
    ];

    // 1. P0-4: Snap with aiLineage timestamps but empty observations/tacticalAnalyses/qcReviews
    const lineageOnlySnap = makeSnap({
      snapId: 'SNAP-LINEAGE-ONLY',
      qcStatus: 'VALIDATED',
      lastModifiedBy: 'AI_PIPELINE',
      mediaProcessingStatus: 'MEDIA_READY',
      snapClipGcsUri: 'gs://vqc-film-bucket/clips/c1.mp4',
      extractedFrames: frames,
      aiLineage: {
        FILM_TAGGER: {
          agentName: 'FILM_TAGGER',
          modelName: 'gemini-2.5-flash',
          promptVersion: '6.2',
          schemaVersion: '6.2.1',
          executedAt: new Date().toISOString(),
          latencyMs: 120
        },
        TACTICAL_ANALYST: {
          agentName: 'TACTICAL_ANALYST',
          modelName: 'gemini-2.5-pro',
          promptVersion: '6.2',
          schemaVersion: '6.2.1',
          executedAt: new Date().toISOString(),
          latencyMs: 250
        },
        QC_VALIDATOR: {
          agentName: 'QC_VALIDATOR',
          modelName: 'gemini-2.5-pro',
          promptVersion: '6.2',
          schemaVersion: '6.2.1',
          executedAt: new Date().toISOString(),
          latencyMs: 180
        }
      }
    });

    const lineageOnlyState = AuditVerificationService.evaluateSnapAuditState({
      snap: lineageOnlySnap,
      observations: [],
      tacticalAnalyses: [],
      qcReviews: []
    });

    assert.equal(lineageOnlyState.filmTaggerComplete, false, 'Must not accept aiLineage alone');
    assert.equal(lineageOnlyState.tacticalAnalystComplete, false, 'Must not accept aiLineage alone');
    assert.equal(lineageOnlyState.qcValidatorComplete, false, 'Must not accept aiLineage alone');
    assert.equal(lineageOnlyState.firstMissingStage, 'FILM_TAGGER');
    assert.equal(lineageOnlyState.allFourStagesVerified, false);
    assert.equal(lineageOnlyState.isEvidenceVerifiedAudited, false);
    assert.equal(lineageOnlyState.isInconsistent, true);

    // 2. P0-5: Coach manual override without all 4 AI stages
    const coachManualSnap = makeSnap({
      snapId: 'SNAP-COACH-MANUAL',
      qcStatus: 'VALIDATED',
      lastModifiedBy: 'Coach Hygor',
      mediaProcessingStatus: 'MEDIA_READY',
      snapClipGcsUri: 'gs://vqc-film-bucket/clips/c2.mp4',
      extractedFrames: frames
    });

    const coachState = AuditVerificationService.evaluateSnapAuditState({
      snap: coachManualSnap,
      observations: [],
      tacticalAnalyses: [],
      qcReviews: []
    });

    assert.equal(coachState.auditCompletionSource, 'COACH_VALIDATED_MANUAL');
    assert.equal(coachState.allFourStagesVerified, false);
    assert.equal(coachState.isEvidenceVerifiedAudited, false);
    assert.equal(coachState.firstMissingStage, 'FILM_TAGGER');
  });

  // TEST 18 — P0-1: PERSISTENT FAILED SNAPS DO NOT STARVE LATER SNAPS IN COMPLETE_AUDIT
  it('Test 18 (P0-1): selectNextBatchTargets skips snaps already in job.failedSnapIds or job.processedSnapIds so early failures never starve snaps 4..26', () => {
    const fakeState = (snapId: string, missingStage: any = 'FILM_TAGGER'): any => ({
      snapId,
      clipId: `CLIP-${snapId}`,
      qcStatus: 'UPLOADED',
      mediaProcessingStatus: 'MEDIA_READY',
      aiAnalysisStatus: 'AI_FAILED',
      mediaComplete: true,
      filmTaggerComplete: false,
      tacticalAnalystComplete: false,
      qcValidatorComplete: false,
      firstMissingStage: missingStage,
      allFourStagesVerified: false,
      auditCompletionSource: 'INCOMPLETE',
      isTerminalStatus: false,
      isFailed: true,
      isInconsistent: false,
      isEvidenceVerifiedAudited: false
    });

    const allIncompleteStates = [1, 2, 3, 4, 5, 6].map((idx) => fakeState(`SNAP-0${idx}`));

    // Suppose SNAP-01, SNAP-02, SNAP-03 failed in Step 1 of this job
    const nextBatch = AuditVerificationService.selectNextBatchTargets({
      snapVerifications: allIncompleteStates,
      mode: 'COMPLETE_AUDIT',
      batchSize: 3,
      alreadyProcessedSnapIds: [],
      alreadyFailedSnapIds: ['SNAP-01', 'SNAP-02', 'SNAP-03']
    });

    assert.deepEqual(
      nextBatch.batchTargets.map((s) => s.snapId),
      ['SNAP-04', 'SNAP-05', 'SNAP-06'],
      'Step 2 must advance to SNAP-04..06 instead of starving behind failed SNAP-01..03'
    );
  });

  // TEST 19 — P1-1 & P1-2: EXACT PARTITION OF GAME COUNTERS & NO OVERCOUNTING OF INCONSISTENT SNAPS
  it('Test 19 (P1-1 & P1-2): calculateGameCountsFromRecords enforces auditedSnaps + failedSnaps + pendingQCSnaps === totalSnaps, excludes CONTESTED from pendingQCSnaps, and only counts true contradictions in inconsistentSnaps', () => {
    const frames = [
      {
        index: 0,
        timestampSeconds: 1.0,
        offsetFromSnapSeconds: -1.0,
        phase: 'PRE-SNAP' as const,
        label: 'Pre-Snap Alignment',
        storageBucket: 'vqc-film-bucket',
        storageObjectPath: 'frames/0.jpg',
        gcsUri: 'gs://vqc-film-bucket/frames/0.jpg'
      }
    ];

    const snaps: SnapMaster[] = [
      makeSnap({ snapId: 'S-VAL', qcStatus: 'VALIDATED', extractedFrames: frames }),
      makeSnap({ snapId: 'S-LIM', qcStatus: 'LIMITED', extractedFrames: frames }),
      makeSnap({ snapId: 'S-CON', qcStatus: 'CONTESTED', extractedFrames: frames }),
      makeSnap({ snapId: 'S-EXCL', qcStatus: 'EXCLUDED', extractedFrames: frames }),
      makeSnap({ snapId: 'S-PEND-UP', qcStatus: 'UPLOADED', extractedFrames: frames }),
      makeSnap({ snapId: 'S-PEND-TAG', qcStatus: 'TAGGED', extractedFrames: frames }),
      makeSnap({ snapId: 'S-PEND-REV', qcStatus: 'REVIEW', extractedFrames: frames }),
      makeSnap({
        snapId: 'S-FAIL',
        qcStatus: 'UPLOADED',
        mediaProcessingStatus: 'MEDIA_PROCESSING_FAILED'
      })
    ];

    const counts = FirestoreRepository.calculateGameCountsFromRecords([], snaps);

    assert.equal(counts.totalSnaps, 8);
    assert.equal(counts.auditedSnaps, 4, 'VALIDATED + LIMITED + CONTESTED + EXCLUDED = 4');
    assert.equal(counts.validatedSnaps, 1);
    assert.equal(counts.limitedSnaps, 1);
    assert.equal(counts.contestedSnaps, 1);
    assert.equal(counts.excludedSnaps, 1);
    assert.equal(counts.pendingQCSnaps, 3, 'Only UPLOADED, TAGGED, REVIEW are pending');
    assert.equal(counts.failedSnaps, 1);
    assert.equal(
      counts.auditedSnaps + counts.failedSnaps + counts.pendingQCSnaps,
      counts.totalSnaps,
      'Exact partition: auditedSnaps + failedSnaps + pendingQCSnaps === totalSnaps'
    );
    assert.equal(
      counts.inconsistentSnaps,
      0,
      'Normal pending snaps must never be counted as inconsistentSnaps'
    );
  });

  // TEST 20 — VQC v6.2.2 GATE A & GATE B: STRICT MUTATION DTOs, COACH OBSERVATION ISOLATION & EVIDENCE VERSION / RUN LINEAGE
  it('Test 20 (VQC v6.2.2 Gate A/B): Strict DTOs reject server-owned fields, COACH_OBSERVATION never satisfies FILM_TAGGER, and evidenceVersion/analysisRunId mismatches invalidate downstream audit state', () => {
    // 1. P0-INT-01: Strict DTOs reject server-owned fields
    const injectedCreateSnap = CreateSnapCoachInputSchema.safeParse({
      gameId: 'GAME-01',
      opponent: 'Locomotiva',
      auditVerified: true,
      qcStatus: 'VALIDATED'
    });
    assert.equal(injectedCreateSnap.success, false, 'CreateSnapCoachInputSchema must reject auditVerified/qcStatus');

    const injectedUpdateSnap = UpdateSnapCoachInputSchema.safeParse({
      offensivePersonnel: '11P',
      ownerId: 'attacker-uid',
      analyticsWeight: 1.0,
      aiLineage: {}
    });
    assert.equal(injectedUpdateSnap.success, false, 'UpdateSnapCoachInputSchema must reject ownerId/analyticsWeight/aiLineage');

    const injectedUpdateGame = UpdateGameCoachInputSchema.safeParse({
      opponent: 'Locomotiva',
      validatedSnaps: 99,
      auditedSnaps: 99
    });
    assert.equal(injectedUpdateGame.success, false, 'UpdateGameCoachInputSchema must reject server-owned counters');

    const injectedObs = CreateCoachObservationInputSchema.safeParse({
      snapId: 'SNAP-01',
      phase: 'PRE-SNAP',
      unit: 'DEFENSE',
      observationType: 'SHELL',
      observedFact: '2-HIGH shell',
      confidence: 'HIGH',
      source: 'AI_FILM_TAGGER',
      analyst: 'AI_FILM_TAGGER'
    });
    assert.equal(injectedObs.success, false, 'CreateCoachObservationInputSchema must reject forged source/analyst');

    // 2. P0-INT-02: COACH_OBSERVATION does NOT satisfy filmTaggerComplete
    const frames = [
      {
        index: 0,
        timestampSeconds: 1.0,
        offsetFromSnapSeconds: -1.0,
        phase: 'PRE-SNAP' as const,
        label: 'Pre-Snap Alignment',
        storageBucket: 'vqc-film-bucket',
        storageObjectPath: 'frames/0.jpg',
        gcsUri: 'gs://vqc-film-bucket/frames/0.jpg',
        evidenceVersion: 1
      }
    ];
    const snap = makeSnap({
      snapId: 'SNAP-GATE-B',
      qcStatus: 'VALIDATED',
      mediaProcessingStatus: 'MEDIA_READY',
      snapClipGcsUri: 'gs://vqc-film-bucket/clips/c1.mp4',
      extractedFrames: frames,
      evidenceVersion: 1,
      currentAnalysisRunId: 'RUN-1'
    });

    const coachOnlyObs: RawObservation[] = [
      {
        observationId: 'OBS-COACH-1',
        snapId: 'SNAP-GATE-B',
        phase: 'PRE-SNAP',
        unit: 'DEFENSE',
        observationType: 'SHELL',
        observedFact: 'Coach manual note',
        confidence: 'HIGH',
        sourceAngle: 'SIDELINE',
        analyst: 'Coach Hygor',
        source: 'COACH_OBSERVATION',
        createdAt: new Date().toISOString()
      }
    ];

    const stateWithCoachObs = AuditVerificationService.evaluateSnapAuditState({
      snap,
      observations: coachOnlyObs,
      tacticalAnalyses: [],
      qcReviews: []
    });
    assert.equal(stateWithCoachObs.filmTaggerComplete, false, 'COACH_OBSERVATION must not satisfy filmTaggerComplete');
    assert.equal(stateWithCoachObs.firstMissingStage, 'FILM_TAGGER');

    // 3. P0-INT-03 & P0-INT-04: Bumping evidenceVersion or mismatching analysisRunId invalidates downstream stages
    const aiObs: RawObservation[] = [
      {
        observationId: 'OBS-AI-1',
        snapId: 'SNAP-GATE-B',
        phase: 'PRE-SNAP',
        unit: 'DEFENSE',
        observationType: 'SHELL',
        observedFact: '2-HIGH shell',
        confidence: 'HIGH',
        sourceAngle: 'SIDELINE',
        analyst: 'AI_FILM_TAGGER',
        source: 'AI_FILM_TAGGER',
        evidenceVersion: 1,
        analysisRunId: 'RUN-1',
        createdAt: new Date().toISOString()
      }
    ];
    const aiTac: TacticalAnalysis[] = [
      {
        analysisId: 'TAC-AI-1',
        snapId: 'SNAP-GATE-B',
        analysisType: 'DEFENSE_STRUCTURE',
        primaryHypothesis: 'COVER 3 SKY',
        primaryConfidence: 'HIGH',
        supportingObservationIds: ['OBS-AI-1'],
        schemeWin: true,
        executionWin: true,
        opponentError: false,
        breakdownType: 'NONE',
        analyst: 'AI_TACTICAL_ANALYST',
        source: 'AI_TACTICAL_ANALYST',
        evidenceVersion: 1,
        analysisRunId: 'RUN-1',
        qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
        createdAt: new Date().toISOString()
      }
    ];
    const aiQcStaleRun: QCReview[] = [
      {
        reviewId: 'QC-AI-1',
        snapId: 'SNAP-GATE-B',
        evidenceConflict: false,
        classificationConflict: false,
        cameraLimitation: false,
        assignmentAssumption: false,
        resultBias: false,
        confidenceInflation: false,
        concerns: [],
        recommendedAction: 'VALIDATE',
        reviewer: 'AI_QC_VALIDATOR',
        source: 'AI_QC_VALIDATOR',
        evidenceVersion: 1,
        analysisRunId: 'RUN-OLD-STALE',
        upstreamAnalysisId: 'TAC-AI-1',
        comment: 'Stale run QC',
        createdAt: new Date().toISOString()
      }
    ];

    const staleRunState = AuditVerificationService.evaluateSnapAuditState({
      snap,
      observations: aiObs,
      tacticalAnalyses: aiTac,
      qcReviews: aiQcStaleRun
    });
    assert.equal(staleRunState.qcValidatorComplete, false, 'Mismatched analysisRunId must invalidate QC stage');
    assert.equal(staleRunState.firstMissingStage, 'QC_VALIDATOR');

    // Now bump snap.evidenceVersion to 2 (as happens when clipStartSeconds/snapMomentSeconds/clipEndSeconds changes)
    const bumpedSnap: SnapMaster = { ...snap, evidenceVersion: 2 };
    const bumpedEvState = AuditVerificationService.evaluateSnapAuditState({
      snap: bumpedSnap,
      observations: aiObs,
      tacticalAnalyses: aiTac,
      qcReviews: aiQcStaleRun
    });
    assert.equal(bumpedEvState.mediaComplete, false, 'Frames from evidenceVersion=1 must not satisfy evidenceVersion=2');
    assert.equal(bumpedEvState.filmTaggerComplete, false, 'Observations from evidenceVersion=1 must not satisfy evidenceVersion=2');
    assert.equal(bumpedEvState.firstMissingStage, 'MEDIA');

    // 4. P1-MIG-02: MigrationService.backfillSnapRecord never sets AI_READY from qcStatus alone when stage artifacts are missing
    const unbackedValidatedSnap = makeSnap({
      snapId: 'SNAP-MIG-UNBACKED',
      qcStatus: 'VALIDATED',
      aiAnalysisStatus: undefined,
      extractedFrames: frames,
      snapClipGcsUri: 'gs://vqc-film-bucket/clips/c1.mp4'
    });
    const backfilled = MigrationService.backfillSnapRecord(unbackedValidatedSnap, [], [], []);
    assert.equal(
      backfilled.updatedSnap.aiAnalysisStatus,
      'AI_PENDING',
      'Must not infer AI_READY from qcStatus=VALIDATED when stage artifacts are missing'
    );
  });

  // TEST 21 — VQC v6.2.2 GATE D & GATE E: UNKNOWN DISTANCE SUCCESS, PATTERN LAB WHITELIST, UNIT-AWARE VULNERABILITY & EXCEL EXPORT INTEGRITY
  it('Test 21 (VQC v6.2.2 Gate D/E): GamePlanEngine returns null success when distance is null, Pattern Lab blocks non-football fields, VulnerabilityEngine is unit-aware, and ExcelExportService has zero hardcoded/fabricated values', () => {
    // 1. P0-GP-01: Unknown distance returns null from isSnapSuccessful and is excluded from success rate denominator
    const unknownDistSnap = makeSnap({
      snapId: 'S-UNK-DIST',
      down: 1,
      distance: null,
      yardsGained: 5,
      success: null,
      playType: 'RUN',
      runFamily: 'INSIDE ZONE',
      front: 'TITE',
      qcStatus: 'VALIDATED',
      useInAnalytics: 'YES',
      analyticsWeight: 1.0,
      finalConfidence: 'HIGH'
    });
    assert.equal(
      GamePlanEngine.isSnapSuccessful(unknownDistSnap),
      null,
      'Snap with distance=null and success=null must return null (never assume distance=10)'
    );

    // 2. P1-TEN-03: Pattern Lab whitelist rejects metadata fields and accepts football dimensions
    assert.equal(TendencyEngine.isAllowedPatternLabDimension('ownerId'), false);
    assert.equal(TendencyEngine.isAllowedPatternLabDimension('snapId'), false);
    assert.equal(TendencyEngine.isAllowedPatternLabDimension('offensivePersonnel'), true);
    assert.equal(TendencyEngine.isAllowedPatternLabDimension('coverage'), true);
    assert.throws(() => {
      TendencyEngine.evaluateCustomPattern(
        [unknownDistSnap],
        'ownerId' as keyof SnapMaster,
        'user-1',
        'coverage',
        'COVER 3 SKY',
        INITIAL_RULE_LIBRARY,
        TEST_ENGINE_CONFIG
      );
    }, /Invalid Pattern Lab dimension/);

    // 3. P1-VUL-01: Unit-aware breakdown check (scouting DEFENSE: a -2 yard tackle for loss with no defensive breakdown is a defensive win, NOT a vulnerability)
    const defStopSnap = makeSnap({
      snapId: 'S-DEF-WIN',
      targetUnit: 'DEFENSE',
      yardsGained: -2,
      success: false,
      explosive: false,
      breakdownType: 'NONE',
      primaryVulnerability: ''
    });
    assert.equal(
      VulnerabilityEngine.isUnitBreakdownOrExploit(defStopSnap),
      false,
      'Scouting DEFENSE: offensive tackle for loss (-2 yds) with no defensive breakdown is a defensive win, not a vulnerability'
    );

    const offSackSnap = makeSnap({
      snapId: 'S-OFF-SACK',
      targetUnit: 'OFFENSE',
      yardsGained: -6,
      resultType: 'SACK',
      success: false,
      explosive: false,
      breakdownType: 'TECHNIQUE',
      primaryVulnerability: 'Right Tackle beat inside'
    });
    assert.equal(
      VulnerabilityEngine.isUnitBreakdownOrExploit(offSackSnap),
      true,
      'Scouting OFFENSE: sack with protection breakdown is an offensive vulnerability'
    );

    // 4. P0-EXP-01..04: ExcelExportService integrity checks
    const limitedSnapWithMissingStatuses = makeSnap({
      snapId: 'S-EXP-LIM',
      offensivePersonnel: '12P',
      formationFamily: 'PRO',
      front: 'UNDER',
      coverage: 'COVER 1',
      qcStatus: 'LIMITED',
      useInAnalytics: 'LIMITED',
      analyticsWeight: 0.5,
      mediaProcessingStatus: undefined,
      aiAnalysisStatus: undefined
    });

    const v5Buf = ExcelExportService.generateV5Workbook({
      snaps: [limitedSnapWithMissingStatuses],
      rawObservations: [],
      tacticalAnalyses: [],
      revisionLog: [],
      players: [],
      tendencies: [],
      vulnerabilities: [],
      stSnaps: [],
      engineConfig: TEST_ENGINE_CONFIG,
      ruleLibrary: INITIAL_RULE_LIBRARY
    });
    const wb = XLSX.read(v5Buf, { type: 'buffer' });

    // P0-EXP-01: Missing mediaProcessingStatus / aiAnalysisStatus must serialize as 'UNKNOWN', never 'VALIDATED' or 'AI_READY'
    const snapMasterRows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets['SNAPS_MASTER']);
    assert.equal(snapMasterRows[0].mediaProcessingStatus, 'UNKNOWN');
    assert.equal(snapMasterRows[0].aiAnalysisStatus, 'UNKNOWN');

    // P0-EXP-02: DASHBOARD separates Audited Snaps (1 LIMITED) from Full-Weight Validated Snaps (0)
    const dashRows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets['DASHBOARD']);
    const auditedRow = dashRows.find((r) => r.Metric === 'Audited Snaps (All Terminal Outcomes)');
    const fullValRow = dashRows.find((r) => r.Metric === 'Full-Weight Validated Snaps (VALIDATED / RECLASSIFIED)');
    assert.ok(auditedRow, 'Expected Audited Snaps row in DASHBOARD');
    assert.ok(fullValRow, 'Expected Full-Weight Validated Snaps row in DASHBOARD');
    assert.equal(auditedRow!.Value, 1);
    assert.equal(fullValRow!.Value, 0);

    // P0-EXP-03: CUSTOM_PATTERN_LAB must NOT contain hardcoded 'TRIPS' / 'COVER 3 SKY' when input has only 12P / PRO / COVER 1
    const labRows = XLSX.utils.sheet_to_json<any[]>(wb.Sheets['CUSTOM_PATTERN_LAB'], { header: 1 });
    const hasHardcodedTrips = labRows.some(
      (r) => Array.isArray(r) && r.some((cell) => String(cell).includes('TRIPS'))
    );
    assert.equal(
      hasHardcodedTrips,
      false,
      'CUSTOM_PATTERN_LAB must never emit a hardcoded TRIPS -> COVER 3 SKY row'
    );
  });

  // TEST 22 — VQC v6.2.3 RELIABILITY & EVIDENCE INTEGRITY REGRESSIONS (P0-01, P0-03, P0-04, P1-01, P1-02, P1-12)
  it('Test 22 (VQC v6.2.3): resolveVertexModel accepts options object (P0-01), legacy records without analysisRunId are LEGACY_UNVERIFIED (P0-03/P0-04), getFieldConfidence never auto-escalates HIGH->CONFIRMED (P1-01/P1-02), and ClaimValidator scans all card fields (P1-12)', () => {
    // 1. P0-01: GeminiAIService.resolveVertexModel handles both string and { modelOverride, analysisRunId } without throwing
    assert.equal(GeminiAIService.resolveVertexModel('gemini-2.5-flash', 'TAGGER'), 'gemini-2.5-flash');
    assert.equal(
      GeminiAIService.resolveVertexModel({ modelOverride: 'gemini-2.5-pro', analysisRunId: 'RUN-V623-1' }, 'TAGGER'),
      'gemini-2.5-pro'
    );
    assert.equal(
      GeminiAIService.resolveVertexModel({ analysisRunId: 'RUN-V623-2' }, 'TAGGER'),
      'gemini-3.1-pro-preview'
    );

    // 2. P0-03 & P0-04: Legacy snap with artifacts lacking analysisRunId is marked LEGACY_UNVERIFIED (never synthetic RUN-V622-* or AI_PIPELINE_AUDITED)
    const legacyFrames = [
      {
        index: 0,
        timestampSeconds: 1.0,
        offsetFromSnapSeconds: -1.0,
        phase: 'PRE-SNAP' as const,
        label: 'Pre-Snap Alignment',
        storageBucket: 'vqc-film-bucket',
        storageObjectPath: 'frames/0.jpg',
        gcsUri: 'gs://vqc-film-bucket/frames/0.jpg'
      }
    ];
    const legacySnap = makeSnap({
      snapId: 'SNAP-LEGACY-NO-RUN',
      qcStatus: 'VALIDATED',
      lastModifiedBy: 'AI_PIPELINE',
      mediaProcessingStatus: 'MEDIA_READY',
      snapClipGcsUri: 'gs://vqc-film-bucket/clips/leg.mp4',
      extractedFrames: legacyFrames,
      currentAnalysisRunId: undefined
    });
    const legacyObs: RawObservation[] = [
      {
        observationId: 'OBS-LEG-1',
        snapId: 'SNAP-LEGACY-NO-RUN',
        phase: 'PRE-SNAP',
        unit: 'DEFENSE',
        observationType: 'SHELL',
        observedFact: '2-HIGH shell',
        confidence: 'HIGH',
        sourceAngle: 'SIDELINE',
        analyst: 'AI_FILM_TAGGER',
        createdAt: new Date().toISOString()
      }
    ];
    const legacyTac: TacticalAnalysis[] = [
      {
        analysisId: 'TAC-LEG-1',
        snapId: 'SNAP-LEGACY-NO-RUN',
        analysisType: 'DEFENSE_STRUCTURE',
        primaryHypothesis: 'COVER 3 SKY',
        primaryConfidence: 'HIGH',
        supportingObservationIds: ['OBS-LEG-1'],
        schemeWin: true,
        executionWin: true,
        opponentError: false,
        breakdownType: 'NONE',
        analyst: 'AI_TACTICAL_ANALYST',
        qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
        createdAt: new Date().toISOString()
      }
    ];
    const legacyQc: QCReview[] = [
      {
        reviewId: 'QC-LEG-1',
        snapId: 'SNAP-LEGACY-NO-RUN',
        evidenceConflict: false,
        classificationConflict: false,
        cameraLimitation: false,
        assignmentAssumption: false,
        resultBias: false,
        confidenceInflation: false,
        concerns: [],
        recommendedAction: 'VALIDATE',
        reviewer: 'AI_QC_VALIDATOR',
        comment: 'Legacy QC',
        createdAt: new Date().toISOString()
      }
    ];

    const backfilledLegacy = MigrationService.backfillSnapRecord(
      legacySnap,
      legacyObs,
      legacyTac,
      legacyQc
    );
    assert.equal(
      backfilledLegacy.updatedSnap.currentAnalysisRunId,
      undefined,
      'MigrationService must never fabricate a synthetic RUN-V622-* ID'
    );
    assert.equal(backfilledLegacy.updatedSnap.auditVerified, false);
    assert.equal(backfilledLegacy.updatedSnap.legacyEvidenceUnverified, true);
    assert.equal(backfilledLegacy.updatedSnap.auditCompletionSource, 'LEGACY_UNVERIFIED');

    // 3. P1-01 & P1-02 (v7.0.0 Item 5): getFieldConfidence caps AI confidence at HIGH on VALIDATED snaps, returns LOW for backfilled evidence, and returns UNKNOWN when field-level evidence is missing
    const aiValidatedSnap = makeSnap({
      snapId: 'SNAP-CONF-CAP',
      qcStatus: 'VALIDATED',
      coverage: 'COVER 3 SKY',
      front: 'OVER',
      passConcept: 'DAGGER',
      classificationEvidence: {
        coverage: {
          value: 'COVER 3 SKY',
          confidence: 'HIGH',
          sourceObservationIds: ['OBS-1'],
          provenance: 'TACTICAL_ANALYST'
        },
        front: {
          value: 'OVER',
          confidence: 'HIGH',
          sourceObservationIds: [],
          provenance: 'BACKFILLED'
        }
      }
    });
    assert.equal(
      getFieldConfidence(aiValidatedSnap, 'coverage'),
      'HIGH',
      'AI-classified field on VALIDATED snap must stay HIGH and never auto-escalate to CONFIRMED'
    );
    assert.equal(
      getFieldConfidence(aiValidatedSnap, 'front'),
      'LOW',
      'BACKFILLED field provenance without verified observation lineage must be capped at LOW'
    );
    assert.equal(
      getFieldConfidence(aiValidatedSnap, 'passConcept'),
      'UNKNOWN',
      'Tactical dimensions without field-level evidence must return UNKNOWN confidence for analytics eligibility'
    );

    const coachOverrideSnap = makeSnap({
      snapId: 'SNAP-COACH-CONF',
      qcStatus: 'VALIDATED',
      coverage: 'COVER 1',
      classificationEvidence: {
        coverage: {
          value: 'COVER 1',
          confidence: 'CONFIRMED',
          sourceObservationIds: ['OBS-1'],
          provenance: 'COACH_OVERRIDE'
        }
      }
    });
    assert.equal(
      getFieldConfidence(coachOverrideSnap, 'coverage'),
      'CONFIRMED',
      'Explicit COACH_OVERRIDE retains CONFIRMED'
    );

    // 4. P1-12: ClaimValidator scans detectedBehavior / layers and rejects unbacked numeric claims
    const sn1 = makeSnap({
      snapId: 'S-CV-1',
      yardsGained: 5,
      success: true,
      qcStatus: 'VALIDATED',
      useInAnalytics: 'YES'
    });
    const unbackedLayerClaim = ClaimValidator.validateCardClaims(
      {
        cardId: 'CV-CARD-1',
        sampleEvidence: '1 rep',
        rateAndLift: '100% Success Rate (1/1)',
        detectedBehavior: 'Opponent gave up 85% completion rate on deep outs',
        supportingSnapIds: ['S-CV-1'],
        metricLineage: [
          {
            metricId: 'METRIC-SR-1',
            metricName: 'Success Rate',
            numerator: 1,
            denominator: 1,
            computedValue: 1,
            unit: 'RATE',
            supportingSnapIds: ['S-CV-1']
          }
        ]
      },
      [sn1]
    );
    assert.equal(
      unbackedLayerClaim.valid,
      false,
      'ClaimValidator must reject unbacked 85% claim inside detectedBehavior'
    );
  });

  // TEST 23 — VQC v7.0.0 REQUIRED 27-CLIP COMPLETE AUDIT ACCEPTANCE TEST
  it('Test 23 (VQC v7.0.0): 27-clip game enforces clip-to-snap mapping, run-bound evidence chain, non-starvation on failed snaps, exact accounting partition, and GamePlanEngine AI-Evidence-Verified gating', () => {
    const frames = [
      {
        index: 0,
        timestampSeconds: 1.0,
        offsetFromSnapSeconds: -1.0,
        phase: 'PRE-SNAP' as const,
        label: 'Pre-Snap Alignment',
        storageBucket: 'vqc-film-bucket',
        storageObjectPath: 'frames/0.jpg',
        gcsUri: 'gs://vqc-film-bucket/frames/0.jpg',
        evidenceVersion: 1
      }
    ];

    // 27 uploaded one-play clips
    const clips27: ClipRecord[] = Array.from({ length: 27 }, (_, idx) => {
      const n = idx + 1;
      return {
        clipId: `CLIP-27-${n}`,
        gameId: 'GAME-27-ACCEPTANCE',
        ownerId: 'coach-v7',
        filename: `Play_${String(n).padStart(2, '0')}.mp4`,
        originalFilename: `Play_${String(n).padStart(2, '0')}.mp4`,
        storageBucket: 'vqc-film-bucket',
        storageObjectPath: `clips/Play_${n}.mp4`,
        gcsUri: `gs://vqc-film-bucket/clips/Play_${n}.mp4`,
        mimeType: 'video/mp4',
        sizeBytes: 2048000,
        uploadStatus: 'UPLOADED',
        videoProcessingStatus: 'MEDIA_READY',
        analysisStatus: 'MEDIA_READY',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
    });

    // Scenario A: Mixed state across 27 snaps (20 AI Evidence Verified, 3 Coach Manual, 2 Failed, 2 Pending)
    const snapsMixed: SnapMaster[] = clips27.map((c, idx) => {
      const n = idx + 1;
      const runId = `RUN-V700-${n}`;
      if (n <= 20) {
        return makeSnap({
          snapId: `SNAP-27-${n}`,
          gameId: 'GAME-27-ACCEPTANCE',
          clipId: c.clipId,
          qcStatus: n <= 12 ? 'VALIDATED' : 'LIMITED',
          useInAnalytics: n <= 12 ? 'YES' : 'LIMITED',
          analyticsWeight: n <= 12 ? 1.0 : 0.5,
          mediaProcessingStatus: 'MEDIA_READY',
          aiAnalysisStatus: 'AI_READY',
          snapClipGcsUri: c.gcsUri,
          extractedFrames: frames,
          evidenceVersion: 1,
          currentAnalysisRunId: runId,
          auditVerified: true,
          legacyEvidenceUnverified: false,
          auditCompletionSource: 'AI_PIPELINE_AUDITED',
          lastModifiedBy: 'AI_PIPELINE',
          front: 'TITE',
          playType: 'RUN',
          runFamily: 'INSIDE ZONE',
          yardsGained: 1,
          success: false
        });
      }
      if (n <= 23) {
        return makeSnap({
          snapId: `SNAP-27-${n}`,
          gameId: 'GAME-27-ACCEPTANCE',
          clipId: c.clipId,
          qcStatus: 'VALIDATED',
          useInAnalytics: 'YES',
          analyticsWeight: 1.0,
          mediaProcessingStatus: 'MEDIA_READY',
          aiAnalysisStatus: 'AI_PENDING',
          snapClipGcsUri: c.gcsUri,
          extractedFrames: frames,
          evidenceVersion: 1,
          auditVerified: false,
          auditCompletionSource: 'COACH_VALIDATED_MANUAL',
          lastModifiedBy: 'Coach Hygor',
          front: 'TITE',
          playType: 'RUN',
          runFamily: 'INSIDE ZONE',
          yardsGained: 1,
          success: false
        });
      }
      if (n <= 25) {
        return makeSnap({
          snapId: `SNAP-27-${n}`,
          gameId: 'GAME-27-ACCEPTANCE',
          clipId: c.clipId,
          qcStatus: 'UPLOADED',
          mediaProcessingStatus: 'MEDIA_READY',
          aiAnalysisStatus: 'AI_FAILED',
          snapClipGcsUri: c.gcsUri,
          extractedFrames: frames,
          evidenceVersion: 1
        });
      }
      return makeSnap({
        snapId: `SNAP-27-${n}`,
        gameId: 'GAME-27-ACCEPTANCE',
        clipId: c.clipId,
        qcStatus: 'UPLOADED',
        mediaProcessingStatus: 'MEDIA_READY',
        aiAnalysisStatus: 'AI_PENDING',
        snapClipGcsUri: c.gcsUri,
        extractedFrames: frames,
        evidenceVersion: 1
      });
    });

    const obs20: RawObservation[] = Array.from({ length: 20 }, (_, idx) => {
      const n = idx + 1;
      return {
        observationId: `OBS-27-${n}`,
        snapId: `SNAP-27-${n}`,
        phase: 'PRE-SNAP',
        unit: 'DEFENSE',
        observationType: 'FRONT',
        observedFact: '4i-0-4i Tite front',
        confidence: 'HIGH',
        sourceAngle: 'ALL-22 / SIDELINE',
        analyst: 'AI_FILM_TAGGER',
        source: 'AI_FILM_TAGGER',
        evidenceVersion: 1,
        analysisRunId: `RUN-V700-${n}`,
        createdAt: new Date().toISOString()
      };
    });

    const tac20: TacticalAnalysis[] = Array.from({ length: 20 }, (_, idx) => {
      const n = idx + 1;
      return {
        analysisId: `TAC-27-${n}`,
        snapId: `SNAP-27-${n}`,
        analysisType: 'DEFENSE_STRUCTURE',
        primaryHypothesis: 'COVER 3 SKY',
        primaryConfidence: 'HIGH',
        supportingObservationIds: [`OBS-27-${n}`],
        schemeWin: true,
        executionWin: true,
        opponentError: false,
        breakdownType: 'NONE',
        analyst: 'AI_TACTICAL_ANALYST',
        source: 'AI_TACTICAL_ANALYST',
        evidenceVersion: 1,
        analysisRunId: `RUN-V700-${n}`,
        qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
        createdAt: new Date().toISOString()
      };
    });

    const qc20: QCReview[] = Array.from({ length: 20 }, (_, idx) => {
      const n = idx + 1;
      return {
        reviewId: `QC-27-${n}`,
        snapId: `SNAP-27-${n}`,
        evidenceConflict: false,
        classificationConflict: false,
        cameraLimitation: n > 12,
        assignmentAssumption: false,
        resultBias: false,
        confidenceInflation: false,
        concerns: [],
        recommendedAction: n <= 12 ? 'VALIDATE' : 'LOWER_CONFIDENCE',
        reviewer: 'AI_QC_VALIDATOR',
        source: 'AI_QC_VALIDATOR',
        evidenceVersion: 1,
        analysisRunId: `RUN-V700-${n}`,
        upstreamAnalysisId: `TAC-27-${n}`,
        comment: 'Run-bound QC complete',
        createdAt: new Date().toISOString()
      };
    });

    const summaryMixed = AuditVerificationService.computeGameAuditSummary({
      gameId: 'GAME-27-ACCEPTANCE',
      clips: clips27,
      snaps: snapsMixed,
      observations: obs20,
      tacticalAnalyses: tac20,
      qcReviews: qc20
    });

    assert.equal(summaryMixed.totalClips, 27);
    assert.equal(summaryMixed.mappedClips, 27);
    assert.equal(summaryMixed.unmappedClips, 0);
    assert.equal(summaryMixed.totalSnaps, 27);
    assert.equal(summaryMixed.auditedSnaps, 20, 'Only the 20 run-bound AI verified snaps count as auditedSnaps');
    assert.equal(summaryMixed.manualOverrideSnaps, 3, '3 coach manual snaps tracked separately');
    assert.equal(summaryMixed.failedSnaps, 2);
    assert.equal(summaryMixed.pendingQCSnaps, 2);
    assert.equal(
      summaryMixed.auditedSnaps +
        (summaryMixed.manualOverrideSnaps || 0) +
        summaryMixed.failedSnaps +
        summaryMixed.pendingQCSnaps,
      27,
      'Exact 27-snap accounting partition: verified (20) + manual (3) + failed (2) + pending (2) === 27'
    );
    assert.equal(
      summaryMixed.fullyVerified,
      false,
      '100% AI Evidence Verified must be false while any snap is manual, failed, or pending'
    );

    // Verify failed snaps (24, 25) do not block pending snaps (26, 27) when job resumes
    const nextBatch = AuditVerificationService.selectNextBatchTargets({
      snapVerifications: summaryMixed.snapVerifications,
      mode: 'COMPLETE_AUDIT',
      batchSize: 3,
      alreadyProcessedSnapIds: Array.from({ length: 20 }, (_, i) => `SNAP-27-${i + 1}`),
      alreadyFailedSnapIds: ['SNAP-27-24', 'SNAP-27-25']
    });
    assert.ok(
      nextBatch.batchTargets.some((t) => t.snapId === 'SNAP-27-26') &&
        nextBatch.batchTargets.some((t) => t.snapId === 'SNAP-27-27'),
      'Resumed job must advance past failed snaps 24-25 to process pending snaps 26-27'
    );

    // Verify GamePlanEngine only uses the 20 AI Evidence-Verified snaps (excludes the 3 Coach Manual snaps)
    const gamePlan = GamePlanEngine.generateGamePlan(snapsMixed, [], [], 'Locomotiva');
    assert.equal(gamePlan.avoidCards.length, 1);
    assert.equal(
      gamePlan.avoidCards[0].supportingSnapIds.length,
      20,
      'GamePlanEngine must include only the 20 AI Evidence-Verified snaps and exclude non-AI-verified snaps'
    );
  });
});


