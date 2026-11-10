import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const src = fs.readFileSync('src/pages/FilmRoom.tsx', 'utf8');
const tabs = src.slice(src.indexOf("{/* TAB 2: FILM TAGGER"), src.indexOf('{/* RECLASSIFICATION MODAL */}'));

test('the agent tabs keep their actions and their gating', () => {
  assert.match(tabs, /onClick=\{handleRunFilmTagger\} disabled=\{!!runningAgent \|\| !snapTimingConfirmed\}/);
  assert.match(tabs, /onClick=\{handleRunTacticalAnalyst\} disabled=\{!!runningAgent\}/);
  assert.match(tabs, /onClick=\{handleRunQCValidator\} disabled=\{!!runningAgent\}/);
  assert.match(tabs, /setShowReclassifyModal\(true\)/);
});

test('evidence honesty is preserved: current vs historical QC, alternative hypothesis, unknowns, lineage', () => {
  assert.match(tabs, /qcDisplay\.current/);
  assert.match(tabs, /qcDisplay\.historical/);
  assert.match(tabs, /alternativeHypothesis/);
  assert.match(tabs, /item\.value === 'UNKNOWN'/);
  assert.match(tabs, /semanticValidationWarnings/);
  assert.match(tabs, /aiLineageHistory/);
  assert.match(tabs, /buildClassificationEvidenceMap/);
  assert.match(tabs, /<CoachFormationReferencePanel/);
});

test('the six tabs no longer use monospace and speak the chosen language', () => {
  assert.doesNotMatch(tabs, /font-mono/);
  assert.doesNotMatch(tabs, /QC DA EXECU|Resultado atual:|Nenhum QC da/);
  for (const k of ['Film Tagger Agent', 'Alternative hypothesis', 'QC of the active run', 'Tactical Analyst Agent', 'Reviewer: {r}']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
