import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/pages/TendencyEngineView.tsx', 'utf8');

test('the tendency screen keeps its data calls and shows the sample behind every statistic', () => {
  assert.match(src, /api\.getTendencies\(\)/);
  assert.match(src, /api\.evaluatePatternLab\(\{/);
  assert.match(src, /conditionField: labCondField/);
  assert.match(src, /outcomeValue: labOutValue/);
  assert.match(src, /tend\.numeratorN\} \/ \$\{tend\.denominatorN\}/);
  assert.match(src, /tend\.baselineN\}\/\$\{tend\.baselineTotal\}/);
  assert.match(src, /labResult\.matchingN\} \/ \$\{labResult\.comparableN\}/);
});

test('the filter is an accessible group of toggle buttons and the page uses the shared design pieces', () => {
  assert.match(src, /role="group"/);
  assert.match(src, /aria-pressed=\{filterStrength === f\.value\}/);
  assert.match(src, /<PageHeader/);
  assert.match(src, /<EmptyState/);
  assert.doesNotMatch(src, /font-mono/);
});

test('no invented numbers: every figure comes from the records', () => {
  assert.doesNotMatch(src, /\b(\d{2,3}(\.\d)?)%\s*(of|de)\b/);
});

test('new tendency strings exist in Portuguese and Spanish', () => {
  for (const k of ['Test your own idea', 'Plays that fit', 'Compared to normal', 'No tendencies match', 'Worth acting on', 'Strong tendency', 'Normal rate']) {
    assert.notEqual(translate('pt-BR', k), k, `${k} pt`);
    assert.notEqual(translate('es-MX', k), k, `${k} es`);
  }
});
