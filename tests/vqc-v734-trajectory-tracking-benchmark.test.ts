import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  parseTrackingBenchmarkReport,
  parseTrackingInitialization,
  parseTrackingPredictions,
  TRACKING_BENCHMARK_VERSION,
  TRACKING_CONFIG_VERSION,
  TRACKING_INITIALIZATION_VERSION,
  TRACKING_PREDICTIONS_VERSION,
  TRACKING_STRATIFIED_MULTICLIP_BENCHMARK_VERSION
} from '../server/analytics/trajectoryTrackingBenchmarkSchema';

const sha = (character: string) => character.repeat(64);
const ids = Array.from({length: 22}, (_, index) => `ATH-${String(index + 1).padStart(2, '0')}`);

function initialization(): any {
  return {
    version: TRACKING_INITIALIZATION_VERSION,
    datasetSplit: 'DEVELOPMENT',
    purpose: 'OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY',
    automaticTacticalApproval: false,
    lineage: {
      snapId: 'synthetic-development-snap', evidenceVersion: 1,
      analysisRunId: 'synthetic-development-run', sourceVideoSha256: sha('a'),
      sourceManifestSha256: sha('b'), sourceCoachGoldSha256: sha('c'),
      sourceFrame0Sha256: sha('d'), frameCount: 3, width: 640, height: 360,
      timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS'
    },
    athletes: ids.map((athleteId, index) => ({
      athleteId, sourceAnnotationId: `source-${index + 1}`,
      box: {x: 0.01 + index * 0.04, y: 0.2, width: 0.02, height: 0.08},
      initialPoint: null, initialPointSemantics: null
    }))
  };
}

const configuration = {
  version: TRACKING_CONFIG_VERSION,
  opencvThreads: 1,
  camera: {
    maxCorners: 800, qualityLevel: 0.01, minDistancePx: 12,
    forwardBackwardMaxPx: 1.5, ransacResidualPx: 2.5, minimumInliers: 12,
    minimumInlierRatio: 0.45, minimumSpatialCoverage: 0.06,
    maximumMedianResidualPx: 2.5, maximumScaleChange: 0.04,
    maximumRotationDegrees: 4
  },
  opticalFlow: {
    maxCorners: 48, qualityLevel: 0.01, minDistancePx: 3,
    minimumTrackedFeatures: 4, forwardBackwardMaxPx: 1.5,
    minimumInlierRatio: 0.5, maximumStepScaleChange: 0.35
  },
  template: {
    scales: [0.85, 0.925, 1, 1.075, 1.15], searchRadiusBoxMultiples: 2.25,
    minimumScore: 0.42, minimumPeakMargin: 0.015, updateTemplate: false
  },
  identitySuspicion: {otherToOwnDistanceRatio: 0.75, minimumOwnErrorInitialDiagonals: 0.5}
};

function predictions(): any {
  const init = initialization();
  const identity = [1, 0, 0, 0, 1, 0];
  return {
    version: TRACKING_PREDICTIONS_VERSION,
    datasetSplit: 'DEVELOPMENT',
    purpose: 'OFFLINE_TRACKING_BENCHMARK_PREDICTIONS_ONLY',
    automaticTacticalApproval: false,
    canUseInTacticalAnalysis: false,
    identityStatus: 'INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0',
    inputPolicy: 'MANIFEST_PIXELS_AND_FRAME_0_INITIALIZATION_ONLY',
    sourceInitializationSha256: sha('e'),
    lineage: init.lineage,
    run: {
      runId: 'tracking-synthetic-run', createdAtUtc: '2026-10-16T03:00:00+00:00',
      algorithm: 'FIXED_IMAGE', repetition: 1, seed: 1,
      implementationVersion: 'VQC-7.3.4-TRACKER-ADAPTERS-01',
      configurationSha256: sha('f'), configuration,
      environment: {python: '3.11.9', opencv: '4.12.0', numpy: '2.2.6', platform: 'test'},
      performance: {wallTimeSeconds: 1, processCpuSeconds: 0.5,
        peakWorkingSetBytes: 1000, cpuToWallRatio: 0.5}
    },
    camera: {
      model: 'PARTIAL_AFFINE_RANSAC',
      estimates: [0, 1, 2].map(frameIndex => ({
        frameIndex, frameSha256: String(frameIndex + 1).repeat(64),
        status: frameIndex === 0 ? 'IDENTITY' : 'ESTIMATED',
        stepFromPrevious: identity, frame0ToFrame: identity, frameToFrame0: identity,
        featureCount: frameIndex ? 100 : 0, inlierCount: frameIndex ? 80 : 0,
        inlierRatio: frameIndex ? 0.8 : null, spatialCoverage: frameIndex ? 0.5 : null,
        medianResidualPx: frameIndex ? 0.2 : null,
        reason: frameIndex ? 'ROBUST_PARTIAL_AFFINE_ACCEPTED' : 'FRAME_0_IDENTITY'
      }))
    },
    tracks: ids.map((athleteId, index) => ({
      athleteId, sourceAnnotationId: `source-${index + 1}`,
      initializationBox: init.athletes[index].box, normalizationDiagonalPx: 30,
      points: [0, 1, 2].map(frameIndex => ({
        frameIndex, frameSha256: String(frameIndex + 1).repeat(64),
        timestampSeconds: 2 + frameIndex * 0.2, state: 'TRACKED',
        position: {x: 0.02 + index * 0.04, y: 0.24},
        positionSemantics: 'BOX_GEOMETRIC_CENTER', box: init.athletes[index].box,
        confidenceDiagnostic: 1, reason: 'FIXED_IN_IMAGE_BASELINE'
      }))
    }))
  };
}

const emptyMetrics = {
  evaluatedOpportunities: 44, tracked: 44, uncertain: 0, lost: 0,
  occluded: 0, abstained: 0, coverage: 1,
  meanCenterErrorPx: 1, medianCenterErrorPx: 1,
  meanNormalizedCenterError: 0.03, medianNormalizedCenterError: 0.03,
  meanCompensatedCenterErrorPx: 1, meanCompensatedDisplacementErrorPx: 0.5,
  meanCumulativeTrajectoryErrorPx: 0.5, fragmentations: 0, reacquisitions: 0,
  identitySwitchSuspicions: 0, wallTimeSeconds: 1, processCpuSeconds: 0.5,
  peakWorkingSetBytes: 1000, variabilityMeanNceStdDev: 0
};

function report(): any {
  const observation = {
    algorithm: 'FIXED_IMAGE', repetition: 1, athleteId: 'ATH-01', frameIndex: 1,
    visibility: 'CLEAR', humanState: 'PRESENT', predictionState: 'TRACKED',
    referencePointSemantics: 'TORSO_CENTER',
    predictionPointSemantics: 'BOX_GEOMETRIC_CENTER', centerSemanticsComparable: false,
    centerErrorPx: 2, normalizedCenterError: 0.06, compensatedCenterErrorPx: 2,
    compensatedDisplacementErrorPx: null, cumulativeTrajectoryErrorPx: null,
    iou: null, identitySwitchSuspicion: false, suspicionReason: null
  };
  const slice = {
    algorithm: 'FIXED_IMAGE', athleteId: 'ATH-01', frameIndex: null,
    evaluatedOpportunities: 2, tracked: 2, coverage: 1,
    meanCenterErrorPx: 2, meanNormalizedCenterError: 0.06,
    meanCompensatedCenterErrorPx: 2, meanCompensatedDisplacementErrorPx: 1,
    identitySwitchSuspicions: 0
  };
  return {
    version: TRACKING_BENCHMARK_VERSION, datasetSplit: 'DEVELOPMENT',
    purpose: 'OFFLINE_TRACKING_BENCHMARK_MEASUREMENT_ONLY',
    status: 'MEASURED_WITH_HUMAN_TRAJECTORY_REFERENCE',
    automaticTacticalApproval: false, canUseInTacticalAnalysis: false,
    footballMotion: 'NOT_EVALUATED', generatedAtUtc: '2026-10-16T03:00:00+00:00',
    sourceTrajectoryGoldSha256: sha('a'), sourceManifestSha256: sha('b'),
    predictionInputs: [{fileName: 'predictions.json', sha256: sha('c'),
      algorithm: 'FIXED_IMAGE', repetition: 1, runId: 'tracking-synthetic-run'}],
    frame0ExcludedFromAccuracy: true,
    iouAvailability: 'UNAVAILABLE_NO_LATER_HUMAN_BOXES', observations: [observation],
    runs: [{algorithm: 'FIXED_IMAGE', repetition: 1, ...emptyMetrics}],
    algorithms: [{algorithm: 'FIXED_IMAGE', repetition: null, ...emptyMetrics}],
    athletes: [slice], frames: [{...slice, athleteId: null, frameIndex: 1}],
    caveats: ['Synthetic contract fixture only.']
  };
}

function stratifiedReport(): any {
  const value = report();
  value.version = TRACKING_STRATIFIED_MULTICLIP_BENCHMARK_VERSION;
  value.sourceInitializationSha256 = sha('d');
  value.initializationPointSemantics = 'HUMAN_TORSO_CENTER_22_OF_22';
  value.datasetContext = {
    datasetId: 'synthetic-dataset', videoId: 'synthetic-video', clipId: 'D01',
    correlationGroupId: 'synthetic-group', split: 'POLICY_DEVELOPMENT',
    sourceDatasetRegistrySha256: sha('e')
  };
  Object.assign(value.observations[0], {
    referenceObservationMethod: 'MANUAL_OBSERVATION',
    referenceIndependentObservation: true,
    referenceSourceFrameIndex: null,
    referenceStratum: 'INDEPENDENT_MANUAL'
  });
  value.referencePolicy = {
    version: 'VQC-7.3.4-REFERENCE-STRATIFICATION-01',
    primaryAccuracyStratum: 'INDEPENDENT_MANUAL',
    secondaryDiagnosticStratum: 'CONFIRMED_REPEAT',
    combinedAccuracyPublished: false,
    operationalCoverageUsesAllLaterOpportunities: true
  };
  value.goldReferenceCounts = {
    laterFrameOpportunities: 1, independentManual: 1,
    confirmedRepeat: 0, nonMeasurable: 0
  };
  value.operationalCoverage = [{
    algorithm: 'FIXED_IMAGE', repetition: 1, totalOpportunities: 1,
    tracked: 1, uncertain: 0, lost: 0, occluded: 0, abstained: 0,
    coverage: 1, fragmentations: 0, reacquisitions: 0,
    wallTimeSeconds: 1, processCpuSeconds: 0.5, peakWorkingSetBytes: 1000
  }];
  const comparison = (referenceStratum: string) => ({
    referenceStratum,
    algorithms: ['TRACKER_MIL', 'OPTICAL_FLOW_ROI'],
    comparableOpportunities: 0, totalHumanMeasurableOpportunities: 0,
    metrics: ['TRACKER_MIL', 'OPTICAL_FLOW_ROI'].map(algorithm => ({
      algorithm, observations: 0, meanCenterErrorPx: null,
      meanNormalizedCenterError: null, meanCompensatedDisplacementErrorPx: null
    }))
  });
  value.visibilities = [];
  value.commonOpportunityComparison = comparison('INDEPENDENT_MANUAL');
  value.confirmedRepeatDiagnostics = {
    runs: [], algorithms: [], athletes: [], frames: [], visibilities: [],
    commonOpportunityComparison: comparison('CONFIRMED_REPEAT')
  };
  return value;
}

describe('VQC 7.3.4 tracking benchmark contracts', () => {
  it('accepts frame-0-only initialization, predictions, and benchmark report', () => {
    assert.equal(parseTrackingInitialization(initialization()).athletes.length, 22);
    assert.equal(parseTrackingPredictions(predictions()).tracks.length, 22);
    assert.equal(parseTrackingBenchmarkReport(report()).frame0ExcludedFromAccuracy, true);
  });

  it('keeps geometric box centers semantically distinct from human torso centers', () => {
    const parsed = parseTrackingBenchmarkReport(report());
    assert.equal(parsed.observations[0].referencePointSemantics, 'TORSO_CENTER');
    assert.equal(parsed.observations[0].predictionPointSemantics, 'BOX_GEOMETRIC_CENTER');
    assert.equal(parsed.observations[0].centerSemanticsComparable, false);
    assert.equal(parsed.observations[0].iou, null);
  });

  it('rejects HOLDOUT, tactical approval, malformed losses, and later-label leakage', () => {
    const holdout = predictions();
    holdout.datasetSplit = 'HOLDOUT';
    assert.throws(() => parseTrackingPredictions(holdout));

    const tactical = predictions();
    tactical.canUseInTacticalAnalysis = true;
    assert.throws(() => parseTrackingPredictions(tactical));

    const frozenLoss = predictions();
    frozenLoss.tracks[0].points[1].state = 'LOST';
    assert.throws(() => parseTrackingPredictions(frozenLoss), /Only TRACKED/);

    const leaked = initialization();
    leaked.frames = [{frameIndex: 1, center: {x: 0.5, y: 0.5}}];
    assert.throws(() => parseTrackingInitialization(leaked));
  });

  it('requires 22 unique initialized identities and complete frame coverage', () => {
    const duplicate = initialization();
    duplicate.athletes[1].athleteId = duplicate.athletes[0].athleteId;
    assert.throws(() => parseTrackingInitialization(duplicate), /22 unique/);

    const incomplete = predictions();
    incomplete.tracks[0].points.pop();
    assert.throws(() => parseTrackingPredictions(incomplete), /frame count mismatch/);
  });

  it('requires explicit provenance separation in stratified multiclip reports', () => {
    assert.equal(parseTrackingBenchmarkReport(stratifiedReport()).referencePolicy?.combinedAccuracyPublished,
      false);
    const contaminated = stratifiedReport();
    contaminated.observations[0].referenceStratum = 'CONFIRMED_REPEAT';
    assert.throws(() => parseTrackingBenchmarkReport(contaminated), /conflicts/);

    const blended = stratifiedReport();
    blended.referencePolicy.combinedAccuracyPublished = true;
    assert.throws(() => parseTrackingBenchmarkReport(blended));
  });
});
