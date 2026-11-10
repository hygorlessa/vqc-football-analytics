/**
 * Coach Pigskin's search animation (writing on the clipboard) used to flash by, because the answer is computed in a
 * moment. The drawer now keeps him at work for at least this long before the answer appears, so the coach can see what
 * he is doing. A fast failure is shown at once: nothing is faked about an error.
 */
export const MIN_SEARCH_MS = 3600;
/** How long each status line stays before the next one (three lines, so about a line per 1.2 s). */
export const SEARCH_STEP_MS = 1200;
/** How long he keeps "talking" after an answer arrives before returning to the mood the answer asks for. */
export const TALKING_MS = 6000;

/** Milliseconds still to wait so the search has lasted at least `minMs`. Never negative, never more than `minMs`. */
export function remainingSearchDelay(startedAt: number, now: number, minMs: number = MIN_SEARCH_MS): number {
  const elapsed = Math.max(0, now - startedAt);
  return Math.min(minMs, Math.max(0, minMs - elapsed));
}
