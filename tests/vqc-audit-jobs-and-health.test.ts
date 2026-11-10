import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createCachedProbe } from '../server/routes/cachedProbe';

const read = (f: string) => fs.readFileSync(f, 'utf8');

test('Verify Audit writes one new COMPLETED job per call, as docs/VQC_AUDIT_JOBS.md says', () => {
  const svc = read('server/services/auditVerificationService.ts');
  const block = svc.slice(svc.indexOf("if (options.mode === 'VERIFY_ONLY') {"), svc.indexOf('const initialTargets'));
  assert.match(block, /jobId: options\.jobId \|\| `AUDIT-JOB-\$\{gameId\}-\$\{crypto\.randomUUID\(\)\}`/);
  assert.match(block, /mode: 'VERIFY_ONLY'/);
  assert.match(block, /status: failedIds\.length > 0 \? 'COMPLETED_WITH_ERRORS' : 'COMPLETED'/);
  assert.match(block, /totalTargetSnaps: 0/);
  assert.match(block, /await FirestoreRepository\.createGameAuditJob\(ownerId, job\)/);
  assert.doesNotMatch(block, /acquireOrCreateGameAuditJob|LOCK_/);
  const repo = read('server/db/firestoreRepository.ts');
  const latest = repo.slice(repo.indexOf('getLatestGameAuditJobForGame'), repo.indexOf('// ---------------- OPPONENTS'));
  assert.match(latest, /startedAt/);
  assert.doesNotMatch(latest, /\.mode/);
  const doc = read('docs/VQC_AUDIT_JOBS.md');
  for (const needle of ['VERIFY_ONLY', 'sem filtrar por modo', 'um documento novo a cada chamada', 'Decisão em aberto']) assert.ok(doc.includes(needle), needle);
});

test('the public /health route reuses the ffmpeg check instead of spawning processes on every request', () => {
  const api = read('server/routes/api.ts');
  assert.match(api, /createCachedProbe\(\(\) => VideoProcessingService\.checkAvailability\(\), HEALTH_PROBE_TTL_MS\)/);
  const health = api.slice(api.indexOf("router.get('/health'"), api.indexOf("router.get('/public/firebase-config'"));
  assert.match(health, /await cachedFfmpegAvailability\(\)/);
  assert.doesNotMatch(health, /VideoProcessingService\.checkAvailability/);
  assert.match(health, /version: APP_VERSION,/);
});

test('the cached probe runs once per window, shares a running probe and forgets failures', async () => {
  let clock = 0;
  let calls = 0;
  const probe = createCachedProbe(async () => { calls += 1; return calls; }, 1000, () => clock);
  assert.deepEqual(await Promise.all([probe(), probe(), probe()]), [1, 1, 1]);
  clock = 999;
  assert.equal(await probe(), 1);
  clock = 1000;
  assert.equal(await probe(), 2);
  assert.equal(calls, 2);

  let attempts = 0;
  const flaky = createCachedProbe(async () => { attempts += 1; if (attempts === 1) throw new Error('boom'); return 'ok'; }, 1000, () => clock);
  await assert.rejects(flaky(), /boom/);
  assert.equal(await flaky(), 'ok');
  assert.equal(await flaky(), 'ok');
  assert.equal(attempts, 2);
});
