import React, { useState, useEffect } from 'react';
import {
  Flag,
  Clock,
  Shield,
  ArrowRight,
  TrendingUp,
  RefreshCw
} from 'lucide-react';
import { STSnapRecord, STType } from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

export const SpecialTeamsView: React.FC = () => {
  const {t: tr}=useLocale();
  const [stSnaps, setStSnaps] = useState<STSnapRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<STType>('PUNT');

  useEffect(() => {
    loadSTData();
  }, []);

  const loadSTData = async () => {
    try {
      setLoading(true);
      const data = await api.getSTSnaps();
      setStSnaps(data);
    } catch (err) {
      console.error('Failed to load ST data:', err);
    } finally {
      setLoading(false);
    }
  };

  const tabs: { type: STType; label: string }[] = [
    { type: 'PUNT', label: 'Punt Unit' },
    { type: 'PUNT_RETURN', label: 'Punt Return' },
    { type: 'KICKOFF', label: 'Kickoff Unit' },
    { type: 'KICK_RETURN', label: 'Kick Return' },
    { type: 'FIELD_GOAL', label: 'Field Goal / PAT' }
  ];

  const filteredSnaps = stSnaps.filter((s) => s.stType === activeTab);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />
        {tr("Loading Special Teams Scout Modules...")}
      </div>
    );
  }

  return (
    <div className="flex-1 p-6 bg-slate-950 text-slate-200 overflow-y-auto font-mono space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center bg-slate-900 border border-slate-800 p-4 rounded-lg">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <Flag className="w-5 h-5 text-cyan-400" />
            {tr("Special Teams Scout (Section 39-40)")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Hang Times • Operation Speeds (Snap-to-Punt & Snap-Hold-Kick) • Lane Discipline • Hold-Up Release
          </p>
        </div>
      </div>

      {/* ST Unit Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-2 text-xs">
        {tabs.map((tab) => (
          <button
            key={tab.type}
            onClick={() => setActiveTab(tab.type)}
            className={`px-3 py-1.5 rounded transition ${
              activeTab === tab.type
                ? 'bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {tab.label} ({stSnaps.filter((s) => s.stType === tab.type).length})
          </button>
        ))}
      </div>

      {/* Snap Records List */}
      <div className="space-y-4">
        {filteredSnaps.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-8 text-center text-slate-500 text-xs">
            No {activeTab} snaps logged in current game film.
          </div>
        ) : (
          filteredSnaps.map((snap) => (
            <div
              key={snap.stRecordId}
              className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-3"
            >
              <div className="flex justify-between items-start">
                <div>
                  <div className="text-[10px] text-cyan-400 font-bold uppercase">
                    RECORD {snap.stRecordId} • SNAP {snap.snapId}
                  </div>
                  <h3 className="text-sm font-bold text-white mt-0.5">
                    {snap.stType}: {snap.result}
                  </h3>
                </div>
                <ConfidenceBadge level={snap.confidence} size="sm" />
              </div>

              {/* Timing & Operation Metrics */}
              <div className="grid grid-cols-4 gap-3 text-xs bg-slate-950 p-3 rounded border border-slate-800">
                <div>
                  <span className="text-slate-500 text-[10px] block">HANG TIME (SEC):</span>
                  <strong className="text-cyan-300 text-sm">
                    {snap.hangTimeSeconds ? `${snap.hangTimeSeconds}s` : 'N/A'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block">SNAP-TO-PUNT TIME:</span>
                  <strong className="text-white text-sm">
                    {snap.snapToPuntSeconds ? `${snap.snapToPuntSeconds}s` : 'N/A'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block">SNAP-HOLD-KICK:</span>
                  <strong className="text-white text-sm">
                    {snap.snapHoldKickSeconds ? `${snap.snapHoldKickSeconds}s` : 'N/A'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 text-[10px] block">KICK PLACEMENT:</span>
                  <strong className="text-emerald-400 text-sm">
                    {snap.kickLocation || 'Middle'}
                  </strong>
                </div>
              </div>

              {/* Lane Discipline & Mechanics */}
              <div className="grid grid-cols-3 gap-3 text-[11px] text-slate-300 pt-1">
                <div>
                  <span className="text-slate-500 block text-[10px]">COVERAGE ALIGNMENT:</span>
                  {snap.coverageAlignment || 'Standard spread'}
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">LANE DISCIPLINE / CONTAIN:</span>
                  {snap.laneDiscipline} ({snap.contain})
                </div>
                <div>
                  <span className="text-slate-500 block text-[10px]">GUNNER / VICE RELEASE:</span>
                  {snap.releaseResult || 'Clean release'}
                </div>
              </div>

              {snap.notes && (
                <div className="p-2.5 bg-slate-950 rounded border border-slate-800 text-[11px] text-slate-300">
                  <strong className="text-cyan-400">{tr("SCOUT NOTE:")}</strong> {snap.notes}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
