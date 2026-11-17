import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCalendarPatch, CreateCalendarGameInputSchema, UpdateCalendarGameInputSchema, daysBetween, formatRecord, outcomeOf, sortCalendar,
  summarizeCalendar, type CalendarGame
} from '../server/calendar/calendarGame';

const game = (date: string, extra: Partial<CalendarGame> = {}): CalendarGame => ({
  calendarGameId: 'CAL-' + date, ownerId: 'u1', date, opponent: 'X', location: 'Home',
  createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z', ...extra
});
const base = { date: '2026-11-22', opponent: 'Broncos', location: 'Away' as const };

test('a new game needs a real date, an opponent and a location, and nothing the server owns', () => {
  assert.ok(CreateCalendarGameInputSchema.safeParse(base).success);
  for (const bad of [
    { ...base, date: '2026-02-30' }, { ...base, date: '22/11/2026' }, { ...base, opponent: '   ' },
    { ...base, location: 'Mars' }, { ...base, time: '25:00' }, { ...base, time: '9:00' },
    { ...base, ownerId: 'someone-else' }, { ...base, opponentRecord: 'five-three' }, { ...base, ourScore: -1, theirScore: 3 },
    { ...base, ourScore: 3.5, theirScore: 3 }, { ...base, ourScore: 1000, theirScore: 3 }
  ]) assert.equal(CreateCalendarGameInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  assert.ok(CreateCalendarGameInputSchema.safeParse({ ...base, time: '15:00', opponentRecord: '5-3', ourScore: 0, theirScore: 0 }).success);
});

test('a half score is refused: a game is either played with both scores or not played', () => {
  assert.equal(CreateCalendarGameInputSchema.safeParse({ ...base, ourScore: 28 }).success, false);
  assert.equal(CreateCalendarGameInputSchema.safeParse({ ...base, theirScore: 10 }).success, false);
  assert.equal(CreateCalendarGameInputSchema.safeParse({ ...base, ourScore: 28, theirScore: null }).success, false);
  assert.ok(CreateCalendarGameInputSchema.safeParse({ ...base, ourScore: null, theirScore: null }).success);
});

test('an update may clear fields but cannot be empty or inject server fields', () => {
  assert.ok(UpdateCalendarGameInputSchema.safeParse({ ourScore: null, theirScore: null }).success);
  assert.ok(UpdateCalendarGameInputSchema.safeParse({ time: null, linkedGameId: '' }).success);
  for (const bad of [{}, { ownerId: 'x' }, { createdAt: 'x' }, { date: 'nope' }]) {
    assert.equal(UpdateCalendarGameInputSchema.safeParse(bad).success, false, JSON.stringify(bad));
  }
});

test('applying an update: fields change, empty values clear, scores move as a pair, owner and creation stay', () => {
  const stored = game('2026-11-22', { time: '15:00', opponentRecord: '5-3', linkedGameId: 'GAME-1', notes: 'old' });
  const at = '2026-11-23T10:00:00.000Z';
  const played = applyCalendarPatch(stored, { ourScore: 28, theirScore: 10, notes: 'won' }, at)!;
  assert.equal(played.ourScore, 28);
  assert.equal(played.theirScore, 10);
  assert.equal(played.notes, 'won');
  assert.equal(played.updatedAt, at);
  assert.equal(played.ownerId, 'u1');
  assert.equal(played.createdAt, stored.createdAt);
  assert.equal(played.time, '15:00', 'untouched fields stay');
  const cleared = applyCalendarPatch(played, { time: null, opponentRecord: '', linkedGameId: '' }, at)!;
  assert.equal('time' in cleared, false);
  assert.equal('opponentRecord' in cleared, false);
  assert.equal('linkedGameId' in cleared, false);
  // one null score erases the whole result, even if the other side came in the same request
  const unplayed = applyCalendarPatch(played, { ourScore: null }, at)!;
  assert.equal(unplayed.ourScore, null);
  assert.equal(unplayed.theirScore, null);
  // one score alone, on a game with no result, is refused
  assert.equal(applyCalendarPatch(stored, { ourScore: 7 }, at), null);
  // the stored record is not mutated
  assert.equal(stored.notes, 'old');
  assert.equal(summarizeCalendar([unplayed], '2026-11-16').record.wins, 0);
});

test('record, last result, next game and streak come only from games with both scores', () => {
  const games = [
    game('2026-11-01', { ourScore: 31, theirScore: 17 }),
    game('2026-11-08', { ourScore: 14, theirScore: 21 }),
    game('2026-11-15', { ourScore: 28, theirScore: 10 }),
    game('2026-11-22'),
    game('2026-11-29')
  ];
  const s = summarizeCalendar(games, '2026-11-16');
  assert.deepEqual(s.record, { wins: 2, losses: 1, ties: 0 });
  assert.equal(formatRecord(s.record), '2–1');
  assert.equal(s.last?.date, '2026-11-15');
  assert.equal(s.next?.date, '2026-11-22');
  assert.deepEqual(s.streak, { outcome: 'WIN', count: 1 });
  assert.equal(daysBetween('2026-11-16', '2026-11-22'), 6);
});

test('edges: nothing played, game today, a past game with no score, ties, unsorted input', () => {
  assert.deepEqual(summarizeCalendar([], '2026-11-16'), { record: { wins: 0, losses: 0, ties: 0 }, last: null, next: null, streak: null });
  assert.equal(summarizeCalendar([game('2026-11-16')], '2026-11-16').next?.date, '2026-11-16');
  // A date that passed without a score is neither a result nor upcoming: the coach still has to type the score.
  const missing = summarizeCalendar([game('2026-11-01')], '2026-11-16');
  assert.equal(missing.next, null);
  assert.equal(missing.last, null);
  const tie = summarizeCalendar([game('2026-11-01', { ourScore: 7, theirScore: 7 })], '2026-11-16');
  assert.equal(formatRecord(tie.record), '0–0–1');
  assert.equal(outcomeOf({ ourScore: 7, theirScore: 7 }), 'TIE');
  const shuffled = summarizeCalendar([game('2026-11-15', { ourScore: 1, theirScore: 0 }), game('2026-11-01', { ourScore: 0, theirScore: 1 })], '2026-11-16');
  assert.equal(shuffled.last?.date, '2026-11-15');
  assert.deepEqual(shuffled.streak, { outcome: 'WIN', count: 1 });
  assert.deepEqual(sortCalendar([{ date: '2026-11-02', time: '19:00' }, { date: '2026-11-02', time: '09:00' }, { date: '2026-11-01' }]).map((g) => g.time ?? '-'), ['-', '09:00', '19:00']);
});
