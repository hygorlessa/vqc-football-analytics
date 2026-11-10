import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Edit3,
  Film
} from 'lucide-react';
import {
  SnapMaster,
  QCReview,
  CoverageCall,
  isPendingAuditSnapRecord,
  isFailedSnapRecord
} from '../../server/types/football';
import { api } from '../api/client';
import { useLocale } from '../i18n/LocaleContext';
import { fill } from '../../shared/i18n';
import { ConfidenceBadge } from '../components/ConfidenceBadge';
import { Button, Card, EmptyState, PageHeader } from '../components/ui';
import { CoachTip } from '../components/copilot/CoachTip';

interface Props {
  onOpenFilmRoomSnap: (gameId: string, snapId: string) => void;
}

type FilterMode = 'pending' | 'attention' | 'limited' | 'all';

export const QCQueue: React.FC<Props> = ({ onOpenFilmRoomSnap }) => {
  const { t: tr } = useLocale();
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  const [reviews, setReviews] = useState<Record<string, QCReview>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [filterMode, setFilterMode] = useState<FilterMode>('pending');

  // Reclassification Modal
  const [targetSnap, setTargetSnap] = useState<SnapMaster | null>(null);
  const [newCoverage, setNewCoverage] = useState<string>('COVER 6 / QQH');
  const [reason, setReason] = useState<string>('');

  useEffect(() => {
    loadQCData();
  }, []);

  const loadQCData = async () => {
    try {
      setLoading(true);
      const allSnaps = await api.getSnaps();
      setSnaps(allSnaps);

      // Fetch QC reviews for each snap
      const reviewMap: Record<string, QCReview> = {};
      for (const s of allSnaps) {
        const qcs = await api.getQCReviews(s.snapId);
        if (qcs.length > 0) {
          reviewMap[s.snapId] = qcs[qcs.length - 1];
        }
      }
      setReviews(reviewMap);
    } catch (err) {
      console.error('Failed to load QC queue:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleValidate = async (snap: SnapMaster) => {
    const updated = await api.updateSnap(
      snap.snapId,
      { qcStatus: 'VALIDATED', useInAnalytics: 'YES', analyticsWeight: 1.0 },
      'Validated by coach in QC Review Queue'
    );
    setSnaps((prev) => prev.map((s) => (s.snapId === updated.snapId ? updated : s)));
  };

  const handleLowerConfidence = async (snap: SnapMaster) => {
    const updated = await api.updateSnap(
      snap.snapId,
      { qcStatus: 'LIMITED', useInAnalytics: 'LIMITED', analyticsWeight: 0.5, finalConfidence: 'MEDIUM' },
      'Confidence downgraded by coach to MEDIUM / 0.5 weight'
    );
    setSnaps((prev) => prev.map((s) => (s.snapId === updated.snapId ? updated : s)));
  };

  const handleExclude = async (snap: SnapMaster) => {
    const updated = await api.updateSnap(
      snap.snapId,
      { qcStatus: 'EXCLUDED', useInAnalytics: 'NO', analyticsWeight: 0.0, finalConfidence: 'LOW' },
      'Excluded from analytics due to camera limitation or evidence failure'
    );
    setSnaps((prev) => prev.map((s) => (s.snapId === updated.snapId ? updated : s)));
  };

  const handleReclassify = async () => {
    if (!targetSnap) return;
    const updated = await api.updateSnap(
      targetSnap.snapId,
      { coverage: newCoverage as CoverageCall, qcStatus: 'RECLASSIFIED', useInAnalytics: 'YES', analyticsWeight: 1.0 },
      reason || 'Reclassified in QC Review Queue',
      'Coach Reviewer'
    );
    setSnaps((prev) => prev.map((s) => (s.snapId === updated.snapId ? updated : s)));
    setTargetSnap(null);
    setReason('');
  };

  const pendingCount = snaps.filter((s) => isPendingAuditSnapRecord(s)).length;
  const attentionCount = snaps.filter(
    (s) => s.qcStatus === 'CONTESTED' || s.qcStatus === 'EXCLUDED' || isFailedSnapRecord(s)
  ).length;
  const limitedCount = snaps.filter((s) => s.qcStatus === 'LIMITED' || s.useInAnalytics === 'LIMITED').length;

  const filteredSnaps = snaps.filter((s) => {
    if (filterMode === 'pending') {
      return isPendingAuditSnapRecord(s);
    }
    if (filterMode === 'attention') {
      return s.qcStatus === 'CONTESTED' || s.qcStatus === 'EXCLUDED' || isFailedSnapRecord(s);
    }
    if (filterMode === 'limited') {
      return s.qcStatus === 'LIMITED' || s.useInAnalytics === 'LIMITED';
    }
    return true;
  });

  const tabs: Array<{ mode: FilterMode; label: string }> = [
    { mode: 'pending', label: fill(tr('Pending ({n})'), { n: pendingCount }) },
    { mode: 'attention', label: fill(tr('Needs attention ({n})'), { n: attentionCount }) },
    { mode: 'limited', label: fill(tr('Limited data ({n})'), { n: limitedCount }) },
    { mode: 'all', label: fill(tr('All plays ({n})'), { n: snaps.length }) }
  ];

  return (
    <div className="w-full min-w-0 flex-none space-y-4 overflow-visible bg-slate-950 p-4 text-slate-200 sm:p-6 lg:flex-1 lg:overflow-y-auto lg:p-8">
      <div className="mx-auto w-full max-w-5xl space-y-5">
        <CoachTip page="qc" />
        <PageHeader title={tr('QC Queue')} subtitle={tr('Review each play before it counts at full weight in your statistics')} />

        {/* Filters */}
        <div role="tablist" aria-label={tr('QC Queue')} className="flex w-full min-w-0 flex-wrap items-center gap-1 rounded-2xl border border-white/10 bg-slate-900/70 p-1.5 text-sm">
          {tabs.map((tab) => (
            <button
              key={tab.mode}
              role="tab"
              aria-selected={filterMode === tab.mode}
              onClick={() => setFilterMode(tab.mode)}
              className={`min-h-10 rounded-xl px-4 py-2 font-medium transition-colors ${
                filterMode === tab.mode ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Review Queue Cards */}
        <div className="space-y-4">
          {!loading && filteredSnaps.length === 0 ? (
            <Card>
              <EmptyState mascot="celebrating" icon={<CheckCircle2 className="h-10 w-10 text-emerald-400" />} title={tr('QC Review Queue is clear. All snaps are validated or audited.')} />
            </Card>
          ) : (
            filteredSnaps.map((snap) => {
              const qc = reviews[snap.snapId];
              const hasLimitation = snap.filmAngle === 'ENDZONE' || snap.filmAngle === 'BROADCAST';

              return (
                <div
                  key={snap.snapId}
                  className="min-w-0 space-y-4 overflow-hidden rounded-2xl border border-white/10 bg-slate-900/70 p-4 shadow-sm shadow-black/20 sm:p-5"
                >
                  {/* Header row */}
                  <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
                        <span className="min-w-0 break-all text-sm font-bold text-white">
                          {snap.downBucket && snap.downBucket !== 'UNKNOWN'
                            ? fill(tr('{down} & {dist} · yard {yard}'), { down: snap.downBucket, dist: snap.distance ?? '?', yard: snap.yardLine ?? '?' })
                            : tr('Situation not recorded')}
                        </span>
                        <ConfidenceBadge level={snap.finalConfidence} size="sm" />
                      </div>
                      <div className="mt-1 break-all text-xs text-slate-400">
                        {snap.opponent} · Snap {snap.snapId} · {fill(tr('Camera angle: {angle}'), { angle: snap.filmAngle })}
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Button variant="ghost" className="min-h-11 py-2" onClick={() => onOpenFilmRoomSnap(snap.gameId, snap.snapId)} icon={<Film className="h-4 w-4" />}>
                        {tr('Open Film Room')}
                      </Button>
                    </div>
                  </div>

                  {/* Tactical Statement & Concerns */}
                  <div className="grid min-w-0 grid-cols-1 gap-3 text-xs md:grid-cols-2 md:gap-4">
                    <div className="min-w-0 space-y-1 break-words rounded-xl border border-white/10 bg-slate-950/50 p-4">
                      <span className="block text-xs font-medium uppercase tracking-wide text-slate-500">{tr('What the system classified')}</span>
                      <div className="text-sm font-semibold text-cyan-200">
                        {fill(tr('{coverage} · {front} front'), { coverage: snap.coverage, front: snap.front })}
                      </div>
                      <div className="text-sm text-slate-400">
                        {fill(tr('Personnel: {o} vs {d} ({b} in the box)'), { o: snap.offensivePersonnel, d: snap.defensivePersonnel, b: snap.boxCount ?? 'UNK' })}
                      </div>
                    </div>

                    <div className="min-w-0 space-y-1 break-words rounded-xl border border-white/10 bg-slate-950/50 p-4">
                      <span className="block text-xs font-medium uppercase tracking-wide text-slate-500">{tr('What QC found')}</span>
                      {qc ? (
                        <p className="break-words text-amber-300 text-sm">{qc.comment}</p>
                      ) : hasLimitation ? (
                        <p className="break-words text-amber-300 text-sm">
                          {fill(tr('Camera limitation: the {angle} angle does not show the whole secondary.'), { angle: snap.filmAngle })}
                        </p>
                      ) : (
                        <p className="text-sm text-slate-400">{tr('No contradictory evidence detected.')}</p>
                      )}
                    </div>
                  </div>

                  {/* Action Bar */}
                  <div className="flex min-w-0 flex-col gap-3 border-t border-slate-800/80 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div className="text-sm text-slate-400">
                      {fill(tr('Counts in the stats at {w} weight ({use})'), { w: snap.analyticsWeight, use: snap.useInAnalytics })}
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        onClick={() => handleValidate(snap)}
                        title={tr('Counts at full weight (1.0)')}
                        className="min-h-11 px-3 py-2 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
                      >
                        <CheckCircle2 className="h-4 w-4" /> {tr('Validate')}
                      </button>
                      <button
                        onClick={() => handleLowerConfidence(snap)}
                        title={tr('Keeps it, but counts half (0.5) with medium confidence')}
                        className="min-h-11 px-3 py-2 inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 text-sm font-medium text-amber-200 transition-colors hover:bg-amber-500/20"
                      >
                        <AlertTriangle className="h-4 w-4" /> {tr('Lower weight')}
                      </button>
                      <button
                        onClick={() => {
                          setTargetSnap(snap);
                          setNewCoverage(snap.coverage);
                        }}
                        className="min-h-11 px-3 py-2 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 text-sm font-medium text-slate-100 transition-colors hover:bg-white/10"
                      >
                        <Edit3 className="h-4 w-4 text-cyan-300" /> {tr('Reclassify')}
                      </button>
                      <button
                        onClick={() => handleExclude(snap)}
                        title={tr('Removes it from the statistics (weight 0)')}
                        className="min-h-11 px-3 py-2 inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/20"
                      >
                        <XCircle className="h-4 w-4" /> {tr('Exclude')}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* RECLASSIFY MODAL */}
      {targetSnap && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:p-4">
          <div className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-slate-900 p-5 text-sm shadow-2xl sm:p-6">
            <h3 className="border-b border-white/10 pb-3 text-base font-semibold text-white">
              {fill(tr('Reclassify play {id}'), { id: targetSnap.snapId })}
            </h3>

            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block font-medium text-slate-300">{tr('New Coverage Call:')}</label>
                <select
                  value={newCoverage}
                  onChange={(e) => setNewCoverage(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-white"
                >
                  <option value="COVER 0">COVER 0</option>
                  <option value="COVER 1">COVER 1</option>
                  <option value="COVER 2">COVER 2</option>
                  <option value="TAMPA 2">TAMPA 2</option>
                  <option value="COVER 3 SKY">COVER 3 SKY</option>
                  <option value="COVER 4 QUARTERS">COVER 4 QUARTERS</option>
                  <option value="2-READ / PALMS">2-READ / PALMS</option>
                  <option value="COVER 6 / QQH">COVER 6 / QQH</option>
                  <option value="UNKNOWN">UNKNOWN</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block font-medium text-slate-300">{tr('Audit Reason:')}</label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Explain why this classification was revised..."
                  rows={3}
                  className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-white placeholder:text-slate-500"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
              <Button variant="secondary" onClick={() => setTargetSnap(null)}>{tr('Cancel')}</Button>
              <Button variant="primary" onClick={handleReclassify}>{tr('Reclassify & Update History')}</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
