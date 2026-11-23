import React, { useRef, useState, useEffect, useCallback } from 'react';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Scissors,
  PlusCircle,
  RefreshCw,
  Image as ImageIcon,
  AlertTriangle,
  ShieldAlert,
  FileWarning,
  WifiOff,
  Clock,
  Database,
  CheckCircle2,
  Film,
  ZoomIn,
  ZoomOut,
  RotateCcw as ResetView
} from 'lucide-react';
import { SnapMaster } from '../../server/types/football';
import { isPristinePlaceholder } from '../../shared/placeholderSnap';
import { useFilmPlayerShortcuts, type FilmPlayerShortcutActions } from './useFilmPlayerShortcuts';
import {DEFAULT_VIDEO_VIEW,moveVideoPan,setVideoZoom,type VideoViewport} from '../utils/videoPanZoom';
import { decideVideoStartupRecovery, VIDEO_STARTUP_TIMEOUT_MS } from '../utils/mediaPlaybackRecovery';
import { versionedEvidenceFrameUrl, timelineToPlayerSeconds, playerToTimelineSeconds } from '../utils/snapMomentPlaybackIsolation';
import {
  api,
  buildAuthenticatedMediaUrl,
  MediaPlaybackStatus,
  SnapMediaUrlsResponse
} from '../api/client';

export interface MediaStateDescriptor {
  status: MediaPlaybackStatus;
  badgeText: string;
  title: string;
  description: string;
  recoveryHint: string;
  tone: 'emerald' | 'amber' | 'rose' | 'cyan' | 'slate';
  allowReloadUrl: boolean;
  allowSwitchToSubclip: boolean;
  allowRetryFfmpeg: boolean;
}

export function describeMediaPlaybackState(
  status: MediaPlaybackStatus,
  details?: {
    errorCode?: string;
    errorMessage?: string;
    clipFile?: string;
    mimeType?: string;
    videoCodec?: string;
    hasSnapClipFallback?: boolean;
  }
): MediaStateDescriptor {
  const clipName = details?.clipFile || 'Clipe não identificado';
  const hasSubclip = Boolean(details?.hasSnapClipFallback);

  switch (status) {
    case 'PLAYABLE':
      return {
        status,
        badgeText: 'VÍDEO DISPONÍVEL E REPRODUZÍVEL',
        title: 'Mídia Verificada para Reprodução',
        description: `O vídeo "${clipName}" foi localizado e validado no Google Cloud Storage.`,
        recoveryHint: 'Utilize os controles abaixo para navegar frame a frame e confirmar o momento exato do snap (T=0).',
        tone: 'emerald',
        allowReloadUrl: true,
        allowSwitchToSubclip: hasSubclip,
        allowRetryFfmpeg: false
      };
    case 'FILE_NOT_FOUND':
      return {
        status,
        badgeText: 'ARQUIVO NÃO ENCONTRADO (404)',
        title: 'Arquivo de Vídeo Ausente no Google Cloud Storage',
        description:
          details?.errorMessage ||
          `O arquivo "${clipName}" ou o registro do clipe referenciado não foi encontrado no bucket privado do GCS.`,
        recoveryHint: hasSubclip
          ? 'O sub-clipe recortado do snap está disponível como alternativa segura.'
          : 'Verifique se o upload do arquivo original foi concluído ou reenvie o clipe do jogo.',
        tone: 'rose',
        allowReloadUrl: true,
        allowSwitchToSubclip: hasSubclip,
        allowRetryFfmpeg: true
      };
    case 'ACCESS_DENIED':
      return {
        status,
        badgeText: 'PERMISSÃO DE ACESSO NEGADA (401/403)',
        title: 'Acesso Negado à Mídia Privada',
        description:
          details?.errorMessage ||
          'Sua sessão atual ou a identidade de serviço não possui permissão de leitura para este vídeo ou o clipe pertence a outro usuário.',
        recoveryHint:
          'Recarregue a sessão autenticada ou verifique as permissões IAM (Storage Object Viewer) do projeto no Google Cloud.',
        tone: 'rose',
        allowReloadUrl: true,
        allowSwitchToSubclip: false,
        allowRetryFfmpeg: false
      };
    case 'SIGNED_URL_UNAVAILABLE_OR_EXPIRED':
      return {
        status,
        badgeText: 'URL ASSINADA INDISPONÍVEL OU EXPIRADA',
        title: 'Sessão de Mídia ou URL Assinada Expirada',
        description:
          details?.errorMessage ||
          'A URL HTTPS assinada de curta duração expirou ou não pôde ser gerada pela credencial atual.',
        recoveryHint:
          'Clique em "Renovar Acesso / Recarregar Mídia" para emitir uma nova URL assinada ou iniciar o streaming autenticado com suporte a HTTP Range.',
        tone: 'amber',
        allowReloadUrl: true,
        allowSwitchToSubclip: hasSubclip,
        allowRetryFfmpeg: false
      };
    case 'UNSUPPORTED_FORMAT':
      return {
        status,
        badgeText: 'FORMATO OU CODEC INCOMPATÍVEL',
        title: 'Formato ou Codec de Vídeo Incompatível com o Navegador',
        description:
          details?.errorMessage ||
          `O arquivo "${clipName}" (${details?.mimeType || 'formato desconhecido'}${
            details?.videoCodec ? ` / codec ${details.videoCodec}` : ''
          }) não pode ser decodificado nativamente pelo elemento HTML5 video.`,
        recoveryHint: hasSubclip
          ? 'Utilize o sub-clipe transcodificado em MP4 (H.264) ou reprocesse a mídia via FFmpeg.'
          : 'Execute "Reprocessar Mídia (FFmpeg)" para gerar um sub-clipe MP4 (H.264) compatível com o navegador.',
        tone: 'amber',
        allowReloadUrl: true,
        allowSwitchToSubclip: hasSubclip,
        allowRetryFfmpeg: true
      };
    case 'CONNECTION_ERROR':
      return {
        status,
        badgeText: 'FALHA DE CONEXÃO',
        title: 'Falha de Conexão com o Servidor de Mídia / GCS',
        description:
          details?.errorMessage ||
          'Não foi possível estabelecer conexão para carregar o stream de vídeo ou consultar o Google Cloud Storage.',
        recoveryHint:
          'Verifique sua conexão de rede e o servidor backend e clique em "Tentar Novamente".',
        tone: 'rose',
        allowReloadUrl: true,
        allowSwitchToSubclip: hasSubclip,
        allowRetryFfmpeg: false
      };
    case 'UNVERIFIED_DB_RECORD':
    default:
      return {
        status: 'UNVERIFIED_DB_RECORD',
        badgeText: 'MÍDIA REGISTRADA NO BANCO, NÃO VERIFICADA',
        title: 'Registro de Mídia Não Verificado',
        description:
          details?.errorMessage ||
          `O snap referencia "${clipName}" no Firestore, mas ainda não há vínculo inequívoco com um clipe verificado no Google Cloud Storage.`,
        recoveryHint:
          'Vincule ou finalize o upload do clipe correspondente dentro deste jogo antes de confirmar o momento do snap.',
        tone: 'slate',
        allowReloadUrl: true,
        allowSwitchToSubclip: hasSubclip,
        allowRetryFfmpeg: Boolean(details?.errorCode !== 'AMBIGUOUS_LEGACY_CLIP')
      };
  }
}

export function canCoachConfirmSnapMoment(params: {
  mediaStatus: MediaPlaybackStatus;
  isVideoPlaybackVerified: boolean;
  hasPlaybackSrc: boolean;
}): boolean {
  return Boolean(
    params.mediaStatus === 'PLAYABLE' &&
      params.hasPlaybackSrc &&
      params.isVideoPlaybackVerified
  );
}

interface Props {
  snap: SnapMaster;
  requestedSeek?: { time: number; nonce: number } | null;
  onTimelineTimeChange?: (time: number) => void;
  onPlaybackChange?: (playing: boolean) => void;
  onSnapUpdated?: (updated: SnapMaster) => void;
  onSnapCreated?: (created: SnapMaster) => void;
  /** The play already exists (same clip, T=0 within 0.5 s): select it instead of creating another. */
  onDuplicateSnap?: (existingSnapId: string) => void;
}

export const FilmPlayer: React.FC<Props> = ({ snap, requestedSeek, onTimelineTimeChange, onPlaybackChange, onSnapUpdated, onSnapCreated, onDuplicateSnap }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef(new Map<number,{x:number;y:number}>());
  const [videoView,setVideoView] = useState<VideoViewport>(DEFAULT_VIDEO_VIEW);
  // Camera view only: NEVER alters playback cursor, original media or evidence.
  const stageSize=()=>({
    width:viewportRef.current?.clientWidth||1,
    height:viewportRef.current?.clientHeight||1
  });
  const zoomAt=(scale:number)=>{
    const size=stageSize();
    setVideoView(prev=>setVideoZoom(prev,scale,size.width,size.height));
  };
  const onZoomPointerDown=(event:React.PointerEvent<HTMLDivElement>)=>{
    if(!isVideoPlaybackVerified)return;
    if(event.pointerType==='mouse'&&event.button!==0)return;
    pointersRef.current.set(event.pointerId,{x:event.clientX,y:event.clientY});
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onZoomPointerMove=(event:React.PointerEvent<HTMLDivElement>)=>{
    const pointers=pointersRef.current,last=pointers.get(event.pointerId);
    if(!last)return;
    const now={x:event.clientX,y:event.clientY};
    if(pointers.size>=2){
      const another=[...pointers.entries()].find(([id])=>id!==event.pointerId)?.[1];
      if(another){
        const oldDistance=Math.hypot(last.x-another.x,last.y-another.y);
        const newDistance=Math.hypot(now.x-another.x,now.y-another.y);
        const rect=event.currentTarget.getBoundingClientRect();
        if(oldDistance>3&&newDistance>3){
          setVideoView(prev=>setVideoZoom(prev,prev.scale*(newDistance/oldDistance),
            rect.width,rect.height,
            (now.x+another.x)/2-rect.left,(now.y+another.y)/2-rect.top));
        }
      }
    }else if(videoView.scale>1){
      const size=stageSize();
      setVideoView(prev=>moveVideoPan(prev,now.x-last.x,now.y-last.y,size.width,size.height));
    }
    pointers.set(event.pointerId,now);
  };
  const releaseZoomPointer=(event:React.PointerEvent<HTMLDivElement>)=>{
    pointersRef.current.delete(event.pointerId);
    if(event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const recoveryAttemptRef = useRef<string>('');
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(snap.snapMomentSeconds ?? 3.0);
  // Keyboard shortcuts (see filmShortcuts.ts): they call the same functions as the buttons. The ref holds the latest ones.
  const timeRef = useRef<number>(currentTime);
  useEffect(() => { timeRef.current = currentTime; }, [currentTime]);
  const shortcutActions = useRef<FilmPlayerShortcutActions>({
    enabled: false, togglePlay() {}, pause() {}, restartPaused() {}, step() {}, seekBy() {}, markT0() {}, confirmT0() {}, canConfirmT0: () => false
  });
  useFilmPlayerShortcuts(shortcutActions);
  const [sourceFps, setSourceFps] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    setSourceFps(null);
    if (snap.clipId) void api.getClip(snap.clipId).then(clip => {
      if (active && clip.fps && Number.isFinite(clip.fps) && clip.fps > 0) setSourceFps(clip.fps);
    }).catch(() => {});
    return () => { active = false; };
  }, [snap.clipId]);
  const frameStepSeconds = sourceFps ? 1 / sourceFps : 1 / 30;
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [activeFrameIndex, setActiveFrameIndex] = useState<number>(3);
  const [playbackSrc, setPlaybackSrc] = useState<string>('');
  const [fallbackSnapClipSrc, setFallbackSnapClipSrc] = useState<string>('');
  const [activeSourceType, setActiveSourceType] = useState<'PRIMARY_CLIP' | 'SNAP_SUBCLIP' | 'NONE'>('NONE');
  const [deliveryMode, setDeliveryMode] = useState<'SIGNED_URL' | 'AUTHENTICATED_STREAM' | 'NONE'>('NONE');
  const [resolvedClipId, setResolvedClipId] = useState<string | null>(snap.clipId || null);
  const [frameUrls, setFrameUrls] = useState<Record<number, string>>({});
  const [mediaStatus, setMediaStatus] = useState<MediaPlaybackStatus>('UNVERIFIED_DB_RECORD');
  const [mediaErrorCode, setMediaErrorCode] = useState<string | undefined>(undefined);
  const [mediaErrorMessage, setMediaErrorMessage] = useState<string | undefined>(undefined);
  const [mediaMimeType, setMediaMimeType] = useState<string | undefined>(undefined);
  const [mediaVideoCodec, setMediaVideoCodec] = useState<string | undefined>(undefined);
  const [loadingMediaUrls, setLoadingMediaUrls] = useState<boolean>(true);
  const [startupDiagnostic, setStartupDiagnostic] = useState<string>('');
  const [isVideoPlaybackVerified, setIsVideoPlaybackVerified] = useState<boolean>(false);
  const [extractingFrames, setExtractingFrames] = useState<boolean>(false);
  const [confirmingRecordedMoment, setConfirmingRecordedMoment] = useState<boolean>(false);
  const [snapMomentActionMessage, setSnapMomentActionMessage] = useState<string | null>(null);
  const [snapMomentActionError, setSnapMomentActionError] = useState<string | null>(null);
  const [retryingMedia, setRetryingMedia] = useState<boolean>(false);
  const [creatingSnap, setCreatingSnap] = useState<boolean>(false);

  const [videoDuration, setVideoDuration] = useState<number>(snap.clipEndSeconds ?? 10.0);
  const duration = Math.max(1, videoDuration);

  const resolveUrls = useCallback(async () => {
    setLoadingMediaUrls(true);
    setStartupDiagnostic('');
    setIsPlaying(false);
    // Only a genuinely different/unplayable media element should revoke visual readiness.
    // Refreshing signed URLs or frame thumbnails alone must not clear READY state.

    try {
      const mediaBundle: SnapMediaUrlsResponse = await api.getSnapMediaUrls(snap.snapId);

      setMediaStatus(mediaBundle.mediaStatus || 'UNVERIFIED_DB_RECORD');
      setMediaErrorCode(mediaBundle.errorCode);
      setMediaErrorMessage(mediaBundle.errorMessage);
      setMediaMimeType(mediaBundle.mimeType);
      setMediaVideoCodec(mediaBundle.videoCodec);
      setDeliveryMode(mediaBundle.deliveryMode || 'NONE');
      setActiveSourceType(mediaBundle.activeSource || 'NONE');
      setResolvedClipId(mediaBundle.clipId ?? snap.clipId ?? null);

      if (mediaBundle.durationSeconds && Number.isFinite(mediaBundle.durationSeconds)) {
        setVideoDuration(mediaBundle.durationSeconds);
      }

      const resolvedSubClip = mediaBundle.snapClipUrl
        ? await buildAuthenticatedMediaUrl(mediaBundle.snapClipUrl)
        : '';
      setFallbackSnapClipSrc(resolvedSubClip);

      if (mediaBundle.mediaStatus === 'PLAYABLE' && mediaBundle.playbackUrl) {
        const resolvedPrimary = await buildAuthenticatedMediaUrl(mediaBundle.playbackUrl);
        if (resolvedPrimary) {
          setPlaybackSrc(previous => {
            if (previous !== resolvedPrimary) setIsVideoPlaybackVerified(false);
            return resolvedPrimary;
          });
        } else if (resolvedSubClip) {
          setPlaybackSrc(previous => {
            if (previous !== resolvedSubClip) setIsVideoPlaybackVerified(false);
            return resolvedSubClip;
          });
          setActiveSourceType('SNAP_SUBCLIP');
        } else {
          setPlaybackSrc('');
          setMediaStatus('SIGNED_URL_UNAVAILABLE_OR_EXPIRED');
          setMediaErrorMessage('A URL de reprodução retornada não pôde ser validada pelo cliente.');
        }
      } else {
        setPlaybackSrc('');
      }

      if (mediaBundle.frameUrls) {
        const resolvedFrames: Record<number, string> = {};
        for (const [k, rawUrl] of Object.entries(mediaBundle.frameUrls)) {
          resolvedFrames[Number(k)] = await buildAuthenticatedMediaUrl(rawUrl);
        }
        setFrameUrls(resolvedFrames);
      } else {
        setFrameUrls({});
      }
    } catch (err: any) {
      setPlaybackSrc('');
      setFallbackSnapClipSrc('');
      const status = err?.httpStatus;
      const body = err?.body;
      if (status === 401 || status === 403 || body?.mediaStatus === 'ACCESS_DENIED') {
        setMediaStatus('ACCESS_DENIED');
        setMediaErrorCode(body?.errorCode || 'MEDIA_ACCESS_DENIED');
        setMediaErrorMessage(
          body?.error || 'Permissão de acesso negada ao consultar as URLs de mídia deste snap.'
        );
      } else if (status === 404 || body?.mediaStatus === 'FILE_NOT_FOUND') {
        setMediaStatus('FILE_NOT_FOUND');
        setMediaErrorCode(body?.errorCode || 'SNAP_NOT_FOUND');
        setMediaErrorMessage(
          body?.error || 'Registro do snap ou arquivo de mídia não encontrado no servidor.'
        );
      } else {
        setMediaStatus('CONNECTION_ERROR');
        setMediaErrorCode(body?.errorCode || 'MEDIA_CONNECTION_ERROR');
        setMediaErrorMessage(
          body?.error || err?.message || 'Falha de conexão ao consultar o serviço de mídia.'
        );
      }
    } finally {
      setLoadingMediaUrls(false);
    }
  }, [snap.snapId, snap.clipId]);

  // Disable scroll only while hovering over an actually decoded video.
  useEffect(()=>{
    const stage=viewportRef.current;
    if(!stage)return;
    const wheel=(event:WheelEvent)=>{
      if(!isVideoPlaybackVerified)return;
      event.preventDefault();
      const rect=stage.getBoundingClientRect();
      const delta=event.deltaY*(event.deltaMode===1?16:1);
      setVideoView(prev=>setVideoZoom(prev,prev.scale*Math.exp(-delta*0.003),
        rect.width,rect.height,event.clientX-rect.left,event.clientY-rect.top));
    };
    stage.addEventListener('wheel',wheel,{passive:false});
    return()=>stage.removeEventListener('wheel',wheel);
  },[isVideoPlaybackVerified,mediaStatus,playbackSrc]);
  useEffect(()=>{
    setVideoView({...DEFAULT_VIDEO_VIEW});
    pointersRef.current.clear();
  },[snap.snapId,activeSourceType]);
  useEffect(() => {
    // Snap switches invalidate the old video element. Audit-only updates do not.
    setPlaybackSrc('');
    setIsVideoPlaybackVerified(false);
    recoveryAttemptRef.current='';
  },[snap.snapId]);

  // Load the source only when clip identity changes. Changing T=0 or the extracted
  // frame window must NEVER trigger a second stream-resolution / playback reset.
  useEffect(() => {
    void resolveUrls();
  }, [snap.snapId, snap.videoUrl, snap.clipId, resolveUrls]);

  useEffect(() => {
    setVideoDuration(snap.clipEndSeconds ?? 10.0);
    setCurrentTime(snap.snapMomentSeconds ?? 3.0);
  }, [snap.snapId]);

  // Readiness means the browser decoded a real frame, not merely that GCS metadata exists.
  const markDecodedFrameReady = () => {
    const element=videoRef.current;
    if(element && element.readyState>=2 && element.videoWidth>0 && element.videoHeight>0) {
      setStartupDiagnostic('');
      setIsVideoPlaybackVerified(true);
    }
  };

  // Real browsers can stall indefinitely without raising onError (e.g. Range requests,
  // moov atom at end of MP4, expired signing or interrupted GCS stream).
  // A bounded watchdog restores a recoverable UI, rather than spinning forever.
  useEffect(()=>{
    if(mediaStatus!=='PLAYABLE'||!playbackSrc||isVideoPlaybackVerified)return;
    const timer=window.setTimeout(()=>{
      const element=videoRef.current;
      const action=decideVideoStartupRecovery({
        readyState:element?.readyState??0,
        videoWidth:element?.videoWidth??0,
        videoHeight:element?.videoHeight??0,
        source:playbackSrc,
        subclipSource:fallbackSnapClipSrc,
        activeSource:activeSourceType
      });
      if(action==='READY'){
        setIsVideoPlaybackVerified(true);
      }else if(action==='SWITCH_TO_SUBCLIP' && recoveryAttemptRef.current!==playbackSrc){
        recoveryAttemptRef.current=playbackSrc;
        setStartupDiagnostic('Clipe original não decodificou; tentando sub-clipe H.264...');
        setActiveSourceType('SNAP_SUBCLIP');
        setPlaybackSrc(fallbackSnapClipSrc);
      }else{
        setStartupDiagnostic('O vídeo não apresentou nenhum frame decodificável em 12 segundos. Verifique sua sessão, conexão/HTTP Range ou use Recarregar Mídia.');
        setMediaErrorCode('VIDEO_START_TIMEOUT');
        setMediaErrorMessage('O navegador não conseguiu obter um frame do stream antes do tempo limite. Mídia presente no Storage não equivale a reprodução pronta.');
        setMediaStatus('CONNECTION_ERROR');
        setPlaybackSrc('');
      }
    },VIDEO_STARTUP_TIMEOUT_MS);
    return ()=>window.clearTimeout(timer);
  },[playbackSrc,mediaStatus,isVideoPlaybackVerified,fallbackSnapClipSrc,activeSourceType]);

  const handleLoadedMetadata = () => {
    if (!videoRef.current) return;
    if (videoRef.current.duration && Number.isFinite(videoRef.current.duration) &&
        activeSourceType!=='SNAP_SUBCLIP') {
      setVideoDuration(videoRef.current.duration);
    }
    // Snap clips begin at clipStartSeconds of the original film, not at film T=0.
    const absoluteTime=snap.snapMomentSeconds??3.0;
    const desiredPlayerTime=timelineToPlayerSeconds(
      absoluteTime,activeSourceType,snap.clipStartSeconds??0
    );
    const targetTime=Math.max(0,Math.min(videoRef.current.duration||10,desiredPlayerTime));
    videoRef.current.currentTime=targetTime;
    setCurrentTime(playerToTimelineSeconds(targetTime,activeSourceType,snap.clipStartSeconds??0));
    markDecodedFrameReady();
  };

  const handleCanPlay = () => {
    markDecodedFrameReady();
  };

  const handleVideoElementError = async () => {
    setIsPlaying(false);
    setIsVideoPlaybackVerified(false);
    setStartupDiagnostic('');

    // Automatic fallback to verified snapClipUrl if primary clip playback failed
    if (
      fallbackSnapClipSrc &&
      playbackSrc !== fallbackSnapClipSrc &&
      activeSourceType !== 'SNAP_SUBCLIP'
    ) {
      setPlaybackSrc(fallbackSnapClipSrc);
      setActiveSourceType('SNAP_SUBCLIP');
      return;
    }

    const mediaErr = videoRef.current?.error;
    const isSignedUrl = playbackSrc.startsWith('https://') || playbackSrc.startsWith('http://');

    // If an authenticated local stream path failed, probe headers with Range: bytes=0-0 to classify exact HTTP status
    if (playbackSrc.startsWith('/api/')) {
      try {
        const probeRes = await fetch(playbackSrc, {
          method: 'GET',
          headers: { Range: 'bytes=0-0' },
          credentials: 'same-origin'
        });
        if (probeRes.status === 401 || probeRes.status === 403) {
          setPlaybackSrc('');
          setMediaStatus('ACCESS_DENIED');
          setMediaErrorMessage('Sessão de streaming expirada ou permissão negada (HTTP 401/403).');
          return;
        }
        if (probeRes.status === 404) {
          setPlaybackSrc('');
          setMediaStatus('FILE_NOT_FOUND');
          setMediaErrorMessage('O arquivo de vídeo não foi encontrado no Google Cloud Storage (HTTP 404).');
          return;
        }
        if (probeRes.status === 415) {
          setPlaybackSrc('');
          setMediaStatus('UNSUPPORTED_FORMAT');
          setMediaErrorMessage('O formato ou codec do vídeo é incompatível com o navegador (HTTP 415).');
          return;
        }
        if (probeRes.status >= 500) {
          setPlaybackSrc('');
          setMediaStatus('CONNECTION_ERROR');
          setMediaErrorMessage(`Falha de comunicação com o Google Cloud Storage (HTTP ${probeRes.status}).`);
          return;
        }
      } catch {
        setPlaybackSrc('');
        setMediaStatus('CONNECTION_ERROR');
        setMediaErrorMessage('Falha de rede durante o carregamento do stream de vídeo.');
        return;
      }
    }

    setPlaybackSrc('');
    if (isSignedUrl && mediaErr?.code !== 3 && mediaErr?.code !== 4) {
      setMediaStatus('SIGNED_URL_UNAVAILABLE_OR_EXPIRED');
      setMediaErrorMessage(
        'A URL assinada do Google Cloud Storage expirou ou foi recusada. Clique em "Renovar Acesso / Recarregar Mídia".'
      );
    } else if (mediaErr?.code === 2) {
      setMediaStatus('CONNECTION_ERROR');
      setMediaErrorMessage('Erro de rede ao transferir os bytes do vídeo.');
    } else if (mediaErr?.code === 3 || mediaErr?.code === 4) {
      setMediaStatus('UNSUPPORTED_FORMAT');
      setMediaErrorMessage(
        'O navegador não conseguiu decodificar este fluxo de vídeo (codec ou container incompatível).'
      );
    } else {
      setMediaStatus('SIGNED_URL_UNAVAILABLE_OR_EXPIRED');
      setMediaErrorMessage('Não foi possível iniciar a reprodução da URL de mídia atual.');
    }
  };

  const handleReloadVideo = async () => {
    // Force HTML5 src reload even if the authenticated route string is unchanged.
    setPlaybackSrc('');
    setIsVideoPlaybackVerified(false);
    setStartupDiagnostic('');
    recoveryAttemptRef.current='';
    await resolveUrls();
  };

  const handleSwitchToSnapSubClip = () => {
    if (!fallbackSnapClipSrc) return;
    setStartupDiagnostic('');
    setIsVideoPlaybackVerified(false);
    setMediaStatus('PLAYABLE');
    setActiveSourceType('SNAP_SUBCLIP');
    setPlaybackSrc(fallbackSnapClipSrc);
  };

  const handleRetryMediaProcessing = async () => {
    try {
      setRetryingMedia(true);
      const res = await api.retrySnapMedia(snap.snapId);
      onSnapUpdated?.(res.snap);
      await resolveUrls();
    } catch (err: any) {
      setMediaErrorMessage(
        err?.body?.error || err?.message || 'Não foi possível reprocessar a mídia via FFmpeg.'
      );
    } finally {
      setRetryingMedia(false);
    }
  };

  const togglePlay = () => {
    if (!videoRef.current || !isVideoPlaybackVerified) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      videoRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  };

  useEffect(() => { onTimelineTimeChange?.(currentTime); }, [currentTime, onTimelineTimeChange]);
  useEffect(() => { onPlaybackChange?.(isPlaying); }, [isPlaying, onPlaybackChange]);
  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    markDecodedFrameReady();
    setCurrentTime(playerToTimelineSeconds(
      videoRef.current.currentTime,activeSourceType,snap.clipStartSeconds??0
    ));
  };

  const seekTo = (seconds: number) => {
    const clamped = Math.max(0, Math.min(duration, seconds));
    if (videoRef.current && isVideoPlaybackVerified) {
      videoRef.current.currentTime=timelineToPlayerSeconds(
        clamped,activeSourceType,snap.clipStartSeconds??0
      );
    }
    timeRef.current = clamped;
    setCurrentTime(clamped);
  };

  const stepFrame = (forward: boolean) => {
    if (!isVideoPlaybackVerified) return;
    seekTo(timeRef.current + (forward ? frameStepSeconds : -frameStepSeconds));
  };

  useEffect(() => {
    if (requestedSeek && isVideoPlaybackVerified) seekTo(requestedSeek.time);
  // The nonce identifies a new click even when the requested time is unchanged.
  }, [requestedSeek?.nonce, isVideoPlaybackVerified, snap.snapId]);

  const changeSpeed = (speed: number) => {
    setPlaybackRate(speed);
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = (seconds % 60).toFixed(3);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(6, '0')}`;
  };

  const allowSnapMomentConfirmation = canCoachConfirmSnapMoment({
    mediaStatus,
    isVideoPlaybackVerified,
    hasPlaybackSrc: Boolean(playbackSrc)
  });


  /** Refresh only derived frame links after ffmpeg re-extraction.
   * The original clip remains mounted, playing and seekable. Only an active
   * H.264 snap sub-clip needs its own source refreshed after its GCS path changes.
   */
  const refreshEvidenceAfterSnapCorrection = async (updated: SnapMaster) => {
    try {
      const bundle=await api.getSnapMediaUrls(updated.snapId);
      const incoming:Record<number,string>={};
      for(const [index,url] of Object.entries(bundle.frameUrls||{})){
        const resolved=await buildAuthenticatedMediaUrl(url);
        incoming[Number(index)]=versionedEvidenceFrameUrl(resolved,updated.evidenceVersion||1);
      }
      setFrameUrls(incoming);
      const subclip=bundle.snapClipUrl?await buildAuthenticatedMediaUrl(bundle.snapClipUrl):'';
      setFallbackSnapClipSrc(subclip);
      if (activeSourceType==='SNAP_SUBCLIP' && subclip && subclip!==playbackSrc){
        setIsVideoPlaybackVerified(false);
        setPlaybackSrc(subclip);
        setStartupDiagnostic('Sub-clipe atualizado após a correção temporal; verificando novos frames.');
      }
    } catch(err:any) {
      // A frame-link refresh must not take down an already playable source.
      setSnapMomentActionError('T=0 salvo, mas a atualização dos links dos frames falhou: '+(err?.message||'tente atualizar a página.'));
    }
  };

  const handleConfirmRecordedMoment = async () => {
    if (!allowSnapMomentConfirmation || confirmingRecordedMoment || extractingFrames) return;
    setSnapMomentActionError(null);
    setSnapMomentActionMessage(null);
    setConfirmingRecordedMoment(true);
    try {
      const result = await api.confirmRecordedSnapMoment(snap.snapId, snap.snapMomentSeconds);
      onSnapUpdated?.(result.snap);
      setSnapMomentActionMessage(result.framesNeedRefresh
        ? 'T=0 original confirmado. Reextraia/verifique os frames antes de executar nova auditoria multimodal.'
        : 'T=0 confirmado; os frames atuais foram preservados.');
    } catch (err: any) {
      setSnapMomentActionError(err?.body?.error || err?.message || 'Não foi possível confirmar o T=0 registrado.');
    } finally {
      setConfirmingRecordedMoment(false);
    }
  };

  const handleMarkSnapMoment = async () => {
    // Only persist a changed T=0 after the coach sees the real video.
    if (!allowSnapMomentConfirmation || confirmingRecordedMoment || extractingFrames) return;

    const newSnapMoment = Number(currentTime.toFixed(2));
    if (Math.abs(newSnapMoment - snap.snapMomentSeconds) <= 0.01) {
      await handleConfirmRecordedMoment();
      return;
    }
    setSnapMomentActionError(null);
    setSnapMomentActionMessage(null);
    const newStart = Math.max(0, Number((newSnapMoment - 3.0).toFixed(2)));
    const newEnd = Math.min(duration, Number((newSnapMoment + 6.0).toFixed(2)));
    try {
      setExtractingFrames(true);
      const res = await api.extractSnapFrames(snap.snapId, {
        clipStartSeconds: newStart,
        snapMomentSeconds: newSnapMoment,
        clipEndSeconds: newEnd
      });
      onSnapUpdated?.(res.snap);
      setSnapMomentActionMessage('Novo T=0 salvo e frames reextraídos. Revise as evidências antes de executar nova auditoria de IA.');
      await refreshEvidenceAfterSnapCorrection(res.snap);
    } catch (err: any) {
      console.error('Failed to re-extract frames at new snap moment:', err);
      const persisted=err?.body?.snap as SnapMaster|undefined;
      if(persisted?.snapId===snap.snapId) {
        onSnapUpdated?.(persisted);
        setSnapMomentActionError('O novo T=0 pode ter sido salvo, mas a extração de frames falhou. A auditoria anterior continua inválida. '+(err?.body?.error||err?.message||'Tente reextrair os frames.'));
      } else {
        setSnapMomentActionError(err?.body?.error || err?.message || 'Não foi possível corrigir o T=0.');
      }
    } finally {
      setExtractingFrames(false);
    }
  };

  const handleCreateNewSnapAtCurrentTime = async () => {
    if (!allowSnapMomentConfirmation) return;
    // The automatic marker of this clip is the play being marked: move its T=0 instead of creating a second snap.
    if (isPristinePlaceholder(snap)) {
      await handleMarkSnapMoment();
      return;
    }
    const newSnapMoment = Number(currentTime.toFixed(2));
    const newStart = Math.max(0, Number((newSnapMoment - 3.0).toFixed(2)));
    const newEnd = Math.min(duration, Number((newSnapMoment + 6.0).toFixed(2)));
    try {
      setCreatingSnap(true);
      const created = await api.createSnap({
        gameId: snap.gameId,
        clipId: resolvedClipId || snap.clipId,
        clipFile: snap.clipFile,
        videoUrl: snap.videoUrl,
        opponent: snap.opponent,
        targetUnit: snap.targetUnit,
        clipStartSeconds: newStart,
        snapMomentSeconds: newSnapMoment,
        clipEndSeconds: newEnd,
        notes: `Marked snap at T=${newSnapMoment}s from ${snap.clipFile}`
      });
      onSnapCreated?.(created);
    } catch (err: any) {
      if (err?.body?.errorCode === 'PLACEHOLDER_SNAP' && typeof err.body.existingSnapId === 'string') {
        onDuplicateSnap?.(err.body.existingSnapId);
        setSnapMomentActionError('Este vídeo ainda tem o marcador automático; abri ele. Use "Marcar T=0" nele para definir a jogada.');
      } else if (err?.body?.errorCode === 'DUPLICATE_SNAP' && typeof err.body.existingSnapId === 'string') {
        // Same play already exists: go to it instead of creating a duplicate.
        onDuplicateSnap?.(err.body.existingSnapId);
        setSnapMomentActionError('Já existe uma jogada neste ponto do vídeo; abri essa. Para mudar o T=0, corrija-o nela.');
      } else {
        console.error('Failed to mark new snap:', err);
      }
    } finally {
      setCreatingSnap(false);
    }
  };

  const handleExtractRealFrames = async () => {
    try {
      setExtractingFrames(true);
      const res = await api.extractSnapFrames(snap.snapId);
      onSnapUpdated?.(res.snap);
    } catch (err) {
      console.error('Failed to extract frames:', err);
    } finally {
      setExtractingFrames(false);
    }
  };

  const preSnapRatio = (Math.max(0, snap.snapMomentSeconds - 1.5) / duration) * 100;
  const snapRatio = (snap.snapMomentSeconds / duration) * 100;
  const resultRatio = (Math.min(duration, snap.snapMomentSeconds + 3.0) / duration) * 100;
  const currentRatio = (currentTime / duration) * 100;

  const hasExtractedFrames = Array.isArray(snap.extractedFrames) && snap.extractedFrames.length > 0;
  const stateDescriptor = describeMediaPlaybackState(mediaStatus, {
    errorCode: mediaErrorCode,
    errorMessage: mediaErrorMessage,
    clipFile: snap.clipFile,
    mimeType: mediaMimeType,
    videoCodec: mediaVideoCodec,
    hasSnapClipFallback: Boolean(fallbackSnapClipSrc && playbackSrc !== fallbackSnapClipSrc)
  });

  const renderStateIcon = (status: MediaPlaybackStatus) => {
    switch (status) {
      case 'PLAYABLE':
        return <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />;
      case 'FILE_NOT_FOUND':
        return <FileWarning className="w-5 h-5 text-rose-400 shrink-0" />;
      case 'ACCESS_DENIED':
        return <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0" />;
      case 'SIGNED_URL_UNAVAILABLE_OR_EXPIRED':
        return <Clock className="w-5 h-5 text-amber-400 shrink-0" />;
      case 'UNSUPPORTED_FORMAT':
        return <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />;
      case 'CONNECTION_ERROR':
        return <WifiOff className="w-5 h-5 text-rose-400 shrink-0" />;
      case 'UNVERIFIED_DB_RECORD':
      default:
        return <Database className="w-5 h-5 text-slate-400 shrink-0" />;
    }
  };

  const pauseVideo = () => {
    if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
    setIsPlaying(false);
  };
  shortcutActions.current = {
    enabled: isVideoPlaybackVerified,
    togglePlay,
    pause: pauseVideo,
    restartPaused: () => { pauseVideo(); seekTo(0); },
    step: stepFrame,
    seekBy: (seconds) => seekTo(timeRef.current + seconds),
    markT0: () => { void handleMarkSnapMoment(); },
    confirmT0: () => { void handleConfirmRecordedMoment(); },
    canConfirmT0: () => snap.segmentationStatus !== 'COACH_CONFIRMED'
  };

  return (
    <div className="flex w-full min-w-0 flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-900 shadow-xl">
      {/* Media Integrity Status Header */}
      <div className="px-3 py-1.5 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Film className="w-3.5 h-3.5 text-cyan-400" />
          <span className="text-slate-200 font-bold truncate max-w-[200px]" title={snap.clipFile}>
            {snap.clipFile}
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
              mediaStatus === 'PLAYABLE' && isVideoPlaybackVerified
                ? 'bg-emerald-950/90 text-emerald-300 border-emerald-700'
                : mediaStatus === 'PLAYABLE'
                ? 'bg-cyan-950/90 text-cyan-300 border-cyan-700'
                : stateDescriptor.tone === 'amber'
                ? 'bg-amber-950/90 text-amber-300 border-amber-700'
                : stateDescriptor.tone === 'rose'
                ? 'bg-rose-950/90 text-rose-300 border-rose-700'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            {loadingMediaUrls
              ? 'VERIFICANDO MÍDIA...'
              : mediaStatus === 'PLAYABLE' && isVideoPlaybackVerified
              ? stateDescriptor.badgeText
              : mediaStatus === 'PLAYABLE'
              ? 'CARREGANDO STREAM DE VÍDEO...'
              : stateDescriptor.badgeText}
          </span>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[10px]">
          {mediaStatus === 'PLAYABLE' && (
            <span className="px-1.5 py-0.5 rounded bg-slate-900 text-slate-400 border border-slate-800">
              {deliveryMode === 'SIGNED_URL' ? 'GCS V4 Signed HTTPS' : 'HTTP Range Stream'} •{' '}
              {activeSourceType === 'SNAP_SUBCLIP' ? 'Sub-clipe H.264' : 'Clipe Original'}
            </span>
          )}
          <span
            className={`px-1.5 py-0.5 rounded border ${
              snap.segmentationStatus === 'COACH_CONFIRMED'
                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800'
                : 'bg-amber-950/60 text-amber-300 border-amber-800'
            }`}
          >
            {snap.segmentationStatus === 'COACH_CONFIRMED'
              ? 'SNAP CONFIRMADO'
              : 'SNAP NÃO CONFIRMADO'}
          </span>
        </div>
      </div>

      {snap.filmIngestContext && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-950 border-b border-slate-800 font-mono text-[10px]">
          <span className="text-cyan-300">Câmera: {snap.filmIngestContext.cameraAngle}</span>
          <span className="text-slate-300">Ataque: {snap.filmIngestContext.offenseJerseyColor}</span>
          <span className="text-slate-300">Defesa: {snap.filmIngestContext.defenseJerseyColor}</span>
          <span className="text-amber-400">Orientação declarada pelo treinador — não verificação automática</span>
        </div>
      )}
      {/* Film Viewport */}
      <div ref={viewportRef}
        data-testid="vqc-zoom-viewport"
        aria-label="Vídeo: scroll ou pinça para zoom; arrastar para deslocar; duplo clique para restaurar"
        onPointerDown={onZoomPointerDown}
        onPointerMove={onZoomPointerMove}
        onPointerUp={releaseZoomPointer}
        onPointerCancel={releaseZoomPointer}
        onLostPointerCapture={event=>pointersRef.current.delete(event.pointerId)}
        onDoubleClick={()=>setVideoView({...DEFAULT_VIDEO_VIEW})}
        style={{touchAction:videoView.scale>1?'none':'pan-y'}}
        className="group relative flex aspect-video w-full min-w-0 items-center justify-center overflow-hidden bg-black">
        {mediaStatus === 'PLAYABLE' && playbackSrc ? (
          <>
            <video
              ref={videoRef}
              key={activeSourceType==='SNAP_SUBCLIP'
                ? `${snap.snapId}-subclip-${snap.evidenceVersion??1}`
                : `${snap.snapId}-primary-${resolvedClipId??''}`}
              src={playbackSrc}
              onTimeUpdate={handleTimeUpdate}
              onLoadedMetadata={handleLoadedMetadata}
              onCanPlay={handleCanPlay}
              onLoadedData={markDecodedFrameReady}
              onSeeked={markDecodedFrameReady}
              onPlaying={markDecodedFrameReady}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => setIsPlaying(false)}
              onError={() => {
                void handleVideoElementError();
              }}
              className="w-full h-full object-contain"
              style={{transform:`translate3d(${videoView.x}px,${videoView.y}px,0) scale(${videoView.scale})`,transformOrigin:'center center'}}
              draggable={false}
              playsInline
              preload="metadata"
            />
            {!isVideoPlaybackVerified && (
              <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center p-4 text-center font-mono text-xs text-slate-300">
                <RefreshCw className="w-5 h-5 text-cyan-400 animate-spin mb-2" />
                <span>Carregando e verificando stream de vídeo real ({snap.clipFile})...</span>
                <span className="mt-2 text-amber-300">Se nenhum frame chegar em 12s, o VQC tenta o sub-clipe H.264 ou exibe diagnóstico de recuperação.</span>
                {startupDiagnostic&&<span role="status" className="mt-2 text-cyan-300">{startupDiagnostic}</span>}
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {fallbackSnapClipSrc && activeSourceType!=='SNAP_SUBCLIP' && (
                    <button type="button" onClick={handleSwitchToSnapSubClip}
                      className="rounded border border-emerald-700 bg-emerald-950 px-3 py-2 text-emerald-200">
                      Usar sub-clipe H.264
                    </button>
                  )}
                  <button type="button" onClick={()=>void handleReloadVideo()}
                    className="rounded border border-cyan-700 bg-cyan-950 px-3 py-2 text-cyan-200">
                    Recarregar mídia
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          <div
            data-testid={`media-diagnostic-${mediaStatus}`}
            className="w-full h-full relative bg-slate-950 flex flex-col items-center justify-center p-5 text-center select-none"
          >
            <div className="relative z-10 max-w-lg w-full bg-slate-900/95 border border-slate-800 rounded-lg p-4 shadow-2xl text-left font-mono">
              <div className="flex items-start gap-3 border-b border-slate-800 pb-3 mb-3">
                {loadingMediaUrls ? (
                  <RefreshCw className="w-5 h-5 text-cyan-400 animate-spin shrink-0 mt-0.5" />
                ) : (
                  renderStateIcon(stateDescriptor.status)
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    DIAGNÓSTICO DE INTEGRIDADE DE MÍDIA • {stateDescriptor.status}
                  </div>
                  <h4 className="text-sm font-bold text-white mt-0.5">
                    {loadingMediaUrls ? 'Verificando disponibilidade do vídeo...' : stateDescriptor.title}
                  </h4>
                </div>
              </div>

              {!loadingMediaUrls && (
                <>
                  <p className="text-xs text-slate-300 leading-relaxed mb-2">
                    {stateDescriptor.description}
                  </p>
                  <p className="text-[11px] text-slate-400 leading-relaxed mb-3 bg-slate-950/80 border border-slate-800/80 rounded p-2">
                    {stateDescriptor.recoveryHint}
                  </p>

                  <div className="grid grid-cols-2 gap-2 text-[10px] text-slate-400 mb-3 bg-slate-950/50 p-2 rounded border border-slate-800/60">
                    <div>
                      <span className="text-slate-500">ARQUIVO:</span>{' '}
                      <span className="text-slate-200">{snap.clipFile}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">CLIP ID:</span>{' '}
                      <span className="text-slate-200">{resolvedClipId || 'NÃO VINCULADO'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">STATUS DB:</span>{' '}
                      <span className="text-slate-200">{snap.mediaProcessingStatus || 'PENDING'}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">CÓDIGO:</span>{' '}
                      <span className="text-amber-300">{mediaErrorCode || stateDescriptor.status}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {stateDescriptor.allowReloadUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleReloadVideo();
                        }}
                        disabled={loadingMediaUrls}
                        className="px-2.5 py-1 rounded bg-cyan-950 hover:bg-cyan-900 text-cyan-300 border border-cyan-800 text-[11px] flex items-center gap-1.5 transition disabled:opacity-50"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Renovar Acesso / Recarregar Mídia</span>
                      </button>
                    )}

                    {stateDescriptor.allowSwitchToSubclip && fallbackSnapClipSrc && (
                      <button
                        type="button"
                        onClick={handleSwitchToSnapSubClip}
                        className="px-2.5 py-1 rounded bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 text-[11px] flex items-center gap-1.5 transition"
                      >
                        <Film className="w-3 h-3" />
                        <span>Usar Sub-clipe do Snap (MP4 H.264)</span>
                      </button>
                    )}

                    {stateDescriptor.allowRetryFfmpeg && (resolvedClipId || snap.clipId) && (
                      <button
                        type="button"
                        onClick={() => {
                          void handleRetryMediaProcessing();
                        }}
                        disabled={retryingMedia}
                        className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-[11px] flex items-center gap-1.5 transition disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${retryingMedia ? 'animate-spin' : ''}`} />
                        <span>
                          {retryingMedia ? 'Reprocessando via FFmpeg...' : 'Reprocessar Mídia (FFmpeg)'}
                        </span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Interactive Timeline with Segment Markers */}
      <div className="min-w-0 space-y-2 border-t border-slate-800 bg-slate-950 p-2 sm:p-3">
        <div
          className={`relative w-full h-8 flex items-center group ${
            isVideoPlaybackVerified ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'
          }`}
          onClick={(e) => {
            if (!isVideoPlaybackVerified) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const clickX = e.clientX - rect.left;
            const ratio = clickX / rect.width;
            seekTo(ratio * duration);
          }}
        >
          <div className="w-full h-2 bg-slate-800 rounded-full relative overflow-hidden">
            <div className="h-full bg-cyan-600 rounded-full" style={{ width: `${currentRatio}%` }} />
          </div>

          <div
            className="absolute top-1 bottom-1 w-1 bg-amber-400 rounded-sm z-10 pointer-events-none"
            style={{ left: `${preSnapRatio}%` }}
            title="Pre-Snap Marker (-1.5s)"
          />

          <div
            className="absolute -top-1 -bottom-1 w-2 bg-emerald-400 rounded shadow-md shadow-emerald-500/50 z-20 pointer-events-none"
            style={{ left: `${snapRatio}%` }}
            title="Snap Moment (T=0)"
          />

          <div
            className="absolute top-1 bottom-1 w-1 bg-purple-400 rounded-sm z-10 pointer-events-none"
            style={{ left: `${resultRatio}%` }}
            title="Breakdown / Result Marker"
          />

          <div
            className="absolute w-3.5 h-3.5 bg-white border-2 border-cyan-500 rounded-full shadow z-30 transform -translate-x-1/2 pointer-events-none"
            style={{ left: `${currentRatio}%` }}
          />
        </div>
      </div>

      {/* Compact transport immediately under film; T=0 edits and evidence are below. */}
      <div data-testid="vqc-playback-dock" aria-label="Controles de reprodução do vídeo" className="min-w-0 border-t border-slate-800 bg-slate-950">
        {/* Player Controls Bar */}
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-2 py-1.5 sm:px-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <button
              onClick={togglePlay}
              disabled={!isVideoPlaybackVerified}
              className="min-h-11 min-w-11 p-2 rounded bg-cyan-600 hover:bg-cyan-500 text-white transition shadow-sm disabled:opacity-40 disabled:cursor-not-allowed"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>

            <button
              onClick={() => stepFrame(false)}
              disabled={!isVideoPlaybackVerified}
              className="min-h-11 min-w-11 p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition disabled:opacity-40 disabled:cursor-not-allowed"
              title="Step Backward 1 Frame"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              onClick={() => stepFrame(true)}
              disabled={!isVideoPlaybackVerified}
              className="min-h-11 min-w-11 p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition disabled:opacity-40 disabled:cursor-not-allowed"
              title="Step Forward 1 Frame"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              onClick={() => seekTo(currentTime - 5)}
              disabled={!isVideoPlaybackVerified}
              className="min-h-11 min-w-11 p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition text-xs font-mono disabled:opacity-40 disabled:cursor-not-allowed"
              title="Skip -5s"
            >
              -5s
            </button>

            <button
              onClick={() => seekTo(snap.snapMomentSeconds)}
              disabled={!isVideoPlaybackVerified}
              className="px-2 py-1 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 hover:bg-emerald-900 transition text-[11px] font-mono flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
              title="Jump to Snap Moment"
            >
              <Bookmark className="w-3 h-3" />
              Snap T=0
            </button>

            <button
              onClick={() => seekTo(currentTime + 5)}
              disabled={!isVideoPlaybackVerified}
              className="min-h-11 min-w-11 p-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition text-xs font-mono disabled:opacity-40 disabled:cursor-not-allowed"
              title="Skip +5s"
            >
              +5s
            </button>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-1 font-mono text-xs">
            <span className="text-slate-500 text-[10px] mr-1">SPEED:</span>
            {[0.25, 0.5, 1.0, 1.5, 2.0].map((rate) => (
              <button
                key={rate}
                onClick={() => changeSpeed(rate)}
                disabled={!isVideoPlaybackVerified}
                className={`px-1.5 py-0.5 rounded text-[11px] transition disabled:opacity-40 ${
                  playbackRate === rate
                    ? 'bg-cyan-500 text-black font-bold'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {rate}x
              </button>
            ))}
            <span aria-label="Tempo do vídeo" className="ml-2 whitespace-nowrap text-slate-300 font-mono text-[11px] tabular-nums">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>
        </div>
      {/* View is independent of video playback and T=0; mobile buttons work without gestures. */}
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-slate-800 bg-slate-950 px-2 py-1.5 sm:px-3 font-mono text-xs">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span aria-live="polite" className="min-w-16 font-semibold text-cyan-300">Zoom {Math.round(videoView.scale*100)}%</span>
          <button type="button" aria-label="Diminuir zoom do vídeo" title="Diminuir zoom"
            disabled={!isVideoPlaybackVerified||videoView.scale<=1} onClick={()=>zoomAt(videoView.scale/1.25)}
            className="flex min-h-11 min-w-11 items-center justify-center rounded border border-slate-700 bg-slate-800 disabled:opacity-40">
            <ZoomOut className="h-4 w-4"/>
          </button>
          <button type="button" aria-label="Aumentar zoom do vídeo" title="Aumentar zoom"
            disabled={!isVideoPlaybackVerified||videoView.scale>=5} onClick={()=>zoomAt(videoView.scale*1.25)}
            className="flex min-h-11 min-w-11 items-center justify-center rounded border border-slate-700 bg-slate-800 disabled:opacity-40">
            <ZoomIn className="h-4 w-4"/>
          </button>
          <button type="button" aria-label="Restaurar zoom e posição do vídeo" title="Zoom 100%"
            disabled={!isVideoPlaybackVerified||videoView.scale===1}
            onClick={()=>setVideoView({...DEFAULT_VIDEO_VIEW})}
            className="flex min-h-11 items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 disabled:opacity-40">
            <ResetView className="h-3.5 w-3.5"/> 100%
          </button>
        </div>
        <span className="max-w-full text-[11px] text-slate-400">Scroll ou pinça: zoom • arraste: mover • duplo clique: reset</span>
      </div>
      </div>

      {/* Coach confirmation, snap editing and evidence remain separate from playback. */}
      <div className="min-w-0 space-y-2 border-t border-slate-800 bg-slate-950 p-2 sm:p-3">
        {/* T=0 already tagged? Allow explicit, independent coach confirmation without media re-extraction. */}
        <div className="flex flex-wrap items-center gap-2 px-1 text-[11px] font-mono">
          {snap.segmentationStatus === 'COACH_CONFIRMED' ? (
            <span role="status" className="flex items-center gap-1.5 rounded border border-emerald-700 bg-emerald-950/60 px-3 py-1.5 text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              T=0 confirmado pelo treinador ({snap.snapMomentSeconds.toFixed(2)}s)
            </span>
          ) : (
            <button type="button" onClick={() => { void handleConfirmRecordedMoment(); }}
              disabled={!allowSnapMomentConfirmation || confirmingRecordedMoment || extractingFrames}
              className="flex items-center gap-1.5 rounded border border-emerald-600 bg-emerald-900 hover:bg-emerald-800 px-3 py-1.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
              title="Confirmar o T=0 já registrado sem criar outro snap nem reextrair frames automaticamente">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {confirmingRecordedMoment ? 'Confirmando T=0...' : <>Confirmar T=0 existente ({snap.snapMomentSeconds.toFixed(2)}s)</>}
            </button>
          )}
          <span className="text-slate-400">Se incorreto, pause no momento exato e use "Corrigir T=0 no cursor".</span>
        </div>
        {snapMomentActionError && <div role="alert" className="rounded border border-rose-700 bg-rose-950/50 px-2.5 py-1.5 text-[11px] text-rose-300">{snapMomentActionError}</div>}
        {snapMomentActionMessage && <div role="status" className="rounded border border-cyan-800 bg-cyan-950/50 px-2.5 py-1.5 text-[11px] text-cyan-200">{snapMomentActionMessage}</div>}

        {/* Timeline Legends & Snap Marking Controls */}
        <div className="flex flex-wrap justify-between items-center gap-2 text-[10px] font-mono text-slate-400 px-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded bg-amber-400 inline-block"></span> Pre-Snap
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded bg-emerald-400 inline-block"></span> Snap ({snap.snapMomentSeconds}s)
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded bg-purple-400 inline-block"></span> Result
            </span>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {(resolvedClipId || snap.clipId || activeSourceType === 'SNAP_SUBCLIP') && (
              <>
                <button
                  onClick={handleMarkSnapMoment}
                  disabled={extractingFrames || confirmingRecordedMoment || !allowSnapMomentConfirmation}
                  className="min-h-10 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 flex items-center gap-1 transition disabled:opacity-40 disabled:cursor-not-allowed"
                  title={
                    allowSnapMomentConfirmation
                      ? 'Corrigir o T=0 do snap existente para a posição do cursor e reextrair os frames; quando o instante não mudou, apenas confirmar'
                      : 'A confirmação do momento do snap requer que o vídeo real esteja carregado e reproduzível'
                  }
                >
                  <Scissors className="w-3 h-3" />
                  <span>Corrigir T=0 no cursor ({currentTime.toFixed(2)}s)</span>
                </button>
                <button
                  onClick={handleCreateNewSnapAtCurrentTime}
                  disabled={creatingSnap || !allowSnapMomentConfirmation}
                  className="min-h-10 px-2 py-1 rounded bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 flex items-center gap-1 transition disabled:opacity-40 disabled:cursor-not-allowed"
                  title={
                    allowSnapMomentConfirmation
                      ? 'Criar novo snap centrado no timestamp atual do playhead'
                      : 'A marcação de novo snap requer reprodução real do vídeo'
                  }
                >
                  <PlusCircle className="w-3 h-3" />
                  <span>+ Mark New Snap Here</span>
                </button>
              </>
            )}

          </div>
        </div>

        {/* High-Density Real Extracted Frame Strip (12 ffmpeg JPEG frames in GCS) */}
        <div className="pt-2 border-t border-slate-900">
          <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-400">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
              <span>HIGH-DENSITY EXTRACTED SNAP FRAMES (ffmpeg → GCS → Vertex AI)</span>
            </span>

            <div className="flex min-w-0 flex-wrap items-center gap-2">
              {snap.clipId && (
                <button
                  onClick={handleExtractRealFrames}
                  disabled={extractingFrames}
                  className="text-[10px] px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 flex items-center gap-1 disabled:opacity-50"
                >
                  <RefreshCw className={`w-2.5 h-2.5 ${extractingFrames ? 'animate-spin' : ''}`} />
                  <span>{extractingFrames ? 'Extracting via ffmpeg...' : 'Re-Extract 12 Frames'}</span>
                </button>
              )}
              <span className="text-cyan-400">
                {hasExtractedFrames
                  ? `${snap.extractedFrames!.length} real JPEG frames`
                  : `${snap.extractedFrameTimestamps.length} timestamps`}
              </span>
            </div>
          </div>

          <div className="flex w-full min-w-0 items-center gap-1.5 overflow-x-auto overscroll-x-contain pb-1 scrollbar-thin">
            {hasExtractedFrames
              ? snap.extractedFrames!.map((frame) => {
                  const isSelected =
                    activeFrameIndex === frame.index ||
                    Math.abs(currentTime - frame.timestampSeconds) < 0.15;
                  const offsetStr =
                    frame.offsetFromSnapSeconds === 0
                      ? 'SNAP'
                      : `${frame.offsetFromSnapSeconds > 0 ? '+' : ''}${frame.offsetFromSnapSeconds}s`;
                  const thumbUrl = frameUrls[frame.index];

                  return (
                    <button
                      key={frame.index}
                      onClick={() => {
                        seekTo(frame.timestampSeconds);
                        setActiveFrameIndex(frame.index);
                      }}
                      className={`shrink-0 flex flex-col items-center p-1 rounded border transition ${
                        isSelected
                          ? 'bg-cyan-950 border-cyan-500 text-cyan-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                      title={`${frame.label} (${frame.phase}) — ${frame.gcsUri}`}
                    >
                      <div className="w-20 h-12 bg-slate-950 rounded overflow-hidden flex items-center justify-center font-mono text-[9px] text-slate-400 border border-slate-800/80">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={frame.label}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <span>#{frame.index + 1}</span>
                        )}
                      </div>
                      <span className="text-[9px] font-mono mt-0.5 font-bold">{offsetStr}</span>
                      <span className="text-[8px] font-mono text-slate-500 truncate max-w-[76px]">
                        {frame.phase}
                      </span>
                    </button>
                  );
                })
              : snap.extractedFrameTimestamps.map((ts, idx) => {
                  const delta = (ts - snap.snapMomentSeconds).toFixed(2);
                  const label =
                    ts === snap.snapMomentSeconds ? 'SNAP' : `${Number(delta) > 0 ? '+' : ''}${delta}s`;
                  const isSelected = Math.abs(currentTime - ts) < 0.2;

                  return (
                    <button
                      key={idx}
                      onClick={() => {
                        seekTo(ts);
                        setActiveFrameIndex(idx);
                      }}
                      className={`shrink-0 flex flex-col items-center p-1 rounded border transition ${
                        isSelected
                          ? 'bg-cyan-950 border-cyan-500 text-cyan-300'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      <div className="w-16 h-10 bg-slate-950 rounded flex items-center justify-center font-mono text-[9px] text-slate-500 border border-slate-800/80">
                        #{idx + 1}
                      </div>
                      <span className="text-[9px] font-mono mt-0.5">{label}</span>
                    </button>
                  );
                })}
          </div>
        </div>
      </div>
    </div>
  );
};
