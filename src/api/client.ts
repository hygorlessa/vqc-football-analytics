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
import {
  StorageConfigStatus,
  MediaPlaybackStatus,
  SnapMediaUrlsResponse
} from '../../server/services/cloudStorageService';
import { getCurrentIdToken } from '../auth/firebaseClient';

export type { MediaPlaybackStatus, SnapMediaUrlsResponse };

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
 * Revokes all cached frame object URLs and clears the in-memory media blob cache (called on sign-out).
 */
export function clearMediaBlobCache(): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    for (const objectUrl of mediaBlobUrlCache.values()) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // Ignore revoke errors
      }
    }
  }
  mediaBlobUrlCache.clear();
}

const FORBIDDEN_CREDENTIAL_QUERY_PATTERN =
  /[?&](token|idToken|id_token|access_token|auth|authorization|firebaseToken|apiKey|api_key|private_key|client_secret)=/i;

const AUTHENTICATED_VIDEO_STREAM_ROUTE_PATTERN =
  /^\/api\/(?:clips\/[^/?#]+\/stream|snaps\/[^/?#]+\/subclip\/stream)$/;

const AUTHENTICATED_FRAME_ROUTE_PATTERN =
  /^\/api\/snaps\/[^/?#]+\/frames\/\d+$/;

/**
 * Resolves a media URL for <video> or <img> elements WITHOUT ever putting Firebase ID tokens in URL query strings
 * and WITHOUT buffering full video streams into browser memory via Blob.
 * - Rejects any URL containing credential query parameters (?token=, ?idToken=, etc.).
 * - Returns V4 Signed GCS HTTPS URLs directly.
 * - Returns authenticated backend video stream routes (/api/clips/:id/stream, /api/snaps/:id/subclip/stream)
 *   directly so HTML5 <video> can execute native HTTP Range requests using the HttpOnly SameSite=Strict media session cookie.
 * - Rejects bare filenames or unverified relative paths.
 * - Fetches small JPEG frame thumbnails (/api/snaps/:id/frames/:idx) with Authorization: Bearer header into a cached object URL.
 */
export async function buildAuthenticatedMediaUrl(urlOrPath: string): Promise<string> {
  if (!urlOrPath || typeof urlOrPath !== 'string') return '';
  const trimmed = urlOrPath.trim();
  if (!trimmed) return '';

  // Never allow Firebase ID tokens or secrets in URL query parameters
  if (FORBIDDEN_CREDENTIAL_QUERY_PATTERN.test(trimmed)) {
    console.warn('[buildAuthenticatedMediaUrl] Rejected URL containing credential query parameter.');
    return '';
  }

  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:')
  ) {
    return trimmed;
  }

  // Allow authenticated backend HTTP Range video stream routes directly for <video src="...">
  // (authenticated via HttpOnly SameSite=Strict media session cookie, never buffered into a full-file Blob)
  if (AUTHENTICATED_VIDEO_STREAM_ROUTE_PATTERN.test(trimmed)) {
    return trimmed;
  }

  // Reject bare filenames or unverified non-API paths (e.g. "Wide - Clip 001.mp4")
  if (!AUTHENTICATED_FRAME_ROUTE_PATTERN.test(trimmed)) {
    return '';
  }

  const cached = mediaBlobUrlCache.get(trimmed);
  if (cached) return cached;

  try {
    const headers = await getAuthHeaders();
    const res = await fetch(trimmed, { headers, credentials: 'same-origin' });
    if (!res.ok) {
      throw new Error(`Media fetch failed with HTTP ${res.status}`);
    }
    const blob = await res.blob();
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(blob);
      mediaBlobUrlCache.set(trimmed, objectUrl);
      return objectUrl;
    }
    return trimmed;
  } catch (err) {
    console.warn('[buildAuthenticatedMediaUrl] Failed to resolve authenticated frame blob:', err);
    return trimmed;
  }
}

export async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  const headers = await getAuthHeaders(options?.headers);
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...options,
    headers
  });
  if (!res.ok) {
    const errorText = await res.text();
    const err: any = new Error(`API Error [${res.status}]: ${errorText}`);
    err.httpStatus = res.status;
    try {
      err.body = JSON.parse(errorText);
    } catch {
      err.body = null;
    }
    throw err;
  }
  return res.json();
}

export type MediaSessionLogoutStatus =
  | 'REVOKED'
  | 'COOKIE_CLEARED_ONLY'
  | 'PERSISTENCE_FAILED'
  | 'REMOTE_LOGOUT_FAILED';

export interface MediaSessionLogoutResult {
  remoteRevoked: boolean;
  revocationPersisted: boolean;
  cookieCleared: boolean;
  status: MediaSessionLogoutStatus;
  error?: string;
}

export const api = {
  logoutMediaSession: async (): Promise<MediaSessionLogoutResult> => {
    clearMediaBlobCache();
    let headers = new Headers();
    try {
      headers = await getAuthHeaders();
    } catch {
      // Proceed even if retrieving the Firebase ID token fails (e.g. offline/expired)
      // so the browser still sends the HttpOnly vqc_media_session cookie to /api/auth/logout.
    }
    try {
      const res = await fetch('/api/auth/logout', {
        method: 'POST',
        headers,
        credentials: 'same-origin'
      });
      let body: any = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }

      // Case 1: Explicit persistence failure (HTTP 503 PERSISTENCE_FAILED / REVOCATION_FAILED,
      // or backend reported mediaSessionRevoked without confirming revocationPersisted === true)
      if (
        body?.status === 'PERSISTENCE_FAILED' ||
        body?.status === 'REVOCATION_FAILED' ||
        (body?.mediaSessionRevoked === true && body?.revocationPersisted !== true)
      ) {
        return {
          remoteRevoked: false,
          revocationPersisted: false,
          cookieCleared: Boolean(body?.cookieCleared),
          status: 'PERSISTENCE_FAILED',
          error:
            body?.error ||
            'Media session cookie cleared locally, but persistent server-side revocation failed.'
        };
      }

      // Case 2: Other non-OK HTTP responses
      if (!res.ok) {
        return {
          remoteRevoked: false,
          revocationPersisted: false,
          cookieCleared: Boolean(body?.cookieCleared),
          status: 'REMOTE_LOGOUT_FAILED',
          error: body?.error || `Remote media session logout failed with HTTP ${res.status}`
        };
      }

      // Case 3: Confirmed persistent revocation (both mediaSessionRevoked and revocationPersisted must be true)
      const confirmedPersistedRevocation =
        body?.status === 'REVOKED' &&
        body?.mediaSessionRevoked === true &&
        body?.revocationPersisted === true;

      if (confirmedPersistedRevocation) {
        return {
          remoteRevoked: true,
          revocationPersisted: true,
          cookieCleared: body?.cookieCleared !== false,
          status: 'REVOKED'
        };
      }

      // Case 4: Cookie cleared only (no verifiable session token presented)
      return {
        remoteRevoked: false,
        revocationPersisted: false,
        cookieCleared: body?.cookieCleared !== false,
        status: 'COOKIE_CLEARED_ONLY',
        error:
          body?.reason ||
          'Media session cookie cleared locally, but server-side session revocation was not confirmed.'
      };
    } catch (err: any) {
      return {
        remoteRevoked: false,
        revocationPersisted: false,
        cookieCleared: false,
        status: 'REMOTE_LOGOUT_FAILED',
        error:
          err?.message || 'Network failure while attempting to revoke media session on backend.'
      };
    }
  },
  // VQC v7.3 read-only, authenticated review endpoints
  getMultimodalReview: (snapId: string) =>
    fetchJson<ReturnType<typeof import('../../server/analytics/multimodalReview').buildMultimodalReview>>(
      `/api/snaps/${encodeURIComponent(snapId)}/multimodal-review`),
  getTacticalDossier: (opponent: string, gameId?: string) =>
    fetchJson<ReturnType<typeof import('../../server/analytics/tacticalDossier').buildTacticalDossier>>(
      `/api/agents/tactical-intelligence/scout?${new URLSearchParams({ opponent, ...(gameId ? {gameId} : {}) })}`),
  getCostOverview:(month?:string)=>fetchJson<import('../../server/analytics/costIntelligence').AiCostReport>(
    '/api/cost/overview'+(month?'?'+new URLSearchParams({month}):'')),
  saveCostSettings:(config:import('../../server/analytics/costIntelligence').CostSettingsInput)=>
    fetchJson<import('../../server/analytics/costIntelligence').CostSettingsInput>('/api/cost/settings',{
      method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(config)
    }),
  getFormationBenchmark:(opponent?:string)=>fetchJson<import('../../server/analytics/formationBenchmark').FormationBenchmark>(
    '/api/benchmark/formation'+(opponent?'?'+new URLSearchParams({opponent}):'')),
  getCoachFormationComparison:(snapId:string)=>
    fetchJson<import('../../server/analytics/formationCoachComparison').FormationCoachComparison>(
      `/api/snaps/${encodeURIComponent(snapId)}/coach-formation-comparison`),
  getSingleFrameBenchmarks:(snapId:string)=>fetchJson<import('../../server/analytics/singleFrameBenchmark').SingleFrameBenchmarkRecord[]>(
    `/api/snaps/${encodeURIComponent(snapId)}/single-frame-benchmarks`),
  runSingleFrameBenchmark:(snapId:string,payload:import('../../server/analytics/singleFrameBenchmark').SingleFrameBenchmarkInput)=>
    fetchJson<import('../../server/analytics/singleFrameBenchmark').SingleFrameBenchmarkRecord>(
      `/api/snaps/${encodeURIComponent(snapId)}/single-frame-benchmarks`,
      {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),
  getCoachFormationReferences:(snapId:string)=>
    fetchJson<import('../../server/analytics/coachFormationReference').CoachFormationReference[]>(
      `/api/snaps/${encodeURIComponent(snapId)}/coach-formation-references`),
  createCoachFormationReference:(snapId:string,data:import('../../server/analytics/coachFormationReference').CoachFormationInput)=>
    fetchJson<import('../../server/analytics/coachFormationReference').CoachFormationReference>(
      `/api/snaps/${encodeURIComponent(snapId)}/coach-formation-references`,
      {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),
  getFormationOntologyAnnotations:(snapId:string)=>
    fetchJson<import('../../server/football/formationOntologySubmissionP7G104').StoredFormationOntologyAnnotation[]>(
      `/api/snaps/${encodeURIComponent(snapId)}/formation-ontology-annotations`),
  createFormationOntologyAnnotation:(snapId:string,data:import('../../server/football/formationOntologySubmissionP7G104').FormationOntologySubmission)=>
    fetchJson<import('../../server/football/formationOntologySubmissionP7G104').StoredFormationOntologyAnnotation>(
      `/api/snaps/${encodeURIComponent(snapId)}/formation-ontology-annotations`,
      {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),
  // Games
  getGames: () => fetchJson<GameRecord[]>('/api/games'),
  getGame: (id: string) => fetchJson<GameRecord>(`/api/games/${id}`),
  createGame: (data: import('../../server/schemas/mutationDtoSchemas').CreateGameCoachInput) =>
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
  updateOptionalSnapSituation: (id:string,payload:{
    down:number|null;distance:number|null;expectedSituationRevision:number;
  }) => fetchJson<SnapMaster>(`/api/snaps/${encodeURIComponent(id)}/situation`,{
    method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload)
  }),
  deleteSnap: (id: string) =>
    fetchJson<{ message: string }>(`/api/snaps/${id}`, { method: 'DELETE' }),
  confirmRecordedSnapMoment: (snapId: string, expectedSnapMomentSeconds: number) =>
    fetchJson<{ snap: SnapMaster; alreadyConfirmed: boolean; framesNeedRefresh: boolean }>(
      `/api/snaps/${encodeURIComponent(snapId)}/confirm-snap-moment`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedSnapMomentSeconds }) }
    ),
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
    fetchJson<SnapMediaUrlsResponse>(`/api/snaps/${encodeURIComponent(snapId)}/media-urls`),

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
  runFlagshipSmokeTest: (expectedModel: string) =>
    fetchJson<import('../../server/ai/flagshipInferenceSmoke').FlagshipInferenceSmokeResult>('/api/ai/flagship/smoke-test', {
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({acknowledgeCost:true,expectedModel})
    }),
  getFlagshipModelReadiness: () =>
    fetchJson<import('../../server/ai/modelReadiness').ModelMetadataReadiness>('/api/ai/flagship/readiness'),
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
    filmIngestContext?: import('../../server/types/football').FilmIngestContext;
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
