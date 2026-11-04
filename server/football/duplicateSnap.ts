import type { SnapMaster } from '../types/football';

/**
 * A second snap on the same clip within this many seconds of an existing one is the same play. To move the
 * T=0 of a play the coach corrects the existing snap; creating another snap would only duplicate the play
 * (and double-count it in any evaluation).
 */
export const DUPLICATE_SNAP_TOLERANCE_SECONDS = 0.5;

export function findDuplicateSnap(
  existing: readonly Pick<SnapMaster, 'snapId' | 'gameId' | 'clipId' | 'snapMomentSeconds'>[],
  candidate: { gameId: string; clipId?: string; snapMomentSeconds: number },
  toleranceSeconds: number = DUPLICATE_SNAP_TOLERANCE_SECONDS
): { snapId: string; deltaSeconds: number } | null {
  if (!candidate.clipId || !Number.isFinite(candidate.snapMomentSeconds)) return null; // cannot compare: never guess
  let best: { snapId: string; deltaSeconds: number } | null = null;
  for (const s of existing) {
    if (s.gameId !== candidate.gameId || s.clipId !== candidate.clipId) continue;
    if (!Number.isFinite(s.snapMomentSeconds)) continue;
    const delta = Math.abs(s.snapMomentSeconds - candidate.snapMomentSeconds);
    if (delta <= toleranceSeconds && (!best || delta < best.deltaSeconds)) best = { snapId: s.snapId, deltaSeconds: delta };
  }
  return best;
}
