import test from 'node:test';
import assert from 'node:assert/strict';
import { CopilotEngine } from '../server/analytics/copilotEngine';
import { GLOSSARY, localizedDefinition } from '../server/analytics/copilotGlossary';
import { GLOSSARY_TRANSLATIONS } from '../shared/copilotGlossaryI18n';
import { handleCopilotAsk } from '../server/analytics/copilotRequest';
import { SEED_SNAPS } from './fixtures/demoSeedData';
import { buildClassificationEvidenceMap } from '../server/types/football';

const snaps = SEED_SNAPS.map((s) => ({ ...s, auditVerified: true, classificationEvidence: s.classificationEvidence || buildClassificationEvidenceMap(s, 'FILM_TAGGER') }));
const ask = (q: string, locale?: 'pt-BR' | 'en-US' | 'es-MX') => CopilotEngine.ask(q, 'Georgia Tech', snaps, [], [], { games: [], locale });

test('every glossary entry has a pt-BR and an es-MX explanation, and no translation is orphaned', () => {
  const keys = new Set(GLOSSARY.map((e) => e.aliases[0]));
  for (const e of GLOSSARY) {
    const tr = GLOSSARY_TRANSLATIONS[e.aliases[0]];
    assert.ok(tr, `missing translation for ${e.term}`);
    assert.ok(tr.pt.length > 15 && tr.es.length > 15, e.term);
    assert.notEqual(tr.pt, e.definition, `${e.term} pt is still English`);
    assert.notEqual(tr.es, e.definition, `${e.term} es is still English`);
    assert.notEqual(tr.pt, tr.es, `${e.term} pt and es are identical`);
  }
  for (const k of Object.keys(GLOSSARY_TRANSLATIONS)) assert.ok(keys.has(k), `orphan translation ${k}`);
});

test('a multi-line definition is read whole (PALMS keeps both reads)', () => {
  const palms = GLOSSARY.find((e) => e.aliases[0] === 'palms')!;
  assert.match(palms.definition, /pushes VERTICAL/);
});

test('terms keep their football wording while the explanation follows the language', () => {
  const en = ask('o que é tite?', 'en-US');
  const pt = ask('o que é tite?', 'pt-BR');
  const es = ask('o que é tite?', 'es-MX');
  assert.match(en.answerText, /^\*\*TITE FRONT\*\*: Three down linemen/);
  assert.match(pt.answerText, /^\*\*TITE FRONT\*\*: Três linemen/);
  assert.match(es.answerText, /^\*\*TITE FRONT\*\*: Tres linemen/);
  assert.match(en.tacticalBreakdown.join(' '), /in the validated snaps of Georgia Tech: \d+\/\d+/);
  assert.match(pt.tacticalBreakdown.join(' '), /nos snaps validados de Georgia Tech: \d+\/\d+/);
  assert.match(es.tacticalBreakdown.join(' '), /en los snaps validados de Georgia Tech: \d+\/\d+/);
  assert.match(en.tacticalBreakdown.join(' '), /Definition from the VQC coaching curriculum/);
  assert.match(es.tacticalBreakdown.join(' '), /Definición del currículo/);
  assert.equal(localizedDefinition(GLOSSARY[0], 'en-US'), GLOSSARY[0].definition);
});

test('without a language the explanation is in Portuguese, like the rest of the answers', () => {
  assert.match(ask('explique MOD').answerText, /O Corner cobre o #1 homem a homem/);
});

test('the request handler reads the locale and falls back safely', () => {
  const run = (locale: unknown) => handleCopilotAsk({ question: 'o que é mofc', opponent: 'Georgia Tech', locale }, snaps, [], [], []);
  const es = run('es-MX');
  assert.equal(es.status, 200);
  if (es.status === 200) assert.match(es.payload.answerText, /Shell de 1 safety alto/);
  const bad = run('klingon');
  assert.equal(bad.status, 200);
  if (bad.status === 200) assert.match(bad.payload.answerText, /Shell of 1|Shell de 1|1-High|1 safety/i);
});

test('defensive success is answered as the complement of the offense success, with both shown', () => {
  const res = ask('como foi o sucesso defensivo?');
  assert.match(res.answerText, /Do ponto de vista defensivo/);
  assert.match(res.tacticalBreakdown.join(' '), /sucesso defensivo \(jogada sem sucesso da ofensiva\)/);
  assert.match(ask('quantos passes e corridas por descida?').tacticalBreakdown.join(' '), /passe|passes/);
});
