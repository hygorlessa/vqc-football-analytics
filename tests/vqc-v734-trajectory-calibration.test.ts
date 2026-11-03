import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  parseTrajectoryCalibration,
  parseTrajectoryCalibrationDraft,
  TRAJECTORY_CALIBRATION_DRAFT_VERSION,
  TRAJECTORY_CALIBRATION_VERSION
} from '../server/analytics/trajectoryCalibrationSchema';

const sha = (digit: string) => digit.repeat(64);
const rosterIds = Array.from({length: 22}, (_, index) => `ATH-${String(index + 1).padStart(2, '0')}`);

function record(athleteId: string) {
  return {
    athleteId,
    presence: 'PRESENT',
    center: {x: 0.5, y: 0.4},
    visibility: 'CLEAR',
    observationMethod: 'MANUAL_OBSERVATION',
    independentObservation: true,
    sourceFrameIndex: null,
    sourceAnnotationId: null,
    reviewStatus: 'HUMAN_CONFIRMED'
  };
}

function sample() {
  const targetFrameIndices = [3, 6, 9];
  return {
    version: TRAJECTORY_CALIBRATION_VERSION,
    datasetSplit: 'DEVELOPMENT',
    purpose: 'INDEPENDENT_TORSO_CENTER_CALIBRATION_ONLY',
    automaticTacticalApproval: false,
    canUseInTacticalAnalysis: false,
    provenance: 'HUMAN_COACH_INDEPENDENT_REOBSERVATION',
    createdAtUtc: '2026-10-17T22:00:00.000Z',
    snapId: 'snap-d01',
    evidenceVersion: 1,
    analysisRunId: 'run-d01',
    sourceVideoSha256: sha('1'),
    sourceManifestSha256: sha('2'),
    sourceClipAnchorSha256: sha('3'),
    sourceInitializationSha256: sha('4'),
    sourceTrajectoryGoldSha256: sha('5'),
    datasetContext: {
      datasetId: 'dataset-development', videoId: 'video-d01', clipId: 'D01',
      correlationGroupId: 'cg-d01', split: 'POLICY_DEVELOPMENT',
      sourceDatasetRegistrySha256: sha('6')
    },
    reviewerId: 'Coach Test',
    pointSemantics: 'TORSO_CENTER',
    targetFrameIndices,
    rosterIds,
    frames: targetFrameIndices.map(frameIndex => ({
      frameIndex,
      frameSha256: sha(String(frameIndex)),
      timestampSeconds: 7.4 + frameIndex * 0.2,
      timestampSemantics: 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS',
      reviewStatus: 'COACH_REVIEWED',
      records: rosterIds.map(record)
    }))
  };
}

describe('VQC 7.3.4 trajectory calibration sidecar', () => {
  it('accepts 66 independently confirmed TORSO_CENTER decisions', () => {
    const parsed = parseTrajectoryCalibration(sample());
    assert.equal(parsed.frames.length, 3);
    assert.equal(parsed.frames.flatMap(frame => frame.records).length, 66);
    assert.ok(parsed.frames.every(frame => frame.records.every(item =>
      item.independentObservation && item.sourceFrameIndex === null)));
  });

  it('accepts partial drafts but blocks incomplete final export', () => {
    const draft: any = sample();
    draft.version = TRAJECTORY_CALIBRATION_DRAFT_VERSION;
    draft.reviewerId = '';
    draft.frames[0].reviewStatus = 'PENDING_REVIEW';
    draft.frames[0].records = draft.frames[0].records.slice(0, 1);
    draft.frames[0].records[0].reviewStatus = 'DRAFT';
    assert.equal(parseTrajectoryCalibrationDraft(draft).frames[0].records.length, 1);
    draft.version = TRAJECTORY_CALIBRATION_VERSION;
    assert.throws(() => parseTrajectoryCalibration(draft));
  });

  it('rejects copied centers, HOLDOUT, tactical approval and prediction fields', () => {
    const copied: any = sample();
    copied.frames[0].records[0].observationMethod = 'MANUAL_CONFIRMED_PREVIOUS_CENTER';
    copied.frames[0].records[0].independentObservation = false;
    copied.frames[0].records[0].sourceFrameIndex = 2;
    assert.throws(() => parseTrajectoryCalibration(copied));

    const holdout: any = sample();
    holdout.datasetSplit = 'HOLDOUT';
    assert.throws(() => parseTrajectoryCalibration(holdout));

    const tactical: any = sample();
    tactical.automaticTacticalApproval = true;
    assert.throws(() => parseTrajectoryCalibration(tactical));

    const prediction: any = sample();
    prediction.prediction = {x: 0.5, y: 0.5};
    assert.throws(() => parseTrajectoryCalibration(prediction));
  });

  it('requires unique ordered target frames and 22 unique athlete IDs', () => {
    const unordered: any = sample();
    unordered.targetFrameIndices = [6, 3, 9];
    assert.throws(() => parseTrajectoryCalibration(unordered));

    const duplicate: any = sample();
    duplicate.rosterIds[21] = duplicate.rosterIds[0];
    assert.throws(() => parseTrajectoryCalibration(duplicate));
  });
});
