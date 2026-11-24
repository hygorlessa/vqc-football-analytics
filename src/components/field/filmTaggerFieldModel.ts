/**
 * What the 2D field draws from the labels the Film Tagger (or the coach's review) stored on a snap.
 * Pure functions, so the reading of those labels is tested on its own. Nothing here looks at video or at the coach's
 * frame marks: the field is a model drawn from labels, and it says so.
 */
import { acrossToOffenseLane, resolveFacing, type OffenseCensus, type OffenseFacing } from '../../../server/football/playerCensus';

export type OffenseGeometry = 'TRIPS' | 'TREY' | 'TRIO' | 'DOUBLES' | 'ACE' | 'SLOT' | 'EMPTY' | 'BUNCH' | 'STACK' | 'HEAVY';

const text = (value: unknown) => String(value ?? '').toUpperCase();
/** "UNKNOWN", empty and "NONE" mean the model did not read it; they are never drawn as if they were a label. */
export const isRead = (value: unknown): boolean => {
  const v = text(value).trim();
  return v !== '' && v !== 'UNKNOWN' && v !== 'NONE' && v !== 'N/A';
};

/**
 * Backs first, tight ends second: 10P = 1 RB + 0 TE (4 WR), 11P = 1 RB + 1 TE, 12P = 1 RB + 2 TE, 00P/01P = no RB (empty).
 * The earlier code read "10P" as Empty, which drew five receivers for an ordinary one-back set.
 */
export function parsePersonnel(value: unknown): { backs: number; tightEnds: number } | null {
  const m = /^\s*(\d)(\d)\s*P?\b/i.exec(text(value));
  return m ? { backs: Number(m[1]), tightEnds: Number(m[2]) } : null;
}

/**
 * Offense geometry from the formation name first, then the family, and only then from personnel.
 * Personnel alone never overrides a formation the model named: "DOUBLES / 2x2" with 10P is Doubles.
 */
export function geometryFromLabels(input: { formation?: unknown; formationFamily?: unknown; personnel?: unknown; distribution?: unknown }): OffenseGeometry {
  const f = text(input.formation);
  const fam = text(input.formationFamily);
  const both = `${f} | ${fam}`;
  const p = parsePersonnel(input.personnel);

  if (/\bEMPTY\b/.test(both)) return 'EMPTY';
  if (/\bBUNCH\b/.test(both)) return 'BUNCH';
  if (/\bSTACK\b/.test(both)) return 'STACK';
  if (/TREY|Y-TRIPS|WING TRIPS/.test(f)) return 'TREY';
  if (/\bTRIO\b/.test(f)) return 'TRIO';
  if (/\bACE\b/.test(f) || (f.includes('BALANCED') && p?.tightEnds === 2)) return 'ACE';
  if (/\b(SLOT|TWINS|PRO|DEUCE)\b/.test(f)) return 'SLOT';
  if (/2\s*X\s*2|DOUBLES/.test(both)) return 'DOUBLES';
  if (/TRIPS|3\s*X\s*1|1\s*X\s*3/.test(both)) return 'TRIPS';
  if (/HEAVY|I-FORM|JUMBO|TANK/.test(both)) return 'HEAVY';
  // No usable name, but the receiver count read from the players is still a reading: 2x2 and 3x1/1x3 are unambiguous.
  const dist = text(input.distribution).replace(/\s+/g, '');
  if (dist === '2X2') return 'DOUBLES';
  if (/^(3X1|1X3|3X0|0X3)$/.test(dist)) return 'TRIPS';
  // The model named no usable formation: fall back to personnel, and only for what personnel really says.
  if (p) {
    if (p.backs === 0) return 'EMPTY';
    if (p.tightEnds >= 2 || p.backs >= 2) return 'HEAVY';
  }
  return 'TRIPS';
}

/** "SHOTGUN OFFSET RIGHT" / "OFFSET_LEFT" -> the side the back lines up on, or null when the label says nothing about it. */
export function offsetSideFromBackfield(value: unknown): 'LEFT' | 'RIGHT' | null {
  const m = /OFFSET[\s_-]*(LEFT|RIGHT)/.exec(text(value));
  return m ? (m[1] as 'LEFT' | 'RIGHT') : null;
}

export interface DefensivePersonnel { dl: number; lb: number; db: number }

/** "4-2-5 NICKEL" -> 4/2/5; "4-3 BASE" -> 4/3/4. Anything that does not add up to 11 is treated as not read. */
export function parseDefensivePersonnel(value: unknown): DefensivePersonnel | null {
  const m = /(\d)\s*-\s*(\d)(?:\s*-\s*(\d))?/.exec(text(value));
  if (!m) return null;
  const dl = Number(m[1]);
  const lb = Number(m[2]);
  const db = m[3] === undefined ? 11 - dl - lb : Number(m[3]);
  return dl + lb + db === 11 && db >= 0 ? { dl, lb, db } : null;
}

/** A base defense (four defensive backs) has no nickel: the fifth back becomes a third linebacker. */
export const isBaseDefense = (value: unknown): boolean => parseDefensivePersonnel(value)?.db === 4;

/** No formation name, family or receiver count was read: the offense must not be drawn as a generic model that looks like a reading. */
export const isOffenseUnread = (read: { formation?: unknown; formationFamily?: unknown; atSnapDistribution?: unknown }): boolean =>
  !isRead(read.formation) && !isRead(read.formationFamily) && !isRead(read.atSnapDistribution);

export interface CensusSpot { id: string; role: 'QB' | 'RB' | 'TE' | 'WR' | 'OL'; placement: 'ATTACHED' | 'DETACHED' | 'BACKFIELD'; x: number; y: number }

/**
 * Field spots for the players the Tagger listed, and only for those. Lane (offense-relative, from the screen side and the
 * offense direction) picks left or right; placement picks the line, the slot or the backfield; the exact spot inside that
 * band is a layout choice, not a measurement. Players whose side cannot be established are left out and counted.
 * shortcut: schematic spacing (36 per lineman, 70 per split receiver), upgrade when positions are measured from video.
 */
export function censusSpots(census: OffenseCensus, coachFacing?: OffenseFacing | null): { spots: CensusSpot[]; skipped: number } {
  const { facing, conflict } = resolveFacing(census, coachFacing);
  const spots: CensusSpot[] = [];
  let skipped = 0;
  // The center line does not depend on the direction; every other side does.
  const laneOf = (across: string) => (conflict && across !== 'CENTER' ? null : acrossToOffenseLane(across, facing));
  const add = (role: CensusSpot['role'], placement: CensusSpot['placement'], x: number, y: number) =>
    spots.push({ id: `CENSUS-${spots.length}`, role, placement, x, y });

  const ol = census.players.filter((p) => p.role === 'OL').map((p) => ({ p, lane: laneOf(p.across) }));
  skipped += ol.filter((o) => o.lane === null).length;
  const placedOl = ol.filter((o) => o.lane !== null).sort((a, b) => (a.lane as number) - (b.lane as number));
  placedOl.forEach((_, i) => add('OL', 'ATTACHED', 360 + (i - (placedOl.length - 1) / 2) * 36, 226));

  const qb = census.players.find((p) => p.role === 'QB');
  const qbAtCenter = qb ? qb.placement === 'BACKFIELD' : false;
  if (qb) add('QB', qb.placement, 360, qb.placement === 'BACKFIELD' ? 270 : 236);

  for (const p of census.players.filter((q) => q.role === 'RB' && q.placement === 'BACKFIELD')) {
    const lane = laneOf(p.across);
    if (lane === null) { skipped++; continue; }
    add('RB', 'BACKFIELD', 360 + lane * 36, lane === 0 && qbAtCenter ? 298 : 270);
  }

  for (const role of ['TE', 'WR', 'RB'] as const) {
    for (const placement of ['ATTACHED', 'DETACHED'] as const) {
      // Recompute per player so each keeps its own lane order inside its side and band.
      const players = census.players.filter((q) => q.role === role && q.placement === placement);
      const sides = { left: [] as number[], right: [] as number[] };
      for (const p of players) {
        const lane = laneOf(p.across);
        if (lane === null || lane === 0) { skipped++; continue; }
        sides[lane < 0 ? 'left' : 'right'].push(Math.abs(lane));
      }
      for (const side of ['left', 'right'] as const) {
        sides[side].sort((a, b) => a - b).forEach((_, i) => {
          const x = placement === 'ATTACHED'
            ? (side === 'left' ? 288 - 36 * (i + 1) : 432 + 36 * (i + 1))
            : (side === 'left' ? 90 + 70 * (sides[side].length - 1 - i) : 630 - 70 * (sides[side].length - 1 - i));
          // The innermost of several split receivers on a side lines up off the line (slot).
          add(role, placement, x, placement === 'DETACHED' && i === 0 && sides[side].length > 1 ? 240 : 226);
        });
      }
    }
  }
  return { spots, skipped };
}

/** One line saying which labels the drawing is based on, so the coach can check it against what the Tagger read. */
export function describeTaggerRead(snap: {
  formation?: unknown; backfield?: unknown; offensivePersonnel?: unknown;
  front?: unknown; coverage?: unknown; defensivePersonnel?: unknown;
}): { offense: string[]; defense: string[] } {
  const keep = (...values: unknown[]) => values.filter(isRead).map((v) => String(v).trim());
  return {
    offense: keep(snap.formation, snap.backfield, snap.offensivePersonnel),
    defense: keep(snap.front, snap.coverage, snap.defensivePersonnel)
  };
}
