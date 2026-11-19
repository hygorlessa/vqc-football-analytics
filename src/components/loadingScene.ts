import { useEffect, useState } from 'react';

/** The loading scene: a game clock runs from 0:05 to 0:00, then Coach Pigskin holds his timeout "T". */
export const SCENE_START_SECONDS = 5;
export const SCENE_TICK_MS = 700;
export const SCENE_TIMEOUT_HOLD_MS = 1800;
/** One full run of the scene: five ticks, then the timeout pose. */
export const SCENE_CYCLE_MS = SCENE_START_SECONDS * SCENE_TICK_MS + SCENE_TIMEOUT_HOLD_MS;

// The scene is a function of the time since the first loading screen appeared, so it keeps going when the app swaps one
// loading screen for the next (session check, then teams) instead of restarting each time.
let sceneStartedAt: number | null = null;
let firstRunDone = false;

export function resetLoadingSceneForTests(): void {
  sceneStartedAt = null;
  firstRunDone = false;
}

/** Milliseconds since the scene began; the first call starts it. */
export function sceneElapsed(now: number = Date.now()): number {
  if (sceneStartedAt === null) sceneStartedAt = now;
  return now - sceneStartedAt;
}

/** Seconds on the scoreboard for a given elapsed time (repeats every cycle; 0 while the timeout is held). */
export function sceneSeconds(elapsedMs: number): number {
  const t = ((elapsedMs % SCENE_CYCLE_MS) + SCENE_CYCLE_MS) % SCENE_CYCLE_MS;
  return t < SCENE_START_SECONDS * SCENE_TICK_MS ? SCENE_START_SECONDS - Math.floor(t / SCENE_TICK_MS) : 0;
}

/** How much of the first full run is left, in ms (0 once it is over). */
export function sceneRemainingMs(elapsedMs: number): number {
  return Math.max(0, SCENE_CYCLE_MS - elapsedMs);
}

const prefersReducedMotion = (): boolean => typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/**
 * True while the loading screen must stay up so the WHOLE first run of the scene plays, even when the data arrived sooner.
 * It only holds once per page load (later loadings, such as switching team, show the scene without waiting), and never
 * with reduced motion, where the scene is a still picture.
 */
export function useLoadingSceneHold(loading: boolean): boolean {
  const [, tick] = useState(0);
  if (loading) sceneElapsed(); // the clock starts with the first loading screen (idempotent)
  const startedAndRunning = !firstRunDone && sceneStartedAt !== null && !prefersReducedMotion();
  const remaining = startedAndRunning ? sceneRemainingMs(Date.now() - (sceneStartedAt as number)) : 0;
  if (startedAndRunning && remaining <= 0) firstRunDone = true;
  const holding = remaining > 0;
  useEffect(() => {
    if (!holding) return;
    const id = window.setTimeout(() => tick((n) => n + 1), remaining + 30);
    return () => window.clearTimeout(id);
  }, [holding, remaining]);
  return holding;
}
