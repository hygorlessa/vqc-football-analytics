import React, { useState, useEffect } from 'react';
import {
  Users,
  ShieldAlert,
  ArrowRight,
  TrendingUp,
  RefreshCw,
  AlertCircle
} from 'lucide-react';
import { PlayerProfile } from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

export const PlayerProfilesView: React.FC = () => {
  const {t: tr}=useLocale();
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedTeam, setSelectedTeam] = useState<string>('ALL');

  useEffect(() => {
    loadPlayers();
  }, []);

  const loadPlayers = async () => {
    try {
      setLoading(true);
      const data = await api.getPlayers();
      setPlayers(data);
    } catch (err) {
      console.error('Failed to load players:', err);
    } finally {
      setLoading(false);
    }
  };

  const filteredPlayers = players.filter((p) => {
    if (selectedTeam !== 'ALL' && p.team !== selectedTeam) return false;
    return true;
  });

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />
        {tr("Loading Player Tendency Engine...")}
      </div>
    );
  }

  return (
    <div className="flex-1 p-6 bg-slate-950 text-slate-200 overflow-y-auto font-mono space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-4 rounded-lg">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <Users className="w-5 h-5 text-cyan-400" />
            {tr("Player Tendency Engine (Section 73)")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Jersey-Verified Tracking • Press/Off Alignments • Hip Opening Tells • Never Fabricate Identity
          </p>
        </div>

        <select
          value={selectedTeam}
          onChange={(e) => setSelectedTeam(e.target.value)}
          className="bg-slate-950 border border-slate-700 rounded px-3 py-1.5 text-xs text-cyan-300 font-bold"
        >
          <option value="ALL">{tr("All Teams")}</option>
          {[...new Set(players.map((p) => p.team).filter(Boolean))].sort().map((team) => (
            <option key={team} value={team}>{team}</option>
          ))}
        </select>
      </div>

      {/* Players Cards Grid */}
      <div className="grid grid-cols-2 gap-4">
        {filteredPlayers.map((player) => (
          <div
            key={player.playerKey}
            className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-3 hover:border-slate-700 transition"
          >
            {/* Header */}
            <div className="flex justify-between items-start">
              <div>
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded bg-cyan-950 border border-cyan-800 flex items-center justify-center font-bold text-cyan-300 text-xs">
                    #{player.jerseyNo}
                  </span>
                  <h3 className="text-sm font-bold text-white">
                    {player.playerName || `Player #${player.jerseyNo}`}
                  </h3>
                  <span className="text-[10px] text-slate-400 bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800">
                    {player.team}
                  </span>
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {player.role} • Position: <strong className="text-cyan-400">{player.positionGroup}</strong> • Side: {player.side}
                </div>
              </div>

              <ConfidenceBadge level={player.tendencyConfidence} size="sm" />
            </div>

            {/* Metric Bars */}
            <div className="grid grid-cols-4 gap-2 text-center text-xs bg-slate-950 p-2.5 rounded border border-slate-800">
              <div>
                <span className="text-slate-500 text-[9px] block">{tr("IDENTIFIABLE SNAPS")}</span>
                <strong className="text-white">{player.identifiableSnaps}</strong>
              </div>
              <div>
                <span className="text-slate-500 text-[9px] block">PRESS / OFF</span>
                <strong className="text-cyan-300">{player.pressSnaps} / {player.offSnaps}</strong>
              </div>
              <div>
                <span className="text-slate-500 text-[9px] block">LEVERAGE (IN/OUT)</span>
                <strong className="text-white">{player.insideLeverage} / {player.outsideLeverage}</strong>
              </div>
              <div>
                <span className="text-slate-500 text-[9px] block">EARLY HIP TURNS</span>
                <strong className="text-amber-400">{player.earlyHipOpenings} / {player.verticalReleases || 1}</strong>
              </div>
            </div>

            {/* Primary Tendency & Exploit */}
            <div className="space-y-1.5 text-xs text-slate-300">
              <div className="p-2.5 bg-slate-950 rounded border border-slate-800">
                <span className="text-cyan-400 block text-[10px] font-bold">{tr("OBSERVED PLAYER TENDENCY:")}</span>
                <p className="text-white text-[11px] mt-0.5">{player.primaryTendency}</p>
              </div>

              <div className="p-2.5 bg-emerald-950/40 rounded border border-emerald-800/80">
                <span className="text-emerald-400 block text-[10px] font-bold">{tr("TACTICAL EXPLOIT NOTE:")}</span>
                <p className="text-emerald-200 text-[11px] mt-0.5">{player.exploitNote}</p>
              </div>

              {player.doNotAssume && (
                <div className="p-2 bg-amber-950/30 rounded border border-amber-800/50 text-[10px] text-amber-300 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <div>
                    <strong>{tr("DO NOT ASSUME:")}</strong> {player.doNotAssume}
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
