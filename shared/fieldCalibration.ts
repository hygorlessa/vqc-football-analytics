/**
 * Field calibration from four coach-clicked reference points.
 *
 * The coach clicks the four corners of a rectangle on the field in the video frame
 * (two yard lines x the two sidelines), in this order:
 *   P1 = yard line A x sideline 1, P2 = yard line A x sideline 2,
 *   P3 = yard line B x sideline 2, P4 = yard line B x sideline 1.
 * With the real distance between the two lines and the field width, a homography maps any
 * clicked ground point (a player's feet) in the frame to field yards.
 *
 * Nothing here is detected or inferred: every input is a coach click and the output is
 * pure geometry. Image coordinates are normalized (0..1) on both axes; because a
 * homography composed with an independent x/y scaling is still a homography, no pixel size
 * is needed as long as calibration and players use the same normalized frame.
 *
 * Output coordinates (diagram frame, attacker's view):
 *   u = yards across the field, 0 at the attacker's LEFT sideline, fieldWidthYards at the right.
 *   d = yards downfield from the ball (negative = behind the ball, toward the offense's backfield).
 */
export interface Pt {
  x: number;
  y: number;
}

export type AttackToward = 'A' | 'B';

/** Narrowest lateral reference allowed (NFL hash marks are 6.17 yd apart). */
export const MIN_RECTANGLE_WIDTH_YARDS = 5;

/** Standard distances between the two rows of hash marks (yards). */
export const HASH_MARK_SPAN_YARDS = { NFL: 18.5 / 3, NCAA: 40 / 3, HIGH_SCHOOL: 160 / 9 } as const;

export interface FieldCalibrationInput {
  imagePoints: [Pt, Pt, Pt, Pt];
  lineSpacingYards: number;
  fieldWidthYards: number;
  /**
   * Distance between the two lateral reference lines the corners were clicked on, centred on the field.
   * Omitted = sideline to sideline (= fieldWidthYards). With the hash-mark rows it is the hash span above.
   */
  rectangleWidthYards?: number;
  /**
   * Yards between the sideline on the side of points 1 and 4 and the clicked rectangle. Omitted = the rectangle is centred
   * on the field. 0 = points 1 and 4 sit ON a sideline (the other edge on a hash row, say); (W - width) = points 2 and 3 do.
   */
  rectangleOffsetYards?: number;
  attackToward: AttackToward;
  ball: Pt;
}

export interface FieldMapper {
  ok: true;
  /** Maps a normalized image point (ground contact) to the attacker's-view diagram frame. */
  toDiagram: (p: Pt) => { u: number; d: number };
  /** d of the two calibrated yard lines (A and B), used to draw reference lines. */
  lineDs: { a: number; b: number };
  fieldWidthYards: number;
  /** true when the click order was counter-clockwise and the target was mirrored to avoid a mirrored diagram. */
  mirroredClickOrder: boolean;
}

export type FieldMapperResult = FieldMapper | { ok: false; reason: string };

function signedArea(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

function isConvex(p: Pt[]): boolean {
  let sign = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i];
    const b = p[(i + 1) % p.length];
    const c = p[(i + 2) % p.length];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-9) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** Solves A x = b (n x n) with partial pivoting; null when singular. */
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = col + 1; r < n; r++) {
      const f = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let c = r + 1; c < n; c++) s -= m[r][c] * x[c];
    x[r] = s / m[r][r];
  }
  return x;
}

/** Homography (3x3, h33 = 1) mapping src[i] -> dst[i]; null when degenerate. */
export function computeHomography(src: Pt[], dst: Pt[]): number[] | null {
  if (src.length !== 4 || dst.length !== 4) return null;
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = src[i];
    const { x: X, y: Y } = dst[i];
    a.push([x, y, 1, 0, 0, 0, -x * X, -y * X]);
    b.push(X);
    a.push([0, 0, 0, x, y, 1, -x * Y, -y * Y]);
    b.push(Y);
  }
  const h = solveLinear(a, b);
  return h ? [...h, 1] : null;
}

export function applyHomography(h: number[], p: Pt): Pt | null {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  if (!Number.isFinite(w) || Math.abs(w) < 1e-12) return null;
  const x = (h[0] * p.x + h[1] * p.y + h[2]) / w;
  const y = (h[3] * p.x + h[4] * p.y + h[5]) / w;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

const inUnit = (p: Pt) =>
  Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

export function buildFieldMapper(cal: FieldCalibrationInput): FieldMapperResult {
  const { imagePoints, lineSpacingYards: D, fieldWidthYards: W } = cal;
  // The clicked rectangle spans the whole field (sideline to sideline) unless the coach used another pair of
  // lateral reference lines (the two rows of hash marks), which are centred on the field.
  const Wr = cal.rectangleWidthYards ?? W;
  if (!imagePoints.every(inUnit) || !inUnit(cal.ball)) {
    return { ok: false, reason: 'Pontos fora da imagem.' };
  }
  if (!(D >= 5 && D <= 100) || !(W >= 40 && W <= 60)) {
    return { ok: false, reason: 'Distância entre linhas ou largura do campo fora do intervalo válido.' };
  }
  if (!(Wr >= MIN_RECTANGLE_WIDTH_YARDS && Wr <= W)) {
    return { ok: false, reason: 'Largura entre as linhas de referência laterais fora do intervalo válido.' };
  }
  // Yards between each sideline and the clicked rectangle: symmetric about the field centre unless the coach clicked from a
  // sideline to a hash row (then one edge is on a sideline).
  const offset14 = cal.rectangleOffsetYards ?? (W - Wr) / 2; // side of points 1 and 4
  if (!(offset14 >= 0 && offset14 <= W - Wr + 1e-9)) {
    return { ok: false, reason: 'Posição do retângulo em relação à lateral fora do campo.' };
  }
  const offset23 = W - Wr - offset14;                         // side of points 2 and 3
  if (!isConvex(imagePoints)) {
    return { ok: false, reason: 'Os 4 pontos não formam um retângulo visível (ordem errada ou pontos alinhados).' };
  }
  // Click order must be P1 -> P2 -> P3 -> P4 around the rectangle. Mirror the target when the
  // image order is counter-clockwise so the diagram is never a mirror image of reality.
  const mirrored = signedArea(imagePoints) < 0;
  const target: Pt[] = mirrored
    ? [{ x: Wr, y: 0 }, { x: 0, y: 0 }, { x: 0, y: D }, { x: Wr, y: D }]
    : [{ x: 0, y: 0 }, { x: Wr, y: 0 }, { x: Wr, y: D }, { x: 0, y: D }];
  const h = computeHomography(imagePoints, target);
  if (!h) return { ok: false, reason: 'Calibração degenerada.' };
  // Round-trip check of the four corners.
  for (let i = 0; i < 4; i++) {
    const q = applyHomography(h, imagePoints[i]);
    if (!q || Math.hypot(q.x - target[i].x, q.y - target[i].y) > 1e-6) {
      return { ok: false, reason: 'Calibração degenerada.' };
    }
  }
  const ballField = applyHomography(h, cal.ball);
  if (!ballField) return { ok: false, reason: 'Posição da bola inválida.' };
  const dir = cal.attackToward === 'B' ? 1 : -1;
  // After mirroring, x = 0 is the edge of points 2 and 3 instead of 1 and 4.
  const sideAtX0 = mirrored ? offset23 : offset14;
  const toDiagram = (p: Pt) => {
    const f = applyHomography(h, p);
    if (!f) return { u: NaN, d: NaN };
    return { u: dir === -1 ? sideAtX0 + f.x : W - sideAtX0 - f.x, d: dir * (f.y - ballField.y) };
  };
  return {
    ok: true,
    toDiagram,
    lineDs: { a: dir * (0 - ballField.y), b: dir * (D - ballField.y) },
    fieldWidthYards: W,
    mirroredClickOrder: mirrored
  };
}

export type ScaleFromNeighbourLine =
  | { ok: true; fractionAlongAB: number; spacingYards: number }
  | { ok: false; reason: 'DEGENERATE_POINTS' | 'NEIGHBOUR_OUTSIDE_AB' };

/**
 * The coach clicks where the painted line NEXT TO yard line A (the first one toward B, `neighbourYards` away,
 * 5 yards on a standard field) crosses sideline 1, the same sideline the P1 and P4 corners sit on. Along that
 * sideline the image positions of A (=P1), B (=P4), the click X and the vanishing point V of the field's long
 * direction (where the two clicked sidelines meet, or infinity when they are parallel in the image) give the
 * world fraction t of X between A and B through a cross ratio, which does not depend on the camera:
 *     t / (t - 1) = [s_x / (s_x - 1)] * [(s_v - 1) / s_v]       (s = position along the image line, A=0, B=1)
 * Then the distance between A and B is neighbourYards / t. Pure geometry from four corner clicks plus one more
 * click; the coach still sees and can edit the resulting number.
 */
export function estimateSpacingFromNeighbourLine(
  imagePoints: readonly [Pt, Pt, Pt, Pt],
  neighbour: Pt,
  neighbourYards = 5
): ScaleFromNeighbourLine {
  const [p1, p2, p3, p4] = imagePoints;
  const ab = { x: p4.x - p1.x, y: p4.y - p1.y };
  const abLen2 = ab.x * ab.x + ab.y * ab.y;
  if (abLen2 < 1e-12 || !(neighbourYards > 0)) return { ok: false, reason: 'DEGENERATE_POINTS' };
  // position of the click projected onto line A->B (A=0, B=1)
  const sx = ((neighbour.x - p1.x) * ab.x + (neighbour.y - p1.y) * ab.y) / abLen2;
  // vanishing point: intersection of line P1->P4 with line P2->P3 (the two sidelines)
  const d2 = { x: p3.x - p2.x, y: p3.y - p2.y };
  const den = ab.x * d2.y - ab.y * d2.x;
  let ratioV = 1; // (s_v - 1) / s_v, equal to 1 when V is at infinity
  if (Math.abs(den) > 1e-9 * Math.sqrt(abLen2 * (d2.x * d2.x + d2.y * d2.y))) {
    const sv = ((p2.x - p1.x) * d2.y - (p2.y - p1.y) * d2.x) / den;
    if (Math.abs(sv) > 1e-9 && Number.isFinite(sv)) ratioV = (sv - 1) / sv;
  }
  if (Math.abs(sx - 1) < 1e-9) return { ok: false, reason: 'NEIGHBOUR_OUTSIDE_AB' };
  const q = (sx / (sx - 1)) * ratioV;
  if (!Number.isFinite(q) || Math.abs(q - 1) < 1e-12) return { ok: false, reason: 'DEGENERATE_POINTS' };
  const t = q / (q - 1);
  if (!Number.isFinite(t) || t <= 0.02 || t >= 1) return { ok: false, reason: 'NEIGHBOUR_OUTSIDE_AB' };
  return { ok: true, fractionAlongAB: t, spacingYards: neighbourYards / t };
}