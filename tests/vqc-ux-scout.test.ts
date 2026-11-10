import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';

const scout = fs.readFileSync('src/pages/AdvanceScout.tsx', 'utf8');

test('the dossier no longer shows hard-coded findings: every number comes from the validated plays', () => {
  for (const invented of ['22% (4-Man Base)', '88.9% rate', 'averaged 0.0 ypc', '4-2-5 Over front with 3-tech to call side', 'Fast jet motion across formation', 'DO NOT call Inside Zone']) {
    assert.ok(!scout.includes(invented), `still contains invented text: ${invented}`);
  }
  assert.match(scout, /const frontMode = modeOf\(oppSnaps\.map\(\(s\) => s\.front\)\)/);
  assert.match(scout, /const coverageMode = modeOf\(oppSnaps\.map\(\(s\) => s\.coverage\)\)/);
  assert.match(scout, /pressureKnown\.length/);
  // an assumed front or coverage is only ever drawn as an illustration
  assert.match(scout, /fieldIllustrative = oppSnaps\.length === 0 \|\| !frontMode \|\| !coverageMode/);
});

test('tendencies and targets are filtered to the chosen opponent', () => {
  assert.match(scout, /belongsToOpponent/);
  assert.match(scout, /x\.actionable === 'YES' && belongsToOpponent\(x\)/);
  assert.match(scout, /belongsToOpponent\(v\)/);
});

test('the AI formation preview is collapsed by default, labelled as hypotheses and never presented as verified', () => {
  const details = scout.slice(scout.indexOf('<details'), scout.indexOf('</details>'));
  assert.ok(details.length > 200);
  assert.match(details, /Formation evidence preview \(AI hypotheses\)/);
  assert.match(details, /Not coach verified/);
  assert.match(details, /eligible for game-plan statistics/);
  assert.match(details, /Model claim/);
  assert.doesNotMatch(scout, /<details[^>]*\bopen\b/);
  assert.match(scout, /aria-label="Provisional scout formation provenance"/);
});

test('the dossier is organised as four questions a coach asks, plus the pre-existing launcher and drawer', () => {
  for (const section of ["tr('What they do')", "tr('When they do it')", "tr('Who they rely on')", "tr('Where they break and how we attack')"]) assert.ok(scout.includes(section), section);
  assert.match(scout, /<CoachCopilotDrawer/);
  // One way in to Pigskin (the header button): the floating card covered the field toolbar.
  assert.doesNotMatch(scout, /Floating Mascot Launcher/);
  assert.equal((scout.match(/setCopilotOpen\(true\)/g) || []).length, 1);
  assert.match(scout, /<PageHeader/);
});

test('every text of the redesigned dossier is translated to Portuguese and Spanish', () => {
  const keys = [...scout.matchAll(/\btr\('((?:[^'\\]|\\.)*)'\)/g)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(keys.length > 30);
  const sameInPortuguese = new Set(['Backfield', 'Personnel', 'Motion']);
  const sameInSpanish = new Set(['Backfield', 'Personnel', 'Motion', 'Main front', 'Main coverage']);
  for (const k of keys) {
    if (!sameInPortuguese.has(k)) assert.notEqual(translate('pt-BR', k), k, `pt-BR is missing for "${k}"`);
    if (!sameInSpanish.has(k)) assert.notEqual(translate('es-MX', k), k, `es-MX is missing for "${k}"`);
  }
});
