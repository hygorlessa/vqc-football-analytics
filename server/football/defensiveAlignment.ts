/**
 * Defensive alignment read by the Film Tagger: which side the nickel lines up on, the technique of each down lineman and
 * where each linebacker stands. It is an AI HYPOTHESIS about one snap: it never becomes a confirmed fact, never feeds
 * statistics, and is only used to place the markers of the 2D model.
 *
 * Sides are OFFENSE-relative (the offense's left and right), like the formation census. The check fails closed: a group
 * that cannot be trusted is dropped, not repaired, so the 2D field falls back to its template for that group.
 */
export type AlignmentSide = 'LEFT' | 'MIDDLE' | 'RIGHT';
export const DL_TECHNIQUES = ['0', '1', '2', '2i', '3', '4', '4i', '5', '6', '7', '9'] as const;
export type DlTechnique = (typeof DL_TECHNIQUES)[number];
export const LB_DEPTHS = ['ON_LINE', 'SHALLOW', 'MID', 'DEEP'] as const;
export type LbDepth = (typeof LB_DEPTHS)[number];
export type NickelSide = 'LEFT' | 'RIGHT' | 'NONE' | 'UNKNOWN';
export const SECONDARY_ROLES = ['CB', 'S', 'NICKEL', 'DB'] as const;
export type SecondaryRole = (typeof SECONDARY_ROLES)[number];
/** Where a defensive back stands: lane across the field (-2 far left ... +2 far right, offense-relative) and depth. */
export interface SecondaryRead { role: SecondaryRole; lane: number; depth: LbDepth }

export interface DefensiveAlignment {
  source: 'AI_HYPOTHESIS';
  evidenceVersion: number;
  analysisRunId: string;
  /** The labels this alignment was read together with; a later change to either one makes it stale. */
  front: string;
  defensivePersonnel: string;
  nickelSide: NickelSide;
  dl: Array<{ side: AlignmentSide; technique: DlTechnique }>;
  linebackers: Array<{ side: AlignmentSide; depth: LbDepth }>;
  /** Every defensive back, when the Tagger read all of them; empty or absent (older readings) when it did not. */
  secondary?: SecondaryRead[];
  evidenceFrameIndices: number[];
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
}

const SIDES: readonly string[] = ['LEFT', 'MIDDLE', 'RIGHT'];
const up = (v: unknown) => String(v ?? '').trim().toUpperCase();

/** Same reading as the field: "4-2-5 NICKEL" -> 4/2/5, "4-3 BASE" -> 4/3/4; anything that does not add to 11 is not read. */
export function parseDefensivePersonnelCounts(value: unknown): { dl: number; lb: number; db: number } | null {
  const m = /(\d)\s*-\s*(\d)(?:\s*-\s*(\d))?/.exec(up(value));
  if (!m) return null;
  const dl = Number(m[1]);
  const lb = Number(m[2]);
  const db = m[3] === undefined ? 11 - dl - lb : Number(m[3]);
  return dl + lb + db === 11 && db >= 0 ? { dl, lb, db } : null;
}

export interface AlignmentContext {
  evidenceVersion: number;
  analysisRunId: string;
  front: string;
  defensivePersonnel: string;
  /** How many frames were sent to the model: evidence indices must point at one of them. */
  frameCount: number;
  /**
   * Turns a side the model gave in SCREEN terms (SCREEN_LEFT, SCREEN_TOP, CENTER...) into the offense's own left/right,
   * or null when the offense's direction is not established. Without it, sides must already be LEFT/MIDDLE/RIGHT.
   */
  resolveSide?: (value: string) => AlignmentSide | null;
  /** Same for the lane of a defensive back, including the FAR_ positions (-2..2); without it lanes are LEFT/MIDDLE/RIGHT. */
  resolveLane?: (value: string) => number | null;
}

export function normalizeDefensiveAlignment(raw: unknown, ctx: AlignmentContext): DefensiveAlignment | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;

  const frames = [...new Set(
    (Array.isArray(r.evidenceFrameIndices) ? r.evidenceFrameIndices : [])
      .filter((n): n is number => Number.isInteger(n) && n >= 0 && n < ctx.frameCount)
  )].sort((a, b) => a - b);
  // A reading that cites no frame it could have seen is not evidence.
  if (frames.length === 0) return null;

  const counts = parseDefensivePersonnelCounts(ctx.defensivePersonnel);

  const toSide = (value: unknown): AlignmentSide | null => {
    const v = up(value);
    if (ctx.resolveSide) return ctx.resolveSide(v);
    return SIDES.includes(v) ? (v as AlignmentSide) : null;
  };

  const nickelRaw = up(r.nickelSide);
  const nickelResolved = nickelRaw === 'NONE' ? 'NONE' : toSide(nickelRaw);
  let nickelSide: NickelSide = nickelResolved === 'LEFT' || nickelResolved === 'RIGHT' || nickelResolved === 'NONE' ? nickelResolved : 'UNKNOWN';
  // The nickel is the fifth defensive back: a base defense has none, a nickel or dime defense has one.
  if (counts && counts.db === 4 && nickelSide !== 'NONE' && nickelSide !== 'UNKNOWN') nickelSide = 'UNKNOWN';
  if (counts && counts.db >= 5 && nickelSide === 'NONE') nickelSide = 'UNKNOWN';

  const rawDl = Array.isArray(r.dl) ? r.dl : null;
  let dl: DefensiveAlignment['dl'] = [];
  if (rawDl && rawDl.length > 0 && rawDl.length <= 6) {
    const entries = rawDl.map((e) => {
      const o = (e ?? {}) as Record<string, unknown>;
      const side = toSide(o.side);
      const technique = String(o.technique ?? '').trim().toLowerCase();
      const okTechnique = (DL_TECHNIQUES as readonly string[]).includes(technique);
      // Only the nose (0) can be head-up on the center; every other technique sits to one side of it.
      const okSide = side !== null && (technique === '0' ? side === 'MIDDLE' : side !== 'MIDDLE');
      return okTechnique && okSide ? { side: side as AlignmentSide, technique: technique as DlTechnique } : null;
    });
    const allValid = entries.every((e) => e !== null);
    const countOk = !counts || entries.length === counts.dl;
    if (allValid && countOk) dl = entries as DefensiveAlignment['dl'];
  }

  const rawLb = Array.isArray(r.linebackers) ? r.linebackers : null;
  let linebackers: DefensiveAlignment['linebackers'] = [];
  if (rawLb && rawLb.length > 0 && rawLb.length <= 5) {
    const entries = rawLb.map((e) => {
      const o = (e ?? {}) as Record<string, unknown>;
      const side = toSide(o.side);
      const depth = up(o.depth);
      return side !== null && (LB_DEPTHS as readonly string[]).includes(depth)
        ? { side, depth: depth as LbDepth }
        : null;
    });
    const allValid = entries.every((e) => e !== null);
    const countOk = !counts || entries.length === counts.lb;
    if (allValid && countOk) linebackers = entries as DefensiveAlignment['linebackers'];
  }

  const toLane = (value: unknown): number | null => {
    const v = up(value);
    if (ctx.resolveLane) return ctx.resolveLane(v);
    const s = SIDES.includes(v) ? (v as AlignmentSide) : null;
    return s === null ? null : s === 'LEFT' ? -1 : s === 'RIGHT' ? 1 : 0;
  };
  const rawSecondary = Array.isArray(r.secondary) ? r.secondary : null;
  let secondary: SecondaryRead[] = [];
  if (rawSecondary && rawSecondary.length > 0 && rawSecondary.length <= 7) {
    const entries = rawSecondary.map((e) => {
      const o = (e ?? {}) as Record<string, unknown>;
      const role = up(o.role);
      const lane = toLane(o.lane);
      const depth = up(o.depth);
      return (SECONDARY_ROLES as readonly string[]).includes(role) && lane !== null && (LB_DEPTHS as readonly string[]).includes(depth)
        ? { role: role as SecondaryRole, lane, depth: depth as LbDepth }
        : null;
    });
    const allValid = entries.every((e) => e !== null);
    // Every back must be accounted for exactly once: a partial list would hide where the others are.
    const countOk = !counts || entries.length === counts.db;
    if (allValid && countOk) {
      secondary = entries as SecondaryRead[];
      // A defense has one nickel. A second NICKEL in the list is a labelling slip: the lanes and depths are what matter, so the
      // read is kept (the extra one becomes a plain DB) instead of thrown away, but WHICH one is the nickel is then unknown.
      const nickels = secondary.filter((s) => s.role === 'NICKEL');
      if (nickels.length > 1) {
        secondary = secondary.map((s) => (s.role === 'NICKEL' ? { ...s, role: 'DB' as SecondaryRole } : s));
        nickelSide = 'UNKNOWN';
      }
    }
  }
  const readNickel = secondary.find((s) => s.role === 'NICKEL' && s.lane !== 0);
  // The nickel's own position in a complete secondary read beats a separate, vaguer nickelSide.
  if (readNickel) nickelSide = readNickel.lane < 0 ? 'LEFT' : 'RIGHT';

  if (nickelSide === 'UNKNOWN' && dl.length === 0 && linebackers.length === 0 && secondary.length === 0) return null;

  // The model may say HIGH, never CONFIRMED; a missing or odd value is the weakest level.
  const c = up(r.confidence);
  return {
    source: 'AI_HYPOTHESIS',
    evidenceVersion: ctx.evidenceVersion,
    analysisRunId: ctx.analysisRunId,
    front: ctx.front,
    defensivePersonnel: ctx.defensivePersonnel,
    nickelSide, dl, linebackers, secondary,
    evidenceFrameIndices: frames,
    confidence: c === 'HIGH' || c === 'CONFIRMED' ? 'HIGH' : c === 'MEDIUM' ? 'MEDIUM' : 'LOW'
  };
}

/**
 * True only while the snap still carries the labels, evidence version AND analysis run the alignment was read with.
 * The run check matters: a later Film Tagger run that reads no usable alignment does not erase the stored one, and the
 * labels of two runs can match, so without it an old reading (made with a different model or an old rule) would keep
 * being drawn as if it came from the current run.
 */
export function isAlignmentCurrent(
  alignment: DefensiveAlignment | null | undefined,
  snap: { evidenceVersion?: number; front?: string; defensivePersonnel?: string; currentAnalysisRunId?: string | null }
): alignment is DefensiveAlignment {
  return Boolean(
    alignment &&
      alignment.source === 'AI_HYPOTHESIS' &&
      alignment.evidenceVersion === (snap.evidenceVersion ?? 1) &&
      alignment.analysisRunId &&
      alignment.analysisRunId === snap.currentAnalysisRunId &&
      alignment.front === snap.front &&
      alignment.defensivePersonnel === snap.defensivePersonnel
  );
}
