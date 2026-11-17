/**
 * Places the defensive markers of the 2D model from the Film Tagger's alignment reading (an AI hypothesis).
 * It only MOVES markers the template already has (ids, roles and responsibilities stay), and only a group whose count
 * matches the template; otherwise that group keeps the template position. x grows to the offense's right.
 */
import type { DefensiveAlignment } from '../../../server/football/defensiveAlignment';

export interface PlacedPlayer {
  id: string;
  side: string;
  unit: string;
  x: number;
  y: number;
  position: string;
  label: string;
  alignment: string;
}

const CENTER_X = 360;
/** Distance from the center, in field units, for each technique (OL are 36 apart: C 360, G 324/396, T 288/432). */
const TECHNIQUE_DX: Record<string, number> = { '0': 0, '1': 18, '2': 36, '2i': 28, '3': 45, '4': 72, '4i': 58, '5': 88, '6': 108, '7': 98, '9': 126 };
const LB_Y = { ON_LINE: 190, SHALLOW: 172, MID: 160, DEEP: 146 } as const;
const LB_SIDE_X = { LEFT: 318, MIDDLE: CENTER_X, RIGHT: 402 } as const;
const NICKEL_X = { LEFT: 185, RIGHT: 535 } as const;
const LB_SPREAD = 34;
/** Lane -2..+2 across the 720-wide field: far left 100, left 230, center 360, right 490, far right 620. */
const LANE_WIDTH = 130;
const DB_Y = { ON_LINE: 190, SHALLOW: 175, MID: 135, DEEP: 95 } as const;

const byX = <T extends { x: number }>(list: T[]) => [...list].sort((a, b) => a.x - b.x);

export function applyDefensiveAlignment<T extends PlacedPlayer>(players: T[], alignment: DefensiveAlignment | null | undefined): T[] {
  if (!alignment) return players;
  const next = new Map<string, T>();

  if (alignment.nickelSide === 'LEFT' || alignment.nickelSide === 'RIGHT') {
    const nickel = players.find((p) => p.side === 'DEFENSE' && p.id === 'NCK');
    if (nickel) next.set(nickel.id, { ...nickel, x: NICKEL_X[alignment.nickelSide] });
  }

  const dlSlots = byX(players.filter((p) => p.side === 'DEFENSE' && p.unit === 'DL'));
  if (alignment.dl.length > 0 && dlSlots.length === alignment.dl.length) {
    const reads = alignment.dl
      .map((d) => ({ ...d, x: CENTER_X + (d.side === 'LEFT' ? -1 : d.side === 'RIGHT' ? 1 : 0) * (TECHNIQUE_DX[d.technique] ?? 0) }))
      .sort((a, b) => a.x - b.x);
    dlSlots.forEach((slot, i) => {
      const r = reads[i];
      next.set(slot.id, { ...slot, x: r.x, y: 194, position: `${r.technique}T`, label: `${r.technique}T`, alignment: `${r.technique}-tech (leitura da IA)` });
    });
  }

  const lbSlots = byX(players.filter((p) => p.side === 'DEFENSE' && p.unit === 'LB'));
  if (alignment.linebackers.length > 0 && lbSlots.length === alignment.linebackers.length) {
    const perSide = { LEFT: 0, MIDDLE: 0, RIGHT: 0 };
    for (const l of alignment.linebackers) perSide[l.side] += 1;
    const seen = { LEFT: 0, MIDDLE: 0, RIGHT: 0 };
    const reads = alignment.linebackers
      .map((l) => {
        const i = seen[l.side]++;
        return { ...l, x: LB_SIDE_X[l.side] + (i - (perSide[l.side] - 1) / 2) * LB_SPREAD, y: LB_Y[l.depth] };
      })
      .sort((a, b) => a.x - b.x);
    lbSlots.forEach((slot, i) => {
      const r = reads[i];
      next.set(slot.id, { ...slot, x: r.x, y: r.y, alignment: `${r.side} · ${r.depth} (leitura da IA)` });
    });
  }

  // The whole secondary, when the Tagger read every back: lane across the field and depth, matched to the template's
  // defensive-back slots from left to right. This runs last, so a read nickel position wins over the vaguer nickelSide.
  const secondary = alignment.secondary ?? [];
  const dbSlots = byX(players.filter((p) => p.side === 'DEFENSE' && p.unit === 'DB'));
  if (secondary.length > 0 && dbSlots.length === secondary.length) {
    const seen = new Map<string, number>();
    const reads = secondary
      .map((s) => {
        const key = `${s.lane}/${s.depth}`;
        const n = seen.get(key) ?? 0;
        seen.set(key, n + 1);
        return { ...s, x: CENTER_X + s.lane * LANE_WIDTH + n * 22, y: DB_Y[s.depth] };
      })
      .sort((a, b) => a.x - b.x);
    dbSlots.forEach((slot, i) => {
      const r = reads[i];
      const label = r.role === 'NICKEL' ? 'NCK' : r.role === 'S' ? 'S' : r.role === 'CB' ? 'CB' : 'DB';
      next.set(slot.id, { ...slot, x: r.x, y: r.y, label, position: label, alignment: `${r.role} · faixa ${r.lane} · ${r.depth} (leitura da IA)` });
    });
  }

  return next.size === 0 ? players : players.map((p) => next.get(p.id) ?? p);
}

/** What the Tagger read of the defense and what the field still draws from its template, for the caption under the field. */
export function describeDefenseReading(alignment: DefensiveAlignment | null | undefined, hasShell: boolean): { read: string[]; template: string[] } {
  const read: string[] = [];
  const template: string[] = [];
  if (alignment && alignment.dl.length > 0) read.push('linha defensiva'); else template.push('linha defensiva');
  if (alignment && alignment.linebackers.length > 0) read.push('linebackers'); else template.push('linebackers');
  if (alignment && (alignment.secondary?.length ?? 0) > 0) read.push('secundária');
  else if (alignment && (alignment.nickelSide === 'LEFT' || alignment.nickelSide === 'RIGHT')) { read.push('nickel'); template.push('CBs e safeties'); }
  else template.push(hasShell ? 'nickel, CBs e safeties (o shell lido não move os marcadores)' : 'nickel, CBs e safeties');
  return { read, template };
}
