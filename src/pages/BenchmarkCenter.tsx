import React, { useEffect, useState } from 'react';
import { ShieldCheck, AlertTriangle, RefreshCw, Film, Activity, Video } from 'lucide-react';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader } from '../components/ui';
import type { FormationBenchmark, BenchmarkPartition, BenchmarkMetric } from '../../server/analytics/formationBenchmark';
import type { TacticalBenchmarkReport } from '../../server/analytics/tacticalSchemeBenchmark';

const badge = (v: string) =>
  v === 'MATCH'
    ? 'text-emerald-300'
    : v === 'MISMATCH'
    ? 'text-rose-300'
    : v === 'INTERNAL_CONFLICT'
    ? 'text-red-300'
    : 'text-amber-300';

const selectClass = 'mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white focus:border-cyan-400/60 sm:min-w-48';

const Bar: React.FC<{ value: number }> = ({ value }) => (
  <div className="h-2 overflow-hidden rounded-full bg-white/10">
    <div className="h-full bg-emerald-400" style={{ width: `${value}%` }} />
  </div>
);

export const BenchmarkCenter: React.FC<{ onOpenFilmRoom: (gameId: string) => void }> = ({ onOpenFilmRoom }) => {
  const [activeTab, setActiveTab] = useState<'FORMATIONS' | 'DYNAMIC_SCHEMES'>('FORMATIONS');
  const [formationData, setFormationData] = useState<FormationBenchmark | null>(null);
  const [tacticalData, setTacticalData] = useState<TacticalBenchmarkReport | null>(null);
  const { t: tr } = useLocale();
  const [opponent, setOpponent] = useState('');
  const [opponents, setOpponents] = useState<string[]>([]);
  const [partition, setPartition] = useState<BenchmarkPartition>('DEVELOPMENT');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const sampleLabel = (m: BenchmarkMetric) => {
    if (m.agreementRate === null) return fill(tr('Waiting for sample (n={n})'), { n: m.scorable });
    return fill(tr('{r}% agreement ({m}/{s})'), { r: m.agreementRate, m: m.match, s: m.scorable });
  };

  const dimensionLabel = (dim: string) => {
    switch (dim) {
      case 'passConcept':
        return tr('Route concepts (Pass Concept)');
      case 'coverage':
        return tr('Coverage rules (Coverage Exact)');
      case 'coverageFamily':
        return tr('Coverage family (Coverage Match Family)');
      case 'protection':
        return tr('Pass protection');
      default:
        return dim;
    }
  };

  const load = async (filter: string) => {
    setLoading(true);
    setError('');
    try {
      if (activeTab === 'FORMATIONS') {
        const benchmark = await api.getFormationBenchmark(filter || undefined);
        setFormationData(benchmark);
        if (!filter) setOpponents([...new Set(benchmark.cases.map((c) => c.opponent))].sort());
      } else {
        const tacticalBenchmark = await api.getTacticalSchemeBenchmark(filter || undefined);
        setTacticalData(tacticalBenchmark);
      }
    } catch (e: any) {
      setError(e?.body?.error || e?.message || tr('Could not load the benchmark.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(opponent);
  }, [opponent, activeTab]);

  // Formations data
  const formationCases = (formationData?.cases || []).filter((c) => c.partition === partition);
  const formationMetrics = (formationData?.metrics || []).filter((m) => m.partition === partition);
  const formationVersions = (formationData?.versionMetrics || []).filter((v) => v.partition === partition);

  // Tactical data
  const tacticalCases = (tacticalData?.cases || []).filter((c) => c.partition === partition);
  const tacticalMetrics = (tacticalData?.metrics || []).filter((m) => m.partition === partition);

  const tabs = [
    { key: 'FORMATIONS' as const, label: tr('Formations (static 7.3)'), icon: <ShieldCheck className="h-4 w-4" /> },
    { key: 'DYNAMIC_SCHEMES' as const, label: tr('Dynamic schemes (8.0 preview)'), icon: <Video className="h-4 w-4" /> }
  ];

  return (
    <div className="w-full min-w-0 flex-none space-y-5 overflow-visible bg-slate-950 p-3 text-sm text-slate-200 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:p-6">
      <div className="mx-auto w-full max-w-6xl space-y-6">
        <PageHeader
          title={tr('Benchmark Center')}
          subtitle={tr('Auditable comparison of AI predictions against independent human references (ground truth).')}
          actions={
            <Button variant="secondary" onClick={() => void load(opponent)} disabled={loading} icon={<RefreshCw className="h-4 w-4" />}>
              {tr('Atualizar resultados')}
            </Button>
          }
        />

        <div role="tablist" aria-label={tr('Benchmark type')} className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition-colors ${
                activeTab === tab.key
                  ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        <Card>
          <div className="flex flex-wrap items-end gap-4">
            {activeTab === 'FORMATIONS' && (
              <label className="text-xs font-medium text-slate-400">
                {tr('Adversário')}
                <select
                  aria-label={tr('Filter opponent in the benchmark')}
                  value={opponent}
                  onChange={(e) => setOpponent(e.target.value)}
                  className={selectClass}
                >
                  <option value="">{tr('Todos')}</option>
                  {opponents.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="text-xs font-medium text-slate-400">
              {tr('Conjunto de avaliação')}
              <select
                aria-label={tr('Benchmark set')}
                value={partition}
                onChange={(e) => setPartition(e.target.value as BenchmarkPartition)}
                className={selectClass}
              >
                <option value="DEVELOPMENT">{tr('Desenvolvimento (conhecido)')}</option>
                <option value="HOLDOUT">{tr('Teste cego (holdout)')}</option>
              </select>
            </label>
            {activeTab === 'FORMATIONS' && formationData && (
              <div className="text-sm text-slate-400">
                {fill(tr('{d} in development · {h} in holdout · {u} not comparable'), {
                  d: formationData.developmentCount,
                  h: formationData.holdoutCount,
                  u: formationData.unscorableReferenceCount
                })}
              </div>
            )}
            {activeTab === 'DYNAMIC_SCHEMES' && tacticalData && (
              <div className="text-sm text-slate-400">
                {fill(tr('{d} in development · {h} in holdout'), { d: tacticalData.developmentCount, h: tacticalData.holdoutCount })}
              </div>
            )}
          </div>
        </Card>

        {error && (
          <p role="alert" className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-100 ring-1 ring-inset ring-rose-400/25">
            {error}
          </p>
        )}
        {loading && (
          <p role="status" className="flex items-center gap-2 text-sm text-cyan-200">
            <RefreshCw className="h-4 w-4 animate-spin" /> {tr('Carregando registros auditáveis do Firestore...')}
          </p>
        )}

        {/* FORMATIONS TAB CONTENT */}
        {activeTab === 'FORMATIONS' && formationData && !loading && (
          <>
            <div className="flex gap-2 rounded-xl bg-amber-500/10 px-4 py-3 text-sm leading-relaxed text-amber-100 ring-1 ring-inset ring-amber-400/25">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                {formationData.warning} {tr('S001, used to improve the prompts, belongs to the development set, not a blind test.')}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
              {formationMetrics.map((m) => (
                <Card key={m.agent}>
                  <div className="space-y-2">
                    <strong className="text-white">{m.agent.replaceAll('_', ' ')}</strong>
                    <div className="text-lg font-semibold text-white">{sampleLabel(m)}</div>
                    <Bar value={m.scorable ? (100 * m.match) / m.scorable : 0} />
                    <div className="text-xs text-slate-400">
                      {fill(tr('MATCH {a} · MISMATCH {b} · INDETERMINATE {c} · CONFLICT {d} · NO DATA {e}'), {
                        a: m.match, b: m.mismatch, c: m.abstain, d: m.internalConflict, e: m.missing
                      })}
                    </div>
                    <p className="text-xs text-slate-500">
                      {fill(tr('Coverage: {c} · {n} cases'), {
                        c: m.coverageRate === null ? tr('insufficient sample') : m.coverageRate + '%',
                        n: m.samples
                      })}
                    </p>
                  </div>
                </Card>
              ))}
            </div>

            <Card>
              <CardHeader
                title={tr('Comparação por versão de prompt/modelo')}
                subtitle={tr('Coortes retrospectivas não pareadas: diferenças entre versões não demonstram melhora sem a mesma amostra cega.')}
              />
              {formationVersions.length === 0 ? (
                <p className="text-sm text-slate-500">{tr('Nenhuma execução recuperada para este conjunto.')}</p>
              ) : (
                <div className="w-full min-w-0 overflow-x-auto overscroll-x-contain">
                  <table className="min-w-[580px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-white/15 text-slate-300">
                        <th className="p-2">{tr('Agente')}</th>
                        <th className="p-2">Prompt</th>
                        <th className="p-2">{tr('Modelo')}</th>
                        <th className="p-2">{tr('Matches')}</th>
                        <th className="p-2">{tr('Mismatches')}</th>
                        <th className="p-2">{tr('Inconclusive')}</th>
                        <th className="p-2">{tr('Agreement')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {formationVersions.map((v, i) => (
                        <tr key={i} className="border-b border-white/10">
                          <td className="p-2">{v.agent}</td>
                          <td className="p-2">{v.promptVersion}</td>
                          <td className="p-2">{v.modelName}</td>
                          <td className="p-2">{v.match}</td>
                          <td className="p-2">{v.mismatch}</td>
                          <td className="p-2">{v.abstain + v.internalConflict + v.missing}</td>
                          <td className="p-2">{v.agreementRate === null ? tr('n too small') : v.agreementRate + '%'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card>
              <CardHeader title={fill(tr('Reference cases ({n})'), { n: formationCases.length })} />
              {formationCases.length === 0 ? (
                <EmptyState
                  icon={<Film className="h-10 w-10" />}
                  title={tr('No snap with a single, current and compatible human reference in this set.')}
                />
              ) : (
                <div className="space-y-2">
                  {formationCases.map((c) => (
                    <div key={c.snapId} className="min-w-0 space-y-2 break-words rounded-xl border border-white/10 bg-slate-950/50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-white">
                          {c.opponent} / {c.snapId}
                        </strong>
                        <Button variant="secondary" onClick={() => onOpenFilmRoom(c.gameId)} icon={<Film className="h-4 w-4" />}>
                          {tr('Abrir Film Room')}
                        </Button>
                      </div>
                      <div className="text-slate-300">
                        {tr('Treinador:')} <strong className="text-emerald-300">{c.formation}</strong> ·{' '}
                        {fill(tr('Angle {a} · QC {q} · Weight {w} · Run {r}'), {
                          a: c.angle, q: c.qcStatus, w: c.statisticalWeight, r: c.analysisRunId || 'N/A'
                        })}
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {c.comparison.agents.map((a) => (
                          <div key={a.agent} className="rounded-xl border border-white/10 p-2">
                            <strong className="text-slate-200">{a.agent.replaceAll('_', ' ')}</strong>
                            <div className={badge(a.verdict)}>{a.verdict}</div>
                            <div className="text-xs text-slate-400">
                              {a.claimedDistribution} · {a.claimedTripsSide}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}

        {/* DYNAMIC SCHEMES TAB CONTENT */}
        {activeTab === 'DYNAMIC_SCHEMES' && tacticalData && !loading && (
          <>
            <div className="flex gap-2 rounded-xl bg-sky-500/10 px-4 py-3 text-sm leading-relaxed text-sky-100 ring-1 ring-inset ring-sky-400/25">
              <Activity className="h-4 w-4 shrink-0" />
              <span>
                <strong>VQC 8.0 Dynamic Tactical Scheme Intelligence:</strong>{' '}
                {tr('Continuous evaluation of routes, coverage rotations and pass protection with native video attention on Gemini 3.1 Pro Preview, anchored to frame-delta time marks.')}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              {tacticalMetrics.map((m) => (
                <Card key={m.dimension}>
                  <div className="space-y-2">
                    <strong className="text-white">{dimensionLabel(m.dimension)}</strong>
                    <div className="text-lg font-semibold text-white">
                      {m.agreementRate !== null ? fill(tr('{p}% agreement'), { p: m.agreementRate }) : tr('Waiting for sample')}
                    </div>
                    <Bar value={m.scorable ? (100 * m.exactMatch) / m.scorable : 0} />
                    <div className="text-xs text-slate-400">
                      {fill(tr('{e} hits · {m} mismatches · {u} unclassified'), { e: m.exactMatch, m: m.mismatch, u: m.unclassified })}
                    </div>
                    <p className="text-xs text-slate-500">
                      {fill(tr('{s} scored of {n} samples'), { s: m.scorable, n: m.samples })}
                    </p>
                  </div>
                </Card>
              ))}
            </div>

            <Card>
              <CardHeader title={fill(tr('Tactical evaluation cases ({n})'), { n: tacticalCases.length })} />
              {tacticalCases.length === 0 ? (
                <EmptyState icon={<Film className="h-10 w-10" />} title={tr('No case recorded for this partition.')} />
              ) : (
                <div className="space-y-2">
                  {tacticalCases.map((c) => (
                    <div key={c.snapId} className="min-w-0 space-y-2 break-words rounded-xl border border-white/10 bg-slate-950/50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong className="text-white">{c.snapId}</strong>
                        <Badge tone="neutral">{tr('Frame-delta citations:')} {c.frameDeltaCitationsCount}</Badge>
                      </div>
                      <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
                        <div className="rounded-xl border border-white/10 p-2">
                          <span className="text-xs text-slate-400">{tr('Pass concept')}</span>
                          <div>{tr('Treinador:')} <strong className="text-emerald-300">{c.coachPassConcept}</strong></div>
                          <div>{tr('Model:')} <strong className={c.passConceptMatch ? 'text-emerald-300' : 'text-rose-300'}>{c.modelPassConcept}</strong></div>
                        </div>
                        <div className="rounded-xl border border-white/10 p-2">
                          <span className="text-xs text-slate-400">{tr('Coverage call')}</span>
                          <div>{tr('Treinador:')} <strong className="text-emerald-300">{c.coachCoverage}</strong></div>
                          <div>{tr('Model:')} <strong className={c.coverageMatch ? 'text-emerald-300' : c.coverageFamilyMatch ? 'text-amber-300' : 'text-rose-300'}>{c.modelCoverage}</strong></div>
                        </div>
                        <div className="rounded-xl border border-white/10 p-2">
                          <span className="text-xs text-slate-400">{tr('Pass protection')}</span>
                          <div>{tr('Treinador:')} <strong className="text-emerald-300">{c.coachProtection}</strong></div>
                          <div>{tr('Model:')} <strong className={c.protectionMatch ? 'text-emerald-300' : 'text-rose-300'}>{c.modelProtection}</strong></div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
};
