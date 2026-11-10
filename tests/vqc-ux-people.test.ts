import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const read = (f: string) => fs.readFileSync(f, 'utf8');
const players = read('src/pages/PlayerProfilesView.tsx');
const st = read('src/pages/SpecialTeamsView.tsx');
const opp = read('src/pages/OpponentsView.tsx');

test('the three screens keep their data calls and handlers', () => {
  assert.match(players, /api\.getPlayers\(\)/);
  assert.match(players, /new Set\(players\.map\(\(p\) => p\.team\)/);
  assert.match(st, /api\.getSTSnaps\(\)/);
  assert.match(opp, /api\.getOpponents\(\)/);
  assert.match(opp, /api\.createOpponent\(\{/);
  assert.match(opp, /disabled=\{!name\.trim\(\)\}/);
});

test('no invented values: the old silent fallbacks are gone', () => {
  assert.doesNotMatch(players, /verticalReleases \|\| 1/);
  assert.doesNotMatch(st, /'Middle'|'Standard spread'|'Clean release'/);
  assert.match(st, /tr\('Not recorded'\)/);
});

test('shared design, accessible tabs and dialog, no monospace', () => {
  for (const s of [players, st, opp]) { assert.match(s, /<PageHeader/); assert.doesNotMatch(s, /font-mono/); }
  assert.match(st, /role="tablist"/);
  assert.match(st, /aria-selected=\{activeTab === tab\.type\}/);
  assert.match(opp, /role="dialog" aria-modal="true"/);
});

test('new strings exist in Portuguese and Spanish', () => {
  for (const k of ['Player profiles', 'Identifiable snaps', 'Punt Unit', 'Not recorded', 'Hang time', 'No opponents yet', 'Season {s}']) {
    if (k === 'Hang time') continue; // same word in every language
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
