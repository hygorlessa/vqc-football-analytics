import React, { useEffect, useState } from 'react';
import { BarChart3, ShieldCheck, AlertTriangle, RefreshCw, Film, Activity, Video } from 'lucide-react';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import type { FormationBenchmark, BenchmarkPartition, BenchmarkMetric } from '../../server/analytics/formationBenchmark';
import type { TacticalBenchmarkReport, SchemeDimensionMetric } from '../../server/analytics/tacticalSchemeBenchmark';

const badge = (v: string) =>
  v === 'MATCH'
    ? 'text-emerald-300'
    : v === 'MISMATCH'
    ? 'text-rose-300'
    : v === 'INTERNAL_CONFLICT'
    ? 'text-red-300'
    : 'text-amber-300';

const sampleLabel = (m: BenchmarkMetric) => {
  if (m.agreementRate === null) return `Aguardando amostra (n=${m.scorable})`;
  return `${m.agreementRate}% de concordância (${m.match}/${m.scorable})`;
};

const dimensionLabel = (dim: string) => {
  switch (dim) {
    case 'passConcept':
      return 'Conceitos de Rota (Pass Concept)';
    case 'coverage':
      return 'Regras de Cobertura (Coverage Exact)';
    case 'coverageFamily':
      return 'Família de Cobertura (Coverage Match Family)';
    case 'protection':
      return 'Proteção de Passe (Pass Protection)';
    default:
      return dim;
  }
};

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
      setError(e?.body?.error || e?.message || 'Não foi possível carregar o benchmark.');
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

  return (
    <div className="w-full min-w-0 flex-none space-y-5 overflow-visible bg-slate-950 p-3 font-mono text-xs text-slate-200 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:p-6">
      <div className="flex flex-wrap justify-between items-start gap-3">
        <div>
          <h1 className="flex gap-2 items-center text-2xl font-black text-white">
            <BarChart3 className="text-cyan-400" /> {tr("Benchmark Center")} <span className="text-cyan-400">8.0</span>
          </h1>
          <p className="mt-1 text-slate-400">
            Comparação auditável de predições da IA contra referências humanas independentes (Ground Truth).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load(opponent)}
          disabled={loading}
          className="rounded border border-slate-700 bg-slate-900 px-3 py-2 text-cyan-300 flex items-center gap-1 disabled:opacity-40 hover:bg-slate-800"
        >
          <RefreshCw className="w-3.5 h-3.5" /> {tr("Atualizar resultados")}
        </button>
      </div>

      {/* Primary Tab Navigation */}
      <div className="flex gap-2 border-b border-slate-800 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('FORMATIONS')}
          className={`flex items-center gap-2 px-4 py-2 rounded-t font-bold transition-colors ${
            activeTab === 'FORMATIONS'
              ? 'bg-slate-900 text-cyan-300 border-b-2 border-cyan-400'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <ShieldCheck className="w-4 h-4" /> Formações (Estático 7.3)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('DYNAMIC_SCHEMES')}
          className={`flex items-center gap-2 px-4 py-2 rounded-t font-bold transition-colors ${
            activeTab === 'DYNAMIC_SCHEMES'
              ? 'bg-slate-900 text-cyan-300 border-b-2 border-cyan-400'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          <Video className="w-4 h-4" /> Esquemas Dinâmicos (8.0 Preview)
        </button>
      </div>

      <div className="flex flex-wrap gap-3 items-end border border-slate-800 bg-slate-900 rounded-lg p-4">
        {activeTab === 'FORMATIONS' && (
          <label className="text-slate-400">
            {tr("Adversário")}
            <select
              aria-label="Filtrar adversário no benchmark"
              value={opponent}
              onChange={(e) => setOpponent(e.target.value)}
              className="mt-1 block w-full min-w-0 rounded border border-slate-700 bg-slate-950 p-2 text-slate-200 sm:min-w-48"
            >
              <option value="">{tr("Todos")}</option>
              {opponents.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="text-slate-400">
          {tr("Conjunto de avaliação")}
          <select
            aria-label="Conjunto do benchmark"
            value={partition}
            onChange={(e) => setPartition(e.target.value as BenchmarkPartition)}
            className="block mt-1 p-2 rounded bg-slate-950 border border-slate-700 text-slate-200"
          >
            <option value="DEVELOPMENT">{tr("Desenvolvimento (conhecido)")}</option>
            <option value="HOLDOUT">{tr("Teste cego (holdout)")}</option>
          </select>
        </label>
        {activeTab === 'FORMATIONS' && formationData && (
          <div className="text-slate-400">
            {formationData.developmentCount} em desenvolvimento • {formationData.holdoutCount} em holdout •{' '}
            {formationData.unscorableReferenceCount} não comparáveis
          </div>
        )}
        {activeTab === 'DYNAMIC_SCHEMES' && tacticalData && (
          <div className="text-slate-400">
            {tacticalData.developmentCount} em desenvolvimento • {tacticalData.holdoutCount} em holdout
          </div>
        )}
      </div>

      {error && (
        <p role="alert" className="p-3 rounded bg-rose-950 border border-rose-800 text-rose-300">
          {error}
        </p>
      )}
      {loading && <p role="status" className="text-cyan-300">{tr("Carregando registros auditáveis do Firestore...")}</p>}

      {/* FORMATIONS TAB CONTENT */}
      {activeTab === 'FORMATIONS' && formationData && !loading && (
        <>
          <div className="rounded border border-amber-800 bg-amber-950/30 text-amber-300 p-3 leading-relaxed flex gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {formationData.warning} S001, utilizado para melhorar os prompts, pertence ao conjunto de desenvolvimento, não a um teste cego.
            </span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {formationMetrics.map((m) => (
              <div key={m.agent} className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-2">
                <strong className="text-cyan-300">{m.agent.replaceAll('_', ' ')}</strong>
                <div className="text-lg font-bold text-white">{sampleLabel(m)}</div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full"
                    style={{ width: `${m.scorable ? (100 * m.match) / m.scorable : 0}%` }}
                  />
                </div>
                <div className="text-slate-400">
                  MATCH {m.match} • MISMATCH {m.mismatch} • INDETERMINATE {m.abstain} • CONFLICT {m.internalConflict} • SEM DADOS {m.missing}
                </div>
                <p className="text-slate-500">
                  Cobertura: {m.coverageRate === null ? 'amostra insuficiente' : m.coverageRate + '%'} • {m.samples} casos
                </p>
              </div>
            ))}
          </div>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3">
            <h2 className="text-base font-bold text-white">{tr("Comparação por versão de prompt/modelo")}</h2>
            <p className="text-slate-400">
              {tr("Coortes retrospectivas não pareadas: diferenças entre versões não demonstram melhora sem a mesma amostra cega.")}
            </p>
            {formationVersions.length === 0 ? (
              <p className="text-slate-500">{tr("Nenhuma execução recuperada para este conjunto.")}</p>
            ) : (
              <div className="w-full min-w-0 overflow-x-auto overscroll-x-contain">
                <table className="min-w-[580px] text-left text-xs">
                  <thead>
                    <tr className="text-cyan-300 border-b border-slate-700">
                      <th className="p-2">{tr("Agente")}</th>
                      <th className="p-2">Prompt</th>
                      <th className="p-2">{tr("Modelo")}</th>
                      <th className="p-2">{tr("Matches")}</th>
                      <th className="p-2">Divergências</th>
                      <th className="p-2">Não conclusivos</th>
                      <th className="p-2">Concordância</th>
                    </tr>
                  </thead>
                  <tbody>
                    {formationVersions.map((v, i) => (
                      <tr key={i} className="border-b border-slate-800">
                        <td className="p-2">{v.agent}</td>
                        <td className="p-2">{v.promptVersion}</td>
                        <td className="p-2">{v.modelName}</td>
                        <td className="p-2">{v.match}</td>
                        <td className="p-2">{v.mismatch}</td>
                        <td className="p-2">{v.abstain + v.internalConflict + v.missing}</td>
                        <td className="p-2">{v.agreementRate === null ? 'n insuficiente' : v.agreementRate + '%'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3">
            <h2 className="text-base font-bold text-white">Casos de referência ({formationCases.length})</h2>
            {formationCases.length === 0 ? (
              <p className="text-slate-500">
                Nenhum snap com referência humana única, vigente e compatível neste conjunto.
              </p>
            ) : (
              <div className="space-y-2">
                {formationCases.map((c) => (
                  <div key={c.snapId} className="min-w-0 space-y-2 break-words rounded border border-slate-800 bg-slate-950 p-3">
                    <div className="flex justify-between flex-wrap gap-2 items-center">
                      <strong className="text-cyan-300">
                        {c.opponent} / {c.snapId}
                      </strong>
                      <button
                        type="button"
                        className="flex items-center gap-1 border border-slate-700 rounded px-2 py-1 hover:bg-slate-800"
                        onClick={() => onOpenFilmRoom(c.gameId)}
                      >
                        <Film className="w-3 h-3" /> {tr("Abrir Film Room")}
                      </button>
                    </div>
                    <div>
                      {tr("Treinador:")} <strong className="text-emerald-300">{c.formation}</strong> • Ângulo {c.angle} • QC {c.qcStatus} • Peso {c.statisticalWeight} • Run {c.analysisRunId || 'N/A'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {c.comparison.agents.map((a) => (
                        <div key={a.agent} className="border border-slate-800 rounded p-2">
                          <strong className="text-slate-300">{a.agent.replaceAll('_', ' ')}</strong>
                          <div className={badge(a.verdict)}>{a.verdict}</div>
                          <div className="text-slate-400">
                            {a.claimedDistribution} • {a.claimedTripsSide}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {/* DYNAMIC SCHEMES TAB CONTENT */}
      {activeTab === 'DYNAMIC_SCHEMES' && tacticalData && !loading && (
        <>
          <div className="rounded border border-cyan-800 bg-cyan-950/30 text-cyan-300 p-3 leading-relaxed flex gap-2">
            <Activity className="w-4 h-4 shrink-0" />
            <span>
              <strong>VQC 8.0 Dynamic Tactical Scheme Intelligence:</strong> Avaliação contínua de rotas, rotações de cobertura e proteção de passe sob atenção de vídeo nativa no Gemini 3.1 Pro Preview ancorada a marcos temporais de frame-delta.
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {tacticalMetrics.map((m) => (
              <div key={m.dimension} className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-2">
                <strong className="text-cyan-300">{dimensionLabel(m.dimension)}</strong>
                <div className="text-lg font-bold text-white">
                  {m.agreementRate !== null ? `${m.agreementRate}% de concordância` : 'Aguardando amostra'}
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full"
                    style={{ width: `${m.scorable ? (100 * m.exactMatch) / m.scorable : 0}%` }}
                  />
                </div>
                <div className="text-slate-400">
                  {m.exactMatch} acertos • {m.mismatch} divergências • {m.unclassified} não classificados
                </div>
                <p className="text-slate-500">
                  {m.scorable} avaliados de {m.samples} amostras
                </p>
              </div>
            ))}
          </div>

          <section className="rounded-lg border border-slate-800 bg-slate-900 p-4 space-y-3">
            <h2 className="text-base font-bold text-white">
              Casos de Avaliação Tática ({tacticalCases.length})
            </h2>
            {tacticalCases.length === 0 ? (
              <p className="text-slate-500">Nenhum caso registrado para esta partição.</p>
            ) : (
              <div className="space-y-2">
                {tacticalCases.map((c) => (
                  <div key={c.snapId} className="min-w-0 space-y-2 break-words rounded border border-slate-800 bg-slate-950 p-3">
                    <div className="flex justify-between flex-wrap gap-2 items-center">
                      <strong className="text-cyan-300">{c.snapId}</strong>
                      <span className="text-slate-400">
                        Citações de Frame-Delta: <strong className="text-white">{c.frameDeltaCitationsCount}</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      <div className="border border-slate-800 rounded p-2">
                        <span className="text-slate-400">Pass Concept:</span>
                        <div>Treinador: <strong className="text-emerald-300">{c.coachPassConcept}</strong></div>
                        <div>Modelo: <strong className={c.passConceptMatch ? 'text-emerald-300' : 'text-rose-300'}>{c.modelPassConcept}</strong></div>
                      </div>
                      <div className="border border-slate-800 rounded p-2">
                        <span className="text-slate-400">Coverage Call:</span>
                        <div>Treinador: <strong className="text-emerald-300">{c.coachCoverage}</strong></div>
                        <div>Modelo: <strong className={c.coverageMatch ? 'text-emerald-300' : c.coverageFamilyMatch ? 'text-amber-300' : 'text-rose-300'}>{c.modelCoverage}</strong></div>
                      </div>
                      <div className="border border-slate-800 rounded p-2">
                        <span className="text-slate-400">Pass Protection:</span>
                        <div>Treinador: <strong className="text-emerald-300">{c.coachProtection}</strong></div>
                        <div>Modelo: <strong className={c.protectionMatch ? 'text-emerald-300' : 'text-rose-300'}>{c.modelProtection}</strong></div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};
