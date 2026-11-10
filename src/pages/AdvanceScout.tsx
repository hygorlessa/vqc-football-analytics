import React, { useState, useEffect } from 'react';
import {
  Compass,
  TrendingUp,
  Target,
  ShieldAlert,
  Sparkles,
  Users,
  ChevronRight,
  RefreshCw,
  CheckCircle2
} from 'lucide-react';
import { SnapMaster, TendencyRecord, VulnerabilityRecord, PlayerProfile } from '../../server/types/football';
import { api } from '../api/client';
import { PixelFootballMascot } from '../components/copilot/PixelFootballMascot';
import { CoachCopilotDrawer } from '../components/copilot/CoachCopilotDrawer';
import { TacticalField2D } from '../components/field/TacticalField2D';
import {useLocale} from '../i18n/LocaleContext';
import { useTeamContext } from '../teams/TeamContext';
import {projectScoutPresentationP7G1041} from '../../server/football/scoutPresentationProvenanceP7G1041';
import { fill } from '../../shared/i18n';
import { Badge, Button, Card, CardHeader, EmptyState, PageHeader } from '../components/ui';

export const AdvanceScout: React.FC = () => {
  const {t: tr}=useLocale();
  const { activeTeam } = useTeamContext();
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  const [tendencies, setTendencies] = useState<TendencyRecord[]>([]);
  const [vulnerabilities, setVulnerabilities] = useState<VulnerabilityRecord[]>([]);
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedOpponent, setSelectedOpponent] = useState<string>('');
  // Only opponents the coach really has snaps for; there is no built-in example opponent.
  const opponentNames = [...new Set(snaps.map((s) => s.opponent).filter(Boolean))].sort();
  useEffect(() => {
    if (opponentNames.length > 0 && !opponentNames.includes(selectedOpponent)) setSelectedOpponent(opponentNames[0]);
  }, [opponentNames.join('|'), selectedOpponent]);
  const [copilotOpen, setCopilotOpen] = useState<boolean>(false);

  useEffect(() => {
    loadScoutData();
  }, []);

  const loadScoutData = async () => {
    try {
      setLoading(true);
      const [s, t, v, p] = await Promise.all([
        api.getSnaps(),
        api.getTendencies(),
        api.getVulnerabilities(),
        api.getPlayers()
      ]);
      setSnaps(s);
      setTendencies(t);
      setVulnerabilities(v);
      setPlayers(p);
    } catch (err) {
      console.error('Failed to load scout data:', err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-950 text-sm text-slate-400">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />
        {tr("Generating Advance Scout Intelligence Dossier...")}
      </div>
    );
  }

  const oppSnapIds = new Set(snaps.filter((s) => s.opponent === selectedOpponent).map((s) => s.snapId));
  const opponentCount = opponentNames.length;
  // A tendency or target belongs to this opponent when it says so, or when every snap it rests on is this opponent's.
  const belongsToOpponent = (r: { opponent?: string; supportingSnapIds?: string[] }) => {
    if (r.opponent) return r.opponent.trim().toLowerCase() === selectedOpponent.trim().toLowerCase();
    if (Array.isArray(r.supportingSnapIds) && r.supportingSnapIds.length > 0) return r.supportingSnapIds.every((id) => oppSnapIds.has(id));
    return opponentCount <= 1;
  };

  const oppSnaps = snaps.filter((s) => s.opponent === selectedOpponent && s.useInAnalytics === 'YES');
  // Pure read-only metadata presentation, deliberately EXCLUDED from the
  // official tendency denominator and any formation verification workflow.
  const scoutPreview = snaps
    .filter((s) => s.opponent === selectedOpponent)
    .slice(0, 8)
    .map((s) => projectScoutPresentationP7G1041(s));
  const oppTendencies = tendencies.filter((x) => x.actionable === 'YES' && belongsToOpponent(x));
  const oppVulnerabilities = vulnerabilities
    .filter((v) => (v.priority === 'PRIMARY GAME PLAN TARGET' || v.priority === 'STRONG TARGET') && belongsToOpponent(v));
  const oppPlayers = players.filter((p) => p.team === selectedOpponent);

  // The 2D field only presents what validated snaps of this opponent support.
  // With no validated snaps it is an explicit illustration, never "AI-identified".
  const known = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.trim().toUpperCase() !== 'UNKNOWN' && v.trim().toUpperCase() !== 'NONE';
  const modeOf = (values: Array<string | null | undefined>): { value: string; count: number; total: number } | undefined => {
    const counts = new Map<string, number>();
    let total = 0;
    for (const v of values) {
      if (!known(v)) continue;
      const value = v.trim();
      counts.set(value, (counts.get(value) ?? 0) + 1);
      total++;
    }
    const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return best ? { value: best[0], count: best[1], total } : undefined;
  };
  const mostFrequent = (values: Array<string | null | undefined>): string | undefined => modeOf(values)?.value;

  // Base structures come from the validated plays themselves; nothing is assumed when the film does not show it.
  const frontMode = modeOf(oppSnaps.map((s) => s.front));
  const coverageMode = modeOf(oppSnaps.map((s) => s.coverage));
  const pressureKnown = oppSnaps.filter((s) => known(s.pressureType));
  const blitzSnaps = pressureKnown.filter((s) => (s.pressureType !== '4-MAN' && s.pressureType !== 'NONE') || (typeof s.pressureCount === 'number' && s.pressureCount >= 5));
  const coverageByFormation = [...new Set(oppSnaps.map((s) => s.formationFamily).filter(known))]
    .map((family) => {
      const m = modeOf(oppSnaps.filter((s) => s.formationFamily === family).map((s) => s.coverage));
      return m && m.total >= 3 ? { family, ...m } : null;
    })
    .filter((x): x is { family: string; value: string; count: number; total: number } => x !== null)
    .sort((a, b) => b.total - a.total)
    .slice(0, 6);

  const fieldIllustrative = oppSnaps.length === 0 || !frontMode || !coverageMode;
  const fieldFormation = mostFrequent(oppSnaps.map((s) => s.formation));
  const fieldPlayType = mostFrequent(oppSnaps.map((s) => s.playType));
  const fieldRunFamily = mostFrequent(oppSnaps.filter((s) => s.playType === 'RUN').map((s) => s.runFamily));
  const fieldPassConcept = mostFrequent(oppSnaps.filter((s) => s.playType === 'PASS').map((s) => s.passConcept));
  const baseCoverage = coverageMode?.value ?? 'COVER 3 SKY';
  const baseFront = frontMode?.value ?? 'OVER';

  const evidenceFields: Array<[keyof (typeof scoutPreview)[number]['fieldEvidence'], string]> = [
    ['geometryFamily', tr('Formation family')],
    ['distribution', tr('Receiver distribution')],
    ['backfield', tr('Backfield')],
    ['strengthSide', tr('Strength side')],
    ['attachedSurface', tr('Attached surface')],
    ['personnel', tr('Personnel')],
    ['motion', tr('Motion')],
    ['coverage', tr('Coverage')]
  ];

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 pb-28 sm:p-8 sm:pb-28">
        <PageHeader
          title={selectedOpponent || tr('Advance Scout')}
          subtitle={selectedOpponent ? fill(tr('Defensive identity, built only from {n} validated plays'), { n: oppSnaps.length }) : tr('Upload film and finish the audit to build a dossier.')}
          actions={
            <>
              <label className="flex items-center gap-2 text-sm text-slate-400">
                <span className="sr-only sm:not-sr-only">{tr('Opponent')}</span>
                <select
                  value={selectedOpponent}
                  onChange={(e) => setSelectedOpponent(e.target.value)}
                  className="min-h-10 rounded-xl border border-white/15 bg-slate-900 px-3 py-2 text-sm font-medium text-white"
                >
                  {opponentNames.length === 0 && <option value="">—</option>}
                  {opponentNames.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              <Button variant="primary" onClick={() => setCopilotOpen(true)} icon={<PixelFootballMascot size="sm" mood={copilotOpen ? 'celebrating' : 'idle'} />} title={tr('Ask Coach Pigskin')}>
                {tr('Ask Coach Pigskin')}
              </Button>
            </>
          }
        />

        {opponentNames.length === 0 && (
          <Card>
            <EmptyState icon={<Compass className="h-10 w-10" />} title={tr('No opponent with validated plays yet')} hint={tr('Upload film and finish the audit to build a dossier.')} />
          </Card>
        )}

        {opponentNames.length > 0 && (
          <>
            {/* 1. What they do */}
            <Card>
              <CardHeader title={tr('What they do')} subtitle={tr('The base structures seen most often')} icon={<Compass className="h-4 w-4" />} />
              <div className="grid gap-4 sm:grid-cols-3">
                {[
                  { label: tr('Main front'), value: frontMode?.value, hint: frontMode ? fill(tr('{c} of {n} plays'), { c: frontMode.count, n: frontMode.total }) : tr('Not enough clear plays') },
                  { label: tr('Main coverage'), value: coverageMode?.value, hint: coverageMode ? fill(tr('{c} of {n} plays'), { c: coverageMode.count, n: coverageMode.total }) : tr('Not enough clear plays') },
                  {
                    label: tr('Pressure'),
                    value: pressureKnown.length ? `${Math.round((blitzSnaps.length / pressureKnown.length) * 100)}%` : undefined,
                    hint: pressureKnown.length ? fill(tr('{b} of {d} plays with 5+ rushers'), { b: blitzSnaps.length, d: pressureKnown.length }) : tr('Not enough clear plays')
                  }
                ].map((m) => (
                  <div key={m.label} className="rounded-xl border border-white/10 bg-slate-950/40 p-4">
                    <div className="text-sm font-medium text-slate-400">{m.label}</div>
                    <div className="mt-1 text-xl font-semibold text-white">{m.value ?? '—'}</div>
                    <div className="mt-1 text-sm text-slate-400">{m.hint}</div>
                  </div>
                ))}
              </div>

              {coverageByFormation.length > 0 && (
                <div className="mt-5">
                  <h3 className="text-sm font-semibold text-slate-200">{tr('Coverage by formation')}</h3>
                  <p className="mt-0.5 text-sm text-slate-400">{tr('How the secondary lines up against each offensive look (3+ plays)')}</p>
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {coverageByFormation.map((row) => (
                      <li key={row.family} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/40 px-4 py-2.5 text-sm">
                        <span className="font-medium text-slate-200">{row.family}</span>
                        <span className="text-slate-400"><strong className="text-white">{row.value}</strong> · {fill(tr('{c} of {n} plays'), { c: row.count, n: row.total })}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Tactical field: structure and legend */}
              <div className="mt-5">
                <TacticalField2D
                  baseFront={baseFront}
                  baseCoverage={baseCoverage}
                  baseOffensivePersonnel={mostFrequent(oppSnaps.map((s) => s.offensivePersonnel)) ?? '11P'}
                  baseDefensivePersonnel={mostFrequent(oppSnaps.map((s) => s.defensivePersonnel)) ?? '4-2-5 NICKEL'}
                  defenseTeam={selectedOpponent}
                  offenseTeam={activeTeam?.name}
                  customRoster={players}
                  formation={fieldFormation}
                  formationFamily={mostFrequent(oppSnaps.map((s) => s.formationFamily))}
                  backfield={mostFrequent(oppSnaps.map((s) => s.backfield))}
                  strength={mostFrequent(oppSnaps.map((s) => s.strength))}
                  playType={fieldPlayType}
                  passConcept={fieldPassConcept}
                  runFamily={fieldRunFamily}
                  illustrative={fieldIllustrative}
                  title="Campinho Tático 2D — Estrutura Base & Trajetórias"
                  subtitle={fieldIllustrative
                    ? 'Exemplo ilustrativo: ainda não há snaps validados deste adversário, então nada aqui vem de vídeo ou IA'
                    : `Formação mais frequente nos ${oppSnaps.length} snaps validados, com rotas e caminhos de corrida projetados`}
                />
              </div>
            </Card>

            {/* 2. When they do it */}
            <Card>
              <CardHeader title={tr('When they do it')} subtitle={tr('Tendencies that repeat in specific situations')} icon={<TrendingUp className="h-4 w-4" />} />
              {oppTendencies.length === 0 ? (
                <EmptyState icon={<TrendingUp className="h-8 w-8" />} title={tr('No strong tendencies yet')} hint={tr('They appear as more plays are validated.')} />
              ) : (
                <ul className="space-y-3">
                  {oppTendencies.slice(0, 3).map((x) => (
                    <li key={x.tendencyId} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/40 p-4">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white">{x.scoutStatement}</p>
                        <p className="mt-1 text-sm text-slate-400">
                          {fill(tr('{n} of {d} plays ({r}%)'), { n: x.numeratorN, d: x.denominatorN, r: (x.rate * 100).toFixed(0) })} · {fill(tr('baseline {b}%'), { b: (x.baselineRate * 100).toFixed(0) })}
                        </p>
                      </div>
                      <Badge tone="success">{fill(tr('{lift}x above average'), { lift: x.lift })}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* 3. Who they rely on */}
            <Card>
              <CardHeader title={tr('Who they rely on')} icon={<Users className="h-4 w-4" />} />
              {oppPlayers.length === 0 ? (
                <EmptyState icon={<Users className="h-8 w-8" />} title={tr('No key players registered for this opponent.')} />
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  {oppPlayers.map((p) => (
                    <li key={p.playerKey} className="rounded-xl border border-white/10 bg-slate-950/40 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-white">#{p.jerseyNo} {p.playerName} ({p.role})</span>
                        <Badge tone="accent">{p.positionGroup}</Badge>
                      </div>
                      <p className="mt-2 text-sm text-slate-300">{p.primaryTendency}</p>
                      {p.exploitNote && (
                        <p className="mt-2 border-t border-white/10 pt-2 text-sm text-emerald-300"><strong className="font-medium">{tr('Exploit:')}</strong> {p.exploitNote}</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* 4. Where they break and how we attack */}
            <Card>
              <CardHeader title={tr('Where they break and how we attack')} icon={<Target className="h-4 w-4" />} />
              {oppVulnerabilities.length === 0 ? (
                <EmptyState icon={<Target className="h-8 w-8" />} title={tr('No confirmed targets yet')} hint={tr('Targets are only declared after recurring, verified breakdowns.')} />
              ) : (
                <ul className="space-y-3">
                  {oppVulnerabilities.map((v) => (
                    <li key={v.vulnerabilityId} className="space-y-3 rounded-xl border border-white/10 bg-slate-950/40 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white">{tr('Target')}: {v.playerOrStructure}</span>
                        <Badge tone="accent">{fill(tr('Priority {vps}/20'), { vps: v.vps })}</Badge>
                      </div>
                      <div className="grid gap-3 border-t border-white/10 pt-3 text-sm text-slate-300 sm:grid-cols-3">
                        <div><span className="mb-0.5 block text-xs font-medium uppercase tracking-wide text-slate-500">{tr('How to induce')}</span>{v.inductionMethod}</div>
                        <div><span className="mb-0.5 block text-xs font-medium uppercase tracking-wide text-cyan-300">{tr('Our primary attack')}</span>{v.primaryAttack}</div>
                        <div><span className="mb-0.5 block text-xs font-medium uppercase tracking-wide text-emerald-300">{tr('Our counter')}</span>{v.counter}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            {/* P7-G10.41: provisional field-level provenance preview, collapsed by default.
                Does not alter tendencies, classification, saved snaps or coaching references;
                never conflates AI hypotheses and verified ground truth. */}
            <section className="rounded-2xl border border-amber-400/20 bg-amber-500/5" aria-label="Provisional scout formation provenance">
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4">
                  <span>
                    <span className="block text-sm font-semibold text-amber-200">{tr('Formation evidence preview (AI hypotheses)')}</span>
                    <span className="mt-0.5 block text-sm text-slate-400">
                      {tr('Read-only. Not reviewed by a coach, not a tendency and not used in game-plan statistics. Unknown means there is not enough independent evidence.')}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-slate-300 group-open:hidden">{fill(tr('Show {n} plays'), { n: scoutPreview.length })}</span>
                  <span className="hidden shrink-0 rounded-full bg-white/5 px-3 py-1 text-xs font-medium text-slate-300 group-open:inline">{tr('Hide')}</span>
                </summary>
                <div className="space-y-3 border-t border-white/10 p-5">
                  {scoutPreview.length === 0 && <p className="text-sm text-slate-400">{tr('No snaps available for this opponent.')}</p>}
                  {scoutPreview.map((report) => (
                    <div key={report.snapId} className="space-y-3 rounded-xl border border-white/10 bg-slate-950/50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white">Snap {report.snapId}</span>
                        <Badge tone="warning">{report.state === 'CURRENT_AI_GEOMETRY_ONLY' ? tr('AI provisional') : tr('Evidence not established')}</Badge>
                      </div>
                      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                        {evidenceFields.map(([fieldName, label]) => {
                          const field = report.fieldEvidence[fieldName];
                          return (
                            <div key={String(fieldName)} className="rounded-lg border border-white/10 p-2.5">
                              <div className="text-xs text-slate-500">{label}</div>
                              <div className="text-sm font-semibold text-slate-200">{field.value}</div>
                              <div className="text-xs text-slate-500">{field.source === 'FORMATION_VERIFIER' ? fill(tr('Model claim · frame {f}'), { f: field.evidenceFrameIndices.join(', ') }) : tr('Not established')}</div>
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-xs text-slate-500">{fill(tr('Not verified by a coach · source: {s}'), { s: report.inputSource })}</p>
                    </div>
                  ))}
                </div>
              </details>
            </section>
          </>
        )}
      </div>
      {/* Floating Mascot Launcher */}
      {!copilotOpen && (
        <button
          type="button"
          onClick={() => setCopilotOpen(true)}
          className="fixed bottom-6 right-6 p-3 bg-slate-900/95 hover:bg-slate-800/95 border-2 border-cyan-500 hover:border-cyan-400 rounded-2xl shadow-[0_0_30px_rgba(6,182,212,0.4)] flex items-center gap-3 transition-all hover:scale-105 active:scale-95 z-40 group select-none backdrop-blur-md"
          title="Fale com Coach Pigskin"
        >
          <PixelFootballMascot size="md" mood="idle" />
          <div className="text-left pr-2 hidden sm:block">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-black text-white uppercase tracking-wider">Coach Pigskin</span>
              <span className="px-1 py-0.2 bg-cyan-950 border border-cyan-800 text-[8px] text-cyan-300 font-bold rounded">AI</span>
            </div>
            <span className="text-[10px] text-cyan-400 block font-normal">Tire dúvidas com o Copiloto</span>
          </div>
        </button>
      )}

      {/* Copilot Drawer */}
      <CoachCopilotDrawer
        isOpen={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        opponent={selectedOpponent}
        snaps={oppSnaps}
        tendencies={oppTendencies}
        vulnerabilities={oppVulnerabilities}
      />
    </div>
  );
};
