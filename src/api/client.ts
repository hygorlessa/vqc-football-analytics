import {
  GameRecord,
  OpponentRecord,
  SnapMaster,
  RawObservation,
  TacticalAnalysis,
  QCReview,
  RevisionLogEntry,
  PlayerProfile,
  STSnapRecord,
  TendencyRecord,
  VulnerabilityRecord,
  RuleLibraryEntry,
  EngineConfig,
  ClipRecord,
  ExtractedFrameRecord,
  AuditPipelineStage,
  GameAuditJob,
  GameAuditVerificationSummary,
  SnapStageVerification,
  FormationVerificationRecord
} from '../../server/types/football';
import { StorageConfigStatus } from '../../server/services/cloudStorageService';
import { getCurrentIdToken } from '../auth/firebaseClient';

export async function getAuthHeaders(extraHeaders?: HeadersInit): Promise<Headers> {
  const headers = new Headers(extraHeaders);
  const token = await getCurrentIdToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

const mediaBlobUrlCache = new Map<string, string>();

/**
 * Resolves a media URL for <video> or <img> elements WITHOUT ever putting Firebase ID tokens in URL query strings.
 * - If urlOrPath is a V4 Signed GCS URL (http/https), returns it directly.
 * - P1-10: Never downloads full video streams (/api/clips/.../stream) into browser memory via Blob.
 * - Only fetches small JPEG frame thumbnails (/frames/) with Authorization: Bearer header when needed.
 */
export async function buildAuthenticatedMediaUrl(urlOrPath: string): Promise<string> {
  if (!urlOrPath) return '';
  if (
    urlOrPath.startsWith('http://') ||
    urlOrPath.startsWith('https://') ||
    urlOrPath.startsWith('blob:') ||
    urlOrPath.startsWith('data:')
  ) {
    return urlOrPath;
  }

  // P1-10: Block full-video stream endpoints from being buffered into browser memory as a Blob
  if (urlOrPath.includes('/stream') || urlOrPath.endsWith('.mp4') || urlOrPath.endsWith('.mov')) {
    console.warn(
      '[buildAuthenticatedMediaUrl] Refusing to buffer full video stream into browser Blob memory; use V4 signed GCS URL instead:',
      urlOrPath
    );
    return '';
  }

  const cached = mediaBlobUrlCache.get(urlOrPath);
  if (cached) return cached;

  try {
    const headers = await getAuthHeaders();
    const res = await fetch(urlOrPath, { headers });
    if (!res.ok) {
      throw new Error(`Media fetch failed with HTTP ${res.status}`);
    }
    const blob = await res.blob();
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(blob);
      mediaBlobUrlCache.set(urlOrPath, objectUrl);
      return objectUrl;
    }
    return '';
  } catch (err) {
    console.warn('[buildAuthenticatedMediaUrl] Failed to resolve authenticated media blob:', err);
    return '';
  }
}

export async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers = await getAuthHeaders(options?.headers);
  const res = await fetch(url, {
    ...options,
    headers
  });
  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`API Error [${res.status}]: ${errorText}`);
  }
  return res.json();
}

export const api = {
  // VQC v7.3 read-only, authenticated review endpoints
  getMultimodalReview: (snapId: string) =>
    fetchJson<ReturnType<typeof import('../../server/analytics/multimodalReview').buildMultimodalReview>>(
      `/api/snaps/${encodeURIComponent(snapId)}/multimodal-review`),
  getTacticalDossier: (opponent: string, gameId?: string) =>
    fetchJson<ReturnType<typeof import('../../server/analytics/tacticalDossier').buildTacticalDossier>>(
      `/api/agents/tactical-intelligence/scout?${new URLSearchParams({ opponent, ...(gameId ? {gameId} : {}) })}`),
  // Games
  getGames: () => fetchJson<GameRecord[]>('/api/games'),
  getGame: (id: string) => fetchJson<GameRecord>(`/api/games/${id}`),
  createGame: (data: Partial<GameRecord>) =>
    fetchJson<GameRecord>('/api/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),
  updateGame: (id: string, data: Partial<GameRecord>) =>
    fetchJson<GameRecord>(`/api/games/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),

  // Opponents
  getOpponents: () => fetchJson<OpponentRecord[]>('/api/opponents'),
  createOpponent: (data: Partial<OpponentRecord>) =>
    fetchJson<OpponentRecord>('/api/opponents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),

  // Snaps
  getSnaps: (gameId?: string) =>
    fetchJson<SnapMaster[]>(gameId ? `/api/snaps?gameId=${gameId}` : '/api/snaps'),
  getSnap: (id: string) => fetchJson<SnapMaster>(`/api/snaps/${id}`),
  createSnap: (data: Partial<SnapMaster>) =>
    fetchJson<SnapMaster>('/api/snaps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),
  updateSnap: (id: string, updates: Partial<SnapMaster>, reasonForChange?: string, reviewer?: string) =>
    fetchJson<SnapMaster>(`/api/snaps/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...updates, reasonForChange, reviewer })
    }),
  deleteSnap: (id: string) =>
    fetchJson<{ message: string }>(`/api/snaps/${id}`, { method: 'DELETE' }),
  extractSnapFrames: (
    snapId: string,
    window?: { clipStartSeconds?: number; snapMomentSeconds?: number; clipEndSeconds?: number }
  ) =>
    fetchJson<{ snap: SnapMaster; extractedFrames: ExtractedFrameRecord[] }>(
      `/api/snaps/${snapId}/extract-frames`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(window || {})
      }
    ),
  retrySnapMedia: (snapId: string) =>
    fetchJson<{ snap: SnapMaster; clip?: ClipRecord; extractedFrames: ExtractedFrameRecord[] }>(
      `/api/snaps/${snapId}/retry-media`,
      { method: 'POST' }
    ),
  getSnapMediaUrls: (snapId: string) =>
    fetchJson<{
      snapId: string;
      playbackUrl: string;
      snapClipUrl?: string;
      frameUrls: Record<number, string>;
    }>(`/api/snaps/${snapId}/media-urls`),

  // AI Pipeline
  runFilmTagger: (snapId: string) =>
    fetchJson<{
      snap: SnapMaster;
      observations: RawObservation[];
      limitations: string[];
      rawOutput?: string;
      modelUsed?: string;
      formationVerification?: FormationVerificationRecord;
    }>(`/api/snaps/${snapId}/tag`, { method: 'POST' }),
  runTacticalAnalyst: (snapId: string) =>
    fetchJson<{ snap: SnapMaster; tacticalAnalysis: TacticalAnalysis; modelUsed?: string }>(
      `/api/snaps/${snapId}/analyze`,
      { method: 'POST' }
    ),
  runQCValidator: (snapId: string) =>
    fetchJson<{ snap: SnapMaster; qcReview: QCReview; modelUsed?: string }>(
      `/api/snaps/${snapId}/qc`,
      { method: 'POST' }
    ),
  runFullPipeline: (snapId: string) =>
    fetchJson<{
      snap: SnapMaster;
      observations: RawObservation[];
      tacticalAnalysis: TacticalAnalysis;
      qcReview: QCReview;
      formationVerification?: FormationVerificationRecord;
    }>(`/api/snaps/${snapId}/full-pipeline`, { method: 'POST' }),
  getSnapAuditState: (snapId: string) =>
    fetchJson<SnapStageVerification>(`/api/snaps/${snapId}/audit-state`),
  resumeSnapAudit: (snapId: string) =>
    fetchJson<{
      snap: SnapMaster;
      resumedFromStage: AuditPipelineStage;
      verification: SnapStageVerification;
    }>(`/api/snaps/${snapId}/resume-audit`, { method: 'POST' }),
  getGameAuditStatus: (gameId: string) =>
    fetchJson<{
      summary: GameAuditVerificationSummary;
      reconciledSnapIds: string[];
      unmappedClipsCreated: number;
      latestJob: GameAuditJob | null;
    }>(`/api/games/${gameId}/audit-status`),
  verifyGameAudit: (gameId: string) =>
    fetchJson<{
      job: GameAuditJob;
      summary: GameAuditVerificationSummary;
      hasMore: boolean;
      processedInBatch: string[];
      message: string;
    }>(`/api/games/${gameId}/verify-audit`, { method: 'POST' }),
  completeGameAudit: (gameId: string, params?: { batchSize?: number; jobId?: string }) =>
    fetchJson<{
      job: GameAuditJob;
      summary: GameAuditVerificationSummary;
      hasMore: boolean;
      processedInBatch: string[];
      processedSnapIds: string[];
      message: string;
    }>(`/api/games/${gameId}/complete-audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {})
    }),
  retryFailedGameAudit: (gameId: string, params?: { batchSize?: number; jobId?: string }) =>
    fetchJson<{
      job: GameAuditJob;
      summary: GameAuditVerificationSummary;
      hasMore: boolean;
      processedInBatch: string[];
      processedSnapIds: string[];
      message: string;
    }>(`/api/games/${gameId}/retry-failed`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {})
    }),
  analyzePendingGame: (gameId: string, params?: { batchSize?: number; jobId?: string }) =>
    fetchJson<{
      message: string;
      processedSnapIds: string[];
      job?: GameAuditJob;
      summary?: GameAuditVerificationSummary;
      hasMore?: boolean;
    }>(`/api/games/${gameId}/analyze-pending`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params || {})
    }),
  recomputeTendencies: (gameId: string) =>
    fetchJson<{ message: string; tendencies: TendencyRecord[] }>(
      `/api/games/${gameId}/recompute-tendencies`,
      { method: 'POST' }
    ),

  // Traceability & Lineage
  getObservations: (snapId?: string) =>
    fetchJson<RawObservation[]>(snapId ? `/api/observations?snapId=${snapId}` : '/api/observations'),
  getTacticalAnalyses: (snapId?: string) =>
    fetchJson<TacticalAnalysis[]>(snapId ? `/api/tactical?snapId=${snapId}` : '/api/tactical'),
  getQCReviews: (snapId?: string) =>
    fetchJson<QCReview[]>(snapId ? `/api/qc?snapId=${snapId}` : '/api/qc'),
  getRevisions: (snapId?: string) =>
    fetchJson<RevisionLogEntry[]>(snapId ? `/api/revisions?snapId=${snapId}` : '/api/revisions'),

  // Players
  getPlayers: (team?: string) =>
    fetchJson<PlayerProfile[]>(team ? `/api/players?team=${team}` : '/api/players'),
  updatePlayer: (key: string, data: Partial<PlayerProfile>) =>
    fetchJson<PlayerProfile>(`/api/players/${key}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),

  // Special Teams
  getSTSnaps: () => fetchJson<STSnapRecord[]>('/api/st-snaps'),

  // Analytics & Game Plan
  getTendencies: () => fetchJson<TendencyRecord[]>('/api/tendencies'),
  getVulnerabilities: () => fetchJson<VulnerabilityRecord[]>('/api/vulnerabilities'),
  getGamePlan: (opponent?: string) =>
    fetchJson<any>(opponent ? `/api/game-plan?opponent=${opponent}` : '/api/game-plan'),
  evaluatePatternLab: (data: {
    conditionField: string;
    conditionValue: string;
    outcomeField: string;
    outcomeValue: string;
  }) =>
    fetchJson<any>('/api/pattern-lab/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),

  // Rule Library & Config
  getRuleLibrary: () => fetchJson<RuleLibraryEntry[]>('/api/rule-library'),
  updateRule: (id: string, data: Partial<RuleLibraryEntry>) =>
    fetchJson<RuleLibraryEntry>(`/api/rule-library/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),
  getEngineConfig: () => fetchJson<EngineConfig>('/api/engine-config'),
  updateEngineConfig: (data: Partial<EngineConfig>) =>
    fetchJson<EngineConfig>('/api/engine-config', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),

  // Storage Diagnostics & Status
  getStorageStatus: () => fetchJson<StorageConfigStatus>('/api/storage/status'),

  // Clips & Direct Resumable GCS Uploads
  getClips: (gameId?: string) =>
    fetchJson<ClipRecord[]>(gameId ? `/api/clips?gameId=${gameId}` : '/api/clips'),
  getClip: (clipId: string) => fetchJson<ClipRecord>(`/api/clips/${clipId}`),
  initiateResumableUpload: (params: {
    gameId: string;
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    teamId?: string;
    opponentId?: string;
  }) =>
    fetchJson<{
      clip: ClipRecord;
      uploadUrl: string;
      storageBucket: string;
      storageObjectPath: string;
      gcsUri: string;
    }>('/api/clips/initiate-resumable-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    }),
  finalizeUpload: (clipId: string) =>
    fetchJson<{
      clip: ClipRecord;
      snap?: SnapMaster;
      message: string;
    }>(`/api/clips/${clipId}/finalize-upload`, { method: 'POST' }),
  getClipPlaybackUrl: (clipId: string) =>
    fetchJson<{ playbackUrl: string; clipId: string }>(`/api/clips/${clipId}/playback-url`),
  deleteClip: (clipId: string) =>
    fetchJson<{ message: string }>(`/api/clips/${clipId}`, { method: 'DELETE' }),

  // DB Controls (Opt-in Demo Seed or Clear)
  resetDemoData: () => fetchJson<{ message: string }>('/api/db/reset-demo', { method: 'POST' }),
  clearData: () => fetchJson<{ message: string }>('/api/db/clear', { method: 'POST' })
};
