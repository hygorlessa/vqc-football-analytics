import React, { useEffect, useState } from 'react';
import {
  TrendingUp,
  ListChecks,
  Target,
  Film,
  Sparkles,
  ArrowRight,
  Database,
  Upload,
  AlertTriangle,
  CheckCircle2,
  Circle,
  X
} from 'lucide-react';
import {
  SnapMaster,
  TendencyRecord,
  VulnerabilityRecord,
  GameRecord,
  isPendingAuditSnapRecord,
  isTerminalAuditedSnapRecord,
  isFailedSnapRecord
} from '../../server/types/football';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { useTheme } from '../theme/ThemeContext';
import { themeScopeClass } from '../theme/themeMode';
import { fill } from '../../shared/i18n';
import { Badge, Button, Card, CardHeader, EmptyState, InfoTip, PageHeader, ProgressBar, Skeleton } from '../components/ui';
import { computeFirstSteps, readGuideDismissed, writeGuideDismissed, type FirstStepId } from '../utils/firstSteps';

const browserStorage = () => {
  try { return window.localStorage; } catch { return null; }
};

interface Props {
  onNavigateToTab: (tab: any) => void;
  onOpenFilmRoom: (gameId: string) => void;
}

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);

export const Dashboard: React.FC<Props> = ({ onNavigateToTab, onOpenFilmRoom }) => {
  const { t } = useLocale();
  const { mode, inverseClass } = useTheme();
  const [games, setGames] = useState<GameRecord[]>([]);
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  const [tendencies, setTendencies] = useState<TendencyRecord[]>([]);
  const [vulnerabilities, setVulnerabilities] = useState<VulnerabilityRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [guideDismissed, setGuideDismissed] = useState<boolean>(() => readGuideDismissed(browserStorage()));

  useEffect(() => {
    void loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [g, s, tr, v] = await Promise.all([api.getGames(), api.getSnaps(), api.getTendencies(), api.getVulnerabilities()]);
      setGames(g);
      setSnaps(s);
      setTendencies(tr);
      setVulnerabilities(v);
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div role="status" aria-label={t('Loading your dashboard…')} className="min-w-0 flex-1 overflow-y-auto bg-slate-950">
        <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
          <div className="space-y-2"><Skeleton className="h-9 w-48" /><Skeleton className="h-4 w-80 max-w-full" /></div>
          <Skeleton className="h-32 w-full" />
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-32" />)}</div>
          <div className="grid gap-6 lg:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
        </div>
      </div>
    );
  }

  const validatedSnaps = snaps.filter((s) => (s.qcStatus === 'VALIDATED' || s.qcStatus === 'RECLASSIFIED') && !isFailedSnapRecord(s));
  const contestedSnaps = snaps.filter((s) => s.qcStatus === 'CONTESTED' && !isFailedSnapRecord(s));
  const pendingQCSnaps = snaps.filter((s) => isPendingAuditSnapRecord(s));
  const failedSnaps = snaps.filter((s) => isFailedSnapRecord(s));
  const auditedSnaps = snaps.filter((s) => isTerminalAuditedSnapRecord(s));

  const identifiableCoverage = snaps.filter((s) => s.coverage && s.coverage !== 'UNKNOWN').length;
  const identifiableFront = snaps.filter((s) => s.front && s.front !== 'UNKNOWN').length;

  const strongTendencies = tendencies.filter((x) => x.strength === 'STRONG TENDENCY');
  const primaryTargets = vulnerabilities.filter((v) => v.priority === 'PRIMARY GAME PLAN TARGET');

  const firstSteps = computeFirstSteps({ games, snaps, tendencies, vulnerabilities });
  const stepsDone = firstSteps.filter((s) => s.done).length;
  const nextStepId = firstSteps.find((s) => !s.done)?.id;
  const showGuide = !guideDismissed && stepsDone < firstSteps.length;
  const guideText: Record<FirstStepId, { label: string; action: string; go: () => void }> = {
    upload: { label: t('Upload your first film'), action: t('Upload film'), go: () => onNavigateToTab('games') },
    snapMoment: { label: t('Confirm the snap moment (T=0) in the Film Room'), action: t('Open Film Room'), go: () => { const g = games.find((x) => x.totalSnaps > 0); if (g) onOpenFilmRoom(g.gameId); else onNavigateToTab('games'); } },
    audit: { label: t('Run the audit on your plays'), action: t('Go to games'), go: () => onNavigateToTab('games') },
    qc: { label: t('Review plays in the QC queue'), action: t('Open QC queue'), go: () => onNavigateToTab('qc') },
    plan: { label: t('Open your game plan'), action: t('Open Game Plan Board'), go: () => onNavigateToTab('game-plan') }
  };
  const showTendencies = tendencies.length > 0;

  const attention: Array<{ key: string; tone: 'warning' | 'danger'; text: string; action: string }> = [];
  if (pendingQCSnaps.length > 0) attention.push({ key: 'qc', tone: 'warning', text: fill(t('{n} plays waiting for QC review'), { n: pendingQCSnaps.length }), action: t('Review now') });
  if (failedSnaps.length > 0) attention.push({ key: 'failed', tone: 'danger', text: fill(t('{n} plays failed processing'), { n: failedSnaps.length }), action: t('Review now') });
  if (contestedSnaps.length > 0) attention.push({ key: 'contested', tone: 'warning', text: fill(t('{n} plays contested by QC'), { n: contestedSnaps.length }), action: t('Review now') });

  const selectedGame = games.find((g) => g.gameId === selectedGameId) ?? games[0];
  const selectedTendency = selectedGame
    ? tendencies.find((x) => x.strength === 'STRONG TENDENCY' && (x.opponent ?? '').trim().toLowerCase() === selectedGame.opponent.trim().toLowerCase())
    : undefined;
  const pageScope = themeScopeClass(mode);

  const bigNumber = (label: string, value: number, hint: string, tone?: string, info?: string) => (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-1.5 text-sm font-medium text-slate-400">{label}{info && <InfoTip text={info} />}</div>
      <div className={`mt-2 text-4xl font-semibold tracking-tight ${tone ?? 'text-white'}`}>{value}</div>
      <p className="mt-1 text-xs text-slate-400 sm:text-sm">{hint}</p>
    </div>
  );

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={t('Dashboard')}
          subtitle={t('Where your film analysis stands and what to do next')}
          actions={
            <>
              <Button variant="secondary" icon={<Upload className="h-4 w-4" />} onClick={() => onNavigateToTab('games')}>
                {t('Upload film')}
              </Button>
              <Button variant="primary" icon={<Sparkles className="h-4 w-4" />} onClick={() => onNavigateToTab('game-plan')}>
                {t('Open Game Plan Board')}
              </Button>
            </>
          }
        />

        {/* What needs attention */}
        <Card>
          <CardHeader
            title={t('Needs your attention')}
            icon={attention.length > 0 ? <AlertTriangle className="h-4 w-4 text-amber-300" /> : <CheckCircle2 className="h-4 w-4 text-emerald-300" />}
          />
          {attention.length === 0 ? (
            <div className="flex items-center gap-3 rounded-2xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 ring-1 ring-inset ring-emerald-400/20">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <span>
                <strong className="font-semibold">{t('Everything is up to date')}</strong> — {t('No plays are waiting for review.')}
              </span>
            </div>
          ) : (
            <ul className="space-y-2">
              {attention.map((item) => (
                <li
                  key={item.key}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm ring-1 ring-inset ${
                    item.tone === 'danger' ? 'bg-rose-500/10 text-rose-100 ring-rose-400/20' : 'bg-amber-500/10 text-amber-100 ring-amber-400/20'
                  }`}
                >
                  <span>{item.text}</span>
                  <Button variant="secondary" onClick={() => onNavigateToTab('qc')} icon={<ListChecks className="h-4 w-4" />}>
                    {item.action}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* The numbers that matter, and the next step */}
        <div className="grid gap-6 lg:grid-cols-5">
          <Card className="flex flex-col justify-between gap-8 lg:col-span-3">
            <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {bigNumber(t('Plays analyzed'), snaps.length, fill(t('{n} fully validated'), { n: validatedSnaps.length }))}
              {bigNumber(t('Strong tendencies'), strongTendencies.length, t('Patterns that repeat consistently'), undefined, t('At least 6 plays, 65% repetition and 1.35x above the average.'))}
              {bigNumber(t('Priority targets'), primaryTargets.length, t('Weak spots worth attacking in the game plan'))}
              {bigNumber(t('Awaiting QC'), pendingQCSnaps.length, t('Reviews that unlock full weight in the stats'), pendingQCSnaps.length > 0 ? 'text-amber-300' : undefined)}
            </div>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-white/10 pt-4 text-sm text-slate-400">
              <span className="inline-flex items-center gap-2"><Film className="h-4 w-4" aria-hidden="true" />{fill(t('{n} plays have a finished audit.'), { n: auditedSnaps.length })}</span>
              <span className="inline-flex items-center gap-2"><Target className="h-4 w-4" aria-hidden="true" />{fill(t('{n} fully validated'), { n: validatedSnaps.length })}</span>
            </div>
          </Card>

          {/* First steps, ticked from real data */}
          <Card className="flex flex-col gap-5 lg:col-span-2">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium text-slate-400">{t('Next step')}</span>
              <span className="flex items-center gap-2">
                {showGuide && <span className="rounded-full border border-white/15 px-3 py-1 text-xs font-medium text-slate-300">{fill(t('{n} of {total} done'), { n: stepsDone, total: firstSteps.length })}</span>}
                {showGuide && (
                  <button
                    type="button"
                    aria-label={t('Hide this guide')}
                    title={t('Hide this guide')}
                    onClick={() => { writeGuideDismissed(browserStorage()); setGuideDismissed(true); }}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:bg-white/10 hover:text-white sm:h-10 sm:w-10"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </span>
            </div>
            {showGuide ? (
              <>
                <h2 className="text-2xl font-semibold leading-tight tracking-tight text-white">{guideText[nextStepId ?? 'upload'].label}</h2>
                <ol aria-label={t('First steps')} className="mt-auto flex items-end gap-2">
                  {firstSteps.map((step, i) => (
                    <li key={step.id} className="flex min-w-0 flex-1 flex-col justify-end gap-1.5">
                      <div
                        aria-hidden="true"
                        style={{ height: 28 + i * 14 }}
                        className={`rounded-t-2xl ${step.done ? 'bg-cyan-500' : step.id === nextStepId ? 'bg-cyan-500/40' : 'bg-white/10'}`}
                      />
                      <span className="truncate text-center text-[11px] text-slate-400">
                        {guideText[step.id].action}
                        <span className="sr-only"> — {step.done ? t('Done') : step.id === nextStepId ? t('Next') : t('To do')}</span>
                      </span>
                    </li>
                  ))}
                </ol>
                <Button variant="primary" className="self-start" onClick={guideText[nextStepId ?? 'upload'].go}>
                  {guideText[nextStepId ?? 'upload'].action}
                </Button>
              </>
            ) : (
              <>
                <h2 className="text-2xl font-semibold leading-tight tracking-tight text-white">{guideText.plan.label}</h2>
                <Button variant="primary" className="mt-auto self-start" onClick={guideText.plan.go}>{guideText.plan.action}</Button>
              </>
            )}
          </Card>
        </div>

        {/* Games: an inset panel in the opposite theme, with the selected game beside the list */}
        <section className={`${inverseClass} rounded-3xl bg-slate-900 p-4 sm:p-6`}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-white"><Film className="h-4 w-4" aria-hidden="true" />{t('Your games')}</h2>
            <Button variant="ghost" onClick={() => onNavigateToTab('games')} icon={<ArrowRight className="h-4 w-4" />}>
              {t('See all')}
            </Button>
          </div>
          {games.length === 0 ? (
            <EmptyState mascot="idle"
              icon={<Film className="h-8 w-8" />}
              title={t('No games yet')}
              hint={t('Upload your first film to start.')}
              action={<Button variant="primary" icon={<Upload className="h-4 w-4" />} onClick={() => onNavigateToTab('games')}>{t('Upload film')}</Button>}
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-5">
              <ul className="space-y-1 lg:col-span-2">
                {games.slice(0, 6).map((g) => {
                  const current = g.gameId === selectedGame.gameId;
                  return (
                    <li key={g.gameId}>
                      <button
                        type="button"
                        aria-pressed={current}
                        onClick={() => setSelectedGameId(g.gameId)}
                        className={`flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition-colors ${current ? 'bg-white text-slate-950' : 'text-slate-200 hover:bg-white/5'}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">vs {g.opponent}</span>
                          <span className={`block truncate text-xs ${current ? 'text-slate-600' : 'text-slate-400'}`}>
                            {g.season}{g.pendingQCSnaps > 0 && ` · ${fill(t('{n} pending QC'), { n: g.pendingQCSnaps })}`}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm font-semibold">{g.validatedSnaps} / {g.totalSnaps}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              <div className={`${pageScope} flex min-w-0 flex-col gap-5 rounded-3xl bg-slate-950 p-5 text-slate-200 lg:col-span-3`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate text-2xl font-semibold tracking-tight text-white">vs {selectedGame.opponent}</h3>
                    <p className="mt-0.5 text-sm text-slate-400">
                      {selectedGame.season} · {fill(t('{n} plays · {v} validated'), { n: selectedGame.totalSnaps, v: selectedGame.validatedSnaps })}
                    </p>
                  </div>
                  <Button variant="secondary" className="shrink-0" onClick={() => onOpenFilmRoom(selectedGame.gameId)} icon={<Film className="h-4 w-4" />}>
                    {t('Open Film Room')}
                  </Button>
                </div>
                {(() => {
                  const done = pct(selectedGame.validatedSnaps, selectedGame.totalSnaps);
                  return (
                    <div className="flex items-center gap-3">
                      <ProgressBar value={done} tone={done === 100 ? 'success' : 'accent'} label={`${selectedGame.opponent} ${done}%`} />
                      <span className="w-10 shrink-0 text-right text-xs font-medium text-slate-400">{done}%</span>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: t('Awaiting QC'), n: selectedGame.pendingQCSnaps },
                    { label: t('Contested'), n: selectedGame.contestedSnaps },
                    { label: t('Failed'), n: selectedGame.failedSnaps },
                    { label: t('Fully validated'), n: selectedGame.validatedSnaps }
                  ].map((m) => (
                    <div key={m.label} className="rounded-2xl border border-white/10 bg-slate-900 p-4">
                      <div className="text-2xl font-semibold text-white">{m.n}</div>
                      <div className="mt-4 text-xs text-slate-400">{m.label}</div>
                    </div>
                  ))}
                </div>
                {selectedTendency && (
                  <div className="rounded-2xl bg-slate-900 px-4 py-3 text-sm text-slate-300">
                    <span className="font-medium text-slate-200">{t('Strongest tendency')}:</span> {selectedTendency.scoutStatement}
                  </div>
                )}
                {selectedGame.pendingQCSnaps > 0 && (
                  <Button variant="primary" className="self-start" onClick={() => onNavigateToTab('qc')} icon={<ListChecks className="h-4 w-4" />}>
                    {t('Open QC queue')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>

        <div className={`grid gap-6 ${showTendencies ? 'lg:grid-cols-2' : ''}`}>
          {/* Tendencies */}
          {showTendencies && (
          <Card>
            <CardHeader
              title={t('Tendencies worth knowing')}
              icon={<TrendingUp className="h-4 w-4" />}
              action={
                <Button variant="ghost" onClick={() => onNavigateToTab('tendencies')} icon={<ArrowRight className="h-4 w-4" />}>
                  {t('See all')}
                </Button>
              }
            />
            <ul className="space-y-3">
                {tendencies.slice(0, 3).map((tr) => (
                  <li key={tr.tendencyId} className="rounded-2xl border border-white/10 bg-slate-950/40 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold leading-snug text-white">{tr.scoutStatement}</p>
                      <Badge tone="success">{fill(t('{lift}x above average'), { lift: tr.lift })}</Badge>
                    </div>
                    <p className="mt-2 text-sm text-slate-400">
                      {fill(t('{n} of {d} plays ({r}%)'), { n: tr.numeratorN, d: tr.denominatorN, r: (tr.rate * 100).toFixed(0) })} ·{' '}
                      {fill(t('baseline {b}%'), { b: (tr.baselineRate * 100).toFixed(0) })}
                    </p>
                    {tr.primaryAttack && (
                      <p className="mt-2 border-t border-white/10 pt-2 text-sm text-slate-300">
                        <span className="font-medium text-slate-200">{t('How to attack:')}</span> {tr.primaryAttack}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
          </Card>
          )}

          {/* Data quality */}
          <Card>
            <CardHeader title={t('Data quality')} subtitle={t('How much of your film the system could read clearly')} icon={<Database className="h-4 w-4" />} />
            <div className={`grid gap-5 ${showTendencies ? '' : 'sm:grid-cols-3'}`}>
              {[
                { label: t('Coverage identified'), n: identifiableCoverage, hint: t('Only plays with a visible secondary count in coverage stats.') },
                { label: t('Front identified'), n: identifiableFront, hint: t('End-zone clips can confirm fronts even when the defensive backs are off-screen.') },
                { label: t('Fully validated'), n: validatedSnaps.length, hint: t('Limited plays count half; excluded plays count zero.') }
              ].map((m) => {
                const v = pct(m.n, snaps.length);
                return (
                  <div key={m.label}>
                    <div className="flex items-baseline justify-between">
                      <span className="text-sm font-medium text-slate-200">{m.label}</span>
                      <span className="text-sm text-slate-400">
                        <strong className="text-base font-semibold text-white">{v}%</strong> ({m.n}/{snaps.length})
                      </span>
                    </div>
                    <div className="mt-2">
                      <ProgressBar value={v} tone={v >= 80 ? 'success' : v >= 50 ? 'accent' : 'warning'} label={m.label} />
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-500">{m.hint}</p>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        {!showTendencies && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-dashed border-white/15 px-4 py-3 text-sm text-slate-400">
            <TrendingUp className="h-4 w-4 shrink-0" />
            <strong className="font-medium text-slate-300">{t('No strong tendencies yet')}</strong>
            <span>{t('They appear as more plays are validated.')}</span>
          </p>
        )}
      </div>
    </div>
  );
};
