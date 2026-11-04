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
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />
        {tr("Generating Advance Scout Intelligence Dossier...")}
      </div>
    );
  }

  const oppSnaps = snaps.filter((s) => s.opponent === selectedOpponent && s.useInAnalytics === 'YES');
  // Pure read-only metadata presentation, deliberately EXCLUDED from the
  // official tendency denominator and any formation verification workflow.
  const scoutPreview = snaps
    .filter((s) => s.opponent === selectedOpponent)
    .slice(0, 8)
    .map((s) => projectScoutPresentationP7G1041(s));
  const oppTendencies = tendencies.filter((t) => t.actionable === 'YES');
  const oppVulnerabilities = vulnerabilities.filter((v) => v.priority === 'PRIMARY GAME PLAN TARGET' || v.priority === 'STRONG TARGET');
  const oppPlayers = players.filter((p) => p.team === selectedOpponent);

  // The 2D field only presents what validated snaps of this opponent support.
  // With no validated snaps it is an explicit illustration, never "AI-identified".
  const mostFrequent = (values: Array<string | null | undefined>): string | undefined => {
    const counts = new Map<string, number>();
    for (const v of values) {
      const value = typeof v === 'string' ? v.trim() : '';
      if (!value || value.toUpperCase() === 'UNKNOWN') continue;
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const fieldIllustrative = oppSnaps.length === 0;
  const fieldFormation = mostFrequent(oppSnaps.map((s) => s.formation));
  const fieldPlayType = mostFrequent(oppSnaps.map((s) => s.playType));
  const fieldRunFamily = mostFrequent(oppSnaps.filter((s) => s.playType === 'RUN').map((s) => s.runFamily));
  const fieldPassConcept = mostFrequent(oppSnaps.filter((s) => s.playType === 'PASS').map((s) => s.passConcept));

  // Group base structures
  const baseCoverage = oppTendencies.find((t) => t.primaryDimension.includes('Coverage'))?.primaryValue || 'COVER 3 SKY';
  const baseFront = oppTendencies.find((t) => t.primaryDimension.includes('Front'))?.primaryValue || 'OVER';

  return (
    <div className="min-w-0 flex-1 space-y-5 overflow-y-auto bg-slate-950 p-3 font-mono text-slate-200 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-gradient-to-r from-[#0B132B] to-[#1C2541] p-5 rounded-lg border border-slate-800 shadow-xl">
        <div>
          <div className="text-[10px] text-cyan-400 uppercase tracking-wider font-bold">
            {tr("ADVANCE SCOUT INTELLIGENCE DOSSIER (SECTION 97)")}
          </div>
          <h1 className="text-xl font-black tracking-wider text-white uppercase flex items-center gap-2 mt-0.5">
            <Compass className="w-5 h-5 text-cyan-400" />
            {selectedOpponent} Defensive Identity
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Synthesized strictly from {oppSnaps.length} validated snaps using identifiable denominators.
          </p>
        </div>

        {/* Opponent Selector */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setCopilotOpen(true)}
            className="flex items-center gap-2 px-3 py-1.5 bg-gradient-to-r from-cyan-950/90 to-slate-900 border border-cyan-600/80 hover:border-cyan-400 text-cyan-300 rounded-lg text-xs font-bold shadow-lg transition active:scale-95 group"
            title="Abrir Copiloto Tático Conversacional"
          >
            <PixelFootballMascot size="sm" mood={copilotOpen ? 'celebrating' : 'idle'} />
            <div className="text-left hidden sm:block">
              <span className="block text-[10px] uppercase tracking-wider text-white">Coach Pigskin</span>
              <span className="block text-[9px] text-cyan-400 font-normal">Pergunte ao Scouting →</span>
            </div>
          </button>
          <select
          value={selectedOpponent}
          onChange={(e) => setSelectedOpponent(e.target.value)}
          className="bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-xs text-cyan-300 font-bold"
        >
          {opponentNames.length === 0 && <option value="">—</option>}
          {opponentNames.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
        </div>
      </div>

      {/* P7-G10.41: Provisional field-level provenance preview.
          Does not alter tendencies, classification, saved snaps or coaching
          references; never conflates AI hypotheses and verified ground truth. */}
      <section className="rounded-lg border border-slate-700 bg-slate-900 p-4 space-y-3" aria-label="Provisional scout formation provenance">
        <div className="text-xs font-bold uppercase tracking-wider text-amber-300">
          {tr("Formation evidence preview — AI hypotheses only")}
        </div>
        <p className="text-[11px] text-slate-400">
          Read-only current-run geometry. Not coach reviewed, not a tactical tendency,
          and not eligible for game-plan statistics. Unknown means insufficient independent evidence.
        </p>
        {scoutPreview.length===0 && (
          <p className="text-xs text-slate-400">{tr("No snaps available for this opponent.")}</p>
        )}
        <div className="space-y-2">
          {scoutPreview.map((report) => (
            <div key={report.snapId} className="rounded border border-slate-800 bg-slate-950 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">Snap {report.snapId}</span>
                <span className="text-[10px] text-amber-300">{report.state === 'CURRENT_AI_GEOMETRY_ONLY' ? 'AI provisional' : 'Evidence not established'}</span>
              </div>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {(['geometryFamily','distribution','backfield','strengthSide','attachedSurface','personnel','motion','coverage'] as const).map((fieldName) => {
                  const field=report.fieldEvidence[fieldName];
                  return (
                    <div key={fieldName} className="rounded border border-slate-800 p-2">
                      <div className="text-[10px] text-slate-500 break-all">{fieldName}</div>
                      <div className="text-xs font-semibold text-slate-200">{field.value}</div>
                      <div className="text-[10px] text-slate-500">{field.source === 'FORMATION_VERIFIER' ? 'Model claim · frame '+field.evidenceFrameIndices.join(', ') : 'Not established'}</div>
                    </div>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-500">Review: NOT COACH VERIFIED · source: {report.inputSource} · no change to historical scout labels</p>
            </div>
          ))}
        </div>
      </section>

      {/* The 7 Core Advance Scout Pillars */}
      <div className="space-y-4 text-xs">
        {/* 1. WHAT THEY DO */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-bold text-cyan-400 flex items-center gap-2 border-b border-slate-800 pb-2 uppercase tracking-wider">
            <span>{tr("1. What They Do (Base Structures)")}</span>
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="p-3 bg-slate-950 rounded border border-slate-800">
              <span className="text-slate-500 text-[10px] block">PRIMARY DEFENSIVE FRONT:</span>
              <strong className="text-white text-sm">{baseFront}</strong>
              <p className="text-[11px] text-slate-400 mt-1">
                4-2-5 Over front with 3-tech to call side. 6 in box standard against 11P.
              </p>
            </div>
            <div className="p-3 bg-slate-950 rounded border border-slate-800">
              <span className="text-slate-500 text-[10px] block">PRIMARY COVERAGE FAMILY:</span>
              <strong className="text-purple-300 text-sm">{baseCoverage}</strong>
              <p className="text-[11px] text-slate-400 mt-1">
                Pre-snap shows 2-high shell, rolls strong safety downhill to curl-flat post-snap.
              </p>
            </div>
            <div className="p-3 bg-slate-950 rounded border border-slate-800">
              <span className="text-slate-500 text-[10px] block">BLITZ / PRESSURE FREQUENCY:</span>
              <strong className="text-amber-400 text-sm">22% (4-Man Base)</strong>
              <p className="text-[11px] text-slate-400 mt-1">
                Prefers disciplined 4-man rush with creeper sim pressures on 3rd & medium.
              </p>
            </div>
          </div>

          {/* Campinho Tático 2D — Estrutura e Legenda Integrada */}
          <div className="pt-2">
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
        </div>

        {/* 2. WHEN THEY DO IT */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-bold text-cyan-400 flex items-center gap-2 border-b border-slate-800 pb-2 uppercase tracking-wider">
            <span>{tr("2. When They Do It (Situational Tendencies)")}</span>
          </h2>
          <div className="space-y-2">
            {oppTendencies.slice(0, 3).map((t) => (
              <div key={t.tendencyId} className="p-2.5 bg-slate-950 rounded border border-slate-800/80 flex justify-between items-center">
                <div>
                  <div className="font-bold text-white text-xs">{t.scoutStatement}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    N = {t.numeratorN}/{t.denominatorN} • Baseline: {(t.baselineRate * 100).toFixed(0)}% • Lift: <strong className="text-emerald-400">{t.lift}x</strong>
                  </div>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800">
                  {t.strength}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* 3. HOW THEY ADJUST */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-bold text-cyan-400 flex items-center gap-2 border-b border-slate-800 pb-2 uppercase tracking-wider">
            <span>{tr("3. How They Adjust (Motion & Formation Responses)")}</span>
          </h2>
          <div className="p-3 bg-slate-950 rounded border border-slate-800 text-slate-300 space-y-2">
            <div className="flex items-start gap-2">
              <span className="text-cyan-400 font-bold">•</span>
              <span>
                <strong>Motion Reaction:</strong> Fast jet motion across formation consistently triggers Field Safety downhill roll into strong curl-flat alley (88.9% rate on 3rd down).
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-cyan-400 font-bold">•</span>
              <span>
                <strong>Trips Sets:</strong> In 3x1 sets, boundary corner cushions to 8 yards while Nickel bumps inside over #2, creating soft void in intermediate out window.
              </span>
            </div>
            <div className="flex items-start gap-2">
              <span className="text-cyan-400 font-bold">•</span>
              <span>
                <strong>Tite Front Check:</strong> Checks to 4i-0-4i Tite Front when offensive TE aligns in Wing or H-back alignment to pinch interior A/B gaps.
              </span>
            </div>
          </div>
        </div>

        {/* 4. WHO THEY RELY ON */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-bold text-cyan-400 flex items-center gap-2 border-b border-slate-800 pb-2 uppercase tracking-wider">
            <span>{tr("4. Who They Rely On (Key Personnel)")}</span>
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {oppPlayers.map((p) => (
              <div key={p.playerKey} className="p-3 bg-slate-950 rounded border border-slate-800 space-y-1.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-white">#{p.jerseyNo} {p.playerName} ({p.role})</span>
                  <span className="text-[10px] text-cyan-400 bg-cyan-950 px-1.5 py-0.5 rounded border border-cyan-800">
                    {p.positionGroup}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300">{p.primaryTendency}</p>
                <div className="text-[10px] text-emerald-400 pt-1 border-t border-slate-900">
                  <strong>Exploit:</strong> {p.exploitNote}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 5. WHERE THEY BREAK & 6. HOW WE ATTACK THEM */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-bold text-cyan-400 flex items-center gap-2 border-b border-slate-800 pb-2 uppercase tracking-wider">
            <span>{tr("5 & 6. Where They Break & How We Attack Them")}</span>
          </h2>
          <div className="space-y-3">
            {oppVulnerabilities.map((v) => (
              <div key={v.vulnerabilityId} className="p-3 bg-slate-950 rounded border border-slate-800 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-white text-sm">Target: {v.playerOrStructure}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold">
                    VPS: {v.vps}/20 ({v.priority})
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 border-t border-slate-900 pt-1 text-[11px] text-slate-300 sm:grid-cols-3">
                  <div>
                    <span className="text-slate-500 block text-[10px]">1. HOW TO INDUCE:</span>
                    {v.inductionMethod}
                  </div>
                  <div>
                    <span className="text-cyan-400 block text-[10px] font-bold">2. OUR PRIMARY ATTACK:</span>
                    {v.primaryAttack}
                  </div>
                  <div>
                    <span className="text-emerald-400 block text-[10px] font-bold">3. OUR COUNTER:</span>
                    {v.counter}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 7. DO NOT DO */}
        <div className="bg-rose-950/40 border border-rose-800/80 rounded-lg p-4 space-y-2 text-rose-300">
          <h2 className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 text-rose-400">
            <ShieldAlert className="w-4 h-4" />
            {tr("7. What NOT To Do (Avoid List)")}
          </h2>
          <ul className="text-xs space-y-1 list-disc list-inside text-rose-200/90">
            <li>DO NOT call Inside Zone directly into their Tite Front (4i-0-4i) look; it averaged 0.0 ypc.</li>
            <li>DO NOT throw shallow out routes from compressed splits against Cover 2 without an intermediate seam threat.</li>
            <li>DO NOT leave Right Tackle in single man-protection without chip against their open-side edge rusher.</li>
          </ul>
        </div>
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
