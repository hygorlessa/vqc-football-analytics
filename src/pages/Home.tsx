import React, { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Film, ListChecks, Sparkles, Upload } from 'lucide-react';
import type { GameRecord, TendencyRecord } from '../../server/types/football';
import { formatRecord, outcomeOf, type CalendarGame, type CalendarOutcome } from '../../server/calendar/calendarGame';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { useTheme } from '../theme/ThemeContext';
import { useTeamContext } from '../teams/TeamContext';
import { fill } from '../../shared/i18n';
import { Button, PageSkeleton, ProgressBar } from '../components/ui';
import { buildHomeSummary, teamInitials } from '../utils/homeSummary';
import { localToday } from '../utils/calendarMonth';

interface Props {
  onNavigateToTab: (tab: any) => void;
  onOpenFilmRoom: (gameId: string) => void;
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
const HERO_TEXT = '#ffffff'; // fixed on purpose: the hero is always a dark team-colored band, in both themes
const HERO_LINE = 'rgba(255,255,255,0.4)';

export const Home: React.FC<Props> = ({ onNavigateToTab, onOpenFilmRoom }) => {
  const { t, locale } = useLocale();
  const { inverseClass } = useTheme();
  const { activeTeam } = useTeamContext();
  const today = localToday();
  const [calendar, setCalendar] = useState<CalendarGame[]>([]);
  const [filmGames, setFilmGames] = useState<GameRecord[]>([]);
  const [tendencies, setTendencies] = useState<TendencyRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const [c, g, tr] = await Promise.all([api.getCalendar(), api.getGames(), api.getTendencies()]);
        setCalendar(c);
        setFilmGames(g);
        setTendencies(tr);
      } catch (err) {
        console.error('Failed to load the start page:', err);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const summary = useMemo(() => buildHomeSummary({ calendar, filmGames, tendencies, today }), [calendar, filmGames, tendencies, today]);

  if (loading) return <PageSkeleton label={t('Loading your start page…')} variant="detail" />;

  const { last, next, streak, record } = summary.calendar;
  const upcoming = calendar.filter((g) => typeof g.ourScore !== 'number' && g.date >= today).slice(0, 3);
  const dateOf = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
  const versus = (g: CalendarGame) => `${g.location === 'Away' ? '@' : 'vs'} ${g.opponent}`;
  const outcomeText: Record<CalendarOutcome, string> = { WIN: t('Win'), LOSS: t('Loss'), TIE: t('Tie') };
  const when = summary.daysToNext === null ? '' : summary.daysToNext === 0 ? t('today') : summary.daysToNext === 1 ? t('tomorrow') : fill(t('in {n} days'), { n: summary.daysToNext });
  const filmValidated = summary.nextFilm ? pct(summary.nextFilm.validatedSnaps, summary.nextFilm.totalSnaps) : 0;
  const openFilm = () => {
    const target = summary.nextFilm ?? filmGames[0];
    if (target) onOpenFilmRoom(target.gameId); else onNavigateToTab('games');
  };
  const logo = activeTeam?.logoDataUrl;
  const card = `${inverseClass} flex min-w-0 flex-col gap-2 rounded-3xl bg-slate-900 p-5 shadow-xl shadow-black/30`;
  const cardLabel = 'text-xs font-semibold uppercase tracking-wider text-slate-400';
  const cardBig = 'text-4xl font-bold leading-none tracking-tight text-white';

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <section
        className="relative overflow-hidden px-4 pb-28 pt-10 sm:px-8"
        style={{ background: 'linear-gradient(135deg, color-mix(in srgb, var(--team-primary, #22d3ee) 55%, #0a0a0a) 0%, color-mix(in srgb, var(--team-primary, #22d3ee) 22%, #0a0a0a) 60%, #0a0a0a 100%)', color: HERO_TEXT }}
      >
        {logo && <img src={logo} alt="" aria-hidden="true" className="pointer-events-none absolute -right-16 -top-10 h-[420px] w-[420px] object-contain opacity-[0.08]" />}
        <div className="relative mx-auto flex w-full max-w-7xl flex-wrap items-center gap-8">
          <div className="flex min-w-0 flex-1 basis-96 flex-col gap-4">
            <span className="text-xs font-semibold uppercase tracking-[0.16em]" style={{ color: 'rgba(255,255,255,0.85)' }}>
              {fill(t('Season {season}'), { season: activeTeam?.season ?? '' })}
            </span>
            <h1 className="break-words text-5xl font-extrabold uppercase leading-[0.95] tracking-tight sm:text-7xl">{activeTeam?.name ?? 'VQC'}</h1>
            <div className="flex flex-wrap gap-2 text-sm">
              {(record.wins + record.losses + record.ties > 0) && <span className="rounded-full border px-4 py-1.5" style={{ borderColor: HERO_LINE }}>{fill(t('Season record: {record}'), { record: formatRecord(record) })}</span>}
              {summary.qcPending > 0 && <span className="rounded-full border px-4 py-1.5" style={{ borderColor: HERO_LINE }}>{fill(t('{n} plays waiting for QC review'), { n: summary.qcPending })}</span>}
              {next && <span className="rounded-full border px-4 py-1.5" style={{ borderColor: HERO_LINE }}>{fill(t('Next game {when}'), { when })}</span>}
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <Button variant="primary" className="border" style={{ borderColor: HERO_LINE }} icon={<Upload className="h-4 w-4" />} onClick={() => onNavigateToTab('games')}>{t('Upload film')}</Button>
              <button type="button" onClick={openFilm} className="inline-flex min-h-11 items-center gap-2 rounded-full border px-5 text-sm font-medium" style={{ borderColor: HERO_LINE, background: 'rgba(255,255,255,0.08)', color: HERO_TEXT }}>
                <Film className="h-4 w-4" aria-hidden="true" />{t('Open Film Room')}
              </button>
              <button type="button" onClick={() => onNavigateToTab('game-plan')} className="inline-flex min-h-11 items-center gap-2 rounded-full border px-5 text-sm font-medium" style={{ borderColor: HERO_LINE, background: 'rgba(255,255,255,0.08)', color: HERO_TEXT }}>
                <Sparkles className="h-4 w-4" aria-hidden="true" />{t('Open Game Plan Board')}
              </button>
            </div>
          </div>
          <div className="flex shrink-0 items-center justify-center">
            <div className="flex h-44 w-44 items-center justify-center rounded-full border sm:h-56 sm:w-56" style={{ borderColor: HERO_LINE, background: logo ? 'rgba(255,255,255,0.1)' : undefined }}>
              {logo
                ? <img src={logo} alt={fill(t('{team} logo'), { team: activeTeam?.name ?? '' })} className="h-28 w-28 object-contain sm:h-36 sm:w-36" />
                : <span className="flex h-full w-full items-center justify-center rounded-full bg-cyan-500 text-6xl font-extrabold sm:text-7xl" aria-label={activeTeam?.name}>{teamInitials(activeTeam?.name)}</span>}
            </div>
          </div>
        </div>
      </section>

      <div className="relative z-10 mx-auto -mt-20 w-full max-w-7xl space-y-6 px-4 pb-10 sm:px-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <div className={card}>
            <span className={cardLabel}>{t('Last result')}</span>
            {last ? (
              <>
                <div className="flex items-baseline gap-2"><span className={cardBig}>{last.ourScore}–{last.theirScore}</span><span className="rounded-full bg-cyan-500 px-2.5 py-0.5 text-xs font-semibold text-white">{outcomeText[outcomeOf({ ourScore: last.ourScore as number, theirScore: last.theirScore as number })]}</span></div>
                <span className="text-sm text-slate-300">{versus(last)} · {dateOf(last.date, { day: '2-digit', month: 'short' })}</span>
              </>
            ) : (<><span className="text-2xl font-semibold text-white">—</span><span className="text-sm text-slate-400">{t('No result yet. Add scores on the calendar.')}</span></>)}
          </div>
          <div className={card}>
            <span className={cardLabel}>{t('Next game')}</span>
            {next ? (
              <>
                <span className="truncate text-3xl font-bold leading-none tracking-tight text-white">{versus(next)}</span>
                <span className="text-sm text-slate-300">{dateOf(next.date, { day: '2-digit', month: 'short' })}{next.time ? ` · ${next.time}` : ''} · {when}</span>
              </>
            ) : (<><span className="text-2xl font-semibold text-white">—</span><span className="text-sm text-slate-400">{t('No upcoming game on the calendar.')}</span></>)}
          </div>
          <div className={card}>
            <span className={cardLabel}>{t('Opponent scout')}</span>
            {summary.nextFilm ? (
              <>
                <div className="flex items-baseline gap-2"><span className={cardBig}>{filmValidated}%</span><span className="text-sm text-slate-400">{t('validated')}</span></div>
                <ProgressBar value={filmValidated} tone="accent" label={t('Opponent scout')} />
              </>
            ) : (<><span className="text-2xl font-semibold text-white">—</span><span className="text-sm text-slate-400">{next ? t('No film for the next opponent yet.') : t('Add the next game to follow its scout.')}</span></>)}
          </div>
          <div className={card}>
            <span className={cardLabel}>{t('Awaiting QC')}</span>
            <span className={cardBig}>{summary.qcPending}</span>
            <span className="text-sm text-slate-300">{fill(t('{n} plays contested by QC'), { n: summary.contested })}</span>
          </div>
          <div className={card}>
            <span className={cardLabel}>{t('Season record')}</span>
            <span className={cardBig}>{formatRecord(record)}</span>
            <span className="text-sm text-slate-300">{streak && streak.count > 1 ? `${outcomeText[streak.outcome]} ×${streak.count}` : t('Typed on the calendar')}</span>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-white/10 bg-slate-900/70 p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><CalendarDays className="h-4 w-4" aria-hidden="true" />{t('Upcoming games')}</h2>
              <Button variant="ghost" onClick={() => onNavigateToTab('calendar')}>{t('Open calendar')}</Button>
            </div>
            {upcoming.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-white/15 px-4 py-6 text-center text-sm text-slate-400">{t('No upcoming game on the calendar.')}</p>
            ) : (
              <ul className="space-y-2">
                {upcoming.map((g) => (
                  <li key={g.calendarGameId} className="flex items-center gap-4 rounded-2xl bg-slate-950/50 px-4 py-3">
                    <span className="w-12 shrink-0 text-center text-2xl font-bold leading-none text-white">{dateOf(g.date, { day: '2-digit' })}<span className="mt-1 block text-[11px] font-semibold uppercase text-slate-400">{dateOf(g.date, { month: 'short' })}</span></span>
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{versus(g)}</span>
                    <span className="shrink-0 text-xs text-slate-400">{g.time ?? t('To be defined')}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3 rounded-3xl border border-white/10 bg-slate-900/70 p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><ListChecks className="h-4 w-4" aria-hidden="true" />{t('Next opponent tendency')}</h2>
            {summary.nextTendency ? (
              <>
                <p className="text-base leading-relaxed text-slate-200">{summary.nextTendency.scoutStatement}</p>
                <p className="text-sm text-slate-400">{fill(t('{n} of {d} plays ({r}%)'), { n: summary.nextTendency.numeratorN, d: summary.nextTendency.denominatorN, r: (summary.nextTendency.rate * 100).toFixed(0) })} · {t('Only audited plays count.')}</p>
              </>
            ) : (
              <p className="rounded-2xl border border-dashed border-white/15 px-4 py-6 text-sm text-slate-400">{next ? fill(t('No strong tendency against {opponent} yet.'), { opponent: next.opponent }) : t('Add the next game to see its tendencies.')}</p>
            )}
            <Button variant="primary" className="mt-auto self-start" onClick={() => onNavigateToTab('advance-scout')}>{t('Open scout')}</Button>
          </section>
        </div>
      </div>
    </div>
  );
};
