/**
 * Which run gaps the defense occupies, read from the markers the field DREW (so a Tagger reading is reflected), not from the
 * front label. x grows to the offense's right; the line of scrimmage markers sit at y 190-200, a linebacker stacked behind at 140-185.
 */
export interface GapMarker {
  id: string;
  side: string;
  unit: string;
  x: number;
  y: number;
  label: string;
}
export type GapOccupant = 'DL' | 'LB' | 'NONE';
export interface GapRead {
  id: string;
  label: string;
  x: number;
  occupant: GapOccupant;
  by: string | null;
}

/** Gap centers between the offensive linemen (C 360, guards 324/396, tackles 288/432), as the field draws them. */
export const FIELD_GAPS = [
  { id: 'D_L', label: 'D-L', x: 240 }, { id: 'C_L', label: 'C-L', x: 270 }, { id: 'B_L', label: 'B-L', x: 306 }, { id: 'A_L', label: 'A-L', x: 342 },
  { id: 'A_R', label: 'A-R', x: 378 }, { id: 'B_R', label: 'B-R', x: 414 }, { id: 'C_R', label: 'C-R', x: 450 }, { id: 'D_R', label: 'D-R', x: 480 }
] as const;

const GAP_HALF_WIDTH = 16;
const LINE_MIN_Y = 185;
const LB_MIN_Y = 135;

export function readGapOccupancy(players: readonly GapMarker[]): GapRead[] {
  const defense = players.filter((p) => p.side === 'DEFENSE');
  return FIELD_GAPS.map((g) => {
    const near = (p: GapMarker) => Math.abs(p.x - g.x) <= GAP_HALF_WIDTH;
    const dl = defense.filter((p) => p.unit === 'DL' && p.y >= LINE_MIN_Y && near(p)).sort((a, b) => Math.abs(a.x - g.x) - Math.abs(b.x - g.x))[0];
    if (dl) return { ...g, occupant: 'DL' as const, by: dl.label };
    const lb = defense.filter((p) => p.unit === 'LB' && p.y >= LB_MIN_Y && p.y < LINE_MIN_Y && near(p)).sort((a, b) => Math.abs(a.x - g.x) - Math.abs(b.x - g.x))[0];
    if (lb) return { ...g, occupant: 'LB' as const, by: lb.label };
    return { ...g, occupant: 'NONE' as const, by: null };
  });
}
