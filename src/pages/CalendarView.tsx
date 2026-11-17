import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Film, Pencil, Plus, Trash2 } from 'lucide-react';
import type { GameRecord } from '../../server/types/football';
import {
  outcomeOf, sortCalendar, summarizeCalendar, formatRecord,
  type CalendarGame, type CalendarLocation, type CalendarOutcome
} from '../../server/calendar/calendarGame';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { Badge, Button, Card, EmptyState, PageHeader, PageSkeleton } from '../components/ui';
import { buildMonthGrid, localToday, shiftMonth } from '../utils/calendarMonth';

interface Props {
  onOpenFilmRoom: (gameId: string) => void;
}

interface FormState {
  id: string | null;
  date: string;
  time: string;
  opponent: string;
  location: CalendarLocation;
  ourScore: string;
  theirScore: string;
  opponentRecord: string;
  opponentDefense: string;
  linkedGameId: string;
  notes: string;
}

const emptyForm = (date: string): FormState => ({
  id: null, date, time: '', opponent: '', location: 'Home', ourScore: '', theirScore: '',
  opponentRecord: '', opponentDefense: '', linkedGameId: '', notes: ''
});

const formFrom = (g: CalendarGame): FormState => ({
  id: g.calendarGameId, date: g.date, time: g.time ?? '', opponent: g.opponent, location: g.location,
  ourScore: g.ourScore == null ? '' : String(g.ourScore), theirScore: g.theirScore == null ? '' : String(g.theirScore),
  opponentRecord: g.opponentRecord ?? '', opponentDefense: g.opponentDefense ?? '',
  linkedGameId: g.linkedGameId ?? '', notes: g.notes ?? ''
});

const inputClass = 'mt-1 h-11 w-full rounded-2xl border border-white/15 bg-slate-950 px-3 text-sm text-white';

export const CalendarView: React.FC<Props> = ({ onOpenFilmRoom }) => {
  const { t, locale } = useLocale();
  const today = localToday();
  const [games, setGames] = useState<CalendarGame[]>([]);
  const [filmGames, setFilmGames] = useState<GameRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState(() => ({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) }));
  const [selected, setSelected] = useState(today);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const [calendar, film] = await Promise.all([api.getCalendar(), api.getGames()]);
      setGames(sortCalendar(calendar));
      setFilmGames(film);
      const next = summarizeCalendar(calendar, today).next;
      if (next) {
        setSelected(next.date);
        setView({ year: Number(next.date.slice(0, 4)), month: Number(next.date.slice(5, 7)) });
      }
    } catch {
      setError(t('Could not load the calendar.'));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  const cells = useMemo(() => buildMonthGrid(view.year, view.month, games), [view, games]);
  const summary = useMemo(() => summarizeCalendar(games, today), [games, today]);
  const monthText = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(view.year, view.month - 1, 1)));
  const monthLabel = monthText.charAt(0).toLocaleUpperCase(locale) + monthText.slice(1); // "novembro de 2026" -> "Novembro de 2026"
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 10, 1 + i))));
  const dayLabel = (date: string) => new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
  const locationLabel = (l: CalendarLocation) => (l === 'Home' ? t('Home') : l === 'Away' ? t('Away') : t('Neutral'));
  const versus = (g: CalendarGame) => `${g.location === 'Away' ? '@' : 'vs'} ${g.opponent}`;
  const outcomeText: Record<CalendarOutcome, string> = { WIN: t('Win'), LOSS: t('Loss'), TIE: t('Tie') };
  const dayGames = games.filter((g) => g.date === selected);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form) return;
    const hasOurs = form.ourScore.trim() !== '';
    const hasTheirs = form.theirScore.trim() !== '';
    if (hasOurs !== hasTheirs) { setError(t('Enter both scores or neither.')); return; }
    setSaving(true);
    setError('');
    try {
      const scores = hasOurs ? { ourScore: Number(form.ourScore), theirScore: Number(form.theirScore) } : { ourScore: null, theirScore: null };
      if (form.id) {
        await api.updateCalendarGame(form.id, {
          date: form.date, time: form.time || null, opponent: form.opponent, location: form.location, ...scores,
          opponentRecord: form.opponentRecord, opponentDefense: form.opponentDefense, linkedGameId: form.linkedGameId, notes: form.notes
        });
      } else {
        await api.createCalendarGame({
          date: form.date, ...(form.time ? { time: form.time } : {}), opponent: form.opponent, location: form.location,
          ...(hasOurs ? scores : {}),
          ...(form.opponentRecord ? { opponentRecord: form.opponentRecord } : {}),
          ...(form.opponentDefense ? { opponentDefense: form.opponentDefense } : {}),
          ...(form.linkedGameId ? { linkedGameId: form.linkedGameId } : {}),
          ...(form.notes ? { notes: form.notes } : {})
        });
      }
      const saved = form.date;
      setForm(null);
      setSelected(saved);
      setView({ year: Number(saved.slice(0, 4)), month: Number(saved.slice(5, 7)) });
      setGames(sortCalendar(await api.getCalendar()));
    } catch (reason: any) {
      setError(reason?.body?.error || t('Could not save the game.'));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (g: CalendarGame) => {
    if (!window.confirm(fill(t('Delete the game against {opponent} from the calendar?'), { opponent: g.opponent }))) return;
    try {
      await api.deleteCalendarGame(g.calendarGameId);
      setGames((prev) => prev.filter((x) => x.calendarGameId !== g.calendarGameId));
    } catch {
      setError(t('Could not delete the game.'));
    }
  };

  if (loading) return <PageSkeleton label={t('Loading the calendar…')} variant="cards" />;

  const field = (label: string, control: React.ReactNode) => <label className="block text-xs font-medium text-slate-400">{label}{control}</label>;

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={t('Calendar')}
          subtitle={t('Season games, scores and what we know about each opponent')}
          actions={
            <Button variant="primary" icon={<Plus className="h-4 w-4" />} onClick={() => { setError(''); setForm(emptyForm(selected)); }}>
              {t('Add game')}
            </Button>
          }
        />
        {error && <div role="alert" className="rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">{error}</div>}

        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button type="button" aria-label={t('Previous month')} onClick={() => setView((v) => shiftMonth(v.year, v.month, -1))}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-slate-300 hover:bg-white/10"><ChevronLeft className="h-4 w-4" /></button>
                <h2 className="min-w-44 text-center text-lg font-semibold text-white">{monthLabel}</h2>
                <button type="button" aria-label={t('Next month')} onClick={() => setView((v) => shiftMonth(v.year, v.month, 1))}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-slate-300 hover:bg-white/10"><ChevronRight className="h-4 w-4" /></button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-cyan-500" />{t('Win')}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-white" />{t('Loss')}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full border-2 border-slate-400" />{t('To play')}</span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {weekdays.map((d) => <span key={d} className="px-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{d}</span>)}
              {cells.map((cell) => {
                const g = cell.games[0];
                const played = g && typeof g.ourScore === 'number' && typeof g.theirScore === 'number';
                const outcome = played ? outcomeOf({ ourScore: g.ourScore as number, theirScore: g.theirScore as number }) : null;
                const tone = !g ? 'border-white/5 text-slate-300'
                  : !played ? 'border-2 border-dashed border-slate-500 bg-slate-900 text-slate-100'
                  : outcome === 'WIN' ? 'border-transparent bg-cyan-500 text-white'
                  : outcome === 'LOSS' ? 'border-transparent bg-white text-slate-950'
                  : 'border-transparent bg-slate-700 text-white';
                return (
                  <button
                    key={cell.date}
                    type="button"
                    aria-pressed={cell.date === selected}
                    aria-label={g ? `${dayLabel(cell.date)}: ${versus(g)}` : dayLabel(cell.date)}
                    onClick={() => setSelected(cell.date)}
                    className={`flex min-h-[84px] flex-col gap-1 rounded-2xl border p-2 text-left ${cell.inMonth ? '' : 'opacity-40'} ${tone} ${cell.date === selected ? 'ring-2 ring-white' : ''} ${cell.date === today ? 'outline outline-1 outline-offset-2 outline-slate-400' : ''}`}
                  >
                    <span className="text-xs font-semibold">{cell.day}</span>
                    {g && <span className="text-xs font-semibold leading-tight">{versus(g)}</span>}
                    {g && <span className="text-xs font-semibold">{played ? `${g.ourScore}–${g.theirScore}` : (g.time ?? t('To play'))}</span>}
                    {cell.games.length > 1 && <span className="text-[10px]">+{cell.games.length - 1}</span>}
                  </button>
                );
              })}
            </div>
            <p className="mt-4 text-sm text-slate-400">
              {fill(t('Season record: {record}'), { record: formatRecord(summary.record) })}
              {summary.streak && summary.streak.count > 1 && ` · ${outcomeText[summary.streak.outcome]} ×${summary.streak.count}`}
            </p>
          </Card>

          <div className="space-y-6 lg:col-span-2">
            <Card>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">{dayLabel(selected)}</h2>
              {dayGames.length === 0 ? (
                <EmptyState
                  title={t('No game on this day')}
                  action={<Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => { setError(''); setForm(emptyForm(selected)); }}>{t('Add a game on this day')}</Button>}
                />
              ) : (
                <ul className="space-y-4">
                  {dayGames.map((g) => {
                    const played = typeof g.ourScore === 'number' && typeof g.theirScore === 'number';
                    const outcome = played ? outcomeOf({ ourScore: g.ourScore as number, theirScore: g.theirScore as number }) : null;
                    const film = g.linkedGameId ? filmGames.find((x) => x.gameId === g.linkedGameId) : undefined;
                    return (
                      <li key={g.calendarGameId} className="space-y-4 rounded-3xl border border-white/10 bg-slate-950/40 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="truncate text-xl font-semibold text-white">{versus(g)}</h3>
                            <p className="text-sm text-slate-400">{locationLabel(g.location)}{g.time ? ` · ${g.time}` : ''}</p>
                          </div>
                          <Badge tone={outcome === 'WIN' ? 'success' : outcome === 'LOSS' ? 'danger' : 'neutral'}>{outcome ? outcomeText[outcome] : t('To play')}</Badge>
                        </div>
                        <div className="flex items-baseline gap-3">
                          <span className="text-4xl font-semibold tracking-tight text-white">{played ? `${g.ourScore}–${g.theirScore}` : '—'}</span>
                          <span className="text-sm text-slate-400">{played ? t('Final score') : t('Score after the game')}</span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div className="rounded-2xl border border-white/10 bg-slate-900 p-3"><div className="text-xs text-slate-400">{t('Opponent record')}</div><div className="mt-1 text-sm font-semibold text-white">{g.opponentRecord ?? '—'}</div></div>
                          <div className="rounded-2xl border border-white/10 bg-slate-900 p-3"><div className="text-xs text-slate-400">{t('Base defense')}</div><div className="mt-1 text-sm font-semibold text-white">{g.opponentDefense || '—'}</div></div>
                        </div>
                        {g.notes && <p className="rounded-2xl bg-slate-900 px-3 py-2 text-sm leading-relaxed text-slate-300"><span className="mb-1 block text-xs text-slate-400">{t('Coaching notes')}</span>{g.notes}</p>}
                        <div className="flex flex-wrap gap-2">
                          {film && <Button variant="primary" icon={<Film className="h-4 w-4" />} onClick={() => onOpenFilmRoom(film.gameId)}>{t('Open Film Room')}</Button>}
                          {!played && <Button variant="secondary" onClick={() => { setError(''); setForm(formFrom(g)); }}>{t('Add score')}</Button>}
                          <Button variant="ghost" icon={<Pencil className="h-4 w-4" />} onClick={() => { setError(''); setForm(formFrom(g)); }}>{t('Edit')}</Button>
                          <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => void remove(g)}>{t('Delete')}</Button>
                        </div>
                        {!film && <p className="text-xs text-slate-500">{t('No film linked to this game.')}</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>

            {form && (
              <Card>
                <form onSubmit={(e) => void save(e)} className="space-y-4">
                  <h2 className="text-base font-semibold text-white">{form.id ? t('Edit game') : t('Add game')}</h2>
                  <div className="grid grid-cols-2 gap-3">
                    {field(t('Date'), <input required type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} className={inputClass} />)}
                    {field(t('Time'), <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className={inputClass} />)}
                    {field(t('Opponent'), <input required maxLength={120} value={form.opponent} onChange={(e) => setForm({ ...form, opponent: e.target.value })} className={inputClass} />)}
                    {field(t('Location'), (
                      <select value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value as CalendarLocation })} className={inputClass}>
                        <option value="Home">{t('Home')}</option><option value="Away">{t('Away')}</option><option value="Neutral">{t('Neutral')}</option>
                      </select>
                    ))}
                    {field(t('Our score'), <input type="number" min={0} max={199} value={form.ourScore} onChange={(e) => setForm({ ...form, ourScore: e.target.value })} className={inputClass} />)}
                    {field(t('Their score'), <input type="number" min={0} max={199} value={form.theirScore} onChange={(e) => setForm({ ...form, theirScore: e.target.value })} className={inputClass} />)}
                    {field(t('Opponent record'), <input placeholder="5-3" value={form.opponentRecord} onChange={(e) => setForm({ ...form, opponentRecord: e.target.value })} className={inputClass} />)}
                    {field(t('Base defense'), <input maxLength={40} placeholder="4-2-5" value={form.opponentDefense} onChange={(e) => setForm({ ...form, opponentDefense: e.target.value })} className={inputClass} />)}
                  </div>
                  {field(t('Film linked'), (
                    <select value={form.linkedGameId} onChange={(e) => setForm({ ...form, linkedGameId: e.target.value })} className={inputClass}>
                      <option value="">{t('No film linked')}</option>
                      {filmGames.map((g) => <option key={g.gameId} value={g.gameId}>vs {g.opponent} · {g.season}</option>)}
                    </select>
                  ))}
                  {field(t('Coaching notes'), <textarea rows={3} maxLength={2000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="mt-1 w-full rounded-2xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white" />)}
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" variant="primary" disabled={saving || !form.opponent.trim()}>{saving ? t('Saving…') : t('Save game')}</Button>
                    <Button variant="ghost" onClick={() => setForm(null)}>{t('Cancel')}</Button>
                  </div>
                </form>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
