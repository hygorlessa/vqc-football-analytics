import test from 'node:test';
import assert from 'node:assert/strict';
import { CopilotEngine } from '../server/analytics/copilotEngine';
import { COPILOT_MESSAGES, makeTranslate, type MsgKey } from '../server/analytics/copilotText';
import { detectTopics, normalizeText, parseDownDistance } from '../server/analytics/copilotLanguage';
import { SEED_SNAPS } from './fixtures/demoSeedData';
import { buildClassificationEvidenceMap, type GameRecord } from '../server/types/football';
import type { VqcLocale } from '../shared/i18n';

const LOCALES: VqcLocale[] = ['pt-BR', 'en-US', 'es-MX'];
const snaps = SEED_SNAPS.map((s) => ({ ...s, auditVerified: true, classificationEvidence: s.classificationEvidence || buildClassificationEvidenceMap(s, 'FILM_TAGGER') }));
const g = (gameId: string, date: string) => ({ gameId, date, opponent: 'Georgia Tech' }) as unknown as GameRecord;
const gt = snaps.filter((s) => s.opponent === 'Georgia Tech');
const gt2 = gt.slice(0, 8).map((s) => ({ ...s, snapId: s.snapId + '-B', gameId: 'GAME-GT-02' }));
const all = [...gt, ...gt2];
const games = [g('GAME-2026-W01', '2026-09-05'), g('GAME-GT-02', '2026-09-12')];
const ask = (q: string, locale: VqcLocale, extra: Record<string, unknown> = {}) => CopilotEngine.ask(q, 'Georgia Tech', all, [], [], { games, locale, ...extra });
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('the three message tables define the same keys with the same placeholders', () => {
  const keys = Object.keys(COPILOT_MESSAGES['pt-BR']) as MsgKey[];
  for (const loc of LOCALES) assert.deepEqual(Object.keys(COPILOT_MESSAGES[loc]).sort(), [...keys].sort(), loc);
  for (const k of keys) {
    const base = placeholders(COPILOT_MESSAGES['pt-BR'][k]);
    for (const loc of ['en-US', 'es-MX'] as const) assert.equal(placeholders(COPILOT_MESSAGES[loc][k]), base, `${loc}:${k}`);
    // Very short sentences (fewer than 4 real words, e.g. "Cobertura observada: {v} ({n} snaps).") are genuinely identical in Spanish.
    const words = COPILOT_MESSAGES['pt-BR'][k].replace(/\{\w+\}/g, ' ').match(/[A-Za-zÀ-ÿ]{3,}/g)?.length ?? 0;
    for (const loc of ['en-US', 'es-MX'] as const) if (COPILOT_MESSAGES['pt-BR'][k].length > 25 && !(loc === 'es-MX' && words < 4)) assert.notEqual(COPILOT_MESSAGES[loc][k], COPILOT_MESSAGES['pt-BR'][k], `${loc}:${k} is still Portuguese`);
  }
  assert.equal(makeTranslate('en-US')('cmpNone'), 'No comparison was estimated without data on both sides.');
  assert.equal(makeTranslate('pt-BR')('alsoTalked', { topics: 'x' }), 'Você também falou de x; pergunte separadamente para eu detalhar cada um.');
});

test('every suggested question, in every language, is understood in that language', () => {
  const params: Record<string, Record<string, string>> = { q_blitzIn: { sit: '3rd and long' }, q_conceptsBeat: { what: 'COVER 3 SKY' }, q_trendsOf: { opponent: 'Georgia Tech' } };
  for (const loc of LOCALES) {
    const t = makeTranslate(loc);
    const keys = (Object.keys(COPILOT_MESSAGES[loc]) as MsgKey[]).filter((k) => k.startsWith('q_') && k !== 'q_thisStructure' && k !== 'q_results2');
    for (const k of keys) {
      const q = t(k, params[k] ?? {});
      const res = ask(q, loc);
      assert.notEqual(res.mascotMood, 'puzzled', `${loc}: "${q}" was not understood`);
    }
  }
});

test('English and Spanish questions land on their topics', () => {
  const cases: Array<[string, string]> = [
    ['What is the coverage on 3rd and long?', 'DOWN_DISTANCE'], ['¿Cuál es la cobertura en 3er down largo?', 'DOWN_DISTANCE'],
    ['Do they pass or run more?', 'RUN_PASS'], ['¿Pasan o corren más?', 'RUN_PASS'],
    ['How do they react against 11P?', 'PERSONNEL'], ['How successful were the plays?', 'RESULTS'], ['¿Cómo fue el éxito de las jugadas?', 'RESULTS'],
    ['Which pass concepts did they face?', 'CONCEPTS'], ['¿Qué conceptos de pase enfrentaron?', 'CONCEPTS'],
    ['Where are the biggest vulnerabilities?', 'VULNERABILITY'], ['¿Dónde están las mayores debilidades?', 'VULNERABILITY'],
    ['Do they usually send a blitz?', 'PRESSURE'], ['¿Cuál es la presión?', 'PRESSURE'],
    ['compare the games game by game', 'COMPARE'], ['compara los juegos', 'COMPARE']
  ];
  for (const [q, topic] of cases) assert.ok(detectTopics(normalizeText(q)).includes(topic as never), `${q} -> ${detectTopics(normalizeText(q)).join(',')}`);
  assert.equal(parseDownDistance(normalizeText('3rd and long'), 'en-US').label, '3rd and long');
  assert.equal(parseDownDistance(normalizeText('tercer down largo'), 'es-MX').label, '3er down largo');
  assert.equal(parseDownDistance(normalizeText('terceira descida longa'), 'pt-BR').title, '3ª Descida Longa');
});

test('answers come back in the interface language, with no Portuguese left in English', () => {
  const questions = ['What is the predominant coverage?', 'What is the coverage on 3rd and long?', 'Do they usually send a blitz?', 'How do they react against Trips (3x1)?',
    'Where are the biggest vulnerabilities?', 'Do they pass or run more?', 'What is the most used personnel?', 'How successful were the plays?', 'Which pass concepts did they face?',
    'What are the main tendencies observed?', 'compare the games', 'who wins the championship?'];
  const pt = /\b(Amostra|amostra|snaps validados|Escopo|descida|Cobertura|cobertura|Frente|frente|Contra|Eles|Qual|Quais|jogos?|auditado|Pressão|pressão)\b/;
  for (const q of questions) {
    const res = ask(q, 'en-US');
    const text = [res.answerText, ...res.tacticalBreakdown, ...res.suggestedQuestions, res.keyMetric?.metric ?? ''].join('\n');
    assert.doesNotMatch(text, pt, `English answer to "${q}" still has Portuguese:\n${text}`);
  }
  const es = ask('¿Cuál es la cobertura predominante?', 'es-MX');
  assert.match([es.answerText, ...es.tacticalBreakdown].join(' '), /Alcance|muestra|La cobertura primaria/);
  assert.doesNotMatch([es.answerText, ...es.tacticalBreakdown].join(' '), /\b(Amostra|Escopo|descida|jogos)\b/);
  assert.equal(ask('qual a cobertura predominante?', 'pt-BR').keyMetric?.metric, 'Cobertura Predominante');
});

test('scope words and follow-ups work in English and Spanish and the scope is reported in the language', () => {
  assert.equal(ask('coverage in the latest game', 'en-US').scope?.reason, 'most recent game');
  assert.equal(ask('cobertura en el último juego', 'es-MX').scope?.reason, 'juego más reciente');
  assert.equal(ask('coverage in all the games', 'en-US').scope?.reason, 'all film rooms');
  const fu = ask('and in the last game?', 'en-US', { previousQuestion: 'What is the coverage on 3rd down?' });
  assert.equal(fu.keyMetric?.metric, 'Coverage on 3rd down');
  const fues = ask('y en el último juego?', 'es-MX', { previousQuestion: '¿Cuál es la cobertura en 3er down?' });
  assert.equal(fues.keyMetric?.metric, 'Cobertura en 3er down');
});
