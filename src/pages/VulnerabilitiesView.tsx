import React, { useState, useEffect } from 'react';
import {
  Target,
  Sparkles,
  ArrowRight,
  TrendingUp,
  RefreshCw,
  Info
} from 'lucide-react';
import { VulnerabilityRecord } from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';

export const VulnerabilitiesView: React.FC = () => {
  const {t: tr}=useLocale();
  const [vulnerabilities, setVulnerabilities] = useState<VulnerabilityRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    loadVulns();
  }, []);

  const loadVulns = async () => {
    try {
      setLoading(true);
      const data = await api.getVulnerabilities();
      setVulnerabilities(data);
    } catch (err) {
      console.error('Failed to load vulnerabilities:', err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />
        {tr("Calculating Vulnerability Priority Scores (VPS)...")}
      </div>
    );
  }

  return (
    <div className="flex-1 p-6 bg-slate-950 text-slate-200 overflow-y-auto font-mono space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-4 rounded-lg">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <Target className="w-5 h-5 text-cyan-400" />
            {tr("Vulnerability Priority Score (VPS) Board")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            VPS (0–20) = Frequency (1-5) + Confidence (1-5) + Inducibility (1-5) + Exploitability (1-5)
          </p>
        </div>

        <div className="text-xs text-slate-400 bg-slate-950 px-3 py-1.5 rounded border border-slate-800">
          {tr("Total Exploitable Targets:")} <strong className="text-white">{vulnerabilities.length}</strong>
        </div>
      </div>

      {/* VPS Score Scale Guide */}
      <div className="grid grid-cols-5 gap-2 text-center text-xs">
        <div className="p-2 rounded bg-cyan-950/80 border border-cyan-600 text-cyan-300">
          <strong className="block text-sm">17–20</strong>
          <span className="text-[10px]">{tr("PRIMARY TARGET")}</span>
        </div>
        <div className="p-2 rounded bg-emerald-950/80 border border-emerald-600 text-emerald-300">
          <strong className="block text-sm">13–16</strong>
          <span className="text-[10px]">{tr("STRONG TARGET")}</span>
        </div>
        <div className="p-2 rounded bg-amber-950/80 border border-amber-600 text-amber-300">
          <strong className="block text-sm">9–12</strong>
          <span className="text-[10px]">{tr("SECONDARY IDEA")}</span>
        </div>
        <div className="p-2 rounded bg-slate-900 border border-slate-800 text-slate-400">
          <strong className="block text-sm">5–8</strong>
          <span className="text-[10px]">{tr("WATCH LIST")}</span>
        </div>
        <div className="p-2 rounded bg-rose-950/60 border border-rose-900 text-rose-400">
          <strong className="block text-sm">0–4</strong>
          <span className="text-[10px]">{tr("DO NOT BUILD AROUND")}</span>
        </div>
      </div>

      {/* Vulnerabilities Cards */}
      <div className="space-y-4">
        {vulnerabilities.map((v) => {
          const isPrimary = v.priority === 'PRIMARY GAME PLAN TARGET';
          const isStrong = v.priority === 'STRONG TARGET';
          const isProvisional = v.isProvisional || v.priority === 'PROVISIONAL VPS';

          return (
            <div
              key={v.vulnerabilityId}
              className={`bg-slate-900 border rounded-lg p-5 space-y-3 transition ${
                isPrimary
                  ? 'border-cyan-500 shadow-lg shadow-cyan-950/40'
                  : isStrong
                  ? 'border-emerald-600/70'
                  : isProvisional
                  ? 'border-amber-700/70'
                  : 'border-slate-800'
              }`}
            >
              {/* Header */}
              <div className="flex justify-between items-start">
                <div>
                  <div className="text-[10px] text-slate-400 uppercase flex items-center gap-2">
                    <span>{tr("TRIGGER CONTEXT:")} <strong className="text-white">{v.triggerContext}</strong></span>
                    <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                      isProvisional
                        ? 'bg-amber-950/80 border-amber-700 text-amber-300'
                        : 'bg-emerald-950/80 border-emerald-700 text-emerald-300'
                    }`}>
                      {isProvisional ? 'PROVISIONAL (GENERIC RULE LIBRARY)' : 'VALIDATED OPPONENT FILM EVIDENCE'}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-cyan-300 mt-0.5">
                    Target: {v.playerOrStructure}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <div className="text-right">
                    <span className="text-sm font-black text-amber-400 bg-amber-950/80 px-2 py-0.5 rounded border border-amber-800">
                      VPS: {v.vps} / 20
                    </span>
                    <div className="text-[10px] text-slate-400 mt-1">{v.priority}</div>
                  </div>
                </div>
              </div>

              {/* Behavior & Conflict */}
              <div className="space-y-1 text-xs text-slate-300 bg-slate-950 p-3 rounded border border-slate-800">
                <div><span className="text-slate-500">{tr("Observed Opponent Evidence:")}</span> {v.observedBehavior}</div>
                <div><span className="text-slate-500">{tr("Conflict Assessment:")}</span> <strong className="text-white">{v.conflictCreated}</strong></div>
                <div className="text-[11px] text-cyan-400 pt-1 flex items-center justify-between">
                  <span>Sample Evidence: {v.sampleN}</span>
                  {v.opponentEvidence && (
                    <span className="text-slate-400">
                      {tr("Observed Breakdowns on Film:")} <strong className="text-white">{v.opponentEvidence.observedBreakdowns}</strong>
                    </span>
                  )}
                </div>
              </div>

              {/* VPS 4-Factor Breakdown */}
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                <div className="p-1.5 bg-slate-950 rounded border border-slate-800/80">
                  <span className="text-[10px] text-slate-500 block">FREQUENCY (1-5)</span>
                  <strong className="text-white">{v.frequency1to5} / 5</strong>
                </div>
                <div className="p-1.5 bg-slate-950 rounded border border-slate-800/80">
                  <span className="text-[10px] text-slate-500 block">CONFIDENCE (1-5)</span>
                  <strong className="text-white">{v.confidence1to5} / 5</strong>
                </div>
                <div className="p-1.5 bg-slate-950 rounded border border-slate-800/80">
                  <span className="text-[10px] text-slate-500 block">INDUCIBILITY (1-5)</span>
                  <strong className="text-cyan-400">{v.inducibility1to5} / 5</strong>
                  <span className="block text-[9px] text-slate-500">
                    Obs: {v.observedInducibility1to5 ?? 'N/A'} | Rule: {v.theoreticalInducibility1to5 ?? v.inducibility1to5}
                  </span>
                </div>
                <div className="p-1.5 bg-slate-950 rounded border border-slate-800/80">
                  <span className="text-[10px] text-slate-500 block">EXPLOITABILITY (1-5)</span>
                  <strong className="text-emerald-400">{v.exploitability1to5} / 5</strong>
                  <span className="block text-[9px] text-slate-500">
                    Obs: {v.observedExploitability1to5 ?? 'N/A'} | Rule: {v.theoreticalExploitability1to5 ?? v.exploitability1to5}
                  </span>
                </div>
              </div>

              {/* 3-Step Game Plan Attack & Counter (Mandatory Counter-Counter) */}
              <div className="grid grid-cols-3 gap-3 text-xs pt-2 border-t border-slate-800/80">
                <div className="p-2.5 bg-slate-950/60 rounded border border-slate-800">
                  <span className="text-[10px] font-bold text-slate-400 block mb-1">{tr("1. HOW TO INDUCE IT:")}</span>
                  <p className="text-slate-200 text-[11px]">{v.inductionMethod}</p>
                </div>

                <div className="p-2.5 bg-cyan-950/30 rounded border border-cyan-800/60">
                  <span className="text-[10px] font-bold text-cyan-400 block mb-1">
                    2. PRIMARY ATTACK {v.ruleLibrarySuggestion ? `(RULE ${v.ruleLibrarySuggestion.ruleId})` : ''}:
                  </span>
                  <p className="text-cyan-200 text-[11px] font-semibold">{v.primaryAttack}</p>
                </div>

                <div className="p-2.5 bg-emerald-950/30 rounded border border-emerald-800/60">
                  <span className="text-[10px] font-bold text-emerald-400 block mb-1">{tr("3. COUNTER DEFENSIVE ANSWER:")}</span>
                  <p className="text-emerald-200 text-[11px]">{v.counter}</p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
