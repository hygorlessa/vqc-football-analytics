import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';

/**
 * Express 4 ignores a rejected promise from an async handler, so one throw outside a try/catch kills the process.
 * Wrapping every handler registered on the router forwards the rejection to next(err) instead.
 */
export function forwardAsyncErrors(router: Router): Router {
  const wrap = (fn: unknown): unknown => {
    if (typeof fn !== 'function' || fn.length >= 4) return fn; // error middleware keeps its own signature
    return ((req: Request, res: Response, next: NextFunction) => {
      try {
        const out = (fn as RequestHandler)(req, res, next) as unknown;
        if (out && typeof (out as Promise<unknown>).catch === 'function') (out as Promise<unknown>).catch(next);
      } catch (err) { next(err); }
    }) as RequestHandler;
  };
  const target = router as unknown as Record<string, (...args: unknown[]) => unknown>;
  for (const verb of ['get', 'post', 'put', 'patch', 'delete', 'all', 'use']) {
    const original = target[verb].bind(router);
    target[verb] = (...args: unknown[]) => original(...args.map((a) => (Array.isArray(a) ? a.map(wrap) : wrap(a))));
  }
  return router;
}
