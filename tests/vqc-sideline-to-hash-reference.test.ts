import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFieldMapper, HASH_MARK_SPAN_YARDS, type FieldCalibrationInput, type Pt } from '../shared/fieldCalibration';
import { CoachFieldLayoutInputSchema } from '../server/football/coachFieldLayout';
import { lateralFromSaved, lateralGeometry, sidelineToHashYards } from '../src/components/field/lateralReference';

// One camera (projective ground -> image) used for every calibration below.
const H = [0.0105, 0.0042, 0.1, 0.0004, 0.0215, 0.12, 0.0006, 0.0021];
const img = (X: number, Y: number): Pt => {
  const w = H[6] * X + H[7] * Y + 1;
  return { x: (H[0] * X + H[1] * Y + H[2]) / w, y: (H[3] * X + H[4] * Y + H[5]) / w };
};
const W = 53.33;
const D = 20;
const ball = img(26, 9);

/** Corners 1..4 on ground X = x1 (points 1 and 4) and X = x2 (points 2 and 3). */
const calib = (x1: number, x2: number, extra: Partial<FieldCalibrationInput> = {}, attackToward: 'A' | 'B' = 'B'): FieldCalibrationInput => ({
  imagePoints: [img(x1, 0), img(x2, 0), img(x2, D), img(x1, D)] as [Pt, Pt, Pt, Pt],
  lineSpacingYards: D, fieldWidthYards: W, attackToward, ball, ...extra
});
const same = (a: { u: number; d: number }, b: { u: number; d: number }) => Math.abs(a.u - b.u) < 1e-6 && Math.abs(a.d - b.d) < 1e-6;
const probes: [number, number][] = [[3, 2], [26, 9], [50, 15], [10, 25], [-2, 5]];

test('sideline-to-hash clicks give the same diagram as sideline-to-sideline, for every league and both click orders', () => {
  for (const attack of ['A', 'B'] as const) {
    const reference = buildFieldMapper(calib(0, W, {}, attack));
    assert.ok(reference.ok);
    if (!reference.ok) return;
    for (const league of ['NFL', 'NCAA', 'HS'] as const) {
      const dist = sidelineToHashYards(league, W);
      // points 1 and 4 on the sideline at X = 0, points 2 and 3 on the hash row at X = dist
      const a = buildFieldMapper(calib(0, dist, { rectangleWidthYards: dist, rectangleOffsetYards: 0 }, attack));
      // points 1 and 4 on the hash row at X = W - dist, points 2 and 3 on the sideline at X = W
      const b = buildFieldMapper(calib(W - dist, W, { rectangleWidthYards: dist, rectangleOffsetYards: W - dist }, attack));
      assert.ok(a.ok && b.ok, `${league} ${attack}`);
      if (!a.ok || !b.ok) continue;
      for (const [X, Y] of probes) {
        assert.ok(same(reference.toDiagram(img(X, Y)), a.toDiagram(img(X, Y))), `${league} ${attack} P14 (${X},${Y})`);
        assert.ok(same(reference.toDiagram(img(X, Y)), b.toDiagram(img(X, Y))), `${league} ${attack} P23 (${X},${Y})`);
      }
    }
  }
});

test('the far sideline can be the clicked one: mirrored (counter-clockwise) clicks still match', () => {
  const dist = sidelineToHashYards('NCAA', W);
  const ref = buildFieldMapper(calib(0, W));
  // counter-clockwise order: swap the roles of the two vertical edges
  const ccw: FieldCalibrationInput = {
    imagePoints: [img(dist, 0), img(0, 0), img(0, D), img(dist, D)] as [Pt, Pt, Pt, Pt],
    lineSpacingYards: D, fieldWidthYards: W, attackToward: 'B', ball, rectangleWidthYards: dist, rectangleOffsetYards: W - dist
  };
  const m = buildFieldMapper(ccw);
  assert.ok(ref.ok && m.ok);
  if (!ref.ok || !m.ok) return;
  for (const [X, Y] of probes) assert.ok(same(ref.toDiagram(img(X, Y)), m.toDiagram(img(X, Y))), `(${X},${Y})`);
});

test('the default is still a centred rectangle and an offset outside the field is refused', () => {
  const span = HASH_MARK_SPAN_YARDS.NFL, left = (W - span) / 2;
  const centred = buildFieldMapper(calib(left, left + span, { rectangleWidthYards: span }));
  const explicit = buildFieldMapper(calib(left, left + span, { rectangleWidthYards: span, rectangleOffsetYards: left }));
  assert.ok(centred.ok && explicit.ok);
  if (centred.ok && explicit.ok) for (const [X, Y] of probes) assert.ok(same(centred.toDiagram(img(X, Y)), explicit.toDiagram(img(X, Y))));
  assert.equal(buildFieldMapper(calib(0, 20, { rectangleWidthYards: 20, rectangleOffsetYards: -1 })).ok, false);
  assert.equal(buildFieldMapper(calib(0, 20, { rectangleWidthYards: 20, rectangleOffsetYards: 40 })).ok, false);
});

test('the stored contract accepts the offset and rejects invalid ones', () => {
  const dist = sidelineToHashYards('NFL', W);
  const base = (cal: object) => ({
    expectedRevision: 0, expectedEvidenceVersion: 1, expectedSnapMomentSeconds: 3, frameIndex: 1,
    calibration: cal, players: [{ id: 'O1', side: 'OFFENSE', image: { x: 0.4, y: 0.5 } }]
  });
  const ok = calib(0, dist, { rectangleWidthYards: dist, rectangleOffsetYards: 0 });
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base(ok)).success, true);
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base({ ...ok, rectangleOffsetYards: -2 })).success, false);
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base({ ...ok, rectangleOffsetYards: 70 })).success, false);
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base({ ...ok, rectangleOffsetYards: 40 })).success, false); // 40 + 23.6 > 53.33
});

test('the selector geometry and the restore from a saved layout agree', () => {
  const dist = sidelineToHashYards('NFL', W);
  assert.ok(Math.abs(dist - 23.58) < 0.01);
  assert.deepEqual(lateralGeometry('SIDELINES', null, W, 'P14'), { width: undefined, offset: undefined });
  const g14 = lateralGeometry('SIDE_HASH_NFL', null, W, 'P14');
  const g23 = lateralGeometry('SIDE_HASH_NFL', null, W, 'P23');
  assert.ok(Math.abs((g14.width as number) - dist) < 1e-9 && g14.offset === 0);
  assert.ok(Math.abs((g23.offset as number) - (W - dist)) < 1e-9);
  assert.deepEqual(lateralFromSaved(g14.width as number, g14.offset, W), { ref: 'SIDE_HASH_NFL', custom: null, sidelineAt: 'P14' });
  assert.deepEqual(lateralFromSaved(g23.width as number, g23.offset, W), { ref: 'SIDE_HASH_NFL', custom: null, sidelineAt: 'P23' });
  // older saved layouts (no offset) still restore as before
  assert.equal(lateralFromSaved(undefined, undefined, W).ref, 'SIDELINES');
  assert.equal(lateralFromSaved(HASH_MARK_SPAN_YARDS.NCAA, undefined, W).ref, 'HASH_NCAA');
  assert.equal(lateralFromSaved(30, undefined, W).ref, 'CUSTOM');
});
