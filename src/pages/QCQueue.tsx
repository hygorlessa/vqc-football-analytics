import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Edit3,
  RefreshCw,
  Film,
  Camera,
  ArrowRight
} from 'lucide-react';
import {
  SnapMaster,
  QCReview,
  CoverageCall,
  DefensiveFront,
  isPendingAuditSnapRecord,
  isFailedSnapRecord
} from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import { ConfidenceBadge } from '../components/ConfidenceBadge';

interface Props {
  onOpenFilmRoomSnap: (gameId: string, snapId: string) => void;
}

export const QCQueue: React.FC<Props> = ({ onOpenFilmRoomSnap }) => {
  const {t: tr}=useLocale();
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  const [reviews, setReviews] = useState<Record<string, QCReview>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [filterMode, setFilterMode] = useState<'pending' | 'attention' | 'limited' | 'all'>('pending');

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

  return (
    <div className="w-full min-w-0 flex-none space-y-4 overflow-visible bg-slate-950 p-3 font-mono text-slate-200 sm:p-5 lg:flex-1 lg:overflow-y-auto lg:p-6">
      {/* Header */}
      <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-amber-400" />
            {tr("Quality Control Review Queue")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {tr("Strict disproval gate. Enforces camera awareness and prevents confirmation bias.")}
          </p>
        </div>

        {/* Filter Pills */}
        <div className="flex w-full min-w-0 flex-wrap items-center gap-2 rounded border border-slate-800 bg-slate-950 p-2 text-xs lg:w-auto">
          <button
            onClick={() => setFilterMode('pending')}
            className={`min-h-10 px-3 py-2 rounded transition ${
              filterMode === 'pending'
                ? 'bg-amber-950 text-amber-300 border border-amber-800 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Pending QC ({pendingCount})
          </button>
          <button
            onClick={() => setFilterMode('attention')}
            className={`min-h-10 px-3 py-2 rounded transition ${
              filterMode === 'attention'
                ? 'bg-purple-950 text-purple-300 border border-purple-800 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Contested / Failed ({attentionCount})
          </button>
          <button
            onClick={() => setFilterMode('limited')}
            className={`min-h-10 px-3 py-2 rounded transition ${
              filterMode === 'limited'
                ? 'bg-cyan-950 text-cyan-300 border border-cyan-800 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Limited Data ({limitedCount})
          </button>
          <button
            onClick={() => setFilterMode('all')}
            className={`min-h-10 px-3 py-2 rounded transition ${
              filterMode === 'all'
                ? 'bg-slate-800 text-white font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            All Snaps ({snaps.length})
          </button>
        </div>
      </div>

      {/* Review Queue Cards */}
      <div className="space-y-3">
        {filteredSnaps.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-lg p-8 text-center text-slate-500 text-xs">
            <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-emerald-400" />
            {tr("QC Review Queue is clear. All snaps are validated or audited.")}
          </div>
        ) : (
          filteredSnaps.map((snap) => {
            const qc = reviews[snap.snapId];
            const hasLimitation = snap.filmAngle === 'ENDZONE' || snap.filmAngle === 'BROADCAST';

            return (
              <div
                key={snap.snapId}
                className="min-w-0 space-y-3 overflow-hidden rounded-lg border border-slate-800 bg-slate-900 p-3 transition hover:border-slate-700 sm:p-4"
              >
                {/* Header row */}
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
                    <span className="min-w-0 break-all text-sm font-bold text-white">
                      Snap {snap.snapId} ({snap.opponent})
                    </span>
                    <span className="text-xs text-cyan-400">
                      {snap.downBucket} & {snap.distance ?? '?'} • Yard {snap.yardLine ?? 'UNK'}
                    </span>
                    <ConfidenceBadge level={snap.finalConfidence} size="sm" />
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-400">
                      Angle: {snap.filmAngle}
                    </span>
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <button
                      onClick={() => onOpenFilmRoomSnap(snap.gameId, snap.snapId)}
                      className="flex min-h-11 items-center gap-2 rounded-md px-2 text-xs font-mono text-cyan-300 hover:bg-slate-800 hover:text-cyan-200"
                    >
                      <Film className="w-3.5 h-3.5" /> {tr("Open Film Room")}
                    </button>
                  </div>
                </div>

                {/* Tactical Statement & Concerns */}
                <div className="grid min-w-0 grid-cols-1 gap-3 text-xs md:grid-cols-2 md:gap-4">
                  <div className="min-w-0 space-y-1 overflow-wrap-anywhere rounded border border-slate-800/80 bg-slate-950 p-3 break-words">
                    <span className="text-slate-500 text-[10px] block">{tr("PROPOSED CLASSIFICATION:")}</span>
                    <div className="text-cyan-300 font-bold">
                      {snap.coverage} • {snap.front} Front
                    </div>
                    <div className="text-slate-400 text-[11px]">
                      Personnel: {snap.offensivePersonnel} vs {snap.defensivePersonnel} ({snap.boxCount ?? 'UNK'} in box)
                    </div>
                  </div>

                  <div className="min-w-0 space-y-1 overflow-wrap-anywhere rounded border border-slate-800/80 bg-slate-950 p-3 break-words">
                    <span className="text-slate-500 text-[10px] block">{tr("QC AUDIT ASSESSMENT:")}</span>
                    {qc ? (
                      <p className="break-words text-amber-300 text-xs sm:text-[11px]">{qc.comment}</p>
                    ) : hasLimitation ? (
                      <p className="break-words text-amber-300 text-xs sm:text-[11px]">
                        Camera Limitation: {snap.filmAngle} angle restricts complete secondary view.
                      </p>
                    ) : (
                      <p className="text-slate-400 text-[11px]">{tr("No contradictory evidence detected.")}</p>
                    )}
                  </div>
                </div>

                {/* Action Bar */}
                <div className="flex min-w-0 flex-col gap-3 border-t border-slate-800/80 pt-3 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <div className="text-[11px] text-slate-400">
                    {tr("Analytics Weight:")} <strong className="text-white">{snap.analyticsWeight}</strong> ({snap.useInAnalytics})
                  </div>

                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleValidate(snap)}
                      className="min-h-11 px-3 py-2 bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-700 rounded flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> {tr("Validate (1.0 wt)")}
                    </button>
                    <button
                      onClick={() => handleLowerConfidence(snap)}
                      className="min-h-11 px-3 py-2 bg-amber-950 hover:bg-amber-900 text-amber-300 border border-amber-700 rounded flex items-center gap-1"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> {tr("Lower to Medium (0.5 wt)")}
                    </button>
                    <button
                      onClick={() => {
                        setTargetSnap(snap);
                        setNewCoverage(snap.coverage);
                      }}
                      className="min-h-11 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-cyan-400" /> {tr("Reclassify")}
                    </button>
                    <button
                      onClick={() => handleExclude(snap)}
                      className="min-h-11 px-3 py-2 bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-800 rounded flex items-center gap-1"
                    >
                      <XCircle className="w-3.5 h-3.5" /> {tr("Exclude (0 wt)")}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* RECLASSIFY MODAL */}
      {targetSnap && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:p-4">
          <div className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 p-4 font-mono text-xs shadow-2xl sm:p-5">
            <h3 className="font-bold text-white text-sm border-b border-slate-800 pb-2">
              Reclassify Snap {targetSnap.snapId}
            </h3>

            <div className="space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">{tr("New Coverage Call:")}</label>
                <select
                  value={newCoverage}
                  onChange={(e) => setNewCoverage(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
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
                <label className="block text-slate-400 mb-1">{tr("Audit Reason:")}</label>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Explain why this classification was revised..."
                  rows={3}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                onClick={() => setTargetSnap(null)}
                className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded"
              >
                {tr("Cancel")}
              </button>
              <button
                onClick={handleReclassify}
                className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded font-bold"
              >
                {tr("Reclassify & Update History")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
