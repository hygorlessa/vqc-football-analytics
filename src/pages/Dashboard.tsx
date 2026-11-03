import React, { useEffect, useState } from 'react';
import {
  TrendingUp,
  ShieldCheck,
  Target,
  Film,
  Sparkles,
  ArrowRight,
  Database,
  Compass,
  AlertTriangle,
  RefreshCw
} from 'lucide-react';
import {
  APP_VERSION,
  SnapMaster,
  TendencyRecord,
  VulnerabilityRecord,
  GameRecord,
  isPendingAuditSnapRecord,
  isTerminalAuditedSnapRecord,
  isFailedSnapRecord
} from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

interface Props {
  onNavigateToTab: (tab: any) => void;
  onOpenFilmRoom: (gameId: string) => void;
}

export const Dashboard: React.FC<Props> = ({ onNavigateToTab, onOpenFilmRoom }) => {
  const {t}=useLocale();
  const [games, setGames] = useState<GameRecord[]>([]);
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  const [tendencies, setTendencies] = useState<TendencyRecord[]>([]);
  const [vulnerabilities, setVulnerabilities] = useState<VulnerabilityRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [g, s, t, v] = await Promise.all([
        api.getGames(),
        api.getSnaps(),
        api.getTendencies(),
        api.getVulnerabilities()
      ]);
      setGames(g);
      setSnaps(s);
      setTendencies(t);
      setVulnerabilities(v);
    } catch (err) {
      console.error('Failed to load dashboard:', err);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />{t("Loading VQC Intelligence Center...")}</div>
    );
  }

  const terminalAuditedSnaps = snaps.filter((s) => isTerminalAuditedSnapRecord(s));
  const validatedSnaps = snaps.filter(
    (s) => (s.qcStatus === 'VALIDATED' || s.qcStatus === 'RECLASSIFIED') && !isFailedSnapRecord(s)
  );
  const limitedSnaps = snaps.filter((s) => s.qcStatus === 'LIMITED' && !isFailedSnapRecord(s));
  const contestedSnaps = snaps.filter((s) => s.qcStatus === 'CONTESTED' && !isFailedSnapRecord(s));
  const pendingQCSnaps = snaps.filter((s) => isPendingAuditSnapRecord(s));
  const failedSnaps = snaps.filter((s) => isFailedSnapRecord(s));

  // Identifiable Rates
  const identifiableCoverage = snaps.filter((s) => s.coverage && s.coverage !== 'UNKNOWN').length;
  const identifiableFront = snaps.filter((s) => s.front && s.front !== 'UNKNOWN').length;
  const coverageIdentRate = snaps.length > 0 ? ((identifiableCoverage / snaps.length) * 100).toFixed(0) : '0';
  const frontIdentRate = snaps.length > 0 ? ((identifiableFront / snaps.length) * 100).toFixed(0) : '0';

  const strongTendencies = tendencies.filter((t) => t.strength === 'STRONG TENDENCY');
  const primaryTargets = vulnerabilities.filter((v) => v.priority === 'PRIMARY GAME PLAN TARGET');

  return (
    <div className="min-w-0 flex-1 space-y-5 overflow-y-auto bg-slate-950 p-3 font-mono text-slate-200 sm:p-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-gradient-to-r from-[#0B132B] to-[#1C2541] p-5 rounded-lg border border-slate-800 shadow-xl">
        <div>
          <h1 className="text-xl font-black tracking-wider text-white uppercase flex items-center gap-2.5">
            <span>{t("VQC Command Center")}</span>
            <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800 font-normal">{t("College & Pro Film System")}</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">{t("Evidence-First Analytics • Identifiable Denominators • Zero Fake Precision")}</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => onNavigateToTab('game-plan')}
            className="px-3.5 py-2 bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow"
          >
            <Sparkles className="w-4 h-4" />
            <span>{t("Open Game Plan Board")}</span>
          </button>
        </div>
      </div>

      {/* Top Level Metric Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Total Snaps, Terminal Audited & Full-Weight Validated (P1-4) */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex justify-between items-center text-slate-400 text-xs">
            <span>{t("TOTAL SNAPS")}</span>
            <Film className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold text-white flex items-baseline gap-2 flex-wrap">
            <span>{snaps.length}</span>
            <span className="text-xs font-normal text-cyan-300">
              ({terminalAuditedSnaps.length} terminal audited)
            </span>
          </div>
          <div className="text-[11px] text-slate-400">
            <span className="text-emerald-400 font-bold">{validatedSnaps.length} full-weight validated</span> •{' '}
            {limitedSnaps.length} limited (0.5 wt)
            {contestedSnaps.length > 0 ? ` • ${contestedSnaps.length} contested` : ''}
            {failedSnaps.length > 0 ? ` • ${failedSnaps.length} failed` : ''}
          </div>
        </div>

        {/* Strong Tendencies */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex justify-between items-center text-slate-400 text-xs">
            <span>{t("STRONG TENDENCIES")}</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-emerald-400">
            {strongTendencies.length}
          </div>
          <div className="text-[11px] text-slate-400">
            N ≥ 6, Rate ≥ 65%, Lift ≥ 1.35x
          </div>
        </div>

        {/* Actionable VPS Targets */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex justify-between items-center text-slate-400 text-xs">
            <span>{t("PRIMARY TARGETS (VPS 17-20)")}</span>
            <Target className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-bold text-cyan-300">
            {primaryTargets.length}
          </div>
          <div className="text-[11px] text-slate-400">
            Repeatable • Inducible • Punishable
          </div>
        </div>

        {/* Pending QC Queue */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-2">
          <div className="flex justify-between items-center text-slate-400 text-xs">
            <span>{t("PENDING QC REVIEW")}</span>
            <ShieldCheck className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold text-amber-400">
            {pendingQCSnaps.length}
          </div>
          <div className="text-[11px] text-slate-400">
            {failedSnaps.length > 0
              ? `${failedSnaps.length} failed • ${contestedSnaps.length} contested`
              : t('Disprove audit required before full weight')}
          </div>
        </div>
      </div>

      {/* SECTION 109: DATA QUALITY DASHBOARD */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex justify-between items-center border-b border-slate-800 pb-2">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400" />
            <h2 className="text-xs font-bold text-white uppercase tracking-wider">{t("Data Quality & Evidence Discipline Dashboard")}</h2>
          </div>
          <span className="text-[10px] text-slate-500">
            Prevents apparent tactical insights from hiding poor data quality
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs xl:grid-cols-4">
          <div className="p-3 bg-slate-950 rounded border border-slate-800 space-y-1">
            <span className="text-slate-500 block text-[10px]">{t("COVERAGE IDENTIFIABLE:")}</span>
            <div className="text-base font-bold text-white">
              {coverageIdentRate}%{' '}
              <span className="text-xs font-normal text-slate-400">
                ({identifiableCoverage} / {snaps.length})
              </span>
            </div>
            <p className="text-[10px] text-slate-500">{t("Only identifiable reps used in coverage denominators!")}</p>
          </div>

          <div className="p-3 bg-slate-950 rounded border border-slate-800 space-y-1">
            <span className="text-slate-500 block text-[10px]">{t("FRONT IDENTIFIABLE:")}</span>
            <div className="text-base font-bold text-white">
              {frontIdentRate}%{' '}
              <span className="text-xs font-normal text-slate-400">
                ({identifiableFront} / {snaps.length})
              </span>
            </div>
            <p className="text-[10px] text-slate-500">{t("Endzone clips confirm fronts even when DBs are off-screen.")}</p>
          </div>

          <div className="p-3 bg-slate-950 rounded border border-slate-800 space-y-1">
            <span className="text-slate-500 block text-[10px]">{t("ANALYTICS WEIGHT LOGIC:")}</span>
            <div className="text-base font-bold text-emerald-400">
              {validatedSnaps.length} <span className="text-xs text-slate-400">at 1.0 weight</span>
            </div>
            <p className="text-[10px] text-slate-500">{t("Limited snaps receive 0.5 weight; Excluded receive 0.")}</p>
          </div>

          <div className="p-3 bg-slate-950 rounded border border-slate-800 space-y-1">
            <span className="text-slate-500 block text-[10px]">{t("DISPROVE CRITERIA:")}</span>
            <div className="text-base font-bold text-cyan-400">
              6-Pillar Audit Active
            </div>
            <p className="text-[10px] text-slate-500">
              Guards against result bias & assignment speculation.
            </p>
          </div>
        </div>
      </div>

      {/* Main Grid: Active Games & Actionable Game Plan Leaderboard */}
      <div className="grid grid-cols-2 gap-6">
        {/* Active Opponents & Games */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex justify-between items-center border-b border-slate-800 pb-2">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <Film className="w-4 h-4 text-cyan-400" />
              Game Film Library
            </h3>
            <button
              onClick={() => onNavigateToTab('games')}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
            >
              Manage Games <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2">
            {games.map((g) => (
              <div
                key={g.gameId}
                className="bg-slate-950 border border-slate-800 rounded p-3 flex justify-between items-center hover:border-slate-700 transition"
              >
                <div>
                  <div className="text-xs font-bold text-white">
                    vs {g.opponent} ({g.season})
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {g.totalSnaps} snaps • {g.validatedSnaps} validated • Unit: {g.targetUnit}
                  </div>
                </div>

                <button
                  onClick={() => onOpenFilmRoom(g.gameId)}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded text-xs font-mono border border-slate-700 flex items-center gap-1.5 transition"
                >
                  <Film className="w-3.5 h-3.5" />
                  Film Room
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Actionable Tendency Highlights */}
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-4 space-y-3">
          <div className="flex justify-between items-center border-b border-slate-800 pb-2">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-emerald-400" />{t("High-Lift Tendencies")}</h3>
            <button
              onClick={() => onNavigateToTab('tendencies')}
              className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
            >{t("All Tendencies")}<ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-2">
            {tendencies.slice(0, 3).map((t) => (
              <div
                key={t.tendencyId}
                className="bg-slate-950 border border-slate-800 rounded p-3 space-y-1.5"
              >
                <div className="flex justify-between items-center text-xs">
                  <span className="font-bold text-white">{t.scoutStatement}</span>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 font-bold">
                    Score: {t.score}/100
                  </span>
                </div>
                <div className="text-[11px] text-cyan-300 flex items-center gap-3">
                  <span>N: {t.numeratorN}/{t.denominatorN} ({(t.rate * 100).toFixed(0)}%)</span>
                  <span>Baseline: {(t.baselineRate * 100).toFixed(0)}%</span>
                  <span className="text-emerald-400 font-bold">Lift: {t.lift}x</span>
                </div>
                {t.primaryAttack && (
                  <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-900">
                    <strong className="text-slate-300">Attack:</strong> {t.primaryAttack}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
