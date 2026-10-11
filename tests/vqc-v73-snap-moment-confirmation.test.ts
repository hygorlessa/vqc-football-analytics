import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SnapMaster } from '../server/types/football';
import { assessRecordedSnapMomentConfirmation } from '../server/analytics/snapMomentConfirmation';

function snap(overrides: Partial<SnapMaster> = {}): SnapMaster {
  return {
    snapId: 'GAME-100-S001',
    snapMomentSeconds: 4.42, clipStartSeconds: 0, clipEndSeconds: 9.5,
    segmentationStatus: 'UNCONFIRMED', snapMomentSource: 'DEFAULT_ESTIMATE',
    mediaProcessingStatus: 'MEDIA_READY', frameExtractionStatus: 'PENDING',
    evidenceVersion: 1, extractedFrames: [], ...overrides
  } as SnapMaster;
}

describe('VQC 7.3 — Coach T=0 confirmation', () => {
  it('preserves registered moment and frames while recording attestation', () => {
    const old = snap();
    const x = assessRecordedSnapMomentConfirmation(old, 4.42, true);
    assert.equal(x.ok, true);
    if (!x.ok) return;
    assert.deepEqual(x.updates, { segmentationStatus: 'COACH_CONFIRMED', snapMomentSource: 'COACH' });
    assert.equal(x.framesNeedRefresh, true);
    assert.equal(old.segmentationStatus, 'UNCONFIRMED');
    assert.equal(old.snapMomentSeconds, 4.42);
  });
  it('is idempotent when the same time is already confirmed', () => {
    const x = assessRecordedSnapMomentConfirmation(snap({ segmentationStatus: 'COACH_CONFIRMED', snapMomentSource: 'COACH' }), 4.42, true);
    assert.equal(x.ok, true);
    if (x.ok) { assert.equal(x.alreadyConfirmed, true); assert.deepEqual(x.updates, {}); }
  });
  it('rejects non-playable media and malformed requested timestamp', () => {
    for (const val of [undefined, NaN, Infinity, -1, '4.42']) {
      const x = assessRecordedSnapMomentConfirmation(snap(), val, true);
      assert.equal(x.ok, false);
      if (!x.ok) assert.equal(x.httpStatus, 400);
    }
    const x = assessRecordedSnapMomentConfirmation(snap(), 4.42, false);
    assert.equal(x.ok, false);
    if (!x.ok) assert.equal(x.errorCode, 'MEDIA_NOT_PLAYABLE');
  });
  it('rejects stale T=0 and corrupted stored time', () => {
    const stale = assessRecordedSnapMomentConfirmation(snap({ snapMomentSeconds: 5.2 }), 4.42, true);
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.httpStatus, 409);
    const invalid = assessRecordedSnapMomentConfirmation(snap({ snapMomentSeconds: 12 }), 12, true);
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.equal(invalid.httpStatus, 422);
  });
  it('distinguishes incomplete legacy frames from evidence-ready current version', () => {
    const extractedFrames = Array.from({ length: 12 }, (_, index) => ({
      index, evidenceVersion: 2, storageBucket: 'test', storageObjectPath: 'frame' + index + '.jpg'
    })) as SnapMaster['extractedFrames'];
    const x = assessRecordedSnapMomentConfirmation(snap({
      frameExtractionStatus: 'COMPLETED', evidenceVersion: 2, extractedFrames
    }), 4.42, true);
    assert.equal(x.ok, true);
    if (x.ok) assert.equal(x.framesNeedRefresh, false);
  });
});
