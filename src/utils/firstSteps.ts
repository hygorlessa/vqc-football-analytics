import type { GameRecord, SnapMaster, TendencyRecord, VulnerabilityRecord } from '../../server/types/football';
import { isTerminalAuditedSnapRecord } from '../../server/types/football';

export type FirstStepId = 'upload' | 'snapMoment' | 'audit' | 'qc' | 'plan';
export interface FirstStep { id: FirstStepId; done: boolean }

/**
 * The five steps from film to game plan, each checked against the coach's real data (never ticked by a click).
 * A step is done only when something in the data proves it.
 */
export function computeFirstSteps(data: {
  games: ReadonlyArray<Pick<GameRecord, 'totalClips' | 'totalSnaps'>>;
  snaps: ReadonlyArray<SnapMaster>;
  tendencies: ReadonlyArray<Pick<TendencyRecord, 'strength'>>;
  vulnerabilities: ReadonlyArray<Pick<VulnerabilityRecord, 'priority'>>;
}): FirstStep[] {
  return [
    { id: 'upload', done: data.games.some((g) => g.totalClips > 0 || g.totalSnaps > 0) },
    { id: 'snapMoment', done: data.snaps.some((s) => s.segmentationStatus === 'COACH_CONFIRMED') },
    { id: 'audit', done: data.snaps.some((s) => isTerminalAuditedSnapRecord(s)) },
    { id: 'qc', done: data.snaps.some((s) => s.qcStatus === 'VALIDATED' || s.qcStatus === 'RECLASSIFIED') },
    { id: 'plan', done: data.tendencies.some((x) => x.strength === 'STRONG TENDENCY') || data.vulnerabilities.some((v) => v.priority === 'PRIMARY GAME PLAN TARGET') }
  ];
}

export const FIRST_STEPS_DISMISSED_KEY = 'vqc-first-steps-dismissed';

export function readGuideDismissed(storage: { getItem(k: string): string | null } | null): boolean {
  try {
    return storage?.getItem(FIRST_STEPS_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeGuideDismissed(storage: { setItem(k: string, v: string): void } | null): void {
  try {
    storage?.setItem(FIRST_STEPS_DISMISSED_KEY, '1');
  } catch {
    /* private window or blocked storage: the guide simply comes back next time */
  }
}
