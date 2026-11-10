import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/pages/BenchmarkCenter.tsx', 'utf8');

test('the benchmark center keeps its data calls, set selector and honesty warnings', () => {
  for (const call of ['api.getFormationBenchmark(', 'api.getTacticalSchemeBenchmark(']) assert.ok(src.includes(call), call);
  assert.match(src, /value="DEVELOPMENT"/);
  assert.match(src, /value="HOLDOUT"/);
  assert.match(src, /formationData\.warning/);
  assert.match(src, /belongs to the development set, not a blind test/);
  assert.match(src, /onOpenFilmRoom\(c\.gameId\)/);
});

test('it uses tabs and the shared design, with no monospace and no hard-coded Portuguese sentences', () => {
  assert.match(src, /role="tablist"/);
  assert.match(src, /aria-selected=\{activeTab === tab\.key\}/);
  assert.match(src, /<PageHeader/);
  assert.doesNotMatch(src, /font-mono/);
  assert.doesNotMatch(src, /Aguardando amostra|Nenhum caso registrado|Casos de refer/);
});

test('new benchmark strings exist in Portuguese and Spanish', () => {
  for (const k of ['Formations (static 7.3)', 'Reference cases ({n})', 'Mismatches', 'Tactical evaluation cases ({n})', 'Waiting for sample', 'Benchmark type']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
