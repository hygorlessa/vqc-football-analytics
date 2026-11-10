import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const room = fs.readFileSync('src/pages/FilmRoom.tsx', 'utf8');
const body = room.slice(room.indexOf('{/* Snap Selector Strip */}'), room.indexOf('{/* TAB 2: FILM TAGGER'));

test('the snap strip keeps what the shortcuts and tests rely on: snap id attribute, selection by click, one key per snap', () => {
  assert.match(body, /data-snap-id=\{s\.snapId\}/);
  assert.match(body, /onClick=\{\(\) => setSelectedSnapId\(s\.snapId\)\}/);
  assert.match(body, /key=\{s\.snapId\}/);
  assert.match(body, /aria-current=\{isSelected \? 'true' : undefined\}/);
});

test('the analysis tabs are labelled in the interface language and mark the current one', () => {
  for (const key of ['breakdown', 'tagger', 'tactical', 'qc', 'lineage', 'revisions']) assert.ok(body.includes(`setActiveTab('${key}')`), key);
  assert.match(body, /aria-current=\{activeTab === 'breakdown' \? 'page' : undefined\}/);
  assert.match(body, /overflow-x-auto overscroll-x-contain whitespace-nowrap/);
  assert.doesNotMatch(body, /1\. 4-Phase Audit|2\. Film Tagger \(|Data Lineage\s*<\/button>/);
});

test('the play breakdown no longer states a point of attack nobody recorded', () => {
  assert.ok(!room.includes('Frontside A/B gap'), 'a fixed point of attack was shown for every run');
  assert.doesNotMatch(body, /Point of Attack/i);
});

test('the breakdown keeps its actions and their handlers', () => {
  assert.match(body, /onClick=\{\(\) => setShowReclassifyModal\(true\)\}/);
  assert.match(body, /onClick=\{handleValidateQC\}/);
  assert.match(body, /selectedSnap\.qcStatus !== 'VALIDATED'/);
});

test('the display bar is denser and its explanatory hint only shows on wide screens', () => {
  assert.match(room, /py-1\.5 text-sm sm:px-5" role="group" aria-label="Modo de exibição do vídeo"/);
  assert.match(room, /hidden text-xs text-slate-500 xl:inline">Uma única rolagem/);
});

test('every new text of the film room body is translated to Portuguese and Spanish', () => {
  const keys = [...body.matchAll(/\btr\(\s*['"]((?:[^'"\\]|\\.)*)['"]\s*\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(keys.length > 35);
  const sameInPortuguese = new Set(['Film Tagger ({n})', 'QC Validator', 'Motion']);
  const sameInSpanish = new Set(['Film Tagger ({n})', 'QC Validator', 'Motion', 'Result', 'Phase 1 · Pre-snap', 'Offensive personnel', 'Defensive personnel', 'defenders', 'Standard execution.']);
  for (const k of keys) {
    if (!sameInPortuguese.has(k)) assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    if (!sameInSpanish.has(k)) assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
});
