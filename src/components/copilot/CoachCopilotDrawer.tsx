import React, { useState, useRef, useEffect } from 'react';
import {
  X,
  Send,
  Sparkles,
  PlayCircle,
  HelpCircle,
  TrendingUp,
  Shield,
  RotateCcw,
  Zap,
  Target
} from 'lucide-react';
import { PixelFootballMascot, MascotMood } from './PixelFootballMascot';
import { GameRecord, SnapMaster, TendencyRecord, VulnerabilityRecord } from '../../../server/types/football';
import type { CopilotAnswer } from '../../../server/analytics/copilotRequest';
import { api } from '../../api/client';
import { fill } from '../../../shared/i18n';
import { useLocale } from '../../i18n/LocaleContext';
import { parseCvCandidateFile, type CvFileReadResult } from './cvCandidateFile';
import { makeTranslate } from '../../../server/analytics/copilotText';
import { remainingSearchDelay, SEARCH_STEP_MS, TALKING_MS } from './searchTiming';

export interface ChatMessage {
  id: string;
  sender: 'user' | 'copilot';
  text: string;
  responsePayload?: CopilotAnswer;
  timestamp: string;
}

interface CoachCopilotDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  opponent: string;
  /** Optional context from the host page. The answers always come from the server by opponent; these only fill the waiting text. */
  snaps?: SnapMaster[];
  tendencies?: TendencyRecord[];
  vulnerabilities?: VulnerabilityRecord[];
  onSelectSnap?: (snapId: string) => void;
  /** A question to send once when the drawer opens (the id makes the same question sendable again). */
  autoAsk?: { id: number; question: string } | null;
}

export const CoachCopilotDrawer: React.FC<CoachCopilotDrawerProps> = ({
  isOpen,
  onClose,
  opponent,
  snaps,
  tendencies,
  vulnerabilities,
  onSelectSnap,
  autoAsk
}) => {
  const { t: tr, locale } = useLocale();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputQuery, setInputQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [mascotMood, setMascotMood] = useState<MascotMood>('idle');
  const chatEndRef = useRef<HTMLDivElement>(null);
  const cvFileInputRef = useRef<HTMLInputElement>(null);
  // Candidatos CV anexados: só em memória, só nesta sessão da gaveta (nada é gravado).
  const [cvAttachment, setCvAttachment] = useState<{ fileName: string; result: CvFileReadResult } | null>(null);

  const handleCvFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCvAttachment({ fileName: file.name.slice(0, 80), result: parseCvCandidateFile(text) });
    if (cvFileInputRef.current) cvFileInputRef.current.value = '';
  };

  // While an answer is being prepared, Coach Pigskin writes on his clipboard and the status line rotates.
  const [loadingStep, setLoadingStep] = useState(0);
  useEffect(() => {
    if (!loading) { setLoadingStep(0); return; }
    const id = window.setInterval(() => setLoadingStep((s) => (s + 1) % 3), SEARCH_STEP_MS);
    return () => window.clearInterval(id);
  }, [loading]);

  // Film rooms (games) of this opponent the coach can pick to limit the answer; none picked = all of them.
  const [opponentGames, setOpponentGames] = useState<GameRecord[]>([]);
  const [pickedGameIds, setPickedGameIds] = useState<string[]>([]);
  const lastQuestionRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setPickedGameIds([]);
    api.getGames().then((all) => {
      if (cancelled) return;
      const norm = (s: string) => s.trim().toLowerCase();
      setOpponentGames(all.filter((g) => norm(g.opponent) === norm(opponent)).sort((a, b) => String(b.date).localeCompare(String(a.date))));
    }).catch(() => { if (!cancelled) setOpponentGames([]); });
    return () => { cancelled = true; };
  }, [isOpen, opponent]);
  const togglePicked = (gameId: string) =>
    setPickedGameIds((prev) => (prev.includes(gameId) ? prev.filter((id) => id !== gameId) : [...prev, gameId]));

  // Initialize welcome message when drawer opens
  useEffect(() => {
    if (messages.length === 0 && isOpen) {
      setMessages([
        {
          id: 'welcome-1',
          sender: 'copilot',
          text: fill(tr('Fala, Coach! Estou conectado ao dossiê tático de **{opponent}**. Pergunte qualquer tendência situacional, cobertura ou vulnerabilidade e eu te mostro os lances comprovados!'), { opponent }),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    }
  }, [isOpen, opponent]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const handleSend = async (queryToSend?: string) => {
    const q = (queryToSend || inputQuery).trim();
    if (!q || loading) return;

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      sender: 'user',
      text: q,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputQuery('');
    setLoading(true);
    setMascotMood('writing');

    try {
      const searchStartedAt = Date.now();
      const res = await api.askCopilot(q, opponent, cvAttachment?.result.records, {
        gameIds: pickedGameIds,
        previousQuestion: lastQuestionRef.current,
        locale
      });
      lastQuestionRef.current = q;
      // Keep him visibly at work for a moment even when the answer was instant (see searchTiming.ts).
      const wait = remainingSearchDelay(searchStartedAt, Date.now());
      if (wait > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, wait));

      setMascotMood('talking');
      setTimeout(() => {
        setMascotMood(res.mascotMood || 'idle');
      }, TALKING_MS);

      const copilotMsg: ChatMessage = {
        id: `msg-copilot-${Date.now()}`,
        sender: 'copilot',
        text: res.answerText,
        responsePayload: res,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };

      setMessages((prev) => [...prev, copilotMsg]);
    } catch (err: any) {
      console.error('Failed to query Copilot:', err);
      setMascotMood('idle');
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-err-${Date.now()}`,
          sender: 'copilot',
          text: fill(tr('Coach, tive um problema ao acessar os registros de {opponent}. Pode tentar novamente?'), { opponent }),
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  // A question handed over by the page ("ask about this card") is sent once, as if the coach had typed it.
  const handledAskRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isOpen || !autoAsk || handledAskRef.current === autoAsk.id) return;
    handledAskRef.current = autoAsk.id;
    void handleSend(autoAsk.question);
  }, [isOpen, autoAsk]);

  const handleClearHistory = () => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        sender: 'copilot',
        text: fill(tr('Memória reiniciada! Como posso te ajudar na preparação contra **{opponent}**?'), { opponent }),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ]);
    setMascotMood('idle');
  };

  // The quick questions are sent in the interface language, so the Copilot reads them the way the coach sees them.
  const qt = makeTranslate(locale);
  const quickPrompts = [
    { label: tr('⚡ Principais Tendências'), query: qt('q_trends') },
    { label: tr('🎯 3ª Descida Longa'), query: qt('q_covLong3rd') },
    { label: tr('🛡️ Resposta vs Trips (3x1)'), query: qt('q_tripsForm') },
    { label: tr('💥 Tendência de Blitz / Rush'), query: qt('q_blitzFreq') },
    { label: tr('🎯 Onde Atacar (Vulnerabilidade)'), query: qt('q_vuln') }
  ];

  if (!isOpen) return null;

  return (
    <div className="fixed inset-y-0 right-0 w-full sm:w-[480px] bg-slate-950/95 backdrop-blur-xl border-l border-slate-800 z-50 flex flex-col shadow-2xl transition-all duration-300 font-mono">
      {/* Header */}
      <div className="p-4 border-b border-slate-800/80 bg-gradient-to-r from-slate-900 to-slate-950 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <PixelFootballMascot mood={mascotMood} size="md" />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-black text-white uppercase tracking-wider">
                Coach Pigskin
              </h2>
              <span className="px-1.5 py-0.2 bg-cyan-950/80 border border-cyan-800 text-[9px] text-cyan-400 font-bold rounded">
                COPILOT
              </span>
            </div>
            <p className="text-[10px] text-slate-400 flex items-center gap-1 mt-0.5">
              <Target className="w-3 h-3 text-emerald-400" />
              Scout Grounding: <span className="text-slate-200 font-bold">{opponent}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            onClick={handleClearHistory}
            title={tr('Limpar Conversa')}
            className="p-1.5 text-slate-400 hover:text-slate-200 hover:bg-slate-800 rounded transition"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            onClick={onClose}
            title={tr('Fechar Copiloto')}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-rose-950/40 rounded transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Quick Prompts Bar */}
      <div className="px-4 py-2 border-b border-slate-800/60 bg-slate-900/40 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px]">
        {quickPrompts.map((p, idx) => (
          <button
            key={idx}
            disabled={loading}
            onClick={() => handleSend(p.query)}
            className="whitespace-nowrap px-2.5 py-1 rounded bg-slate-900 border border-slate-700/80 text-slate-300 hover:text-cyan-300 hover:border-cyan-600 transition flex items-center gap-1 shadow-sm active:scale-95 disabled:opacity-50"
          >
            <span>{p.label}</span>
          </button>
        ))}
      </div>

      {/* Film room scope: pick one or more games, or leave empty to read all of them */}
      {opponentGames.length > 1 && (
        <div className="px-4 py-2 border-b border-slate-800/60 bg-slate-900/30 flex items-center gap-1.5 overflow-x-auto no-scrollbar text-[11px]" data-testid="copilot-film-room-scope">
          <span className="shrink-0 text-[10px] uppercase tracking-wider text-slate-400">{tr('Film rooms:')}</span>
          <button
            type="button"
            onClick={() => setPickedGameIds([])}
            aria-pressed={pickedGameIds.length === 0}
            className={`whitespace-nowrap px-2 py-0.5 rounded border transition ${pickedGameIds.length === 0 ? 'border-cyan-500 bg-cyan-950 text-cyan-200' : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-700'}`}
          >
            {tr('Todos')}
          </button>
          {opponentGames.map((g) => (
            <button
              key={g.gameId}
              type="button"
              onClick={() => togglePicked(g.gameId)}
              aria-pressed={pickedGameIds.includes(g.gameId)}
              title={`${g.date} vs ${g.opponent}`}
              className={`whitespace-nowrap px-2 py-0.5 rounded border transition ${pickedGameIds.includes(g.gameId) ? 'border-cyan-500 bg-cyan-950 text-cyan-200' : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-cyan-700'}`}
            >
              {g.date || g.gameId}
            </button>
          ))}
        </div>
      )}

      {/* Chat Messages Stream */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.sender === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-[92%] rounded-xl p-3 text-xs leading-relaxed ${
                m.sender === 'user'
                  ? 'bg-gradient-to-r from-cyan-600 to-emerald-600 text-white font-medium shadow-md'
                  : 'bg-slate-900/90 border border-slate-800 text-slate-200 shadow-xl'
              }`}
            >
              {/* Message text */}
              <div className="whitespace-pre-wrap">{m.text}</div>

              {/* Copilot Rich Payload (Key Metric + Breakdown + Snap Citations) */}
              {m.responsePayload && (
                <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-3">
                  {/* Key Metric Badge */}
                  {m.responsePayload.keyMetric && (
                    <div className="p-2.5 rounded bg-slate-950/80 border border-cyan-900/50 flex items-center justify-between">
                      <div>
                        <div className="text-[10px] text-cyan-400 font-bold uppercase tracking-wider">
                          {m.responsePayload.keyMetric.metric}
                        </div>
                        <div className="text-sm font-black text-white mt-0.5">
                          {m.responsePayload.keyMetric.value}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs font-black text-emerald-400">
                          {m.responsePayload.keyMetric.rate}
                        </div>
                        <div className="text-[9px] text-slate-400">
                          {m.responsePayload.keyMetric.lift} lift ({m.responsePayload.keyMetric.sample} snaps)
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tactical Breakdown Points */}
                  {m.responsePayload.tacticalBreakdown && m.responsePayload.tacticalBreakdown.length > 0 && (
                    <div className="space-y-1.5 text-[11px] text-slate-300">
                      <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider flex items-center gap-1">
                        <Shield className="w-3 h-3 text-cyan-400" /> {tr('Detalhes Táticos:')}
                      </div>
                      {m.responsePayload.tacticalBreakdown.map((pt, i) => (
                        <div key={i} className="pl-2 border-l-2 border-cyan-700/60 leading-normal">
                          {pt}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Supporting Snap Citations (Clickable!) */}
                  {m.responsePayload.supportingSnapIds && m.responsePayload.supportingSnapIds.length > 0 && (
                    <div className="pt-1">
                      <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-1.5 flex items-center gap-1">
                        <PlayCircle className="w-3 h-3 text-emerald-400" />
                        {fill(tr('Evidências Validadas ({count} snaps):'), { count: m.responsePayload.supportingSnapIds.length })}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {m.responsePayload.supportingSnapIds.map((snapId) => (
                          <button
                            key={snapId}
                            onClick={() => onSelectSnap?.(snapId)}
                            className="px-2 py-0.5 rounded bg-slate-950 border border-emerald-800/80 text-emerald-400 hover:bg-emerald-950 hover:border-emerald-600 text-[10px] font-bold flex items-center gap-1 transition shadow-sm active:scale-95"
                            title={fill(tr('Auditar e visualizar snap {snapId}'), { snapId })}
                          >
                            <PlayCircle className="w-3 h-3" />
                            <span>{snapId}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* CV candidates: hypotheses with provenance, never confirmed tactical evidence */}
                  {m.responsePayload.cvEvidence && (
                    <div className="pt-1 space-y-1 text-[11px] text-amber-200" data-testid="cv-evidence">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400">
                        {fill(tr('Candidatos de visão computacional (não confirmados): {accepted} aceitos, {rejected} rejeitados'), { accepted: m.responsePayload.cvEvidence.acceptedCount, rejected: m.responsePayload.cvEvidence.rejectedCount })}
                      </div>
                      {m.responsePayload.cvEvidence.lines.map((line, i) => (
                        <div key={i} className="pl-2 border-l-2 border-amber-700/60 leading-normal">{line}</div>
                      ))}
                      {m.responsePayload.cvEvidence.lines.length === 0 && (
                        <div className="pl-2 border-l-2 border-amber-700/60 leading-normal">{tr('Nenhum candidato válido para os snaps deste adversário.')}</div>
                      )}
                      <div className="text-[10px] text-slate-500">{tr(m.responsePayload.cvEvidence.note)}</div>
                    </div>
                  )}

                  {/* Follow-up Suggestions */}
                  {m.responsePayload.suggestedQuestions && m.responsePayload.suggestedQuestions.length > 0 && (
                    <div className="pt-1 border-t border-slate-800/40">
                      <div className="text-[9px] text-slate-500 uppercase tracking-wider mb-1">
                        {tr('Sugestões de Aprofundamento:')}
                      </div>
                      <div className="flex flex-col gap-1">
                        {m.responsePayload.suggestedQuestions.map((sug, idx) => (
                          <button
                            key={idx}
                            onClick={() => handleSend(sug)}
                            className="text-left text-[10px] text-cyan-400/90 hover:text-cyan-200 hover:underline flex items-center gap-1"
                          >
                            <Sparkles className="w-2.5 h-2.5 shrink-0" />
                            <span>{sug}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <span className="text-[9px] text-slate-500 mt-1 px-1">{m.timestamp}</span>
          </div>
        ))}

        {loading && (
          <div className="flex items-center gap-2 p-3 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300 animate-pulse">
            <PixelFootballMascot mood="writing" size="lg" />
            <span className="text-[11px] text-cyan-400 font-bold" aria-live="polite">
              {loadingStep === 0
                ? (snaps && snaps.length > 0
                  ? fill(tr('Consultando {count} snaps e tendências de {opponent}...'), { count: snaps.length, opponent })
                  : fill(tr('Consultando os snaps e tendências de {opponent}...'), { opponent }))
                : loadingStep === 1
                ? tr('Anotando na prancheta...')
                : tr('Conferindo as evidências...')}
            </span>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* CV candidates attachment (session only, never stored) */}
      <div className="px-3 pt-2 bg-slate-900/60 border-t border-slate-800/80 flex flex-wrap items-center gap-2 text-[10px]" data-testid="cv-attachment">
        <input
          ref={cvFileInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-label={tr('Anexar candidatos de visão computacional')}
          onChange={(e) => void handleCvFile(e.target.files?.[0])}
        />
        <button
          type="button"
          onClick={() => cvFileInputRef.current?.click()}
          className="px-2 py-1 rounded border border-amber-700/70 text-amber-300 hover:bg-amber-950/40 transition"
          title={tr('Anexa um arquivo de candidatos exportado pelo laboratório. Fica só nesta sessão; a origem declarada não é verificada.')}
        >
          {tr('Anexar candidatos CV')}
        </button>
        {cvAttachment && (
          <span className="text-slate-300">
            {cvAttachment.result.error
              ? <span className="text-rose-300" role="alert">{tr(cvAttachment.result.error)}</span>
              : <>
                  {fill(tr('{fileName}: {count} candidatos válidos'), { fileName: cvAttachment.fileName, count: cvAttachment.result.records.length })}
                  {cvAttachment.result.rejected.length > 0 && fill(tr(', {count} rejeitados'), { count: cvAttachment.result.rejected.length })}
                  {cvAttachment.result.truncated > 0 && fill(tr(', {count} acima do limite'), { count: cvAttachment.result.truncated })}{tr(' (não confirmados; origem não verificada)')}
                </>}
            <button type="button" onClick={() => setCvAttachment(null)} className="ml-2 text-slate-400 underline" aria-label={tr('Remover candidatos CV anexados')}>{tr('remover')}</button>
          </span>
        )}
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="p-3 border-t border-slate-800/80 bg-slate-900/60 flex items-center gap-2"
      >
        <input
          type="text"
          value={inputQuery}
          onChange={(e) => setInputQuery(e.target.value)}
          placeholder={fill(tr('Pergunte ao Copiloto sobre {opponent}...'), { opponent })}
          disabled={loading}
          className="flex-1 bg-slate-950 border border-slate-700/80 focus:border-cyan-500 rounded-lg px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none transition"
        />
        <button
          type="submit"
          disabled={!inputQuery.trim() || loading}
          className="p-2 bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white rounded-lg transition disabled:opacity-40 disabled:cursor-not-allowed shadow-md flex items-center justify-center active:scale-95"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
