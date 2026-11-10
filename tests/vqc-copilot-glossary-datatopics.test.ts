import test from 'node:test';
import assert from 'node:assert/strict';
import { CopilotEngine } from '../server/analytics/copilotEngine';
import { GLOSSARY, buildGlossary, findGlossaryEntries } from '../server/analytics/copilotGlossary';
import { detectTopics, normalizeText } from '../server/analytics/copilotLanguage';
import { SEED_SNAPS } from './fixtures/demoSeedData';
import { buildClassificationEvidenceMap } from '../server/types/football';

const snaps = SEED_SNAPS.map((s) => ({
  ...s,
  auditVerified: true,
  classificationEvidence: s.classificationEvidence || buildClassificationEvidenceMap(s, 'FILM_TAGGER')
}));
const ask = (q: string) => CopilotEngine.ask(q, 'Georgia Tech', snaps, [], [], { games: [] });

test('the glossary is built from the curriculum and leaves out agent-method lines', () => {
  assert.ok(GLOSSARY.length >= 60);
  const names = GLOSSARY.map((e) => e.aliases[0]);
  for (const t of ['tite front', 'mod', 'meg', 'mofc', 'mofo', '3 tech', 'bear front', 'inside zone', 'mesh']) assert.ok(names.includes(t), t);
  for (const t of ['invariant', 'direction of play', 'at the snap', 'zero tolerance invariant']) assert.ok(!names.includes(t), t);
  assert.deepEqual(buildGlossary('- not a term: lowercase definition text that is long enough here\n- TITE FRONT (4i - 0 - 4i): Three down linemen covering both B-gaps and the Center.').map((e) => e.aliases[0]), ['tite front']);
});

test('"o que é X" explains the term in the library words and counts it in the data', () => {
  const tite = ask('o que é tite?');
  assert.match(tite.answerText, /^\*\*TITE FRONT\*\*/);
  assert.match(tite.tacticalBreakdown.join(' '), /nos snaps validados de Georgia Tech: \d+\/\d+/);
  assert.match(ask('explique MOD').answerText, /^\*\*MOD/);
  assert.equal(ask('o que é meg').mascotMood, 'talking');
  assert.match(ask('o que é tite?').tacticalBreakdown.join(' '), /currículo/);
  assert.deepEqual(findGlossaryEntries(normalizeText('o que e mofc')).map((e) => e.aliases[0]), ['mofc']);
  assert.match(ask('o que e mesh').tacticalBreakdown.join(' '), /não é um rótulo|nos snaps validados/);
});

test('without an explainer phrase a term is still a data question, not a definition', () => {
  assert.doesNotMatch(ask('tite').answerText, /^\*\*TITE FRONT\*\*/);
});

test('new data topics are detected', () => {
  assert.deepEqual(detectTopics(normalizeText('eles passam ou correm mais?')), ['RUN_PASS']);
  assert.deepEqual(detectTopics(normalizeText('como reagem contra 11P?')), ['PERSONNEL']);
  assert.deepEqual(detectTopics(normalizeText('qual o sucesso das jogadas explosivas?')), ['RESULTS']);
  assert.deepEqual(detectTopics(normalizeText('que conceitos de passe enfrentaram?')), ['CONCEPTS']);
});

test('run/pass, personnel, results and concepts answer with counts and denominators', () => {
  const rp = ask('eles passam ou correm mais?');
  assert.match(rp.answerText, /passes \(.*%\)\*\* e \*\*\d+ corridas/);
  assert.equal(rp.keyMetric?.metric, 'Passe vs corrida');

  const dist = ask('qual o personnel mais usado?');
  assert.match(dist.answerText, /personnel ofensivo mais visto/);
  assert.match(ask('como reagem contra 11P?').answerText, /Contra \*\*11P\*\*/);
  assert.match(ask('como reagem contra 22P?').answerText.concat(ask('como reagem contra 13P?').answerText), /(\(N = 0\)|Contra \*\*22P\*\*)/);

  const res = ask('como foi o sucesso das jogadas?');
  assert.match(res.answerText, /taxa|sucesso/i);
  assert.match(res.tacticalBreakdown.join(' '), /Jogadas explosivas: \d+\/\d+/);

  const con = ask('quais conceitos de passe eles enfrentaram?');
  assert.ok(con.keyMetric);
  assert.match(con.tacticalBreakdown.join(' '), /Passe \*\*/);
});

test('a down and distance wording narrows the data topics and the answer says so', () => {
  assert.match(ask('eles passam ou correm em 3ª descida longa?').answerText, /3ª descida longa/);
});

test('every cited snap exists in the data', () => {
  const valid = new Set(snaps.map((s) => s.snapId));
  for (const q of ['eles passam ou correm mais?', 'como reagem contra 11P?', 'sucesso das jogadas', 'conceitos de passe']) {
    for (const id of ask(q).supportingSnapIds) assert.ok(valid.has(id), `${q}: ${id}`);
  }
});
