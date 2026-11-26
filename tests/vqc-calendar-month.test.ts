import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthGrid, isoDate, localToday, shiftMonth } from '../src/utils/calendarMonth';
import type { CalendarGame } from '../server/calendar/calendarGame';

const g = (date: string): CalendarGame => ({
  calendarGameId: 'c' + date, ownerId: 'u', date, opponent: 'X', location: 'Home', createdAt: '', updatedAt: ''
});

test('November 2026 starts on a Sunday and fills five whole weeks', () => {
  const cells = buildMonthGrid(2026, 11, [g('2026-11-22'), g('2026-11-22'), g('2026-12-02')]);
  assert.equal(cells.length, 35);
  assert.equal(cells[0].date, '2026-11-01');
  assert.equal(cells[0].inMonth, true);
  assert.equal(cells.filter((c) => c.inMonth).length, 30);
  assert.equal(cells[34].date, '2026-12-05');
  assert.equal(cells.find((c) => c.date === '2026-11-22')!.games.length, 2);
  // a game in the next month shows in its own cell of the grid, marked as outside the month
  assert.equal(cells.find((c) => c.date === '2026-12-02')!.inMonth, false);
  assert.equal(cells.find((c) => c.date === '2026-12-02')!.games.length, 1);
});

test('months that start mid-week lead with the previous month, and February can need only four weeks', () => {
  const dec = buildMonthGrid(2026, 12, []);
  assert.equal(dec[0].date, '2026-11-29');
  assert.equal(dec[0].inMonth, false);
  assert.equal(buildMonthGrid(2026, 2, []).length, 28); // 1 Feb 2026 is a Sunday and the month has 28 days
  assert.equal(buildMonthGrid(2024, 2, []).length, 35); // leap year, starts on a Thursday
});

test('moving between months wraps the year in both directions', () => {
  assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2026, month: 12 });
  assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth(2026, 1, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftMonth(2026, 3, -14), { year: 2025, month: 1 });
});

test('today is the local calendar day, zero padded', () => {
  assert.equal(isoDate(2026, 3, 5), '2026-03-05');
  assert.equal(localToday(new Date(2026, 10, 16, 22, 30)), '2026-11-16'); // 22:30 local never rolls over to the 17th
});
