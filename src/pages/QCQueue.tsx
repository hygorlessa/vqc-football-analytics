import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Edit3,
  Film,
  RefreshCw,
  X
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
import { Badge, Button, Card, EmptyState, PageHeader } from '../components/ui';
import { CoachTip } from '../components/copilot/CoachTip';

interface Props {
  onOpenFilmRoomSnap: (gameId: string, snapId: string) => void;
}

type FilterMode = 'pending' | 'attention' | 'limited' | 'all';
type Decision = 'validate' | 'lower' | 'exclude';

// What each decision writes. The three hints on the buttons say the same thing in words.
const DECISION_PATCH = {
  validate: { qcStatus: 'VALIDATED', useInAnalytics: 'YES', analyticsWeight: 1.0 },
  lower: { qcStatus: 'LIMITED', useInAnalytics: 'LIMITED', analyticsWeight: 0.5, finalConfidence: 'MEDIUM' },
  exclude: { qcStatus: 'EXCLUDED', useInAnalytics: 'NO', analyticsWeight: 0.0, finalConfidence: 'LOW' }
} as const;

const DECISION_REASON: Record<Decision, string> = {
  validate: 'Validated by coach in QC Review Queue',
  lower: 'Confidence downgraded by coach to MEDIUM / 0.5 weight',
  exclude: 'Excluded from analytics due to camera limitation or evidence failure'
};

const isKnown = (value?: string) => Boolean(value) && value !== 'UNKNOWN';
/** A play whose system classification is empty: no coverage and no front were identified. */
export const hasNoClassification = (s: Pick<SnapMaster, 'coverage' | 'front'>) => !isKnown(s.coverage) && !isKnown(s.front);

// The coach API (UpdateSnapCoachInputSchema) only accepts these QC statuses. A play still waiting for audit has another
// status (for example UPLOADED), which cannot be written back, so a decision on it cannot be undone from here.
const COACH_WRITABLE_QC_STATUSES = ['VALIDATED', 'RECLASSIFIED', 'LIMITED', 'CONTESTED', 'DISPUTED', 'EXCLUDED', 'REVIEW_REQUIRED'];
export const canRestoreQcStatus = (status?: string) => COACH_WRITABLE_QC_STATUSES.includes(status ?? '');

type Undo = Array<{ snapId: string; previous: Partial<SnapMaster>; restorable: boolean }>;
type Notice = { kind: 'ok' | 'error'; text: string; undo?: Undo };

/** Undo is offered only when every play can really be put back; otherwise the notice says how to change it later. */
const undoOrHint = (done: Undo, text: string, hint: string): { text: string; undo?: Undo } =>
  done.every((d) => d.restorable) ? { text, undo: done } : { text: `${text} ${hint}` };

const previousValues = (snap: SnapMaster, keys: string[]): Partial<SnapMaster> => {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = (snap as unknown as Record<string, unknown>)[k];
  return out as Partial<SnapMaster>;
};

const isTypingTarget = (el: EventTarget | null) => {
  const node = el as HTMLElement | null;
  const tag = node?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(node?.isContentEditable);
};

/** The T=0 frame of a play, shown small so the coach does not decide blind. Hidden when the image cannot be loaded. */
const FrameThumb: React.FC<{ snap: SnapMaster; tr: (s: string) => string }> = ({ snap, tr }) => {
  const [failed, setFailed] = useState(false);
  const frames = snap.extractedFrames ?? [];
  if (failed || snap.frameExtractionStatus !== 'COMPLETED' || frames.length === 0) return null;
  const frame = frames.find((f) => f.phase === 'SNAP') ?? frames[0];
  const confirmed = snap.segmentationStatus === 'COACH_CONFIRMED';
  return (
    <figure className="w-full shrink-0 sm:w-40">
      <img
        loading="lazy"
        alt={tr('T=0 frame')}
        src={`/api/snaps/${encodeURIComponent(snap.snapId)}/frames/${frame.index}?evidenceVersion=${snap.evidenceVersion ?? 1}`}
        onError={() => setFailed(true)}
        className="aspect-video w-full rounded-lg border border-white/10 bg-slate-950 object-cover"
      />
      <figcaption className="mt-1 text-xs text-slate-400">{confirmed ? tr('T=0 frame') : tr('Estimated T=0 frame (not confirmed)')}</figcaption>
    </figure>
  );
};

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

  // Review aids: selection, keyboard focus, confirmations and the notice with Undo
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [confirmOne, setConfirmOne] = useState<string | null>(null);
  const [confirmExclude, setConfirmExclude] = useState<string | null>(null);
  const [confirmBulk, setConfirmBulk] = useState<Decision | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const activeIndexRef = useRef(0);

  useEffect(() => {
    loadQCData();
  }, []);

  const loadQCData = async () => {
    try {
      setLoading(true);
      const allSnaps = await api.getSnaps();
      setSnaps(allSnaps);

      // Fetch QC reviews a few at a time instead of one after another.
      const reviewMap: Record<string, QCReview> = {};
      const CHUNK = 6;
      for (let i = 0; i < allSnaps.length; i += CHUNK) {
        const part = allSnaps.slice(i, i + CHUNK);
        const lists = await Promise.all(part.map((s) => api.getQCReviews(s.snapId).catch(() => [] as QCReview[])));
        part.forEach((s, idx) => {
          const qcs = lists[idx];
          if (qcs.length > 0) reviewMap[s.snapId] = qcs[qcs.length - 1];
        });
      }
      setReviews(reviewMap);
    } catch (err) {
      console.error('Failed to load QC queue:', err);
    } finally {
      setLoading(false);
    }
  };

  const replaceSnap = (updated: SnapMaster) => setSnaps((prev) => prev.map((s) => (s.snapId === updated.snapId ? updated : s)));
  const markBusy = (ids: string[], on: boolean) =>
    setBusy((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  /** Applies one decision to one play. Returns what is needed to undo it, or null when it failed. */
  const applyDecision = async (snap: SnapMaster, decision: Decision): Promise<Undo[number] | null> => {
    const patch = DECISION_PATCH[decision];
    const previous = previousValues(snap, Object.keys(patch));
    markBusy([snap.snapId], true);
    try {
      const updated = await api.updateSnap(snap.snapId, patch as Partial<SnapMaster>, DECISION_REASON[decision]);
      replaceSnap(updated);
      return { snapId: snap.snapId, previous, restorable: canRestoreQcStatus(snap.qcStatus) };
    } catch (err) {
      console.error('QC decision failed:', err);
      return null;
    } finally {
      markBusy([snap.snapId], false);
    }
  };

  const decide = async (snap: SnapMaster, decision: Decision) => {
    if (busy.has(snap.snapId)) return;
    const done = await applyDecision(snap, decision);
    setConfirmOne(null);
    setConfirmExclude(null);
    if (!done) {
      setNotice({ kind: 'error', text: tr('Could not update the play. Nothing was changed.') });
      return;
    }
    const text = decision === 'validate' ? tr('Play validated.') : decision === 'lower' ? tr('Weight lowered.') : tr('Play excluded.');
    setNotice({ kind: 'ok', ...undoOrHint([done], text, tr('To change it later, open "All plays" and decide again.')) });
  };

  const handleValidate = (snap: SnapMaster) => {
    // A play with nothing classified is validated only after the coach confirms it on purpose.
    if (hasNoClassification(snap)) {
      setConfirmOne(snap.snapId);
      return;
    }
    void decide(snap, 'validate');
  };
  const handleLowerConfidence = (snap: SnapMaster) => void decide(snap, 'lower');
  // Excluding removes a play from the statistics, so it is always confirmed first (by mouse or by key).
  const handleExclude = (snap: SnapMaster) => setConfirmExclude(snap.snapId);

  const handleReclassify = async () => {
    if (!targetSnap) return;
    const snap = targetSnap;
    const previous = previousValues(snap, ['coverage', 'qcStatus', 'useInAnalytics', 'analyticsWeight']);
    try {
      const updated = await api.updateSnap(
        snap.snapId,
        { coverage: newCoverage as CoverageCall, qcStatus: 'RECLASSIFIED', useInAnalytics: 'YES', analyticsWeight: 1.0 },
        reason || 'Reclassified in QC Review Queue',
        'Coach Reviewer'
      );
      replaceSnap(updated);
      setNotice({ kind: 'ok', ...undoOrHint([{ snapId: snap.snapId, previous, restorable: canRestoreQcStatus(snap.qcStatus) }], tr('Play reclassified.'), tr('To change it later, open "All plays" and decide again.')) });
    } catch (err) {
      console.error('Reclassify failed:', err);
      setNotice({ kind: 'error', text: tr('Could not update the play. Nothing was changed.') });
    }
    setTargetSnap(null);
    setReason('');
  };

  const runBulk = async (decision: Decision) => {
    const ids = [...selected];
    const targets = snaps.filter((s) => ids.includes(s.snapId));
    setConfirmBulk(null);
    const results: Array<Undo[number] | null> = [];
    const CHUNK = 4;
    for (let i = 0; i < targets.length; i += CHUNK) {
      results.push(...(await Promise.all(targets.slice(i, i + CHUNK).map((s) => applyDecision(s, decision)))));
    }
    const ok = results.filter((r): r is Undo[number] => r !== null);
    setSelected(new Set());
    if (ok.length === 0) {
      setNotice({ kind: 'error', text: tr('Could not update the play. Nothing was changed.') });
    } else if (ok.length < targets.length) {
      setNotice({ kind: 'error', ...undoOrHint(ok, fill(tr('{ok} of {n} plays updated; the others were not changed.'), { ok: ok.length, n: targets.length }), tr('To change it later, open "All plays" and decide again.')) });
    } else {
      setNotice({ kind: 'ok', ...undoOrHint(ok, fill(tr('{n} plays updated.'), { n: ok.length }), tr('To change it later, open "All plays" and decide again.')) });
    }
  };

  const undoLast = async () => {
    const undo = notice?.undo;
    if (!undo) return;
    let failed = 0;
    for (const item of undo) {
      try {
        replaceSnap(await api.updateSnap(item.snapId, item.previous, 'Undo: QC decision reverted by coach'));
      } catch (err) {
        console.error('Undo failed:', err);
        failed += 1;
      }
    }
    setNotice(failed === 0 ? { kind: 'ok', text: tr('Decision undone.') } : { kind: 'error', text: tr('Could not undo. Check the play in the Film Room.') });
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

  // Keyboard focus follows the list: when the focused play leaves it (it was decided), the next one takes its place.
  const foundIndex = filteredSnaps.findIndex((s) => s.snapId === activeId);
  const activeIndex = foundIndex >= 0 ? foundIndex : Math.min(activeIndexRef.current, Math.max(filteredSnaps.length - 1, 0));
  activeIndexRef.current = activeIndex;
  const activeSnap: SnapMaster | undefined = filteredSnaps[activeIndex];

  // A selection never keeps plays that are no longer in the list.
  useEffect(() => {
    const visible = new Set(filteredSnaps.map((s) => s.snapId));
    setSelected((prev) => {
      const next = new Set([...prev].filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [snaps, filterMode]);

  const move = (delta: number) => {
    const target = filteredSnaps[Math.min(Math.max(activeIndex + delta, 0), filteredSnaps.length - 1)];
    if (!target) return;
    setActiveId(target.snapId);
    document.getElementById(`qc-card-${target.snapId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const toggleSelected = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (targetSnap || confirmOne || confirmExclude || confirmBulk || isTypingTarget(e.target)) return;
      const key = e.key.toLowerCase();
      if (key === 'j' || key === 'arrowdown') { e.preventDefault(); move(1); return; }
      if (key === 'k' || key === 'arrowup') { e.preventDefault(); move(-1); return; }
      if (!activeSnap) return;
      if (key === 'v') { e.preventDefault(); handleValidate(activeSnap); }
      else if (key === 'l') { e.preventDefault(); handleLowerConfidence(activeSnap); }
      else if (key === 'e') { e.preventDefault(); handleExclude(activeSnap); }
      else if (key === 'r') { e.preventDefault(); setTargetSnap(activeSnap); setNewCoverage(activeSnap.coverage); }
      else if (key === 'x') { e.preventDefault(); toggleSelected(activeSnap.snapId); }
      else if (key === 'o') { e.preventDefault(); onOpenFilmRoomSnap(activeSnap.gameId, activeSnap.snapId); }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const unclassifiedShown = filteredSnaps.filter((s) => hasNoClassification(s));
  const selectedSnaps = snaps.filter((s) => selected.has(s.snapId));
  const bulkValidateBlocked = selectedSnaps.some((s) => hasNoClassification(s));
  const allShownSelected = filteredSnaps.length > 0 && filteredSnaps.every((s) => selected.has(s.snapId));

  const tabs: Array<{ mode: FilterMode; label: string }> = [
    { mode: 'pending', label: fill(tr('Pending ({n})'), { n: pendingCount }) },
    { mode: 'attention', label: fill(tr('Needs attention ({n})'), { n: attentionCount }) },
    { mode: 'limited', label: fill(tr('Limited data ({n})'), { n: limitedCount }) },
    { mode: 'all', label: fill(tr('All plays ({n})'), { n: snaps.length }) }
  ];

  const bulkQuestion = (decision: Decision) =>
    decision === 'validate'
      ? fill(tr('Validate {n} plays? They will count at full weight.'), { n: selected.size })
      : decision === 'lower'
      ? fill(tr('Lower the weight of {n} plays? They will count half (0.5).'), { n: selected.size })
      : fill(tr('Exclude {n} plays from the statistics? They will count zero.'), { n: selected.size });

  return (
    <div className="w-full min-w-0 flex-none space-y-4 overflow-visible bg-slate-950 p-4 text-slate-200 sm:p-6 lg:flex-1 lg:overflow-y-auto lg:p-8">
      <div className="mx-auto w-full max-w-5xl space-y-5">
        <CoachTip page="qc" />
        <PageHeader title={tr('QC Queue')} subtitle={tr('Review each play before it counts at full weight in your statistics')} />

        {/* What just happened, with a way back */}
        {notice && (
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={`flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm ring-1 ring-inset ${
              notice.kind === 'error' ? 'bg-rose-500/10 text-rose-100 ring-rose-400/25' : 'bg-emerald-500/10 text-emerald-100 ring-emerald-400/25'
            }`}
          >
            <span className="min-w-0 flex-1">{notice.text}</span>
            {notice.undo && notice.undo.length > 0 && (
              <button type="button" onClick={() => void undoLast()} className="min-h-10 rounded-lg px-3 font-medium underline hover:bg-white/10">
                {tr('Undo')}
              </button>
            )}
            <button type="button" onClick={() => setNotice(null)} aria-label={tr('Close')} className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/10">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Filters */}
        <div role="tablist" aria-label={tr('QC Queue')} className="flex w-full min-w-0 flex-wrap items-center gap-1 rounded-2xl border border-white/10 bg-slate-900/70 p-1.5 text-sm">
          {tabs.map((tab) => (
            <button
              key={tab.mode}
              role="tab"
              aria-selected={filterMode === tab.mode}
              onClick={() => setFilterMode(tab.mode)}
              className={`min-h-11 rounded-xl px-4 py-2 font-medium sm:min-h-10 transition-colors ${
                filterMode === tab.mode ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Selection helpers and the shortcuts, only when there is something to review */}
        {!loading && filteredSnaps.length > 0 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
              <label className="flex min-h-10 items-center gap-2 text-slate-300">
                <input
                  type="checkbox"
                  className="h-4 w-4"
                  checked={allShownSelected}
                  onChange={() => setSelected(allShownSelected ? new Set() : new Set(filteredSnaps.map((s) => s.snapId)))}
                />
                {fill(tr('Select all shown ({n})'), { n: filteredSnaps.length })}
              </label>
              {unclassifiedShown.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelected(new Set(unclassifiedShown.map((s) => s.snapId)))}
                  className="min-h-11 rounded-lg px-2 text-cyan-200 underline hover:bg-white/5 sm:min-h-10"
                >
                  {fill(tr('Select plays with no classification ({n})'), { n: unclassifiedShown.length })}
                </button>
              )}
            </div>
            <p className="hidden text-xs text-slate-400 lg:block">
              {tr('J / K move · V validate · L lower weight · R reclassify · E exclude · X select · O open Film Room')}
            </p>
          </div>
        )}

        {/* Actions on the selection: validation in bulk is refused for plays that have no classification */}
        {selected.size > 0 && (
          <div className="sticky top-2 z-20 space-y-3 rounded-2xl border border-cyan-400/30 bg-slate-900/95 p-3 shadow-lg shadow-black/40 backdrop-blur">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="mr-2 text-sm text-white">{fill(tr('{n} selected'), { n: selected.size })}</strong>
              <Button variant="secondary" onClick={() => setConfirmBulk('lower')}>{tr('Lower weight')}</Button>
              <Button variant="secondary" onClick={() => setConfirmBulk('exclude')}>{tr('Exclude')}</Button>
              <Button
                variant="secondary"
                disabled={bulkValidateBlocked}
                title={bulkValidateBlocked ? tr('Plays with no classification cannot be validated in bulk. Review them one by one.') : tr('Counts at full weight (1.0)')}
                onClick={() => setConfirmBulk('validate')}
              >
                {tr('Validate')}
              </Button>
              <Button variant="ghost" onClick={() => setSelected(new Set())}>{tr('Clear selection')}</Button>
            </div>
            {confirmBulk && (
              <div role="alertdialog" aria-label={bulkQuestion(confirmBulk)} className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-100 ring-1 ring-inset ring-amber-400/25">
                <span className="min-w-0 flex-1">{bulkQuestion(confirmBulk)}</span>
                <Button variant="primary" onClick={() => void runBulk(confirmBulk)}>{tr('Confirm')}</Button>
                <Button variant="ghost" onClick={() => setConfirmBulk(null)}>{tr('Cancel')}</Button>
              </div>
            )}
          </div>
        )}

        {/* Review Queue Cards */}
        <div className="space-y-4">
          {loading ? (
            <Card>
              <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-slate-400">
                <RefreshCw className="h-5 w-5 animate-spin text-cyan-300" />
                {tr('Loading the QC queue...')}
              </div>
            </Card>
          ) : filteredSnaps.length === 0 ? (
            <Card>
              <EmptyState mascot="celebrating" icon={<CheckCircle2 className="h-10 w-10 text-emerald-400" />} title={tr('QC Review Queue is clear. All snaps are validated or audited.')} />
            </Card>
          ) : (
            filteredSnaps.map((snap) => {
              const qc = reviews[snap.snapId];
              const hasLimitation = snap.filmAngle === 'ENDZONE' || snap.filmAngle === 'BROADCAST';
              const isActive = activeSnap?.snapId === snap.snapId;
              const isBusy = busy.has(snap.snapId);
              const noClass = hasNoClassification(snap);

              return (
                <div
                  key={snap.snapId}
                  id={`qc-card-${snap.snapId}`}
                  onClick={() => setActiveId(snap.snapId)}
                  aria-current={isActive ? 'true' : undefined}
                  className={`min-w-0 space-y-4 overflow-hidden rounded-2xl border bg-slate-900/70 p-4 shadow-sm shadow-black/20 sm:p-5 ${
                    isActive ? 'border-cyan-400/60 ring-1 ring-cyan-400/40' : 'border-white/10'
                  } ${isBusy ? 'opacity-60' : ''}`}
                >
                  {/* Header row */}
                  <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row">
                      <label className="flex h-10 w-10 shrink-0 items-center justify-center">
                        <input
                          type="checkbox"
                          className="h-4 w-4"
                          aria-label={fill(tr('Select play {id}'), { id: snap.snapId })}
                          checked={selected.has(snap.snapId)}
                          onChange={() => toggleSelected(snap.snapId)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </label>
                      <FrameThumb snap={snap} tr={tr} />
                      <div className="min-w-0">
                        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
                          <span className="min-w-0 break-all text-sm font-bold text-white">
                            {snap.downBucket && snap.downBucket !== 'UNKNOWN'
                              ? fill(tr('{down} & {dist} · yard {yard}'), { down: snap.downBucket, dist: snap.distance ?? '?', yard: snap.yardLine ?? '?' })
                              : tr('Situation not recorded')}
                          </span>
                          <ConfidenceBadge level={snap.finalConfidence} size="sm" />
                          {noClass && <Badge tone="warning">{tr('No classification')}</Badge>}
                        </div>
                        <div className="mt-1 break-all text-xs text-slate-400">
                          {snap.opponent} · Snap {snap.snapId} · {fill(tr('Camera angle: {angle}'), { angle: snap.filmAngle })}
                        </div>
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

                  {/* Validating a play with nothing classified needs a deliberate second click */}
                  {confirmOne === snap.snapId && (
                    <div role="alertdialog" aria-label={tr('This play has no coverage or front identified. Validating it makes it count at full weight. Validate anyway?')} className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-500/10 px-3 py-3 text-sm text-amber-100 ring-1 ring-inset ring-amber-400/25">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1">{tr('This play has no coverage or front identified. Validating it makes it count at full weight. Validate anyway?')}</span>
                      <Button variant="primary" onClick={() => void decide(snap, 'validate')}>{tr('Validate anyway')}</Button>
                      <Button variant="ghost" onClick={() => setConfirmOne(null)}>{tr('Cancel')}</Button>
                    </div>
                  )}

                  {confirmExclude === snap.snapId && (
                    <div role="alertdialog" aria-label={tr('Exclude this play from the statistics? It will count zero.')} className="flex flex-wrap items-center gap-3 rounded-xl bg-rose-500/10 px-3 py-3 text-sm text-rose-100 ring-1 ring-inset ring-rose-400/25">
                      <XCircle className="h-4 w-4 shrink-0" />
                      <span className="min-w-0 flex-1">{tr('Exclude this play from the statistics? It will count zero.')}</span>
                      <Button variant="primary" onClick={() => void decide(snap, 'exclude')}>{tr('Exclude')}</Button>
                      <Button variant="ghost" onClick={() => setConfirmExclude(null)}>{tr('Cancel')}</Button>
                    </div>
                  )}

                  {/* Action Bar */}
                  <div className="flex min-w-0 flex-col gap-3 border-t border-slate-800/80 pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                    <div className="text-sm text-slate-400">
                      {fill(tr('Counts in the stats at {w} weight ({use})'), { w: snap.analyticsWeight, use: snap.useInAnalytics })}
                    </div>

                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <button
                        disabled={isBusy}
                        onClick={() => handleValidate(snap)}
                        title={tr('Counts at full weight (1.0)')}
                        className="min-h-11 px-3 py-2 inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-sm font-medium text-white transition-colors hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4" /> {tr('Validate')}
                      </button>
                      <button
                        disabled={isBusy}
                        onClick={() => handleLowerConfidence(snap)}
                        title={tr('Keeps it, but counts half (0.5) with medium confidence')}
                        className="min-h-11 px-3 py-2 inline-flex items-center gap-1.5 rounded-xl border border-amber-400/30 bg-amber-500/10 text-sm font-medium text-amber-200 transition-colors hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        <AlertTriangle className="h-4 w-4" /> {tr('Lower weight')}
                      </button>
                      <button
                        disabled={isBusy}
                        onClick={() => {
                          setTargetSnap(snap);
                          setNewCoverage(snap.coverage);
                        }}
                        className="min-h-11 px-3 py-2 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 text-sm font-medium text-slate-100 transition-colors hover:bg-white/10 disabled:opacity-50"
                      >
                        <Edit3 className="h-4 w-4 text-cyan-300" /> {tr('Reclassify')}
                      </button>
                      <button
                        disabled={isBusy}
                        onClick={() => handleExclude(snap)}
                        title={tr('Removes it from the statistics (weight 0)')}
                        className="min-h-11 px-3 py-2 inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 text-sm font-medium text-rose-200 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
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
          <div role="dialog" aria-modal="true" aria-label={fill(tr('Reclassify play {id}'), { id: targetSnap.snapId })} className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-slate-900 p-5 text-sm shadow-2xl sm:p-6">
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
