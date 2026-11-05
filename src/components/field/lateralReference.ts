import { HASH_MARK_SPAN_YARDS } from '../../../shared/fieldCalibration';

/**
 * Which pair of lateral lines the four calibration corners were clicked on.
 *  - SIDELINES: both sidelines (whole field).
 *  - HASH_*: the two hash rows, centred on the field.
 *  - SIDE_HASH_*: one sideline and the NEARER hash row (typical of broadcast footage: sideline at the top, hash row below).
 *  - CUSTOM: any centred width.
 */
export type LateralRef = 'SIDELINES' | 'HASH_NFL' | 'HASH_NCAA' | 'HASH_HS' | 'SIDE_HASH_NFL' | 'SIDE_HASH_NCAA' | 'SIDE_HASH_HS' | 'CUSTOM';
/** For SIDE_HASH_*: which pair of corners sits ON the sideline. */
export type SidelineAt = 'P14' | 'P23';

export const LATERAL_LABEL: Record<LateralRef, string> = {
  SIDELINES: 'Laterais (campo inteiro)',
  HASH_NFL: 'Hash marks NFL (6,17 jd)',
  HASH_NCAA: 'Hash marks NCAA (13,33 jd)',
  HASH_HS: 'Hash marks ensino médio (17,78 jd)',
  SIDE_HASH_NFL: 'Lateral até hash NFL',
  SIDE_HASH_NCAA: 'Lateral até hash NCAA',
  SIDE_HASH_HS: 'Lateral até hash ensino médio',
  CUSTOM: 'Outra largura (centrada)'
};

const SPAN: Record<'NFL' | 'NCAA' | 'HS', number> = {
  NFL: HASH_MARK_SPAN_YARDS.NFL, NCAA: HASH_MARK_SPAN_YARDS.NCAA, HS: HASH_MARK_SPAN_YARDS.HIGH_SCHOOL
};
const SIDE_HASH_LEAGUE: Partial<Record<LateralRef, 'NFL' | 'NCAA' | 'HS'>> = {
  SIDE_HASH_NFL: 'NFL', SIDE_HASH_NCAA: 'NCAA', SIDE_HASH_HS: 'HS'
};

export const isSidelineToHash = (ref: LateralRef): boolean => ref in SIDE_HASH_LEAGUE;

/** Yards from a sideline to the nearer hash row (hash rows are centred on the field). */
export const sidelineToHashYards = (league: 'NFL' | 'NCAA' | 'HS', fieldWidth: number): number => (fieldWidth - SPAN[league]) / 2;

/**
 * Width of the clicked rectangle across the field and where it sits.
 *  width: undefined = sidelines, null = custom not filled in yet.
 *  offset: yards between the sideline on the side of points 1 and 4 and the rectangle; undefined = centred.
 */
export function lateralGeometry(
  ref: LateralRef, custom: number | null, fieldWidth: number, sidelineAt: SidelineAt
): { width: number | undefined | null; offset: number | undefined } {
  if (ref === 'SIDELINES') return { width: undefined, offset: undefined };
  if (ref === 'HASH_NFL') return { width: SPAN.NFL, offset: undefined };
  if (ref === 'HASH_NCAA') return { width: SPAN.NCAA, offset: undefined };
  if (ref === 'HASH_HS') return { width: SPAN.HS, offset: undefined };
  const league = SIDE_HASH_LEAGUE[ref];
  if (league) {
    const dist = sidelineToHashYards(league, fieldWidth);
    // Points 1 and 4 on the sideline: nothing between the sideline and the rectangle; otherwise the rectangle ends on the
    // sideline of points 2 and 3, so the other side has the rest of the field.
    return { width: dist, offset: sidelineAt === 'P14' ? 0 : fieldWidth - dist };
  }
  return { width: custom, offset: undefined };
}

/** Restores the selector from a saved calibration. */
export function lateralFromSaved(
  w: number | undefined, offset: number | undefined, fieldWidth: number
): { ref: LateralRef; custom: number | null; sidelineAt: SidelineAt } {
  if (w === undefined) return { ref: 'SIDELINES', custom: null, sidelineAt: 'P14' };
  const centred = offset === undefined || Math.abs(offset - (fieldWidth - w) / 2) < 0.01;
  if (!centred && offset !== undefined) {
    for (const [ref, league] of Object.entries(SIDE_HASH_LEAGUE) as [LateralRef, 'NFL' | 'NCAA' | 'HS'][]) {
      const dist = sidelineToHashYards(league, fieldWidth);
      if (Math.abs(w - dist) < 0.01 && Math.abs(offset) < 0.01) return { ref, custom: null, sidelineAt: 'P14' };
      if (Math.abs(w - dist) < 0.01 && Math.abs(offset - (fieldWidth - dist)) < 0.01) return { ref, custom: null, sidelineAt: 'P23' };
    }
  }
  for (const [ref, span] of [['HASH_NFL', SPAN.NFL], ['HASH_NCAA', SPAN.NCAA], ['HASH_HS', SPAN.HS]] as const) {
    if (centred && Math.abs(w - span) < 0.01) return { ref, custom: null, sidelineAt: 'P14' };
  }
  return { ref: 'CUSTOM', custom: w, sidelineAt: 'P14' };
}
