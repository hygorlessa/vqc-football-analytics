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
import { fill } from '../../shared/i18n';
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader, ProgressBar, Skeleton, StatCard } from '../components/ui';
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
  const { inverseClass } = useTheme();
  const [games, setGames] = useState<GameRecord[]>([]);
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  const [tendencies, setTendencies] = useState<TendencyRecord[]>([]);
  const [vulnerabilities, setVulnerabilities] = useState<VulnerabilityRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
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

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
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
            <div className="flex items-center gap-3 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200 ring-1 ring-inset ring-emerald-400/20">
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
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm ring-1 ring-inset ${
                    item.tone === 'danger' ? 'bg-rose-500/10 text-rose-100 ring-rose-400/20' : 'bg-amber-500/10 text-amber-100 ring-amber-400/20'
                  }`}
                >
                  <span>{item.text}</span>
                  <Button variant="secondary"  onClick={() => onNavigateToTab('qc')} icon={<ListChecks className="h-4 w-4" />}>
                    {item.action}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* First steps, ticked from real data */}
        {showGuide && (
          <Card>
            <CardHeader
              title={t('First steps')}
              subtitle={t('From film to game plan in five steps. Each step is checked from your real data.')}
              action={
                <button
                  type="button"
                  aria-label={t('Hide this guide')}
                  title={t('Hide this guide')}
                  onClick={() => { writeGuideDismissed(browserStorage()); setGuideDismissed(true); }}
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white sm:h-10 sm:w-10"
                >
                  <X className="h-4 w-4" />
                </button>
              }
            />
            <div className="mb-4 flex items-center gap-3">
              <ProgressBar value={pct(stepsDone, firstSteps.length)} tone="accent" label={t('First steps')} />
              <span className="shrink-0 text-xs font-medium text-slate-400">{fill(t('{n} of {total} done'), { n: stepsDone, total: firstSteps.length })}</span>
            </div>
            <ol className="space-y-2">
              {firstSteps.map((step) => {
                const info = guideText[step.id];
                const isNext = step.id === nextStepId;
                return (
                  <li key={step.id} className={`flex flex-wrap items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${isNext ? 'bg-white/5 ring-1 ring-inset ring-white/15' : ''}`}>
                    {step.done ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-300" aria-label={t('Done')} /> : <Circle className="h-5 w-5 shrink-0 text-slate-500" aria-label={t('To do')} />}
                    <span className={`min-w-0 flex-1 ${step.done ? 'text-slate-400 line-through' : 'text-slate-100'}`}>{info.label}</span>
                    {isNext && <Badge tone="accent">{t('Next')}</Badge>}
                    {!step.done && <Button variant={isNext ? 'secondary' : 'ghost'} onClick={info.go}>{info.action}</Button>}
                  </li>
                );
              })}
            </ol>
          </Card>
        )}

        {/* Key numbers */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label={t('Plays analyzed')} value={snaps.length} hint={fill(t('{n} fully validated'), { n: validatedSnaps.length })} icon={<Film className="h-5 w-5" />} />
          <StatCard
            label={t('Strong tendencies')}
            value={strongTendencies.length}
            hint={t('Patterns that repeat consistently')}
            info={t('At least 6 plays, 65% repetition and 1.35x above the average.')}
            icon={<TrendingUp className="h-5 w-5" />}
            tone="success"
          />
          <StatCard label={t('Priority targets')} value={primaryTargets.length} hint={t('Weak spots worth attacking in the game plan')} icon={<Target className="h-5 w-5" />} tone="accent" />
          <StatCard
            label={t('Awaiting QC')}
            value={pendingQCSnaps.length}
            hint={t('Reviews that unlock full weight in the stats')}
            icon={<ListChecks className="h-5 w-5" />}
            tone={pendingQCSnaps.length > 0 ? 'warning' : 'neutral'}
          />
        </div>

        <div className={`grid gap-6 ${showTendencies ? 'lg:grid-cols-2' : ''}`}>
          {/* Games: an inset panel in the opposite theme, as in the approved design */}
          <Card className={`${inverseClass} bg-slate-900!`}>
            <CardHeader
              title={t('Your games')}
              icon={<Film className="h-4 w-4" />}
              action={
                <Button variant="ghost"  onClick={() => onNavigateToTab('games')} icon={<ArrowRight className="h-4 w-4" />}>
                  {t('See all')}
                </Button>
              }
            />
            {games.length === 0 ? (
              <EmptyState mascot="idle"
                icon={<Film className="h-8 w-8" />}
                title={t('No games yet')}
                hint={t('Upload your first film to start.')}
                action={<Button variant="primary" icon={<Upload className="h-4 w-4" />} onClick={() => onNavigateToTab('games')}>{t('Upload film')}</Button>}
              />
            ) : (
              <ul className="space-y-3">
                {games.slice(0, 5).map((g) => {
                  const done = pct(g.validatedSnaps, g.totalSnaps);
                  return (
                    <li key={g.gameId} className="rounded-xl border border-white/10 bg-slate-950/40 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-white">vs {g.opponent}</div>
                          <div className="mt-0.5 text-sm text-slate-400">
                            {g.season} · {fill(t('{n} plays · {v} validated'), { n: g.totalSnaps, v: g.validatedSnaps })}
                          </div>
                        </div>
                        <Button variant="secondary" className="shrink-0" onClick={() => onOpenFilmRoom(g.gameId)} icon={<Film className="h-4 w-4" />}>
                          {t('Open Film Room')}
                        </Button>
                      </div>
                      <div className="mt-3 flex items-center gap-3">
                        <ProgressBar value={done} tone={done === 100 ? 'success' : 'accent'} label={`${g.opponent} ${done}%`} />
                        <span className="w-10 shrink-0 text-right text-xs font-medium text-slate-400">{done}%</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {/* Tendencies */}
          {showTendencies && (
          <Card>
            <CardHeader
              title={t('Tendencies worth knowing')}
              icon={<TrendingUp className="h-4 w-4" />}
              action={
                <Button variant="ghost"  onClick={() => onNavigateToTab('tendencies')} icon={<ArrowRight className="h-4 w-4" />}>
                  {t('See all')}
                </Button>
              }
            />
            <ul className="space-y-3">
                {tendencies.slice(0, 3).map((tr) => (
                  <li key={tr.tendencyId} className="rounded-xl border border-white/10 bg-slate-950/40 p-4">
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
        </div>

        {!showTendencies && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-dashed border-white/15 px-4 py-3 text-sm text-slate-400">
            <TrendingUp className="h-4 w-4 shrink-0" />
            <strong className="font-medium text-slate-300">{t('No strong tendencies yet')}</strong>
            <span>{t('They appear as more plays are validated.')}</span>
          </p>
        )}

        {/* Data quality */}
        <Card>
          <CardHeader title={t('Data quality')} subtitle={t('How much of your film the system could read clearly')} icon={<Database className="h-4 w-4" />} />
          <div className="grid gap-5 sm:grid-cols-3">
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
          <p className="mt-4 text-xs text-slate-500">{fill(t('{n} plays have a finished audit.'), { n: auditedSnaps.length })}</p>
        </Card>
      </div>
    </div>
  );
};
