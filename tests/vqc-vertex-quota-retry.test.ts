import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { retryOnVertexQuota, VERTEX_QUOTA_RETRY_DELAYS_MS } from '../server/ai/geminiClient';

const quota = () => Object.assign(new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"Resource exhausted"}}'), { status: 429 });
const noWait = { sleep: async () => {} };

test('a 429 is retried inside the same call and a later success is returned', async () => {
  let calls = 0;
  const waited: number[] = [];
  const out = await retryOnVertexQuota(async () => { calls++; if (calls < 3) throw quota(); return 'ok'; }, 'QC_VALIDATOR', { sleep: async (ms) => { waited.push(ms); } });
  assert.equal(out, 'ok');
  assert.equal(calls, 3);
  assert.equal(waited.length, 2);
  assert.ok(waited[0] >= VERTEX_QUOTA_RETRY_DELAYS_MS[0] && waited[1] >= VERTEX_QUOTA_RETRY_DELAYS_MS[1], 'it backs off between attempts');
  assert.ok(VERTEX_QUOTA_RETRY_DELAYS_MS.every((d, i, a) => i === 0 || d > a[i - 1]), 'the waits grow');
  assert.ok(VERTEX_QUOTA_RETRY_DELAYS_MS.reduce((s, d) => s + d, 0) < 300_000, 'the whole wait stays far inside the 900 s request limit');
});

test('it gives up after the last delay and rethrows the original error', async () => {
  let calls = 0;
  const err = quota();
  await assert.rejects(() => retryOnVertexQuota(async () => { calls++; throw err; }, 'FILM_TAGGER', noWait), (e) => e === err);
  assert.equal(calls, 1 + VERTEX_QUOTA_RETRY_DELAYS_MS.length, 'one attempt plus the retries, never more');
});

test('only 429 is retried; any other failure surfaces at once', async () => {
  for (const e of [Object.assign(new Error('INVALID_ARGUMENT bad thinking level'), { status: 400 }), new Error('network down'), Object.assign(new Error('forbidden'), { status: 403 })]) {
    let calls = 0;
    await assert.rejects(() => retryOnVertexQuota(async () => { calls++; throw e; }, 'X', noWait));
    assert.equal(calls, 1, e.message);
  }
});

test('a 429 reported only in the message text is recognized too', async () => {
  let calls = 0;
  const out = await retryOnVertexQuota(async () => { calls++; if (calls === 1) throw new Error('got 429 Too Many Requests'); return 7; }, 'X', noWait);
  assert.equal(out, 7);
});

test('all four paid agents run their provider call through the retry, inside the spend gate', () => {
  const src = readFileSync(new URL('../server/ai/geminiClient.ts', import.meta.url), 'utf8');
  for (const agent of ['FORMATION_VERIFIER', 'FILM_TAGGER', 'TACTICAL_ANALYST', 'QC_VALIDATOR']) {
    assert.match(src, new RegExp(`meteredVertexCall\\(\\(\\) => retryOnVertexQuota\\(\\(\\) => this\\.callModel\\(client, '${agent}', \\{[\\s\\S]*?\\}\\), '${agent}'\\), \\{ownerId`), agent);
  }
});
