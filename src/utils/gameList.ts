/** Searching and ordering the list of games. Pure, so the rules can be tested without the screen. */

export type GameSortKey = 'recent' | 'opponent' | 'attention';

export interface ListedGame {
  gameId: string;
  opponent: string;
  season: string;
  date: string;
  location: string;
  notes?: string;
}

const timeOf = (date: string): number | null => {
  const t = Date.parse(date);
  return Number.isFinite(t) ? t : null;
};

/** The game date in the coach's language, or '' when the record has no valid date (nothing is invented). */
export function formatGameDate(date: string | undefined, locale: string): string {
  if (!date || timeOf(date) === null) return '';
  try {
    // A date-only string is parsed as UTC midnight: format it in UTC too, or it shows the day before west of UTC.
    const timeZone = /^\d{4}-\d{2}-\d{2}$/.test(date) ? 'UTC' : undefined;
    return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short', year: 'numeric', timeZone }).format(new Date(date));
  } catch {
    return '';
  }
}

const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Every word typed must appear in the opponent, season, place, date or notes (accents and case ignored). */
export function filterGames<T extends ListedGame>(games: readonly T[], query: string): T[] {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...games];
  return games.filter((g) => {
    const haystack = normalize([g.opponent, g.season, g.location, g.date, g.notes ?? ''].join(' '));
    return words.every((w) => haystack.includes(w));
  });
}

/**
 * recent: newest date first, games without a valid date last.
 * opponent: A to Z.
 * attention: games that need work first (higher score), then newest.
 */
export function sortGames<T extends ListedGame>(games: readonly T[], key: GameSortKey, attention: (g: T) => number = () => 0): T[] {
  const byRecent = (a: T, b: T) => {
    const ta = timeOf(a.date);
    const tb = timeOf(b.date);
    if (ta !== null && tb !== null && ta !== tb) return tb - ta;
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    return a.opponent.localeCompare(b.opponent);
  };
  const copy = [...games];
  if (key === 'opponent') return copy.sort((a, b) => a.opponent.localeCompare(b.opponent) || byRecent(a, b));
  if (key === 'attention') return copy.sort((a, b) => attention(b) - attention(a) || byRecent(a, b));
  return copy.sort(byRecent);
}
