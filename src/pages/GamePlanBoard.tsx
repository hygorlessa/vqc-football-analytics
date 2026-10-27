import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  ShieldAlert,
  Flame,
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ArrowRight,
  RefreshCw
} from 'lucide-react';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';

export const GamePlanBoard: React.FC = () => {
  const {t: tr}=useLocale();
  const [gamePlan, setGamePlan] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'cards' | 'situational'>('cards');

  useEffect(() => {
    loadGamePlan();
  }, []);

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
            {tr("Automated Game Plan Board (Section 68-72)")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            ATTACK • ALERT • AVOID & Situational Call Sheet Matrix with Mandatory Counter-Counter Logic.
          </p>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 rounded border border-slate-800 bg-slate-950 p-2 text-xs">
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
        </div>
      </div>

      {activeTab === 'cards' ? (
        /* The Three Primary Lists */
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

                  {/* Mandatory Counter-Counter (Section 69) */}
                  <div className="p-2.5 bg-slate-950 rounded border border-slate-800 space-y-1 text-[11px]">
                    <div className="text-cyan-300 font-bold">
                      ⚔ OUR ATTACK: {card.ourAttack}
                    </div>
                    <div className="text-amber-400/90">
                      🛡 EXPECTED DEFENSIVE ANSWER: {card.expectedDefensiveAnswer}
                    </div>
                    <div className="text-emerald-400 font-bold">
                      🔄 OUR COUNTER: {card.ourCounter}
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
                <span>ALERT / RECOGNITION ({alertCards.length})</span>
              </div>
              <span className="text-[10px] text-amber-400/80 font-normal">{tr("Must check / adjust")}</span>
            </div>

            <div className="space-y-3">
              {alertCards.map((card: any) => (
                <div
                  key={card.cardId}
                  className="min-w-0 space-y-2.5 break-words rounded-lg border border-amber-800/60 bg-slate-900 p-3 text-xs sm:p-4"
                >
                  <div className="flex justify-between items-start">
                    <h3 className="font-bold text-amber-300 text-xs">{card.title}</h3>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-800">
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
                    <div className="text-slate-300">
                      <strong className="text-amber-400">Pre-Snap Tell:</strong> {card.triggerContext}
                    </div>
                    <div className="text-emerald-400 font-bold">
                      Protection / Hot Check: {card.ourAttack}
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
                <span>AVOID / SCHEME TRAPS ({avoidCards.length})</span>
              </div>
              <span className="text-[10px] text-rose-400/80 font-normal">{tr("Plays into their strength")}</span>
            </div>

            <div className="space-y-3">
              {avoidCards.map((card: any) => (
                <div
                  key={card.cardId}
                  className="bg-slate-900 border border-rose-800/60 rounded-lg p-4 space-y-2.5 text-xs"
                >
                  <div className="flex justify-between items-start">
                    <h3 className="font-bold text-rose-300 text-xs">{card.title}</h3>
                    <span className="text-[9px] px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800">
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
                    <div className="text-cyan-300 font-bold">
                      Safe Alternative: {card.ourAttack}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        /* Situational Call Sheet Matrix */
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            {situationalSections.map((sec: any) => (
              <div
                key={sec.situationKey}
                className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3"
              >
                <div className="flex justify-between items-center border-b border-slate-800 pb-2">
                  <div className="flex items-center gap-2">
                    <Bookmark className="w-4 h-4 text-cyan-400" />
                    <h3 className="font-bold text-white text-sm">{sec.title}</h3>
                  </div>
                  <span className="text-xs text-slate-400">
                    {sec.snapsCount} validated reps
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-[11px] p-2 bg-slate-950 rounded border border-slate-800">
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
