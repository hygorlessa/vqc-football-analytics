import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const qc = fs.readFileSync('src/pages/QCQueue.tsx', 'utf8');

test('the QC queue explains itself in plain words and keeps its filters as accessible tabs', () => {
  assert.match(qc, /<PageHeader title=\{tr\('QC Queue'\)\}/);
  assert.match(qc, /role="tablist"/);
  assert.match(qc, /role="tab"/);
  assert.match(qc, /aria-selected=\{filterMode === tab\.mode\}/);
  for (const mode of ['pending', 'attention', 'limited', 'all']) assert.match(qc, new RegExp(`mode: '${mode}'`));
});

test('each decision says what it does to the statistics, and the four decisions still call the same updates', () => {
  for (const hint of ["Counts at full weight (1.0)", "Keeps it, but counts half (0.5) with medium confidence", "Removes it from the statistics (weight 0)"]) assert.ok(qc.includes(hint), hint);
  assert.match(qc, /qcStatus: 'VALIDATED', useInAnalytics: 'YES', analyticsWeight: 1\.0/);
  assert.match(qc, /qcStatus: 'LIMITED', useInAnalytics: 'LIMITED', analyticsWeight: 0\.5/);
  assert.match(qc, /qcStatus: 'EXCLUDED', useInAnalytics: 'NO', analyticsWeight: 0\.0/);
  assert.match(qc, /qcStatus: 'RECLASSIFIED', useInAnalytics: 'YES', analyticsWeight: 1\.0/);
  // validate is the one filled, positive action; exclude is the red one
  assert.match(qc, /bg-emerald-600[\s\S]{0,300}tr\('Validate'\)/);
  assert.match(qc, /border-rose-400\/30[\s\S]{0,300}tr\('Exclude'\)/);
});

test('every text of the QC queue is translated to Portuguese and Spanish', () => {
  const keys = [...qc.matchAll(/\btr\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(keys.length > 20);
  const sameInPortuguese = new Set(['Validate']);
  const sameInSpanish = new Set(['Validate']);
  for (const k of keys) {
    if (!sameInPortuguese.has(k)) assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    if (!sameInSpanish.has(k)) assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
});
