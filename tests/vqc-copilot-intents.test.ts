import test from 'node:test';
import assert from 'node:assert/strict';
import { CopilotEngine } from '../server/analytics/copilotEngine';
import { SEED_SNAPS } from './fixtures/demoSeedData';
import { DEFAULT_ENGINE_CONFIG } from '../server/db/engineConfig';
import { TendencyEngine } from '../server/analytics/tendencyEngine';
import { buildClassificationEvidenceMap } from '../server/types/football';

const snaps = SEED_SNAPS.map((s) => ({
  ...s,
  auditVerified: true,
  classificationEvidence: s.classificationEvidence || buildClassificationEvidenceMap(s, 'FILM_TAGGER')
}));
const tendencies = TendencyEngine.computeTendencies(snaps, [], DEFAULT_ENGINE_CONFIG, 'Georgia Tech', true);
const ask = (q: string) => CopilotEngine.ask(q, 'Georgia Tech', snaps, tendencies);

test('a topical question that also says "tendência" reaches its topic, not the generic summary', () => {
  assert.equal(ask('qual a tendência em 3ª descida?').keyMetric?.metric, 'Cobertura em 3ª Descida');
  assert.match(ask('qual a tendência de blitz?').tacticalBreakdown.join(' '), /Rush Padrão/);
  assert.match(ask('resumo das coberturas').tacticalBreakdown.join(' '), /Casca Pré-Snap/);
});

test('the generic summary still answers a generic question', () => {
  const res = ask('quais as principais tendências observadas?');
  assert.equal(res.mascotMood, 'celebrating');
});

test('keywords match whole words: "downfield" is not a down-and-distance question and "2011" is not 11 personnel', () => {
  assert.doesNotMatch(ask('o que eles fazem downfield?').keyMetric?.metric ?? '', /Descida/);
  assert.equal(ask('como foi o jogo de 2011?').mascotMood, 'puzzled');
});

test('an off-topic question is not answered with invented relevance: honest "could not link" and a puzzled mascot', () => {
  const res = ask('quem vai ganhar o campeonato?');
  assert.equal(res.mascotMood, 'puzzled');
  assert.match(res.answerText, /Não consegui ligar/);
  assert.equal(res.keyMetric, undefined);
  assert.match(res.tacticalBreakdown[0], /Posso responder sobre/);
  const valid = new Set(snaps.map((s) => s.snapId));
  for (const id of res.supportingSnapIds) assert.ok(valid.has(id));
});
