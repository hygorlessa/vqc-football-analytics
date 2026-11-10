/**
 * Regression: an async route handler that throws outside its own try/catch must produce a 500, not kill the process (Express 4 ignores rejected promises).
 * Part 1 runs everywhere. Part 2 hits the real route and is gated (emulator pair on separate ports); see tests/support/securityIsolationHarness.ts.
 */
import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import express, {Router} from 'express';
import {forwardAsyncErrors} from '../server/middleware/asyncErrors';
import {SECURITY_RUN, must, startSecurityHarness} from './support/securityIsolationHarness';

test('forwardAsyncErrors turns async and sync throws into a 500 and keeps the process alive', async () => {
  const router = forwardAsyncErrors(Router());
  router.get('/async', async () => { throw new Error('boom-async'); });
  router.get('/sync', () => { throw new Error('boom-sync'); });
  router.get('/ok', async (_req, res) => { res.json({ok: true}); });
  const app = express();
  app.use(router);
  app.use((_err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(500).json({error: 'x'}); });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  try {
    assert.equal((await fetch(base + '/async')).status, 500);
    assert.equal((await fetch(base + '/sync')).status, 500);
    assert.equal((await fetch(base + '/ok')).status, 200);
  } finally { server.close(); }
});

test('a gameId with a slash does not crash the upload route', {skip: !SECURITY_RUN, timeout: 60000}, async () => {
  const h = await startSecurityHarness();
  try {
    const u = await h.user('d');
    const bad = await h.api(u, 'POST', '/clips/initiate-resumable-upload', {gameId: 'a/b', originalFilename: 'clip.mp4', mimeType: 'video/mp4', sizeBytes: 1000});
    must(bad.status !== 0, 'no response');
    assert.ok(bad.status >= 400 && bad.status < 600, 'a clean error status (got ' + bad.status + ')');
    assert.equal((await h.api(u, 'GET', '/health')).status, 200, 'the server still answers afterwards');
  } finally { await h.close(); }
});
