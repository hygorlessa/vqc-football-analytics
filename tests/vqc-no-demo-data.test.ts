import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (rel: string) => readFileSync(path.join(ROOT, rel), 'utf8');

function* files(dir: string): Generator<string> {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(full);
    else if (/\.(ts|tsx)$/.test(entry.name)) yield full;
  }
}
// A sourced terminology record (program-specific formation vocabulary, with its source URL) is reference knowledge, not example data.
const TERMINOLOGY_SOURCES = new Set(['server/football/formationOntologyV1.ts']);
const scan = (folders: string[], pattern: RegExp) => {
  const offenders: string[] = [];
  for (const folder of folders) for (const file of files(path.join(ROOT, folder))) {
    if (TERMINOLOGY_SOURCES.has(path.relative(ROOT, file).replace(/\\/g, '/'))) continue;
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => { if (pattern.test(line)) offenders.push(`${path.relative(ROOT, file)}:${index + 1}`); });
  }
  return offenders;
};

test('the application ships no example data', async (t) => {
  await t.test('no example team names, seed imports or demo loader in application code', () => {
    assert.deepEqual(scan(['server', 'src', 'shared', 'scripts', 'tools'], /Georgia Tech|Ohio State/), []);
    assert.deepEqual(scan(['server', 'src', 'shared'], /SEED_[A-Z]|seedDemoData|demoSeedData|reset-demo|resetDemoData|onResetDemoData/), []);
  });

  await t.test('the seed moved to the test fixtures and the server has no seed module or local seed loader', () => {
    assert.equal(fs.existsSync(path.join(ROOT, 'server', 'db', 'seedData.ts')), false);
    assert.equal(fs.existsSync(path.join(ROOT, 'server', 'db', 'localSeed.ts')), false);
    assert.equal(fs.existsSync(path.join(ROOT, 'tests', 'fixtures', 'demoSeedData.ts')), true);
    assert.match(read('tests/fixtures/demoSeedData.ts'), /TESTS ONLY/);
  });

  await t.test('there is no route or button that loads reference data', () => {
    const api = read('server/routes/api.ts');
    assert.doesNotMatch(api, /\/db\/reset-demo|seedDemoDataForOwner/);
    assert.match(api, /router\.post\('\/db\/clear'/, 'clearing the workspace stays');
    assert.doesNotMatch(read('src/components/Navigation.tsx'), /Load reference data|Load demo data/);
  });

  await t.test('opponent and team selectors list only what the coach really has', () => {
    assert.match(read('src/pages/AdvanceScout.tsx'), /const opponentNames = \[\.\.\.new Set\(snaps\.map/);
    assert.match(read('src/pages/PlayerProfilesView.tsx'), /new Set\(players\.map\(\(p\) => p\.team\)/);
    assert.match(read('src/pages/Games.tsx'), /const \[newOpponent, setNewOpponent\] = useState<string>\(''\)/);
  });

  await t.test('the unknown-clip stream route answers 404 instead of falling back to a built-in clip', () => {
    const api = read('server/routes/api.ts');
    const route = api.slice(api.indexOf("router.get('/clips/:id/stream'"), api.indexOf("router.get('/clips/:id/stream'") + 1800);
    assert.doesNotMatch(route, /seedMatch|SEED_CLIPS/);
    assert.match(route, /CLIP_NOT_FOUND/);
  });
});
