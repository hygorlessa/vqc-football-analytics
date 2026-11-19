import { useEffect, useRef, useState } from 'react';
import type { MascotMood } from './PixelFootballMascot';

/** How long each pose stays on screen before the next one may replace it, so the action can be seen. */
export const MOOD_MIN_HOLD_MS: Record<MascotMood, number> = {
  idle: 0,
  writing: 1500,
  hiding: 1500,
  peeking: 1500,
  key: 1500,
  thinking: 1400,
  talking: 1500,
  puzzled: 2600,
  celebrating: 2600,
  timeout: 1800
};

/** Pure rule: show `desired` now, or keep `shown` until it has been visible long enough. */
export function nextMood(shown: MascotMood, shownSince: number, desired: MascotMood, now: number): { mood: MascotMood; waitMs: number } {
  if (desired === shown) return { mood: shown, waitMs: 0 };
  const remaining = shownSince + MOOD_MIN_HOLD_MS[shown] - now;
  return remaining <= 0 ? { mood: desired, waitMs: 0 } : { mood: shown, waitMs: remaining };
}

/** The mood to draw: follows `desired`, but never cuts a pose short. */
export function useHeldMood(desired: MascotMood): MascotMood {
  const [shown, setShown] = useState<MascotMood>(desired);
  const since = useRef(Date.now());
  useEffect(() => {
    const step = nextMood(shown, since.current, desired, Date.now());
    if (step.mood !== shown) {
      since.current = Date.now();
      setShown(step.mood);
      return;
    }
    if (step.waitMs > 0) {
      const id = setTimeout(() => {
        since.current = Date.now();
        setShown(desired);
      }, step.waitMs);
      return () => clearTimeout(id);
    }
  }, [desired, shown]);
  return shown;
}
