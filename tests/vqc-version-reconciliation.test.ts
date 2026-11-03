import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { APP_VERSION } from '../server/types/football';
import { SCHEMA_VERSION } from '../server/schemas/footballSchemas';
import { PROMPT_VERSION } from '../server/prompts/advanceScout';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = (path: string) => JSON.parse(read(path)) as Record<string, any>;
const semver = (value: string) => value.split('.').map(Number) as [number, number, number];
const cmp = (a: string, b: string) => { const [x, y] = [semver(a), semver(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };

const pkg = json('package.json');
const PRODUCT = pkg.version as string;

test('one product version, and the other version strings stay what they are', async (t) => {
  await t.test('package.json is the single source and everything else repeats it', () => {
    assert.match(PRODUCT, /^\d+\.\d+\.\d+$/);
    assert.equal(APP_VERSION, PRODUCT, 'APP_VERSION must read package.json');
    assert.equal(json('metadata.json').version, PRODUCT);
    const lock = json('package-lock.json');
    assert.equal(lock.version, PRODUCT);
    assert.equal(lock.packages[''].version, PRODUCT);
    assert.ok(read('README.md').startsWith(`# VQC v${PRODUCT} `), 'README title');
    assert.match(read('PRODUCT.md'), new RegExp(`Current Version\\*\\*: ${PRODUCT.replace(/\./g, '\\.')}`));
    assert.match(read('docs/setup.md'), new RegExp(`Application Version\\*\\*: ${PRODUCT.replace(/\./g, '\\.')}`));
  });

  await t.test('APP_VERSION is not a second literal', () => {
    const source = read('server/types/football.ts');
    assert.match(source, /import \{ version \} from '\.\.\/\.\.\/package\.json'/);
    assert.doesNotMatch(source, /APP_VERSION\s*(?::\s*string\s*)?=\s*'\d/);
  });

  await t.test('the health endpoints report the product version, not a literal (found when the app was run locally)', () => {
    const api = read('server/routes/api.ts');
    assert.equal((api.match(/version: APP_VERSION,/g) || []).length, 2, '/health and /health/diagnostics');
    assert.doesNotMatch(api.slice(api.indexOf("router.get('/health'"), api.indexOf("router.get('/health'") + 600), /version: '\d/);
    assert.doesNotMatch(api.slice(api.indexOf("router.get('/health/diagnostics'"), api.indexOf("router.get('/health/diagnostics'") + 600), /version: '\d/);
  });

  await t.test('the packaged-release record is historical, never newer than the product, and the README says so', () => {
    const manifest = json('RELEASE_MANIFEST.json');
    assert.ok(cmp(manifest.version, PRODUCT) <= 0, 'the manifest cannot describe a release newer than the product');
    if (manifest.version !== PRODUCT) {
      const readme = read('README.md');
      assert.ok(readme.includes(manifest.version) && /last \*\*packaged\*\* release/.test(readme), 'README must explain the older manifest version');
    }
  });

  await t.test('contract and lineage versions are not renamed to the product version', () => {
    assert.equal(SCHEMA_VERSION, '7.1.0');
    assert.equal(PROMPT_VERSION, 'VQC-7.2.1');
    const readme = read('README.md');
    for (const label of ['SCHEMA_VERSION', 'PROMPT_VERSION', '7.3.4', '7.3.5', '7.4.0-A/B']) assert.ok(readme.includes(label), `${label} is documented as a non-product version`);
  });

  await t.test('the status document no longer lists the reconciliation as missing', () => {
    const status = read('docs/VQC_STATUS.md');
    assert.doesNotMatch(status, /^6\. Reconciliação formal das versões/m);
    assert.match(status, /versão do produto é uma só/);
  });
});
