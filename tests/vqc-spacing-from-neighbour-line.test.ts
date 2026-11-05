import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateSpacingFromNeighbourLine, type Pt } from '../shared/fieldCalibration';

// Ground (X across the field, Y along it, in yards) -> normalized image, through a projective map (strong perspective).
const toImage = (h: number[]) => (X: number, Y: number): Pt => {
  const w = h[6] * X + h[7] * Y + 1;
  return { x: (h[0] * X + h[1] * Y + h[2]) / w, y: (h[3] * X + h[4] * Y + h[5]) / w };
};
const W = 53.33;
const maps: Record<string, number[]> = {
  oblique: [0.0105, 0.0042, 0.1, 0.0004, 0.0215, 0.12, 0.0006, 0.0021],       // strong perspective, tilted
  topdown: [0.0128, 0.0, 0.1, 0.0, 0.0205, 0.1, 0.0, 0.0],                      // affine (parallel sidelines)
  broadcast: [0.0185, -0.0061, 0.05, 0.0, 0.0105, 0.04, 0.0022, 0.0009]
};

test('the distance between A and B is recovered from the neighbouring 5-yard line, for any camera', () => {
  for (const [name, h] of Object.entries(maps)) {
    const img = toImage(h);
    for (const D of [10, 20, 35, 50]) {
      const pts = [img(0, 0), img(W, 0), img(W, D), img(0, D)] as [Pt, Pt, Pt, Pt]; // P1..P4
      assert.ok(pts.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)), name);
      const neighbour = img(0, 5); // where the next painted line (5 yd from A) meets sideline 1 (X=0)
      const r = estimateSpacingFromNeighbourLine(pts, neighbour);
      assert.ok(r.ok, `${name} D=${D}: ${JSON.stringify(r)}`);
      if (r.ok) assert.ok(Math.abs(r.spacingYards - D) < 1e-6, `${name} D=${D} got ${r.spacingYards}`);
    }
  }
});

test('a click a few pixels off the painted line still rounds to the right multiple of 5', () => {
  const img = toImage(maps.oblique);
  const D = 20;
  const pts = [img(0, 0), img(W, 0), img(W, D), img(0, D)] as [Pt, Pt, Pt, Pt];
  const exact = img(0, 5);
  const off = { x: exact.x + 0.003, y: exact.y + 0.002 }; // about 0.3% of the frame
  const r = estimateSpacingFromNeighbourLine(pts, off);
  assert.ok(r.ok);
  if (r.ok) assert.equal(Math.round(r.spacingYards / 5) * 5, D, `got ${r.spacingYards}`);
});

test('a neighbour click that is not between A and B, or degenerate corners, is refused', () => {
  const img = toImage(maps.oblique);
  const pts = [img(0, 0), img(W, 0), img(W, 20), img(0, 20)] as [Pt, Pt, Pt, Pt];
  assert.equal(estimateSpacingFromNeighbourLine(pts, img(0, 30)).ok, false);   // beyond B
  assert.equal(estimateSpacingFromNeighbourLine(pts, img(0, -5)).ok, false);   // behind A
  assert.equal(estimateSpacingFromNeighbourLine(pts, img(0, 0)).ok, false);    // on A itself
  const same: [Pt, Pt, Pt, Pt] = [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 }, { x: 0.6, y: 0.6 }, { x: 0.5, y: 0.5 }];
  assert.equal(estimateSpacingFromNeighbourLine(same, { x: 0.5, y: 0.55 }).ok, false);
});
