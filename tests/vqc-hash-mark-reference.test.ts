import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFieldMapper, HASH_MARK_SPAN_YARDS, type FieldCalibrationInput, type Pt } from '../shared/fieldCalibration';
import { CoachFieldLayoutInputSchema } from '../server/football/coachFieldLayout';

// One camera (projective ground -> image) used for every calibration below.
const H = [0.0105, 0.0042, 0.1, 0.0004, 0.0215, 0.12, 0.0006, 0.0021];
const img = (X: number, Y: number): Pt => {
  const w = H[6] * X + H[7] * Y + 1;
  return { x: (H[0] * X + H[1] * Y + H[2]) / w, y: (H[3] * X + H[4] * Y + H[5]) / w };
};
const W = 53.33;
const D = 20;
const ball = img(26, 9);

const calib = (rowLeft: number, rowRight: number, rectangleWidthYards?: number, order: 'cw' | 'ccw' = 'cw', attackToward: 'A' | 'B' = 'B'): FieldCalibrationInput => {
  // lateral reference rows at ground X = rowLeft and rowRight (sidelines: 0 and W)
  const pts = order === 'cw'
    ? [img(rowLeft, 0), img(rowRight, 0), img(rowRight, D), img(rowLeft, D)]
    : [img(rowRight, 0), img(rowLeft, 0), img(rowLeft, D), img(rowRight, D)];
  return {
    imagePoints: pts as [Pt, Pt, Pt, Pt], lineSpacingYards: D, fieldWidthYards: W, attackToward, ball,
    ...(rectangleWidthYards === undefined ? {} : { rectangleWidthYards })
  };
};

test('a hash-mark rectangle gives the same diagram as the sideline rectangle, for every league span', () => {
  const side = buildFieldMapper(calib(0, W));
  assert.ok(side.ok);
  if (!side.ok) return;
  for (const [name, span] of Object.entries(HASH_MARK_SPAN_YARDS)) {
    const left = (W - span) / 2, right = left + span;
    const hash = buildFieldMapper(calib(left, right, span));
    assert.ok(hash.ok, name);
    if (!hash.ok) continue;
    for (const [X, Y] of [[3, 2], [26, 9], [50, 15], [10, 25], [-2, 5]] as [number, number][]) {
      const a = side.toDiagram(img(X, Y)), b = hash.toDiagram(img(X, Y));
      assert.ok(Math.abs(a.u - b.u) < 1e-6 && Math.abs(a.d - b.d) < 1e-6, `${name} (${X},${Y}): ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
    }
    assert.ok(Math.abs(side.lineDs.a - hash.lineDs.a) < 1e-6 && Math.abs(side.lineDs.b - hash.lineDs.b) < 1e-6, name);
  }
});

test('counter-clockwise clicks and attack toward A stay consistent with the sideline calibration', () => {
  const span = HASH_MARK_SPAN_YARDS.NCAA, left = (W - span) / 2, right = left + span;
  for (const attack of ['A', 'B'] as const) {
    const side = buildFieldMapper(calib(0, W, undefined, 'cw', attack));
    const hashCcw = buildFieldMapper(calib(left, right, span, 'ccw', attack));
    assert.ok(side.ok && hashCcw.ok);
    if (!side.ok || !hashCcw.ok) return;
    const p = img(14, 12);
    const a = side.toDiagram(p), b = hashCcw.toDiagram(p);
    assert.ok(Math.abs(a.u - b.u) < 1e-6 && Math.abs(a.d - b.d) < 1e-6, `${attack}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
  }
});

test('the NFL hash span is 18 ft 6 in, NCAA 40 ft and high school 53 ft 4 in', () => {
  assert.ok(Math.abs(HASH_MARK_SPAN_YARDS.NFL - 6.1667) < 1e-3);
  assert.ok(Math.abs(HASH_MARK_SPAN_YARDS.NCAA - 13.3333) < 1e-3);
  assert.ok(Math.abs(HASH_MARK_SPAN_YARDS.HIGH_SCHOOL - 17.7778) < 1e-3);
});

test('a reference wider than the field or narrower than 5 yd is refused', () => {
  assert.equal(buildFieldMapper(calib(0, W, W + 1)).ok, false);
  assert.equal(buildFieldMapper(calib(20, 24, 4)).ok, false);
});

test('the stored contract accepts the optional width, still rejects unknown keys and invalid widths', () => {
  const span = HASH_MARK_SPAN_YARDS.NFL, left = (W - span) / 2, right = left + span;
  const base = (cal: object) => ({
    expectedRevision: 0, expectedEvidenceVersion: 1, expectedSnapMomentSeconds: 3, frameIndex: 1,
    calibration: cal, players: [{ id: 'O1', side: 'OFFENSE', image: { x: 0.4, y: 0.5 } }]
  });
  const ok = calib(left, right, span);
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base(ok)).success, true);
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base(calib(0, W))).success, true); // legacy: no width
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base({ ...ok, rectangleWidthYards: 99 })).success, false);
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base({ ...ok, rectangleWidthYards: 2 })).success, false);
  assert.equal(CoachFieldLayoutInputSchema.safeParse(base({ ...ok, extra: 1 })).success, false);
});
