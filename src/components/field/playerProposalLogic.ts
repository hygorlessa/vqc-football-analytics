import type { Pt } from '../../../shared/fieldCalibration';

export type ProposedBox = { score: number; foot: Pt; group: number };
export type ProposedPlayer = { id: string; side: 'OFFENSE' | 'DEFENSE'; image: Pt };
export type ProposalSelection = {
  players: ProposedPlayer[];
  counts: { offense: number; defense: number; outsideField: number; unknownColour: number; overCap: number };
};

const MAX_PER_SIDE = 11;
const FIELD_MARGIN = 0.015; // normalized, around the calibrated quad, so feet on the painted lines still count

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function grow(poly: Pt[], by: number): Pt[] {
  const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
  const cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
  return poly.map(p => {
    const d = Math.hypot(p.x - cx, p.y - cy) || 1;
    return { x: p.x + ((p.x - cx) / d) * by, y: p.y + ((p.y - cy) / d) * by };
  });
}

/**
 * Turns detector boxes into reviewable markers. Only feet inside the calibrated quad are kept; boxes without a
 * usable colour are dropped (never forced into a side); at most 11 per side (highest score) are kept. Ids go
 * left to right. These are hypotheses: referees, coaches and sideline people may still be among them.
 */
export function selectFieldProposals(boxes: ProposedBox[], calibrationQuad: Pt[], offenseGroup: 0 | 1): ProposalSelection {
  const counts = { offense: 0, defense: 0, outsideField: 0, unknownColour: 0, overCap: 0 };
  const field = grow(calibrationQuad, FIELD_MARGIN);
  const sides: Record<'OFFENSE' | 'DEFENSE', ProposedBox[]> = { OFFENSE: [], DEFENSE: [] };
  for (const b of boxes) {
    if (!pointInPolygon(b.foot, field)) { counts.outsideField++; continue; }
    if (b.group !== 0 && b.group !== 1) { counts.unknownColour++; continue; }
    sides[b.group === offenseGroup ? 'OFFENSE' : 'DEFENSE'].push(b);
  }
  const players: ProposedPlayer[] = [];
  for (const side of ['OFFENSE', 'DEFENSE'] as const) {
    const sorted = [...sides[side]].sort((a, b) => b.score - a.score);
    counts.overCap += Math.max(0, sorted.length - MAX_PER_SIDE);
    const kept = sorted.slice(0, MAX_PER_SIDE).sort((a, b) => a.foot.x - b.foot.x);
    const prefix = side === 'OFFENSE' ? 'O' : 'D';
    kept.forEach((b, i) => players.push({ id: `${prefix}${i + 1}`, side, image: { x: b.foot.x, y: b.foot.y } }));
    counts[side === 'OFFENSE' ? 'offense' : 'defense'] = kept.length;
  }
  return { players, counts };
}
