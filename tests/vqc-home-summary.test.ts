import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHomeSummary, teamInitials } from '../src/utils/homeSummary';
import type { GameRecord, TendencyRecord } from '../server/types/football';
import type { CalendarGame } from '../server/calendar/calendarGame';

const cal = (date: string, opponent: string, extra: Partial<CalendarGame> = {}): CalendarGame => ({
  calendarGameId: 'c' + date, ownerId: 'u', date, opponent, location: 'Home', createdAt: '', updatedAt: '', ...extra
});
const film = (gameId: string, opponent: string, extra: Partial<GameRecord> = {}) =>
  ({ gameId, opponent, season: '2026', date: '', location: 'Away', targetTeam: opponent, targetUnit: 'DEFENSE', totalClips: 0, totalSnaps: 10, validatedSnaps: 4, pendingQCSnaps: 2, ...extra }) as GameRecord;
const tendency = (id: string, opponent: string, score: number, strength = 'STRONG TENDENCY') =>
  ({ tendencyId: id, opponent, score, strength, scoutStatement: id }) as unknown as TendencyRecord;

test('the next opponent is matched to film by the calendar link first, then by name', () => {
  const calendar = [cal('2026-11-22', 'Broncos', { linkedGameId: 'G2' })];
  const filmGames = [film('G1', 'Broncos'), film('G2', 'Anything')];
  assert.equal(buildHomeSummary({ calendar, filmGames, tendencies: [], today: '2026-11-16' }).nextFilm?.gameId, 'G2');
  const byName = buildHomeSummary({ calendar: [cal('2026-11-22', ' broncos ')], filmGames, tendencies: [], today: '2026-11-16' });
  assert.equal(byName.nextFilm?.gameId, 'G1');
  assert.equal(buildHomeSummary({ calendar: [cal('2026-11-22', 'Falcons')], filmGames, tendencies: [], today: '2026-11-16' }).nextFilm, null);
});

test('a dangling link falls back to the name, and nothing is invented when there is no source', () => {
  const s = buildHomeSummary({ calendar: [cal('2026-11-22', 'Broncos', { linkedGameId: 'DELETED' })], filmGames: [film('G1', 'Broncos')], tendencies: [], today: '2026-11-16' });
  assert.equal(s.nextFilm?.gameId, 'G1');
  const none = buildHomeSummary({ calendar: [], filmGames: [], tendencies: [], today: '2026-11-16' });
  assert.deepEqual([none.nextFilm, none.nextTendency, none.daysToNext, none.qcPending, none.contested], [null, null, null, 0, 0]);
  assert.equal(none.calendar.last, null);
});

test('only a strong tendency against the next opponent is highlighted, the strongest first', () => {
  const calendar = [cal('2026-11-22', 'Broncos')];
  const s = buildHomeSummary({
    calendar, filmGames: [], today: '2026-11-16',
    tendencies: [tendency('weak', 'Broncos', 99, 'CANDIDATE'), tendency('other-team', 'Tigers', 90), tendency('a', 'Broncos', 40), tendency('b', 'broncos', 70)]
  });
  assert.equal(s.nextTendency?.tendencyId, 'b');
});

test('days to the next game, queue totals across film games', () => {
  const s = buildHomeSummary({
    calendar: [cal('2026-11-22', 'Broncos'), cal('2026-11-16', 'Today FC')], today: '2026-11-16',
    filmGames: [film('A', 'x', { pendingQCSnaps: 5, contestedSnaps: 1 }), film('B', 'y', { pendingQCSnaps: 6, contestedSnaps: 3 })], tendencies: []
  });
  assert.equal(s.calendar.next?.opponent, 'Today FC');
  assert.equal(s.daysToNext, 0);
  assert.equal(s.qcPending, 11);
  assert.equal(s.contested, 4);
});

test('team badge letters', () => {
  assert.equal(teamInitials('Lobos do Norte'), 'LD');
  assert.equal(teamInitials('Águias'), 'ÁG');
  assert.equal(teamInitials('  X  '), 'X');
  assert.equal(teamInitials(''), 'VQ');
  assert.equal(teamInitials(undefined), 'VQ');
  assert.equal(teamInitials('Tigers United FC'), 'TU');
});
