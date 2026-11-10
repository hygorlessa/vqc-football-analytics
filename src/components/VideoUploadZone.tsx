import React, { useState, useEffect, useRef } from 'react';
import {
  UploadCloud,
  FileVideo,
  X,
  CheckCircle2,
  AlertCircle,
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  Shield,
  Info,
  Server,
  Cloud,
  ExternalLink,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { api } from '../api/client';
import { SnapMaster, ClipRecord, FilmIngestContext } from '../../server/types/football';
import { buildOptionalCoachFilmIngestContext, JerseyColorSchema } from '../../server/analytics/filmIngestContext';
import { StorageConfigStatus } from '../../server/services/cloudStorageService';
import { applyPreUploadToAll } from './videoUploadBulk';
import {
  DirectResumableUploader,
  UploadProgressState,
  UploadPhase
} from '../services/resumableUploader';

interface Props {
  gameId: string;
  opponent?: string;
  onUploadSuccess: (createdSnaps: SnapMaster[]) => void;
  title?: string;
  description?: string;
  initialFiles?: File[];
  autoStart?: boolean;
}

interface FileUploadTask {
  id: string;
  file: File;
  uploader?: DirectResumableUploader;
  state: UploadProgressState;
  snap?: SnapMaster;
  clip?: ClipRecord;
  preUpload: {
    cameraAngle: FilmIngestContext['cameraAngle'] | '';
    offenseJerseyColor: FilmIngestContext['offenseJerseyColor'] | '';
    defenseJerseyColor: FilmIngestContext['defenseJerseyColor'] | '';
  };
}

const CAMERA_ANGLE_OPTIONS: ReadonlyArray<readonly [string, string]> = [
  ['ALL-22', 'All-22 / Coaches film (22 jogadores, se visíveis)'],
  ['ENDZONE', 'Endzone (atrás de uma das endzones)'],
  ['DRONE', 'Drone (visão aérea)'],
  ['TV', 'Transmissão / Broadcast'],
  ['WIDE', 'Wide / lateral aberta'],
  ['SIDELINE', 'Sideline / press box'],
  ['HANDHELD', 'Câmera móvel / arquibancada'],
  ['OTHER', 'Outro / ângulos mistos'],
  ['UNKNOWN', 'Desconhecido'],
];

export const VideoUploadZone: React.FC<Props> = ({
  gameId,
  opponent,
  onUploadSuccess,
  title = 'Direct Resumable Cloud Storage Video Upload',
  description = 'Upload American Football film (MP4, MOV, WebM) directly to Google Cloud Storage for AI quality control',
  initialFiles,
  autoStart = false
}) => {
  const [dragActive, setDragActive] = useState<boolean>(false);
  const [tasks, setTasks] = useState<FileUploadTask[]>([]);
  const [storageStatus, setStorageStatus] = useState<StorageConfigStatus | null>(null);
  const [showConfigModal, setShowConfigModal] = useState<boolean>(false);
  const [isUploadingAll, setIsUploadingAll] = useState<boolean>(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initialFilesProcessedRef = useRef<boolean>(false);

  const applyToAll = (field: keyof FileUploadTask['preUpload'], value: string) =>
    setTasks(list => applyPreUploadToAll(list, field, value));

  useEffect(() => {
    loadStorageStatus();
  }, []);

  useEffect(() => {
    if (
      initialFiles &&
      initialFiles.length > 0 &&
      !initialFilesProcessedRef.current &&
      gameId
    ) {
      initialFilesProcessedRef.current = true;
      const createdTasks = addFiles(initialFiles);
      // Allow the coach to review optional metadata before starting uploads.
    }
  }, [initialFiles, autoStart, gameId]);

  const loadStorageStatus = async () => {
    try {
      const status = await api.getStorageStatus();
      setStorageStatus(status);
    } catch (err) {
      console.warn('Could not load storage status:', err);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFiles(Array.from(e.dataTransfer.files));
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files.length > 0) {
      addFiles(Array.from(e.target.files));
    }
  };

  const addFiles = (newFiles: File[]): FileUploadTask[] => {
    const validMimes = ['video/mp4', 'video/quicktime', 'video/webm', 'video/x-m4v', 'video/avi', 'video/x-matroska'];
    const validExts = ['.mp4', '.mov', '.webm', '.m4v', '.avi', '.mkv'];

    const validVideoFiles: File[] = [];
    const invalidFiles: string[] = [];

    newFiles.forEach((f) => {
      const ext = f.name.substring(f.name.lastIndexOf('.')).toLowerCase();
      if ((f.type && validMimes.includes(f.type)) || validExts.includes(ext)) {
        validVideoFiles.push(f);
      } else {
        invalidFiles.push(f.name);
      }
    });

    if (invalidFiles.length > 0) {
      setGlobalError(`Unsupported video format for: ${invalidFiles.join(', ')}. Acceptable: MP4, MOV, WebM.`);
    } else {
      setGlobalError(null);
    }

    if (validVideoFiles.length === 0) return [];

    const newTasks: FileUploadTask[] = validVideoFiles.map((file) => {
      const id = `task-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      return {
        id,
        file,
        preUpload: {cameraAngle:'',offenseJerseyColor:'',defenseJerseyColor:''},
        state: {
          filename: file.name,
          originalFilename: file.name,
          sizeBytes: file.size,
          uploadedBytes: 0,
          percent: 0,
          speedMbps: 0,
          phase: 'READY',
          statusText: 'Ready to upload',
          canPause: false,
          canResume: false,
          canRetry: false
        }
      };
    });

    setTasks((prev) => [...prev, ...newTasks]);
    return newTasks;
  };

  const removeTask = (taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (task?.uploader) {
      task.uploader.cancel();
    }
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  };

  const startUploadForTask = async (task: FileUploadTask) => {
    const ctx=task.preUpload;
    // Camera angle and jersey colors are independent, OPTIONAL coach hints.
    // Empty means no filmIngestContext at all, never an upload/AI hold.
    let filmIngestContext: FilmIngestContext | undefined;
    try {
      filmIngestContext = buildOptionalCoachFilmIngestContext(ctx);
    } catch {
      setGlobalError('Contexto de filmagem inválido. Verifique o ângulo e as cores escolhidas.');
      return;
    }
    if (!gameId) {
      setGlobalError('No active game selected. Please select or create a game folder first.');
      return;
    }

    const uploader = new DirectResumableUploader(
      task.file,
      gameId,
      {
        onProgress: (state: UploadProgressState) => {
          setTasks((prev) =>
            prev.map((t) => (t.id === task.id ? { ...t, state } : t))
          );
        },
        onSuccess: (clip: ClipRecord, snap?: SnapMaster) => {
          setTasks((prev) =>
            prev.map((t) =>
              t.id === task.id
                ? {
                    ...t,
                    clip,
                    snap,
                    state: {
                      ...t.state,
                      phase: 'READY_FOR_ANALYSIS',
                      statusText: 'Ready for analysis'
                    }
                  }
                : t
            )
          );

          if (snap) {
            onUploadSuccess([snap]);
          }
        },
        onError: (err: string, state: UploadProgressState) => {
          console.error(`Task ${task.id} failed:`, err);
        }
      },
      { opponent, filmIngestContext }
    );

    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, uploader } : t))
    );

    await uploader.start();
  };

  const runTasksSequentially = async (targetTasks: FileUploadTask[]) => {
    if (targetTasks.length === 0) return;
    setIsUploadingAll(true);
    setGlobalError(null);

    for (const task of targetTasks) {
      try {
        await startUploadForTask(task);
      } catch (err: any) {
        console.error('Task execution error:', err);
      }
    }

    setIsUploadingAll(false);
  };

  const handleUploadAll = async () => {
    const pendingTasks = tasks.filter(
      (t) => t.state.phase === 'READY' || t.state.phase === 'FAILED'
    );
    await runTasksSequentially(pendingTasks);
  };

  const handlePause = (task: FileUploadTask) => {
    task.uploader?.pause();
  };

  const handleResume = (task: FileUploadTask) => {
    task.uploader?.resume();
  };

  const handleRetry = (task: FileUploadTask) => {
    if (task.uploader) {
      void task.uploader.retry();
    } else {
      void startUploadForTask(task);
    }
  };

  // ASCII Progress Bar generator
  const renderAsciiBar = (percent: number) => {
    const totalChars = 16;
    const filledChars = Math.round((percent / 100) * totalChars);
    const emptyChars = totalChars - filledChars;
    return '█'.repeat(filledChars) + '░'.repeat(emptyChars);
  };

  const formatSize = (bytes: number): string => {
    if (bytes >= 1024 * 1024 * 1024) {
      return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getPhaseBadge = (phase: UploadPhase, state: UploadProgressState) => {
    switch (phase) {
      case 'READY':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-slate-800 text-slate-300 border border-slate-700">
            Ready to upload
          </span>
        );
      case 'INITIATING':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-amber-950 text-amber-300 border border-amber-800 animate-pulse">
            Authorizing session...
          </span>
        );
      case 'UPLOADING':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-cyan-950 text-cyan-300 border border-cyan-800">
            Uploading {state.percent}%
            {state.currentChunkIndex && state.totalChunks
              ? ` (Chunk ${state.currentChunkIndex}/${state.totalChunks})`
              : ''}
          </span>
        );
      case 'PAUSED':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-amber-950 text-amber-300 border border-amber-800">
            Paused ({state.percent}%)
          </span>
        );
      case 'UPLOAD_COMPLETE':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-blue-950 text-blue-300 border border-blue-800">
            Upload complete
          </span>
        );
      case 'PREPARING_AI':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-purple-950 text-purple-300 border border-purple-800 animate-pulse">
            Processing Media (ffmpeg)
          </span>
        );
      case 'READY_FOR_ANALYSIS':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-emerald-950 text-emerald-300 border border-emerald-800 flex items-center gap-1 font-bold">
            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
            MEDIA_READY
          </span>
        );
      case 'REQUIRES_ASYNC_WORKER':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-amber-950 text-amber-300 border border-amber-800 flex items-center gap-1 font-bold">
            <AlertCircle className="w-3 h-3 text-amber-400" />
            REQUIRES_ASYNC_WORKER
          </span>
        );
      case 'FAILED':
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-rose-950 text-rose-300 border border-rose-800 flex items-center gap-1">
            <AlertCircle className="w-3 h-3 text-rose-400" />
            {state.statusText || 'MEDIA_PROCESSING_FAILED'}
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded text-[10px] bg-slate-800 text-slate-400">
            Selecting...
          </span>
        );
    }
  };

  return (
    <div className="space-y-3 font-mono text-xs">
      {/* Storage Architecture Banner & Diagnostics */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 p-2.5 rounded-lg border bg-slate-900/90 text-xs">
        <div className="flex items-center gap-2">
          {storageStatus?.isConfigured ? (
            <div className="p-1 rounded bg-emerald-950 border border-emerald-800 text-emerald-400">
              <Cloud className="w-4 h-4" />
            </div>
          ) : (
            <div className="p-1 rounded bg-amber-950 border border-amber-800 text-amber-400">
              <Server className="w-4 h-4" />
            </div>
          )}

          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-white uppercase text-[11px]">Storage Mode:</span>
              {storageStatus?.isConfigured ? (
                <span className="text-emerald-400 font-bold text-[11px] flex items-center gap-1">
                  ● {storageStatus.storageMode === 'LOCAL_DEVELOPMENT' ? 'LOCAL DISK (development only)' : `DIRECT GOOGLE CLOUD STORAGE (${storageStatus.bucketName})`}
                </span>
              ) : (
                <span className="text-amber-400 font-bold text-[11px]">
                  GOOGLE CLOUD STORAGE (Verifying Bucket Configuration...)
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-400">
              {storageStatus?.isConfigured
                ? storageStatus.storageMode === 'LOCAL_DEVELOPMENT'
                  ? 'Videos are stored on this computer only. Google Cloud (Vertex) analysis is not available in this mode.'
                  : 'Videos stream directly to GCS via resumable PUT. Node body is bypassed.'
                : 'Ensure GCS_BUCKET environment variable is set on your Cloud Run service.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowConfigModal(true)}
          className="text-[11px] px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-400 border border-slate-700 flex items-center gap-1 shrink-0"
        >
          <Info className="w-3.5 h-3.5" />
          <span>GCS Setup Guide</span>
        </button>
      </div>

      {/* Drop Zone Box */}
      <div
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-lg ${tasks.length > 0 ? 'p-3' : 'p-6'} text-center cursor-pointer transition flex flex-col items-center justify-center gap-2 ${
          dragActive
            ? 'border-cyan-400 bg-cyan-950/40 text-cyan-200 shadow-[0_0_20px_rgba(6,182,212,0.25)]'
            : 'border-slate-700 hover:border-cyan-500/80 bg-slate-950/60 hover:bg-slate-900/60 text-slate-300'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,.mp4,.mov,.webm,.m4v,.avi,.mkv"
          onChange={handleChange}
          className="hidden"
        />

        <div className="p-3 rounded-full bg-cyan-950 border border-cyan-800 text-cyan-400">
          <UploadCloud className="w-6 h-6 animate-pulse" />
        </div>

        <div>
          <span className="font-bold text-white text-sm block">{title}</span>
          <span className="text-[11px] text-slate-400 block mt-0.5">{description}</span>
        </div>

        <div className={`${tasks.length > 0 ? 'hidden' : 'flex'} flex-wrap items-center justify-center gap-2 text-[10px] text-cyan-400 mt-1`}>
          <span className="bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-800">
            Accepts: MP4, MOV, WebM
          </span>
          <span className="bg-slate-900 px-2 py-0.5 rounded border border-slate-800 text-slate-400">
            Supports individual snap clips up to 300 MB / 180s synchronous envelope
          </span>
          <span className="bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800 text-emerald-300">
            Resumable Direct Upload
          </span>
        </div>
      </div>

      {globalError && (
        <div className="p-2.5 rounded bg-rose-950/90 border border-rose-800 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{globalError}</span>
        </div>
      )}

      {/* Task List / Live Upload Monitor */}
      {tasks.length > 0 && (
        <div className="space-y-2 bg-slate-900/90 border border-slate-800 rounded-lg p-3">
          <div className="flex justify-between items-center text-[11px] text-slate-400 border-b border-slate-800 pb-2">
            <span className="font-bold text-white uppercase flex items-center gap-2">
              <FileVideo className="w-4 h-4 text-cyan-400" />
              Video Upload Queue ({tasks.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setTasks([])}
                className="text-slate-500 hover:text-rose-400 transition text-[10px]"
              >
                Clear All
              </button>
            </div>
          </div>

          {tasks.length > 1 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 border border-cyan-900 rounded bg-slate-950 p-2 text-[11px]">
              <label className="text-slate-300">Aplicar a todos: ângulo
                <select aria-label="Ângulo para todos os clipes" value="" disabled={isUploadingAll}
                  onChange={e=>applyToAll('cameraAngle',e.target.value)}
                  className="block w-full rounded border border-slate-700 bg-slate-900 p-1.5 text-white">
                  <option value="">Escolher…</option>
                  {CAMERA_ANGLE_OPTIONS.map(([v,label])=><option key={v} value={v}>{label}</option>)}
                </select>
              </label>
              {(['offenseJerseyColor','defenseJerseyColor'] as const).map(field=>(
                <label key={field} className="text-slate-300">{field==='offenseJerseyColor'?'Aplicar a todos: uniforme do ataque':'Aplicar a todos: uniforme da defesa'}
                  <select aria-label={field==='offenseJerseyColor'?'Ataque para todos os clipes':'Defesa para todos os clipes'} value="" disabled={isUploadingAll}
                    onChange={e=>applyToAll(field,e.target.value)}
                    className="block w-full rounded border border-slate-700 bg-slate-900 p-1.5 text-white">
                    <option value="">Escolher…</option>
                    {JerseyColorSchema.options.map(color=><option key={color} value={color}>{color}</option>)}
                  </select>
                </label>
              ))}
              <p className="col-span-full text-[10px] text-slate-500">Vale para os clipes que ainda não começaram a subir; você pode ajustar um clipe depois.</p>
            </div>
          )}

          <div className="space-y-2 pr-1">
            {tasks.map((task) => {
              const { state } = task;
              const isUploading = state.phase === 'UPLOADING';
              const preUploadLocked = state.phase !== 'READY' && state.phase !== 'FAILED';
              const isPaused = state.phase === 'PAUSED';
              const isFailed = state.phase === 'FAILED';
              const isComplete = state.phase === 'READY_FOR_ANALYSIS';

              return (
                <div
                  key={task.id}
                  className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2 text-xs transition hover:border-slate-700"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <FileVideo className="w-4 h-4 shrink-0 text-cyan-400" />
                        <span className="font-bold text-slate-100 truncate">{task.file.name}</span>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          ({formatSize(task.file.size)})
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono">
                          {task.file.type || 'video/mp4'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {getPhaseBadge(state.phase, state)}

                      {/* Pause / Resume / Retry / Cancel Controls */}
                      {state.canPause && (
                        <button
                          type="button"
                          onClick={() => handlePause(task)}
                          title="Pause Upload"
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-400"
                        >
                          <Pause className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {state.canResume && (
                        <button
                          type="button"
                          onClick={() => handleResume(task)}
                          title="Resume Upload"
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-400"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {state.canRetry && (
                        <button
                          type="button"
                          onClick={() => handleRetry(task)}
                          title="Retry Upload"
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-400"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {!isComplete && (
                        <button
                          type="button"
                          onClick={() => removeTask(task.id)}
                          title="Remove from queue"
                          className="p-1 rounded text-slate-500 hover:text-rose-400"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {(['READY','FAILED'].includes(state.phase)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 border border-cyan-950 rounded bg-slate-950 p-2 text-[11px]">
                      <label className="text-slate-300">Ângulo da filmagem (opcional)
                        <select aria-label={`Ângulo para ${task.file.name}`} value={task.preUpload.cameraAngle}
                          onChange={e=>setTasks(list=>list.map(t=>t.id===task.id?{...t,preUpload:{...t.preUpload,cameraAngle:e.target.value as FilmIngestContext['cameraAngle']}}:t))}
                          disabled={isUploadingAll || Boolean(task.uploader)} className="block w-full rounded border border-slate-700 bg-slate-900 p-1.5 text-white">
                          <option value="">Não informar (análise normal)</option>
                          {CAMERA_ANGLE_OPTIONS.map(([v,label])=><option key={v} value={v}>{label}</option>)}
                        </select>
                      </label>
                      {(['offenseJerseyColor','defenseJerseyColor'] as const).map(field=>(
                        <label key={field} className="text-slate-300">{field==='offenseJerseyColor'?'Uniforme do ataque':'Uniforme da defesa'}
                          <select aria-label={`${field==='offenseJerseyColor'?'Ataque':'Defesa'} ${task.file.name}`}
                            value={task.preUpload[field]} disabled={isUploadingAll || Boolean(task.uploader)}
                            onChange={e=>setTasks(list=>list.map(t=>t.id===task.id?{...t,preUpload:{...t.preUpload,[field]:e.target.value}}:t))}
                            className="block w-full rounded border border-slate-700 bg-slate-900 p-1.5 text-white">
                            <option value="">Não informado</option>
                            {JerseyColorSchema.options.map(color=><option key={color} value={color}>{color}</option>)}
                          </select>
                        </label>
                      ))}
                      <p className="col-span-full text-[10px] text-slate-500">
                        Metadados opcionais por clipe. Ajuda a IA a avaliar o que a câmera pode mostrar; ela deve conferir os jogadores nos frames. Sem preencher, o upload e a análise continuam.
                      </p>
                    </div>
                  )}
                  {preUploadLocked && task.clip?.filmIngestContext && (
                    <p className="text-[10px] text-cyan-300">Contexto: {task.clip.filmIngestContext.cameraAngle} • Ataque {task.clip.filmIngestContext.offenseJerseyColor} • Defesa {task.clip.filmIngestContext.defenseJerseyColor}</p>
                  )}

                  {/* Live Progress Bar as requested: Uploading Wide - Clip 027.mp4 ████████░░░░ 64% 128 MB / 200 MB */}
                  {(isUploading || isPaused || state.phase === 'UPLOAD_COMPLETE' || state.phase === 'PREPARING_AI') && (
                    <div className="space-y-1 bg-slate-900/80 p-2 rounded border border-slate-800">
                      <div className="flex justify-between items-center text-[11px] text-cyan-300 font-mono">
                        <span className="truncate">
                          Uploading {task.file.name}
                        </span>
                        <span className="font-bold shrink-0">{state.percent}%</span>
                      </div>

                      {/* ASCII Bar & Visual Bar */}
                      <div className="flex items-center gap-2">
                        <span className="text-cyan-400 text-xs font-mono select-none">
                          {renderAsciiBar(state.percent)}
                        </span>
                        <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                          <div
                            className="bg-gradient-to-r from-cyan-500 to-emerald-400 h-1.5 transition-all duration-300"
                            style={{ width: `${state.percent}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex justify-between items-center text-[10px] text-slate-400 pt-0.5">
                        <span>
                          {formatSize(state.uploadedBytes)} / {formatSize(state.sizeBytes)}
                        </span>
                        {state.speedMbps > 0 && (
                          <span className="text-cyan-400">
                            {state.speedMbps} MB/s
                          </span>
                        )}
                        <span>{state.statusText}</span>
                      </div>
                    </div>
                  )}

                  {/* Error display with actionable guidance */}
                  {state.errorMessage && (
                    <div className="p-2 rounded bg-rose-950/70 border border-rose-800 text-[11px] text-rose-300 flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400 mt-0.5" />
                      <div className="flex-1">
                        <span>{state.errorMessage}</span>
                        {state.canResume && (
                          <button
                            type="button"
                            onClick={() => handleResume(task)}
                            className="ml-2 text-cyan-300 underline font-bold hover:text-cyan-200"
                          >
                            Click to resume upload
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Ready for analysis feedback */}
                  {isComplete && (
                    <div className="p-2 rounded bg-emerald-950/60 border border-emerald-800/80 text-[11px] text-emerald-300 flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Cloud Storage verified & AI ready: Snap <strong>{task.snap?.snapId || task.clip?.clipId}</strong></span>
                      </div>
                      <span className="text-[10px] text-emerald-400 font-mono font-bold">
                        AI Model Status: ACTIVE
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Action Footer */}
          <div className="pt-2 border-t border-slate-800 flex flex-col sm:flex-row justify-between items-center gap-2">
            <span className="text-[11px] text-slate-400">
              Total Queue: {tasks.length} clips • {formatSize(tasks.reduce((acc, t) => acc + t.file.size, 0))}
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleUploadAll}
                disabled={isUploadingAll || tasks.length === 0}
                className="px-4 py-2 bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white rounded font-bold text-xs flex items-center gap-1.5 shadow transition disabled:opacity-50"
              >
                {isUploadingAll ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>Uploading Direct to Cloud Storage...</span>
                  </>
                ) : (
                  <>
                    <UploadCloud className="w-4 h-4" />
                    <span>Upload & Register Film with AI</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GCS CONFIGURATION MODAL */}
      {showConfigModal && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-xl max-w-xl w-full p-6 space-y-4 font-mono text-xs shadow-2xl">
            <div className="flex justify-between items-center border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Cloud className="w-5 h-5 text-cyan-400" />
                <h3 className="font-bold text-white text-sm">
                  Google Cloud Storage Configuration Guide
                </h3>
              </div>
              <button
                onClick={() => setShowConfigModal(false)}
                className="text-slate-400 hover:text-white p-1"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 text-slate-300">
              <p className="text-slate-300 text-xs">
                VQC American Football analysis uses <strong>Direct Resumable Cloud Storage Uploads</strong>. Large film binaries stream directly from the coach's browser to your private Cloud Storage bucket without traveling through the application server body.
              </p>

              <div className="p-3 rounded bg-slate-950 border border-slate-800 space-y-1.5">
                <div className="text-[11px] font-bold text-cyan-400 uppercase">Configuration Status:</div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Current Bucket:</span>
                  <code className="text-white bg-slate-800 px-1.5 py-0.5 rounded text-[11px]">
                    {storageStatus?.bucketName || 'vqc-film-analise-de-videos-vqc'}
                  </code>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">Storage Mode:</span>
                  <span className={storageStatus?.isConfigured ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
                    {storageStatus?.storageMode || 'GOOGLE_CLOUD_STORAGE'}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="font-bold text-white text-xs uppercase">Step-by-Step Setup:</div>
                <ol className="list-decimal list-inside space-y-2 text-[11px] text-slate-300">
                  <li className="leading-relaxed">
                    <strong>Create a private Cloud Storage bucket:</strong>
                    <div className="bg-slate-950 p-2 rounded border border-slate-800 text-cyan-300 mt-1 font-mono text-[10px]">
                      gcloud storage buckets create gs://vqc-film-analise-de-videos-vqc --location=us-central1 --uniform-bucket-level-access
                    </div>
                  </li>
                  <li className="leading-relaxed">
                    <strong>Set the Environment Variable on Cloud Run:</strong>
                    <div className="text-slate-400 mt-0.5">
                      Configure <code className="text-cyan-300">GCS_BUCKET="vqc-film-analise-de-videos-vqc"</code> on your Cloud Run service environment.
                    </div>
                  </li>
                  <li className="leading-relaxed">
                    <strong>Grant Cloud Run Service Account Permissions:</strong>
                    <div className="text-slate-400 mt-0.5">
                      Grant <code className="text-cyan-300">roles/storage.objectAdmin</code> and <code className="text-cyan-300">roles/iam.serviceAccountTokenCreator</code> to the Cloud Run runtime service account.
                    </div>
                  </li>
                  <li className="leading-relaxed">
                    <strong>Apply CORS Configuration for Browser Resumable Uploads:</strong>
                    <div className="text-slate-400 mt-0.5 mb-1">
                      Execute using the included <code className="text-white">cors.json</code>:
                    </div>
                    <div className="bg-slate-950 p-2 rounded border border-slate-800 text-cyan-300 font-mono text-[10px]">
                      gcloud storage buckets update gs://vqc-football-film --cors-file=cors.json
                    </div>
                  </li>
                </ol>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowConfigModal(false)}
                className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded font-bold text-xs"
              >
                Close Guide
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
