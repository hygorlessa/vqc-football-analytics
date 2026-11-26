import type { CalendarGame } from '../../server/calendar/calendarGame';

export interface MonthCell {
  /** YYYY-MM-DD */
  date: string;
  day: number;
  inMonth: boolean;
  games: CalendarGame[];
}

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** The coach's local day as YYYY-MM-DD (not the UTC day, which is tomorrow in the evening west of UTC). */
export const localToday = (now: Date = new Date()): string => isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());

/** Weeks start on Sunday. `month` is 1-12. Always whole weeks, so the grid has 28 to 42 cells. */
export function buildMonthGrid(year: number, month: number, games: readonly CalendarGame[]): MonthCell[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lead = first.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  const byDate = new Map<string, CalendarGame[]>();
  for (const g of games) byDate.set(g.date, [...(byDate.get(g.date) ?? []), g]);
  const cells: MonthCell[] = [];
  for (let i = 0; i < total; i++) {
    const d = new Date(Date.UTC(year, month - 1, 1 - lead + i));
    const date = isoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    cells.push({ date, day: d.getUTCDate(), inMonth: d.getUTCMonth() === month - 1, games: byDate.get(date) ?? [] });
  }
  return cells;
}

export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12 + 12) % 12 + 1 };
}
