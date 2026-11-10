import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const room = fs.readFileSync('src/pages/FilmRoom.tsx', 'utf8');
const chrome = room.slice(room.indexOf('{/* Top Film Room Bar */}'), room.indexOf('{/* One vertically scrolling workspace'));

test('the film room header reads in plain words and keeps the raw codes in tooltips', () => {
  assert.ok(chrome.length > 3000);
  assert.match(chrome, /statusLabel\(selectedSnap\?\.qcStatus\)/);
  assert.match(chrome, /title=\{`QC: \$\{selectedSnap\?\.qcStatus\}`\}/);
  assert.match(room, /case 'VALIDATED': return tr\('Validated'\)/);
  assert.doesNotMatch(chrome, /font-mono text-\[10px\] px-2 py-0\.5 rounded border/);
});

test('the audit actions keep their gates: no AI run without a confirmed T=0 and no run while one is running', () => {
  assert.match(chrome, /disabled=\{!!runningAgent \|\| !snapTimingConfirmed\}/);
  assert.match(chrome, /!!runningAgent \|\|\s*!snapTimingConfirmed \|\|/);
  assert.match(chrome, /onClick=\{handleRunFullPipeline\}/);
  assert.match(chrome, /onClick=\{handleResumeAudit\}/);
  assert.match(chrome, /Resume \(\{firstMissingStage\}\)/);
  assert.match(chrome, /Confirm the Snap Moment \(T=0\) in the film player before AI analysis/);
});

test('the unconfirmed T=0 alert says what to do and how, and the pipeline reads as four steps', () => {
  assert.match(chrome, /role="alert"[\s\S]{0,400}Snap moment not confirmed/);
  assert.match(chrome, /key T or Enter/);
  assert.match(chrome, /tr\('Audit pipeline'\)/);
  for (const n of ['1. Media', '2. Film Tagger', '3. Tactical', '4. QC Validator']) assert.ok(chrome.includes(n), n);
});

test('the view-mode controls and the quota warning keep the contracts other tests rely on', () => {
  assert.match(chrome, /aria-label="Modo de exibição do vídeo"/);
  assert.match(chrome, /aria-pressed=\{viewMode==='theater'\}/);
  assert.match(chrome, /Uma única rolagem/);
  assert.match(chrome, /Limite temporário do Vertex AI/);
  assert.equal((room.match(/<FilmPlayer/g) || []).length, 1);
});

test('every new text of the film room header is translated to Portuguese and Spanish', () => {
  const keys = [...chrome.matchAll(/\btr\(\s*['"]((?:[^'"\\]|\\.)*)['"]\s*\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  const statusKeys = ['Validated', 'Reclassified', 'Limited', 'Contested', 'Excluded', 'ready', 'failed', 'processing'];
  assert.ok(keys.length > 10);
  const sameInSpanish = new Set(['QC: {s}', 'AI: {s}', '4. QC Validator ({n})']);
  const sameInPortuguese = new Set(['QC: {s}']);
  for (const k of [...keys, ...statusKeys]) {
    if (!sameInPortuguese.has(k)) assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    if (!sameInSpanish.has(k)) assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
});
