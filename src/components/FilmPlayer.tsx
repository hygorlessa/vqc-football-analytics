import React, { useRef, useState, useEffect } from 'react';
import {
  Play,
  Pause,
  ChevronLeft,
  ChevronRight,
  Bookmark,
  Scissors,
  PlusCircle,
  RefreshCw,
  Image as ImageIcon
} from 'lucide-react';
import { SnapMaster } from '../../server/types/football';
import { api, buildAuthenticatedMediaUrl } from '../api/client';

interface Props {
  snap: SnapMaster;
  onSnapUpdated?: (updated: SnapMaster) => void;
  onSnapCreated?: (created: SnapMaster) => void;
}

export const FilmPlayer: React.FC<Props> = ({ snap, onSnapUpdated, onSnapCreated }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(snap.snapMomentSeconds ?? 3.0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [activeFrameIndex, setActiveFrameIndex] = useState<number>(3);
  const [playbackSrc, setPlaybackSrc] = useState<string>('');
  const [frameUrls, setFrameUrls] = useState<Record<number, string>>({});
  const [videoLoadError, setVideoLoadError] = useState<boolean>(false);
  const [extractingFrames, setExtractingFrames] = useState<boolean>(false);
  const [creatingSnap, setCreatingSnap] = useState<boolean>(false);

  const [videoDuration, setVideoDuration] = useState<number>(snap.clipEndSeconds ?? 10.0);
  const duration = Math.max(1, videoDuration);

  useEffect(() => {
    let cancelled = false;
    setVideoDuration(snap.clipEndSeconds ?? 10.0);
    setVideoLoadError(false);

    async function resolveUrls() {
      try {
        const mediaBundle = await api.getSnapMediaUrls(snap.snapId);
        if (cancelled) return;

        if (mediaBundle.playbackUrl) {
          const resolvedVideo = await buildAuthenticatedMediaUrl(mediaBundle.playbackUrl);
          if (!cancelled) setPlaybackSrc(resolvedVideo);
        } else {
          if (!cancelled) setPlaybackSrc('');
        }

        if (mediaBundle.frameUrls) {
          const resolvedFrames: Record<number, string> = {};
          for (const [k, rawUrl] of Object.entries(mediaBundle.frameUrls)) {
            resolvedFrames[Number(k)] = await buildAuthenticatedMediaUrl(rawUrl);
          }
          if (!cancelled) setFrameUrls(resolvedFrames);
          return;
        }
      } catch {
        // Fallback if /media-urls is unavailable
      }

      // P1-10: Use V4 signed GCS URL only; never fall back to downloading full video stream into a browser Blob
      const signedVideoCandidate =
        snap.videoUrl && (snap.videoUrl.startsWith('https://') || snap.videoUrl.startsWith('http://'))
          ? snap.videoUrl
          : '';
      if (!cancelled) {
        setPlaybackSrc(signedVideoCandidate);
      }

      if (Array.isArray(snap.extractedFrames) && snap.extractedFrames.length > 0) {
        const urls: Record<number, string> = {};
        for (const f of snap.extractedFrames) {
          const base = f.signedUrl || `/api/snaps/${snap.snapId}/frames/${f.index}`;
          urls[f.index] = await buildAuthenticatedMediaUrl(base);
        }
        if (!cancelled) setFrameUrls(urls);
      } else {
        if (!cancelled) setFrameUrls({});
      }
    }

    void resolveUrls();

    if (videoRef.current) {
      videoRef.current.currentTime = snap.snapMomentSeconds;
      setCurrentTime(snap.snapMomentSeconds);
    }

    return () => {
      cancelled = true;
    };
  }, [
    snap.snapId,
    snap.clipEndSeconds,
    snap.videoUrl,
    snap.clipId,
    snap.snapMomentSeconds,
    snap.extractedFrames
  ]);

  const handleLoadedMetadata = () => {
    if (videoRef.current && videoRef.current.duration && Number.isFinite(videoRef.current.duration)) {
      setVideoDuration(videoRef.current.duration);
    }
  };

  const togglePlay = () => {
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  const handleTimeUpdate = () => {
    if (!videoRef.current) return;
    setCurrentTime(videoRef.current.currentTime);
  };

  const seekTo = (seconds: number) => {
    const clamped = Math.max(0, Math.min(duration, seconds));
    if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
    setCurrentTime(clamped);
  };

  const stepFrame = (forward: boolean) => {
    const delta = forward ? 0.04 : -0.04;
    seekTo(currentTime + delta);
  };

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

  const handleMarkSnapMoment = async () => {
    const newSnapMoment = Number(currentTime.toFixed(2));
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
    } catch (err) {
      console.error('Failed to re-extract frames at new snap moment:', err);
    } finally {
      setExtractingFrames(false);
    }
  };

  const handleCreateNewSnapAtCurrentTime = async () => {
    const newSnapMoment = Number(currentTime.toFixed(2));
    const newStart = Math.max(0, Number((newSnapMoment - 3.0).toFixed(2)));
    const newEnd = Math.min(duration, Number((newSnapMoment + 6.0).toFixed(2)));
    try {
      setCreatingSnap(true);
      const created = await api.createSnap({
        gameId: snap.gameId,
        clipId: snap.clipId,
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
    } catch (err) {
      console.error('Failed to mark new snap:', err);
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

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-lg overflow-hidden flex flex-col shadow-xl">
      {/* Film Viewport */}
      <div className="relative aspect-video bg-black flex items-center justify-center overflow-hidden group">
        {playbackSrc && !videoLoadError ? (
          <video
            ref={videoRef}
            src={playbackSrc}
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={handleLoadedMetadata}
            onEnded={() => setIsPlaying(false)}
            onError={() => setVideoLoadError(true)}
            className="w-full h-full object-contain"
            playsInline
          />
        ) : (
          <div className="w-full h-full relative bg-gradient-to-b from-slate-950 via-[#0A192F] to-slate-950 flex flex-col items-center justify-center p-6 text-center select-none">
            <div className="relative z-10 max-w-md w-full bg-slate-900/90 border border-slate-700/80 rounded-lg p-4 shadow-2xl backdrop-blur-sm">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-3">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-cyan-400"></span>
                  <span className="font-mono text-xs font-bold text-slate-200 uppercase">
                    {snap.clipFile}
                  </span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800">
                  {snap.filmAngle}
                </span>
              </div>

              <div className="space-y-2 text-left font-mono text-xs">
                <div className="flex justify-between items-center text-slate-300">
                  <span className="text-slate-500">OFFENSE:</span>
                  <span className="text-cyan-300 font-bold">
                    {snap.offensivePersonnel} • {snap.formation}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-300">
                  <span className="text-slate-500">DEFENSE:</span>
                  <span className="text-emerald-300 font-bold">
                    {snap.defensivePersonnel} • {snap.front}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-300">
                  <span className="text-slate-500">ROTATION / SHELL:</span>
                  <span className="text-amber-300 font-semibold">
                    {snap.shellPre} → {snap.rotation}
                  </span>
                </div>
                <div className="flex justify-between items-center text-slate-300">
                  <span className="text-slate-500">COVERAGE CALL:</span>
                  <span className="text-purple-300 font-bold">{snap.coverage}</span>
                </div>
              </div>

              <div className="mt-3 pt-2 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
                <span>
                  Snap Moment: <strong className="text-white">{snap.snapMomentSeconds}s</strong>
                </span>
                <span className="text-emerald-400 font-mono">T = {currentTime.toFixed(2)}s</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Timeline with Segment Markers */}
      <div className="p-3 bg-slate-950 border-t border-slate-800 space-y-2">
        <div
          className="relative w-full h-8 flex items-center group cursor-pointer"
          onClick={(e) => {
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

        {/* Timeline Legends & Snap Marking Controls */}
        <div className="flex flex-wrap justify-between items-center gap-2 text-[10px] font-mono text-slate-400 px-1">
          <div className="flex items-center gap-3">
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

          <div className="flex items-center gap-2">
            {snap.clipId && (
              <>
                <button
                  onClick={handleMarkSnapMoment}
                  disabled={extractingFrames}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 flex items-center gap-1 transition disabled:opacity-50"
                  title="Set current playhead as Snap Moment (T=0) and re-extract 12 real JPEG frames"
                >
                  <Scissors className="w-3 h-3" />
                  <span>Set Snap @ {currentTime.toFixed(1)}s</span>
                </button>
                <button
                  onClick={handleCreateNewSnapAtCurrentTime}
                  disabled={creatingSnap}
                  className="px-2 py-0.5 rounded bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-800 flex items-center gap-1 transition disabled:opacity-50"
                  title="Create a new unanalyzed snap centered at the current playhead timestamp"
                >
                  <PlusCircle className="w-3 h-3" />
                  <span>+ Mark New Snap Here</span>
                </button>
              </>
            )}
            <span>
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Player Controls Bar */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-900">
          <div className="flex items-center gap-1.5">
            <button
              onClick={togglePlay}
              className="p-2 rounded bg-cyan-600 hover:bg-cyan-500 text-white transition shadow-sm"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>

            <button
              onClick={() => stepFrame(false)}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              title="Step Backward 1 Frame"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              onClick={() => stepFrame(true)}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
              title="Step Forward 1 Frame"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <button
              onClick={() => seekTo(currentTime - 5)}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition text-xs font-mono"
              title="Skip -5s"
            >
              -5s
            </button>

            <button
              onClick={() => seekTo(snap.snapMomentSeconds)}
              className="px-2 py-1 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 hover:bg-emerald-900 transition text-[11px] font-mono flex items-center gap-1"
              title="Jump to Snap Moment"
            >
              <Bookmark className="w-3 h-3" />
              Snap T=0
            </button>

            <button
              onClick={() => seekTo(currentTime + 5)}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition text-xs font-mono"
              title="Skip +5s"
            >
              +5s
            </button>
          </div>

          <div className="flex items-center gap-1 font-mono text-xs">
            <span className="text-slate-500 text-[10px] mr-1">SPEED:</span>
            {[0.25, 0.5, 1.0, 1.5, 2.0].map((rate) => (
              <button
                key={rate}
                onClick={() => changeSpeed(rate)}
                className={`px-1.5 py-0.5 rounded text-[11px] transition ${
                  playbackRate === rate
                    ? 'bg-cyan-500 text-black font-bold'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>
        </div>

        {/* High-Density Real Extracted Frame Strip (12 ffmpeg JPEG frames in GCS) */}
        <div className="pt-2 border-t border-slate-900">
          <div className="text-[10px] font-mono text-slate-400 mb-1.5 flex justify-between items-center">
            <span className="flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
              <span>HIGH-DENSITY EXTRACTED SNAP FRAMES (ffmpeg → GCS → Vertex AI)</span>
            </span>

            <div className="flex items-center gap-2">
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

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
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
