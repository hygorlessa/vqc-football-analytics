import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/pages/TacticalIntelligence.tsx', 'utf8');

test('the intelligence screen keeps its data calls, evidence lineage split and honesty rules', () => {
  for (const call of ['api.getSnaps()', 'api.getTacticalDossier(opponent)', 'api.getMultimodalReview(snapId)']) assert.ok(src.includes(call), call);
  assert.match(src, /lineage==='CURRENT_RUN' && f\.verdict!=='SUPPORTED'/);
  assert.match(src, /lineage==='HISTORICAL_OR_OTHER'/);
  assert.match(src, /INSUFFICIENT_SAMPLE/);
  assert.match(src, /interval95/);
  assert.match(src, /Nothing here is guessed/);
});

test('it uses the shared design and no longer renders hard-coded English', () => {
  assert.match(src, /<PageHeader/);
  assert.doesNotMatch(src, /font-mono/);
  assert.doesNotMatch(src, /text-\[1[01]px\]/);
  assert.match(src, /tr\('Scoped snaps'\)/);
});

test('new strings exist in Portuguese and Spanish', () => {
  for (const k of ['Scoped snaps', 'Audited and eligible', 'Frame-by-frame evidence review', 'Problems in the current run ({n})', 'Select a snap', 'Not enough data']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
