import React, { useState, useEffect } from 'react';
import { Flag, RefreshCw } from 'lucide-react';
import { STSnapRecord, STType } from '../../server/types/football';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { Card, EmptyState, PageHeader } from '../components/ui';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

export const SpecialTeamsView: React.FC = () => {
  const { t: tr } = useLocale();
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
  const notRecorded = tr('Not recorded');
  const seconds = (v?: number | null) => (v ? `${v}s` : 'N/A');

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center bg-slate-950 text-sm text-slate-400">
        <RefreshCw className="mr-2 h-5 w-5 animate-spin text-cyan-300" />
        {tr('Loading Special Teams Scout Modules...')}
      </div>
    );
  }

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
        <PageHeader
          title={tr('Special teams')}
          subtitle={tr('Hang time, operation speed, lane discipline and gunner release, by unit')}
        />

        <div role="tablist" aria-label={tr('Special teams units')} className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.type}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.type}
              onClick={() => setActiveTab(tab.type)}
              className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-medium transition-colors ${
                activeTab === tab.type
                  ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {tr(tab.label)} ({stSnaps.filter((s) => s.stType === tab.type).length})
            </button>
          ))}
        </div>

        {filteredSnaps.length === 0 ? (
          <Card>
            <EmptyState mascot="idle"
              icon={<Flag className="h-10 w-10" />}
              title={fill(tr('No {unit} snaps logged in the current game film.'), { unit: tr(tabs.find((x) => x.type === activeTab)?.label ?? activeTab) })}
            />
          </Card>
        ) : (
          <div className="space-y-4">
            {filteredSnaps.map((snap) => (
              <Card key={snap.stRecordId}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="break-all text-xs font-medium uppercase tracking-wide text-cyan-300">
                      {fill(tr('Record {r} · Snap {s}'), { r: snap.stRecordId, s: snap.snapId })}
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-white">
                      {snap.stType}: {snap.result}
                    </h3>
                  </div>
                  <ConfidenceBadge level={snap.confidence} size="sm" />
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="text-xs text-slate-400">{tr('Hang time')}</dt>
                    <dd className="mt-1 text-base font-semibold text-cyan-200">{seconds(snap.hangTimeSeconds)}</dd>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="text-xs text-slate-400">{tr('Snap to punt')}</dt>
                    <dd className="mt-1 text-base font-semibold text-white">{seconds(snap.snapToPuntSeconds)}</dd>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="text-xs text-slate-400">{tr('Snap, hold, kick')}</dt>
                    <dd className="mt-1 text-base font-semibold text-white">{seconds(snap.snapHoldKickSeconds)}</dd>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-slate-950/50 p-3">
                    <dt className="text-xs text-slate-400">{tr('Kick placement')}</dt>
                    <dd className="mt-1 text-base font-semibold text-emerald-300">{snap.kickLocation || notRecorded}</dd>
                  </div>
                </dl>

                <dl className="mt-4 grid grid-cols-1 gap-3 text-sm text-slate-300 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-slate-400">{tr('Coverage alignment')}</dt>
                    <dd>{snap.coverageAlignment || notRecorded}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-400">{tr('Lane discipline / contain')}</dt>
                    <dd>{snap.laneDiscipline} ({snap.contain})</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-400">{tr('Gunner / vice release')}</dt>
                    <dd>{snap.releaseResult || notRecorded}</dd>
                  </div>
                </dl>

                {snap.notes && (
                  <div className="mt-4 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm text-slate-300">
                    <strong className="text-cyan-300">{tr('SCOUT NOTE:')}</strong> {snap.notes}
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
