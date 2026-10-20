import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  parseTrackingInitialPoints,
  parseTrackingBenchmarkReport,
  parseTrackingInitialization,
  parseTrackingPredictions,
  TRACKING_INITIAL_POINTS_VERSION,
  TRACKING_PREDICTIONS_VERSION,
  TRACKING_SEMANTIC_BENCHMARK_VERSION,
  TRACKING_SEMANTIC_INITIALIZATION_VERSION,
  TRACKING_SUPERVISOR_CONFIG_VERSION,
  TRACKING_SUPERVISOR_RISK_CONFIG_VERSION,
  TRACKING_SUPERVISOR_RISK_VECTOR_VERSION,
  TRACKING_SUPERVISOR_RISK_VERSION,
  TRACKING_SUPERVISOR_VERSION
} from '../server/analytics/trajectoryTrackingBenchmarkSchema';

const hash = (character: string) => character.repeat(64);
const ids = Array.from({length: 22}, (_, index) => `ATH-${String(index + 1).padStart(2, '0')}`);
const box = (index: number) => ({
  x: 0.02 + (index % 11) * 0.085,
  y: 0.12 + Math.floor(index / 11) * 0.4,
  width: 0.04,
  height: 0.12
});
const point = (index: number) => ({
  x: box(index).x + box(index).width * 0.45,
  y: box(index).y + box(index).height * 0.4
});

function sidecar(): any {
  return {
    version: TRACKING_INITIAL_POINTS_VERSION,
    datasetSplit: 'DEVELOPMENT',
    purpose: 'HUMAN_FRAME_0_TORSO_CENTER_INITIALIZATION_ONLY',
    automaticTacticalApproval: false,
    canUseInTacticalAnalysis: false,
    snapId: 'synthetic-development-snap',
    evidenceVersion: 1,
    analysisRunId: 'synthetic-development-run',
    sourceManifestSha256: hash('a'),
    sourceCoachGoldSha256: hash('b'),
    sourceFrame0Sha256: hash('c'),
    frame0TimestampSeconds: 2,
    timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS',
    width: 640,
    height: 360,
    reviewerId: 'Synthetic Human Reviewer',
    createdAtUtc: '2026-10-16T12:00:00+00:00',
    annotatorSha256: hash('d'),
    points: ids.map((athleteId, index) => ({
      athleteId,
      sourceAnnotationId: `source-${index + 1}`,
      sourceBox: box(index),
      point: point(index),
      pointSemantics: 'TORSO_CENTER',
      annotationMethod: 'MANUAL_CLICK',
      reviewStatus: 'HUMAN_CONFIRMED'
    }))
  };
}

function initialization(): any {
  return {
    version: TRACKING_SEMANTIC_INITIALIZATION_VERSION,
    datasetSplit: 'DEVELOPMENT',
    purpose: 'OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY',
    automaticTacticalApproval: false,
    lineage: {
      snapId: 'synthetic-development-snap', evidenceVersion: 1,
      analysisRunId: 'synthetic-development-run', sourceVideoSha256: hash('e'),
      sourceManifestSha256: hash('a'), sourceCoachGoldSha256: hash('b'),
      sourceFrame0Sha256: hash('c'), frameCount: 3, width: 640, height: 360,
      timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS'
    },
    initialPointsSource: {
      version: TRACKING_INITIAL_POINTS_VERSION,
      sha256: hash('f'), reviewerId: 'Synthetic Human Reviewer',
      reviewStatus: 'HUMAN_CONFIRMED_22_OF_22'
    },
    athletes: ids.map((athleteId, index) => ({
      athleteId, sourceAnnotationId: `source-${index + 1}`, box: box(index),
      initialPoint: point(index), initialPointSemantics: 'TORSO_CENTER'
    }))
  };
}

function supervisorPrediction(): any {
  const init = initialization();
  const identity = [1, 0, 0, 0, 1, 0];
  const estimates = [0, 1, 2].map(frameIndex => ({
    frameIndex, frameSha256: hash(String(frameIndex + 1)),
    status: frameIndex === 0 ? 'IDENTITY' : 'ESTIMATED',
    stepFromPrevious: identity, frame0ToFrame: identity, frameToFrame0: identity,
    featureCount: frameIndex ? 100 : 0, inlierCount: frameIndex ? 90 : 0,
    inlierRatio: frameIndex ? 0.9 : null,
    spatialCoverage: frameIndex ? 0.5 : null,
    medianResidualPx: frameIndex ? 0.2 : null,
    reason: frameIndex ? 'ROBUST_PARTIAL_AFFINE_ACCEPTED' : 'FRAME_0_IDENTITY'
  }));
  const tracks = ids.map((athleteId, index) => ({
    athleteId, sourceAnnotationId: `source-${index + 1}`,
    initializationBox: box(index), normalizationDiagonalPx: 30,
    points: [0, 1, 2].map(frameIndex => ({
      frameIndex, frameSha256: hash(String(frameIndex + 1)),
      timestampSeconds: 2 + frameIndex * 0.2, state: 'TRACKED',
      position: point(index), positionSemantics: 'TORSO_CENTER_TRACKED',
      box: box(index), confidenceDiagnostic: null,
      reason: 'SUPERVISOR_PRIMARY_ACCEPTED_WITH_GUARDRAILS'
    }))
  }));
  const config = {
    version: TRACKING_SUPERVISOR_CONFIG_VERSION,
    maximumBackendDisagreementInitialDiagonals: 0.35,
    maximumStabilizedStepInitialDiagonals: 0.75,
    maximumPairwiseBoxIoU: 0.65,
    crossingDistanceInitialDiagonals: 0.5,
    acceptPrimaryWhenVerifierUnavailable: true,
    requireHumanReviewAfterRecovery: true,
    agreementProvesIdentity: false
  };
  return {
    version: TRACKING_PREDICTIONS_VERSION,
    datasetSplit: 'DEVELOPMENT',
    purpose: 'OFFLINE_MULTIATHLETE_SUPERVISION_ONLY',
    automaticTacticalApproval: false,
    canUseInTacticalAnalysis: false,
    identityStatus: 'INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0',
    inputPolicy: 'PRIMARY_AND_VERIFIER_PREDICTIONS_ONLY',
    sourceInitializationSha256: hash('f'),
    lineage: init.lineage,
    run: {
      runId: 'tracking-supervisor-synthetic',
      createdAtUtc: '2026-10-16T12:01:00+00:00',
      algorithm: 'SUPERVISOR_MIL_FLOW', repetition: 1, seed: 7,
      implementationVersion: TRACKING_SUPERVISOR_VERSION,
      configurationSha256: hash('9'), configuration: config,
      environment: {python: '3.11', opencv: '4.12', numpy: '2.2.6', platform: 'test'},
      performance: {wallTimeSeconds: 2, processCpuSeconds: 1.8,
        peakWorkingSetBytes: 1000, cpuToWallRatio: 0.9}
    },
    camera: {model: 'PARTIAL_AFFINE_RANSAC', estimates},
    tracks,
    supervision: {
      version: TRACKING_SUPERVISOR_VERSION,
      primaryAlgorithm: 'TRACKER_MIL', verifierAlgorithm: 'OPTICAL_FLOW_ROI',
      primaryPredictionSha256: hash('7'), verifierPredictionSha256: hash('8'),
      sourceInitializationSha256: hash('f'),
      performanceAccounting: 'SERIAL_COMPONENT_SUM_NO_CONCURRENCY_ASSUMPTION',
      fusionPerformance: {wallTimeSeconds: 0.01, processCpuSeconds: 0.01,
        peakWorkingSetBytes: 1000},
      decisions: [0, 1, 2].flatMap(frameIndex => ids.map(athleteId => ({
        athleteId, frameIndex, primaryState: 'TRACKED', verifierState: 'TRACKED',
        outputState: 'TRACKED', backendDisagreementPx: 0,
        backendDisagreementInitialDiagonals: 0,
        stabilizedStepInitialDiagonals: frameIndex ? 0 : null,
        maximumOtherPrimaryBoxIoU: 0, cameraStatus: frameIndex ? 'ESTIMATED' : 'IDENTITY',
        flags: ['AGREEMENT_NEVER_CERTIFIES_IDENTITY'], identityCertified: false
      })))
    }
  };
}

function riskSupervisorPrediction(): any {
  const document = supervisorPrediction();
  document.run.implementationVersion = TRACKING_SUPERVISOR_RISK_VERSION;
  document.run.configuration = {
    version: TRACKING_SUPERVISOR_RISK_CONFIG_VERSION,
    policyMode: 'ORDERED_BOOLEAN_GUARDS_NO_SCORE',
    maximumBackendDisagreementInitialDiagonals: 0.35,
    maximumStabilizedStepInitialDiagonals: 0.75,
    maximumPairwiseBoxIoU: 0.65,
    crossingDistanceInitialDiagonals: 0.5,
    acceptPrimaryWhenVerifierUnavailable: false,
    requireHumanReviewAfterRecovery: true,
    recoveryMode: 'PERSIST_UNCERTAIN_UNTIL_EXTERNAL_HUMAN_REVIEW',
    agreementProvesIdentity: false,
    commonModeAnchorGuard: {
      enabled: true,
      otherToOwnDistanceRatio: 0.75,
      minimumOwnDistanceInitialDiagonals: 0.5,
      requireBothBackendsSameNearestOtherAnchor: true
    }
  };
  document.supervision.version = TRACKING_SUPERVISOR_RISK_VERSION;
  document.supervision.decisions = document.supervision.decisions.map((decision: any) => ({
    ...decision,
    policyDecision: decision.frameIndex === 0 ? 'HUMAN_INITIALIZATION' : 'ACCEPT_PRIMARY',
    triggeredGuardrails: [],
    riskVector: {
      version: TRACKING_SUPERVISOR_RISK_VECTOR_VERSION,
      eligibleAtInference: true,
      primaryInitialAnchor: {
        ownDistanceInitialDiagonals: 0,
        nearestOtherDistanceInitialDiagonals: 1,
        nearestOtherAthleteId: decision.athleteId === 'ATH-01' ? 'ATH-02' : 'ATH-01',
        otherToOwnDistanceRatio: null,
        ambiguousWithInitialAnchor: false
      },
      verifierInitialAnchor: {
        ownDistanceInitialDiagonals: 0,
        nearestOtherDistanceInitialDiagonals: 1,
        nearestOtherAthleteId: decision.athleteId === 'ATH-01' ? 'ATH-02' : 'ATH-01',
        otherToOwnDistanceRatio: null,
        ambiguousWithInitialAnchor: false
      },
      sharedNearestOtherAnchorId: null,
      commonModeAnchorAmbiguity: false,
      recoveryReviewStatus: 'NOT_REQUIRED'
    }
  }));
  return document;
}

describe('VQC 7.3.4-C human semantic initialization and supervisor contracts', () => {
  it('accepts only 22 manual, human-confirmed TORSO_CENTER points', () => {
    assert.equal(parseTrackingInitialPoints(sidecar()).points.length, 22);
    const outside = sidecar();
    outside.points[0].point = {x: 0.99, y: 0.99};
    assert.throws(() => parseTrackingInitialPoints(outside));
    const automatic = sidecar();
    automatic.points[0].annotationMethod = 'BOX_CENTER';
    assert.throws(() => parseTrackingInitialPoints(automatic));
  });

  it('requires all semantic initialization points and their sidecar lineage', () => {
    assert.equal(parseTrackingInitialization(initialization()).athletes.length, 22);
    const missing = initialization();
    missing.athletes[0].initialPoint = null;
    missing.athletes[0].initialPointSemantics = null;
    assert.throws(() => parseTrackingInitialization(missing));
  });

  it('accepts auditable supervisor decisions but never identity certification', () => {
    const parsed = parseTrackingPredictions(supervisorPrediction());
    assert.equal(parsed.supervision?.decisions.length, 66);
    const certified = supervisorPrediction();
    certified.supervision.decisions[0].identityCertified = true;
    assert.throws(() => parseTrackingPredictions(certified));
    const promoted = supervisorPrediction();
    promoted.canUseInTacticalAnalysis = true;
    assert.throws(() => parseTrackingPredictions(promoted));
  });

  it('accepts the frozen inference-only V2 policy and rejects GOLD leakage', () => {
    const parsed = parseTrackingPredictions(riskSupervisorPrediction());
    assert.equal(parsed.run.implementationVersion, TRACKING_SUPERVISOR_RISK_VERSION);
    const contaminated = riskSupervisorPrediction();
    contaminated.supervision.decisions[1].riskVector.normalizedCenterError = 0.1;
    assert.throws(() => parseTrackingPredictions(contaminated));
    const mismatched = riskSupervisorPrediction();
    mismatched.supervision.decisions[1].policyDecision = 'WITHHOLD_PRIMARY';
    assert.throws(() => parseTrackingPredictions(mismatched));
  });

  it('binds semantic benchmark reports to initialization and common opportunities', () => {
    const metric = (algorithm: 'TRACKER_MIL' | 'SUPERVISOR_MIL_FLOW') => ({
      algorithm, observations: 10, meanCenterErrorPx: 4,
      meanNormalizedCenterError: 0.1, meanCompensatedDisplacementErrorPx: 2
    });
    const report: any = {
      version: TRACKING_SEMANTIC_BENCHMARK_VERSION,
      datasetSplit: 'DEVELOPMENT',
      purpose: 'OFFLINE_TRACKING_BENCHMARK_MEASUREMENT_ONLY',
      status: 'MEASURED_WITH_HUMAN_TRAJECTORY_REFERENCE',
      automaticTacticalApproval: false, canUseInTacticalAnalysis: false,
      footballMotion: 'NOT_EVALUATED', generatedAtUtc: '2026-10-16T12:02:00+00:00',
      sourceTrajectoryGoldSha256: hash('1'), sourceManifestSha256: hash('2'),
      sourceInitializationSha256: hash('3'),
      initializationPointSemantics: 'HUMAN_TORSO_CENTER_22_OF_22',
      predictionInputs: [{fileName: 'supervisor.json', sha256: hash('4'),
        algorithm: 'SUPERVISOR_MIL_FLOW', repetition: 1, runId: 'supervisor-run'}],
      frame0ExcludedFromAccuracy: true,
      iouAvailability: 'UNAVAILABLE_NO_LATER_HUMAN_BOXES',
      observations: [], runs: [], algorithms: [], athletes: [], frames: [],
      commonOpportunityComparison: {
        algorithms: ['TRACKER_MIL', 'SUPERVISOR_MIL_FLOW'],
        comparableOpportunities: 10, totalHumanMeasurableOpportunities: 12,
        metrics: [metric('TRACKER_MIL'), metric('SUPERVISOR_MIL_FLOW')]
      },
      supervisorSummary: {
        runs: 1, evaluatedDecisions: 198, tracked: 180, uncertain: 12,
        lost: 3, abstained: 3, verifierUnavailablePrimaryAccepted: 4,
        backendDisagreementsAboveLimit: 5, excessiveOverlaps: 2,
        possibleCrossings: 1, recoveriesRequiringHumanReview: 3
      },
      caveats: ['Synthetic semantic benchmark contract only.']
    };
    assert.equal(parseTrackingBenchmarkReport(report).commonOpportunityComparison?.comparableOpportunities, 10);
    delete report.sourceInitializationSha256;
    assert.throws(() => parseTrackingBenchmarkReport(report));
  });
});
