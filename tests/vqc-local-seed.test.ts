import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadLocalSeed, LOCAL_SEED_MAX_BYTES } from '../server/db/localSeed';
import { SEED_CLIPS, SEED_GAMES, SEED_OPPONENTS } from '../server/db/seedData';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(full);
    else if (/\.(ts|tsx|json|md)$/.test(entry.name)) yield full;
  }
}

test('operator-local seed stays out of the repository', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vqc-local-seed-'));
  const write = (name: string, content: string) => { const file = path.join(dir, name); fs.writeFileSync(file, content); return file; };
  const silenced = async (run: () => void) => { const warn = console.warn; console.warn = () => undefined; try { run(); } finally { console.warn = warn; } };
  try {
    await t.test('nothing is seeded unless a file is configured, and never in production', async () => {
      const valid = write('ok.json', JSON.stringify({ clips: [{ clipId: 'C1' }], games: [{ gameId: 'G1' }] }));
      assert.deepEqual(loadLocalSeed({} as NodeJS.ProcessEnv).clips, []);
      assert.deepEqual(loadLocalSeed({ VQC_LOCAL_SEED_FILE: valid, NODE_ENV: 'production' } as NodeJS.ProcessEnv).clips, []);
      const seeded = loadLocalSeed({ VQC_LOCAL_SEED_FILE: valid, NODE_ENV: 'development' } as NodeJS.ProcessEnv);
      assert.deepEqual(seeded.clips, [{ clipId: 'C1' }]);
      assert.deepEqual(seeded.games, [{ gameId: 'G1' }]);
      assert.deepEqual(seeded.observations, []);
    });

    await t.test('missing, oversized or malformed files seed nothing and never throw', async () => {
      await silenced(() => {
        const env = (file: string) => ({ VQC_LOCAL_SEED_FILE: file, NODE_ENV: 'development' }) as NodeJS.ProcessEnv;
        const empty = (seed: ReturnType<typeof loadLocalSeed>) => Object.values(seed).every((list) => list.length === 0);
        assert.ok(empty(loadLocalSeed(env(path.join(dir, 'missing.json')))));
        assert.ok(empty(loadLocalSeed(env(write('bad.json', '{not json')))));
        assert.ok(empty(loadLocalSeed(env(write('array.json', '[]')))));
        assert.ok(empty(loadLocalSeed(env(write('notlist.json', JSON.stringify({ clips: { clipId: 'C1' } }))))));
        assert.ok(empty(loadLocalSeed(env(write('badrow.json', JSON.stringify({ clips: [{ clipId: 'C1' }, 'x'] }))))));
        assert.ok(empty(loadLocalSeed(env(write('big.json', JSON.stringify({ clips: [{ pad: 'x'.repeat(LOCAL_SEED_MAX_BYTES) }] }))))));
      });
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  await t.test('the committed seed carries no real clip: nothing is seeded without VQC_LOCAL_SEED_FILE', () => {
    if (process.env.VQC_LOCAL_SEED_FILE) return; // a developer's own machine may opt in
    assert.deepEqual(SEED_CLIPS, []);
    assert.ok(!SEED_OPPONENTS.some((o) => o.opponentId === 'OPP-RED-BLACK'));
    assert.ok(!SEED_GAMES.some((g) => g.gameId === 'GAME-2026-NOVAS-ANALISES'));
  });

  await t.test('no tracked source contains a personal film path or the removed seed', () => {
    assert.equal(fs.existsSync(path.join(ROOT, 'server', 'db', 'novasAnalisesSeed.ts')), false);
    const offenders: string[] = [];
    for (const folder of ['server', 'src', 'shared']) {
      for (const file of sourceFiles(path.join(ROOT, folder))) {
        const text = fs.readFileSync(file, 'utf8');
        if (/C:\\\\Users\\\\hygor|Downloads\\\\+Novas|NOVAS_ANALISES_/.test(text)) offenders.push(path.relative(ROOT, file));
      }
    }
    assert.deepEqual(offenders, []);
  });
});
