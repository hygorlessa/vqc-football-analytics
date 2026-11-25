/**
 * Per-player offensive census read by the Film Tagger and the Formation Verifier (an AI HYPOTHESIS, never a confirmed
 * fact).
 *
 * The agents describe WHAT THEY SEE ON SCREEN: where the defense lines up relative to the offensive line (above, below,
 * left or right of it) and, for each player, which side of the center he is on in screen terms. They are never asked to do
 * the mental rotation into the offense's own left/right: that step is done here, deterministically. A camera behind the
 * end zone, a sideline camera or a mirrored clip all go through the same rule.
 *
 * The counts (2x2, trips, backfield...) are then computed from the list. Fails closed: one invalid entry drops the whole
 * census, an inconsistent axis drops it, and a list that does not account for the five non-QB eligibles exactly once is
 * not used to derive geometry.
 */
import type { FormationGeometry, ReceiverDistribution } from '../types/football';

export const CENSUS_ROLES = ['QB', 'RB', 'TE', 'WR', 'OL'] as const;
export type CensusRole = (typeof CENSUS_ROLES)[number];
export type CensusPlacement = 'ATTACHED' | 'DETACHED' | 'BACKFIELD';
export type DefenseOnScreen = 'ABOVE' | 'BELOW' | 'LEFT' | 'RIGHT' | 'UNKNOWN';
export type ScreenAcross = 'SCREEN_LEFT' | 'SCREEN_RIGHT' | 'SCREEN_TOP' | 'SCREEN_BOTTOM' | 'CENTER';
/** Direction the offense moves on screen. */
export type OffenseFacing = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'UNKNOWN';
export type OffenseSide = 'LEFT' | 'MIDDLE' | 'RIGHT';
export interface ImagePoint { x: number; y: number }

export interface CensusPlayer {
  candidateId?: string;
  role: CensusRole;
  across: ScreenAcross;
  placement: CensusPlacement;
  frameIndex: number;
  /** Model-estimated ground-contact point in the cited source frame, normalized to [0,1]. */
  imagePoint?: ImagePoint;
}

export interface OffenseCensus {
  source: 'AI_HYPOTHESIS';
  analysisRunId?: string;
  evidenceVersion?: number;
  /** Where the defense lines up relative to the offensive line, on screen. */
  defenseOnScreen: DefenseOnScreen;
  orientationEvidence: string;
  players: CensusPlayer[];
  evidenceFrameIndices: number[];
}

const up = (v: unknown) => String(v ?? '').trim().toUpperCase();
const ELIGIBLE: readonly CensusRole[] = ['RB', 'TE', 'WR'];
const ACROSS: readonly string[] = ['SCREEN_LEFT', 'SCREEN_RIGHT', 'SCREEN_TOP', 'SCREEN_BOTTOM', 'CENTER'];
const HORIZONTAL_LINE: readonly string[] = ['SCREEN_LEFT', 'SCREEN_RIGHT', 'CENTER'];
const VERTICAL_LINE: readonly string[] = ['SCREEN_TOP', 'SCREEN_BOTTOM', 'CENTER'];

/** The offense moves toward the defense. */
export function facingFromDefense(defense: DefenseOnScreen): OffenseFacing {
  return defense === 'ABOVE' ? 'UP' : defense === 'BELOW' ? 'DOWN' : defense === 'LEFT' ? 'LEFT' : defense === 'RIGHT' ? 'RIGHT' : 'UNKNOWN';
}

/** Standing behind the offense and looking at the defense, which hand is the screen side. */
export function acrossToOffenseSide(across: string, facing: OffenseFacing): OffenseSide | null {
  const a = up(across);
  if (a === 'CENTER') return 'MIDDLE';
  switch (facing) {
    case 'UP': return a === 'SCREEN_LEFT' ? 'LEFT' : a === 'SCREEN_RIGHT' ? 'RIGHT' : null;
    case 'DOWN': return a === 'SCREEN_LEFT' ? 'RIGHT' : a === 'SCREEN_RIGHT' ? 'LEFT' : null;
    case 'RIGHT': return a === 'SCREEN_TOP' ? 'LEFT' : a === 'SCREEN_BOTTOM' ? 'RIGHT' : null;
    case 'LEFT': return a === 'SCREEN_TOP' ? 'RIGHT' : a === 'SCREEN_BOTTOM' ? 'LEFT' : null;
    default: return null;
  }
}

/**
 * Offense-relative lane across the field, -2 (far left) to +2 (far right), from a screen position that may carry a FAR_
 * prefix (outside the numbers, near the sideline). Null when the offense's direction is not established.
 */
export function acrossToOffenseLane(across: string, facing: OffenseFacing): number | null {
  const a = up(across);
  const far = a.startsWith('FAR_');
  const side = acrossToOffenseSide(far ? a.slice(4) : a, facing);
  if (side === null) return null;
  return side === 'MIDDLE' ? 0 : (side === 'LEFT' ? -1 : 1) * (far ? 2 : 1);
}

export function normalizeOffenseCensus(raw: unknown, frameCount: number, lineage?: { analysisRunId: string; evidenceVersion: number }): OffenseCensus | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.players) || r.players.length === 0 || r.players.length > 22) return null;

  const evidence = typeof r.orientationEvidence === 'string' ? r.orientationEvidence.trim().slice(0, 300) : '';
  const stated = up(r.defenseOnScreen) as DefenseOnScreen;
  // A direction without a visible reason is not a direction.
  const defenseOnScreen: DefenseOnScreen = ['ABOVE', 'BELOW', 'LEFT', 'RIGHT'].includes(stated) && evidence.length > 0 ? stated : 'UNKNOWN';
  const allowed = defenseOnScreen === 'ABOVE' || defenseOnScreen === 'BELOW' ? HORIZONTAL_LINE : defenseOnScreen === 'UNKNOWN' ? ACROSS : VERTICAL_LINE;

  const storedRunId = typeof r.analysisRunId === 'string' && r.analysisRunId.trim().length > 0 ? r.analysisRunId.trim() : undefined;
  const storedEvidenceVersion = Number.isInteger(r.evidenceVersion) && (r.evidenceVersion as number) >= 1 ? (r.evidenceVersion as number) : undefined;
  const effectiveLineage = lineage ?? (storedRunId && storedEvidenceVersion !== undefined ? { analysisRunId: storedRunId, evidenceVersion: storedEvidenceVersion } : undefined);

  const players: CensusPlayer[] = [];
  for (const entry of r.players) {
    const o = (entry ?? {}) as Record<string, unknown>;
    const role = up(o.role) as CensusRole;
    const across = up(o.across) as ScreenAcross;
    const placement = up(o.placement) as CensusPlacement;
    const frameIndex = o.frameIndex;
    if (!(CENSUS_ROLES as readonly string[]).includes(role)) return null;
    if (!allowed.includes(across)) return null; // e.g. "top" when the line of scrimmage is horizontal on screen
    if (!['ATTACHED', 'DETACHED', 'BACKFIELD'].includes(placement)) return null;
    if (!Number.isInteger(frameIndex) || (frameIndex as number) < 0 || (frameIndex as number) >= frameCount) return null;
    // The center and the QB sit on the center line whatever their placement. A receiver or back that is not in the
    // backfield is on one side of it, never on the line itself.
    if (ELIGIBLE.includes(role) && placement !== 'BACKFIELD' && across === 'CENTER') return null;
    const pointRaw = o.imagePoint;
    let imagePoint: ImagePoint | undefined;
    if (pointRaw !== undefined && pointRaw !== null) {
      if (typeof pointRaw !== 'object') return null;
      const point = pointRaw as Record<string, unknown>;
      if (typeof point.x !== 'number' || !Number.isFinite(point.x) || point.x < 0 || point.x > 1 ||
          typeof point.y !== 'number' || !Number.isFinite(point.y) || point.y < 0 || point.y > 1) return null;
      imagePoint = { x: point.x, y: point.y };
    }
    const storedCandidateId = !lineage && typeof o.candidateId === 'string' && o.candidateId.trim().length > 0 ? o.candidateId.trim() : undefined;
    const candidateId = lineage
      ? `${lineage.analysisRunId}:O:${frameIndex}:${players.length + 1}`
      : storedCandidateId ?? (effectiveLineage ? `${effectiveLineage.analysisRunId}:O:${frameIndex}:${players.length + 1}` : undefined);
    players.push({ ...(candidateId ? { candidateId } : {}), role, across, placement, frameIndex: frameIndex as number, ...(imagePoint ? { imagePoint } : {}) });
  }

  return {
    source: 'AI_HYPOTHESIS',
    ...(effectiveLineage ? effectiveLineage : {}),
    defenseOnScreen,
    orientationEvidence: evidence,
    players,
    evidenceFrameIndices: [...new Set(players.map((p) => p.frameIndex))].sort((a, b) => a - b)
  };
}

/** The direction the offense moves: the coach's, when given, else the one implied by where the defense is. */
export function resolveFacing(census: OffenseCensus, coachFacing?: OffenseFacing | null): { facing: OffenseFacing; source: 'COACH' | 'AI' | 'UNKNOWN'; conflict: boolean } {
  const ai = facingFromDefense(census.defenseOnScreen);
  if (coachFacing && coachFacing !== 'UNKNOWN') {
    // The listed positions only make sense on one axis: a coach direction on the other axis cannot be applied to them.
    const horizontalLine = coachFacing === 'UP' || coachFacing === 'DOWN';
    const fits = census.players.every((p) => (horizontalLine ? HORIZONTAL_LINE : VERTICAL_LINE).includes(p.across));
    return { facing: coachFacing, source: 'COACH', conflict: !fits };
  }
  return { facing: ai, source: ai === 'UNKNOWN' ? 'UNKNOWN' : 'AI', conflict: false };
}

const DISTRIBUTIONS = new Set<string>(['0X3', '3X0', '1X1', '1X2', '2X1', '1X3', '3X1', '2X2', '2X3', '3X2', '1X4', '4X1', '0X4', '4X0', '0X5', '5X0']);

export interface CensusDerivation {
  usable: boolean;
  issues: string[];
  patch: Partial<FormationGeometry>;
  facing: OffenseFacing;
  facingSource: 'COACH' | 'AI' | 'UNKNOWN';
}

/** Counts computed from the listed players: nothing here is taken from the model's own summary. */
export function deriveGeometryFromCensus(census: OffenseCensus, coachFacing?: OffenseFacing | null): CensusDerivation {
  const resolved = resolveFacing(census, coachFacing);
  const fail = (issues: string[]): CensusDerivation => ({ usable: false, issues, patch: {}, facing: resolved.facing, facingSource: resolved.source });

  const eligibles = census.players.filter((p) => ELIGIBLE.includes(p.role));
  const issues: string[] = [];
  if (eligibles.length !== 5) issues.push(`CENSUS_ELIGIBLE_TOTAL_${eligibles.length}_NOT_5`);
  if (census.players.filter((p) => p.role === 'QB').length > 1) issues.push('CENSUS_MULTIPLE_QB');
  if (resolved.conflict) issues.push('CENSUS_AXIS_CONFLICT_WITH_COACH_DIRECTION');
  if (issues.length > 0) return fail(issues);

  const outside = eligibles.filter((p) => p.placement !== 'BACKFIELD');
  const backfield = eligibles.filter((p) => p.placement === 'BACKFIELD');
  const sideOf = (p: CensusPlayer) => acrossToOffenseSide(p.across, resolved.facing);
  const known = resolved.facing !== 'UNKNOWN';

  let left: number;
  let right: number;
  let attachedL = 0, attachedR = 0, detachedL = 0, detachedR = 0;
  if (known) {
    if (outside.some((p) => sideOf(p) === null)) return fail(['CENSUS_POSITION_DOES_NOT_FIT_DIRECTION']);
    for (const p of outside) {
      const s = sideOf(p);
      if (s === 'LEFT') (p.placement === 'ATTACHED' ? attachedL++ : detachedL++);
      else (p.placement === 'ATTACHED' ? attachedR++ : detachedR++);
    }
    left = attachedL + detachedL;
    right = attachedR + detachedR;
  } else {
    // Direction unknown: left and right of the offense cannot be told apart, only the two screen groups can.
    const groupA = outside.filter((p) => p.across === 'SCREEN_LEFT' || p.across === 'SCREEN_TOP');
    const groupB = outside.filter((p) => p.across === 'SCREEN_RIGHT' || p.across === 'SCREEN_BOTTOM');
    if (groupA.length !== groupB.length) {
      return fail(['CENSUS_OFFENSE_DIRECTION_UNKNOWN: an uneven split cannot be assigned to offense-left or offense-right']);
    }
    left = groupA.length;
    right = groupB.length;
    attachedL = groupA.filter((p) => p.placement === 'ATTACHED').length;
    attachedR = groupB.filter((p) => p.placement === 'ATTACHED').length;
    detachedL = left - attachedL;
    detachedR = right - attachedR;
  }

  const distribution = `${left}X${right}`;
  const tripsSide: FormationGeometry['tripsSide'] = !known
    ? 'UNKNOWN'
    : distribution === '3X1' || distribution === '3X0'
    ? 'LEFT'
    : distribution === '1X3' || distribution === '0X3'
    ? 'RIGHT'
    : 'NONE';

  return {
    usable: true,
    issues: known ? [] : ['CENSUS_OFFENSE_DIRECTION_UNKNOWN: only a symmetric split was used; left/right are not established'],
    facing: resolved.facing,
    facingSource: resolved.source,
    patch: {
      atSnapDistribution: (DISTRIBUTIONS.has(distribution) ? distribution : 'UNKNOWN') as ReceiverDistribution,
      eligibleLeft: left,
      eligibleRight: right,
      backfieldEligibleCount: backfield.length,
      attachedEligibleLeft: attachedL,
      attachedEligibleRight: attachedR,
      detachedEligibleLeft: detachedL,
      detachedEligibleRight: detachedR,
      emptyBackfield: backfield.length === 0,
      tripsSide
    }
  };
}

export interface CensusApplication {
  geometry: FormationGeometry;
  applied: boolean;
  facing: OffenseFacing;
  /** Fields where the model's own summary disagreed with the counts computed from its player list. */
  overridden: string[];
  notes: string[];
}

/** Replaces the model's stated counts with the ones computed from its player list, when the list is usable. */
export function applyCensusToGeometry(geometry: FormationGeometry, census: OffenseCensus | null, coachFacing?: OffenseFacing | null): CensusApplication {
  if (!census) return { geometry, applied: false, facing: 'UNKNOWN', overridden: [], notes: [] };
  const derived = deriveGeometryFromCensus(census, coachFacing);
  if (!derived.usable) {
    return { geometry, applied: false, facing: derived.facing, overridden: [], notes: [`CENSUS_UNUSED: ${derived.issues.join(', ')}; the stated counts were kept and are unverified.`] };
  }
  const overridden = (Object.keys(derived.patch) as Array<keyof FormationGeometry>).filter(
    (k) => geometry[k] !== undefined && geometry[k] !== null && geometry[k] !== derived.patch[k]
  ).map(String);
  const capped = derived.facing === 'UNKNOWN' && (geometry.confidence === 'HIGH' || geometry.confidence === 'CONFIRMED')
    ? 'MEDIUM' as const
    : geometry.confidence;
  const notes = [
    `CENSUS_DERIVED: counts computed from ${census.players.length} listed players; defense on screen ${census.defenseOnScreen}, offense moves ${derived.facing} (${derived.facingSource}).`,
    ...derived.issues,
    ...(overridden.length ? [`CENSUS_OVERRODE_STATED_COUNTS: ${overridden.join(', ')}.`] : [])
  ];
  const eligibleFrameIndices = [...new Set(census.players.filter((p) => ELIGIBLE.includes(p.role)).map((p) => p.frameIndex))].sort((a, b) => a - b);
  return {
    geometry: { ...geometry, ...derived.patch, confidence: capped, evidenceFrameIndices: eligibleFrameIndices, notes: [...geometry.notes, ...notes] },
    applied: true,
    facing: derived.facing,
    overridden,
    notes
  };
}

/** Where two censuses place players differently, by screen position and placement, so a coach can see WHICH player differs. */
export function compareCensuses(a: OffenseCensus, b: OffenseCensus, nameA = 'A', nameB = 'B'): string[] {
  const bucket = (c: OffenseCensus) => {
    const m = new Map<string, number>();
    for (const p of c.players.filter((x) => ELIGIBLE.includes(x.role))) {
      const key = `${p.across}/${p.placement}`;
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
  if (a.defenseOnScreen !== b.defenseOnScreen && a.defenseOnScreen !== 'UNKNOWN' && b.defenseOnScreen !== 'UNKNOWN') {
    diffs.push(`DEFENSE_ON_SCREEN: ${nameA} ${a.defenseOnScreen} vs ${nameB} ${b.defenseOnScreen}`);
  }
  return diffs;
}
