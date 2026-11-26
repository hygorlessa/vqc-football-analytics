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
  FormationVerificationRecord,
  Team,
  TeamMembership,
  TeamOwnershipTransfer,
  TeamStaffRole,
  TeamPlaybook,
  FormationCounterRule,
  FormationCounterCard,
  ScoutPacket
} from '../../server/types/football';
import type { FormationTemplate, PlayDiagram, PlayInstall } from '../../server/playbooks/playDiagram';
import type { LiveTendencyRow } from '../../server/analytics/liveFormationTendency';
import type {
  FormationTemplateInput,
  PlayDiagramInput,
  PlayInstallInput
} from '../../server/playbooks/playbookSchemas';
import {
  StorageConfigStatus,
  MediaPlaybackStatus,
  SnapMediaUrlsResponse
} from '../../server/services/cloudStorageService';
import { getCurrentIdToken } from '../auth/firebaseClient';
import type { CoachFieldLayoutInput } from '../../server/football/coachFieldLayout';
import type { PlayerProposal } from '../../server/football/playerProposal';
import type { YardNumberReading } from '../../server/football/yardNumberReading';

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
  const contentType = res.headers.get('content-type') ?? '';
  if (!/(?:application\/json|\+json)(?:\s*;|$)/i.test(contentType)) {
    const responseText = (await res.text()).replace(/\s+/g, ' ').trim().slice(0, 180);
    throw new Error(
      `API Error [${res.status}]: expected JSON from ${url}, received ${contentType || 'an unknown content type'}` +
      (responseText ? ` (${responseText})` : '')
    );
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
  getTacticalSchemeBenchmark:(opponent?:string)=>fetchJson<import('../../server/analytics/tacticalSchemeBenchmark').TacticalBenchmarkReport>(
    '/api/benchmark/tactical-schemes'+(opponent?'?'+new URLSearchParams({opponent}):'')),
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
  askCopilot: (question: string, opponent?: string, cvCandidates?: import('../../server/analytics/cvCandidateContract').CvCandidateRecord[], scope?: { gameIds?: string[]; previousQuestion?: string; locale?: string }) =>
    fetchJson<import('../../server/analytics/copilotRequest').CopilotAnswer>('/api/copilot/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        opponent,
        ...(cvCandidates && cvCandidates.length ? { cvCandidates } : {}),
        ...(scope?.gameIds && scope.gameIds.length ? { gameIds: scope.gameIds } : {}),
        ...(scope?.previousQuestion ? { previousQuestion: scope.previousQuestion } : {}),
        ...(scope?.locale ? { locale: scope.locale } : {})
      })
    }),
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
  deleteGame: (id: string) =>
    fetchJson<{ message: string; clips: number; snaps: number }>(`/api/games/${id}`, { method: 'DELETE' }),

  // Team calendar
  getCalendar: () => fetchJson<import('../../server/calendar/calendarGame').CalendarGame[]>('/api/calendar'),
  createCalendarGame: (data: import('../../server/calendar/calendarGame').CreateCalendarGameInput) =>
    fetchJson<import('../../server/calendar/calendarGame').CalendarGame>('/api/calendar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),
  updateCalendarGame: (id: string, data: import('../../server/calendar/calendarGame').UpdateCalendarGameInput) =>
    fetchJson<import('../../server/calendar/calendarGame').CalendarGame>(`/api/calendar/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),
  deleteCalendarGame: (id: string) =>
    fetchJson<{ message: string }>(`/api/calendar/${encodeURIComponent(id)}`, { method: 'DELETE' }),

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
  saveCoachFieldLayout: (id: string, payload: CoachFieldLayoutInput) =>
    fetchJson<SnapMaster>(`/api/snaps/${encodeURIComponent(id)}/field-layout`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),
  proposeFieldPlayers: (id: string, frameIndex: number) =>
    fetchJson<{ frameIndex: number; evidenceVersion: number; result: PlayerProposal }>(
      `/api/snaps/${encodeURIComponent(id)}/field-layout/player-proposal`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frameIndex })
      }),
  readFieldNumbers: (id: string, frameIndex: number, calibration: {
    imagePoints: { x: number; y: number }[]; lineSpacingYards: number; fieldWidthYards: number; rectangleWidthYards?: number; rectangleOffsetYards?: number;
  }) =>
    fetchJson<{ frameIndex: number; evidenceVersion: number; result: YardNumberReading }>(
      `/api/snaps/${encodeURIComponent(id)}/field-layout/number-reading`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frameIndex, calibration })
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
  setOffenseDirection: (snapId: string, direction: 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'UNKNOWN') =>
    fetchJson<{ snap: SnapMaster }>(
      `/api/snaps/${encodeURIComponent(snapId)}/offense-direction`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ direction }) }
    ),
  addShellReview: (snapId: string, review: { label: '1-HIGH' | '2-HIGH' | 'UNKNOWN'; lastFrameSeconds: number; frameSeconds: number; justification: string; evidenceSufficient: boolean }) =>
    fetchJson<{ snap: SnapMaster }>(
      `/api/snaps/${encodeURIComponent(snapId)}/shell-review`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(review) }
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
  clearData: () => fetchJson<{ message: string }>('/api/db/clear', { method: 'POST' }),

  // Multi-Tenant Teams, Playbooks & Formation Matrix
  getMyTeams: () => fetchJson<Array<{ team: Team; membership: TeamMembership }>>('/api/me/teams'),
  createTeam: (data: { name: string; primaryColor: string; programLevel?: Team['programLevel']; season?: string; logoDataUrl?: string }) =>
    fetchJson<Team>('/api/teams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    }),
  updateTeam: (teamId: string, data: {
    name?: string;
    primaryColor?: string;
    secondaryColor?: string;
    accentColor?: string;
    logoDataUrl?: string | null;
  }) =>
    fetchJson<Team>(`/api/teams/${encodeURIComponent(teamId)}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    }),
  claimTeamMaster: (teamId: string) =>
    fetchJson<Team>(`/api/teams/${encodeURIComponent(teamId)}/master-claim`, { method: 'POST' }),
  getTeam: (teamId: string) => fetchJson<Team>('/api/teams/' + encodeURIComponent(teamId)),
  getTeamMemberships: (teamId: string) =>
    fetchJson<TeamMembership[]>('/api/teams/' + encodeURIComponent(teamId) + '/memberships'),
  updateTeamStaffRole: (
    teamId: string,
    data: { targetUserId: string; role: TeamStaffRole; unit?: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS' }
  ) =>
    fetchJson<TeamMembership>('/api/teams/' + encodeURIComponent(teamId) + '/memberships/roles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, teamId })
    }),
  getTeamInvitation: (teamId: string) =>
    fetchJson<null | { invitationId: string; createdAt: string; expiresAt: string; useCount: number }>(`/api/teams/${encodeURIComponent(teamId)}/invitations`),
  createTeamInvitation: (teamId: string) =>
    fetchJson<{ token: string; invitePath: string; createdAt: string; expiresAt: string }>(`/api/teams/${encodeURIComponent(teamId)}/invitations`, { method: 'POST' }),
  revokeTeamInvitation: (teamId: string) =>
    fetchJson<{ revoked: boolean }>(`/api/teams/${encodeURIComponent(teamId)}/invitations`, { method: 'DELETE' }),
  acceptTeamInvitation: (token: string) =>
    fetchJson<{ team: Team; membership: TeamMembership }>(`/api/team-invitations/${encodeURIComponent(token)}/accept`, { method: 'POST' }),
  createOwnershipTransfer: (teamId: string, targetUserId: string) =>
    fetchJson<TeamOwnershipTransfer>(`/api/teams/${encodeURIComponent(teamId)}/ownership-transfers`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetUserId })
    }),
  getMyOwnershipTransfers: () =>
    fetchJson<Array<{ transfer: TeamOwnershipTransfer; team: Team }>>('/api/me/ownership-transfers'),
  acceptOwnershipTransfer: (transferId: string) =>
    fetchJson<Team>(`/api/ownership-transfers/${encodeURIComponent(transferId)}/accept`, { method: 'POST' }),
  getTeamPlaybooks: (teamId: string, unit?: 'OFFENSE' | 'DEFENSE') =>
    fetchJson<TeamPlaybook[]>(
      unit ? '/api/teams/' + teamId + '/playbooks?unit=' + unit : '/api/teams/' + teamId + '/playbooks'
    ),
  saveTeamPlaybook: (
    teamId: string,
    playbook: Partial<TeamPlaybook> & { name: string; unit: 'OFFENSE' | 'DEFENSE' }
  ) =>
    fetchJson<TeamPlaybook>('/api/teams/' + teamId + '/playbooks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...playbook, teamId })
    }),
  getPlayDiagrams: (teamId: string) =>
    fetchJson<PlayDiagram[]>(`/api/teams/${encodeURIComponent(teamId)}/play-diagrams`),
  getPlayDiagramRevision: (teamId: string, diagramId: string, revision: number) =>
    fetchJson<PlayDiagram>(`/api/teams/${encodeURIComponent(teamId)}/play-diagrams/${encodeURIComponent(diagramId)}/revisions/${revision}`),
  savePlayDiagram: (data: PlayDiagramInput, diagramId?: string) =>
    fetchJson<PlayDiagram>(
      `/api/teams/${encodeURIComponent(data.teamId)}/play-diagrams${diagramId ? '/' + encodeURIComponent(diagramId) : ''}`,
      { method: diagramId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
    ),
  getFormationTemplates: (teamId: string) =>
    fetchJson<FormationTemplate[]>(`/api/teams/${encodeURIComponent(teamId)}/formation-templates`),
  saveFormationTemplate: (data: FormationTemplateInput, templateId?: string) =>
    fetchJson<FormationTemplate>(
      `/api/teams/${encodeURIComponent(data.teamId)}/formation-templates${templateId ? '/' + encodeURIComponent(templateId) : ''}`,
      { method: templateId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
    ),
  getPlayInstalls: (teamId: string) =>
    fetchJson<PlayInstall[]>(`/api/teams/${encodeURIComponent(teamId)}/play-installs`),
  savePlayInstall: (data: PlayInstallInput, installId?: string) =>
    fetchJson<PlayInstall>(
      `/api/teams/${encodeURIComponent(data.teamId)}/play-installs${installId ? '/' + encodeURIComponent(installId) : ''}`,
      { method: installId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
    ),
  getFormationCounterMatrix: (teamId: string, opponent: string) =>
    fetchJson<{
      teamId: string;
      opponent: string;
      totalAuditedSnaps: number;
      activePlaybookId: string | null;
      cards: FormationCounterCard[];
      liveRows?: LiveTendencyRow[];
    }>('/api/teams/' + teamId + '/formation-matrix?opponent=' + encodeURIComponent(opponent)),
  saveFormationCounterRules: (
    teamId: string,
    playbookId: string,
    rules: FormationCounterRule[]
  ) =>
    fetchJson<{ success: boolean; count: number; rules: FormationCounterRule[] }>(
      '/api/teams/' + teamId + '/formation-matrix/rules',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teamId, playbookId, rules })
      }
    ),
  getScoutPacket: (teamId: string, opponent: string) =>
    fetchJson<ScoutPacket>('/api/teams/' + teamId + '/scout-packet/' + encodeURIComponent(opponent)),
  getSnapStreamUrl: (teamId: string, snapId: string) =>
    fetchJson<{ streamUrl: string | null; snapId: string }>(
      '/api/teams/' + teamId + '/snaps/' + snapId + '/stream-url'
    )
};
