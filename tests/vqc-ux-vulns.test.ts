import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/pages/VulnerabilitiesView.tsx', 'utf8');

test('the vulnerability screen keeps its data call and every score factor from the record', () => {
  assert.match(src, /api\.getVulnerabilities\(\)/);
  for (const f of ['frequency1to5', 'confidence1to5', 'inducibility1to5', 'exploitability1to5', 'observedInducibility1to5', 'theoreticalExploitability1to5', 'sampleN', 'primaryAttack', 'counter', 'inductionMethod']) assert.ok(src.includes('v.' + f), f);
  assert.match(src, /isProvisional/);
});

test('uses the shared design pieces and no monospace or mojibake', () => {
  assert.match(src, /<PageHeader/);
  assert.match(src, /<EmptyState/);
  assert.doesNotMatch(src, /font-mono/);
  assert.doesNotMatch(src, /â€/);
});

test('new vulnerability strings exist in Portuguese and Spanish', () => {
  for (const k of ['How the score works', 'Frequency', 'Inducibility', 'Target: {t}', 'Provisional (generic rule library)', 'No vulnerabilities found yet']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
