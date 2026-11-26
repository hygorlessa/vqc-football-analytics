import { z } from 'zod';

/**
 * Team calendar: one entry per game on the schedule, typed in by the coaching staff. It is a schedule, not film:
 * `linkedGameId` optionally points at a film Game of the same owner so the scout can be opened from the calendar.
 * Every number here (scores, opponent record) is what the staff typed; nothing is computed from video.
 */
export type CalendarLocation = 'Home' | 'Away' | 'Neutral';

export interface CalendarGame {
  calendarGameId: string;
  ownerId: string;
  teamId?: string;
  /** YYYY-MM-DD, the day of the game where it is played (never a UTC instant). */
  date: string;
  /** HH:MM, 24h. */
  time?: string;
  opponent: string;
  location: CalendarLocation;
  ourScore?: number | null;
  theirScore?: number | null;
  /** Typed by the staff, e.g. "5-3". */
  opponentRecord?: string;
  opponentDefense?: string;
  notes?: string;
  linkedGameId?: string;
  createdAt: string;
  updatedAt: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (value: string): boolean => {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
};

const DateSchema = z.string().refine(validDate, 'Data inválida (use AAAA-MM-DD).');
const TimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido (use HH:MM).');
const ScoreSchema = z.number().int().min(0).max(199);

const fields = {
  teamId: z.string().min(1).max(128).optional(),
  date: DateSchema,
  time: TimeSchema.optional(),
  opponent: z.string().trim().min(1).max(120),
  location: z.enum(['Home', 'Away', 'Neutral']),
  ourScore: ScoreSchema.nullable().optional(),
  theirScore: ScoreSchema.nullable().optional(),
  opponentRecord: z.string().trim().regex(/^\d{1,2}-\d{1,2}(-\d{1,2})?$/, 'Recorde inválido (ex.: 5-3).').optional(),
  opponentDefense: z.string().trim().max(40).optional(),
  notes: z.string().max(2000).optional(),
  linkedGameId: z.string().min(1).max(128).optional()
};

/** A score is either complete (both sides) or absent: a half score would read as a game already played. */
export function scoresAreConsistent(g: { ourScore?: number | null; theirScore?: number | null }): boolean {
  const ours = g.ourScore ?? null;
  const theirs = g.theirScore ?? null;
  return (ours === null) === (theirs === null);
}

export const CreateCalendarGameInputSchema = z
  .object({ calendarGameId: z.string().min(1).max(128).optional(), ...fields })
  .strict()
  .refine(scoresAreConsistent, { message: 'Informe os dois placares ou nenhum.', path: ['theirScore'] });

export type CreateCalendarGameInput = z.input<typeof CreateCalendarGameInputSchema>;

export const UpdateCalendarGameInputSchema = z
  .object({
    teamId: fields.teamId,
    date: fields.date.optional(),
    time: fields.time.nullable(),
    opponent: fields.opponent.optional(),
    location: fields.location.optional(),
    ourScore: fields.ourScore,
    theirScore: fields.theirScore,
    opponentRecord: fields.opponentRecord.or(z.literal('')),
    opponentDefense: fields.opponentDefense,
    notes: fields.notes,
    linkedGameId: fields.linkedGameId.or(z.literal('')).optional()
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nada para atualizar.' });

export type UpdateCalendarGameInput = z.input<typeof UpdateCalendarGameInputSchema>;

/**
 * Applies an update to a stored game. `null` and '' clear an optional field; a null score clears BOTH scores
 * (a game is played with both or not at all). Returns null when the result would keep a half score.
 */
export function applyCalendarPatch(existing: CalendarGame, patch: UpdateCalendarGameInput, nowIso: string): CalendarGame | null {
  const draft: Record<string, unknown> = { ...existing, updatedAt: nowIso };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === '') delete draft[key];
    else if (value !== undefined) draft[key] = value;
  }
  const merged = draft as unknown as CalendarGame;
  if (patch.ourScore === null || patch.theirScore === null) {
    merged.ourScore = null;
    merged.theirScore = null;
  }
  return scoresAreConsistent(merged) ? merged : null;
}

const isPlayed = (g: CalendarGame): g is CalendarGame & { ourScore: number; theirScore: number } =>
  typeof g.ourScore === 'number' && typeof g.theirScore === 'number';

export type CalendarOutcome = 'WIN' | 'LOSS' | 'TIE';
export const outcomeOf = (g: { ourScore: number; theirScore: number }): CalendarOutcome =>
  g.ourScore > g.theirScore ? 'WIN' : g.ourScore < g.theirScore ? 'LOSS' : 'TIE';

export const sortCalendar = <T extends { date: string; time?: string }>(games: readonly T[]): T[] =>
  [...games].sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));

export interface CalendarSummary {
  record: { wins: number; losses: number; ties: number };
  last: CalendarGame | null;
  next: CalendarGame | null;
  /** Current run of the same result, ending at the last played game. */
  streak: { outcome: CalendarOutcome; count: number } | null;
}

/**
 * Record, last result and next game from the typed schedule. `today` is the coach's local day (YYYY-MM-DD):
 * the next game is the first one WITHOUT a score on or after today, so a game already played never shows as upcoming.
 */
export function summarizeCalendar(games: readonly CalendarGame[], today: string): CalendarSummary {
  const ordered = sortCalendar(games);
  const played = ordered.filter(isPlayed);
  const record = { wins: 0, losses: 0, ties: 0 };
  for (const g of played) {
    const o = outcomeOf(g);
    if (o === 'WIN') record.wins++;
    else if (o === 'LOSS') record.losses++;
    else record.ties++;
  }
  let streak: CalendarSummary['streak'] = null;
  for (let i = played.length - 1; i >= 0; i--) {
    const o = outcomeOf(played[i]);
    if (!streak) streak = { outcome: o, count: 1 };
    else if (streak.outcome === o) streak.count++;
    else break;
  }
  return {
    record,
    last: played.length ? played[played.length - 1] : null,
    next: ordered.find((g) => !isPlayed(g) && g.date >= today) ?? null,
    streak
  };
}

/** Whole days from `from` to `to` (both YYYY-MM-DD), negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  const a = from.split('-').map(Number);
  const b = to.split('-').map(Number);
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86_400_000);
}

export const formatRecord = (r: CalendarSummary['record']): string =>
  r.ties > 0 ? `${r.wins}–${r.losses}–${r.ties}` : `${r.wins}–${r.losses}`;
