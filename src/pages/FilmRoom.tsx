import React, { useState, useEffect } from 'react';
import {
  Play,
  RotateCcw,
  ShieldCheck,
  Eye,
  GitBranch,
  History,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Edit3,
  Database,
  ArrowRight,
  RefreshCw,
  Info,
  UploadCloud,
  Plus,
  Film,
  Monitor,
  PanelsTopLeft,
  Maximize2,
  Minimize2,
  Compass
} from 'lucide-react';
import {
  SnapMaster,
  RawObservation,
  TacticalAnalysis,
  QCReview,
  RevisionLogEntry,
  CoverageCall,
  DefensiveFront,
  TERMINAL_AUDITED_STATUSES,
  isTerminalAuditedSnapRecord,
  buildClassificationEvidenceMap,
  SnapStageVerification
} from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import { FilmPlayer } from '../components/FilmPlayer';
import {CoachSnapSituationEditor} from '../components/CoachSnapSituationEditor';
import { CoachFormationReferencePanel } from '../components/CoachFormationReferencePanel';
import { partitionQCReviews } from '../utils/auditPresentation';
import { ConfidenceBadge } from '../components/ConfidenceBadge';
import { VideoUploadZone } from '../components/VideoUploadZone';
import { CoachFieldLayoutPanel } from '../components/field/CoachFieldLayoutPanel';
import { TacticalField2D } from '../components/field/TacticalField2D';
import { FilmShortcutHelp } from '../components/FilmShortcutHelp';
import { neighborSnapId, resolveFilmKeyDown } from '../components/filmShortcuts';
import { shortcutTargetFlags } from '../components/useFilmPlayerShortcuts';
import { fill } from '../../shared/i18n';
import { Badge, Button } from '../components/ui';

/** A labelled fact: small caption above the value, used by the redesigned panels. */
const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="min-w-0">
    <dt className="text-xs font-medium text-slate-500">{label}</dt>
    <dd className="mt-0.5 break-words text-sm text-slate-200">{children}</dd>
  </div>
);

interface Props {
  selectedGameId?: string;
  onBackToGames: () => void;
}

export const FilmRoom: React.FC<Props> = ({ selectedGameId, onBackToGames }) => {
  const {t: tr}=useLocale();
  const [snaps, setSnaps] = useState<SnapMaster[]>([]);
  const [selectedSnapId, setSelectedSnapId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'breakdown' | 'tagger' | 'tactical' | 'qc' | 'lineage' | 'revisions'>('breakdown');
  // Presentation only. Mode switching must NOT remount FilmPlayer or reload media.
  const [viewMode,setViewMode] = useState<'normal'|'theater'|'focus'>('normal');
  const [showTacticalField, setShowTacticalField] = useState<boolean>(true);
  useEffect(()=>{
    if(viewMode!=='focus')return;
    const onEscape=(e:KeyboardEvent)=>{
      if(e.key==='Escape')setViewMode('normal');
    };
    window.addEventListener('keydown',onEscape);
    return()=>window.removeEventListener('keydown',onEscape);
  },[viewMode]);
  const [loading, setLoading] = useState<boolean>(true);
  const [runningAgent, setRunningAgent] = useState<string | null>(null);

  // Upload Clips Modal
  const [showUploadModal, setShowUploadModal] = useState<boolean>(false);

  // Keyboard shortcuts of the strip (N, P) and of the help panel (?, Esc). The player's own keys live in FilmPlayer.
  const [helpOpen, setHelpOpen] = useState<boolean>(false);
  useEffect(() => {
    if (showUploadModal) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && helpOpen) { setHelpOpen(false); return; }
      const command = resolveFilmKeyDown({
        key: event.key, shiftKey: event.shiftKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey,
        ...shortcutTargetFlags(event.target)
      });
      if (command === 'TOGGLE_HELP') {
        event.preventDefault();
        if (!event.repeat) setHelpOpen((open) => !open);
        return;
      }
      if (command !== 'NEXT_SNAP' && command !== 'PREV_SNAP') return;
      event.preventDefault();
      if (event.repeat) return;
      const currentId = snaps.find((s) => s.snapId === selectedSnapId)?.snapId ?? snaps[0]?.snapId;
      const id = neighborSnapId(snaps, currentId, command === 'NEXT_SNAP' ? 1 : -1);
      if (id) setSelectedSnapId(id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [snaps, selectedSnapId, helpOpen, showUploadModal]);
  // Keep the selected play visible in the horizontal strip when N or P moves it.
  useEffect(() => {
    if (!selectedSnapId || typeof CSS === 'undefined') return;
    document.querySelector(`[data-snap-id="${CSS.escape(selectedSnapId)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedSnapId]);

  // Lineage data
  const [observations, setObservations] = useState<RawObservation[]>([]);
  const [tacticalAnalyses, setTacticalAnalyses] = useState<TacticalAnalysis[]>([]);
  const [qcReviews, setQCReviews] = useState<QCReview[]>([]);
  const [revisions, setRevisions] = useState<RevisionLogEntry[]>([]);
  const [auditState, setAuditState] = useState<SnapStageVerification | null>(null);

  // Reclassification Modal
  const [showReclassifyModal, setShowReclassifyModal] = useState<boolean>(false);
  const [reclassifyField, setReclassifyField] = useState<'coverage' | 'front'>('coverage');
  const [reclassifyNewValue, setReclassifyNewValue] = useState<string>('COVER 6 / QQH');
  const [reclassifyReason, setReclassifyReason] = useState<string>('');

  // Sincronização do Vídeo com o Campinho Tático 2D (Opção 1)
  const [videoCurrentTime, setVideoCurrentTime] = useState<number | null>(null);
  const [videoIsPlaying, setVideoIsPlaying] = useState<boolean>(false);
  const [requestedSeekTime, setRequestedSeekTime] = useState<number | null>(null);

  useEffect(() => {
    loadSnaps();
  }, [selectedGameId]);

  const loadSnaps = async () => {
    try {
      setLoading(true);
      const data = await api.getSnaps(selectedGameId);
      setSnaps(data);
      if (data.length > 0) {
        setSelectedSnapId(data[0].snapId);
      }
    } catch (err) {
      console.error('Failed to load snaps:', err);
    } finally {
      setLoading(false);
    }
  };

  const selectedSnap = snaps.find((s) => s.snapId === selectedSnapId) || snaps[0];
  const qcDisplay = partitionQCReviews(qcReviews, selectedSnap?.currentAnalysisRunId, selectedSnap?.evidenceVersion ?? 1);

  useEffect(() => {
    if (selectedSnap) {
      loadSnapLineage(selectedSnap.snapId);
    }
  }, [selectedSnapId]);

  const loadSnapLineage = async (snapId: string) => {
    try {
      const [obs, tacs, qcs, revs, state] = await Promise.all([
        api.getObservations(snapId),
        api.getTacticalAnalyses(snapId),
        api.getQCReviews(snapId),
        api.getRevisions(snapId),
        api.getSnapAuditState(snapId)
      ]);
      setObservations(obs);
      setTacticalAnalyses(tacs);
      setQCReviews(qcs);
      setRevisions(revs);
      setAuditState(state);
    } catch (err) {
      console.error('Failed to load lineage:', err);
    }
  };

  const [agentError, setAgentError] = useState<string | null>(null);
  const [quotaIssue, setQuotaIssue] = useState<{agent:string;model:string}|null>(null);
  const reportAIError = (err:any, fallback:string) => {
    if(err?.body?.errorCode === 'VERTEX_QUOTA_EXHAUSTED'){
      setAgentError(null);
      setQuotaIssue({
        agent:err.body.failedStage||'VERTEX_AI',
        model:err.body.modelName||'modelo configurado'
      });
      return;
    }
    setQuotaIssue(null);
    setAgentError(err?.body?.error||err?.message||fallback);
  };

  const handleRetryMedia = async () => {
    if (!selectedSnap) return;
    try {
      setAgentError(null);
      setRunningAgent('Retrying Media Processing (ffmpeg / GCS)');
      const res = await api.retrySnapMedia(selectedSnap.snapId);
      setSnaps((prev) => prev.map((s) => (s.snapId === res.snap.snapId ? res.snap : s)));
    } catch (err: any) {
      console.error('Retry media error:', err);
      setAgentError(err.message || 'Retry media processing failed');
    } finally {
      setRunningAgent(null);
    }
  };

  const handleRunFilmTagger = async () => {
    if (!selectedSnap) return;
    try {
      setQuotaIssue(null);
      setAgentError(null);
      setRunningAgent('Film Tagger + Formation Verifier (Vertex AI)');
      const res = await api.runFilmTagger(selectedSnap.snapId);
      setSnaps((prev) => prev.map((s) => (s.snapId === res.snap.snapId ? res.snap : s)));
      loadSnapLineage(selectedSnap.snapId);
    } catch (err: any) {
      console.error('Film Tagger error:', err);
      reportAIError(err,'Film Tagger failed');
    } finally {
      setRunningAgent(null);
    }
  };

  const handleRunTacticalAnalyst = async () => {
    if (!selectedSnap) return;
    try {
      setQuotaIssue(null);
      setAgentError(null);
      setRunningAgent('Tactical Analyst (Vertex AI)');
      const res = await api.runTacticalAnalyst(selectedSnap.snapId);
      setSnaps((prev) => prev.map((s) => (s.snapId === res.snap.snapId ? res.snap : s)));
      loadSnapLineage(selectedSnap.snapId);
    } catch (err: any) {
      console.error('Tactical Analyst error:', err);
      reportAIError(err,'Tactical Analyst failed');
    } finally {
      setRunningAgent(null);
    }
  };

  const handleRunQCValidator = async () => {
    if (!selectedSnap) return;
    try {
      setQuotaIssue(null);
      setAgentError(null);
      setRunningAgent('QC Validator (Vertex AI)');
      const res = await api.runQCValidator(selectedSnap.snapId);
      setSnaps((prev) => prev.map((s) => (s.snapId === res.snap.snapId ? res.snap : s)));
      loadSnapLineage(selectedSnap.snapId);
    } catch (err: any) {
      console.error('QC Validator error:', err);
      reportAIError(err,'QC Validator failed');
    } finally {
      setRunningAgent(null);
    }
  };

  const handleRunFullPipeline = async () => {
    if (!selectedSnap) return;
    try {
      setQuotaIssue(null);
      setAgentError(null);
      setRunningAgent('Full 4-Agent Pipeline (Vertex AI)');
      const res = await api.runFullPipeline(selectedSnap.snapId);
      setSnaps((prev) => prev.map((s) => (s.snapId === res.snap.snapId ? res.snap : s)));
      loadSnapLineage(selectedSnap.snapId);
    } catch (err: any) {
      console.error('Full Pipeline error:', err);
      reportAIError(err,'Full Multi-Agent Pipeline failed');
    } finally {
      setRunningAgent(null);
    }
  };

  const handleResumeAudit = async () => {
    if (!selectedSnap) return;
    try {
      setQuotaIssue(null);
      setAgentError(null);
      setRunningAgent('Resuming from First Missing Stage');
      const res = await api.resumeSnapAudit(selectedSnap.snapId);
      setSnaps((prev) => prev.map((s) => (s.snapId === res.snap.snapId ? res.snap : s)));
      loadSnapLineage(selectedSnap.snapId);
    } catch (err: any) {
      console.error('Resume Audit error:', err);
      reportAIError(err,'Resume audit failed');
    } finally {
      setRunningAgent(null);
    }
  };

  const handleValidateQC = async () => {
    if (!selectedSnap) return;
    const updated = await api.updateSnap(
      selectedSnap.snapId,
      { qcStatus: 'VALIDATED', useInAnalytics: 'YES', analyticsWeight: 1.0 },
      'Coach manual validation'
    );
    setSnaps((prev) => prev.map((s) => (s.snapId === updated.snapId ? updated : s)));
    loadSnapLineage(selectedSnap.snapId);
  };

  const handleExecuteReclassify = async () => {
    if (!selectedSnap) return;
    const updates: Partial<SnapMaster> = {};
    if (reclassifyField === 'coverage') {
      updates.coverage = reclassifyNewValue as CoverageCall;
    } else {
      updates.front = reclassifyNewValue as DefensiveFront;
    }

    const updated = await api.updateSnap(
      selectedSnap.snapId,
      updates,
      reclassifyReason || 'Coach manual reclassification based on verified film.',
      'Head Coach'
    );
    setSnaps((prev) => prev.map((s) => (s.snapId === updated.snapId ? updated : s)));
    setShowReclassifyModal(false);
    loadSnapLineage(selectedSnap.snapId);
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 font-mono text-xs">
        <RefreshCw className="w-5 h-5 animate-spin mr-2 text-cyan-400" />
        {tr("Loading Film Room Snaps...")}
      </div>
    );
  }

  if (snaps.length === 0) {
    return (
      <div className="flex-1 p-8 bg-slate-950 text-slate-300 flex items-center justify-center font-mono">
        <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-lg p-6 space-y-4 shadow-2xl">
          <div className="text-center space-y-1">
            <h2 className="text-base font-bold text-white uppercase flex items-center justify-center gap-2">
              <Film className="w-5 h-5 text-cyan-400" />
              {tr("Upload Video Clips for Analysis")}
            </h2>
            <p className="text-xs text-slate-400">
              {tr("This game does not have any video clips yet. Drag and drop your MP4, MOV or WebM files below.")}
            </p>
          </div>

          <VideoUploadZone
            gameId={selectedGameId || ''}
            opponent={selectedSnap?.opponent}
            onUploadSuccess={(createdSnaps) => {
              setSnaps(createdSnaps);
              if (createdSnaps.length > 0) {
                setSelectedSnapId(createdSnaps[0].snapId);
              }
            }}
            title="Drop Game Film Here"
            description="All-22 sideline, endzone, or broadcast cuts"
          />

          <div className="text-center pt-2">
            <button
              onClick={onBackToGames}
              className="text-xs text-slate-500 hover:text-slate-300 underline"
            >
              {tr("← Back to Games Repository")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const stageMediaOk =
    Boolean(selectedSnap?.extractedFrames && selectedSnap.extractedFrames.length > 0) &&
    selectedSnap?.mediaProcessingStatus !== 'MEDIA_PROCESSING_FAILED' &&
    selectedSnap?.mediaProcessingStatus !== 'PROCESSING_REQUIRES_ASYNC_WORKER';
  // VQC 7.1: UI stage truth comes from the backend's strict current-run verifier.
  const stageFormationVerifierOk = auditState?.formationVerifierComplete ?? Boolean(
    selectedSnap?.formationVerification &&
    selectedSnap.formationVerification.analysisRunId === selectedSnap.currentAnalysisRunId &&
    selectedSnap.formationVerification.evidenceVersion === (selectedSnap.evidenceVersion || 1) &&
    selectedSnap.formationVerification.status !== 'UNVERIFIED'
  );
  const stageTaggerOk = auditState?.filmTaggerComplete ?? (observations.length > 0 && stageFormationVerifierOk);
  const stageTacticalOk = auditState?.tacticalAnalystComplete ?? tacticalAnalyses.length > 0;
  const stageQcOk = auditState?.qcValidatorComplete ?? qcReviews.length > 0;
  const isTerminalAudited = auditState?.isTerminalStatus ?? Boolean(selectedSnap && isTerminalAuditedSnapRecord(selectedSnap));
  const firstMissingStage = auditState?.firstMissingStage ?? (!stageMediaOk
    ? 'MEDIA'
    : !stageTaggerOk
    ? 'FILM_TAGGER'
    : !stageTacticalOk
    ? 'TACTICAL_ANALYST'
    : !stageQcOk
    ? 'QC_VALIDATOR'
    : 'COMPLETE');
  const allFourStagesVerified = auditState?.allFourStagesVerified ?? (firstMissingStage === 'COMPLETE');
  const isEvidenceVerifiedComplete = auditState?.isEvidenceVerifiedAudited ?? (allFourStagesVerified && isTerminalAudited);
  const snapTimingConfirmed = selectedSnap?.segmentationStatus === 'COACH_CONFIRMED';
  // P0-5: Distinguish COACH_VALIDATED_MANUAL when a snap has a terminal status without all 4 AI stage artifacts
  const isCoachValidatedManual = !allFourStagesVerified && isTerminalAudited;

  // Plain words for the raw status codes; the code itself stays in the tooltip.
  const statusLabel = (code?: string): string => {
    switch (code) {
      case 'VALIDATED': return tr('Validated');
      case 'RECLASSIFIED': return tr('Reclassified');
      case 'LIMITED': return tr('Limited');
      case 'CONTESTED': return tr('Contested');
      case 'EXCLUDED': return tr('Excluded');
      case 'MEDIA_READY': case 'AI_READY': return tr('ready');
      case 'MEDIA_PROCESSING_FAILED': case 'AI_FAILED': case 'PROCESSING_REQUIRES_ASYNC_WORKER': return tr('failed');
      case 'PROCESSING_MEDIA': return tr('processing');
      default: return code ? code.replace(/_/g, ' ').toLowerCase() : '?';
    }
  };

  return (
    <div
      data-testid="vqc-film-room-view"
      data-view-mode={viewMode}
      className={viewMode==='focus'
        ? 'fixed inset-0 z-[60] flex h-[100dvh] w-full min-w-0 flex-col overflow-x-hidden overflow-y-auto bg-slate-950'
        : 'flex w-full min-w-0 flex-none flex-col overflow-visible bg-slate-950 lg:h-full lg:min-h-0 lg:flex-1 lg:overflow-x-hidden lg:overflow-y-auto'}>
      {/* Top Film Room Bar */}
      <div className={`min-h-14 shrink-0 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0B132B] px-3 py-2.5 sm:px-5 ${viewMode==='focus'?'sticky top-0 z-30':''}`}>
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
          <button
            onClick={onBackToGames}
            className="flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/5 hover:text-white"
          >
            {tr("← Games")}
          </button>
          <span className="text-slate-700">|</span>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-white">{selectedSnap?.opponent || tr('Opponent scout')}</span>
              <span className="text-sm text-slate-400">
                {selectedSnap?.downBucket && selectedSnap.downBucket !== 'UNKNOWN'
                  ? `${selectedSnap.downBucket} & ${selectedSnap?.distance ?? '?'}`
                  : tr('Situation not recorded')}
              </span>
              <ConfidenceBadge level={selectedSnap?.finalConfidence || 'UNKNOWN'} size="sm" />
            </div>
            <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-2">
              <span className="min-w-0 break-all font-mono text-xs text-slate-300">
                Snap {selectedSnap?.snapId}
              </span>
              <span title={`QC: ${selectedSnap?.qcStatus}`}>
                <Badge tone={selectedSnap?.qcStatus === 'VALIDATED' ? 'success' : selectedSnap?.qcStatus === 'RECLASSIFIED' ? 'info' : 'warning'}>
                  {fill(tr('QC: {s}'), { s: statusLabel(selectedSnap?.qcStatus) })}
                </Badge>
              </span>
              <span title={`MEDIA: ${selectedSnap?.mediaProcessingStatus || 'MEDIA_READY'}`}>
                <Badge tone={(selectedSnap?.mediaProcessingStatus || 'MEDIA_READY') === 'MEDIA_READY' ? 'success' : selectedSnap?.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED' || selectedSnap?.mediaProcessingStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER' ? 'danger' : 'info'}>
                  {fill(tr('Media: {s}'), { s: statusLabel(selectedSnap?.mediaProcessingStatus || 'MEDIA_READY') })}
                </Badge>
              </span>
              {selectedSnap?.aiAnalysisStatus && (
                <span title={`AI: ${selectedSnap.aiAnalysisStatus}`}>
                  <Badge tone={selectedSnap.aiAnalysisStatus === 'AI_READY' ? 'accent' : selectedSnap.aiAnalysisStatus === 'AI_FAILED' ? 'danger' : 'neutral'}>
                    {fill(tr('AI: {s}'), { s: statusLabel(selectedSnap.aiAnalysisStatus) })}
                  </Badge>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Multi-Agent Trigger & Upload Buttons */}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {runningAgent && (
            <span className="mr-2 flex items-center gap-1.5 text-sm text-cyan-300">
              <RefreshCw className="h-4 w-4 animate-spin" />
              Running {runningAgent}...
            </span>
          )}

          <Button
            variant="secondary"
            onClick={() => setShowUploadModal(true)}
            icon={<UploadCloud className="h-4 w-4" />}
            title="Upload additional video clips to this game"
          >
            {tr("Upload Clips")}
          </Button>

          {!isEvidenceVerifiedComplete && (
            <Button
              variant="secondary"
              onClick={handleResumeAudit}
              disabled={!!runningAgent || !snapTimingConfirmed}
              icon={<RotateCcw className="h-4 w-4 text-amber-300" />}
              title={`Resume pipeline from first missing stage (${firstMissingStage}) without re-running completed stages`}
            >
              <span>Resume ({firstMissingStage})</span>
            </Button>
          )}

          <Button
            variant="primary"
            onClick={handleRunFullPipeline}
            disabled={
              !!runningAgent ||
              !snapTimingConfirmed ||
              selectedSnap?.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED' ||
              selectedSnap?.mediaProcessingStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER' ||
              selectedSnap?.mediaProcessingStatus === 'PROCESSING_MEDIA'
            }
            icon={<Sparkles className="h-4 w-4" />}
            title={
              !snapTimingConfirmed
                ? 'Confirm the Snap Moment (T=0) in the film player before AI analysis'
                : selectedSnap?.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED'
                ? 'Media processing failed — retry processing before running AI analysis'
                : 'Sequentially runs Film Tagger → Formation Verifier → Tactical Analyst → QC Validator'
            }
          >
            {tr("Run Full 4-Agent Audit")}
          </Button>
        </div>
      </div>

      {!snapTimingConfirmed && (
        <div role="alert" className="flex items-start gap-3 border-b border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100 sm:px-5">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
          <p>
            <strong className="font-semibold">{tr('Snap moment not confirmed.')}</strong>{' '}
            {tr('Mark the exact T=0 in the film player (key T or Enter) before running the visual agents. Formation census, line first step and pressure timing depend on it.')}
          </p>
        </div>
      )}

      {/* VQC 7.1 Evidence Artifact Verification Strip */}
      <div className="flex w-full min-w-0 flex-col gap-2 border-b border-slate-800 bg-slate-900/90 px-3 py-3 text-sm sm:px-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">{tr('Audit pipeline')}</span>
          {[
            { ok: stageMediaOk, bad: !stageMediaOk, label: fill(tr('1. Media ({n} frames)'), { n: selectedSnap?.extractedFrames?.length || 0 }) },
            { ok: stageTaggerOk, bad: false, label: fill(tr('2. Film Tagger + Formation Verifier ({n} obs)'), { n: observations.length }) },
            { ok: stageTacticalOk, bad: false, label: fill(tr('3. Tactical ({n})'), { n: tacticalAnalyses.length }) },
            { ok: stageQcOk, bad: false, label: fill(tr('4. QC Validator ({n})'), { n: qcReviews.length }) }
          ].map((step, index) => (
            <React.Fragment key={index}>
              {index > 0 && <ArrowRight className="h-3.5 w-3.5 text-slate-600" />}
              <Badge tone={step.ok ? 'success' : step.bad ? 'danger' : 'neutral'}>
                <span className="flex items-center gap-1.5">
                  {step.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : step.bad ? <AlertTriangle className="h-3.5 w-3.5" /> : null}
                  {step.label}
                </span>
              </Badge>
            </React.Fragment>
          ))}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {isEvidenceVerifiedComplete ? (
            <span className="flex items-center gap-1.5 font-medium text-emerald-300" title="4-STAGE ARTIFACTS VERIFIED">
              <CheckCircle2 className="h-4 w-4" />
              {fill(tr('All 4 stages verified ({qc} · weight {w})'), { qc: statusLabel(selectedSnap?.qcStatus), w: selectedSnap?.analyticsWeight ?? '?' })}
            </span>
          ) : isCoachValidatedManual ? (
            <span className="flex items-center gap-1.5 font-medium text-cyan-300" title="COACH_VALIDATED_MANUAL">
              <ShieldCheck className="h-4 w-4" />
              {fill(tr('Validated manually by the coach ({qc} · missing AI stage: {s})'), { qc: statusLabel(selectedSnap?.qcStatus), s: firstMissingStage })}
            </span>
          ) : selectedSnap?.auditCompletionSource === 'LEGACY_UNVERIFIED' ? (
            <span className="flex items-center gap-1.5 font-medium text-amber-300" title="LEGACY_UNVERIFIED">
              <AlertTriangle className="h-4 w-4" />
              {fill(tr('Legacy, not verified ({qc}): run the 4-agent audit again for run lineage'), { qc: statusLabel(selectedSnap?.qcStatus) })}
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              {tr("Next Stage Required:")} <strong>{firstMissingStage}</strong>
            </span>
          )}
        </div>
      </div>

      {/* Explicit Media Processing Failed / Sync Limit Banner (Section 4 & 8) */}
      {(selectedSnap?.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED' ||
        selectedSnap?.mediaProcessingStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER' ||
        selectedSnap?.frameExtractionStatus === 'FAILED') && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100 sm:px-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
            <div className="space-y-0.5">
              <div className="font-semibold text-rose-100">
                {selectedSnap?.mediaProcessingStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER'
                  ? 'Media Processing Blocked — File Exceeds Synchronous Cloud Run Envelope (300 MB / 180s); Please Split Into Individual Snap Clips'
                  : 'Media Processing Failed — Snap Unavailable for AI Analysis'}
              </div>
              <div className="text-xs text-rose-200/90">
                <span>Stage: <strong>{selectedSnap?.mediaError?.failedStage || 'FRAME_EXTRACTION'}</strong></span>
                <span className="mx-2">•</span>
                <span>Code: <strong>{selectedSnap?.mediaError?.errorCode || 'MEDIA_PROCESSING_ERROR'}</strong></span>
                <span className="mx-2">•</span>
                <span>Error: {selectedSnap?.mediaError?.errorMessage || selectedSnap?.notes || 'ffmpeg exited with non-zero code'}</span>
              </div>
            </div>
          </div>
          {selectedSnap?.mediaError?.retryable !== false && (
            <Button
              variant="secondary"
              onClick={handleRetryMedia}
              disabled={!!runningAgent}
              className="shrink-0"
              icon={<RotateCcw className="h-4 w-4" />}
            >
              {tr("Retry Processing")}
            </Button>
          )}
        </div>
      )}

      {quotaIssue && (
        <div role="alert" className="shrink-0 border-b border-amber-400/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-100 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="flex min-w-0 flex-wrap items-center gap-2">
              <AlertTriangle className="h-4 w-4"/> Limite temporário do Vertex AI (HTTP 429)
            </strong>
            <button type="button" onClick={()=>setQuotaIssue(null)} className="text-amber-200 hover:text-white">Fechar</button>
          </div>
          <p className="mt-1">
            Etapa: {quotaIssue.agent.replaceAll('_',' ')} • Modelo: {quotaIssue.model}.
            O vídeo e os frames permanecem disponíveis; esta etapa não foi validada.
          </p>
          <p className="mt-1">
            Aguarde a disponibilidade da quota e depois use Resume ({firstMissingStage}) manualmente.
            Não existe horário de liberação garantido. Evite executar Full Audit repetidamente: novas tentativas podem gerar custos.
          </p>
        </div>
      )}
      {/* Explicit AI / Video Pipeline Error Banner */}
      {agentError && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-rose-400/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100 sm:px-5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
            <span>{agentError}</span>
          </div>
          <button
            onClick={() => setAgentError(null)}
            aria-label={tr('Close')}
            className="ml-4 rounded-lg px-2 py-1 text-rose-200 hover:bg-white/5 hover:text-white"
          >
            ✕
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-[#0B132B] px-3 py-1.5 text-sm sm:px-5" role="group" aria-label="Modo de exibição do vídeo">
        <span className="mr-1 text-slate-400">Exibição:</span>
                <button type="button" aria-pressed={viewMode==='normal'} onClick={()=>setViewMode('normal')}
          className={`flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors lg:min-h-9 ${viewMode==='normal' ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}>
          <Monitor className="h-4 w-4"/> Normal
        </button>
        <button type="button" aria-pressed={viewMode==='theater'} onClick={()=>setViewMode('theater')}
          className={`flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors lg:min-h-9 ${viewMode==='theater' ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}>
          <PanelsTopLeft className="h-4 w-4"/> Teatro
        </button>
        <button type="button" aria-pressed={showTacticalField} onClick={()=>setShowTacticalField(!showTacticalField)}
          className={`flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors lg:min-h-9 ${showTacticalField ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}>
          <Compass className="h-4 w-4"/> Campinho 2D
        </button>
        <button type="button" aria-pressed={viewMode==='focus'} onClick={()=>setViewMode(mode=>mode==='focus'?'normal':'focus')}
          className={`flex min-h-10 items-center gap-2 rounded-xl border px-3 py-1.5 text-sm font-medium transition-colors lg:min-h-9 ${viewMode==='focus' ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100' : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'}`}>
          {viewMode==='focus'?<Minimize2 className="h-4 w-4"/>:<Maximize2 className="h-4 w-4"/>} {viewMode==='focus'?'Sair do foco':'Foco ampliado'}
        </button>
        <span className="hidden text-xs text-slate-500 xl:inline">Uma única rolagem • análises abaixo do vídeo • Teatro amplia a mídia</span>
      </div>
      {/* One vertically scrolling workspace in Normal and Theater: no independent pane scrollbars. */}
      <div data-testid="vqc-film-workspace" className="flex w-full min-w-0 flex-col overflow-visible lg:flex-none">
        {/* Video and related coach metadata precede the full-width analysis tabs. */}
        <div className="flex w-full min-w-0 flex-col border-b border-slate-800 bg-slate-900/50">
          {/* Snap Selector Strip */}
          <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-b border-white/10 bg-slate-950/80 p-2.5 scrollbar-thin">
            {snaps.map((s, idx) => {
              const isSelected = s.snapId === selectedSnap?.snapId;
              return (
                <button
                  key={s.snapId}
                  data-snap-id={s.snapId}
                  onClick={() => setSelectedSnapId(s.snapId)}
                  aria-current={isSelected ? 'true' : undefined}
                  title={s.snapId}
                  className={`shrink-0 rounded-xl border px-3 py-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-cyan-400/60 bg-cyan-500/15 text-cyan-100'
                      : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <span className="text-slate-400">#{idx + 1}</span>
                    <span className="text-white">{s.downBucket}&{s.distance ?? '?'}</span>
                  </div>
                  <div className="flex items-center gap-1 text-[11px] text-slate-400">
                    <span>{s.coverage !== 'UNKNOWN' ? s.coverage.replace('COVER ', 'C') : 'UNK'}</span>
                    <span>•</span>
                    <span>{s.finalConfidence[0]}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Film Room Video Player */}
          <div data-testid="vqc-film-player-shell" className={`mx-auto w-full min-w-0 p-2 sm:p-3 ${viewMode==='normal'?'max-w-[860px]':'max-w-none'}`}>
            <FilmPlayer
              snap={selectedSnap}
              onSnapUpdated={(updated) => {
                setSnaps((prev) => prev.map((s) => (s.snapId === updated.snapId ? updated : s)));
                void loadSnapLineage(updated.snapId);
              }}
              onSnapCreated={(created) => {
                setSnaps((prev) => [...prev, created]);
                setSelectedSnapId(created.snapId);
              }}
              onDuplicateSnap={(existingSnapId) => setSelectedSnapId(existingSnapId)}
            />
          </div>

          {/* Optional coach-down/distance metadata. Independent of AI progress. */}
          <CoachSnapSituationEditor
            key={`situation-${selectedSnap.snapId}`}
            snap={selectedSnap}
            onSaved={(updated)=>{
              setSnaps(prev=>prev.map(s=>s.snapId===updated.snapId?updated:s));
            }}
          />

          {/* Situational Snap Brief Banner */}
          <div className="mx-2 mb-3 min-w-0 space-y-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4 text-sm text-slate-300 sm:mx-3">
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
              <span className="font-semibold text-white">{tr('Game situation')}</span>
              <span className="text-xs text-slate-400">
                {fill(tr('Yard {y} · Hash {h} · Q{q} {c}'), { y: selectedSnap.yardLine ?? 'UNK', h: selectedSnap.hash, q: selectedSnap.quarter ?? '?', c: selectedSnap.clock })}
              </span>
            </div>
            <dl className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <Fact label={tr('Offense')}>{selectedSnap.offensivePersonnel} · {selectedSnap.formation}</Fact>
              <Fact label={tr('Motion')}>{selectedSnap.motion}</Fact>
              <Fact label={tr('Defensive front')}>{selectedSnap.front} ({selectedSnap.boxCount ?? 'UNK'} {tr('in the box')})</Fact>
              <Fact label={tr('Rotation')}>{selectedSnap.rotation}</Fact>
            </dl>
          </div>

          {/* Formação marcada pelo treinador no frame do T=0 (posições reais; o campo repete só isso) */}
          <CoachFieldLayoutPanel
            key={`field-layout-${selectedSnap.snapId}`}
            snap={selectedSnap}
            onSaved={(updated)=>{
              setSnaps(prev=>prev.map(s=>s.snapId===updated.snapId?updated:s));
            }}
          />

          {/* Campinho Tático 2D Sincronizado com o Snap Selecionado */}
          {showTacticalField && selectedSnap && (
            <div className="mx-2 mb-3 min-w-0 sm:mx-3">
              <TacticalField2D
                key={selectedSnap.snapId}
                snapId={selectedSnap.snapId}
                formation={selectedSnap.formation}
                formationFamily={selectedSnap.formationFamily}
                backfield={selectedSnap.backfield}
                strength={selectedSnap.strength}
                boxCount={selectedSnap.boxCount}
                motion={selectedSnap.motion}
                baseFront={selectedSnap.front}
                baseCoverage={selectedSnap.coverage}
                baseOffensivePersonnel={selectedSnap.offensivePersonnel}
                baseDefensivePersonnel={selectedSnap.defensivePersonnel}
                playType={selectedSnap.playType}
                runFamily={selectedSnap.runFamily}
                passConcept={selectedSnap.passConcept}
                pressureType={selectedSnap.pressureType}
                offenseTeam={selectedSnap.offenseTeam || undefined}
                defenseTeam={selectedSnap.defenseTeam || selectedSnap.opponent || undefined}
                snapMomentSeconds={selectedSnap.snapMomentSeconds}
                clipDuration={selectedSnap.clipEndSeconds}
                videoCurrentTime={videoCurrentTime}
                videoIsPlaying={videoIsPlaying}
                onSeekVideo={(time) => setRequestedSeekTime(time)}
                title={`Campinho Tático 2D — Snap ${selectedSnap.snapId} (${selectedSnap.downBucket} & ${selectedSnap.distance ?? '?'})`}
                subtitle={`Alinhamento do Snap: ${selectedSnap.formation || 'Formação Não Confirmada'} vs ${selectedSnap.front || 'Front Base'} (${selectedSnap.coverage || 'Cobertura Base'})`}
              />
            </div>
          )}
        </div>

        {/* Full-width analysis directly beneath film, shared page scroll on desktop. */}
        <div data-testid="vqc-film-analysis" className="flex w-full min-w-0 flex-none flex-col bg-slate-950">
          {/* Analysis Tabs */}
          <div className="flex min-h-12 w-full min-w-0 shrink-0 items-center gap-1 overflow-x-auto overscroll-x-contain whitespace-nowrap border-b border-white/10 bg-slate-900/60 px-2 text-sm">
            <button
              onClick={() => setActiveTab('breakdown')}
              aria-current={activeTab === 'breakdown' ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'breakdown' ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Play className="h-4 w-4" />
              {tr('Play audit')}
            </button>
            <button
              onClick={() => setActiveTab('tagger')}
              aria-current={activeTab === 'tagger' ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'tagger' ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Eye className="h-4 w-4" />
              {fill(tr('Film Tagger ({n})'), { n: observations.length })}
            </button>
            <button
              onClick={() => setActiveTab('tactical')}
              aria-current={activeTab === 'tactical' ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'tactical' ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <GitBranch className="h-4 w-4" />
              {tr('Tactical Analyst')}
            </button>
            <button
              onClick={() => setActiveTab('qc')}
              aria-current={activeTab === 'qc' ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'qc' ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <ShieldCheck className="h-4 w-4" />
              {tr('QC Validator')}
            </button>
            <button
              onClick={() => setActiveTab('lineage')}
              aria-current={activeTab === 'lineage' ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'lineage' ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Database className="h-4 w-4" />
              {tr('Data lineage')}
            </button>
            <button
              onClick={() => setActiveTab('revisions')}
              aria-current={activeTab === 'revisions' ? 'page' : undefined}
              className={`flex min-h-10 items-center gap-1.5 rounded-xl px-3 py-1.5 font-medium transition-colors ${
                activeTab === 'revisions' ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <History className="h-4 w-4" />
              {fill(tr('Revisions ({n})'), { n: revisions.length })}
            </button>
          </div>

          {/* Tab Content Body */}
          <div className="w-full min-w-0 flex-none space-y-4 overflow-visible break-words p-3 sm:p-4">
            {/* TAB 1: 4-PHASE AUDIT (Section 23-26, 76) */}
            {activeTab === 'breakdown' && (
              <div className="space-y-4 text-sm">
                {/* Play summary */}
                <div className="space-y-4 rounded-2xl border border-white/10 bg-slate-900/70 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold text-white">{tr('Play breakdown')}</h3>
                      <p className="break-all text-xs text-slate-400">Snap {selectedSnap.snapId}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Badge tone="info">{fill(tr('Camera: {a}'), { a: selectedSnap.filmAngle })}</Badge>
                      <Badge tone="neutral">{fill(tr('Quality: {q}'), { q: selectedSnap.filmQuality })}</Badge>
                    </div>
                  </div>
                  <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Fact label={tr('Situation')}>
                      <strong className="text-white">{selectedSnap.downBucket} & {selectedSnap.distance ?? 'UNK'}</strong> ({selectedSnap.situationBucket}) · {fill(tr('yard {y}'), { y: selectedSnap.yardLine ?? 'UNK' })} · {fill(tr('{h} hash'), { h: selectedSnap.hash })}
                    </Fact>
                    <Fact label={tr('Result')}>
                      <strong className="text-emerald-300">{selectedSnap.resultType}</strong>{' '}
                      ({selectedSnap.yardsGained !== null ? `${selectedSnap.yardsGained >= 0 ? '+' : ''}${selectedSnap.yardsGained} yds` : 'UNKNOWN yds'}){' '}
                      {selectedSnap.explosive && <Badge tone="warning">{tr('Explosive')}</Badge>}
                    </Fact>
                  </dl>
                </div>

                {/* 4 Phases */}
                <div className="space-y-3">
                  {/* Phase 1 */}
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/50 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-white">{tr('Phase 1 · Pre-snap')}</h4>
                      <ConfidenceBadge level={selectedSnap.filmTaggerConfidence} size="sm" />
                    </div>
                    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <Fact label={tr('Offensive personnel')}>{selectedSnap.offensivePersonnel}</Fact>
                      <Fact label={tr('Formation')}>{selectedSnap.formationFamily} · {selectedSnap.formation}</Fact>
                      <Fact label={tr('Geometry')}>{selectedSnap.formationGeometry?.atSnapDistribution || 'UNKNOWN'} ({selectedSnap.formationGeometry?.eligibleLeft ?? '?'} x {selectedSnap.formationGeometry?.eligibleRight ?? '?'})</Fact>
                      <Fact label={tr('Formation check')}>
                        <strong className={selectedSnap.formationVerification?.status === 'VERIFIED' || selectedSnap.formationVerification?.status === 'CORRECTED' ? 'text-emerald-300' : 'text-amber-300'}>{selectedSnap.formationVerification?.status || 'UNVERIFIED'}</strong>
                      </Fact>
                      <Fact label={tr('Defensive personnel')}>{selectedSnap.defensivePersonnel}</Fact>
                      <Fact label={tr('Front and techniques')}>{selectedSnap.front} ({selectedSnap.dlTechniques || 'UNKNOWN'})</Fact>
                      <Fact label={tr('Box count')}>{selectedSnap.boxCount ?? 'UNKNOWN'} {tr('defenders')}</Fact>
                      <Fact label={tr('Pre-snap shell')}>{selectedSnap.shellPre}</Fact>
                      <Fact label={tr('Motion reaction')}>{selectedSnap.rotation}</Fact>
                    </dl>
                  </div>

                  {/* Phase 2 */}
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/50 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-white">{tr('Phase 2 · Snap and first keys')}</h4>
                      <ConfidenceBadge level={selectedSnap.tacticalConfidence} size="sm" />
                    </div>
                    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Fact label={tr('Play type')}><strong className="text-white">{selectedSnap.playType}</strong></Fact>
                      <Fact label={tr('Line first step / protection')}>{selectedSnap.protection}</Fact>
                      <Fact label={tr('Pressure / rush')}>{selectedSnap.pressureType} ({selectedSnap.pressureCount ?? 'UNKNOWN'} {tr('rushers')})</Fact>
                      <Fact label={tr('Secondary flow')}>{selectedSnap.rotation}</Fact>
                    </dl>
                  </div>

                  {/* Phase 3 */}
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/50 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-white">{tr('Phase 3 · After the snap')}</h4>
                      <ConfidenceBadge level={selectedSnap.tacticalConfidence} size="sm" />
                    </div>
                    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {selectedSnap.playType === 'RUN' ? (
                        <Fact label={tr('Run scheme')}>{selectedSnap.runFamily} {selectedSnap.runConceptDetailed && `(${selectedSnap.runConceptDetailed})`}</Fact>
                      ) : (
                        <>
                          <Fact label={tr('Pass concept')}>{selectedSnap.passConcept}</Fact>
                          <Fact label={tr('Coverage family')}>{selectedSnap.coverageFamily} → <strong className="text-purple-300">{selectedSnap.coverage}</strong></Fact>
                        </>
                      )}
                    </dl>
                  </div>

                  {/* Phase 4 */}
                  <div className="space-y-3 rounded-2xl border border-white/10 bg-slate-900/50 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-white">{tr('Phase 4 · Breakdown point')}</h4>
                      <Badge tone="warning">{selectedSnap.breakdownType}</Badge>
                    </div>
                    <dl>
                      <Fact label={tr('Main breakdown')}>{selectedSnap.primaryVulnerability || tr('Standard execution.')}</Fact>
                    </dl>
                    <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3 text-sm text-slate-300">
                      <strong className="mb-1 block text-xs font-medium uppercase tracking-wide text-cyan-300">{tr("COACH / GAME PLAN NOTE:")}</strong>
                      {selectedSnap.notes || tr('No coaching notes registered yet.')}
                    </div>
                  </div>
                </div>

                {/* Quick Action Footer */}
                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <Button variant="secondary" onClick={() => setShowReclassifyModal(true)} icon={<Edit3 className="h-4 w-4 text-cyan-300" />}>
                    {tr("Reclassify Call (Audit Log)")}
                  </Button>
                  {selectedSnap.qcStatus !== 'VALIDATED' && (
                    <button
                      onClick={handleValidateQC}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-500"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{tr("Validate Snap for Analytics")}</span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: FILM TAGGER (Section 28-30) */}
            {activeTab === 'tagger' && (
              <div className="space-y-4 font-mono text-xs">
                <div className="flex justify-between items-center bg-slate-900 p-3 rounded border border-slate-800">
                  <div>
                    <h3 className="font-bold text-white text-sm">Film Tagger Agent</h3>
                    <p className="text-[11px] text-slate-400">Extracts observable physical football facts, then runs an independent formation census before downstream analysis.</p>
                  </div>
                  <button
                    onClick={handleRunFilmTagger}
                    disabled={!!runningAgent || !snapTimingConfirmed}
                    className="px-3 py-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs transition disabled:opacity-50"
                  >
                    {tr("Re-Run Tagger")}
                  </button>
                </div>

                {/* Camera Limitations Warning */}
                {selectedSnap.filmAngle === 'ENDZONE' && (
                  <div className="bg-amber-950/60 border border-amber-800/80 rounded p-3 flex items-start gap-2.5 text-amber-300 text-xs">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                    <div>
                      <strong>Camera Awareness (Endzone Film):</strong>
                      <p className="text-[11px] text-amber-400/90 mt-0.5">
                        Defensive backs are off-screen. Tagger is disciplined: Front and DL techniques are confirmed, but deep secondary coverage remains UNKNOWN.
                      </p>
                    </div>
                  </div>
                )}

                {/* Observations List */}
                <div className="space-y-2">
                  <h4 className="text-slate-400 text-xs font-bold uppercase tracking-wider">
                    Observable Evidence ({observations.length} facts)
                  </h4>
                  {observations.length === 0 ? (
                    <div className="p-4 bg-slate-900 rounded border border-slate-800 text-slate-500 text-center">
                      {tr("No raw observations logged. Click \"Re-Run Tagger\" to extract facts.")}
                    </div>
                  ) : (
                    observations.map((obs) => (
                      <div
                        key={obs.observationId}
                        className="bg-slate-900 border border-slate-800/80 rounded p-2.5 space-y-1 hover:border-slate-700 transition"
                      >
                        <div className="flex justify-between items-center text-[10px]">
                          <span className="text-cyan-400 font-bold">{obs.phase} • {obs.observationType}</span>
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="text-slate-500">{obs.sourceAngle}</span>
                            <ConfidenceBadge level={obs.confidence} size="sm" />
                          </div>
                        </div>
                        <p className="text-slate-200 text-xs">{obs.observedFact}</p>
                        {obs.timestampStart !== undefined && (
                          <div className="text-[10px] text-slate-500">
                            Timestamps: T={obs.timestampStart}s → T={obs.timestampEnd}s
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: TACTICAL ANALYST (Section 31-33) */}
            {activeTab === 'tactical' && (
              <div className="space-y-4 font-mono text-xs">
                <div className="flex justify-between items-center bg-slate-900 p-3 rounded border border-slate-800">
                  <div>
                    <h3 className="font-bold text-white text-sm">Tactical Analyst Agent</h3>
                    <p className="text-[11px] text-slate-400">Synthesizes scheme, leverage, conflicts & preserves alternative hypotheses.</p>
                  </div>
                  <button
                    onClick={handleRunTacticalAnalyst}
                    disabled={!!runningAgent}
                    className="px-3 py-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs transition disabled:opacity-50"
                  >
                    {tr("Re-Run Analyst")}
                  </button>
                </div>

                {tacticalAnalyses.length === 0 ? (
                  <div className="p-4 bg-slate-900 rounded border border-slate-800 text-slate-500 text-center">
                    {tr("No tactical analysis registered yet.")}
                  </div>
                ) : (
                  tacticalAnalyses.map((tac) => (
                    <div key={tac.analysisId} className="space-y-3">
                      {/* Primary Hypothesis */}
                      <div className="bg-slate-900 border border-slate-800 rounded p-3 space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="text-slate-400 text-xs font-bold uppercase">PRIMARY TACTICAL HYPOTHESIS</span>
                          <ConfidenceBadge level={tac.primaryConfidence} size="md" />
                        </div>
                        <div className="text-base font-bold text-cyan-300">
                          {tac.primaryHypothesis}
                        </div>
                        <div className="text-slate-300 text-[11px] space-y-1 pt-1 border-t border-slate-800">
                          <div><span className="text-slate-500">Observed Action:</span> {tac.observedAction}</div>
                          <div><span className="text-slate-500">Resulting Conflict:</span> {tac.resultingConflict}</div>
                        </div>
                      </div>

                      {/* Alternative Hypothesis Rule (Section 33) */}
                      {tac.alternativeHypothesis && (
                        <div className="bg-slate-900/90 border border-amber-900/40 rounded p-3 space-y-1.5">
                          <div className="flex justify-between items-center">
                            <span className="text-amber-400 text-xs font-bold flex items-center gap-1">
                              <Info className="w-3.5 h-3.5" /> ALTERNATIVE HYPOTHESIS
                            </span>
                            <ConfidenceBadge level={tac.alternativeConfidence || 'MEDIUM'} size="sm" />
                          </div>
                          <div className="text-sm font-semibold text-slate-200">
                            {tac.alternativeHypothesis}
                          </div>
                          {tac.uncertaintyReason && (
                            <p className="text-[11px] text-amber-300/80">
                              Reason for uncertainty: {tac.uncertaintyReason}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Scheme Win vs Execution Win */}
                      <div className="grid grid-cols-3 gap-2 text-center text-[11px]">
                        <div className={`p-2 rounded border ${tac.schemeWin ? 'bg-emerald-950 border-emerald-600 text-emerald-300 font-bold' : 'bg-slate-900 border-slate-800 text-slate-500'}`}>
                          SCHEME WIN: {tac.schemeWin ? 'YES' : 'NO'}
                        </div>
                        <div className={`p-2 rounded border ${tac.executionWin ? 'bg-cyan-950 border-cyan-600 text-cyan-300 font-bold' : 'bg-slate-900 border-slate-800 text-slate-500'}`}>
                          EXECUTION WIN: {tac.executionWin ? 'YES' : 'NO'}
                        </div>
                        <div className={`p-2 rounded border ${tac.opponentError ? 'bg-amber-950 border-amber-600 text-amber-300 font-bold' : 'bg-slate-900 border-slate-800 text-slate-500'}`}>
                          OPPONENT ERROR: {tac.opponentError ? 'YES' : 'NO'}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 4: QC VALIDATOR (Section 34-36) */}
            {activeTab === 'qc' && (
              <div className="space-y-4 font-mono text-xs">
                <div className="flex justify-between items-center bg-slate-900 p-3 rounded border border-slate-800">
                  <div>
                    <h3 className="font-bold text-white text-sm">QC Validator (Disprove Audit)</h3>
                    <p className="text-[11px] text-slate-400">{tr("Actively attempts to disprove conclusions and prevent confirmation bias.")}</p>
                  </div>
                  <button
                    onClick={handleRunQCValidator}
                    disabled={!!runningAgent}
                    className="px-3 py-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs transition disabled:opacity-50"
                  >
                    {tr("Re-Run QC")}
                  </button>
                </div>

                <div className="rounded border border-cyan-900/70 bg-cyan-950/30 p-3 text-xs space-y-1">
                  <strong className="text-cyan-300">QC DA EXECUÇÃO ATIVA</strong>
                  <div className="text-slate-300">Run {selectedSnap?.currentAnalysisRunId || 'não identificado'} • Evidence version {selectedSnap?.evidenceVersion ?? 1}</div>
                  <div>Resultado atual: <strong className="text-amber-300">{selectedSnap?.qcStatus}</strong> • Peso estatístico: {selectedSnap?.analyticsWeight ?? 0}</div>
                  <div className="text-slate-400">Relatórios anteriores não substituem o resultado da execução ativa.</div>
                </div>
                {selectedSnap && <CoachFormationReferencePanel snap={selectedSnap} />}
                {qcDisplay.current.length === 0 ? (
                  <div className="p-4 bg-slate-900 rounded border border-slate-800 text-slate-500 text-center">
                    Nenhum QC da execução ativa foi encontrado. {qcDisplay.historical.length} registros históricos continuam disponíveis abaixo.
                  </div>
                ) : (
                  qcDisplay.current.map((qc) => (
                    <div key={qc.reviewId} className="space-y-3">
                      {/* 6 QC Questions Grid */}
                      <div className="grid min-w-0 grid-cols-1 gap-2 text-[11px] sm:grid-cols-2">
                        <div className={`p-2 rounded border flex justify-between ${qc.evidenceConflict ? 'bg-rose-950 border-rose-600 text-rose-300' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                          <span>1. Evidence Conflict</span>
                          <strong>{qc.evidenceConflict ? 'YES' : 'CLEAN'}</strong>
                        </div>
                        <div className={`p-2 rounded border flex justify-between ${qc.classificationConflict ? 'bg-amber-950 border-amber-600 text-amber-300' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                          <span>2. Classification Conflict</span>
                          <strong>{qc.classificationConflict ? 'YES' : 'CLEAN'}</strong>
                        </div>
                        <div className={`p-2 rounded border flex justify-between ${qc.cameraLimitation ? 'bg-amber-950 border-amber-600 text-amber-300' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                          <span>3. Camera Limitation</span>
                          <strong>{qc.cameraLimitation ? 'YES' : 'CLEAN'}</strong>
                        </div>
                        <div className={`p-2 rounded border flex justify-between ${qc.assignmentAssumption ? 'bg-rose-950 border-rose-600 text-rose-300' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                          <span>4. Assignment Assumption</span>
                          <strong>{qc.assignmentAssumption ? 'YES' : 'CLEAN'}</strong>
                        </div>
                        <div className={`p-2 rounded border flex justify-between ${qc.resultBias ? 'bg-amber-950 border-amber-600 text-amber-300' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                          <span>5. Result Bias</span>
                          <strong>{qc.resultBias ? 'YES' : 'CLEAN'}</strong>
                        </div>
                        <div className={`p-2 rounded border flex justify-between ${qc.confidenceInflation ? 'bg-rose-950 border-rose-600 text-rose-300' : 'bg-slate-900 border-slate-800 text-slate-400'}`}>
                          <span>6. Confidence Inflation</span>
                          <strong>{qc.confidenceInflation ? 'YES' : 'CLEAN'}</strong>
                        </div>
                      </div>

                      {/* Concerns list */}
                      {qc.concerns.length > 0 && (
                        <div className="bg-amber-950/40 border border-amber-800 rounded p-3 space-y-1 text-amber-300 text-[11px]">
                          <strong className="block text-amber-400">FLAGGED QC CONCERNS:</strong>
                          {qc.concerns.map((c, i) => (
                            <div key={i}>• {c}</div>
                          ))}
                        </div>
                      )}

                      <div className="bg-slate-900 border border-slate-800 rounded p-3 text-[11px] text-slate-300 space-y-1">
                        <div><span className="text-slate-500">Recommended Action:</span> <strong className="text-white">{qc.recommendedAction}</strong></div>
                        <div><span className="text-slate-500">QC Analyst Comment:</span> {qc.comment}</div>
                      </div>
                    </div>
                  ))
                )}
                {qcDisplay.historical.length > 0 && (
                  <details className="rounded border border-slate-800 bg-slate-950 p-3 text-xs">
                    <summary className="cursor-pointer font-semibold text-amber-300">Histórico de QC ({qcDisplay.historical.length}) — não representa a execução ativa</summary>
                    <div className="mt-3 space-y-2">
                      {qcDisplay.historical.map(qc=>(
                        <div key={qc.reviewId} className="rounded border border-slate-800 bg-slate-900 p-3 space-y-1">
                          <div className="text-slate-400">Review {qc.reviewId} • Run {qc.analysisRunId || 'LEGACY'} • Version {qc.evidenceVersion ?? 'N/A'} • {qc.createdAt}</div>
                          <div>Recomendação histórica: <strong>{qc.recommendedAction}</strong></div>
                          <div className="text-slate-300">{qc.comment}</div>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>
            )}

            {/* TAB 5: DATA LINEAGE & TRACEABILITY (Section 18, 20, 21, 77) */}
            {activeTab === 'lineage' && (() => {
              const evidenceMap = selectedSnap.classificationEvidence || buildClassificationEvidenceMap(selectedSnap);
              const evidenceEntries = Object.entries(evidenceMap);
              return (
                <div className="space-y-4 font-mono text-xs">
                  <div className="bg-slate-900 p-3 rounded border border-slate-800 space-y-1">
                    <h3 className="font-bold text-white text-sm flex items-center gap-1.5">
                      <Database className="w-4 h-4 text-cyan-400" />
                      Field-Level Evidence & Traceable Data Lineage
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Every tactical dimension carries independent confidence, provenance, and observation linkage. Analytics evaluate eligibility per dimension rather than globally excluding snaps.
                    </p>
                  </div>

                  {/* 15-Dimension Field-Level Evidence & Confidence Matrix */}
                  <div className="bg-slate-900/90 border border-slate-800 rounded p-3 space-y-2">
                    <div className="flex justify-between items-center border-b border-slate-800 pb-1.5">
                      <span className="text-cyan-400 font-bold text-xs uppercase">15-Dimension Classification Evidence Matrix</span>
                      <span className="text-[10px] text-slate-400">Angle: {selectedSnap.filmAngle} • Overall: {selectedSnap.finalConfidence}</span>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 max-h-64 overflow-y-auto pr-1">
                      {evidenceEntries.map(([dimKey, item]) => (
                        <div key={dimKey} className="bg-slate-950 border border-slate-800/80 rounded px-2.5 py-1.5 flex items-center justify-between text-[11px]">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <span className="text-slate-400 w-36 truncate" title={dimKey}>{dimKey}</span>
                            <strong className={item.value === 'UNKNOWN' ? 'text-slate-500' : 'text-white'}>{String(item.value)}</strong>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
                              {item.provenance}
                            </span>
                            {item.sourceObservationIds && item.sourceObservationIds.length > 0 && (
                              <span className="text-[10px] text-cyan-400" title={item.sourceObservationIds.join(', ')}>
                                {item.sourceObservationIds.length} obs
                              </span>
                            )}
                            <ConfidenceBadge level={item.confidence} size="sm" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Visual Evidence Lineage (Section 20) */}
                  {(() => {
                    const vis =
                      selectedSnap.visualEvidenceLineage ||
                      selectedSnap.aiLineage?.TACTICAL_ANALYST?.visualEvidence ||
                      selectedSnap.aiLineage?.FILM_TAGGER?.visualEvidence;
                    if (!vis) return null;
                    return (
                      <div className="bg-slate-900/80 border border-slate-800 rounded p-3 space-y-1.5 text-[11px]">
                        <div className="text-cyan-400 font-bold uppercase text-xs">Visual Evidence Lineage (Multimodal Window)</div>
                        <div className="text-slate-300 truncate" title={vis.snapClipGcsUri || ''}>
                          <span className="text-slate-500">Sub-Clip URI:</span> {vis.snapClipGcsUri || 'N/A'}
                        </div>
                        <div className="text-slate-300">
                          <span className="text-slate-500">Extracted Frames:</span> {vis.frameGcsUris.length} frames • Window Key: <code className="text-cyan-300">{vis.mediaWindowKey}</code>
                        </div>
                        {vis.frameTimestamps.length > 0 && (
                          <div className="text-[10px] text-slate-400">
                            Timestamps (s): [{vis.frameTimestamps.map((t: number) => t.toFixed(2)).join(', ')}]
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* AI Execution Lineage & Semantic Warnings (Section 18 & 21) */}
                  {selectedSnap.aiLineage && Object.keys(selectedSnap.aiLineage).length > 0 && (
                    <div className="bg-slate-900/80 border border-slate-800 rounded p-3 space-y-2 text-[11px]">
                      <div className="text-cyan-400 font-bold uppercase text-xs">AI Execution Lineage</div>
                      {Object.entries(selectedSnap.aiLineage).map(([agentKey, lin]) => {
                        if (!lin) return null;
                        return (
                          <div key={agentKey} className="bg-slate-950 border border-slate-800 rounded p-2 space-y-1">
                            <div className="flex justify-between items-center">
                              <strong className="text-white">{lin.agentName}</strong>
                              <span className="text-[10px] text-slate-400">
                                {lin.modelName} • Prompt {lin.promptVersion} • {lin.latencyMs ?? 0}ms
                              </span>
                            </div>
                            {lin.semanticValidationWarnings && lin.semanticValidationWarnings.length > 0 && (
                              <div className="bg-amber-950/60 border border-amber-800 rounded p-1.5 text-amber-300 text-[10px] space-y-0.5">
                                <strong className="block text-amber-400">Semantic Validation Warnings:</strong>
                                {lin.semanticValidationWarnings.map((w: string, idx: number) => (
                                  <div key={idx}>• {w}</div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {selectedSnap.aiLineageHistory && selectedSnap.aiLineageHistory.length > 0 && (
                        <div className="text-[10px] text-amber-400 pt-1">
                          Archived Prior AI Runs (Superseded by Timestamp Change): {selectedSnap.aiLineageHistory.length}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-2">
                    <span className="text-slate-400 text-xs font-bold block uppercase">SUPPORTING EVIDENCE OBSERVATIONS ({observations.length})</span>
                    {observations.map((obs) => (
                      <div key={obs.observationId} className="bg-slate-900 border border-slate-800 rounded p-2 text-[11px] space-y-1">
                        <div className="flex justify-between text-cyan-400 text-[10px]">
                          <span>{obs.observationId} • {obs.phase}</span>
                          <ConfidenceBadge level={obs.confidence} size="sm" />
                        </div>
                        <p className="text-slate-300">{obs.observedFact}</p>
                        <div className="text-[10px] text-slate-500 flex justify-between">
                          <span>Analyst: {obs.analyst}</span>
                          <span>Timestamp: {obs.timestampStart ? `T=${obs.timestampStart}s` : 'Pre-snap'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* TAB 6: REVISION LOG (Section 37, Acceptance Test 3) */}
            {activeTab === 'revisions' && (
              <div className="space-y-4 font-mono text-xs">
                <div className="bg-slate-900 p-3 rounded border border-slate-800 flex justify-between items-center">
                  <div>
                    <h3 className="font-bold text-white text-sm flex items-center gap-1.5">
                      <History className="w-4 h-4 text-cyan-400" />
                      {tr("Tactical Revision Audit Log")}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Never silently overwrites tactical history. Any human or agent reclassification is permanently logged.
                    </p>
                  </div>
                  <button
                    onClick={() => setShowReclassifyModal(true)}
                    className="px-3 py-1 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs"
                  >
                    + Add Reclassification
                  </button>
                </div>

                <div className="space-y-2">
                  {revisions.length === 0 ? (
                    <div className="p-4 bg-slate-900 rounded border border-slate-800 text-slate-500 text-center">
                      {tr("No revisions logged on this snap yet.")}
                    </div>
                  ) : (
                    revisions.map((rev) => (
                      <div key={rev.revisionId} className="bg-slate-900 border border-slate-800 rounded p-3 space-y-1.5">
                        <div className="flex justify-between items-center text-[10px]">
                          <span className="text-cyan-400 font-bold">{rev.revisionId} • Field: {rev.fieldName}</span>
                          <span className="text-slate-500">{new Date(rev.revisionDate).toLocaleDateString()}</span>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <span className="line-through text-slate-500">{rev.oldValue}</span>
                          <ArrowRight className="w-3.5 h-3.5 text-slate-600" />
                          <strong className="text-emerald-400">{rev.newValue}</strong>
                          <ConfidenceBadge level={rev.newConfidence} size="sm" />
                        </div>
                        <p className="text-[11px] text-slate-300">
                          <span className="text-slate-500">Reason:</span> {rev.reason}
                        </p>
                        {rev.newEvidence && (
                          <div className="text-[10px] text-cyan-400/90">
                            Evidence: {rev.newEvidence}
                          </div>
                        )}
                        <div className="text-[10px] text-slate-500">
                          Reviewer: {rev.reviewer}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* RECLASSIFICATION MODAL */}
      {showReclassifyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:p-4">
          <div className="max-h-[calc(100dvh-2rem)] w-full max-w-md space-y-4 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 p-4 font-mono text-xs shadow-2xl sm:p-5">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2">
              <h3 className="font-bold text-white text-sm">{tr("Reclassify Snap Call")}</h3>
              <button onClick={() => setShowReclassifyModal(false)} className="text-slate-400 hover:text-white">✕</button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">Target Field:</label>
                <select
                  value={reclassifyField}
                  onChange={(e) => setReclassifyField(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                >
                  <option value="coverage">Coverage Call</option>
                  <option value="front">Defensive Front</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">New Classification:</label>
                {reclassifyField === 'coverage' ? (
                  <select
                    value={reclassifyNewValue}
                    onChange={(e) => setReclassifyNewValue(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="COVER 0">COVER 0</option>
                    <option value="COVER 1">COVER 1</option>
                    <option value="COVER 2">COVER 2</option>
                    <option value="TAMPA 2">TAMPA 2</option>
                    <option value="COVER 3 SKY">COVER 3 SKY</option>
                    <option value="COVER 3 CLOUD">COVER 3 CLOUD</option>
                    <option value="COVER 3 BUZZ">COVER 3 BUZZ</option>
                    <option value="COVER 4 QUARTERS">COVER 4 QUARTERS</option>
                    <option value="2-READ / PALMS">2-READ / PALMS</option>
                    <option value="COVER 6 / QQH">COVER 6 / QQH</option>
                    <option value="UNKNOWN">UNKNOWN</option>
                  </select>
                ) : (
                  <select
                    value={reclassifyNewValue}
                    onChange={(e) => setReclassifyNewValue(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="OVER">OVER</option>
                    <option value="UNDER">UNDER</option>
                    <option value="ODD">ODD</option>
                    <option value="EVEN">EVEN</option>
                    <option value="TITE">TITE</option>
                    <option value="BEAR">BEAR</option>
                    <option value="UNKNOWN">UNKNOWN</option>
                  </select>
                )}
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Reason for Reclassification (Required for Audit Log):</label>
                <textarea
                  value={reclassifyReason}
                  onChange={(e) => setReclassifyReason(e.target.value)}
                  placeholder="e.g. Boundary corner squatted at 5 yards in flat, confirming Cover 6 rather than Cover 4..."
                  rows={3}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-slate-200 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                onClick={() => setShowReclassifyModal(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded"
              >
                {tr("Cancel")}
              </button>
              <button
                onClick={handleExecuteReclassify}
                disabled={!reclassifyReason.trim()}
                className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded font-bold disabled:opacity-50"
              >
                Confirm Reclassification
              </button>
            </div>
          </div>
        </div>
      )}

      {/* UPLOAD CLIPS MODAL */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-3 backdrop-blur-sm sm:p-4">
          <div className="max-h-[calc(100dvh-2rem)] w-full max-w-lg space-y-4 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 p-4 font-mono text-xs shadow-2xl sm:p-5">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <UploadCloud className="w-4 h-4 text-cyan-400" />
                Upload Film Clips to {selectedSnap?.opponent || 'Game'}
              </h3>
              <button onClick={() => setShowUploadModal(false)} className="text-slate-400 hover:text-white">✕</button>
            </div>

            <VideoUploadZone
              gameId={selectedSnap?.gameId || selectedGameId || ''}
              opponent={selectedSnap?.opponent}
              onUploadSuccess={(createdSnaps) => {
                setShowUploadModal(false);
                setSnaps((prev) => [...prev, ...createdSnaps]);
                if (createdSnaps.length > 0) {
                  setSelectedSnapId(createdSnaps[0].snapId);
                }
              }}
              title="Select or Drop Video Clips"
              description="Upload MP4, MOV, or WebM clips. Each video clip will automatically become a snap ready for analysis."
            />

            <div className="flex justify-end pt-2 border-t border-slate-800">
              <button
                onClick={() => setShowUploadModal(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded"
              >
                {tr("Cancel")}
              </button>
            </div>
          </div>
        </div>
      )}
      <FilmShortcutHelp open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  );
};
