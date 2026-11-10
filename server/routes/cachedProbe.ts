/**
 * Runs a probe at most once per `ttlMs` and shares the answer.
 *
 * Used by the public /health route: each ffmpeg availability check starts two child processes, and the route needs no
 * login, so without this anyone could make the server spawn processes at the rate they send requests. Calls that arrive
 * while a probe is running share it. A probe that throws is not remembered, so the next call tries again.
 */
export function createCachedProbe<T>(probe: () => Promise<T>, ttlMs: number, now: () => number = Date.now): () => Promise<T> {
  let cached: { value: T; at: number } | null = null;
  let inFlight: Promise<T> | null = null;
  return () => {
    if (cached && now() - cached.at < ttlMs) return Promise.resolve(cached.value);
    if (inFlight) return inFlight;
    inFlight = probe()
      .then((value) => {
        cached = { value, at: now() };
        return value;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  };
}
