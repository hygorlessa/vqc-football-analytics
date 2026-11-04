import test from 'node:test';
import assert from 'node:assert/strict';
import { applyHomography, buildFieldMapper, computeHomography, type Pt } from '../shared/fieldCalibration';

// Synthetic camera: ground (x across 0..53.33, y along 0..40 yards) -> normalized image.
// A mildly perspective view with a rotation, so the test is not trivially affine.
const groundToImage = (g: Pt): Pt => {
  const w = 1 + 0.004 * g.x + 0.006 * g.y;
  return { x: (0.08 + 0.015 * g.x + 0.002 * g.y) / w, y: (0.05 + 0.004 * g.x + 0.018 * g.y) / w };
};
const W = 53.33;
const D = 20;

const corners = (order: 'cw' | 'ccw'): [Pt, Pt, Pt, Pt] => {
  const g: Pt[] = order === 'cw'
    ? [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: D }, { x: 0, y: D }]
    : [{ x: W, y: 0 }, { x: 0, y: 0 }, { x: 0, y: D }, { x: W, y: D }];
  return g.map(groundToImage) as [Pt, Pt, Pt, Pt];
};

test('homography round-trips its four control points and rejects degenerate input', () => {
  const src: Pt[] = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.15 }, { x: 0.85, y: 0.9 }, { x: 0.15, y: 0.8 }];
  const dst: Pt[] = [{ x: 0, y: 0 }, { x: 53, y: 0 }, { x: 53, y: 20 }, { x: 0, y: 20 }];
  const h = computeHomography(src, dst)!;
  src.forEach((p, i) => {
    const q = applyHomography(h, p)!;
    assert.ok(Math.hypot(q.x - dst[i].x, q.y - dst[i].y) < 1e-6);
  });
  const collinear: Pt[] = [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.2 }, { x: 0.3, y: 0.3 }, { x: 0.4, y: 0.4 }];
  assert.equal(computeHomography(collinear, dst), null);
});

test('a clicked ground point is recovered in yards, relative to the ball, attacker view (toward B)', () => {
  const ballGround = { x: 26, y: 8 };
  const m = buildFieldMapper({
    imagePoints: corners('cw'), lineSpacingYards: D, fieldWidthYards: W, attackToward: 'B',
    ball: groundToImage(ballGround)
  });
  assert.ok(m.ok);
  if (!m.ok) return;
  // 5 yards behind the ball and 10 yards to the +x side. Attacking toward +y, the attacker's
  // left is the +x side, so u = W - x.
  const p = m.toDiagram(groundToImage({ x: 36, y: 3 }));
  assert.ok(Math.abs(p.d - -5) < 1e-6, `d=${p.d}`);
  assert.ok(Math.abs(p.u - (W - 36)) < 1e-6, `u=${p.u}`);
  assert.ok(Math.abs(m.lineDs.a - -8) < 1e-6 && Math.abs(m.lineDs.b - 12) < 1e-6);
});

test('attack toward A flips both axes (180 degree rotation), never a mirror', () => {
  const ball = groundToImage({ x: 26, y: 8 });
  const b = buildFieldMapper({ imagePoints: corners('cw'), lineSpacingYards: D, fieldWidthYards: W, attackToward: 'B', ball });
  const a = buildFieldMapper({ imagePoints: corners('cw'), lineSpacingYards: D, fieldWidthYards: W, attackToward: 'A', ball });
  assert.ok(a.ok && b.ok);
  if (!a.ok || !b.ok) return;
  const pt = groundToImage({ x: 10, y: 12 });
  const pa = a.toDiagram(pt);
  const pb = b.toDiagram(pt);
  assert.ok(Math.abs(pa.d + pb.d) < 1e-6);
  assert.ok(Math.abs(pa.u + pb.u - W) < 1e-6);
});

test('clicking the corners counter-clockwise gives the same non-mirrored diagram', () => {
  const ball = groundToImage({ x: 26, y: 8 });
  const cw = buildFieldMapper({ imagePoints: corners('cw'), lineSpacingYards: D, fieldWidthYards: W, attackToward: 'B', ball });
  const ccw = buildFieldMapper({ imagePoints: corners('ccw'), lineSpacingYards: D, fieldWidthYards: W, attackToward: 'B', ball });
  assert.ok(cw.ok && ccw.ok);
  if (!cw.ok || !ccw.ok) return;
  assert.equal(cw.mirroredClickOrder, false);
  assert.equal(ccw.mirroredClickOrder, true);
  for (const g of [{ x: 12, y: 4 }, { x: 40, y: 15 }, { x: 26, y: 9 }]) {
    const p1 = cw.toDiagram(groundToImage(g));
    const p2 = ccw.toDiagram(groundToImage(g));
    assert.ok(Math.abs(p1.u - p2.u) < 1e-5 && Math.abs(p1.d - p2.d) < 1e-5);
  }
});

test('invalid calibrations are rejected, not guessed', () => {
  const ball = groundToImage({ x: 26, y: 8 });
  const base = { imagePoints: corners('cw'), lineSpacingYards: D, fieldWidthYards: W, attackToward: 'B' as const, ball };
  assert.equal(buildFieldMapper({ ...base, lineSpacingYards: 2 }).ok, false);
  assert.equal(buildFieldMapper({ ...base, fieldWidthYards: 80 }).ok, false);
  assert.equal(buildFieldMapper({ ...base, ball: { x: 1.4, y: 0.5 } }).ok, false);
  const bowtie: [Pt, Pt, Pt, Pt] = [base.imagePoints[0], base.imagePoints[2], base.imagePoints[1], base.imagePoints[3]];
  assert.equal(buildFieldMapper({ ...base, imagePoints: bowtie }).ok, false);
  const line: [Pt, Pt, Pt, Pt] = [{ x: 0.1, y: 0.1 }, { x: 0.2, y: 0.1 }, { x: 0.3, y: 0.1 }, { x: 0.4, y: 0.1 }];
  assert.equal(buildFieldMapper({ ...base, imagePoints: line }).ok, false);
});
