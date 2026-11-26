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
  Trash2,
  Search
} from 'lucide-react';
import { GameRecord, OpponentRecord, GameAuditJob } from '../../server/types/football';
import { api } from '../api/client';
import {useLocale} from '../i18n/LocaleContext';
import { VideoUploadZone } from '../components/VideoUploadZone';
import { buildCreateGamePayload } from '../utils/gameCreationPayload';
import { filterGames, formatGameDate, sortGames, type GameSortKey } from '../utils/gameList';
import { CoachTip } from '../components/copilot/CoachTip';
import { fill } from '../../shared/i18n';
import { ActionMenu, Badge, Button, Card, EmptyState, PageHeader, ProgressBar, type ActionMenuItem, CardSkeletons } from '../components/ui';

interface Props {
  onOpenFilmRoom: (gameId: string) => void;
}

export const Games: React.FC<Props> = ({ onOpenFilmRoom }) => {
  const {t: tr, locale}=useLocale();
  const [query, setQuery] = useState<string>('');
  const [sortKey, setSortKey] = useState<GameSortKey>('recent');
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
        date: new Date().toLocaleDateString('en-CA'), // the coach's local day as YYYY-MM-DD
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

  const unitLabel = (unit: string) =>
    unit === 'OFFENSE' ? tr('Opponent offense') : unit === 'SPECIAL_TEAMS' ? tr('Special teams') : tr('Opponent defense');

  const gameAttention = (g: GameRecord): number => {
    const job = auditJobsByGameId[g.gameId] || null;
    const audited = g.auditedSnaps ?? g.validatedSnaps;
    const problems = (g.failedSnaps ?? 0) > 0 || (g.inconsistentSnaps ?? 0) > 0 || job?.status === 'COMPLETED_WITH_ERRORS';
    return problems ? 2 : g.totalSnaps > 0 && audited < g.totalSnaps ? 1 : 0;
  };
  const visibleGames = sortGames(filterGames(games, query), sortKey, gameAttention);

  return (
    <div className="min-w-0 flex-1 overflow-y-auto bg-slate-950 text-slate-200">
      <div className="mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-8">
        <CoachTip page="games" />

        <PageHeader
          title={tr('Games & Film')}
          subtitle={tr('Your opponent and self-scout films, with upload and audit progress')}
          actions={
            <Button variant="primary" icon={<FolderPlus className="h-4 w-4" />} onClick={() => setShowCreateModal(true)}>
              {tr('New game')}
            </Button>
          }
        />

        {statusMessage && (
          <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-xl bg-sky-500/10 px-4 py-3 text-sm text-sky-100 ring-1 ring-inset ring-sky-400/25">
            <RefreshCw className={`h-4 w-4 shrink-0 ${analyzingGameId ? 'animate-spin' : ''}`} />
            <span>{statusMessage}</span>
          </div>
        )}

        {loading && games.length === 0 && <CardSkeletons label={tr('Loading games...')} count={4} columns={2} />}

        {!loading && games.length === 0 && (
          <Card>
            <EmptyState mascot="idle"
              icon={<Film className="h-10 w-10" />}
              title={tr('No games yet')}
              hint={tr('Create a game and upload its clips to start.')}
              action={<Button variant="primary" icon={<FolderPlus className="h-4 w-4" />} onClick={() => setShowCreateModal(true)}>{tr('New game')}</Button>}
            />
          </Card>
        )}

        {/* Search and order, once there is more than one game to choose from */}
        {games.length > 1 && (
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-0 flex-1 basis-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={tr('Search games')}
                placeholder={tr('Search by opponent, season, place or notes')}
                className="min-h-11 w-full rounded-xl border border-white/10 bg-slate-950/60 py-2 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/60 sm:min-h-10"
              />
            </div>
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as GameSortKey)}
              aria-label={tr('Sort games')}
              className="min-h-11 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white focus:border-cyan-400/60 sm:min-h-10"
            >
              <option value="recent">{tr('Most recent first')}</option>
              <option value="opponent">{tr('Opponent A to Z')}</option>
              <option value="attention">{tr('Needs attention first')}</option>
            </select>
            <span className="text-sm text-slate-400" aria-live="polite">{fill(tr('{shown} of {total} games'), { shown: visibleGames.length, total: games.length })}</span>
          </div>
        )}

        {!loading && games.length > 0 && visibleGames.length === 0 && (
          <Card>
            <EmptyState
              icon={<Search className="h-10 w-10" />}
              title={tr('No games match your search')}
              hint={tr('Try another word, or clear the search.')}
              action={<Button variant="secondary" onClick={() => setQuery('')}>{tr('Clear search')}</Button>}
            />
          </Card>
        )}

        {/* Games List */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
          {visibleGames.map((g) => {
            const auditedSnaps = g.auditedSnaps ?? g.validatedSnaps;
            const auditPct = g.totalSnaps > 0 ? Math.round((auditedSnaps / g.totalSnaps) * 100) : 0;
            const mappedClips = g.mappedClips ?? g.totalClips;
            const unmappedClips = g.unmappedClips ?? 0;
            const failedSnaps = g.failedSnaps ?? 0;
            const inconsistentSnaps = g.inconsistentSnaps ?? 0;
            const manualOverrideSnaps = g.manualOverrideSnaps ?? 0;
            const latestJob = auditJobsByGameId[g.gameId] || null;
            const isAnalyzing = analyzingGameId === g.gameId;
            const hasProblems = failedSnaps > 0 || inconsistentSnaps > 0 || latestJob?.status === 'COMPLETED_WITH_ERRORS';
            const auditIncomplete = g.totalSnaps > 0 && auditedSnaps < g.totalSnaps;

            const stateBadge = g.fullyVerified
              ? <Badge tone="success">{tr('Fully verified')}</Badge>
              : hasProblems
              ? <Badge tone="danger">{tr('Needs review')}</Badge>
              : g.totalSnaps === 0
              ? <Badge tone="neutral">{tr('No plays yet')}</Badge>
              : auditedSnaps === 0
              ? <Badge tone="neutral">{tr('Not audited yet')}</Badge>
              : <Badge tone="warning">{tr('Audit in progress')}</Badge>;

            const chips: Array<{ key: string; tone: 'neutral' | 'warning' | 'danger' | 'info' | 'accent'; text: string; title?: string }> = [];
            if (g.pendingQCSnaps > 0) chips.push({ key: 'pend', tone: 'warning', text: fill(tr('{n} pending QC'), { n: g.pendingQCSnaps }) });
            if ((g.limitedSnaps ?? 0) > 0) chips.push({ key: 'lim', tone: 'warning', text: fill(tr('{n} limited'), { n: g.limitedSnaps ?? 0 }) });
            if ((g.contestedSnaps ?? 0) > 0) chips.push({ key: 'cont', tone: 'warning', text: fill(tr('{n} contested'), { n: g.contestedSnaps ?? 0 }) });
            if ((g.excludedSnaps ?? 0) > 0) chips.push({ key: 'excl', tone: 'neutral', text: fill(tr('{n} excluded'), { n: g.excludedSnaps ?? 0 }) });
            if (manualOverrideSnaps > 0) chips.push({ key: 'man', tone: 'info', text: fill(tr('{n} manual'), { n: manualOverrideSnaps }), title: tr('Validated by the coach without all 4 AI stages') });
            if (inconsistentSnaps > 0) chips.push({ key: 'inc', tone: 'warning', text: fill(tr('{n} inconsistent'), { n: inconsistentSnaps }) });
            if (failedSnaps > 0) chips.push({ key: 'fail', tone: 'danger', text: fill(tr('{n} failed'), { n: failedSnaps }) });

            const menuItems: ActionMenuItem[] = [
              { key: 'verify', label: tr('Verify audit'), icon: <ShieldCheck className="h-4 w-4 text-emerald-300" />, disabled: isAnalyzing, onClick: () => handleVerifyAudit(g.gameId), title: tr('Checks that every clip is mapped to plays and all 4 stages exist, without re-running AI.') },
              { key: 'recompute', label: tr('Recompute tendencies'), icon: <TrendingUp className="h-4 w-4 text-sky-300" />, onClick: () => handleRecompute(g.gameId) },
              ...(hasProblems
                ? [{ key: 'retry', label: fill(tr('Retry failed ({n})'), { n: Math.max(failedSnaps + inconsistentSnaps, latestJob?.failedSnapIds?.length || 0) }), icon: <RotateCcw className="h-4 w-4 text-amber-300" />, disabled: isAnalyzing, onClick: () => handleRetryFailed(g.gameId), title: tr('Retries failed or inconsistent plays from their first missing stage.') }]
                : []),
              { key: 'delete', label: tr('Delete film room'), icon: <Trash2 className="h-4 w-4" />, tone: 'danger', disabled: isAnalyzing, onClick: () => { setDeleteError(null); setDeleteTargetGame(g); }, title: isAnalyzing ? 'Aguarde a auditoria terminar para apagar' : 'Apagar este Film Room (sem precisar abri-lo)' }
            ];

            return (
              <Card key={g.gameId} className="flex flex-col gap-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-lg font-semibold text-white">vs {g.opponent}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-400">
                      <span className="flex items-center gap-1.5"><Calendar className="h-4 w-4" /> {formatGameDate(g.date, locale) || g.season}</span>
                      <span className="flex items-center gap-1.5"><MapPin className="h-4 w-4" /> {g.location}</span>
                      <span>{unitLabel(g.targetUnit)}</span>
                    </div>
                  </div>
                  <div className="shrink-0">{stateBadge}</div>
                </div>

                {g.notes && <p className="text-sm leading-relaxed text-slate-300">{g.notes}</p>}

                {g.totalSnaps === 0 && g.totalClips === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/15 px-4 py-3 text-sm text-slate-400">{tr('No plays yet. Add clips to start.')}</p>
                ) : (
                <div>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="font-medium text-slate-200">{fill(tr('{a} of {t} plays analyzed'), { a: auditedSnaps, t: g.totalSnaps })}</span>
                    <span className="font-semibold text-white">{auditPct}%</span>
                  </div>
                  <div className="mt-2">
                    <ProgressBar value={auditPct} tone={auditPct === 100 ? 'success' : 'accent'} label={`${g.opponent} ${auditPct}%`} />
                  </div>
                  <p className="mt-2 text-sm text-slate-400">
                    {fill(tr('Fully validated: {v} of {t}'), { v: g.validatedSnaps, t: g.totalSnaps })}
                    {' · '}
                    <span className={unmappedClips > 0 ? 'text-amber-300' : ''}>
                      {fill(tr('Clips mapped: {m} of {c}'), { m: mappedClips, c: g.totalClips || g.totalSnaps })}
                      {unmappedClips > 0 && ` (${fill(tr('{n} unmapped'), { n: unmappedClips })})`}
                    </span>
                  </p>
                </div>
                )}

                {chips.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {chips.map((c) => (
                      <span key={c.key} title={c.title}><Badge tone={c.tone}>{c.text}</Badge></span>
                    ))}
                  </div>
                )}

                {/* Durable GameAuditJobRecord status (P0-2 & P1-7) */}
                {latestJob && (latestJob.status === 'RUNNING' || latestJob.status === 'COMPLETED_WITH_ERRORS' || latestJob.status === 'FAILED') && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm ring-1 ring-inset ${
                      latestJob.status === 'RUNNING' ? 'bg-sky-500/10 text-sky-100 ring-sky-400/25' : 'bg-rose-500/10 text-rose-100 ring-rose-400/25'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium">{latestJob.status === 'RUNNING' ? tr('Audit job running') : tr('Audit finished with errors')}</div>
                      <div className="text-xs opacity-80">
                        {fill(tr('{p} processed · {f} failed'), { p: latestJob.processedSnapIds.length, f: latestJob.failedSnapIds.length })}
                        {latestJob.errors?.[0] && ` · ${latestJob.errors[0].stage}`}
                      </div>
                    </div>
                    {latestJob.status === 'RUNNING' && !isAnalyzing && (
                      <Button variant="secondary" onClick={() => handleCompleteAudit(g.gameId, latestJob.jobId)}>
                        {tr('Resume')}
                      </Button>
                    )}
                  </div>
                )}

                {/* Actions: the next step first, rare ones in the menu */}
                <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
                  <Button variant="secondary" icon={<Play className="h-4 w-4" />} onClick={() => onOpenFilmRoom(g.gameId)}>
                    {tr('Open Film Room')}
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<UploadCloud className="h-4 w-4" />}
                    onClick={() => setUploadTargetGame(g)}
                    title="Upload more video clips to this game"
                  >
                    {tr('Add clips')}
                  </Button>
                  {(auditIncomplete || latestJob?.status === 'RUNNING') && (
                    <Button
                      variant="secondary"
                      disabled={isAnalyzing}
                      icon={isAnalyzing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      onClick={() => handleCompleteAudit(g.gameId, latestJob?.status === 'RUNNING' ? latestJob.jobId : undefined)}
                      title={tr('Runs the missing audit stages with AI in small batches, resuming where it stopped (uses AI).')}
                    >
                      {isAnalyzing ? tr('Auditing…') : latestJob?.status === 'RUNNING' ? tr('Resume audit') : tr('Complete audit')}
                    </Button>
                  )}
                  <div className="ml-auto"><ActionMenu label={tr('More actions')} items={menuItems} /></div>
                </div>
              </Card>
            );
          })}
        </div>

        {/* DELETE GAME CONFIRMATION */}
        {deleteTargetGame && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
            <div role="alertdialog" aria-modal="true" aria-labelledby="delete-game-title" className="w-full max-w-md space-y-4 rounded-2xl border border-rose-500/30 bg-slate-900 p-6 text-sm shadow-2xl">
              <h3 id="delete-game-title" className="flex items-center gap-2 text-base font-semibold text-white">
                <Trash2 className="h-5 w-5 text-rose-400" />
                Apagar o Film Room vs {deleteTargetGame.opponent}?
              </h3>
              <p className="text-slate-300">
                Isso apaga {deleteTargetGame.totalClips} clipe(s) e {deleteTargetGame.totalSnaps} jogada(s), com as marcações, os T=0, as análises e os arquivos de vídeo enviados.
              </p>
              <p className="font-semibold text-rose-300">Não dá para desfazer.</p>
              {deleteError && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-200">{deleteError}</div>}
              <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
                <Button autoFocus variant="secondary" onClick={() => setDeleteTargetGame(null)} disabled={deletingGame}>
                  Cancelar
                </Button>
                <button
                  type="button"
                  onClick={() => { void handleDeleteGame(); }}
                  disabled={deletingGame}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-rose-500 disabled:opacity-60"
                >
                  {deletingGame ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  {deletingGame ? 'Apagando...' : 'Apagar definitivamente'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CREATE GAME & UPLOAD MODAL */}
        {showCreateModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
            <div className="max-h-[90vh] w-full max-w-xl space-y-5 overflow-y-auto rounded-2xl border border-white/10 bg-slate-900 p-6 text-sm shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <h3 className="flex items-center gap-2 text-base font-semibold text-white">
                  <FolderPlus className="h-5 w-5 text-cyan-300" />
                  {tr("Create New Game & Upload Video Clips")}
                </h3>
                <button onClick={() => setShowCreateModal(false)} aria-label={tr('Cancel')} className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-white/5 hover:text-white">
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block font-medium text-slate-300">{tr("Opponent Name:")}</label>
                  <input
                    type="text"
                    value={newOpponent}
                    onChange={(e) => setNewOpponent(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-white placeholder:text-slate-500"
                    placeholder="e.g. Florida State, Georgia, Alabama..."
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-300">{tr("Season:")}</label>
                    <input
                      type="text"
                      value={newSeason}
                      onChange={(e) => setNewSeason(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block font-medium text-slate-300">{tr("Location:")}</label>
                    <select
                      value={newLocation}
                      onChange={(e) => setNewLocation(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-white"
                    >
                      <option value="Home">{tr("Home")}</option>
                      <option value="Away">{tr("Away")}</option>
                      <option value="Neutral">{tr("Neutral")}</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block font-medium text-slate-300">{tr("Scout Unit Focus:")}</label>
                  <select
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value as any)}
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-white"
                  >
                    <option value="DEFENSE">{tr("Opponent Defense (Self-Offense Game Plan)")}</option>
                    <option value="OFFENSE">{tr("Opponent Offense (Self-Defense Game Plan)")}</option>
                    <option value="SPECIAL_TEAMS">{tr("Special Teams Scout")}</option>
                  </select>
                </div>

                {/* VIDEO CLIP ATTACHMENT ZONE */}
                <div>
                  <label className="mb-1.5 block font-medium text-slate-300">
                    {tr("Attach Video Clips (Optional - or upload inside Film Room):")}
                  </label>

                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-white/15 bg-slate-950/60 p-5 text-center transition hover:border-cyan-400 hover:bg-slate-950"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept="video/*,.mp4,.mov,.webm,.m4v"
                      onChange={handleFileSelect}
                      className="hidden"
                    />
                    <UploadCloud className="h-7 w-7 text-cyan-300" />
                    <span className="font-medium text-white">{tr("Click to select MP4/MOV video files from your computer")}</span>
                    <span className="text-xs text-slate-400">{tr("Supports multiple video clips at once (All-22 cuts, endzone angles)")}</span>
                  </div>

                  {stagedFiles.length > 0 && (
                    <div className="mt-3 max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-slate-950 p-3">
                      <div className="flex items-center justify-between border-b border-white/10 pb-1.5 text-xs text-slate-400">
                        <span>{stagedFiles.length} video file(s) selected:</span>
                        <button onClick={() => setStagedFiles([])} className="text-rose-300 hover:underline">{tr("Clear")}</button>
                      </div>
                      {stagedFiles.map((file, idx) => (
                        <div key={idx} className="flex items-center justify-between text-sm text-slate-300">
                          <span className="truncate pr-2">{file.name}</span>
                          <span className="shrink-0 text-xs text-slate-500">{(file.size / (1024 * 1024)).toFixed(1)} MB</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1.5 block font-medium text-slate-300">{tr("Game Notes:")}</label>
                  <textarea
                    value={newNotes}
                    onChange={(e) => setNewNotes(e.target.value)}
                    placeholder="e.g. Full game sideline and endzone copy. Check 3rd down tendencies."
                    rows={2}
                    className="w-full rounded-xl border border-white/15 bg-slate-950 px-3 py-2.5 text-white placeholder:text-slate-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-white/10 pt-4">
                <Button variant="secondary" onClick={() => setShowCreateModal(false)}>{tr("Cancel")}</Button>
                <Button variant="primary" onClick={handleCreateGame} disabled={creatingGame || !newOpponent.trim()}>
                  {creatingGame ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>{tr("Creating Game...")}</span>
                    </>
                  ) : (
                    <span>{tr("Create Game & Configure Upload")}</span>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}

      {/* DEDICATED UPLOAD MODAL FOR AN EXISTING GAME */}
      {uploadTargetGame && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col gap-4 rounded-2xl border border-white/10 bg-slate-900 p-6 text-sm shadow-2xl">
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
    </div>
  );
};
