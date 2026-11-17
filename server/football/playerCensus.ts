/**
 * Per-player offensive census read by the Film Tagger and the Formation Verifier (an AI HYPOTHESIS, never a confirmed
 * fact). The agents list the players they see; the COUNTS (2x2, trips, backfield...) are then computed here, so a single
 * misplaced player shows up as that player and not as a different summary. Sides are offense-relative.
 *
 * Fails closed: one invalid entry drops the whole census, and a census that does not account for the five non-QB
 * eligibles exactly once is not used to derive geometry.
 */
import type { FormationGeometry, ReceiverDistribution } from '../types/football';

export const CENSUS_ROLES = ['QB', 'RB', 'TE', 'WR', 'OL'] as const;
export type CensusRole = (typeof CENSUS_ROLES)[number];
export type CensusSide = 'LEFT' | 'MIDDLE' | 'RIGHT';
export type CensusPlacement = 'ATTACHED' | 'DETACHED' | 'BACKFIELD';
export const OFFENSE_FACINGS = ['SCREEN_LEFT', 'SCREEN_RIGHT', 'SCREEN_UP', 'SCREEN_DOWN', 'UNKNOWN'] as const;
export type OffenseFacing = (typeof OFFENSE_FACINGS)[number];

export interface CensusPlayer {
  role: CensusRole;
  side: CensusSide;
  placement: CensusPlacement;
  frameIndex: number;
}

export interface OffenseCensus {
  source: 'AI_HYPOTHESIS';
  offenseFacing: OffenseFacing;
  facingEvidence: string;
  players: CensusPlayer[];
  evidenceFrameIndices: number[];
}

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
const ELIGIBLE: readonly CensusRole[] = ['RB', 'TE', 'WR'];

export function normalizeOffenseCensus(raw: unknown, frameCount: number): OffenseCensus | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.players) || r.players.length === 0 || r.players.length > 22) return null;

  const players: CensusPlayer[] = [];
  for (const entry of r.players) {
    const o = (entry ?? {}) as Record<string, unknown>;
    const role = up(o.role) as CensusRole;
    const side = up(o.side) as CensusSide;
    const placement = up(o.placement) as CensusPlacement;
    const frameIndex = o.frameIndex;
    if (!(CENSUS_ROLES as readonly string[]).includes(role)) return null;
    if (!['LEFT', 'MIDDLE', 'RIGHT'].includes(side)) return null;
    if (!['ATTACHED', 'DETACHED', 'BACKFIELD'].includes(placement)) return null;
    if (!Number.isInteger(frameIndex) || (frameIndex as number) < 0 || (frameIndex as number) >= frameCount) return null;
    // Only players that are not in the backfield have a left/right side of the formation; the QB and the OL are not eligibles.
    if (placement !== 'BACKFIELD' && side === 'MIDDLE') return null;
    players.push({ role, side, placement, frameIndex: frameIndex as number });
  }

  const facingRaw = up(r.offenseFacing);
  const facingEvidence = typeof r.facingEvidence === 'string' ? r.facingEvidence.trim().slice(0, 300) : '';
  // A direction without a visible reason is not a direction.
  const offenseFacing: OffenseFacing =
    (OFFENSE_FACINGS as readonly string[]).includes(facingRaw) && facingEvidence.length > 0 ? (facingRaw as OffenseFacing) : 'UNKNOWN';

  return {
    source: 'AI_HYPOTHESIS',
    offenseFacing,
    facingEvidence,
    players,
    evidenceFrameIndices: [...new Set(players.map((p) => p.frameIndex))].sort((a, b) => a - b)
  };
}

const DISTRIBUTIONS = new Set<string>(['0X3', '3X0', '1X1', '1X2', '2X1', '1X3', '3X1', '2X2', '2X3', '3X2', '1X4', '4X1', '0X4', '4X0', '0X5', '5X0']);

export interface CensusDerivation {
  usable: boolean;
  issues: string[];
  patch: Partial<FormationGeometry>;
  eligibleCount: number;
}

/** Counts computed from the listed players: nothing here is taken from the model's own summary. */
export function deriveGeometryFromCensus(census: OffenseCensus): CensusDerivation {
  const eligibles = census.players.filter((p) => ELIGIBLE.includes(p.role));
  const outside = eligibles.filter((p) => p.placement !== 'BACKFIELD');
  const backfield = eligibles.filter((p) => p.placement === 'BACKFIELD');
  const count = (list: CensusPlayer[], side: CensusSide, placement?: CensusPlacement) =>
    list.filter((p) => p.side === side && (placement === undefined || p.placement === placement)).length;

  const issues: string[] = [];
  if (eligibles.length !== 5) issues.push(`CENSUS_ELIGIBLE_TOTAL_${eligibles.length}_NOT_5`);
  if (census.players.filter((p) => p.role === 'QB').length > 1) issues.push('CENSUS_MULTIPLE_QB');
  if (issues.length > 0) return { usable: false, issues, patch: {}, eligibleCount: eligibles.length };

  const left = count(outside, 'LEFT');
  const right = count(outside, 'RIGHT');
  const distribution = `${left}X${right}`;
  const known = census.offenseFacing !== 'UNKNOWN';
  const tripsSide: FormationGeometry['tripsSide'] = !known
    ? 'UNKNOWN'
    : distribution === '3X1' || distribution === '3X0'
    ? 'LEFT'
    : distribution === '1X3' || distribution === '0X3'
    ? 'RIGHT'
    : 'NONE';

  return {
    usable: true,
    issues: known ? [] : ['CENSUS_OFFENSE_FACING_UNKNOWN: left/right are not established, only the unordered counts are reliable'],
    eligibleCount: 5,
    patch: {
      atSnapDistribution: (DISTRIBUTIONS.has(distribution) ? distribution : 'UNKNOWN') as ReceiverDistribution,
      eligibleLeft: left,
      eligibleRight: right,
      backfieldEligibleCount: backfield.length,
      attachedEligibleLeft: count(outside, 'LEFT', 'ATTACHED'),
      attachedEligibleRight: count(outside, 'RIGHT', 'ATTACHED'),
      detachedEligibleLeft: count(outside, 'LEFT', 'DETACHED'),
      detachedEligibleRight: count(outside, 'RIGHT', 'DETACHED'),
      emptyBackfield: backfield.length === 0,
      tripsSide
    }
  };
}

export interface CensusApplication {
  geometry: FormationGeometry;
  applied: boolean;
  /** Fields where the model's own summary disagreed with the counts computed from its player list. */
  overridden: string[];
  notes: string[];
}

/** Replaces the model's stated counts with the ones computed from its player list, when the list is usable. */
export function applyCensusToGeometry(geometry: FormationGeometry, census: OffenseCensus | null): CensusApplication {
  if (!census) return { geometry, applied: false, overridden: [], notes: [] };
  const derived = deriveGeometryFromCensus(census);
  if (!derived.usable) {
    return { geometry, applied: false, overridden: [], notes: [`CENSUS_UNUSED: ${derived.issues.join(', ')}; the stated counts were kept and are unverified.`] };
  }
  const overridden = (Object.keys(derived.patch) as Array<keyof FormationGeometry>).filter(
    (k) => geometry[k] !== undefined && geometry[k] !== null && geometry[k] !== derived.patch[k]
  ).map(String);
  const capped = census.offenseFacing === 'UNKNOWN' && (geometry.confidence === 'HIGH' || geometry.confidence === 'CONFIRMED')
    ? 'MEDIUM' as const
    : geometry.confidence;
  const notes = [
    `CENSUS_DERIVED: counts computed from ${census.players.length} listed players; offense facing ${census.offenseFacing}.`,
    ...derived.issues,
    ...(overridden.length ? [`CENSUS_OVERRODE_STATED_COUNTS: ${overridden.join(', ')}.`] : [])
  ];
  return {
    geometry: { ...geometry, ...derived.patch, confidence: capped, evidenceFrameIndices: census.evidenceFrameIndices, notes: [...geometry.notes, ...notes] },
    applied: true,
    overridden,
    notes
  };
}

/** Where two censuses place players differently, by side and placement, so a coach can see WHICH player differs. */
export function compareCensuses(a: OffenseCensus, b: OffenseCensus, nameA = 'A', nameB = 'B'): string[] {
  const bucket = (c: OffenseCensus) => {
    const m = new Map<string, number>();
    for (const p of c.players.filter((x) => ELIGIBLE.includes(x.role))) {
      const key = `${p.side}/${p.placement}`;
      m.set(key, (m.get(key) ?? 0) + 1);
    }
    return m;
  };
  const ma = bucket(a);
  const mb = bucket(b);
  const diffs: string[] = [];
  for (const key of [...new Set([...ma.keys(), ...mb.keys()])].sort()) {
    const x = ma.get(key) ?? 0;
    const y = mb.get(key) ?? 0;
    if (x !== y) diffs.push(`${key}: ${nameA} ${x} vs ${nameB} ${y}`);
  }
  if (a.offenseFacing !== b.offenseFacing && a.offenseFacing !== 'UNKNOWN' && b.offenseFacing !== 'UNKNOWN') {
    diffs.push(`FACING: ${nameA} ${a.offenseFacing} vs ${nameB} ${b.offenseFacing}`);
  }
  return diffs;
}
