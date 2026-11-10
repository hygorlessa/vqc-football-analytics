import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/pages/SettingsView.tsx', 'utf8');

test('the paid inference test still needs explicit consent and the same calls', () => {
  assert.match(src, /checked=\{smokeConsent\}/);
  assert.match(src, /disabled=\{!smokeConsent\|\|smokeBusy\}/);
  assert.match(src, /onClick=\{\(\)=>void runPaidSmoke\(\)\}/);
  assert.match(src, /if\(!smokeConsent\|\|!config\|\|smokeBusy\)return;/);
  assert.match(src, /setSmokeConsent\(false\)/);
  assert.match(src, /api\.runFlagshipSmokeTest\(config\.geminiDeepModel\)/);
  assert.match(src, /Inferência validada: NÃO/);
  assert.match(src, /Costs credits/);
});

test('settings keep every save and threshold call and the same fallbacks', () => {
  for (const call of ['api.getEngineConfig()', 'api.getRuleLibrary()', 'api.updateEngineConfig(config)', 'api.updateRule(rule.ruleId, rule)']) assert.ok(src.includes(call), call);
  for (const f of ['minComparableSample', 'strongTendencySample', 'candidateMinRate', 'strongMinRate', 'candidateMinLift', 'strongMinLift']) assert.ok(src.includes('config.' + f), f);
  assert.match(src, /parseInt\(v, 10\), 3\)/);
  assert.match(src, /parseFloat, 1\.35\)/);
});

test('shared design, no monospace, and the page is translated', () => {
  assert.match(src, /<PageHeader/);
  assert.doesNotMatch(src, /font-mono/);
  for (const k of ['AI models', 'When a pattern counts as a tendency', 'Tactical rule library', 'Costs credits']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
  assert.equal(translate('en-US', 'Teste real de inferência (opcional e pago)'), 'Live inference test (optional, paid)');
});
