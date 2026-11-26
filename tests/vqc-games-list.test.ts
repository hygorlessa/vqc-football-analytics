import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { translate } from '../shared/i18n';
import { filterGames, formatGameDate, sortGames } from '../src/utils/gameList';

const g = (gameId: string, opponent: string, date: string, extra: Record<string, string> = {}) =>
  ({ gameId, opponent, season: '2026', date, location: 'Away', ...extra });

const games = [
  g('a', 'Wildcats', '2026-10-03'),
  g('b', 'Wildcats', '2026-10-10', { notes: 'Rain game' }),
  g('c', 'Águias', ''),
  g('d', 'Tigers', 'not a date', { location: 'Home' })
];

test('the date is shown only when the record has a valid one, in the coach language', () => {
  assert.match(formatGameDate('2026-10-10', 'en-US'), /Oct/);
  assert.match(formatGameDate('2026-10-10', 'pt-BR'), /out/i);
  assert.equal(formatGameDate('', 'en-US'), '');
  assert.equal(formatGameDate('not a date', 'en-US'), '');
  assert.equal(formatGameDate(undefined, 'en-US'), '');
});

test('a date-only game date shows the same day west of UTC; a full timestamp keeps the local day', () => {
  const saved = process.env.TZ;
  process.env.TZ = 'America/Sao_Paulo';
  try {
    assert.match(formatGameDate('2026-11-16', 'pt-BR'), /^16/);
    assert.match(formatGameDate('2026-11-16T22:00:00-03:00', 'pt-BR'), /^16/);
  } finally {
    if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved;
  }
});

test('search needs every word, ignores case and accents, and looks at opponent, place, season, date and notes', () => {
  assert.deepEqual(filterGames(games, 'aguias').map((x) => x.gameId), ['c']);
  assert.deepEqual(filterGames(games, 'WILDCATS rain').map((x) => x.gameId), ['b']);
  assert.deepEqual(filterGames(games, 'home').map((x) => x.gameId), ['d']);
  assert.deepEqual(filterGames(games, '2026-10-03').map((x) => x.gameId), ['a']);
  assert.equal(filterGames(games, 'nobody').length, 0);
  assert.equal(filterGames(games, '   ').length, 4);
});

test('ordering: newest first with undated games last, A to Z, and attention first', () => {
  assert.deepEqual(sortGames(games, 'recent').map((x) => x.gameId), ['b', 'a', 'c', 'd']);
  assert.deepEqual(sortGames(games, 'opponent').map((x) => x.gameId), ['c', 'd', 'b', 'a']);
  const score = (x: { gameId: string }) => (x.gameId === 'a' ? 2 : x.gameId === 'd' ? 1 : 0);
  assert.deepEqual(sortGames(games, 'attention', score).map((x) => x.gameId), ['a', 'd', 'b', 'c']);
  assert.deepEqual(games.map((x) => x.gameId), ['a', 'b', 'c', 'd'], 'the input list is not reordered in place');
});

test('the games screen wires search, order and the date, shows no rows of zeros for an empty game, and has one primary button', () => {
  const src = fs.readFileSync('src/pages/Games.tsx', 'utf8');
  assert.match(src, /const visibleGames = sortGames\(filterGames\(games, query\), sortKey, gameAttention\)/);
  assert.match(src, /\{visibleGames\.map\(\(g\) => \{/);
  assert.match(src, /games\.length > 1 && \(/);
  assert.match(src, /formatGameDate\(g\.date, locale\) \|\| g\.season/);
  assert.doesNotMatch(src, /date: new Date\(\)\.toISOString\(\)/, 'a new game takes the local day, not the UTC day');
  assert.match(src, /g\.totalSnaps === 0 && g\.totalClips === 0 \? \(/);
  assert.match(src, /variant="primary" icon=\{<FolderPlus/); // the page's New game stays the one primary
  assert.doesNotMatch(src, /variant="primary" icon=\{<Play/);
  for (const k of ['Search games', 'Sort games', 'Most recent first', 'Needs attention first', '{shown} of {total} games', 'No games match your search', 'No plays yet. Add clips to start.']) {
    assert.notEqual(translate('pt-BR', k), k, k + ' pt');
    assert.notEqual(translate('es-MX', k), k, k + ' es');
  }
});
