import type { GameRecord, TendencyRecord } from '../../server/types/football';
import { daysBetween, summarizeCalendar, type CalendarGame, type CalendarSummary } from '../../server/calendar/calendarGame';

export interface HomeSummary {
  calendar: CalendarSummary;
  /** Days from today to the next game (0 = today); null with no upcoming game. */
  daysToNext: number | null;
  /** The film game that holds the next opponent: the one linked on the calendar, else the same opponent name. */
  nextFilm: GameRecord | null;
  nextTendency: TendencyRecord | null;
  qcPending: number;
  contested: number;
}

const same = (a: string | undefined, b: string | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase() && Boolean((a ?? '').trim());

/**
 * What the home page shows, from records the staff and the pipeline already produced. Nothing is estimated: a number
 * with no source (no linked film, no strong tendency, no score) stays null and the page says so.
 */
export function buildHomeSummary(input: {
  calendar: readonly CalendarGame[];
  filmGames: readonly GameRecord[];
  tendencies: readonly TendencyRecord[];
  today: string;
}): HomeSummary {
  const calendar = summarizeCalendar(input.calendar, input.today);
  const next = calendar.next;
  const nextFilm = next
    ? (next.linkedGameId ? input.filmGames.find((g) => g.gameId === next.linkedGameId) : undefined)
      ?? input.filmGames.find((g) => same(g.opponent, next.opponent)) ?? null
    : null;
  const nextTendency = next
    ? [...input.tendencies]
        .filter((x) => x.strength === 'STRONG TENDENCY' && same(x.opponent, next.opponent))
        .sort((a, b) => b.score - a.score)[0] ?? null
    : null;
  return {
    calendar,
    daysToNext: next ? daysBetween(input.today, next.date) : null,
    nextFilm,
    nextTendency,
    qcPending: input.filmGames.reduce((n, g) => n + (g.pendingQCSnaps || 0), 0),
    contested: input.filmGames.reduce((n, g) => n + (g.contestedSnaps || 0), 0)
  };
}

/** Up to two letters for the team badge shown when there is no logo. */
export function teamInitials(name: string | undefined): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'VQ';
  const letters = words.length === 1 ? Array.from(words[0]).slice(0, 2) : [Array.from(words[0])[0], Array.from(words[1])[0]];
  return letters.join('').toLocaleUpperCase();
}
