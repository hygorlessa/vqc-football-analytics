/**
 * Every uploaded clip gets one automatic "placeholder" snap (T=0 guessed at 3.0 s, not confirmed by the coach). The first real
 * play the coach marks on that clip must REUSE it (move its T=0), not create a second snap: otherwise each clip shows an
 * extra empty play and the film room fills with duplicates.
 */
export interface PlaceholderCandidate {
  snapId: string;
  gameId: string;
  clipId?: string;
  snapMomentSource?: string;
  segmentationStatus?: string;
  coachFieldLayout?: unknown;
}

/** Untouched automatic snap: the id the system derives from the clip, still the default estimate, nothing marked on it. */
export function isPristinePlaceholder(snap: PlaceholderCandidate): boolean {
  return Boolean(
    snap.clipId &&
      snap.snapId === `SNAP-${snap.clipId}` &&
      snap.snapMomentSource === 'DEFAULT_ESTIMATE' &&
      snap.segmentationStatus === 'UNCONFIRMED' &&
      !snap.coachFieldLayout
  );
}

export function findPristinePlaceholder<T extends PlaceholderCandidate>(
  snaps: readonly T[],
  gameId: string,
  clipId: string | undefined
): T | null {
  if (!clipId) return null;
  return snaps.find((s) => s.gameId === gameId && s.clipId === clipId && isPristinePlaceholder(s)) ?? null;
}
