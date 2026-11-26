import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  Flame,
  AlertTriangle,
  Bookmark,
  RefreshCw,
  Edit3,
  Trash2,
  Calendar,
  Compass,
  X
} from 'lucide-react';
import { api } from '../api/client';
import { fill } from '../../shared/i18n';
import { useLocale } from '../i18n/LocaleContext';
import { useTeamContext } from '../teams/TeamContext';
import { useAuth } from '../auth/AuthContext';
import { CUSTOM_DESIGNS_BASE, readScopedList, scopedStorageKey, writeScopedList } from '../components/playbook/customPlayStore';
import { FormationCounterCardView } from '../components/FormationCounterCardView';
import { LiveTendencyPanel } from '../components/LiveTendencyPanel';
import type { LiveTendencyRow } from '../../server/analytics/liveFormationTendency';
import { Badge, Button, Card, EmptyState, PageHeader, PageSkeleton, CardSkeletons } from '../components/ui';
import { CoachCopilotLauncher } from '../components/copilot/CoachCopilotLauncher';
import { FormationCounterCard, DefensiveFront, CoverageCall } from '../../server/types/football';

type TabKey = 'cards' | 'situational' | 'designer' | 'formation-matrix';

const fieldClass =
  'min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60';

const Row: React.FC<{ label: string; tone?: string; children: React.ReactNode }> = ({ label, tone = 'text-slate-400', children }) => (
  <div>
    <span className={`block text-xs font-medium ${tone}`}>{label}</span>
    <span className="text-sm text-slate-200">{children}</span>
  </div>
);

const ColumnHeader: React.FC<{ icon: React.ReactNode; title: string; hint: string; count: number; tone: string }> = ({ icon, title, hint, count, tone }) => (
  <div className={`flex items-center justify-between gap-2 rounded-xl border p-3 ${tone}`}>
    <div className="flex items-center gap-2 text-sm font-semibold">
      {icon}
      <span>{title}</span>
      <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs">{count}</span>
    </div>
    <span className="text-xs opacity-80">{hint}</span>
  </div>
);

export const GamePlanBoard: React.FC = () => {
  const { t: tr } = useLocale();
  const [gamePlan, setGamePlan] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<TabKey>('formation-matrix');
  const [customPlays, setCustomPlays] = useState<any[]>([]);

  // Formation Counter Matrix State: always scoped to the signed-in coach's active team.
  const { activeTeam } = useTeamContext();
  const teamId = activeTeam?.teamId ?? '';
  const [opponents, setOpponents] = useState<string[]>([]);
  const [opponent, setOpponent] = useState<string>('');
  const [matrixCards, setMatrixCards] = useState<FormationCounterCard[]>([]);
  const [liveRows, setLiveRows] = useState<LiveTendencyRow[]>([]);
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
      setLiveRows(res.liveRows || []);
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
      setLiveRows([]);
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
    return <PageSkeleton label={tr('Synthesizing Tactical Game Plan Board...')} variant="cards" />;
  }

  const { attackCards, alertCards, avoidCards, situationalSections } = gamePlan;

  const tabs: { key: TabKey; label: string; icon: React.ReactNode }[] = [
    { key: 'formation-matrix', label: fill(tr('Matriz de Formações ({count})'), { count: matrixCards.length }), icon: <Compass className="h-4 w-4" /> },
    { key: 'cards', label: tr('Attack / Alert / Avoid Cards'), icon: <Flame className="h-4 w-4" /> },
    { key: 'situational', label: tr('Situational Call Sheet Matrix'), icon: <Bookmark className="h-4 w-4" /> },
    { key: 'designer', label: fill(tr('Prancheta Tática ({count})'), { count: customPlays.length }), icon: <Edit3 className="h-4 w-4" /> }
  ];

  // The rate text can be long, so it wraps instead of forcing the column wider.
  const providedBadge = (card: any, tone: 'accent' | 'warning' | 'danger') => {
    const color = card.isProvisional || tone === 'warning' ? 'bg-amber-500/15 text-amber-100 ring-amber-400/30' : tone === 'danger' ? 'bg-rose-500/15 text-rose-100 ring-rose-400/30' : 'bg-cyan-500/15 text-cyan-100 ring-cyan-400/30';
    return <span className={`block w-fit max-w-full break-words rounded-lg px-2 py-1 text-xs font-medium ring-1 ring-inset `}>{card.rateAndLift}</span>;
  };

  return (
    <div className="w-full min-w-0 flex-none space-y-5 overflow-visible bg-slate-950 p-3 text-slate-200 sm:p-5 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:p-6">
      <div className="mx-auto w-full max-w-6xl space-y-6">
        <PageHeader
          title={tr('Game Plan')}
          subtitle={tr('What to run, what to watch for and what to avoid against each opponent, built from validated film')}
          actions={<CoachCopilotLauncher opponent={opponent} />}
        />

        <div role="tablist" aria-label={tr('Game plan sections')} className="flex flex-wrap gap-2">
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
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* TAB 1: FORMATION COUNTER-MATRIX */}
        {activeTab === 'formation-matrix' && (
          <div className="space-y-5">
            <Card>
              <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                <label className="block min-w-0 text-sm lg:w-80">
                  <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Adversário:')}</span>
                  <select
                    value={opponent}
                    onChange={(e) => setOpponent(e.target.value)}
                    disabled={opponents.length === 0}
                    className={fieldClass}
                  >
                    {opponents.length === 0 && <option value="">{tr('Nenhum adversário cadastrado')}</option>}
                    {opponents.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                </label>

                <dl className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="text-xs text-slate-400">{tr('Formações Únicas')}</dt>
                    <dd className="mt-1 text-lg font-semibold text-white">{matrixCards.length}</dd>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="text-xs text-slate-400">{tr('Top Look de Corrida')}</dt>
                    <dd className="mt-1 text-sm font-semibold text-emerald-300">
                      {matrixCards.find(c => c.runPassRatio.runPct >= 50)?.formationFamily || 'N/A'}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="text-xs text-slate-400">{tr('Alertas de Caixa Leve')}</dt>
                    <dd className="mt-1 text-lg font-semibold text-amber-300">
                      {matrixCards.filter(c => c.boxAdvantageStatus === 'LIGHT_BOX').length}
                    </dd>
                  </div>
                </dl>
              </div>
            </Card>

            {matrixError && (
              <div role="alert" className="rounded-xl bg-rose-500/10 px-4 py-3 text-sm text-rose-100 ring-1 ring-inset ring-rose-400/25">
                {matrixError}
              </div>
            )}

            {!matrixLoading && <LiveTendencyPanel rows={liveRows} />}

            {matrixLoading ? (
              <CardSkeletons label={tr('Calculando tendências por formação e cheques de playbook...')} count={3} columns={3} />
            ) : matrixCards.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Compass className="h-10 w-10" />}
                  title={opponent ? fill(tr('Nenhum snap auditado encontrado para o adversário "{opponent}".'), { opponent }) : tr('Nenhum adversário cadastrado')}
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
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
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" aria-label={tr('Ajustar Cheque Defensivo')} className="max-h-full w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-slate-900 p-5 shadow-2xl sm:p-6">
              <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <h3 className="text-lg font-semibold text-white">{tr('Ajustar Cheque Defensivo')}</h3>
                  <p className="mt-0.5 text-sm text-slate-400">
                    {tr('Formação:')} <span className="font-semibold text-cyan-300">{editingCard.personnel} {editingCard.formationFamily} {editingCard.strength}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingCard(null)}
                  aria-label={tr('Close')}
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-4 text-sm">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Front Defensivo:')}</span>
                  <select
                    value={overrideFront}
                    onChange={(e) => setOverrideFront(e.target.value as DefensiveFront)}
                    className={fieldClass}
                  >
                    <option value="OVER">{`OVER (${tr('3-Tech ao lado forte')})`}</option>
                    <option value="UNDER">{`UNDER (${tr('3-Tech ao lado fraco')})`}</option>
                    <option value="TITE">{`TITE / MINT (${tr('4i nos dois B-Gaps')})`}</option>
                    <option value="BEAR">BEAR (Covering Centers & Guards)</option>
                    <option value="ODD">ODD (3-4 Base)</option>
                    <option value="EVEN">{`EVEN (${tr('4-Man Front Simétrico')})`}</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Cheque de Cobertura:')}</span>
                  <select
                    value={overrideCoverage}
                    onChange={(e) => setOverrideCoverage(e.target.value as CoverageCall)}
                    className={fieldClass}
                  >
                    <option value="2-READ / PALMS">2-READ / PALMS (Match Coverage #2 out/vert)</option>
                    <option value="COVER 4 QUARTERS">COVER 4 QUARTERS (Match Quarters)</option>
                    <option value="COVER 3 SKY">{`COVER 3 SKY (${tr('Strong Safety no Box')})`}</option>
                    <option value="COVER 3 CLOUD">{`COVER 3 CLOUD (${tr('Cornerback no Flat')})`}</option>
                    <option value="COVER 1 HOLE">{`COVER 1 HOLE (${tr('Man-Free com Robber')})`}</option>
                    <option value="COVER 6 / QQH">COVER 6 / QQH (Quarter-Quarter-Half)</option>
                    <option value="COVER 0">COVER 0 (All-out Blitz Man)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-slate-400">{tr('Notas de Run-Fit & Chaves de Conflito:')}</span>
                  <textarea
                    value={overrideNotes}
                    onChange={(e) => setOverrideNotes(e.target.value)}
                    placeholder={tr('Ex: Safety desce no D-gap contra corrida forte; Mike fecha A-gap fraco.')}
                    className={`${fieldClass} h-24`}
                  />
                </label>

                {saveStatus && (
                  <div role="status" aria-live="polite" className={`rounded-xl px-3 py-2 text-sm font-medium ${
                    saveIsError ? 'bg-rose-500/10 text-rose-200' : 'bg-emerald-500/10 text-emerald-200'
                  }`}>
                    {saveStatus}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-white/10 pt-4">
                <Button variant="secondary" onClick={() => setEditingCard(null)}>{tr('Cancelar')}</Button>
                <Button variant="primary" onClick={handleSaveCheckOverride}>{tr('Salvar Cheque no Playbook')}</Button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ATTACK / ALERT / AVOID CARDS */}
        {activeTab === 'cards' && (
          <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
            {/* COLUMN 1: ATTACK */}
            <div className="space-y-4">
              <ColumnHeader
                icon={<Flame className="h-4 w-4" />}
                title={tr('Attack calls')}
                hint={tr('Actively feature')}
                count={attackCards.length}
                tone="border-cyan-400/30 bg-cyan-500/10 text-cyan-100"
              />
              {attackCards.length === 0 && (
                <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-400">{tr('No attack calls yet')}</p>
              )}
              <div className="space-y-3">
                {attackCards.map((card: any) => (
                  <div
                    key={card.cardId}
                    className="min-w-0 space-y-2.5 break-words rounded-lg border border-cyan-800/60 bg-slate-900 p-3 text-sm sm:p-4"
                  >
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-white">{card.title}</h3>
                      <span>{providedBadge(card, 'accent')}</span>
                    </div>

                    {card.layers ? (
                      <div className="space-y-1.5 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300">
                        <Row label={tr('1. OBSERVED:')} tone="text-cyan-300">{card.layers.observed}</Row>
                        <Row label={tr('2. CALCULATED:')} tone="text-emerald-300">{card.layers.calculated}</Row>
                        <Row label={tr('3. TACTICAL INTERPRETATION:')} tone="text-amber-300">{card.layers.tacticalInterpretation}</Row>
                        <Row label={tr('4. GENERIC FOOTBALL COUNTER:')} tone="text-purple-300">{card.layers.genericFootballCounter}</Row>
                        <Row label={tr('5. VQC RECOMMENDATION:')} tone="text-white">{card.layers.vqcRecommendation}</Row>
                      </div>
                    ) : (
                      <div className="space-y-1.5 text-sm text-slate-300">
                        <Row label={tr('Trigger:')}>{card.situation}</Row>
                        <Row label={tr('Observed:')}>{card.detectedBehavior}</Row>
                      </div>
                    )}

                    <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/50 p-3">
                      <Row label={tr('Our attack')} tone="text-cyan-300">{card.ourAttack}</Row>
                      <Row label={tr('Expected defensive answer')} tone="text-amber-300">{card.expectedDefensiveAnswer}</Row>
                      <Row label={tr('Our counter-counter')} tone="text-emerald-300">{card.ourCounterCounter}</Row>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* COLUMN 2: ALERT */}
            <div className="space-y-4">
              <ColumnHeader
                icon={<AlertTriangle className="h-4 w-4" />}
                title={tr('Alert situations')}
                hint={tr('Must check / adjust')}
                count={alertCards.length}
                tone="border-amber-400/30 bg-amber-500/10 text-amber-100"
              />
              {alertCards.length === 0 && (
                <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-400">{tr('Nothing to flag yet')}</p>
              )}
              <div className="space-y-3">
                {alertCards.map((card: any) => (
                  <div
                    key={card.cardId}
                    className="min-w-0 space-y-2.5 break-words rounded-lg border border-amber-800/60 bg-slate-900 p-3 text-sm sm:p-4"
                  >
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-white">{card.title}</h3>
                      <span>{providedBadge(card, 'warning')}</span>
                    </div>

                    {card.layers ? (
                      <div className="space-y-1.5 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300">
                        <Row label={tr('OBSERVED:')} tone="text-cyan-300">{card.layers.observed}</Row>
                        <Row label={tr('CALCULATED:')} tone="text-emerald-300">{card.layers.calculated}</Row>
                        <Row label={tr('INTERPRETATION:')} tone="text-amber-300">{card.layers.tacticalInterpretation}</Row>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-300">{card.detectedBehavior}</p>
                    )}

                    <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/50 p-3">
                      <Row label={tr('High risk threat')} tone="text-amber-300">{card.threatDescription}</Row>
                      <Row label={tr('Automatic check')} tone="text-cyan-300">{card.automaticCheck}</Row>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* COLUMN 3: AVOID */}
            <div className="space-y-4">
              <ColumnHeader
                icon={<ShieldAlert className="h-4 w-4" />}
                title={tr('Avoid calls')}
                hint={tr('Plays into their strength')}
                count={avoidCards.length}
                tone="border-rose-400/30 bg-rose-500/10 text-rose-100"
              />
              {avoidCards.length === 0 && (
                <p className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-400">{tr('Nothing to avoid yet')}</p>
              )}
              <div className="space-y-3">
                {avoidCards.map((card: any) => (
                  <div
                    key={card.cardId}
                    className="min-w-0 space-y-2.5 break-words rounded-lg border border-rose-800/60 bg-slate-900 p-3 text-sm sm:p-4"
                  >
                    <div className="space-y-2">
                      <h3 className="text-sm font-semibold text-white">{card.title}</h3>
                      <span>{providedBadge(card, 'danger')}</span>
                    </div>

                    {card.layers ? (
                      <div className="space-y-1.5 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300">
                        <Row label={tr('OBSERVED:')} tone="text-cyan-300">{card.layers.observed}</Row>
                        <Row label={tr('CALCULATED:')} tone="text-emerald-300">{card.layers.calculated}</Row>
                        <Row label={tr('INTERPRETATION:')} tone="text-rose-300">{card.layers.tacticalInterpretation}</Row>
                      </div>
                    ) : (
                      <p className="text-sm text-slate-300">{card.conflict}</p>
                    )}

                    <div className="space-y-2 rounded-xl border border-white/10 bg-slate-950/50 p-3">
                      <Row label={tr('Do not call')} tone="text-rose-300">{card.doNotCallConcept}</Row>
                      <Row label={tr('Why it fails')}>{card.whyItFails}</Row>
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-white">{tr('Jogadas Desenhadas na Prancheta Tática')}</h2>
                <p className="text-sm text-slate-400">
                  {tr('Desenhos táticos customizados com rotas e alinhamentos salvos para este plano de jogo.')}
                </p>
              </div>
              <Badge tone="success">
                {fill(customPlays.length === 1 ? tr('{count} jogada salva') : tr('{count} jogadas salvas'), { count: customPlays.length })}
              </Badge>
            </div>

            {customPlays.length === 0 ? (
              <Card>
                <EmptyState
                  icon={<Compass className="h-10 w-10" />}
                  title={tr('Nenhuma jogada salva ainda')}
                  hint={tr('Acesse o visualizador 2D de snaps ou a Prancheta Tática, desenhe rotas personalizadas e clique em "Salvar Jogada" para compor seu Game Plan.')}
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {customPlays.map(play => (
                  <Card key={play.id}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="flex flex-wrap items-center gap-2 text-base font-semibold text-white">
                          <span>{play.name}</span>
                          {play.playType && <Badge tone="success">{play.playType}</Badge>}
                        </h3>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                          <Calendar className="h-3.5 w-3.5" />
                          <span>{new Date(play.createdAt).toLocaleDateString()}</span>
                          {play.snapId && <span className="break-all">Snap: {play.snapId}</span>}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomPlay(play.id)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                        title={tr('Excluir jogada')}
                        aria-label={tr('Excluir jogada')}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm">
                      <div>
                        <dt className="text-xs text-slate-400">{tr('Formação:')}</dt>
                        <dd className="font-medium text-slate-100">{play.formation || 'N/A'}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-400">{tr('Conceito:')}</dt>
                        <dd className="font-medium text-cyan-300">{play.runFamily || play.passConcept || 'Custom'}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-400">{tr('Contra Cobertura:')}</dt>
                        <dd className="font-medium text-purple-300">{play.coverage || tr('Qualquer')}</dd>
                      </div>
                      <div>
                        <dt className="text-xs text-slate-400">{tr('Contra Front:')}</dt>
                        <dd className="font-medium text-amber-300">{play.front || tr('Qualquer')}</dd>
                      </div>
                    </dl>

                    {play.notes && (
                      <p className="mt-3 rounded-xl border border-white/10 bg-slate-950/40 p-3 text-sm italic text-slate-400">
                        "{play.notes}"
                      </p>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: SITUATIONAL MATRIX */}
        {activeTab === 'situational' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">{tr('Situational call sheet')}</h2>
              <p className="text-sm text-slate-400">{tr('Best play for each situation, based on what this opponent usually shows')}</p>
            </div>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {situationalSections.map((sec: any, sIdx: number) => (
                <Card key={sIdx}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
                    <h3 className="text-sm font-semibold text-white">{sec.situationBucket}</h3>
                    <span className="text-xs text-slate-400">{fill(tr('Sample: {n} snaps'), { n: sec.sampleSize })}</span>
                  </div>

                  <dl className="mt-3 grid grid-cols-1 gap-3 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-slate-400">{tr('Base coverage')}</dt>
                      <dd className="font-medium text-purple-300">{sec.baseCoverage}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-400">{tr('Base front')}</dt>
                      <dd className="font-medium text-white">{sec.baseFront}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-slate-400">{tr('Pressure rate')}</dt>
                      <dd className="font-medium text-amber-300">{sec.pressureRate}</dd>
                    </div>
                  </dl>

                  <div className="mt-4 space-y-3">
                    <div className="text-xs font-medium uppercase tracking-wide text-cyan-300">
                      {tr('CALL SHEET RECOMMENDATIONS:')}
                    </div>
                    {sec.callSheetRecommendations.map((call: any, idx: number) => (
                      <div key={idx} className="space-y-1.5 rounded-xl border border-white/10 bg-slate-950/50 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-sm text-white">{call.primaryPlay}</strong>
                          <Badge tone="accent">{call.concept}</Badge>
                        </div>
                        <p className="text-sm text-slate-300">
                          <span className="text-slate-500">{tr('Coaching Point:')}</span> {call.coachingPoint}
                        </p>
                        <p className="text-sm text-emerald-300">
                          <strong>{tr('Check / Counter')}:</strong> {call.counterCheck}
                        </p>
                      </div>
                    ))}
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
