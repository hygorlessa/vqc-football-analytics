import test from 'node:test';
import assert from 'node:assert/strict';
import { findDuplicateSnap, DUPLICATE_SNAP_TOLERANCE_SECONDS } from '../server/football/duplicateSnap';

const snap = (snapId: string, clipId: string | undefined, t: number, gameId = 'G1') =>
  ({ snapId, gameId, clipId, snapMomentSeconds: t });

test('same game, same clip and a moment within the tolerance is a duplicate (closest wins)', () => {
  const existing = [snap('A', 'C1', 3.0), snap('B', 'C1', 3.3)];
  const hit = findDuplicateSnap(existing, { gameId: 'G1', clipId: 'C1', snapMomentSeconds: 3.28 });
  assert.equal(hit?.snapId, 'B');
  assert.ok(Math.abs(hit!.deltaSeconds - 0.02) < 1e-9);
});

test('another clip, another game or a moment beyond the tolerance is not a duplicate', () => {
  const existing = [snap('A', 'C1', 3.0)];
  assert.equal(findDuplicateSnap(existing, { gameId: 'G1', clipId: 'C2', snapMomentSeconds: 3.0 }), null);
  assert.equal(findDuplicateSnap(existing, { gameId: 'G2', clipId: 'C1', snapMomentSeconds: 3.0 }), null);
  assert.equal(findDuplicateSnap(existing, { gameId: 'G1', clipId: 'C1', snapMomentSeconds: 3.0 + DUPLICATE_SNAP_TOLERANCE_SECONDS + 0.01 }), null);
});

test('without a clip id or with a non-finite moment nothing is compared', () => {
  const existing = [snap('A', 'C1', 3.0), snap('L', undefined, 3.0)];
  assert.equal(findDuplicateSnap(existing, { gameId: 'G1', clipId: undefined, snapMomentSeconds: 3.0 }), null);
  assert.equal(findDuplicateSnap(existing, { gameId: 'G1', clipId: 'C1', snapMomentSeconds: Number.NaN }), null);
});
