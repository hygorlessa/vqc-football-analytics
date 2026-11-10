import test from 'node:test';
import assert from 'node:assert/strict';
import { CopilotEngine } from '../server/analytics/copilotEngine';
import { detectTopics, editDistance, isFollowUp, normalizeText, parseGameScope } from '../server/analytics/copilotLanguage';
import { handleCopilotAsk } from '../server/analytics/copilotRequest';
import { SEED_SNAPS } from './fixtures/demoSeedData';
import { buildClassificationEvidenceMap, type GameRecord, type SnapMaster } from '../server/types/football';

const base = SEED_SNAPS.map((s) => ({
  ...s,
  auditVerified: true,
  classificationEvidence: s.classificationEvidence || buildClassificationEvidenceMap(s, 'FILM_TAGGER')
}));
// Two film rooms of Georgia Tech (W01 from the seed + a derived second game) and one of Ohio State (W02 from the seed).
const gtSeed = base.filter((s) => s.opponent === 'Georgia Tech');
const gt2 = [...gtSeed.filter((s) => s.down === 3 || s.downBucket === '3RD').slice(0, 5), ...gtSeed.filter((s) => s.down !== 3 && s.downBucket !== '3RD').slice(0, 3)].map((s) => ({ ...s, snapId: s.snapId + '-B', gameId: 'GAME-GT-02' }));
const allSnaps = [...base, ...gt2];
const game = (gameId: string, date: string, opponent = 'Georgia Tech') => ({ gameId, date, opponent }) as unknown as GameRecord;
const games = [game('GAME-2026-W01', '2026-09-05'), game('GAME-GT-02', '2026-09-12'), game('GAME-2026-W02', '2026-09-19', 'Ohio State')];
const ask = (q: string, opts: Parameters<typeof CopilotEngine.ask>[5] = { games }) => CopilotEngine.ask(q, 'Georgia Tech', allSnaps, [], [], opts);

test('topics are found despite typos, partial words and ordinals', () => {
  assert.deepEqual(detectTopics(normalizeText('cobertua em 3ª descida')), ['DOWN_DISTANCE', 'COVERAGE']);
  assert.deepEqual(detectTopics(normalizeText('eles mandam blits?')), ['PRESSURE']);
  assert.deepEqual(detectTopics(normalizeText('vulnerab')), ['VULNERABILITY']);
  assert.deepEqual(detectTopics(normalizeText('formac de trips')), ['FORMATION']);
  assert.deepEqual(detectTopics(normalizeText('compare os jogos')), ['COMPARE']);
  assert.deepEqual(detectTopics(normalizeText('quem ganha o campeonato?')), []);
  assert.equal(editDistance('blitz', 'blits'), 1);
});

test('a misspelled or fragmentary question still gets a grounded answer', () => {
  assert.equal(ask('cobertua 3a descida').keyMetric?.metric, 'Cobertura em 3ª Descida');
  assert.match(ask('blits').tacticalBreakdown.join(' '), /Rush Padrão/);
  assert.notEqual(ask('trips').mascotMood, 'puzzled');
});

test('a short follow-up inherits the topic of the previous question', () => {
  assert.equal(isFollowUp(normalizeText('e no último jogo?')), true);
  assert.equal(isFollowUp(normalizeText('quem ganha o campeonato hoje à noite em casa?')), false);
  const res = ask('e no último jogo?', { games, previousQuestion: 'qual a cobertura em 3ª descida?' });
  assert.equal(res.keyMetric?.metric, 'Cobertura em 3ª Descida');
  assert.equal(res.scope?.reason, 'jogo mais recente');
  // an unrelated short question does not borrow the old topic
  assert.equal(ask('e o campeonato?', { games, previousQuestion: 'qual a cobertura em 3ª descida?' }).mascotMood, 'puzzled');
});

test('film-room scope: all games by default, one game by wording or selection, and it is disclosed', () => {
  const all = ask('qual a cobertura predominante?');
  assert.ok(all.scope && all.scope.gameCount >= 2);
  assert.match(all.tacticalBreakdown.join(' '), /Escopo/);

  const last = ask('cobertura no último jogo');
  assert.equal(last.scope?.gameCount, 1);
  assert.deepEqual(last.scope?.labels, ['2026-09-12 vs Georgia Tech']);

  const picked = ask('qual a cobertura predominante?', { games, gameIds: ['GAME-2026-W01'] });
  assert.equal(picked.scope?.gameCount, 1);
  assert.ok(picked.supportingSnapIds.every((id) => allSnaps.find((s) => s.snapId === id)?.gameId === 'GAME-2026-W01'));
  // another opponent's game id from the UI is ignored, never read
  assert.equal(ask('cobertura', { games, gameIds: ['GAME-2026-W02'] }).scope?.reason, 'todos os film rooms');
});

test('scope parsing: last N, first, date and all', () => {
  const g = games.filter((x) => x.opponent === 'Georgia Tech');
  assert.deepEqual(parseGameScope(normalizeText('ultimos 2 jogos'), g).gameIds?.length, 2);
  assert.deepEqual(parseGameScope(normalizeText('primeiro jogo'), g).gameIds, ['GAME-2026-W01']);
  assert.deepEqual(parseGameScope(normalizeText('no jogo de 12/09'), g).gameIds, ['GAME-GT-02']);
  assert.equal(parseGameScope(normalizeText('em todos os jogos'), g).gameIds, null);
});

test('compare film rooms game by game with each sample size, and refuse with fewer than two', () => {
  const cmp = ask('compare os jogos');
  assert.match(cmp.answerText, /Comparativo/);
  assert.ok(cmp.tacticalBreakdown.filter((l) => /\(N=\d+\)/.test(l)).length >= 2);
  const one = ask('compare os jogos', { games, gameIds: ['GAME-2026-W01'] });
  assert.match(one.answerText, /pelo menos 2 jogos/);
});

test('no opponent given: inferred from the question or the only one; otherwise asks which', () => {
  const gtOnly = allSnaps.filter((s) => s.opponent === 'Georgia Tech');
  const only = CopilotEngine.ask('blitz?', '', gtOnly, [], [], { games });
  assert.match(only.answerText, /Georgia Tech/);
  const mixed: SnapMaster[] = allSnaps;
  const named = CopilotEngine.ask('blitz do ohio state', '', mixed, [], [], { games });
  assert.match(named.answerText, /Ohio State/);
  const unknown = CopilotEngine.ask('blitz?', '', mixed, [], [], { games });
  assert.equal(unknown.mascotMood, 'puzzled');
  assert.match(unknown.answerText, /Sobre qual adversário/);
});

test('the request handler passes games and validates gameIds', () => {
  const okRes = handleCopilotAsk({ question: 'cobertura', opponent: 'Georgia Tech', gameIds: ['GAME-2026-W01'] }, allSnaps, [], [], games);
  assert.equal(okRes.status, 200);
  assert.equal(handleCopilotAsk({ question: 'x', opponent: 'a', gameIds: 'W01' }, allSnaps, [], [], games).status, 400);
  assert.equal(handleCopilotAsk({ question: 'x', opponent: 'a', gameIds: [1] }, allSnaps, [], [], games).status, 400);
  assert.equal(handleCopilotAsk({ question: 'x', opponent: 'a', gameIds: new Array(101).fill('a') }, allSnaps, [], [], games).status, 400);
});

test('down and distance are honored: 2nd down, 3rd and long, and the classic 3rd-down question', () => {
  const second = ask('e a cobertura em 2ª descida?');
  assert.match(second.answerText, /2ª descida/);
  assert.doesNotMatch(second.answerText, /3ª descida/);
  const longThird = ask('qual a cobertura em 3ª descida longa?');
  assert.match(longThird.answerText + longThird.tacticalBreakdown.join(' '), /3ª descida longa/);
  const n = (r: ReturnType<typeof ask>) => Number((r.tacticalBreakdown.find((l) => /^Amostra de/.test(l)) || '').match(/: (\d+) snap/)?.[1]);
  assert.ok(n(longThird) <= n(ask('qual a cobertura em 3ª descida?')), 'long 3rd down is a subset of 3rd down');
  assert.match(ask('cobertura em 3ª descida curta').answerText, /3ª descida curta/);
  assert.equal(ask('cobertura em 3ª descida').keyMetric?.metric, 'Cobertura em 3ª Descida');
  assert.match(ask('o que fazem em descida longa?').answerText, /descidas longas/);
});

test('a coverage question inside a down-and-distance question does not trigger the also-mentioned note', () => {
  const res = ask('qual a cobertura em 3ª descida longa?');
  assert.doesNotMatch(res.tacticalBreakdown.join(' '), /Você também falou/);
  assert.match(ask('cobertura e blitz').tacticalBreakdown.join(' '), /Você também falou de pressão/);
});

test('weak-side style wording reaches the vulnerabilities topic', () => {
  assert.deepEqual(detectTopics(normalizeText('qual o lado mais fraco deles?')), ['VULNERABILITY']);
  assert.deepEqual(detectTopics(normalizeText('onde é o ponto fraco?')), ['VULNERABILITY']);
});
