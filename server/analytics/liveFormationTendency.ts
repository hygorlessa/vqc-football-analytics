/**
 * Live run/pass tendency for the formation an operator tags by hand before the snap. Pure and synchronous so the
 * sideline screen can answer each tap without a network call. Every figure is an observed frequency over audited
 * snaps with its own denominator; nothing is predicted, and no formation is read from video here.
 */
import type { SnapMaster } from '../types/football';

/** The Zero-Fabrication filter shared with the Formation Counter-Matrix. */
export const isAuditedRunPass = (s: SnapMaster): boolean =>
  s.auditVerified === true &&
  ['VALIDATED', 'RECLASSIFIED'].includes(s.qcStatus || '') &&
  s.useInAnalytics !== 'NO' &&
  ['RUN', 'PASS'].includes(s.playType || '');

export interface LiveTendencyRow {
  snapId: string;
  formationFamily: string;
  down: number | null;
  distance: number | null;
  playType: 'RUN' | 'PASS';
}

export type DistanceBucket = 'SHORT' | 'MEDIUM' | 'LONG';
export const distanceBucket = (distance: number): DistanceBucket => (distance <= 3 ? 'SHORT' : distance <= 6 ? 'MEDIUM' : 'LONG');

export const toLiveTendencyRows = (snaps: SnapMaster[]): LiveTendencyRow[] =>
  snaps.filter(isAuditedRunPass).map((s) => ({
    snapId: s.snapId,
    formationFamily: (s.formationFamily || 'UNKNOWN').toUpperCase(),
    down: s.down,
    distance: s.distance,
    playType: s.playType as 'RUN' | 'PASS'
  }));

export interface LiveTendencyQuery {
  formationFamily: string;
  down?: number;
  distance?: DistanceBucket;
}

export interface LiveTendency {
  /** How much of the question the sample actually matches. Wider than asked means the narrower sample was too small. */
  scope: 'SITUATION' | 'DOWN' | 'FORMATION';
  sample: number;
  run: number;
  pass: number;
  /** null when there is no snap at all: a rate with no denominator is not shown. */
  runPct: number | null;
  passPct: number | null;
  smallSample: boolean;
  supportingSnapIds: string[];
}

export function liveFormationTendency(rows: LiveTendencyRow[], q: LiveTendencyQuery, minSample = 3): LiveTendency {
  const inFormation = rows.filter((r) => r.formationFamily === q.formationFamily.toUpperCase());
  const inDown = q.down === undefined ? null : inFormation.filter((r) => r.down === q.down);
  const inSituation =
    inDown && q.distance !== undefined ? inDown.filter((r) => r.distance !== null && distanceBucket(r.distance) === q.distance) : null;

  const levels: Array<[LiveTendency['scope'], LiveTendencyRow[] | null]> = [['SITUATION', inSituation], ['DOWN', inDown], ['FORMATION', inFormation]];
  const [scope, used] = (levels.find(([, xs]) => xs && xs.length >= minSample) ?? levels[2]) as [LiveTendency['scope'], LiveTendencyRow[]];

  const run = used.filter((r) => r.playType === 'RUN').length;
  const runPct = used.length > 0 ? Math.round((run / used.length) * 100) : null;
  return {
    scope,
    sample: used.length,
    run,
    pass: used.length - run,
    runPct,
    passPct: runPct === null ? null : 100 - runPct,
    smallSample: used.length < minSample,
    supportingSnapIds: used.map((r) => r.snapId)
  };
}
