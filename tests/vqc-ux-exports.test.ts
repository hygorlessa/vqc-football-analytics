import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/pages/ExportsView.tsx', 'utf8');

test('the exports keep their endpoints, filenames and locale rule', () => {
  for (const e of ['/api/export/v5', '/api/export/v4', '/api/export/json', 'VQC_v5_Automated_Tendency_GamePlan_Engine.xlsx', 'VQC_v4_Universal_Scout_Schema.xlsx', 'VQC_Full_Database_Backup.json']) assert.ok(src.includes(e), e);
  assert.match(src, /id === 'json' \? url : \`\$\{url\}\?locale=/);
  assert.match(src, /window\.print\(\)/);
});

test('a failed download is reported and never saved as the export', () => {
  assert.match(src, /if \(!res\.ok\) throw/);
  assert.match(src, /role="alert"/);
  assert.ok(src.indexOf('!res.ok') < src.indexOf('res.blob()'));
});

test('shared design, no monospace, no hard-coded Portuguese, translated', () => {
  assert.match(src, /<PageHeader/);
  assert.doesNotMatch(src, /font-mono/);
  assert.doesNotMatch(src, /Pranchas T|Gere pranchas|Op\u00e7\u00e3o 4/);
  for (const k of ['Exports', 'Scout playcards and tactical boards', 'Made in the 2D field']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
