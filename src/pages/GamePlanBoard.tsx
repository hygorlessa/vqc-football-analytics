import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  ShieldAlert,
  Flame,
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ArrowRight,
  RefreshCw,
  Edit3,
  Trash2,
  FolderOpen,
  Calendar,
  Compass,
  Sliders,
  X
} from 'lucide-react';
import { api } from '../api/client';
import { fill } from '../../shared/i18n';
import {useLocale} from '../i18n/LocaleContext';
import { useTeamContext } from '../teams/TeamContext';
import { useAuth } from '../auth/AuthContext';
import { CUSTOM_DESIGNS_BASE, readScopedList, scopedStorageKey, writeScopedList } from '../components/playbook/customPlayStore';
import { FormationCounterCardView } from '../components/FormationCounterCardView';
import { FormationCounterCard, DefensiveFront, CoverageCall } from '../../server/types/football';

export const GamePlanBoard: React.FC = () => {
  const {t: tr}=useLocale();
  const [gamePlan, setGamePlan] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'cards' | 'situational' | 'designer' | 'formation-matrix'>('formation-matrix');
  const [customPlays, setCustomPlays] = useState<any[]>([]);

  // Formation Counter Matrix State: always scoped to the signed-in coach's active team.
  const { activeTeam } = useTeamContext();
  const teamId = activeTeam?.teamId ?? '';
  const [opponents, setOpponents] = useState<string[]>([]);
  const [opponent, setOpponent] = useState<string>('');
  const [matrixCards, setMatrixCards] = useState<FormationCounterCard[]>([]);
  const [activePlaybookId, setActivePlaybookId] = useState<string | null>(null);
  const [matrixLoading, setMatrixLoading] = useState<boolean>(false);
  const [matrixError, setMatrixError] = useState<string | null>(null);

  // Check Override Modal/Drawer State
  const [editingCard, setEditingCard] = useState<FormationCounterCard | null>(null);
  const [overrideFront, setOverrideFront] = useState<DefensiveFront>('OVER');
  const [overrideCoverage, setOverrideCoverage] = useState<CoverageCall>('2-READ / PALMS');
  const [overrideNotes, setOverrideNotes] = useState<string>('');
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [saveIsError, setSaveIsError] = useState<boolean>(false);

  // Prancheta local escopada por usuário + equipe (a chave legada compartilhada só é lida na importação).
  const { user } = useAuth();
  const customPlaysKey = scopedStorageKey(CUSTOM_DESIGNS_BASE, user?.uid, teamId);

  useEffect(() => {
    const load = () => setCustomPlays(readScopedList<any>(localStorage, customPlaysKey));
    load();
    window.addEventListener('vqc:play-design-saved', load);
    return () => window.removeEventListener('vqc:play-design-saved', load);
  }, [customPlaysKey]);

  const handleDeleteCustomPlay = (id: string) => {
    const updated = customPlays.filter(p => p.id !== id);
    setCustomPlays(updated);
    writeScopedList(localStorage, customPlaysKey, updated);
  };

  const loadMatrix = async (tId: string, opp: string) => {
    try {
      setMatrixLoading(true);
      setMatrixError(null);
      const res = await api.getFormationCounterMatrix(tId, opp);
      setMatrixCards(res.cards || []);
      setActivePlaybookId(res.activePlaybookId);
    } catch (err: any) {
      setMatrixError(err.message || tr('Falha ao carregar Matriz de Formações'));
    } finally {
      setMatrixLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    api.getOpponents()
      .then((list) => {
        if (cancelled) return;
        const names = [...new Set(list.map((o) => o.name).filter(Boolean))].sort();
        setOpponents(names);
        setOpponent((current) => (current && names.includes(current) ? current : names[0] ?? ''));
      })
      .catch(() => { if (!cancelled) setOpponents([]); });
    return () => { cancelled = true; };
  }, [teamId]);

  useEffect(() => {
    loadGamePlan();
    if (teamId && opponent) {
      loadMatrix(teamId, opponent);
    } else {
      setMatrixCards([]);
      setActivePlaybookId(null);
    }
  }, [teamId, opponent]);

  const loadGamePlan = async () => {
    try {
      setLoading(true);
      const data = await api.getGamePlan();
      setGamePlan(data);
    } catch (err) {
      console.error('Failed to load game plan:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleOpenEdit = (card: FormationCounterCard) => {
    setEditingCard(card);
    setOverrideFront(card.checkedFront);
    setOverrideCoverage(card.checkedCoverage);
    setOverrideNotes(card.coachingCheckNote || '');
    setSaveStatus(null);
  };

  const handleSaveCheckOverride = async () => {
    if (!editingCard) return;
    try {
      setSaveIsError(false);
      setSaveStatus(tr('Salvando...'));
      // Playbook ids are scoped to the team; a team without a defensive playbook gets its own default.
      const playbookId = activePlaybookId || 'PB-DEFENSE-BASE';
      const newRule = {
        ruleId: `RULE-${editingCard.formationKey}`,
        teamId,
        playbookId,
        opponentFormationFamily: editingCard.formationFamily,
        primaryDefensiveCallId: `CALL-${overrideFront}-${overrideCoverage}`,
        coverageCheck: overrideCoverage,
        runFitAlertNotes: overrideNotes,
        priorityOrder: 1
      };

      await api.saveFormationCounterRules(teamId, playbookId, [newRule as any]);
      setSaveStatus(tr('Cheque atualizado com sucesso!'));
      await loadMatrix(teamId, opponent);
      setTimeout(() => {
        setEditingCard(null);
        setSaveStatus(null);
      }, 1000);
    } catch (err: any) {
      setSaveIsError(true);
      setSaveStatus(fill(tr('Erro: {message}'), { message: err.message || tr('Falha ao salvar') }));
    }
  };

  if (loading || !gamePlan) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />
        {tr("Synthesizing Tactical Game Plan Board...")}
      </div>
    );
  }

  const { attackCards, alertCards, avoidCards, situationalSections } = gamePlan;

  return (
    <div className="w-full min-w-0 flex-none space-y-5 overflow-visible bg-slate-950 p-3 font-mono text-slate-200 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:p-6">
      {/* Header */}
      <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-400" />
            {tr("Matriz de Contragolpe & Game Plan Board")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {tr('Mapeamento sistemático de formações adversárias, cheques de playbook e gaps de corrida.')}
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 rounded border border-slate-800 bg-slate-950 p-2 text-xs">
          <button
            onClick={() => setActiveTab('formation-matrix')}
            className={`px-3 py-1.5 rounded transition flex items-center gap-1.5 ${
              activeTab === 'formation-matrix'
                ? 'bg-indigo-950 text-indigo-300 border border-indigo-700 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5 text-indigo-400" />
            <span>{fill(tr('Matriz de Formações ({count})'), { count: matrixCards.length })}</span>
          </button>
          <button
            onClick={() => setActiveTab('cards')}
            className={`px-3 py-1.5 rounded transition ${
              activeTab === 'cards'
                ? 'bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {tr("Attack / Alert / Avoid Cards")}
          </button>

          <button
            onClick={() => setActiveTab('situational')}
            className={`px-3 py-1.5 rounded transition ${
              activeTab === 'situational'
                ? 'bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {tr("Situational Call Sheet Matrix")}
          </button>

          <button
            onClick={() => setActiveTab('designer')}
            className={`px-3 py-1.5 rounded transition flex items-center gap-1.5 ${
              activeTab === 'designer'
                ? 'bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5 text-emerald-400" />
            <span>{fill(tr('Prancheta Tática ({count})'), { count: customPlays.length })}</span>
          </button>
        </div>
      </div>

      {/* TAB 1: FORMATION COUNTER-MATRIX */}
      {activeTab === 'formation-matrix' && (
        <div className="space-y-6">
          {/* Controls Bar: Opponent & Team selection */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-900/80 border border-slate-800 p-4 rounded-xl">
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400 font-semibold uppercase">{tr('Adversário:')}</span>
              <select
                value={opponent}
                onChange={(e) => setOpponent(e.target.value)}
                disabled={opponents.length === 0}
                className="bg-slate-800 border border-slate-700 text-white text-xs rounded-lg px-3 py-2 outline-none focus:ring-1 focus:ring-indigo-500 font-sans"
              >
                {opponents.length === 0 && <option value="">{tr('Nenhum adversário cadastrado')}</option>}
                {opponents.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>

            {/* KPI Summary Cards */}
            <div className="flex flex-wrap items-center gap-4 text-xs font-sans">
              <div className="bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700">
                <span className="text-slate-400 block text-[10px] uppercase">{tr('Formações Únicas')}</span>
                <span className="text-white font-extrabold text-sm">{matrixCards.length}</span>
              </div>
              <div className="bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700">
                <span className="text-slate-400 block text-[10px] uppercase">{tr('Top Look de Corrida')}</span>
                <span className="text-emerald-400 font-bold text-xs">
                  {matrixCards.find(c => c.runPassRatio.runPct >= 50)?.formationFamily || 'N/A'}
                </span>
              </div>
              <div className="bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700">
                <span className="text-slate-400 block text-[10px] uppercase">{tr('Alertas de Caixa Leve')}</span>
                <span className="text-amber-400 font-bold text-xs">
                  {matrixCards.filter(c => c.boxAdvantageStatus === 'LIGHT_BOX').length}
                </span>
              </div>
            </div>
          </div>

          {matrixError && (
            <div className="p-4 rounded-lg bg-rose-950 border border-rose-700 text-rose-200 text-xs font-sans">
              ❌ {matrixError}
            </div>
          )}

          {matrixLoading ? (
            <div className="py-16 text-center text-slate-400 text-xs">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-indigo-400" />
              {tr('Calculando tendências por formação e cheques de playbook...')}
            </div>
          ) : matrixCards.length === 0 ? (
            <div className="py-16 text-center text-slate-500 text-xs bg-slate-900/40 rounded-xl border border-slate-800">
              {fill(tr('Nenhum snap auditado encontrado para o adversário "{opponent}".'), { opponent })}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 font-sans">
              {matrixCards.map((card) => (
                <FormationCounterCardView
                  key={card.cardId}
                  card={card}
                  onEditCheck={handleOpenEdit}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Check Override Drawer / Modal */}
      {editingCard && (
        <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-lg w-full p-6 shadow-2xl space-y-4 font-sans">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-lg font-bold text-white">
                  {tr('Ajustar Cheque Defensivo')}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {tr('Formação:')} <span className="text-indigo-400 font-semibold">{editingCard.personnel} {editingCard.formationFamily} {editingCard.strength}</span>
                </p>
              </div>
              <button
                onClick={() => setEditingCard(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="text-slate-300 font-semibold block mb-1">{tr('Front Defensivo:')}</label>
                <select
                  value={overrideFront}
                  onChange={(e) => setOverrideFront(e.target.value as DefensiveFront)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white outline-none focus:ring-1 focus:ring-indigo-500"
                >
                  <option value="OVER">{`OVER (${tr('3-Tech ao lado forte')})`}</option>
                  <option value="UNDER">{`UNDER (${tr('3-Tech ao lado fraco')})`}</option>
                  <option value="TITE">{`TITE / MINT (${tr('4i nos dois B-Gaps')})`}</option>
                  <option value="BEAR">BEAR (Covering Centers & Guards)</option>
                  <option value="ODD">ODD (3-4 Base)</option>
                  <option value="EVEN">{`EVEN (${tr('4-Man Front Simétrico')})`}</option>
                </select>
              </div>

              <div>
                <label className="text-slate-300 font-semibold block mb-1">{tr('Cheque de Cobertura:')}</label>
                <select
                  value={overrideCoverage}
                  onChange={(e) => setOverrideCoverage(e.target.value as CoverageCall)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white outline-none focus:ring-1 focus:ring-indigo-500"
                >
                  <option value="2-READ / PALMS">2-READ / PALMS (Match Coverage #2 out/vert)</option>
                  <option value="COVER 4 QUARTERS">COVER 4 QUARTERS (Match Quarters)</option>
                  <option value="COVER 3 SKY">{`COVER 3 SKY (${tr('Strong Safety no Box')})`}</option>
                  <option value="COVER 3 CLOUD">{`COVER 3 CLOUD (${tr('Cornerback no Flat')})`}</option>
                  <option value="COVER 1 HOLE">{`COVER 1 HOLE (${tr('Man-Free com Robber')})`}</option>
                  <option value="COVER 6 / QQH">COVER 6 / QQH (Quarter-Quarter-Half)</option>
                  <option value="COVER 0">COVER 0 (All-out Blitz Man)</option>
                </select>
              </div>

              <div>
                <label className="text-slate-300 font-semibold block mb-1">{tr('Notas de Run-Fit & Chaves de Conflito:')}</label>
                <textarea
                  value={overrideNotes}
                  onChange={(e) => setOverrideNotes(e.target.value)}
                  placeholder={tr('Ex: Safety desce no D-gap contra corrida forte; Mike fecha A-gap fraco.')}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-white outline-none focus:ring-1 focus:ring-indigo-500 h-20"
                />
              </div>

              {saveStatus && (
                <div className={`p-2 rounded text-xs font-semibold ${
                  saveIsError ? 'bg-rose-950 text-rose-300' : 'bg-emerald-950 text-emerald-300'
                }`}>
                  {saveStatus}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-semibold transition"
              >
                {tr('Cancelar')}
              </button>
              <button
                type="button"
                onClick={handleSaveCheckOverride}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold transition shadow"
              >
                {tr('Salvar Cheque no Playbook')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: ATTACK / ALERT / AVOID CARDS */}
      {activeTab === 'cards' && (
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
          {/* COLUMN 1: ATTACK */}
          <div className="space-y-4">
            <div className="p-3 bg-cyan-950/40 border border-cyan-800/80 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-2 text-cyan-400 font-bold text-xs">
                <Flame className="w-4 h-4 text-cyan-400" />
                <span>ATTACK CALLS ({attackCards.length})</span>
              </div>
              <span className="text-[10px] text-cyan-400/80 font-normal">Actively feature</span>
            </div>

            <div className="space-y-3">
              {attackCards.map((card: any) => (
                <div
                  key={card.cardId}
                  className="min-w-0 space-y-2.5 break-words rounded-lg border border-cyan-800/60 bg-slate-900 p-3 text-xs shadow-md shadow-cyan-950/20 sm:p-4"
                >
                  <div className="flex justify-between items-start gap-2">
                    <h3 className="font-bold text-white text-xs">{card.title}</h3>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border shrink-0 ${
                      card.isProvisional
                        ? 'bg-amber-950 text-amber-300 border-amber-700'
                        : 'bg-cyan-950 text-cyan-300 border-cyan-800'
                    }`}>
                      {card.rateAndLift}
                    </span>
                  </div>

                  {card.layers ? (
                    <div className="text-[11px] text-slate-300 space-y-1 bg-slate-950/80 p-2.5 rounded border border-slate-800/80">
                      <div><span className="text-cyan-400 font-bold">{tr("1. OBSERVED:")}</span> {card.layers.observed}</div>
                      <div><span className="text-emerald-400 font-bold">{tr("2. CALCULATED:")}</span> {card.layers.calculated}</div>
                      <div><span className="text-amber-300 font-bold">{tr("3. TACTICAL INTERPRETATION:")}</span> {card.layers.tacticalInterpretation}</div>
                      <div><span className="text-purple-300 font-bold">{tr("4. GENERIC FOOTBALL COUNTER:")}</span> {card.layers.genericFootballCounter}</div>
                      <div><span className="text-white font-bold">{tr("5. VQC RECOMMENDATION:")}</span> {card.layers.vqcRecommendation}</div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-slate-300 space-y-1">
                      <div><span className="text-slate-500">{tr("Trigger:")}</span> {card.situation}</div>
                      <div><span className="text-slate-500">{tr("Observed:")}</span> {card.detectedBehavior}</div>
                    </div>
                  )}

                  <div className="p-2.5 bg-slate-950 rounded border border-slate-800 space-y-1 text-[11px]">
                    <div className="text-cyan-300 font-bold">
                      ⚔ OUR ATTACK: {card.ourAttack}
                    </div>
                    <div className="text-amber-400/90">
                      🛡 EXPECTED DEFENSIVE ANSWER: {card.expectedDefensiveAnswer}
                    </div>
                    <div className="text-emerald-400 font-bold">
                      🔄 OUR COUNTER-COUNTER: {card.ourCounterCounter}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* COLUMN 2: ALERT */}
          <div className="space-y-4">
            <div className="p-3 bg-amber-950/40 border border-amber-800/80 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-400 font-bold text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                <span>ALERT SITUATIONS ({alertCards.length})</span>
              </div>
              <span className="text-[10px] text-amber-400/80 font-normal">{tr("Must check / adjust")}</span>
            </div>

            <div className="space-y-3">
              {alertCards.map((card: any) => (
                <div
                  key={card.cardId}
                  className="min-w-0 space-y-2.5 break-words rounded-lg border border-amber-800/60 bg-slate-900 p-3 text-xs sm:p-4"
                >
                  <div className="flex justify-between items-start gap-2">
                    <h3 className="font-bold text-white text-xs">{card.title}</h3>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border shrink-0 ${
                      card.isProvisional
                        ? 'bg-amber-950 text-amber-300 border-amber-700'
                        : 'bg-amber-950 text-amber-300 border-amber-800'
                    }`}>
                      {card.rateAndLift}
                    </span>
                  </div>

                  {card.layers ? (
                    <div className="text-[11px] text-slate-300 space-y-1 bg-slate-950/80 p-2.5 rounded border border-slate-800/80">
                      <div><span className="text-cyan-400 font-bold">{tr("OBSERVED:")}</span> {card.layers.observed}</div>
                      <div><span className="text-emerald-400 font-bold">{tr("CALCULATED:")}</span> {card.layers.calculated}</div>
                      <div><span className="text-amber-300 font-bold">{tr("INTERPRETATION:")}</span> {card.layers.tacticalInterpretation}</div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-300">{card.detectedBehavior}</p>
                  )}

                  <div className="p-2.5 bg-slate-950 rounded border border-slate-800 space-y-1 text-[11px]">
                    <div className="text-amber-300 font-bold">
                      ⚠ HIGH RISK THREAT: {card.threatDescription}
                    </div>
                    <div className="text-cyan-300 font-bold">
                      🔄 AUTOMATIC CHECK: {card.automaticCheck}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* COLUMN 3: AVOID */}
          <div className="space-y-4">
            <div className="p-3 bg-rose-950/40 border border-rose-800/80 rounded-lg flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-400 font-bold text-xs">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <span>AVOID CALLS ({avoidCards.length})</span>
              </div>
              <span className="text-[10px] text-rose-400/80 font-normal">{tr("Plays into their strength")}</span>
            </div>

            <div className="space-y-3">
              {avoidCards.map((card: any) => (
                <div
                  key={card.cardId}
                  className="bg-slate-900 border border-rose-800/60 rounded-lg p-4 space-y-2.5 text-xs shadow-md shadow-rose-950/20"
                >
                  <div className="flex justify-between items-start gap-2">
                    <h3 className="font-bold text-white text-xs">{card.title}</h3>
                    <span className={`text-[9px] px-1.5 py-0.5 rounded border shrink-0 ${
                      card.isProvisional
                        ? 'bg-amber-950 text-amber-300 border-amber-700'
                        : 'bg-rose-950 text-rose-300 border-rose-800'
                    }`}>
                      {card.rateAndLift}
                    </span>
                  </div>

                  {card.layers ? (
                    <div className="text-[11px] text-slate-300 space-y-1 bg-slate-950/80 p-2.5 rounded border border-slate-800/80">
                      <div><span className="text-cyan-400 font-bold">{tr("OBSERVED:")}</span> {card.layers.observed}</div>
                      <div><span className="text-emerald-400 font-bold">{tr("CALCULATED:")}</span> {card.layers.calculated}</div>
                      <div><span className="text-rose-300 font-bold">{tr("INTERPRETATION:")}</span> {card.layers.tacticalInterpretation}</div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-300">{card.conflict}</p>
                  )}

                  <div className="p-2.5 bg-slate-950 rounded border border-slate-800 space-y-1 text-[11px]">
                    <div className="text-rose-400 font-bold">
                      🚫 DO NOT CALL: {card.doNotCallConcept}
                    </div>
                    <div className="text-slate-400">
                      Why: {card.whyItFails}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DESIGNER PLAYS */}
      {activeTab === 'designer' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-4 rounded-lg">
            <div>
              <h2 className="text-sm font-bold text-white uppercase flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-emerald-400" />
                {tr('Jogadas Desenhadas na Prancheta Tática')}
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {tr('Desenhos táticos customizados com rotas e alinhamentos salvos para este plano de jogo.')}
              </p>
            </div>
            <span className="text-xs text-emerald-400 font-bold bg-emerald-950/60 px-2 py-1 rounded border border-emerald-800/60">
              {fill(customPlays.length === 1 ? tr('{count} jogada salva') : tr('{count} jogadas salvas'), { count: customPlays.length })}
            </span>
          </div>

          {customPlays.length === 0 ? (
            <div className="p-8 text-center bg-slate-900/40 border border-dashed border-slate-800 rounded-lg space-y-2">
              <Compass className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-bold text-slate-400">{tr('Nenhuma jogada salva ainda')}</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {tr('Acesse o visualizador 2D de snaps ou a Prancheta Tática, desenhe rotas personalizadas e clique em "Salvar Jogada" para compor seu Game Plan.')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4">
              {customPlays.map(play => (
                <div
                  key={play.id}
                  className="bg-slate-900 border border-emerald-900/60 rounded-lg p-4 space-y-3 shadow-md text-xs"
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="font-bold text-white text-sm flex items-center gap-2">
                        <span>{play.name}</span>
                        {play.playType && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800 font-bold uppercase">
                            {play.playType}
                          </span>
                        )}
                      </h3>
                      <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-2">
                        <Calendar className="w-3 h-3 text-slate-500" />
                        <span>{new Date(play.createdAt).toLocaleDateString()}</span>
                        {play.snapId && (
                          <span className="text-indigo-400 font-mono">Snap: {play.snapId}</span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => handleDeleteCustomPlay(play.id)}
                      className="text-slate-500 hover:text-rose-400 transition p-1"
                      title={tr('Excluir jogada')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-950/70 p-2.5 rounded border border-slate-800">
                    <div>
                      <span className="text-slate-500 block text-[9px] uppercase">{tr('Formação:')}</span>
                      <strong className="text-slate-200">{play.formation || 'N/A'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[9px] uppercase">{tr('Conceito:')}</span>
                      <strong className="text-cyan-400">{play.runFamily || play.passConcept || 'Custom'}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[9px] uppercase">{tr('Contra Cobertura:')}</span>
                      <strong className="text-purple-300">{play.coverage || tr('Qualquer')}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[9px] uppercase">{tr('Contra Front:')}</span>
                      <strong className="text-amber-400">{play.front || tr('Qualquer')}</strong>
                    </div>
                  </div>

                  {play.notes && (
                    <p className="text-[11px] text-slate-400 italic bg-slate-950/40 p-2 rounded border border-slate-800/40">
                      "{play.notes}"
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: SITUATIONAL MATRIX */}
      {activeTab === 'situational' && (
        <div className="space-y-4">
          <div className="p-3 bg-slate-900 border border-slate-800 rounded-lg flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 text-white font-bold">
              <Bookmark className="w-4 h-4 text-cyan-400" />
              <span>SITUATIONAL CALL SHEET MATRIX (Section 71)</span>
            </div>
            <span className="text-slate-400 text-[11px]">Primary play per bucket</span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {situationalSections.map((sec: any, sIdx: number) => (
              <div
                key={sIdx}
                className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3 shadow-md"
              >
                <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                  <h3 className="font-bold text-white text-xs tracking-wider">
                    {sec.situationBucket}
                  </h3>
                  <span className="text-[10px] text-slate-400">
                    Sample: {sec.sampleSize} snaps
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[10px] bg-slate-950 p-2 rounded border border-slate-800/60">
                  <div>
                    <span className="text-slate-500 block text-[9px]">BASE COVERAGE:</span>
                    <strong className="text-purple-300">{sec.baseCoverage}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[9px]">BASE FRONT:</span>
                    <strong className="text-white">{sec.baseFront}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block text-[9px]">PRESSURE RATE:</span>
                    <strong className="text-amber-400">{sec.pressureRate}</strong>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[10px] text-cyan-400 font-bold uppercase">
                    {tr("CALL SHEET RECOMMENDATIONS:")}
                  </div>
                  {sec.callSheetRecommendations.map((call: any, idx: number) => (
                    <div
                      key={idx}
                      className="p-2.5 bg-slate-950/70 border border-slate-800/80 rounded space-y-1 text-xs"
                    >
                      <div className="flex justify-between items-center">
                        <strong className="text-white font-bold">{call.primaryPlay}</strong>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800">
                          {call.concept}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300">
                        <span className="text-slate-500">{tr("Coaching Point:")}</span> {call.coachingPoint}
                      </p>
                      <div className="text-[10px] text-emerald-400">
                        <strong>Check / Counter:</strong> {call.counterCheck}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
