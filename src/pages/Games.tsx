import React, { useState, useEffect, useRef } from 'react';
import {
  Film,
  Plus,
  Play,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Calendar,
  MapPin,
  UploadCloud,
  FileVideo,
  X,
  CheckCircle2,
  FolderPlus,
  ShieldCheck,
  RotateCcw,
  AlertTriangle,
  Trash2
} from 'lucide-react';
import { GameRecord, OpponentRecord, GameAuditJob } from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import { VideoUploadZone } from '../components/VideoUploadZone';
import { buildCreateGamePayload } from '../utils/gameCreationPayload';
import { CoachTip } from '../components/copilot/CoachTip';

interface Props {
  onOpenFilmRoom: (gameId: string) => void;
}

export const Games: React.FC<Props> = ({ onOpenFilmRoom }) => {
  const {t: tr}=useLocale();
  const [games, setGames] = useState<GameRecord[]>([]);
  const [opponents, setOpponents] = useState<OpponentRecord[]>([]);
  const [auditJobsByGameId, setAuditJobsByGameId] = useState<Record<string, GameAuditJob | null>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [analyzingGameId, setAnalyzingGameId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const autoResumedJobsRef = useRef<Set<string>>(new Set());

  // New Game Modal State
  const [showCreateModal, setShowCreateModal] = useState<boolean>(false);
  const [newOpponent, setNewOpponent] = useState<string>('');
  const [newSeason, setNewSeason] = useState<string>('2026');
  const [newLocation, setNewLocation] = useState<string>('Away');
  const [newUnit, setNewUnit] = useState<'DEFENSE' | 'OFFENSE' | 'SPECIAL_TEAMS'>('DEFENSE');
  const [newNotes, setNewNotes] = useState<string>('');
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [creatingGame, setCreatingGame] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Dedicated Upload Modal for an existing Game
  const [uploadTargetGame, setUploadTargetGame] = useState<GameRecord | null>(null);
  const [stagedFilesForUpload, setStagedFilesForUpload] = useState<File[]>([]);

  // Delete a whole game (Film Room) straight from the list, after an explicit confirmation.
  const [deleteTargetGame, setDeleteTargetGame] = useState<GameRecord | null>(null);
  const [deletingGame, setDeletingGame] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  useEffect(() => {
    if (!deleteTargetGame || deletingGame) return;
    const onEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') setDeleteTargetGame(null); };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [deleteTargetGame, deletingGame]);

  useEffect(() => {
    void loadGames(false);
  }, []);

  const loadGames = async (skipAutoResume = true) => {
    try {
      setLoading(true);
      const [g, opps] = await Promise.all([api.getGames(), api.getOpponents()]);
      setGames(g);
      setOpponents(opps);
      if (opps.length > 0 && !newOpponent) {
        setNewOpponent(opps[0].name);
      }

      // P0-2: Query durable GameAuditJobRecord state for each game to support browser refresh recovery
      const statusEntries = await Promise.all(
        g.map(async (game) => {
          try {
            const statusRes = await api.getGameAuditStatus(game.gameId);
            return [game.gameId, statusRes.latestJob || null] as const;
          } catch {
            return [game.gameId, null] as const;
          }
        })
      );
      const nextJobsMap: Record<string, GameAuditJob | null> = {};
      for (const [gId, latestJob] of statusEntries) {
        nextJobsMap[gId] = latestJob;
      }
      setAuditJobsByGameId(nextJobsMap);

      // Automatically resume any RUNNING audit job after a browser refresh without creating a duplicate job
      if (!skipAutoResume) {
        for (const [gId, latestJob] of statusEntries) {
          if (
            latestJob &&
            latestJob.status === 'RUNNING' &&
            !autoResumedJobsRef.current.has(latestJob.jobId)
          ) {
            autoResumedJobsRef.current.add(latestJob.jobId);
            if (latestJob.mode === 'RETRY_FAILED') {
              void handleRetryFailed(gId, latestJob.jobId);
            } else {
              void handleCompleteAudit(gId, latestJob.jobId);
            }
            break;
          }
        }
      }
    } catch (err) {
      console.error('Failed to load games:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAudit = async (gameId: string) => {
    try {
      setAnalyzingGameId(gameId);
      setStatusMessage('Reconciling clip-to-snap film coverage & 4-stage audit artifacts...');
      const res = await api.verifyGameAudit(gameId);
      setStatusMessage(res.message);
      await loadGames(true);
    } catch (err: any) {
      console.error('Verify audit error:', err);
      setStatusMessage(`Verify audit error: ${err.message || 'Unknown error'}`);
    } finally {
      setAnalyzingGameId(null);
      setTimeout(() => setStatusMessage(null), 5000);
    }
  };

  const handleCompleteAudit = async (gameId: string, resumeJobId?: string) => {
    try {
      setAnalyzingGameId(gameId);
      const activeExistingJob = auditJobsByGameId[gameId];
      let jobId: string | undefined =
        resumeJobId ||
        (activeExistingJob?.status === 'RUNNING' ? activeExistingJob.jobId : undefined);

      setStatusMessage(
        jobId
          ? `Resuming active Audit Job ${jobId} from durable Firestore checkpoint...`
          : 'Initializing Evidence-Verified Complete Audit (small-batch continuation)...'
      );
      let safetyCounter = 0;

      while (safetyCounter < 50) {
        safetyCounter++;
        const res = await api.completeGameAudit(gameId, { batchSize: 3, jobId });
        jobId = res.job.jobId;
        setAuditJobsByGameId((prev) => ({ ...prev, [gameId]: res.job }));
        setStatusMessage(res.message);
        await loadGames(true);
        if (!res.hasMore) {
          break;
        }
      }
    } catch (err: any) {
      console.error('Complete audit error:', err);
      setStatusMessage(`Complete audit error: ${err.message || 'Error analyzing snaps'}`);
    } finally {
      setAnalyzingGameId(null);
      setTimeout(() => setStatusMessage(null), 6000);
    }
  };

  const handleRetryFailed = async (gameId: string, resumeJobId?: string) => {
    try {
      setAnalyzingGameId(gameId);
      const activeExistingJob = auditJobsByGameId[gameId];
      let jobId: string | undefined =
        resumeJobId ||
        (activeExistingJob?.status === 'RUNNING' ? activeExistingJob.jobId : undefined);

      setStatusMessage(
        jobId
          ? `Resuming active Retry Job ${jobId} from first missing pipeline stage...`
          : 'Retrying failed/incomplete snaps from first missing pipeline stage...'
      );
      let safetyCounter = 0;

      while (safetyCounter < 50) {
        safetyCounter++;
        const res = await api.retryFailedGameAudit(gameId, { batchSize: 3, jobId });
        jobId = res.job.jobId;
        setAuditJobsByGameId((prev) => ({ ...prev, [gameId]: res.job }));
        setStatusMessage(res.message);
        await loadGames(true);
        if (!res.hasMore) {
          break;
        }
      }
    } catch (err: any) {
      console.error('Retry failed snaps error:', err);
      setStatusMessage(`Retry error: ${err.message || 'Error retrying failed snaps'}`);
    } finally {
      setAnalyzingGameId(null);
      setTimeout(() => setStatusMessage(null), 6000);
    }
  };

  const handleRecompute = async (gameId: string) => {
    try {
      setStatusMessage('Recalculating identifiable denominators & lift...');
      await api.recomputeTendencies(gameId);
      setStatusMessage('Tendencies successfully recomputed!');
    } catch (err) {
      console.error('Recompute error:', err);
    } finally {
      setTimeout(() => setStatusMessage(null), 3000);
    }
  };

  const handleDeleteGame = async () => {
    const game = deleteTargetGame;
    if (!game || deletingGame) return;
    setDeletingGame(true);
    setDeleteError(null);
    try {
      const result = await api.deleteGame(game.gameId);
      setGames((prev) => prev.filter((x) => x.gameId !== game.gameId));
      setAuditJobsByGameId((prev) => {
        const { [game.gameId]: _removed, ...rest } = prev;
        return rest;
      });
      setDeleteTargetGame(null);
      setStatusMessage(`Film Room apagado: ${result.clips} clipe(s) e ${result.snaps} jogada(s) removidos.`);
      setTimeout(() => setStatusMessage(null), 5000);
    } catch (err: any) {
      setDeleteError(err?.body?.error || err?.message || 'Não foi possível apagar. Nada foi perdido além do que já havia sido removido; tente de novo.');
    } finally {
      setDeletingGame(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const files = Array.from(e.target.files);
      setStagedFiles((prev) => [...prev, ...files]);
    }
  };

  const handleCreateGame = async () => {
    try {
      setCreatingGame(true);
      const filesToForward = [...stagedFiles];
      const created = await api.createGame(buildCreateGamePayload({
        opponent: newOpponent,
        season: newSeason,
        date: new Date().toISOString().split('T')[0],
        location: newLocation as 'Home' | 'Away' | 'Neutral',
        targetUnit: newUnit,
        notes: newNotes
      }));

      setShowCreateModal(false);
      await loadGames();

      setStagedFiles([]);
      setStagedFilesForUpload(filesToForward);
      setUploadTargetGame(created);

      if (filesToForward.length > 0) {
        setStatusMessage(
          `Game created! Optionally select a camera angle and jersey colors for each of the ${filesToForward.length} clip(s), or upload without them.`
        );
      } else {
        setStatusMessage('New game folder created! Ready for direct GCS film upload.');
      }
    } catch (err: any) {
      console.error('Failed to create game:', err);
      setStatusMessage(`Error creating game: ${err.message || 'Unknown error'}`);
    } finally {
      setCreatingGame(false);
    }
  };

  return (
    <div className="min-w-0 flex-1 space-y-5 overflow-y-auto bg-slate-950 p-3 font-mono text-slate-200 sm:p-6">
      <CoachTip page="games" />
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-slate-900 border border-slate-800 p-4 rounded-lg">
        <div>
          <h1 className="text-lg font-bold text-white uppercase flex items-center gap-2">
            <Film className="w-5 h-5 text-cyan-400" />
            {tr("Game Film Repository & Upload")}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {tr("Organized opponent and self-scout film breakdowns with drag & drop video clip upload.")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {statusMessage && (
            <span className="text-xs text-cyan-400 animate-pulse mr-2">
              {statusMessage}
            </span>
          )}
          <button
            onClick={() => setShowCreateModal(true)}
            className="px-3.5 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs font-bold transition flex items-center gap-1.5 shadow"
          >
            <FolderPlus className="w-4 h-4" />
            <span>{tr("Create New Game & Upload Clips")}</span>
          </button>
        </div>
      </div>

      {/* Games List */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {games.map((g) => {
          const auditedSnaps = g.auditedSnaps ?? g.validatedSnaps;
          const auditRate =
            g.totalSnaps > 0 ? ((auditedSnaps / g.totalSnaps) * 100).toFixed(0) : '0';
          const valRate =
            g.totalSnaps > 0 ? ((g.validatedSnaps / g.totalSnaps) * 100).toFixed(0) : '0';
          const mappedClips = g.mappedClips ?? g.totalClips;
          const unmappedClips = g.unmappedClips ?? 0;
          const failedSnaps = g.failedSnaps ?? 0;
          const inconsistentSnaps = g.inconsistentSnaps ?? 0;
          const manualOverrideSnaps = g.manualOverrideSnaps ?? 0;
          const latestJob = auditJobsByGameId[g.gameId] || null;
          const isAnalyzing = analyzingGameId === g.gameId;

          return (
            <div
              key={g.gameId}
              className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4 hover:border-slate-700 transition flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="flex justify-between items-start">
                  <div>
                    <h2 className="text-base font-bold text-white flex items-center gap-2">
                      vs {g.opponent}
                      <span className="text-[10px] px-2 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800">
                        {g.targetUnit} SCOUT
                      </span>
                      {g.fullyVerified && (
                        <span
                          className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700 flex items-center gap-1"
                          title="All uploaded clips mapped to snaps and all 4 pipeline stages verified"
                        >
                          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                          {tr("FULLY VERIFIED")}
                        </span>
                      )}
                    </h2>
                    <div className="text-xs text-slate-400 flex items-center gap-3 mt-1">
                      <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> {g.season}</span>
                      <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" /> {g.location}</span>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1">
                    <button
                      type="button"
                      onClick={() => { setDeleteError(null); setDeleteTargetGame(g); }}
                      disabled={isAnalyzing}
                      className="mb-0.5 flex items-center gap-1 rounded border border-slate-700 px-1.5 py-1 text-[10px] text-slate-400 transition hover:border-rose-700 hover:bg-rose-950/60 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-40"
                      title={isAnalyzing ? 'Aguarde a auditoria terminar para apagar' : 'Apagar este Film Room (sem precisar abri-lo)'}
                      aria-label={`Apagar o Film Room vs ${g.opponent}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Apagar</span>
                    </button>
                    <span className="text-xs font-bold text-cyan-300 bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-800">
                      {auditRate}% Audited ({auditedSnaps}/{g.totalSnaps})
                    </span>
                    <span className="text-[10px] font-bold text-emerald-400 bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800">
                      {valRate}% Full-Weight Validated ({g.validatedSnaps}/{g.totalSnaps})
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-300">
                  {g.notes || 'Full game film breakdown.'}
                </p>

                {/* Audit Completion & Film Coverage Bars */}
                <div className="space-y-2 bg-slate-950/60 border border-slate-800/80 rounded p-2.5">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span>{tr("Terminal Audit Completion (All 4 Stages Verified)")}</span>
                      <span className="text-cyan-300 font-bold">
                        {auditedSnaps} of {g.totalSnaps} snaps
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-cyan-500 rounded-full transition-all"
                        style={{ width: `${auditRate}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] text-slate-400">
                    <span>
                      Film Coverage:{' '}
                      <strong className={unmappedClips > 0 ? 'text-amber-400' : 'text-slate-200'}>
                        {mappedClips}/{g.totalClips || g.totalSnaps} clips mapped
                      </strong>
                      {unmappedClips > 0 && ` (${unmappedClips} unmapped)`}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-950/80 text-emerald-300 border border-emerald-800/70">
                        VAL: {g.validatedSnaps}
                      </span>
                      {(g.limitedSnaps ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-800/70">
                          LIM: {g.limitedSnaps}
                        </span>
                      )}
                      {(g.contestedSnaps ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-purple-950/80 text-purple-300 border border-purple-800/70">
                          CONT: {g.contestedSnaps}
                        </span>
                      )}
                      {(g.excludedSnaps ?? 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                          EXCL: {g.excludedSnaps}
                        </span>
                      )}
                      {manualOverrideSnaps > 0 && (
                        <span
                          className="px-1.5 py-0.5 rounded bg-blue-950/80 text-blue-300 border border-blue-800/70"
                          title="Snaps validated manually by coach without all 4 AI stage artifacts"
                        >
                          MANUAL: {manualOverrideSnaps}
                        </span>
                      )}
                      {g.pendingQCSnaps > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-900 text-cyan-300 border border-cyan-900">
                          PEND: {g.pendingQCSnaps}
                        </span>
                      )}
                      {inconsistentSnaps > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700">
                          INCONS: {inconsistentSnaps}
                        </span>
                      )}
                      {failedSnaps > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-800 flex items-center gap-0.5">
                          <AlertTriangle className="w-2.5 h-2.5" /> FAIL: {failedSnaps}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Durable GameAuditJobRecord Status Banner (P0-2 & P1-7) */}
                  {latestJob &&
                    (latestJob.status === 'RUNNING' ||
                      latestJob.status === 'COMPLETED_WITH_ERRORS' ||
                      latestJob.status === 'FAILED') && (
                      <div
                        className={`mt-2 pt-2 border-t text-[10px] flex items-center justify-between gap-2 ${
                          latestJob.status === 'RUNNING'
                            ? 'border-cyan-900/60 text-cyan-300'
                            : 'border-rose-900/60 text-rose-300'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold uppercase">
                            Job {latestJob.jobId} ({latestJob.status}):
                          </span>
                          <span>
                            {latestJob.processedSnapIds.length} processed • {latestJob.failedSnapIds.length} failed
                          </span>
                          {latestJob.errors?.[0] && (
                            <span className="text-rose-400">
                              [Stage: {latestJob.errors[0].stage}]
                            </span>
                          )}
                        </div>
                        {latestJob.status === 'RUNNING' && !isAnalyzing && (
                          <button
                            onClick={() => handleCompleteAudit(g.gameId, latestJob.jobId)}
                            className="px-2 py-0.5 rounded bg-cyan-900 hover:bg-cyan-800 text-white font-bold border border-cyan-600 shrink-0"
                          >
                            {tr("Resume Active Job")}
                          </button>
                        )}
                      </div>
                    )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => setUploadTargetGame(g)}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded text-xs flex items-center gap-1 transition border border-slate-700"
                    title="Upload more video clips to this game"
                  >
                    <UploadCloud className="w-3.5 h-3.5" />
                    <span>{tr("Upload Clips")}</span>
                  </button>

                  <button
                    onClick={() => handleVerifyAudit(g.gameId)}
                    disabled={isAnalyzing}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-xs flex items-center gap-1 transition border border-slate-700 disabled:opacity-50"
                    title="Read-only reconciliation: verifies clip-to-snap film coverage and all 4 persisted stage artifacts without creating new snaps or re-running AI"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{tr("Verify Audit")}</span>
                  </button>

                  <button
                    onClick={() =>
                      handleCompleteAudit(
                        g.gameId,
                        latestJob?.status === 'RUNNING' ? latestJob.jobId : undefined
                      )
                    }
                    disabled={isAnalyzing}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-cyan-200 rounded text-xs flex items-center gap-1 transition border border-cyan-800/80 disabled:opacity-50"
                    title="Force Validation / Complete Audit: materializes unmapped clips and resumes any incomplete snap from its first missing stage in durable small batches"
                  >
                    {isAnalyzing ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                    )}
                    <span>
                      {isAnalyzing
                        ? 'Auditing...'
                        : latestJob?.status === 'RUNNING'
                        ? 'Resume Audit'
                        : 'Complete Audit'}
                    </span>
                  </button>

                  {(failedSnaps > 0 ||
                    inconsistentSnaps > 0 ||
                    latestJob?.status === 'COMPLETED_WITH_ERRORS') && (
                    <button
                      onClick={() => handleRetryFailed(g.gameId)}
                      disabled={isAnalyzing}
                      className="px-2.5 py-1.5 bg-rose-950/80 hover:bg-rose-900 text-rose-200 rounded text-xs flex items-center gap-1 transition border border-rose-700 disabled:opacity-50"
                      title="Retry failed or inconsistent snaps from their first missing pipeline stage"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-rose-400" />
                      <span>
                        Retry Failed (
                        {Math.max(
                          failedSnaps + inconsistentSnaps,
                          latestJob?.failedSnapIds?.length || 0
                        )}
                        )
                      </span>
                    </button>
                  )}

                  <button
                    onClick={() => handleRecompute(g.gameId)}
                    className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-xs flex items-center gap-1 transition"
                    title="Recalculate tendencies"
                  >
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{tr("Tendencies")}</span>
                  </button>
                </div>

                <button
                  onClick={() => onOpenFilmRoom(g.gameId)}
                  className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded text-xs font-bold flex items-center gap-1.5 transition shadow"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{tr("Enter Film Room")}</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* DELETE GAME CONFIRMATION */}
      {deleteTargetGame && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-game-title" className="w-full max-w-md space-y-3 rounded-lg border border-rose-800 bg-slate-900 p-5 font-mono text-xs shadow-2xl">
            <h3 id="delete-game-title" className="flex items-center gap-2 text-sm font-bold text-white">
              <Trash2 className="h-4 w-4 text-rose-400" />
              Apagar o Film Room vs {deleteTargetGame.opponent}?
            </h3>
            <p className="text-slate-300">
              Isso apaga {deleteTargetGame.totalClips} clipe(s) e {deleteTargetGame.totalSnaps} jogada(s), com as marcações, os T=0, as análises e os arquivos de vídeo enviados.
            </p>
            <p className="font-bold text-rose-300">Não dá para desfazer.</p>
            {deleteError && <div role="alert" className="rounded border border-rose-700 bg-rose-950/60 px-2.5 py-1.5 text-rose-200">{deleteError}</div>}
            <div className="flex justify-end gap-2 border-t border-slate-800 pt-3">
              <button
                type="button"
                autoFocus
                onClick={() => setDeleteTargetGame(null)}
                disabled={deletingGame}
                className="rounded bg-slate-800 px-3 py-1.5 text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => { void handleDeleteGame(); }}
                disabled={deletingGame}
                className="flex items-center gap-1.5 rounded border border-rose-600 bg-rose-700 px-3 py-1.5 font-bold text-white hover:bg-rose-600 disabled:opacity-60"
              >
                {deletingGame ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                {deletingGame ? 'Apagando...' : 'Apagar definitivamente'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CREATE GAME & UPLOAD MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-lg max-w-xl w-full p-5 space-y-4 font-mono text-xs shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-cyan-400" />
                {tr("Create New Game & Upload Video Clips")}
              </h3>
              <button onClick={() => setShowCreateModal(false)} className="text-slate-400 hover:text-white">✕</button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">{tr("Opponent Name:")}</label>
                <input
                  type="text"
                  value={newOpponent}
                  onChange={(e) => setNewOpponent(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  placeholder="e.g. Florida State, Georgia, Alabama..."
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-slate-400 mb-1">{tr("Season:")}</label>
                  <input
                    type="text"
                    value={newSeason}
                    onChange={(e) => setNewSeason(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{tr("Location:")}</label>
                  <select
                    value={newLocation}
                    onChange={(e) => setNewLocation(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                  >
                    <option value="Home">{tr("Home")}</option>
                    <option value="Away">{tr("Away")}</option>
                    <option value="Neutral">{tr("Neutral")}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">{tr("Scout Unit Focus:")}</label>
                <select
                  value={newUnit}
                  onChange={(e) => setNewUnit(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                >
                  <option value="DEFENSE">{tr("Opponent Defense (Self-Offense Game Plan)")}</option>
                  <option value="OFFENSE">{tr("Opponent Offense (Self-Defense Game Plan)")}</option>
                  <option value="SPECIAL_TEAMS">{tr("Special Teams Scout")}</option>
                </select>
              </div>

              {/* VIDEO CLIP ATTACHMENT ZONE */}
              <div>
                <label className="block text-slate-400 mb-1 font-bold text-white">
                  {tr("Attach Video Clips (Optional - or upload inside Film Room):")}
                </label>

                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-700 hover:border-cyan-500 rounded-lg p-4 text-center cursor-pointer bg-slate-950/60 hover:bg-slate-900 transition flex flex-col items-center justify-center gap-1.5"
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="video/*,.mp4,.mov,.webm,.m4v"
                    onChange={handleFileSelect}
                    className="hidden"
                  />
                  <UploadCloud className="w-6 h-6 text-cyan-400 animate-pulse" />
                  <span className="text-xs text-white font-bold">
                    {tr("Click to select MP4/MOV video files from your computer")}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {tr("Supports multiple video clips at once (All-22 cuts, endzone angles)")}
                  </span>
                </div>

                {/* Staged file list */}
                {stagedFiles.length > 0 && (
                  <div className="mt-2 space-y-1.5 max-h-32 overflow-y-auto bg-slate-950 p-2 rounded border border-slate-800">
                    <div className="flex justify-between items-center text-[10px] text-slate-400 border-b border-slate-800 pb-1">
                      <span>{stagedFiles.length} video file(s) selected:</span>
                      <button onClick={() => setStagedFiles([])} className="text-rose-400 hover:underline">{tr("Clear")}</button>
                    </div>
                    {stagedFiles.map((file, idx) => (
                      <div key={idx} className="flex justify-between items-center text-[11px] text-slate-300">
                        <span className="truncate pr-2">{file.name}</span>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {(file.size / (1024 * 1024)).toFixed(1)} MB
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-slate-400 mb-1">{tr("Game Notes:")}</label>
                <textarea
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="e.g. Full game sideline and endzone copy. Check 3rd down tendencies."
                  rows={2}
                  className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                onClick={() => setShowCreateModal(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded"
              >
                {tr("Cancel")}
              </button>
              <button
                onClick={handleCreateGame}
                disabled={creatingGame || !newOpponent.trim()}
                className="px-4 py-1.5 bg-cyan-600 hover:bg-cyan-500 text-white rounded font-bold disabled:opacity-50 flex items-center gap-1.5"
              >
                {creatingGame ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{tr("Creating Game...")}</span>
                  </>
                ) : (
                  <span>{tr("Create Game & Configure Upload")}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED UPLOAD MODAL FOR AN EXISTING GAME */}
      {uploadTargetGame && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-lg max-w-3xl w-full max-h-[92vh] flex flex-col p-5 gap-4 font-mono text-xs shadow-2xl">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2 shrink-0">
              <h3 className="font-bold text-white text-sm flex items-center gap-2">
                <UploadCloud className="w-4 h-4 text-cyan-400" />
                Upload Clips to {uploadTargetGame.opponent} ({uploadTargetGame.season})
              </h3>
              <button
                onClick={() => {
                  setStagedFilesForUpload([]);
                  setUploadTargetGame(null);
                }}
                className="text-slate-400 hover:text-white"
              >
                ✕
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <VideoUploadZone
              gameId={uploadTargetGame.gameId}
              opponent={uploadTargetGame.opponent}
              initialFiles={stagedFilesForUpload}
              autoStart={false}
              onUploadSuccess={(_createdSnaps) => {
                setStagedFilesForUpload([]);
                setUploadTargetGame(null);
                loadGames();
                onOpenFilmRoom(uploadTargetGame.gameId);
              }}
              title={`Add Video Clips to vs ${uploadTargetGame.opponent}`}
              description="Drop MP4 or MOV files. Each clip is uploaded directly to Google Cloud Storage via resumable PUT."
            />
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-800 shrink-0">
              <button
                onClick={() => {
                  setStagedFilesForUpload([]);
                  setUploadTargetGame(null);
                }}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded"
              >
                {tr("Close")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
