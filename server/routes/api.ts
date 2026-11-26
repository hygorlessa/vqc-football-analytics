import fs from 'fs';
import { handleLocalUploadChunk } from './localUpload';
import { Router, Request, Response } from 'express';
import {validateInitiateUploadP03} from '../football/resumableUploadAdmissionP03';
import { getAuth } from 'firebase-admin/auth';
import crypto from 'crypto';
import { FirestoreRepository } from '../db/firestoreRepository';
import { isSafeOpponentId } from '../db/opponentId';
import { createCachedProbe } from './cachedProbe';
import { GeminiAIService } from '../ai/geminiClient';
import {deriveWindowedPaidVertexRequestIdP0,fingerprintPaidVertexSourceP0}
  from '../services/paidVertexRequestIdentityP0';
import { sendAIError,asVertexInvocationError } from '../errors/vertexQuotaHandling';
import { sendRouteError } from '../errors/routeErrorResponse';
import { TendencyEngine } from '../analytics/tendencyEngine';
import {OptionalDownDistanceCoachSchema,deriveOptionalSnapSituation} from '../football/optionalSnapSituationP7G1016';
import {CoachFieldLayoutInputSchema} from '../football/coachFieldLayout';
import {playerProposalConfig,runPlayerProposal} from '../football/playerProposal';
import {yardNumberReadingConfig,runYardNumberReading,YardNumberRequestCalibrationSchema} from '../football/yardNumberReading';
import {findDuplicateSnap} from '../football/duplicateSnap';
import {findPristinePlaceholder} from '../../shared/placeholderSnap';
import { GamePlanEngine } from '../analytics/gamePlanEngine';
import {
  CreateCalendarGameInputSchema,
  UpdateCalendarGameInputSchema,
  applyCalendarPatch
} from '../calendar/calendarGame';
import { handleCopilotAsk } from '../analytics/copilotRequest';
import { appendCopilotQaLog } from '../services/copilotQaLog';
import { ExcelExportService } from '../exports/excelService';
import {resolveLocale} from '../../shared/i18n';
import {
  SnapMaster,
  ClipRecord,
  RawObservation,
  STSnapRecord,
  createUnanalyzedSnap
} from '../types/football';
import {
  CreateGameCoachInputSchema,
  UpdateGameCoachInputSchema,
  CreateSnapCoachInputSchema,
  UpdateSnapCoachInputSchema,
  CreateCoachObservationInputSchema,
  CreateSTSnapCoachInputSchema,
  UpdateSTSnapCoachInputSchema
} from '../schemas/mutationDtoSchemas';
import { CloudStorageService } from '../services/cloudStorageService';
import { VideoProcessingService } from '../services/videoProcessingService';
import { AuditVerificationService } from '../services/auditVerificationService';
import { GCPConfig } from '../config/gcpConfig';
import { buildAdvanceScoutBrief, buildSpecialTeamsBrief } from '../curriculum/evidenceAgents';
import { buildMultimodalReview } from '../analytics/multimodalReview';
import { assessRecordedSnapMomentConfirmation } from '../analytics/snapMomentConfirmation';
import { OffenseDirectionSchema, withOffenseDirection } from '../analytics/filmIngestContext';
import { recordShellReview, ShellReviewRequestSchema } from '../analytics/shellReconciliation';
import { FilmIngestContextSchema, CAMERA_ANGLE_FILM_MAP, filmIngestHint } from '../analytics/filmIngestContext';
import { assessCoachFormationReference, type CoachFormationReference } from '../analytics/coachFormationReference';
import {assessFormationOntologySubmission,type StoredFormationOntologyAnnotation} from '../football/formationOntologySubmissionP7G104';
import {verifyScoutDevelopmentReadAdmissionP7G1044} from '../football/scoutDevelopmentFirestoreReadP7G1044';
import {verifyScoutReadinessAdmissionP7G1045} from '../football/scoutDevelopmentReadinessP7G1045';
import { buildFormationCoachComparison } from '../analytics/formationCoachComparison';
import { buildFormationBenchmark } from '../analytics/formationBenchmark';
import { CoachTacticalReferenceInputSchema, computeTacticalSchemeBenchmark, type CoachTacticalReference } from '../analytics/tacticalSchemeBenchmark';
import {SingleFrameBenchmarkInputSchema,checkSingleFrameEligibility,compareSingleFramePrediction,type SingleFrameBenchmarkRecord} from '../analytics/singleFrameBenchmark';
import { CostSettingsSchema, buildAiCostReport } from '../analytics/costIntelligence';
import { buildTacticalDossier } from '../analytics/tacticalDossier';
import { requireTeamAuth, requireTeamMaster, callerMayUseTeam, respondTeamMembershipRequired } from '../middleware/teamAuth';
import { forwardAsyncErrors } from '../middleware/asyncErrors';
import { FormationCounterMatrixEngine } from '../analytics/formationCounterMatrixEngine';
import { toLiveTendencyRows } from '../analytics/liveFormationTendency';
import {
  FormationTemplateMutationSchema,
  PlayDiagramMutationSchema,
  PlayInstallMutationSchema
} from '../playbooks/playbookSchemas';
import {
  CreatePlaybookInputSchema,
  UpdateFormationRuleInputSchema,
  UpdateTeamStaffRoleInputSchema,
  CreateTeamInputSchema,
  UpdateTeamIdentityInputSchema,
  CreateOwnershipTransferInputSchema
} from '../schemas/mutationDtoSchemas';
import { APP_VERSION, Team, TeamMembership, TeamPlaybook, TeamOwnershipTransfer } from '../types/football';
import { createTeamInvitationPayload, hashInvitationToken } from '../playbooks/teamInvitations';
import {
  requireAuth,
  clearMediaSessionCookie,
  hasVerifiableMediaSessionCookie,
  revokeMediaSessionForUserAsync,
  revokeMediaSessionFromCookieHeaderAsync,
  getMediaSessionSecurityDiagnostics
} from '../middleware/authMiddleware';

const router = forwardAsyncErrors(Router());

// Per-UID rate limiting & concurrency guard for expensive AI and media routes (P1-08)
interface UserRateState {
  activeConcurrent: number;
  windowStartMs: number;
  countInWindow: number;
}
const userExpensiveRateMap = new Map<string, UserRateState>();
const RATE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const MAX_REQUESTS_PER_WINDOW = 90;
const MAX_CONCURRENT_PER_UID = 4;

function acquireExpensiveRouteSlot(uid: string): { allowed: boolean; reason?: string } {
  const now = Date.now();
  let state = userExpensiveRateMap.get(uid);
  if (!state || now - state.windowStartMs > RATE_WINDOW_MS) {
    state = {
      activeConcurrent: 0,
      windowStartMs: now,
      countInWindow: 0
    };
  }
  if (state.activeConcurrent >= MAX_CONCURRENT_PER_UID) {
    return {
      allowed: false,
      reason: `Too many concurrent AI/media operations for this user (max ${MAX_CONCURRENT_PER_UID}). Please wait for the current operation to finish.`
    };
  }
  if (state.countInWindow >= MAX_REQUESTS_PER_WINDOW) {
    return {
      allowed: false,
      reason: `Rate limit exceeded (${MAX_REQUESTS_PER_WINDOW} AI/media operations per 5 minutes). Please wait before retrying.`
    };
  }
  state.activeConcurrent += 1;
  state.countInWindow += 1;
  userExpensiveRateMap.set(uid, state);
  return { allowed: true };
}

function releaseExpensiveRouteSlot(uid: string): void {
  const state = userExpensiveRateMap.get(uid);
  if (state) {
    state.activeConcurrent = Math.max(0, state.activeConcurrent - 1);
  }
}

// ---------------- PUBLIC DIAGNOSTIC & AUTH BOOTSTRAP ROUTES ----------------

// The ffmpeg check starts two child processes and this route needs no login, so the answer is reused for 30 seconds.
const HEALTH_PROBE_TTL_MS = 30_000;
const cachedFfmpegAvailability = createCachedProbe(() => VideoProcessingService.checkAvailability(), HEALTH_PROBE_TTL_MS);

// P1-07: Public health endpoint exposes only minimal liveness information
router.get('/health', async (_req: Request, res: Response) => {
  const gcpDiag = GCPConfig.getDiagnostics();
  const ffmpegStatus = await cachedFfmpegAvailability();
  res.json({
    status: gcpDiag.isConfigured && ffmpegStatus.available ? 'OK' : 'DEGRADED',
    version: APP_VERSION,
    timestamp: new Date().toISOString()
  });
});

router.get('/public/firebase-config', (_req: Request, res: Response) => {
  res.json(GCPConfig.getPublicFirebaseClientConfig());
});

/**
 * Clears the HttpOnly vqc_media_session cookie and transactionally revokes active media session tokens
 * for the signing-out user so captured cookies cannot be replayed after logout.
 *
 * Security Invariants:
 * 1. Never returns `REVOKED` or `mediaSessionRevoked: true` unless `revocationPersisted === true`
 *    has been confirmed by the underlying revocation store.
 * 2. If a verifiable cookie or Bearer token was presented but persistence failed (`revocationPersisted === false`),
 *    returns HTTP 503 with `status: 'PERSISTENCE_FAILED'`, `mediaSessionRevoked: false`, `revocationPersisted: false`,
 *    and `cookieCleared: true`.
 * 3. If no verifiable cookie or Bearer token was presented, returns HTTP 200 with `status: 'COOKIE_CLEARED_ONLY'`.
 */
router.post('/auth/logout', async (req: Request, res: Response) => {
  let hasVerifiableTarget = false;
  let cookiePersisted = false;
  let userPersisted = false;
  let persistenceFailed = false;
  const persistenceErrors: string[] = [];

  try {
    if (hasVerifiableMediaSessionCookie(req.headers?.cookie)) {
      hasVerifiableTarget = true;
      const cookieRevocation = await revokeMediaSessionFromCookieHeaderAsync(req.headers?.cookie);
      if (cookieRevocation.revoked && cookieRevocation.persisted) {
        cookiePersisted = true;
      } else {
        persistenceFailed = true;
        persistenceErrors.push(
          cookieRevocation.error || 'Failed to persist cookie media session revocation.'
        );
      }
    }

    const authHeader = req.headers?.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const idToken = authHeader.substring('Bearer '.length).trim();
      if (idToken) {
        try {
          const decoded = await getAuth(GCPConfig.getFirebaseAdmin()).verifyIdToken(idToken);
          if (decoded?.uid) {
            hasVerifiableTarget = true;
            const userRevocation = await revokeMediaSessionForUserAsync(decoded.uid);
            if (userRevocation.revoked && userRevocation.persisted) {
              userPersisted = true;
            } else {
              persistenceFailed = true;
              persistenceErrors.push(
                userRevocation.error || 'Failed to persist user media session revocation.'
              );
            }
          }
        } catch {
          // Ignore expired ID token during logout; if a verifiable cookie was present its result governs
        }
      }
    }
  } catch (err: any) {
    clearMediaSessionCookie(res, Boolean(req.secure));
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(503).json({
      status: 'PERSISTENCE_FAILED',
      mediaSessionRevoked: false,
      revocationPersisted: false,
      mediaSessionCleared: false,
      cookieCleared: true,
      error: 'Failed to persist media session revocation.'
    });
  }

  clearMediaSessionCookie(res, Boolean(req.secure));
  res.setHeader('Cache-Control', 'private, no-store');

  if (!hasVerifiableTarget) {
    return res.status(200).json({
      status: 'COOKIE_CLEARED_ONLY',
      mediaSessionRevoked: false,
      revocationPersisted: false,
      mediaSessionCleared: false,
      cookieCleared: true,
      reason: 'NO_VERIFIABLE_SESSION_TOKEN'
    });
  }

  const confirmedPersisted = !persistenceFailed && (cookiePersisted || userPersisted);
  if (!confirmedPersisted) {
    return res.status(503).json({
      status: 'PERSISTENCE_FAILED',
      mediaSessionRevoked: false,
      revocationPersisted: false,
      mediaSessionCleared: false,
      cookieCleared: true,
      error:
        'Media session revocation could not be persisted in the revocation store.'
    });
  }

  return res.status(200).json({
    status: 'REVOKED',
    mediaSessionRevoked: true,
    revocationPersisted: true,
    mediaSessionCleared: true,
    cookieCleared: true
  });
});

// ---------------- REQUIRE FIREBASE AUTH FOR ALL PROTECTED ROUTES ----------------
router.use(requireAuth);

// One bounded paid smoke request per authenticated account per 10 minutes, in this server process.
const flagshipSmokeCooldowns=new Map<string,number>();
const FLAGSHIP_SMOKE_COOLDOWN_MS=10*60*1000;

// Opt-in, read-only model metadata probe: NEVER sends a generation request.
router.get('/ai/flagship/readiness', async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','private, no-store');
  try{
    const config=await FirestoreRepository.getEngineConfig(req.user!.uid);
    const model=config.geminiDeepModel;
    const result=await GeminiAIService.inspectModelMetadata(model);
    return res.json(result);
  }catch(err:any){
    console.error('[VQC flagship metadata probe]',err?.name||'error');
    return res.status(503).json({
      error:'Unable to check model metadata with current server configuration',
      code:'METADATA_PROBE_FAILED',inferenceVerified:false
    });
  }
});

/** The only paid readiness endpoint: explicit acknowledgement, model lock,
 * per-owner cooldown and standard concurrency slot. No automatic reattempt.
 */
router.post('/ai/flagship/smoke-test',async(req:Request,res:Response)=>{
  const uid=req.user!.uid;
  res.setHeader('Cache-Control','private, no-store');
  if(req.body?.acknowledgeCost!==true || typeof req.body?.expectedModel!=='string'){
    return res.status(400).json({error:'Confirme explicitamente que o teste pode consumir créditos.',code:'COST_ACK_REQUIRED'});
  }
  const now=Date.now(),next=flagshipSmokeCooldowns.get(uid)||0;
  if(now<next){
    res.setHeader('Retry-After',String(Math.ceil((next-now)/1000)));
    return res.status(429).json({
      error:'Teste recente detectado. Aguarde o intervalo de segurança antes de outra tentativa.',
      code:'SMOKE_TEST_COOLDOWN',retryAfterSeconds:Math.ceil((next-now)/1000)
    });
  }
  const slot=acquireExpensiveRouteSlot(uid);
  if(!slot.allowed)return res.status(429).json({error:slot.reason,code:'CONCURRENCY_LIMIT'});
  try{
    const config=await FirestoreRepository.getEngineConfig(uid);
    if(config.geminiDeepModel!==req.body.expectedModel){
      return res.status(409).json({error:'O modelo salvo mudou. Atualize Config & Rules antes do teste.',code:'MODEL_CHANGED'});
    }
    // The lock is applied before the await: consecutive clicks cannot double-bill.
    flagshipSmokeCooldowns.set(uid,Date.now()+FLAGSHIP_SMOKE_COOLDOWN_MS);
    const result=await GeminiAIService.runFlagshipInferenceSmoke(config.geminiDeepModel,uid);
    return res.json(result);
  }catch(err:any){
    console.error('[VQC smoke test]',err?.name||'provider_error');
    const model=typeof req.body?.expectedModel==='string'?req.body.expectedModel:'configured_model';
    const mapped=asVertexInvocationError(err,'MODEL_SMOKE_TEST',model,'NO_SNAP');
    if(mapped.errorCode==='VERTEX_QUOTA_EXHAUSTED')return sendAIError(res,mapped,'Quota do Vertex AI esgotada');
    return res.status(502).json({
      error:'A inferência não foi concluída. Verifique as permissões ou a disponibilidade do modelo e os logs do servidor.',
      code:'FLAGSHIP_INFERENCE_FAILED',inferenceVerified:false
    });
  }finally{
    releaseExpensiveRouteSlot(uid);
  }
});

// VQC Cost & Token Intelligence: estimated costs, never official Google Cloud Billing.
router.get('/cost/overview',async(req:Request,res:Response)=>{
  try{
    const month=typeof req.query.month==='string'?req.query.month:new Date().toISOString().slice(0,7);
    if(!/^\d{4}-\d{2}$/.test(month))return res.status(400).json({error:'Invalid month; expected YYYY-MM'});
    const ownerId=req.user!.uid;
    const [events,settings]=await Promise.all([
      FirestoreRepository.getAiUsageEvents(ownerId),
      FirestoreRepository.getCostSettings(ownerId)
    ]);
    res.setHeader('Cache-Control','private, no-store');
    return res.json(buildAiCostReport(events,settings,month));
  }catch(err:any){
    console.error('[VQC cost report]',err?.name||'unexpected error');
    return res.status(500).json({error:'Unable to read AI usage report'});
  }
});
router.put('/cost/settings',async(req:Request,res:Response)=>{
  const parsed=CostSettingsSchema.safeParse(req.body);
  if(!parsed.success)return res.status(400).json({
    error:'Invalid cost configuration',details:parsed.error.issues
  });
  try{
    res.setHeader('Cache-Control','private, no-store');
    return res.json(await FirestoreRepository.setCostSettings(req.user!.uid,parsed.data));
  }catch(err:any){
    console.error('[VQC cost settings]',err?.name||'unexpected error');
    return res.status(500).json({error:'Unable to save cost settings'});
  }
});

// Read-only coach-supervised formation benchmark, independent from game analytics and AI runs.
router.get('/benchmark/formation',async(req:Request,res:Response)=>{
  try{
    const opponent=typeof req.query.opponent==='string'?req.query.opponent.trim():'';
    if(opponent.length>120)return res.status(400).json({error:'Invalid opponent filter'});
    const uid=req.user!.uid;
    const [snaps,references,runs]=await Promise.all([
      FirestoreRepository.getSnaps(uid),
      FirestoreRepository.getAllCoachFormationReferences(uid),
      FirestoreRepository.getAnalysisRuns(uid)
    ]);
    const scope=opponent?snaps.filter(s=>s.opponent===opponent):snaps;
    res.setHeader('Cache-Control','private, no-store');
    return res.json(buildFormationBenchmark(scope,references,runs));
  }catch(err:any){
    console.error('[formation benchmark]',err?.message||'Query failed');
    return res.status(500).json({error:'Could not load the benchmark'});
  }
});

// P7-G10.45: OFF-by-default, bounded owner-only staging discovery.
// Request body must be empty; no caller-controlled project, UID or query.
// The only result is an aggregate readiness *diagnostic*, not accuracy.
router.post('/benchmark/scout-development-readiness',async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Vary','Authorization');
  try{
    verifyScoutReadinessAdmissionP7G1045({
      env:process.env,uid:req.user!.uid,request:req.body??{}
    });
  }catch{
    return res.status(403).json({
      error:'Diagnóstico DEVELOPMENT indisponível neste ambiente.',
      errorCode:'VQC_READINESS_DISABLED'
    });
  }
  try{
    return res.json(await FirestoreRepository.inspectScoutDevelopmentReadinessP7G1045(req.user!.uid));
  }catch{
    // Never disclose private snap/holdout identifiers or which tenant failed.
    return res.status(409).json({
      error:'Diagnóstico não pôde ser concluído com evidências estáveis.',
      errorCode:'VQC_READINESS_INCOMPLETE_OR_CHANGED'
    });
  }
});

// P7-G10.44: explicit, bounded owner-scoped DEVELOPMENT-only cohort,
// read-only server-side evaluation. NEVER returns raw frame/media/annotation.
router.post('/benchmark/scout-development-cohort',async(req:Request,res:Response)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Vary','Authorization');
  let admitted:{uid:string;snapIds:string[]};
  try{
    admitted=verifyScoutDevelopmentReadAdmissionP7G1044({
      env:process.env,uid:req.user!.uid,request:req.body
    });
  }catch{
    // Fail closed BEFORE reading any Firestore document.
    return res.status(403).json({
      error:'Auditoria DEVELOPMENT indisponível ou escopo inválido.',
      errorCode:'VQC_COHORT_READ_BLOCKED'
    });
  }
  try{
    const report=await FirestoreRepository.evaluateReadOnlyDevelopmentScoutCohortP7G1044(
      admitted.uid,admitted.snapIds
    );
    // Only aggregate metrics. No per-snap IDs, coach annotations,
    // clip URIs, raw model outputs or immutable dataset assignment data.
    return res.json(report);
  }catch{
    return res.status(409).json({
      error:'Coorte não pôde ser validada com evidências DEVELOPMENT atuais.',
      errorCode:'VQC_COHORT_READ_INCOMPLETE_OR_REJECTED'
    });
  }
});

// Read-only coach-supervised tactical scheme benchmark
router.get('/benchmark/tactical-schemes', async (req: Request, res: Response) => {
  try {
    const opponent = typeof req.query.opponent === 'string' ? req.query.opponent.trim() : '';
    if (opponent.length > 120) return res.status(400).json({ error: 'Invalid opponent filter' });
    const uid = req.user!.uid;
    const [snaps, references] = await Promise.all([
      FirestoreRepository.getSnaps(uid),
      FirestoreRepository.getAllCoachTacticalReferences(uid)
    ]);
    const scope = opponent ? snaps.filter(s => s.opponent === opponent) : snaps;
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(computeTacticalSchemeBenchmark(scope, references));
  } catch (err: any) {
    console.error('[tactical scheme benchmark]', err?.message || 'Query failed');
    return res.status(500).json({ error: 'Could not load the benchmark' });
  }
});

// v7.3: Read-only authenticated multimodal trace with active-run evidence validation.
router.get('/snaps/:id/multimodal-review', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });
    const [observations, analyses, qcs] = await Promise.all([
      FirestoreRepository.getObservations(uid, snap.snapId),
      FirestoreRepository.getTacticalAnalyses(uid, snap.snapId),
      FirestoreRepository.getQCReviews(uid, snap.snapId)
    ]);
    res.setHeader('Cache-Control', 'no-store');
    return res.json(buildMultimodalReview(snap, observations, analyses, qcs));
  } catch (error: any) {
    return res.status(500).json({ error: 'Multimodal verification failed' });
  }
});

// v7.3: Situation reports contain only the requesting owner's audited snaps.
router.get('/agents/tactical-intelligence/scout', async (req: Request, res: Response) => {
  try {
    const opponent = req.query.opponent;
    const gameId = req.query.gameId;
    const unit = req.query.targetUnit;
    if (typeof opponent !== 'string' || !opponent.trim() || opponent.length > 120 ||
      (gameId !== undefined && (typeof gameId !== 'string' || gameId.length > 120)) ||
      (unit !== undefined && !['OFFENSE','DEFENSE','SPECIAL_TEAMS'].includes(String(unit)))) {
      return res.status(400).json({ error: 'Valid opponent and optional gameId/targetUnit are required' });
    }
    const snaps = await FirestoreRepository.getSnaps(req.user!.uid, typeof gameId === 'string' ? gameId : undefined);
    res.setHeader('Cache-Control', 'no-store');
    return res.json(buildTacticalDossier(snaps, {
      opponent: opponent.trim(), gameId: typeof gameId === 'string' ? gameId : undefined,
      targetUnit: unit as SnapMaster['targetUnit'] | undefined
    }));
  } catch (error: any) {
    return res.status(500).json({ error: 'Tactical dossier failed' });
  }
});

// P1-07: Detailed infrastructure diagnostics require authentication
router.get('/health/diagnostics', async (_req: Request, res: Response) => {
  const gcpDiag = GCPConfig.getDiagnostics();
  const ffmpegStatus = await VideoProcessingService.checkAvailability();
  const mediaSessionAuth = getMediaSessionSecurityDiagnostics();
  res.json({
    status: gcpDiag.isConfigured && ffmpegStatus.available ? 'OK' : 'DEGRADED',
    version: APP_VERSION,
    gcp: gcpDiag,
    ffmpeg: ffmpegStatus,
    mediaSessionAuth,
    timestamp: new Date().toISOString()
  });
});

/**
 * Authoritative media processing execution for a Clip + Snap pair.
 * Enforces the explicit state machine:
 *   UPLOADED -> PROCESSING_MEDIA -> MEDIA_READY | MEDIA_PROCESSING_FAILED | PROCESSING_REQUIRES_ASYNC_WORKER
 * Never marks failed processing as READY.
 */
async function executeSnapMediaProcessing(
  uid: string,
  clip: ClipRecord,
  snap: SnapMaster
): Promise<{ clip: ClipRecord; snap: SnapMaster }> {
  await FirestoreRepository.updateClip(uid, clip.clipId, {
    videoProcessingStatus: 'PROCESSING_MEDIA',
    mediaProcessingStatus: 'PROCESSING_MEDIA',
    analysisStatus: 'PROCESSING_MEDIA'
  });

  await FirestoreRepository.updateSnap(
    uid,
    snap.snapId,
    {
      frameExtractionStatus: 'PROCESSING',
      mediaProcessingStatus: 'PROCESSING_MEDIA',
      mediaError: null
    },
    undefined,
    'AI_PIPELINE'
  );

  try {
    const mediaResult = await VideoProcessingService.processSnapMedia({
      userId: uid,
      clip,
      snap
    });

    const currentEvidenceVersion = snap.evidenceVersion || 1;
    const versionedFrames = mediaResult.extractedFrames.map((f) => ({
      ...f,
      evidenceVersion: currentEvidenceVersion
    }));

    const updatedClip = (await FirestoreRepository.updateClip(uid, clip.clipId, {
      durationSeconds: mediaResult.probedMetadata.durationSeconds,
      fps: mediaResult.probedMetadata.fps,
      width: mediaResult.probedMetadata.width,
      height: mediaResult.probedMetadata.height,
      videoCodec: mediaResult.probedMetadata.videoCodec,
      videoProcessingStatus: 'MEDIA_READY',
      mediaProcessingStatus: 'MEDIA_READY',
      analysisStatus: 'MEDIA_READY',
      errorMessage: undefined,
      mediaError: null
    }))!;

    const updatedSnap = (await FirestoreRepository.updateSnap(
      uid,
      snap.snapId,
      {
        clipId: clip.clipId,
        clipEndSeconds: Math.min(snap.clipEndSeconds, mediaResult.probedMetadata.durationSeconds),
        snapClipGcsUri: mediaResult.snapClipGcsUri,
        snapClipObjectPath: mediaResult.snapClipObjectPath,
        frameExtractionStatus: 'COMPLETED',
        mediaProcessingStatus: 'MEDIA_READY',
        aiAnalysisStatus: snap.aiAnalysisStatus || 'AI_PENDING',
        mediaError: null,
        extractedFrames: versionedFrames,
        extractedFrameTimestamps: versionedFrames.map((f) => f.timestampSeconds)
      },
      undefined,
      'AI_PIPELINE'
    ))!;

    return { clip: updatedClip, snap: updatedSnap };
  } catch (err: any) {
    const isAsyncWorkerRequired = err.errorCode === 'PROCESSING_REQUIRES_ASYNC_WORKER';
    const targetMediaStatus = isAsyncWorkerRequired
      ? 'PROCESSING_REQUIRES_ASYNC_WORKER'
      : 'MEDIA_PROCESSING_FAILED';

    const mediaError = {
      errorCode: err.errorCode || 'MEDIA_PROCESSING_FAILED',
      errorMessage: isAsyncWorkerRequired
        ? 'Media requires an asynchronous worker; no frames were fabricated.'
        : 'Media processing failed. Review the error code and retry.',
      failedStage: err.failedStage || 'FRAME_EXTRACTION',
      retryable: typeof err.retryable === 'boolean' ? err.retryable : !isAsyncWorkerRequired,
      failedAt: err.failedAt || new Date().toISOString()
    };

    await FirestoreRepository.updateClip(uid, clip.clipId, {
      videoProcessingStatus: targetMediaStatus,
      mediaProcessingStatus: targetMediaStatus,
      analysisStatus: targetMediaStatus,
      errorMessage: mediaError.errorMessage,
      mediaError
    });

    await FirestoreRepository.updateSnap(
      uid,
      snap.snapId,
      {
        frameExtractionStatus: 'FAILED',
        mediaProcessingStatus: targetMediaStatus,
        mediaError
      },
      undefined,
      'AI_PIPELINE'
    );

    throw err;
  }
}

// Helper to ensure a snap has real extracted frames and sliced sub-clip before AI analysis
async function ensureSnapMediaExtracted(
  uid: string,
  snap: SnapMaster,
  allowDegradedAnalysis = false
): Promise<{ snap: SnapMaster; clip?: ClipRecord }> {
  let clip: ClipRecord | undefined;
  const clipResolution = await CloudStorageService.resolveClipForSnap({
    userId: uid,
    snap,
    getClipWithAccessCheck: FirestoreRepository.getClipWithAccessCheck.bind(FirestoreRepository),
    getGameClips: FirestoreRepository.getClips.bind(FirestoreRepository)
  });
  if (clipResolution.status === 'RESOLVED') {
    clip = clipResolution.clip;
  } else if (clipResolution.status === 'ACCESS_DENIED') {
    const err: any = new Error(clipResolution.errorMessage);
    err.httpStatus = 403;
    err.errorCode = clipResolution.errorCode;
    throw err;
  }

  const hasFrames = Array.isArray(snap.extractedFrames) && snap.extractedFrames.length > 0;
  const hasClipUri = Boolean(snap.snapClipGcsUri);

  if (
    (!hasFrames || !hasClipUri || snap.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED') &&
    clip &&
    clip.uploadStatus === 'UPLOADED'
  ) {
    try {
      const processed = await executeSnapMediaProcessing(uid, clip, snap);
      snap = processed.snap;
      clip = processed.clip;
    } catch (err: any) {
      if (!allowDegradedAnalysis) {
        throw err;
      }
    }
  }

  if (
    !allowDegradedAnalysis &&
    (snap.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED' ||
      snap.mediaProcessingStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER')
  ) {
    const errMsg =
      snap.mediaError?.errorMessage ||
      `Snap media is in state ${snap.mediaProcessingStatus}. AI analysis is blocked until media processing succeeds.`;
    const err: any = new Error(errMsg);
    err.httpStatus = 422;
    err.errorCode = snap.mediaError?.errorCode || snap.mediaProcessingStatus;
    err.mediaError = snap.mediaError;
    throw err;
  }

  return { snap, clip };
}

// ---------------- GAMES ----------------
router.get('/games', async (req: Request, res: Response) => {
  try {
    const games = await FirestoreRepository.getGames(req.user!.uid);
    res.json(games);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch games' });
  }
});

router.post('/games', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = CreateGameCoachInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid game payload: server-owned fields and unknown properties are rejected.',
        details: parsed.error.issues
      });
    }

    const dto = parsed.data;
    if (dto.teamId && !(await callerMayUseTeam(req.user!, dto.teamId))) return respondTeamMembershipRequired(res);
    const game = {
      gameId: dto.gameId || `GAME-${crypto.randomUUID()}`,
      ownerId: uid,
      teamId: dto.teamId,
      opponent: dto.opponent,
      date: dto.date,
      season: dto.season,
      location: dto.location,
      competition: dto.competition,
      targetTeam: dto.targetTeam || dto.opponent,
      targetUnit: dto.targetUnit,
      primaryFilmAngles: dto.primaryFilmAngles,
      notes: dto.notes,
      totalClips: 0,
      totalSnaps: 0,
      auditedSnaps: 0,
      validatedSnaps: 0,
      limitedSnaps: 0,
      contestedSnaps: 0,
      excludedSnaps: 0,
      pendingQCSnaps: 0,
      failedSnaps: 0,
      inconsistentSnaps: 0,
      createdAt: new Date().toISOString()
    };

    const created = await FirestoreRepository.createGame(uid, game);
    res.status(201).json(created);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create game' });
  }
});

router.get('/games/:id', async (req: Request, res: Response) => {
  try {
    const game = await FirestoreRepository.getGameById(req.user!.uid, req.params.id);
    if (!game) return res.status(404).json({ error: 'Game not found' });
    res.json(game);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch game' });
  }
});

router.patch('/games/:id', async (req: Request, res: Response) => {
  try {
    const parsed = UpdateGameCoachInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid game update payload: server-owned counters and unknown properties are rejected.',
        details: parsed.error.issues
      });
    }
    if (parsed.data.teamId && !(await callerMayUseTeam(req.user!, parsed.data.teamId))) return respondTeamMembershipRequired(res);
    const updated = await FirestoreRepository.updateGame(req.user!.uid, req.params.id, parsed.data);
    if (!updated) return res.status(404).json({ error: 'Game not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update game' });
  }
});

// Deletes a whole game (Film Room) and everything in it: clips, snaps, their artifacts and media files. Owner only.
router.delete('/games/:id', async (req: Request, res: Response) => {
  try {
    const deleted = await FirestoreRepository.deleteGame(req.user!.uid, req.params.id);
    if (!deleted) return res.status(404).json({ error: 'Game not found' });
    res.json({ message: 'Game deleted successfully', ...deleted });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete game' });
  }
});

router.post('/games/:id/reconcile-counts', async (req: Request, res: Response) => {
  try {
    const updated = await FirestoreRepository.recomputeGameCounts(req.user!.uid, req.params.id);
    if (!updated) return res.status(404).json({ error: 'Game not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to reconcile game counts' });
  }
});

router.post('/games/reconcile-all-counts', async (req: Request, res: Response) => {
  try {
    const updatedGames = await FirestoreRepository.recomputeAllGameCounts(req.user!.uid);
    res.json({ games: updatedGames, count: updatedGames.length });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to reconcile all game counts' });
  }
});

// ---------------- OPPONENTS ----------------
router.get('/opponents', async (req: Request, res: Response) => {
  try {
    const opponents = await FirestoreRepository.getOpponents(req.user!.uid);
    res.json(opponents);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch opponents' });
  }
});

router.post('/opponents', async (req: Request, res: Response) => {
  try {
    const opp = req.body || {};
    if (!opp.opponentId) {
      opp.opponentId = `OPP-${crypto.randomUUID()}`;
    } else if (!isSafeOpponentId(opp.opponentId)) {
      return res.status(400).json({ error: 'Invalid opponentId' });
    }
    if (opp.teamId) {
      if (typeof opp.teamId !== 'string') return res.status(400).json({ error: 'Invalid teamId' });
      if (!(await callerMayUseTeam(req.user!, opp.teamId))) return respondTeamMembershipRequired(res);
    }
    const created = await FirestoreRepository.createOpponent(req.user!.uid, opp);
    res.status(201).json(created);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create opponent' });
  }
});

// ---------------- TEAM CALENDAR ----------------
router.get('/calendar', async (req: Request, res: Response) => {
  try {
    res.json(await FirestoreRepository.getCalendarGames(req.user!.uid));
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to fetch the calendar');
  }
});

/** A linked film game must be the caller's own: the link never reaches across owners. */
async function linkedGameProblem(uid: string, linkedGameId: string | undefined): Promise<string | null> {
  if (!linkedGameId) return null;
  return (await FirestoreRepository.getGameById(uid, linkedGameId)) ? null : 'Linked film game not found.';
}

router.post('/calendar', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = CreateCalendarGameInputSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid calendar game.', details: parsed.error.issues });
    const dto = parsed.data;
    if (dto.teamId && !(await callerMayUseTeam(req.user!, dto.teamId))) return respondTeamMembershipRequired(res);
    const problem = await linkedGameProblem(uid, dto.linkedGameId);
    if (problem) return res.status(404).json({ error: problem });
    const now = new Date().toISOString();
    const { calendarGameId, ...rest } = dto;
    const created = await FirestoreRepository.createCalendarGame(uid, {
      ...rest, calendarGameId: calendarGameId || `CAL-${crypto.randomUUID()}`, ownerId: uid, createdAt: now, updatedAt: now
    });
    res.status(201).json(created);
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to create the calendar game');
  }
});

router.patch('/calendar/:id', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = UpdateCalendarGameInputSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Invalid calendar update.', details: parsed.error.issues });
    const existing = await FirestoreRepository.getCalendarGame(uid, req.params.id);
    if (!existing) return res.status(404).json({ error: 'Calendar game not found.' });
    const patch = parsed.data;
    if (patch.teamId && !(await callerMayUseTeam(req.user!, patch.teamId))) return respondTeamMembershipRequired(res);
    const merged = applyCalendarPatch(existing, patch, new Date().toISOString());
    if (!merged) return res.status(400).json({ error: 'Informe os dois placares ou nenhum.' });
    const problem = await linkedGameProblem(uid, patch.linkedGameId || undefined);
    if (problem) return res.status(404).json({ error: problem });
    const saved = await FirestoreRepository.replaceCalendarGame(uid, merged);
    if (!saved) return res.status(404).json({ error: 'Calendar game not found.' });
    res.json(saved);
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to update the calendar game');
  }
});

router.delete('/calendar/:id', async (req: Request, res: Response) => {
  try {
    const removed = await FirestoreRepository.deleteCalendarGame(req.user!.uid, req.params.id);
    if (!removed) return res.status(404).json({ error: 'Calendar game not found.' });
    res.json({ message: 'Calendar game deleted.' });
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to delete the calendar game');
  }
});

// ---------------- SNAPS ----------------
router.get('/snaps', async (req: Request, res: Response) => {
  try {
    const gameId = req.query.gameId as string | undefined;
    const snaps = await FirestoreRepository.getSnaps(req.user!.uid, gameId);
    res.json(snaps);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch snaps' });
  }
});

router.post('/snaps', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = CreateSnapCoachInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid snap payload: server-owned audit/lineage fields and unknown properties are rejected.',
        details: parsed.error.issues
      });
    }

    const dto = parsed.data;
    if (dto.teamId && !(await callerMayUseTeam(req.user!, dto.teamId))) return respondTeamMembershipRequired(res);
    const snapId = dto.snapId || `SNAP-${crypto.randomUUID()}`;
    const gameId = dto.gameId;

    const game = await FirestoreRepository.getGameById(uid, gameId);
    if (!game) return res.status(404).json({
      error: 'Game not found',
      errorCode: 'SNAP_GAME_NOT_FOUND'
    });
    // The clip's automatic placeholder snap (T=0 guessed, nothing marked) is the play the coach is about to mark: refuse a
    // second snap and return the placeholder so the UI moves ITS T=0 instead of leaving an empty extra play behind.
    if (dto.clipId) {
      const placeholder = findPristinePlaceholder(await FirestoreRepository.getSnaps(uid, gameId), gameId, dto.clipId);
      if (placeholder && placeholder.snapId !== snapId) {
        return res.status(409).json({
          error: 'Este vídeo ainda tem o marcador automático. Use "Marcar T=0" nele para definir a jogada em vez de criar outra.',
          errorCode: 'PLACEHOLDER_SNAP',
          existingSnapId: placeholder.snapId
        });
      }
    }
    // One play, one snap: a second snap on the same clip within 0.5 s of an existing one is refused and the
    // existing snap is returned so the UI can select it (to move T=0, correct the existing snap instead).
    if (dto.clipId && typeof dto.snapMomentSeconds === 'number') {
      const duplicate = findDuplicateSnap(await FirestoreRepository.getSnaps(uid, gameId), {
        gameId, clipId: dto.clipId, snapMomentSeconds: dto.snapMomentSeconds
      });
      if (duplicate) {
        return res.status(409).json({
          error: 'Já existe uma jogada neste ponto do vídeo. Corrija o T=0 dela em vez de criar outra.',
          errorCode: 'DUPLICATE_SNAP',
          existingSnapId: duplicate.snapId
        });
      }
    }
    const opponent = dto.opponent || game.opponent || 'Opponent';
    const targetUnit = dto.targetUnit || game?.targetUnit || 'DEFENSE';
    // Explicit manually-created snaps inherit the video metadata from the actual owning clip.
    // Do not accept user-supplied filmIngestContext from a snap mutation DTO.
    const linkedClip = dto.clipId ? await FirestoreRepository.getClipById(uid,dto.clipId) : null;
    if (dto.clipId && (!linkedClip || linkedClip.gameId !== gameId)) {
      return res.status(404).json({error:'Clip does not exist in the selected game or is not accessible.'});
    }

    // Always construct from createUnanalyzedSnap so no fabricated football values enter the DB
    const baseSnap = createUnanalyzedSnap({
      snapId,
      gameId,
      clipId: dto.clipId,
      ownerId: uid,
      teamId: dto.teamId || game?.teamId,
      clipFile: dto.clipFile || linkedClip?.originalFilename || 'UNKNOWN',
      videoUrl: dto.videoUrl,
      ...(linkedClip?.filmIngestContext?{
        filmIngestContext:linkedClip.filmIngestContext,
        filmAngle:CAMERA_ANGLE_FILM_MAP[linkedClip.filmIngestContext.cameraAngle]
      }:{}),
      opponent,
      targetUnit,
      clipStartSeconds: typeof dto.clipStartSeconds === 'number' ? dto.clipStartSeconds : 0,
      snapMomentSeconds: typeof dto.snapMomentSeconds === 'number' ? dto.snapMomentSeconds : 3.0,
      clipEndSeconds: typeof dto.clipEndSeconds === 'number' ? dto.clipEndSeconds : 10.0,
      notes: dto.notes
    });

    // Apply only validated coach-provided situational/tactical fields
    const snap: SnapMaster = {
      ...baseSnap,
      ...dto,
      snapId,
      gameId,
      ownerId: uid,
      evidenceVersion: 1,
      currentAnalysisRunId: null,
      auditVerified: false,
      auditCompletionSource: 'INCOMPLETE',
      firstMissingStage: 'MEDIA'
    };

    // Missing down/distance never blocks upload, media processing or AI.
    Object.assign(snap,deriveOptionalSnapSituation({
      down:snap.down??null,distance:snap.distance??null
    }));

    // createSnap automatically calls FirestoreRepository.recomputeGameCounts
    let created = await FirestoreRepository.createSnap(uid, snap);

    // If a clip exists for this snap, extract real sub-clip and 12 frames via ffmpeg
    try {
      const extracted = await ensureSnapMediaExtracted(uid, created);
      created = extracted.snap;
    } catch (mediaErr: any) {
      console.warn('[POST /snaps] Media extraction deferred or failed:',mediaErr?.errorCode||'MEDIA_PROCESSING_FAILED');
      const latest = await FirestoreRepository.getSnapById(uid, created.snapId);
      if (latest) created = latest;
    }

    res.status(201).json(created);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create snap' });
  }
});

router.get('/snaps/:id', async (req: Request, res: Response) => {
  try {
    const snap = await FirestoreRepository.getSnapById(req.user!.uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });
    res.json(snap);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch snap' });
  }
});

/**
 * P2-PERF-03: Single-round-trip bundle endpoint for a Snap and all of its stage artifacts & revisions.
 */
router.get('/snaps/:id/bundle', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });

    const [clip, observations, tacticalAnalyses, qcReviews, revisions, analysisRuns] =
      await Promise.all([
        snap.clipId ? FirestoreRepository.getClipById(uid, snap.clipId) : Promise.resolve(null),
        FirestoreRepository.getObservations(uid, snap.snapId),
        FirestoreRepository.getTacticalAnalyses(uid, snap.snapId),
        FirestoreRepository.getQCReviews(uid, snap.snapId),
        FirestoreRepository.getRevisionLog(uid, snap.snapId),
        FirestoreRepository.getAnalysisRuns(uid, snap.snapId)
      ]);

    const auditVerification = AuditVerificationService.evaluateSnapAuditState({
      snap,
      clip: clip || undefined,
      observations,
      tacticalAnalyses,
      qcReviews
    });

    res.json({
      snap,
      clip,
      observations,
      tacticalAnalyses,
      qcReviews,
      revisions,
      analysisRuns,
      auditVerification
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch snap bundle' });
  }
});

/**
 * Coach situation context is optional and separate from media/tactical evidence.
 * A bad value is rejected, but an absent value does NOT block inference.
 * Atomic update checks the authenticated owner and context revision.
 */
router.patch('/snaps/:id/situation', async (req: Request, res: Response) => {
  try {
    const parsed=OptionalDownDistanceCoachSchema.safeParse(req.body||{});
    if(!parsed.success)return res.status(400).json({
      error:'Down e distance devem ser opcionais (nulos) ou valores válidos.',
      errorCode:'SNAP_SITUATION_INVALID'
    });
    const result=await FirestoreRepository.updateOptionalSnapSituation(
      req.user!.uid,req.params.id,parsed.data
    );
    if(result.status==='NOT_FOUND')
      return res.status(404).json({error:'Snap não encontrado.'});
    if(result.status==='CONFLICT')
      return res.status(409).json({
        error:'Este snap teve sua situação alterada por outro coach. Recarregue os dados.',
        errorCode:'STALE_SITUATION_REVISION'
      });
    return res.json(result.snap);
  }catch(err:any){
    console.error('[OptionalSnapSituation] save error:',err?.message||'unknown');
    return res.status(500).json({error:'Não foi possível salvar o contexto do snap.'});
  }
});

/**
 * Coach-marked player positions on one extracted frame. Geometry only: no formation name, no motion.
 */
router.put('/snaps/:id/field-layout', async (req: Request, res: Response) => {
  try {
    const parsed = CoachFieldLayoutInputSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({
      error: parsed.error.issues[0]?.message || 'Marcação inválida.',
      errorCode: 'FIELD_LAYOUT_INVALID'
    });
    const result = await FirestoreRepository.updateCoachFieldLayout(req.user!.uid, req.params.id, parsed.data);
    if (result.status === 'NOT_FOUND') return res.status(404).json({ error: 'Snap não encontrado.' });
    if (result.status === 'CONFLICT') return res.status(409).json({
      error: 'A marcação deste snap foi alterada em outra aba. Recarregue os dados.',
      errorCode: 'STALE_FIELD_LAYOUT_REVISION'
    });
    if (result.status === 'STALE_EVIDENCE') return res.status(409).json({
      error: 'Os frames ou o T=0 mudaram depois que você abriu esta marcação. Recarregue.',
      errorCode: 'STALE_FIELD_LAYOUT_EVIDENCE'
    });
    if (result.status === 'FRAME_NOT_FOUND') return res.status(422).json({
      error: 'O frame escolhido não pertence a este snap.', errorCode: 'FIELD_LAYOUT_FRAME_NOT_FOUND'
    });
    if (result.status === 'CANDIDATE_NOT_CURRENT') return res.status(409).json({
      error: 'Um candidato foi alterado desde a revisão. Recarregue o Film Tagger e confira os vínculos.', errorCode: 'FIELD_LAYOUT_CANDIDATE_STALE'
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(result.snap);
  } catch (err: any) {
    console.error('[CoachFieldLayout] save error:', err?.message || 'unknown');
    return res.status(500).json({ error: 'Não foi possível salvar a marcação.' });
  }
});

/** Frame bytes of a snap the user owns, for the development-only proposal routes below. Nothing is stored. */
type OwnedFrame =
  | { ok: true; image: Buffer; evidenceVersion: number }
  | { ok: false; status: number; body: Record<string, unknown> };

/** Same access checks as GET /snaps/:id/frames/:frameIndex, returning the frame bytes (<= 15 MB). */
async function readOwnedFrame(uid: string, snapId: string, frameIndex: number): Promise<OwnedFrame> {
  const lookup = await FirestoreRepository.getSnapWithAccessCheck(uid, snapId);
  if (lookup.status === 'FORBIDDEN') return { ok: false, status: 403, body: { error: 'Acesso negado.', errorCode: 'MEDIA_ACCESS_DENIED' } };
  if (lookup.status === 'NOT_FOUND') return { ok: false, status: 404, body: { error: 'Snap não encontrado.' } };
  const snap = lookup.snap;
  const frame = (snap.extractedFrames || []).find((f) => f.index === frameIndex);
  if (!frame || !frame.storageObjectPath) {
    return { ok: false, status: 422, body: { error: 'O frame escolhido não pertence a este snap.', errorCode: 'FIELD_LAYOUT_FRAME_NOT_FOUND' } };
  }
  if (!CloudStorageService.isObjectPathOwnedByUser({
    storageObjectPath: frame.storageObjectPath, userId: uid, gameId: snap.gameId, snapId: snap.snapId
  })) {
    return { ok: false, status: 403, body: { error: 'Acesso negado ao frame.', errorCode: 'FRAME_SCOPE_VIOLATION' } };
  }
  const { stream } = await CloudStorageService.getFileStream({
    storageBucket: frame.storageBucket || CloudStorageService.defaultStorageBucket(),
    storageObjectPath: frame.storageObjectPath
  });
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 15 * 1024 * 1024) return { ok: false, status: 413, body: { error: 'Frame grande demais.' } };
    chunks.push(chunk);
  }
  return { ok: true, image: Buffer.concat(chunks), evidenceVersion: snap.evidenceVersion ?? 1 };
}

/**
 * Development-only PLAYER proposals (generic person boxes + jersey-colour groups) for one frame. Nothing is
 * stored; the coach confirms in the panel and saves through PUT /field-layout.
 */
router.post('/snaps/:id/field-layout/player-proposal', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const config = playerProposalConfig();
  if (!config || !CloudStorageService.isLocalStorageMode()) {
    return res.status(501).json({
      error: 'A proposta automática de jogadores só existe no ambiente local de desenvolvimento (VQC_PROPOSAL_PYTHON, VQC_PERSON_MODEL, VQC_PERSON_MODEL_SHA256).',
      errorCode: 'PLAYER_PROPOSAL_UNAVAILABLE'
    });
  }
  const frameIndex = Number((req.body || {}).frameIndex);
  if (!Number.isInteger(frameIndex) || frameIndex < 0) {
    return res.status(400).json({ error: 'frameIndex inválido.', errorCode: 'FIELD_LAYOUT_INVALID' });
  }
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) return res.status(429).json({ error: slot.reason });
  try {
    const frame = await readOwnedFrame(uid, req.params.id, frameIndex);
    if (!frame.ok) return res.status(frame.status).json(frame.body);
    const proposal = await runPlayerProposal(config, frame.image);
    if (!proposal) return res.status(502).json({ error: 'O detector devolveu um resultado inválido.', errorCode: 'PLAYER_PROPOSAL_INVALID' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ frameIndex, evidenceVersion: frame.evidenceVersion, result: proposal });
  } catch (err: any) {
    console.error('[PlayerProposal] error:', err?.message || 'unknown');
    return res.status(500).json({ error: 'Não foi possível propor os jogadores.', errorCode: 'PLAYER_PROPOSAL_FAILED' });
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

/**
 * Development-only, PROPOSAL-only reading of the painted yard numbers, guided by the coach's calibration
 * (the geometry tells where to look). Nothing is stored; the panel shows what was read for the coach to confirm.
 */
router.post('/snaps/:id/field-layout/number-reading', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const config = yardNumberReadingConfig();
  if (!config || !CloudStorageService.isLocalStorageMode()) {
    return res.status(501).json({
      error: 'A leitura dos números do campo só existe no ambiente local de desenvolvimento (VQC_PROPOSAL_PYTHON e Tesseract OCR).',
      errorCode: 'YARD_NUMBER_READING_UNAVAILABLE'
    });
  }
  const frameIndex = Number((req.body || {}).frameIndex);
  const calibration = YardNumberRequestCalibrationSchema.safeParse((req.body || {}).calibration);
  if (!Number.isInteger(frameIndex) || frameIndex < 0 || !calibration.success) {
    return res.status(400).json({ error: 'frameIndex ou calibração inválidos.', errorCode: 'FIELD_LAYOUT_INVALID' });
  }
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) return res.status(429).json({ error: slot.reason });
  try {
    const frame = await readOwnedFrame(uid, req.params.id, frameIndex);
    if (!frame.ok) return res.status(frame.status).json(frame.body);
    const result = await runYardNumberReading(config, frame.image, calibration.data);
    if (!result) return res.status(502).json({ error: 'A leitura dos números devolveu um resultado inválido.', errorCode: 'YARD_NUMBER_READING_INVALID' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ frameIndex, evidenceVersion: frame.evidenceVersion, result });
  } catch (err: any) {
    console.error('[YardNumberReading] error:', err?.message || 'unknown');
    return res.status(500).json({ error: 'Não foi possível ler os números do campo.', errorCode: 'YARD_NUMBER_READING_FAILED' });
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

router.patch('/snaps/:id', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = UpdateSnapCoachInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid snap update payload: server-owned audit/lineage fields and unknown properties are rejected.',
        details: parsed.error.issues
      });
    }
    const { reasonForChange, reviewer, ...updates } = parsed.data;
    const updated = await FirestoreRepository.updateSnap(
      uid,
      req.params.id,
      updates,
      reasonForChange,
      reviewer || req.user!.email || uid
    );
    if (!updated) return res.status(404).json({ error: 'Snap not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update snap' });
  }
});

router.delete('/snaps/:id', async (req: Request, res: Response) => {
  try {
    const success = await FirestoreRepository.deleteSnap(req.user!.uid, req.params.id);
    if (!success) return res.status(404).json({ error: 'Snap not found' });
    res.json({ message: 'Snap deleted' });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete snap' });
  }
});



// A standalone opt-in single-JPEG benchmark: no automatic QC promotion or changes to the 4-agent pipeline.
const singleFrameCooldowns=new Map<string,number>();
const SINGLE_FRAME_COOLDOWN_MS=10*60*1000;
router.get('/snaps/:id/single-frame-benchmarks',async(req:Request,res:Response)=>{
  const uid=req.user!.uid;
  try{
    if(!await FirestoreRepository.getSnapById(uid,req.params.id))return res.status(404).json({error:'Snap não encontrado'});
    res.setHeader('Cache-Control','private, no-store');
    return res.json(await FirestoreRepository.getSingleFrameBenchmarks(uid,req.params.id));
  }catch{return res.status(500).json({error:'Erro ao consultar benchmarks do frame'});}
});
router.post('/snaps/:id/single-frame-benchmarks',async(req:Request,res:Response)=>{
  const uid=req.user!.uid;
  res.setHeader('Cache-Control','private, no-store');
  const parsed=SingleFrameBenchmarkInputSchema.safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:'Confirme o custo e selecione uma única imagem e referência atuais.'});
  const input=parsed.data;
  const snap=await FirestoreRepository.getSnapById(uid,req.params.id);
  if(!snap)return res.status(404).json({error:'Snap não encontrado'});
  const referenceList=await FirestoreRepository.getCoachFormationReferences(uid,snap.snapId);
  const eligible=checkSingleFrameEligibility(snap,referenceList,input);
  if(!eligible.ok)return res.status(409).json({error:eligible.message,errorCode:eligible.code});
  // Same strict ownership rules as the authenticated JPEG streaming route.
  const frame=eligible.frame;
  if(!frame.storageObjectPath||
    !CloudStorageService.isObjectPathOwnedByUser({
      storageObjectPath:frame.storageObjectPath,userId:uid,gameId:snap.gameId,snapId:snap.snapId
    })||frame.storageBucket!==CloudStorageService.getBucketName()||
    frame.gcsUri!==`gs://${frame.storageBucket}/${frame.storageObjectPath}`){
    return res.status(403).json({error:'Frame fora do escopo de armazenamento autorizado.',errorCode:'FRAME_SCOPE_VIOLATION'});
  }
  const config=await FirestoreRepository.getEngineConfig(uid);
  if(input.expectedModel!==config.geminiDeepModel)
    return res.status(409).json({error:'Modelo alterado; atualize o painel antes de autorizar o teste.'});
  // Real snap evidence revision is required; never fabricate version 1.
  if(typeof snap.evidenceVersion!=='number'||!Number.isSafeInteger(snap.evidenceVersion)||snap.evidenceVersion<1)
    return res.status(409).json({
      error:'Evidência do snap sem versão confiável para autorizar o benchmark.',
      errorCode:'BENCHMARK_EVIDENCE_VERSION_REQUIRED'
    });
  const key=uid+':'+snap.snapId;
  const remaining=(singleFrameCooldowns.get(key)||0)-Date.now();
  if(remaining>0){
    res.setHeader('Retry-After',String(Math.ceil(remaining/1000)));
    return res.status(429).json({error:'Teste de frame recente: aguarde 10 minutos antes de repetir.',errorCode:'SINGLE_FRAME_COOLDOWN'});
  }
  const slot=acquireExpensiveRouteSlot(uid);
  if(!slot.allowed)return res.status(429).json({error:slot.reason,errorCode:'CONCURRENCY_LIMIT'});
  singleFrameCooldowns.set(key,Date.now()+SINGLE_FRAME_COOLDOWN_MS);
  try{
    const requestId=deriveWindowedPaidVertexRequestIdP0({
      ownerId:uid,agent:'SINGLE_FRAME_BENCHMARK',
      modelName:config.geminiDeepModel,
      sourceSha256:fingerprintPaidVertexSourceP0({
        contract:'VQC-SINGLE-FRAME-REVIEW-01',
        gameId:snap.gameId,snapId:snap.snapId,
        evidenceVersion:snap.evidenceVersion,frameIndex:frame.index,
        frameGcsUri:frame.gcsUri,referenceId:eligible.reference.referenceId
      }),atUtc:new Date()
    });
    const benchmarkId='SFB-'+requestId.slice(4);
    const prediction=await GeminiAIService.runSingleFrameVision({
      ownerId:uid,gameId:snap.gameId,snapId:snap.snapId,modelName:config.geminiDeepModel,
      frameIndex:eligible.frame.index,frameUri:eligible.frame.gcsUri,
      ingestHint:filmIngestHint(snap.filmIngestContext),
      analysisRunId:benchmarkId,
      snap,evidenceVersion:snap.evidenceVersion!,requestId
    });
    const verdict=compareSingleFramePrediction(prediction,eligible.reference);
    const record:SingleFrameBenchmarkRecord={
      benchmarkId,ownerId:uid,gameId:snap.gameId,snapId:snap.snapId,
      modelName:config.geminiDeepModel,analysisRunId:benchmarkId,
      referenceId:eligible.reference.referenceId,
      partition:eligible.reference.benchmarkPartition||'DEVELOPMENT',
      coachFormation:eligible.reference.formation,
      predictedFormation:prediction?.formation||'UNKNOWN',
      verdict:verdict.verdict,reason:verdict.reason,frameIndex:eligible.frame.index,
      frameGcsUri:eligible.frame.gcsUri,frameOffsetSeconds:eligible.frame.offsetFromSnapSeconds,
      frameTimestampSeconds:eligible.frame.timestampSeconds,
      snapMomentSeconds:snap.snapMomentSeconds,evidenceVersion:snap.evidenceVersion??1,
      parsed:prediction!==null,prediction,createdAt:new Date().toISOString()
    };
    await FirestoreRepository.addSingleFrameBenchmark(uid,record);
    return res.status(201).json(record);
  }catch(err:any){
    console.error('[VQC one frame benchmark]',err?.name||'error');
    if(err?.httpStatus===409)return res.status(409).json({
      error:'O snap mudou durante o teste; a comparação não foi salva. A chamada pode ter consumido créditos.'
    });
    const mapped=asVertexInvocationError(err,'SINGLE_FRAME_BENCHMARK',config.geminiDeepModel,snap.snapId);
    if(mapped.errorCode==='VERTEX_QUOTA_EXHAUSTED')return sendAIError(res,mapped,'Quota do Vertex AI');
    return res.status(502).json({
      error:'Teste multimodal não concluído. Verifique os logs do Vertex AI; a chamada pode ter consumido créditos.',
      errorCode:'SINGLE_FRAME_INFERENCE_FAILED'
    });
  }finally{releaseExpensiveRouteSlot(uid);}
});
router.get('/snaps/:id/coach-formation-comparison',async(req:Request,res:Response)=>{
  try{
    const uid=req.user!.uid;
    const snap=await FirestoreRepository.getSnapById(uid,req.params.id);
    if(!snap)return res.status(404).json({error:'Snap not found'});
    const [references,runs]=await Promise.all([
      FirestoreRepository.getCoachFormationReferences(uid,snap.snapId),
      FirestoreRepository.getAnalysisRuns(uid,snap.snapId)
    ]);
    res.setHeader('Cache-Control','private, no-store');
    return res.json(buildFormationCoachComparison(snap,references,runs));
  }catch(err:any){
    console.error('[coach formation comparison]',err?.message||'Query failed');
    return res.status(500).json({error:'Failed to compare formation with coach reference'});
  }
});

// P7-G10.4: explicitly quarantined DEVELOPMENT ontology annotations.
// Does not write existing coachFormationReferences, SnapMaster or analytics.
router.get('/snaps/:id/formation-ontology-annotations',async(req:Request,res:Response)=>{
  const uid=req.user!.uid;
  try{
    const snap=await FirestoreRepository.getSnapById(uid,req.params.id);
    if(!snap)return res.status(404).json({error:'Snap não encontrado'});
    res.setHeader('Cache-Control','private, no-store');
    return res.json(await FirestoreRepository.getFormationOntologyDevelopmentAnnotations(uid,snap.snapId));
  }catch(err:any){
    console.error('[formation ontology list]',err?.name||'error');
    return res.status(500).json({error:'Falha ao carregar anotações de formação'});
  }
});
router.post('/snaps/:id/formation-ontology-annotations',async(req:Request,res:Response)=>{
  const uid=req.user!.uid;
  res.setHeader('Cache-Control','private, no-store');
  // Fail closed: never turn on a new Firestore writer through a branch merge alone.
  const project=process.env.GCP_PROJECT_ID||process.env.GOOGLE_CLOUD_PROJECT||'';
  if(process.env.VQC_P7G104_DEVELOPMENT_WRITES!=='true' ||
     !['analise-de-videos-vqc-staging','demo-vqc-offline-runner'].includes(project))
    return res.status(403).json({error:'Gravação experimental de formações desabilitada neste ambiente.',
      errorCode:'ONTOLOGY_WRITES_DISABLED'});
  try{
    const snap=await FirestoreRepository.getSnapById(uid,req.params.id);
    if(!snap)return res.status(404).json({error:'Snap não encontrado'});
    const verdict=assessFormationOntologySubmission(snap,req.body);
    if(!verdict.ok)return res.status(verdict.status).json({error:verdict.message,errorCode:verdict.code});
    const data:StoredFormationOntologyAnnotation={
      annotationId:`FOA-${crypto.randomUUID()}`,ownerId:uid,reviewerUid:uid,
      gameId:snap.gameId,snapId:snap.snapId,
      evidenceVersion:snap.evidenceVersion??1,
      snapMomentSeconds:verdict.data.expectedSnapMomentSeconds,
      data:verdict.data.annotation,createdAt:new Date().toISOString()
    };
    const saved=await FirestoreRepository.addFormationOntologyDevelopmentAnnotation(uid,data);
    return res.status(201).json(saved);
  }catch(err:any){
    console.error('[formation ontology append]',err?.name||'error');
    const status=[400,404,409,422].includes(err?.httpStatus)?err.httpStatus:500;
    return res.status(status).json({error:'Falha ao registrar formação: revise T=0 e evidência.',
      errorCode:status===409?'ONTOLOGY_STALE_EVIDENCE':status===422?'ONTOLOGY_DATASET_NOT_APPROVED':'ONTOLOGY_SAVE_FAILED'});
  }
});
router.get('/snaps/:id/coach-formation-references',async(req:Request,res:Response)=>{
 try{
  const uid=req.user!.uid,snap=await FirestoreRepository.getSnapById(uid,req.params.id);
  if(!snap)return res.status(404).json({error:'Snap not found'});
  res.setHeader('Cache-Control','private, no-store');
  return res.json(await FirestoreRepository.getCoachFormationReferences(uid,snap.snapId));
 }catch{return res.status(500).json({error:'Failed to get coach references'});}
});
router.post('/snaps/:id/coach-formation-references',async(req:Request,res:Response)=>{
 try{
  const uid=req.user!.uid,snap=await FirestoreRepository.getSnapById(uid,req.params.id);
  if(!snap)return res.status(404).json({error:'Snap not found'});
  const outcome=assessCoachFormationReference(snap,req.body);
  if(!outcome.ok)return res.status(outcome.status).json({error:outcome.message,errorCode:outcome.errorCode});
  const record:CoachFormationReference={...outcome.data,referenceId:`CFR-${crypto.randomUUID()}`,
   snapId:snap.snapId,gameId:snap.gameId,ownerId:uid,reviewerUid:uid,
   ...(req.user!.email?{reviewerEmail:req.user!.email}:{}),createdAt:new Date().toISOString()};
  const saved=await FirestoreRepository.addCoachFormationReference(uid,record);
  res.setHeader('Cache-Control','private, no-store');
  return res.status(201).json(saved);
 }catch(err:any){
  console.error('[coach reference]',err?.message||'Error');
  return res.status(err?.httpStatus===409?409:err?.httpStatus===404?404:500).json({
    error:err?.httpStatus===409?'Snap mudou durante a gravação. Recarregue antes de registrar.': 'Failed to create coach reference'
  });
 }
});

router.get('/snaps/:id/coach-tactical-references', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid, snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(await FirestoreRepository.getCoachTacticalReferences(uid, snap.snapId));
  } catch {
    return res.status(500).json({ error: 'Failed to get coach tactical references' });
  }
});

router.post('/snaps/:id/coach-tactical-references', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid, snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });
    const parsed = CoachTacticalReferenceInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid coach tactical reference payload', details: parsed.error.issues });
    const { passConcept, coverage, protection, partition } = parsed.data;
    const record: CoachTacticalReference = {
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: uid,
      evidenceVersion: snap.evidenceVersion ?? 1,
      passConcept: (passConcept as CoachTacticalReference['passConcept']) || null,
      coverage: (coverage as CoachTacticalReference['coverage']) || null,
      protection: (protection as CoachTacticalReference['protection']) || null,
      partition: partition === 'HOLDOUT' ? 'HOLDOUT' : 'DEVELOPMENT',
      provenance: 'COACH_VERIFIED_INDEPENDENT',
      createdAt: new Date().toISOString()
    };
    const saved = await FirestoreRepository.addCoachTacticalReference(uid, record);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(201).json(saved);
  } catch (err: any) {
    console.error('[coach tactical reference]', err?.message || 'Error');
    return res.status(500).json({ error: 'Failed to create coach tactical reference' });
  }
});
/**
 * Coach attests that the previously tagged T=0 is correct. Does not re-extract frames or
 * overwrite prior AI evidence. Stale frames are flagged for a separate re-extraction.
 */
router.post('/snaps/:id/confirm-snap-moment', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found', errorCode: 'SNAP_NOT_FOUND' });
    const expected = req.body?.expectedSnapMomentSeconds;
    const precheck = assessRecordedSnapMomentConfirmation(snap, expected, true);
    if (!precheck.ok) return res.status(precheck.httpStatus).json({ error: precheck.error, errorCode: precheck.errorCode });

    const media = await CloudStorageService.resolveSnapMediaBundle({
      userId: uid, snap,
      deps: {
        getClipWithAccessCheck: FirestoreRepository.getClipWithAccessCheck.bind(FirestoreRepository),
        getGameClips: FirestoreRepository.getClips.bind(FirestoreRepository)
      }
    });
    const decision = assessRecordedSnapMomentConfirmation(
      snap, expected,
      media.httpStatus === 200 && media.body.mediaStatus === 'PLAYABLE' && media.body.canConfirmSnapMoment === true
    );
    if (!decision.ok) return res.status(decision.httpStatus).json({ error: decision.error, errorCode: decision.errorCode });

    const updated = decision.alreadyConfirmed ? snap :
      await FirestoreRepository.updateSnap(uid, snap.snapId, decision.updates,
        'Coach confirmed previously registered T=0 after viewing the video, without changing timestamp.',
        req.user!.email || uid);
    if (!updated) return res.status(404).json({ error: 'Snap not found' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ snap: updated, alreadyConfirmed: decision.alreadyConfirmed, framesNeedRefresh: decision.framesNeedRefresh });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Snap moment confirmation failed', errorCode: 'SNAP_CONFIRMATION_FAILED' });
  }
});

/**
 * The coach tells which way the offense moves on the screen (UP/DOWN/LEFT/RIGHT, or UNKNOWN to clear it). It is a fact the coach
 * can see in one glance, and with it the agents and the server never have to guess the orientation. No AI call, no spend;
 * it applies to the NEXT analysis (what was read before keeps the orientation it was read with).
 */
router.post('/snaps/:id/offense-direction', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = OffenseDirectionSchema.safeParse(req.body?.direction);
    if (!parsed.success) return res.status(400).json({ error: 'direction must be UP, DOWN, LEFT, RIGHT or UNKNOWN', errorCode: 'OFFENSE_DIRECTION_INVALID' });
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found', errorCode: 'SNAP_NOT_FOUND' });
    const updated = await FirestoreRepository.updateSnap(uid, snap.snapId,
      { filmIngestContext: withOffenseDirection(snap.filmIngestContext, parsed.data) },
      `Coach declared the offense direction on screen: ${parsed.data}.`,
      req.user!.email || uid);
    if (!updated) return res.status(404).json({ error: 'Snap not found', errorCode: 'SNAP_NOT_FOUND' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ snap: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Could not save the offense direction', errorCode: 'OFFENSE_DIRECTION_FAILED' });
  }
});

/**
 * The coach records the pre-snap shell (1-HIGH / 2-HIGH / UNKNOWN) seen on a frame. The decision is appended to the record of the
 * CURRENT analysis execution; the Film Tagger and Tactical Analyst readings are never rewritten. No AI call, no spend.
 */
router.post('/snaps/:id/shell-review', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = ShellReviewRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid shell review', errorCode: 'SHELL_REVIEW_INVALID', issues: parsed.error.issues.map(i => i.message) });
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found', errorCode: 'SNAP_NOT_FOUND' });
    if (!snap.currentAnalysisRunId) return res.status(409).json({ error: 'Run the analysis first: the review is tied to an analysis execution', errorCode: 'SHELL_REVIEW_NO_RUN' });
    const evidenceVersion = snap.evidenceVersion ?? 1;
    const tactical = (await FirestoreRepository.getTacticalAnalyses(uid, snap.snapId))
      .find(t => t.analysisRunId === snap.currentAnalysisRunId && t.evidenceVersion === evidenceVersion);
    const reviewer = req.user!.email || uid;
    let shellReviews;
    try {
      shellReviews = recordShellReview({
        existing: snap.shellReviews, clipId: snap.clipId || snap.clipFile, snapId: snap.snapId,
        analysisRunId: snap.currentAnalysisRunId, evidenceVersion,
        taggerShell: snap.shellPre, tacticalText: tactical?.observedAction, request: parsed.data,
        reviewer, decidedAt: new Date().toISOString()
      });
    } catch (e: any) {
      return res.status(400).json({ error: 'Shell review rejected: ' + (e?.issues?.map((i: any) => i.message).join('; ') || e?.message), errorCode: 'SHELL_REVIEW_REJECTED' });
    }
    const updated = await FirestoreRepository.updateSnap(uid, snap.snapId, { shellReviews },
      `Coach recorded the pre-snap shell review: ${parsed.data.label}.`, reviewer);
    if (!updated) return res.status(404).json({ error: 'Snap not found', errorCode: 'SNAP_NOT_FOUND' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ snap: updated });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Could not save the shell review', errorCode: 'SHELL_REVIEW_FAILED' });
  }
});

/**
 * Explicitly slices the snap sub-clip and extracts 12 high-density JPEG frames using ffmpeg.
 */
router.post('/snaps/:id/extract-frames', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    let snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });

    const { clipStartSeconds, snapMomentSeconds, clipEndSeconds } = req.body || {};
    if (
      typeof clipStartSeconds === 'number' ||
      typeof snapMomentSeconds === 'number' ||
      typeof clipEndSeconds === 'number'
    ) {
      const updatedWindow = await FirestoreRepository.updateSnap(uid, snap.snapId, {
        clipStartSeconds: typeof clipStartSeconds === 'number' ? clipStartSeconds : snap.clipStartSeconds,
        snapMomentSeconds: typeof snapMomentSeconds === 'number' ? snapMomentSeconds : snap.snapMomentSeconds,
        clipEndSeconds: typeof clipEndSeconds === 'number' ? clipEndSeconds : snap.clipEndSeconds,
        ...(typeof snapMomentSeconds === 'number'
          ? { segmentationStatus: 'COACH_CONFIRMED' as const, snapMomentSource: 'COACH' as const }
          : {}),
        extractedFrames: [], // Clear existing frames so ensureSnapMediaExtracted re-runs ffmpeg
        mediaProcessingStatus: 'UPLOADED'
      });
      if (updatedWindow) snap = updatedWindow;
    } else {
      snap = { ...snap, extractedFrames: [], mediaProcessingStatus: 'UPLOADED' };
    }

    const result = await ensureSnapMediaExtracted(uid, snap);
    res.json({
      snap: result.snap,
      extractedFrames: result.snap.extractedFrames || []
    });
  } catch (err: any) {
    console.error('[extract-frames error]', err);
    const latestSnap = await FirestoreRepository.getSnapById(req.user!.uid, req.params.id);
    res.status(err.httpStatus || 422).json({
      error: err.message || 'Failed to extract snap frames',
      errorCode: err.errorCode || 'FRAME_EXTRACTION_FAILED',
      mediaError: latestSnap?.mediaError || null,
      snap: latestSnap
    });
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

/**
 * Retries media processing (ffprobe + sub-clip + 12 frames) for a snap whose mediaProcessingStatus is MEDIA_PROCESSING_FAILED.
 */
router.post('/snaps/:id/retry-media', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });

    const resetSnap = {
      ...snap,
      extractedFrames: [],
      mediaProcessingStatus: 'UPLOADED' as const
    };
    const result = await ensureSnapMediaExtracted(uid, resetSnap);
    res.json({
      snap: result.snap,
      clip: result.clip,
      extractedFrames: result.snap.extractedFrames || []
    });
  } catch (err: any) {
    const latestSnap = await FirestoreRepository.getSnapById(req.user!.uid, req.params.id);
    res.status(err.httpStatus || 422).json({
      error: err.message || 'Retry media processing failed',
      errorCode: err.errorCode || 'MEDIA_PROCESSING_FAILED',
      mediaError: latestSnap?.mediaError || null,
      snap: latestSnap
    });
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

/**
 * Returns V4 Signed GCS Read URLs (or authenticated API stream paths if local ADC cannot sign V4 URLs)
 * for private video playback, sliced snap sub-clip fallback, and all 12 extracted JPEG frames
 * without ever putting tokens in query strings.
 */
router.get('/snaps/:id/media-urls', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snapLookup = await FirestoreRepository.getSnapWithAccessCheck(uid, req.params.id);
    if (snapLookup.status === 'FORBIDDEN') {
      return res.status(403).json({
        error: 'Access denied: snap belongs to another user.',
        errorCode: 'MEDIA_ACCESS_DENIED',
        mediaStatus: 'ACCESS_DENIED'
      });
    }
    if (snapLookup.status === 'NOT_FOUND') {
      return res.status(404).json({
        error: 'Snap not found',
        errorCode: 'SNAP_NOT_FOUND',
        mediaStatus: 'FILE_NOT_FOUND'
      });
    }

    const bundle = await CloudStorageService.resolveSnapMediaBundle({
      userId: uid,
      snap: snapLookup.snap,
      deps: {
        getClipWithAccessCheck: FirestoreRepository.getClipWithAccessCheck.bind(FirestoreRepository),
        getGameClips: FirestoreRepository.getClips.bind(FirestoreRepository)
      }
    });

    res.setHeader('Cache-Control', 'private, no-store');
    return res.status(bundle.httpStatus).json(bundle.body);
  } catch (err: any) {
    return res.status(500).json({
      error: 'Failed to resolve snap media URLs',
      errorCode: 'MEDIA_URL_RESOLUTION_FAILED',
      mediaStatus: 'CONNECTION_ERROR'
    });
  }
});


/** Close broken private media responses; stream errors must never leave pending HTTP requests. */
function pipePrivateMediaWithFailureHandling(stream: NodeJS.ReadableStream, res: Response): void {
  stream.once('error', (error: Error) => {
    console.error('[VQC] Private GCS stream failed:', error?.name || 'stream_error');
    if (!res.headersSent) {
      res.status(502).json({error:'Media stream interrupted',errorCode:'MEDIA_STREAM_INTERRUPTED'});
    } else {
      res.destroy(error);
    }
  });
  res.once('close', () => {
    if (!res.writableEnded) {
      (stream as NodeJS.ReadableStream & {destroy?:()=>void}).destroy?.();
    }
  });
  stream.pipe(res);
}

/**
 * Authenticated HTTP Range streaming endpoint for a snap's sliced H.264 sub-clip (snapClipObjectPath).
 */
router.get('/snaps/:id/subclip/stream', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snapLookup = await FirestoreRepository.getSnapWithAccessCheck(uid, req.params.id);
    if (snapLookup.status === 'FORBIDDEN') {
      return res.status(403).json({
        error: 'Access denied: snap belongs to another user.',
        errorCode: 'MEDIA_ACCESS_DENIED'
      });
    }
    if (snapLookup.status === 'NOT_FOUND') {
      return res.status(404).json({
        error: 'Snap not found',
        errorCode: 'SNAP_NOT_FOUND'
      });
    }

    const snap = snapLookup.snap;
    if (!snap.snapClipObjectPath || !snap.snapClipObjectPath.trim()) {
      return res.status(404).json({
        error: 'Snap sub-clip is not available.',
        errorCode: 'SUBCLIP_NOT_FOUND'
      });
    }

    if (
      !CloudStorageService.isObjectPathOwnedByUser({
        storageObjectPath: snap.snapClipObjectPath,
        userId: uid,
        gameId: snap.gameId,
        snapId: snap.snapId
      })
    ) {
      return res.status(403).json({
        error: 'Access denied: snap sub-clip object path violates user/game scope.',
        errorCode: 'SUBCLIP_SCOPE_VIOLATION'
      });
    }

    const { stream, start, end, isRange, contentLength, totalSize, contentType } =
      await CloudStorageService.getFileStream({
        storageBucket: CloudStorageService.defaultStorageBucket(),
        storageObjectPath: snap.snapClipObjectPath,
        rangeHeader: req.headers.range
      });

    if (isRange) {
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': contentLength,
        'Content-Type': contentType || 'video/mp4',
        'Cache-Control': 'private, no-store'
      });
    } else {
      res.writeHead(200, {
        'Content-Length': totalSize,
        'Content-Type': contentType || 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store'
      });
    }

    pipePrivateMediaWithFailureHandling(stream, res);
  } catch (err: any) {
    const status = err.httpStatus || 500;
    if (status === 416) {
      res.setHeader('Content-Range', `bytes */${err.totalSize ?? 0}`);
    }
    return res.status(status).json({
      error: 'Sub-clip streaming error',
      errorCode: err.errorCode || 'SUBCLIP_STREAM_ERROR'
    });
  }
});

/**
 * Streams an extracted JPEG frame from private GCS for the High-Density Frame Strip UI.
 */
router.get('/snaps/:id/frames/:frameIndex', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snapLookup = await FirestoreRepository.getSnapWithAccessCheck(uid, req.params.id);
    if (snapLookup.status === 'FORBIDDEN') {
      return res.status(403).json({
        error: 'Access denied: snap belongs to another user.',
        errorCode: 'MEDIA_ACCESS_DENIED'
      });
    }
    if (snapLookup.status === 'NOT_FOUND') {
      return res.status(404).json({
        error: 'Snap not found',
        errorCode: 'SNAP_NOT_FOUND'
      });
    }

    const snap = snapLookup.snap;
    const idx = parseInt(req.params.frameIndex, 10);
    const frame = (snap.extractedFrames || []).find((f) => f.index === idx);
    if (!frame || !frame.storageObjectPath) {
      return res.status(404).json({
        error: 'Extracted frame not found',
        errorCode: 'FRAME_NOT_FOUND'
      });
    }

    if (
      !CloudStorageService.isObjectPathOwnedByUser({
        storageObjectPath: frame.storageObjectPath,
        userId: uid,
        gameId: snap.gameId,
        snapId: snap.snapId
      })
    ) {
      return res.status(403).json({
        error: 'Access denied: frame object path violates user/game scope.',
        errorCode: 'FRAME_SCOPE_VIOLATION'
      });
    }

    const { stream, totalSize, contentType } = await CloudStorageService.getFileStream({
      storageBucket: frame.storageBucket || CloudStorageService.defaultStorageBucket(),
      storageObjectPath: frame.storageObjectPath
    });

    res.writeHead(200, {
      'Content-Length': totalSize,
      'Content-Type': contentType || 'image/jpeg',
      'Cache-Control': 'private, max-age=3600'
    });
    pipePrivateMediaWithFailureHandling(stream, res);
  } catch (err: any) {
    const status = err.httpStatus || 500;
    return res.status(status).json({
      error: 'Frame streaming error',
      errorCode: err.errorCode || 'FRAME_STREAM_ERROR'
    });
  }
});

// ---------------- AI WORKFLOWS ----------------

// Agent 1: Film Tagger (precision/deep Vertex model) + independent Formation Verifier with real gs:// evidence
router.post('/snaps/:id/tag', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const rawSnap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!rawSnap) return res.status(404).json({ error: 'Snap not found' });

    const { snap, clip } = await ensureSnapMediaExtracted(uid, rawSnap);
    const config = await FirestoreRepository.getEngineConfig(uid);
    const runId = `RUN-${crypto.randomUUID()}`;

    const result = await GeminiAIService.runFilmTagger(snap, clip, {
      modelOverride: config.geminiDeepModel,
      analysisRunId: runId
    });

    await FirestoreRepository.addObservations(uid, result.observations);
    await FirestoreRepository.addAnalysisRun(uid, result.analysisRunRecord);
    await FirestoreRepository.addAnalysisRun(uid, result.formationVerifierRunRecord);
    let updated = await FirestoreRepository.updateSnap(
      uid,
      snap.snapId,
      {
        ...result.snapUpdates,
        currentAnalysisRunId: runId,
        firstMissingStage: 'TACTICAL_ANALYST',
        auditVerified: false,
        auditCompletionSource: 'INCOMPLETE',
        useInAnalytics: 'NO',
        analyticsWeight: 0,
        aiLineage: {
          ...(snap.aiLineage || {}),
          FILM_TAGGER: result.aiLineage,
          FORMATION_VERIFIER: result.formationVerifierLineage
        },
        aiLineageHistory: [
          ...(snap.aiLineageHistory || []),
          result.aiLineage,
          result.formationVerifierLineage
        ]
      },
      undefined,
      'AI_PIPELINE'
    );

    res.json({
      snap: updated,
      observations: result.observations,
      limitations: result.limitations,
      rawOutput: result.rawOutput,
      modelUsed: result.modelUsed,
      formationVerification: result.formationVerifier
    });
  } catch (err: any) {
    console.error('[Film Tagger Error]', err?.errorCode || err?.message || 'unknown');
    return sendAIError(res,err,'Film Tagger failed');
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

// Agent 2: Tactical Analyst (Vertex AI Gemini 2.5 Pro with 12 frames + observations)
router.post('/snaps/:id/analyze', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const rawSnap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!rawSnap) return res.status(404).json({ error: 'Snap not found' });

    const { snap } = await ensureSnapMediaExtracted(uid, rawSnap);
    const allObservations = await FirestoreRepository.getObservations(uid, snap.snapId);
    const expectedVersion = snap.evidenceVersion || 1;
    const validAiObservations = allObservations.filter(
      (o) =>
        o.source !== 'COACH_OBSERVATION' &&
        o.source !== 'LEGACY' &&
        o.evidenceVersion === expectedVersion &&
        Boolean(snap.currentAnalysisRunId) &&
        o.analysisRunId === snap.currentAnalysisRunId
    );

    if (validAiObservations.length === 0) {
      return res.status(400).json({
        error:
          'Snap has no AI Film Tagger observations for the current evidenceVersion/run. Please run Film Tagger first.'
      });
    }

    const config = await FirestoreRepository.getEngineConfig(uid);
    const activeRunId = snap.currentAnalysisRunId!;

    const result = await GeminiAIService.runTacticalAnalyst(snap, validAiObservations, {
      modelOverride: config.geminiDeepModel,
      analysisRunId: activeRunId
    });

    await FirestoreRepository.addTacticalAnalysis(uid, result.tacticalAnalysis);
    await FirestoreRepository.addAnalysisRun(uid, result.analysisRunRecord);
    const updated = await FirestoreRepository.updateSnap(
      uid,
      snap.snapId,
      {
        ...result.snapUpdates,
        currentAnalysisRunId: activeRunId,
        firstMissingStage: 'QC_VALIDATOR',
        auditVerified: false,
        auditCompletionSource: 'INCOMPLETE',
        useInAnalytics: 'NO',
        analyticsWeight: 0,
        aiLineage: {
          ...(snap.aiLineage || {}),
          TACTICAL_ANALYST: result.aiLineage
        },
        aiLineageHistory: [...(snap.aiLineageHistory || []), result.aiLineage]
      },
      undefined,
      'AI_PIPELINE'
    );

    res.json({
      snap: updated,
      tacticalAnalysis: result.tacticalAnalysis,
      modelUsed: result.modelUsed
    });
  } catch (err: any) {
    console.error('[Tactical Analyst Error]', err?.errorCode || err?.message || 'unknown');
    return sendAIError(res,err,'Tactical Analyst failed');
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

// Agent 3: QC Validator (Vertex AI Gemini 2.5 Pro with gs:// video + 12 frames + observations + hypothesis)
router.post('/snaps/:id/qc', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const rawSnap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!rawSnap) return res.status(404).json({ error: 'Snap not found' });

    const { snap, clip } = await ensureSnapMediaExtracted(uid, rawSnap);
    const expectedVersion = snap.evidenceVersion || 1;
    const allObservations = await FirestoreRepository.getObservations(uid, snap.snapId);
    const validAiObservations = allObservations.filter(
      (o) =>
        o.source !== 'COACH_OBSERVATION' &&
        o.source !== 'LEGACY' &&
        o.evidenceVersion === expectedVersion &&
        Boolean(snap.currentAnalysisRunId) &&
        o.analysisRunId === snap.currentAnalysisRunId
    );

    const analyses = await FirestoreRepository.getTacticalAnalyses(uid, snap.snapId);
    const validAnalyses = analyses.filter(
      (t) =>
        t.source !== 'COACH_MANUAL' &&
        t.source !== 'LEGACY' &&
        t.evidenceVersion === expectedVersion &&
        Boolean(snap.currentAnalysisRunId) &&
        t.analysisRunId === snap.currentAnalysisRunId
    );
    const latestAnalysis = validAnalyses[validAnalyses.length - 1];

    if (!latestAnalysis || validAiObservations.length === 0) {
      return res.status(400).json({
        error:
          'Snap has not undergone current-version Film Tagger and Tactical Analysis yet. Run prior stages first.'
      });
    }

    const activeRunId = snap.currentAnalysisRunId!;

    const config = await FirestoreRepository.getEngineConfig(uid);
    const result = await GeminiAIService.runQCValidator(
      snap,
      latestAnalysis,
      validAiObservations,
      clip,
      {
        modelOverride: config.geminiDeepModel,
        analysisRunId: activeRunId
      }
    );

    await FirestoreRepository.addQCReview(uid, result.qcReview);
    await FirestoreRepository.addAnalysisRun(uid, result.analysisRunRecord);
    let updated = await FirestoreRepository.updateSnap(
      uid,
      snap.snapId,
      {
        ...result.snapUpdates,
        currentAnalysisRunId: activeRunId,
        aiAnalysisStatus: 'AI_READY',
        auditVerified: false,
        auditCompletionSource: 'INCOMPLETE',
        firstMissingStage: 'COMPLETE',
        aiLineage: {
          ...(snap.aiLineage || {}),
          QC_VALIDATOR: result.aiLineage
        },
        aiLineageHistory: [...(snap.aiLineageHistory || []), result.aiLineage]
      },
      undefined,
      'AI_PIPELINE'
    );
    const qcReviewsAfter = await FirestoreRepository.getQCReviews(uid, snap.snapId);
    const strictVerification = AuditVerificationService.evaluateSnapAuditState({
      snap: updated!,
      clip,
      observations: allObservations,
      tacticalAnalyses: analyses,
      qcReviews: qcReviewsAfter
    });
    if (strictVerification.isEvidenceVerifiedAudited) {
      updated = await FirestoreRepository.updateSnap(
        uid,
        snap.snapId,
        {
          auditVerified: true,
          auditCompletionSource: 'AI_PIPELINE_AUDITED',
          isInconsistent: false,
          inconsistencyReason: undefined,
          firstMissingStage: 'COMPLETE'
        },
        undefined,
        'AI_PIPELINE'
      );
    }
    await FirestoreRepository.recomputeAnalytics(uid, snap.opponent);

    res.json({
      snap: updated,
      qcReview: result.qcReview,
      verification: strictVerification,
      modelUsed: result.modelUsed
    });
  } catch (err: any) {
    console.error('[QC Validator Error]', err?.errorCode || err?.message || 'unknown');
    return sendAIError(res,err,'QC Validator failed');
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

// Sequential Full Pipeline (Media -> Film Tagger -> Formation Verifier -> Tactical Analyst -> QC Validator)
router.post('/snaps/:id/full-pipeline', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const rawSnap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!rawSnap) return res.status(404).json({ error: 'Snap not found' });

    const { snap, clip } = await ensureSnapMediaExtracted(uid, rawSnap);
    const config = await FirestoreRepository.getEngineConfig(uid);
    const runId = `RUN-${crypto.randomUUID()}`;

    // 1. Film Tagger
    const tagResult = await GeminiAIService.runFilmTagger(snap, clip, {
      modelOverride: config.geminiDeepModel,
      analysisRunId: runId
    });
    await FirestoreRepository.addObservations(uid, tagResult.observations);
    await FirestoreRepository.addAnalysisRun(uid, tagResult.analysisRunRecord);
    await FirestoreRepository.addAnalysisRun(uid, tagResult.formationVerifierRunRecord);
    let currentSnap = (await FirestoreRepository.updateSnap(
      uid,
      snap.snapId,
      {
        ...tagResult.snapUpdates,
        currentAnalysisRunId: runId,
        firstMissingStage: 'TACTICAL_ANALYST',
        auditVerified: false,
        auditCompletionSource: 'INCOMPLETE',
        aiLineage: {
          ...(snap.aiLineage || {}),
          FILM_TAGGER: tagResult.aiLineage,
          FORMATION_VERIFIER: tagResult.formationVerifierLineage
        },
        aiLineageHistory: [
          ...(snap.aiLineageHistory || []),
          tagResult.aiLineage,
          tagResult.formationVerifierLineage
        ]
      },
      undefined,
      'AI_PIPELINE'
    ))!;

    // 2. Tactical Analyst
    const tacResult = await GeminiAIService.runTacticalAnalyst(
      currentSnap,
      tagResult.observations,
      {
        modelOverride: config.geminiDeepModel,
        analysisRunId: runId
      }
    );
    await FirestoreRepository.addTacticalAnalysis(uid, tacResult.tacticalAnalysis);
    await FirestoreRepository.addAnalysisRun(uid, tacResult.analysisRunRecord);
    currentSnap = (await FirestoreRepository.updateSnap(
      uid,
      snap.snapId,
      {
        ...tacResult.snapUpdates,
        currentAnalysisRunId: runId,
        firstMissingStage: 'QC_VALIDATOR',
        auditVerified: false,
        auditCompletionSource: 'INCOMPLETE',
        aiLineage: {
          ...(currentSnap.aiLineage || {}),
          TACTICAL_ANALYST: tacResult.aiLineage
        },
        aiLineageHistory: [...(currentSnap.aiLineageHistory || []), tacResult.aiLineage]
      },
      undefined,
      'AI_PIPELINE'
    ))!;

    // 3. QC Validator
    const qcResult = await GeminiAIService.runQCValidator(
      currentSnap,
      tacResult.tacticalAnalysis,
      tagResult.observations,
      clip,
      {
        modelOverride: config.geminiDeepModel,
        analysisRunId: runId
      }
    );
    await FirestoreRepository.addQCReview(uid, qcResult.qcReview);
    await FirestoreRepository.addAnalysisRun(uid, qcResult.analysisRunRecord);
    currentSnap = (await FirestoreRepository.updateSnap(
      uid,
      snap.snapId,
      {
        ...qcResult.snapUpdates,
        currentAnalysisRunId: runId,
        aiAnalysisStatus: 'AI_READY',
        auditVerified: false,
        auditCompletionSource: 'INCOMPLETE',
        firstMissingStage: 'COMPLETE',
        aiLineage: {
          ...(currentSnap.aiLineage || {}),
          QC_VALIDATOR: qcResult.aiLineage
        },
        aiLineageHistory: [...(currentSnap.aiLineageHistory || []), qcResult.aiLineage]
      },
      undefined,
      'AI_PIPELINE'
    ))!;

    // 4. Strict evidence certification — auditVerified is granted only after current-run artifacts are verified.
    const strictVerification = AuditVerificationService.evaluateSnapAuditState({
      snap: currentSnap,
      clip,
      observations: tagResult.observations,
      tacticalAnalyses: [tacResult.tacticalAnalysis],
      qcReviews: [qcResult.qcReview]
    });
    if (strictVerification.isEvidenceVerifiedAudited) {
      currentSnap = (await FirestoreRepository.updateSnap(
        uid,
        snap.snapId,
        {
          auditVerified: true,
          auditCompletionSource: 'AI_PIPELINE_AUDITED',
          firstMissingStage: 'COMPLETE',
          isInconsistent: false,
          inconsistencyReason: undefined
        },
        undefined,
        'AI_PIPELINE'
      ))!;
    }

    // 5. Deterministic Tendency & Vulnerability Recompute
    await FirestoreRepository.recomputeAnalytics(uid, currentSnap.opponent);

    res.json({
      snap: currentSnap,
      observations: tagResult.observations,
      formationVerification: tagResult.formationVerifier,
      tacticalAnalysis: tacResult.tacticalAnalysis,
      qcReview: qcResult.qcReview,
      verification: strictVerification
    });
  } catch (err: any) {
    console.error('[Full Pipeline Error]', err?.errorCode || err?.message || 'unknown');
    return sendAIError(res,err,'Full VQC pipeline execution failed');
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

// ---------------- VQC v6.2.1 EVIDENCE-VERIFIED AUDIT COMPLETION ----------------

// Single Snap Stage Verification State
router.get('/snaps/:id/audit-state', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });

    const [clip, observations, tacticalAnalyses, qcReviews] = await Promise.all([
      snap.clipId ? FirestoreRepository.getClipById(uid, snap.clipId) : Promise.resolve(null),
      FirestoreRepository.getObservations(uid, snap.snapId),
      FirestoreRepository.getTacticalAnalyses(uid, snap.snapId),
      FirestoreRepository.getQCReviews(uid, snap.snapId)
    ]);

    const verification = AuditVerificationService.evaluateSnapAuditState({
      snap,
      clip: clip || undefined,
      observations,
      tacticalAnalyses,
      qcReviews
    });

    res.json(verification);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to inspect snap audit state' });
  }
});

// Resume a single Snap from its first missing pipeline stage
router.post('/snaps/:id/resume-audit', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const result = await AuditVerificationService.resumeSnapFromFirstMissingStage(
      uid,
      req.params.id
    );
    await FirestoreRepository.recomputeAnalytics(uid, result.snap.opponent);
    res.json(result);
  } catch (err: any) {
    console.error('[Resume Snap Audit Error]', err?.errorCode || err?.message || 'unknown');
    return sendAIError(res,err,'Failed to resume snap audit');
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

// Inspect Game Audit Verification Status & Latest Job
router.get('/games/:id/audit-status', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const [reconciled, latestJob] = await Promise.all([
      AuditVerificationService.verifyAndReconcileGameAudit(uid, req.params.id, {
        materializeUnmappedClips: false
      }),
      FirestoreRepository.getLatestGameAuditJobForGame(uid, req.params.id)
    ]);
    res.json({
      summary: reconciled.summary,
      reconciledSnapIds: reconciled.reconciledSnapIds,
      unmappedClipsCreated: reconciled.unmappedClipsCreated,
      latestJob
    });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to inspect game audit status' });
  }
});

// Verify Audit (reconcile clip-to-snap mapping & stage artifacts without re-running AI).
// Every call also WRITES one new VERIFY_ONLY job document (see docs/VQC_AUDIT_JOBS.md), which then counts as the game's latest job.
router.post('/games/:id/verify-audit', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const result = await AuditVerificationService.runGameAuditJobStep(uid, req.params.id, {
      mode: 'VERIFY_ONLY'
    });
    res.json({
      ...result,
      message: `Audit verified: ${result.summary.auditedSnaps}/${result.summary.totalSnaps} snaps audited (${result.summary.validatedSnaps} full-weight validated), ${result.summary.mappedClips}/${result.summary.totalClips} clips mapped.`
    });
  } catch (err: any) {
    console.error('[Verify Audit Error]', err);
    res.status(500).json({ error: 'Failed to verify game audit' });
  }
});

// Force Validation / Complete Audit (small-batch continuation until all snaps reach terminal audited state)
router.post('/games/:id/complete-audit', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const batchSize = Number(req.body?.batchSize || 3);
    const jobId = req.body?.jobId as string | undefined;
    const result = await AuditVerificationService.runGameAuditJobStep(uid, req.params.id, {
      mode: 'COMPLETE_AUDIT',
      batchSize,
      jobId
    });
    res.json({
      ...result,
      processedSnapIds: result.processedInBatch,
      message: result.hasMore
        ? `Processed ${result.processedInBatch.length} snap(s) in batch (${result.summary.auditedSnaps}/${result.summary.totalSnaps} audited). Continuing next batch...`
        : `Audit completion finished: ${result.summary.auditedSnaps}/${result.summary.totalSnaps} snaps audited (${result.summary.validatedSnaps} full-weight validated, ${result.summary.failedSnaps} failed).`
    });
  } catch (err: any) {
    console.error('[Complete Audit Error]', err?.errorCode || err?.message || 'unknown');
    return sendAIError(res,err,'Failed to complete game audit');
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

// Retry Failed / Inconsistent Snaps from First Missing Stage
router.post('/games/:id/retry-failed', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const batchSize = Number(req.body?.batchSize || 3);
    const jobId = req.body?.jobId as string | undefined;
    const result = await AuditVerificationService.runGameAuditJobStep(uid, req.params.id, {
      mode: 'RETRY_FAILED',
      batchSize,
      jobId
    });
    res.json({
      ...result,
      processedSnapIds: result.processedInBatch,
      message: result.hasMore
        ? `Retried ${result.processedInBatch.length} snap(s) in batch (${result.summary.auditedSnaps}/${result.summary.totalSnaps} audited). Continuing...`
        : `Retry completed: ${result.summary.auditedSnaps}/${result.summary.totalSnaps} snaps audited (${result.summary.failedSnaps} failed).`
    });
  } catch (err: any) {
    console.error('[Retry Failed Audit Error]', err?.errorCode || err?.message || 'unknown');
    return sendAIError(res,err,'Failed to retry failed snaps');
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

// Batch analyze pending snaps in a game (delegates to durable small-batch Complete Audit engine)
router.post('/games/:id/analyze-pending', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) {
    return res.status(429).json({ error: slot.reason });
  }
  try {
    const batchSize = Number(req.body?.batchSize || 3);
    const jobId = req.body?.jobId as string | undefined;
    const result = await AuditVerificationService.runGameAuditJobStep(uid, req.params.id, {
      mode: 'COMPLETE_AUDIT',
      batchSize,
      jobId
    });
    res.json({
      ...result,
      processedSnapIds: result.processedInBatch,
      failedSnaps: result.summary.snapVerifications
        .filter((v) => v.isFailed)
        .map((v) => ({ snapId: v.snapId, error: v.lastError || 'Failed' })),
      message: result.hasMore
        ? `Processed ${result.processedInBatch.length} snap(s) in batch (${result.summary.auditedSnaps}/${result.summary.totalSnaps} audited).`
        : `Audit complete: ${result.summary.auditedSnaps}/${result.summary.totalSnaps} snaps audited (${result.summary.validatedSnaps} full-weight validated).`
    });
  } catch (err: any) {
    console.error('[Batch Analyze Error]', err);
    res.status(500).json({ error: 'Batch analysis failed' });
  } finally {
    releaseExpensiveRouteSlot(uid);
  }
});

// Recompute Analytics
router.post('/games/:id/recompute-tendencies', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const game = await FirestoreRepository.getGameById(uid, req.params.id);
    if (!game) return res.status(404).json({ error: 'Game not found' });

    await FirestoreRepository.recomputeAnalytics(uid, game.opponent);
    const tendencies = await FirestoreRepository.getTendencies(uid);
    res.json({ message: 'Tendencies & vulnerabilities recomputed', tendencies });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to recompute tendencies' });
  }
});

// ---------------- LINEAGE & OBSERVATIONS ----------------
router.get('/observations', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snapId = req.query.snapId as string | undefined;
    const gameId = req.query.gameId as string | undefined;
    let obs = await FirestoreRepository.getObservations(uid, snapId);
    if (gameId && !snapId) {
      const gameSnaps = await FirestoreRepository.getSnaps(uid, gameId);
      const snapIdSet = new Set(gameSnaps.map((s) => s.snapId));
      obs = obs.filter((o) => snapIdSet.has(o.snapId));
    }
    res.json(obs);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch observations' });
  }
});

router.post('/observations', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = CreateCoachObservationInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid observation payload: source/lineage fields and unknown properties are rejected.',
        details: parsed.error.issues
      });
    }
    const dto = parsed.data;
    const snap = await FirestoreRepository.getSnapById(uid, dto.snapId);
    if (!snap) {
      return res.status(404).json({ error: `Snap ${dto.snapId} not found` });
    }

    // P0-INT-02: Manual coach observations are explicitly tagged COACH_OBSERVATION
    // and never satisfy the AI_FILM_TAGGER pipeline stage.
    const obs: RawObservation = {
      observationId: dto.observationId || `OBS-${crypto.randomUUID()}`,
      snapId: dto.snapId,
      phase: dto.phase,
      unit: dto.unit,
      playerId: dto.playerId,
      observationType: dto.observationType,
      observedFact: dto.observedFact,
      confidence: dto.confidence,
      sourceAngle: dto.sourceAngle,
      analyst: req.user!.email || 'COACH',
      source: 'COACH_OBSERVATION',
      evidenceVersion: snap.evidenceVersion || 1,
      createdAt: new Date().toISOString()
    };

    await FirestoreRepository.addObservations(uid, [obs]);
    res.status(201).json(obs);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create observation' });
  }
});

router.get('/tactical', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snapId = req.query.snapId as string | undefined;
    const gameId = req.query.gameId as string | undefined;
    let analyses = await FirestoreRepository.getTacticalAnalyses(uid, snapId);
    if (gameId && !snapId) {
      const gameSnaps = await FirestoreRepository.getSnaps(uid, gameId);
      const snapIdSet = new Set(gameSnaps.map((s) => s.snapId));
      analyses = analyses.filter((t) => snapIdSet.has(t.snapId));
    }
    res.json(analyses);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch tactical analyses' });
  }
});

router.get('/qc', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snapId = req.query.snapId as string | undefined;
    const gameId = req.query.gameId as string | undefined;
    let reviews = await FirestoreRepository.getQCReviews(uid, snapId);
    if (gameId && !snapId) {
      const gameSnaps = await FirestoreRepository.getSnaps(uid, gameId);
      const snapIdSet = new Set(gameSnaps.map((s) => s.snapId));
      reviews = reviews.filter((q) => snapIdSet.has(q.snapId));
    }
    res.json(reviews);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch QC reviews' });
  }
});

router.get('/revisions', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snapId = req.query.snapId as string | undefined;
    const gameId = req.query.gameId as string | undefined;
    let revisions = await FirestoreRepository.getRevisionLog(uid, snapId);
    if (gameId && !snapId) {
      const gameSnaps = await FirestoreRepository.getSnaps(uid, gameId);
      const snapIdSet = new Set(gameSnaps.map((s) => s.snapId));
      revisions = revisions.filter((r) => snapIdSet.has(r.snapId));
    }
    res.json(revisions);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch revision log' });
  }
});

router.get('/analysis-runs', async (req: Request, res: Response) => {
  try {
    const snapId = req.query.snapId as string | undefined;
    const runs = await FirestoreRepository.getAnalysisRuns(req.user!.uid, snapId);
    res.json(runs);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch analysis runs' });
  }
});

// ---------------- PLAYERS ----------------
router.get('/players', async (req: Request, res: Response) => {
  try {
    const team = req.query.team as string | undefined;
    const players = await FirestoreRepository.getPlayers(req.user!.uid, team);
    res.json(players);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch players' });
  }
});

router.patch('/players/:key', async (req: Request, res: Response) => {
  try {
    const updated = await FirestoreRepository.updatePlayer(req.user!.uid, req.params.key, req.body);
    if (!updated) return res.status(404).json({ error: 'Player not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update player' });
  }
});

// ---------------- SPECIAL TEAMS ----------------
router.get('/st-snaps', async (req: Request, res: Response) => {
  try {
    const stSnaps = await FirestoreRepository.getSTSnaps(req.user!.uid);
    res.json(stSnaps);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch ST snaps' });
  }
});

router.post('/st-snaps', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = CreateSTSnapCoachInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid Special Teams snap payload.',
        details: parsed.error.issues
      });
    }
    const dto = parsed.data;
    if (dto.teamId && !(await callerMayUseTeam(req.user!, dto.teamId))) return respondTeamMembershipRequired(res);
    const stSnap: STSnapRecord = {
      stRecordId: dto.stRecordId || `ST-${crypto.randomUUID()}`,
      ownerId: uid,
      teamId: dto.teamId,
      snapId: dto.snapId,
      stType: dto.stType,
      kickType: dto.kickType,
      kickLocation: dto.kickLocation,
      hangTimeSeconds: dto.hangTimeSeconds,
      snapToPuntSeconds: dto.snapToPuntSeconds,
      snapHoldKickSeconds: dto.snapHoldKickSeconds,
      coverageAlignment: dto.coverageAlignment,
      gunnerAlignment: dto.gunnerAlignment,
      releaseResult: dto.releaseResult,
      laneDiscipline: dto.laneDiscipline,
      contain: dto.contain,
      fold: dto.fold,
      safetyValve: dto.safetyValve,
      firstContactYard: dto.firstContactYard,
      returnStructure: dto.returnStructure,
      returnTrack: dto.returnTrack,
      freeDefender: dto.freeDefender,
      interiorPush: dto.interiorPush,
      edgePressure: dto.edgePressure,
      result: dto.result || 'UNKNOWN',
      confidence: dto.confidence || 'MEDIUM',
      qcStatus: dto.qcStatus || 'REVIEW_REQUIRED',
      notes: dto.notes
    };
    const created = await FirestoreRepository.createSTSnap(uid, stSnap);
    res.status(201).json(created);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create ST snap' });
  }
});

router.patch('/st-snaps/:id', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const parsed = UpdateSTSnapCoachInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid Special Teams snap update payload.',
        details: parsed.error.issues
      });
    }
    const updated = await FirestoreRepository.updateSTSnap(uid, req.params.id, parsed.data);
    if (!updated) return res.status(404).json({ error: 'ST snap not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update ST snap' });
  }
});

// Operational, evidence-only specialist agents (external examples never enter denominators).
router.get('/agents/advance-scout/brief', async (req: Request, res: Response) => {
  try {
    const snaps = await FirestoreRepository.getSnaps(req.user!.uid);
    const opponent = typeof req.query.opponent === 'string' ? req.query.opponent : undefined;
    return res.json(buildAdvanceScoutBrief(snaps, opponent));
  } catch (err: any) { return res.status(500).json({ error: 'Scout brief failed' }); }
});
router.get('/agents/special-teams/brief', async (req: Request, res: Response) => {
  try { return res.json(buildSpecialTeamsBrief(await FirestoreRepository.getSTSnaps(req.user!.uid))); }
  catch (err: any) { return res.status(500).json({ error: 'Special Teams brief failed' }); }
});

// Optional specialist AI reasoning: authenticated, rate limited, evidence-constrained.
router.post('/agents/advance-scout/analyze', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) return res.status(429).json({ error: slot.reason });
  try {
    const snaps = await FirestoreRepository.getSnaps(uid);
    const opponent = typeof req.body?.opponent === 'string' ? req.body.opponent.slice(0,100) : undefined;
    const brief = buildAdvanceScoutBrief(snaps, opponent);
    const ids = brief.patterns.flatMap((p) => p.snapIds);
    const result = await GeminiAIService.runEvidenceSpecialist('SCOUT', brief, ids, uid);
    return res.json({ ...result, agent: 'ADVANCE_SCOUT', inputSampleN: brief.eligibleSnaps });
  } catch (err: any) { return res.status(422).json({ error: err.message || 'Scout inference unavailable' }); }
  finally { releaseExpensiveRouteSlot(uid); }
});
router.post('/agents/special-teams/analyze', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const slot = acquireExpensiveRouteSlot(uid);
  if (!slot.allowed) return res.status(429).json({ error: slot.reason });
  try {
    const brief = buildSpecialTeamsBrief(await FirestoreRepository.getSTSnaps(uid));
    const ids = brief.units.flatMap((u) => u.recordIds);
    const result = await GeminiAIService.runEvidenceSpecialist('SPECIAL_TEAMS', brief, ids, uid);
    return res.json({ ...result, agent: 'SPECIAL_TEAMS', inputSampleN: brief.eligibleN });
  } catch (err: any) { return res.status(422).json({ error: err.message || 'ST inference unavailable' }); }
  finally { releaseExpensiveRouteSlot(uid); }
});

// ---------------- TENDENCIES & ADVANCE SCOUT ----------------
router.get('/tendencies', async (req: Request, res: Response) => {
  try {
    const tendencies = await FirestoreRepository.getTendencies(req.user!.uid);
    res.json(tendencies);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch tendencies' });
  }
});

router.get('/vulnerabilities', async (req: Request, res: Response) => {
  try {
    const vulnerabilities = await FirestoreRepository.getVulnerabilities(req.user!.uid);
    res.json(vulnerabilities);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch vulnerabilities' });
  }
});

// Coach Copilot: deterministic, owner-scoped answers over the caller's own snaps,
// tendencies and vulnerabilities. No model call, no cross-tenant data.
router.post('/copilot/ask', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const [snaps, tendencies, vulnerabilities, games] = await Promise.all([
      FirestoreRepository.getSnaps(uid),
      FirestoreRepository.getTendencies(uid),
      FirestoreRepository.getVulnerabilities(uid),
      FirestoreRepository.getGames(uid)
    ]);
    res.setHeader('Cache-Control', 'private, no-store');
    const result = handleCopilotAsk(req.body, snaps, tendencies, vulnerabilities, games);
    if (result.status === 400) return res.status(400).json({ error: result.error });
    const asked = (req.body ?? {}) as Record<string, unknown>;
    const p = result.payload;
    appendCopilotQaLog({
      ownerId: uid,
      question: String(asked.question ?? ''),
      opponent: String(asked.opponent ?? ''),
      previousQuestion: typeof asked.previousQuestion === 'string' ? asked.previousQuestion : undefined,
      gameIds: Array.isArray(asked.gameIds) ? (asked.gameIds as string[]) : undefined,
      answer: {
        answerText: p.answerText, keyMetric: p.keyMetric, tacticalBreakdown: p.tacticalBreakdown, supportingSnapIds: p.supportingSnapIds,
        suggestedQuestions: p.suggestedQuestions, mascotMood: p.mascotMood, scope: p.scope
      }
    });
    return res.json(result.payload);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to answer copilot question' });
  }
});

router.get('/game-plan', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const opponent = req.query.opponent as string | undefined;
    const [allSnaps, tendencies, vulnerabilities] = await Promise.all([
      FirestoreRepository.getSnaps(uid),
      FirestoreRepository.getTendencies(uid),
      FirestoreRepository.getVulnerabilities(uid)
    ]);

    const gamePlan = GamePlanEngine.generateGamePlan(allSnaps, tendencies, vulnerabilities, opponent);
    res.json(gamePlan);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to generate game plan' });
  }
});

// Custom Pattern Lab
router.post('/pattern-lab/evaluate', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const { conditionField, conditionValue, outcomeField, outcomeValue } = req.body || {};
    if (
      !TendencyEngine.ALLOWED_PATTERN_LAB_DIMENSIONS.includes(conditionField) ||
      !TendencyEngine.ALLOWED_PATTERN_LAB_DIMENSIONS.includes(outcomeField)
    ) {
      return res.status(400).json({
        error: `Invalid Pattern Lab dimension: "${String(conditionField)}" or "${String(outcomeField)}" is not an allowed football analytics dimension.`
      });
    }
    const [snaps, rules, config] = await Promise.all([
      FirestoreRepository.getSnaps(uid),
      FirestoreRepository.getRuleLibrary(uid),
      FirestoreRepository.getEngineConfig(uid)
    ]);

    const result = TendencyEngine.evaluateCustomPattern(
      snaps,
      conditionField,
      conditionValue,
      outcomeField,
      outcomeValue,
      rules,
      config
    );

    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to evaluate custom pattern' });
  }
});

// ---------------- RULE LIBRARY & CONFIG ----------------
router.get('/rule-library', async (req: Request, res: Response) => {
  try {
    const rules = await FirestoreRepository.getRuleLibrary(req.user!.uid);
    res.json(rules);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch rule library' });
  }
});

router.patch('/rule-library/:id', async (req: Request, res: Response) => {
  try {
    const updated = await FirestoreRepository.updateRule(req.user!.uid, req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Rule not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update rule' });
  }
});

router.get('/engine-config', async (req: Request, res: Response) => {
  try {
    const config = await FirestoreRepository.getEngineConfig(req.user!.uid);
    res.json(config);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch engine config' });
  }
});

router.patch('/engine-config', async (req: Request, res: Response) => {
  try {
    const updated = await FirestoreRepository.updateEngineConfig(req.user!.uid, req.body);
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to update engine config' });
  }
});

// ---------------- EXPORTS ----------------
router.get('/export/v4', async (req: Request, res: Response) => {
  try {
    const allData = await FirestoreRepository.getAllData(req.user!.uid);
    const buffer = ExcelExportService.generateV4Workbook({
      snaps: allData.snaps,
      rawObservations: allData.rawObservations,
      tacticalAnalyses: allData.tacticalAnalyses,
      revisionLog: allData.revisionLog,
      players: allData.players,
      tendencies: allData.tendencies,
      vulnerabilities: allData.vulnerabilities,
      stSnaps: allData.stSnaps
    }, resolveLocale(req.query.locale));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="VQC_v4_Universal_Scout_Schema.xlsx"');
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to export V4 workbook' });
  }
});

router.get('/export/v5', async (req: Request, res: Response) => {
  try {
    const allData = await FirestoreRepository.getAllData(req.user!.uid);
    const buffer = ExcelExportService.generateV5Workbook({
      snaps: allData.snaps,
      rawObservations: allData.rawObservations,
      tacticalAnalyses: allData.tacticalAnalyses,
      revisionLog: allData.revisionLog,
      players: allData.players,
      tendencies: allData.tendencies,
      vulnerabilities: allData.vulnerabilities,
      stSnaps: allData.stSnaps,
      engineConfig: allData.engineConfig,
      ruleLibrary: allData.ruleLibrary
    }, resolveLocale(req.query.locale));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="VQC_v5_Automated_Tendency_GamePlan_Engine.xlsx"');
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to export V5 workbook' });
  }
});

router.get('/export/json', async (req: Request, res: Response) => {
  try {
    const allData = await FirestoreRepository.getAllData(req.user!.uid);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="VQC_Full_Database_Backup.json"');
    res.send(JSON.stringify(allData, null, 2));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to export JSON backup' });
  }
});

// ---------------- STORAGE DIAGNOSTICS & CONFIG ----------------
router.get('/storage/status', (req: Request, res: Response) => {
  const origin = req.headers.origin || (req.headers.host ? `${req.protocol}://${req.headers.host}` : undefined);
  const status = CloudStorageService.getStatus(origin);
  res.json(status);
});

// ---------------- CLIPS & DIRECT RESUMABLE UPLOAD ----------------
router.get('/clips', async (req: Request, res: Response) => {
  try {
    const gameId = req.query.gameId as string | undefined;
    const clips = await FirestoreRepository.getClips(req.user!.uid, gameId);
    res.json(clips);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch clips' });
  }
});

router.get('/clips/:id', async (req: Request, res: Response) => {
  try {
    const clip = await FirestoreRepository.getClipById(req.user!.uid, req.params.id);
    if (!clip) return res.status(404).json({ error: 'Clip not found' });
    res.json(clip);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch clip' });
  }
});

/**
 * Initiates direct browser-to-GCS resumable upload session.
 * Backend creates/authorizes session and writes PENDING ClipRecord to Firestore.
 */
router.post('/clips/initiate-resumable-upload', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const upload=validateInitiateUploadP03(req.body);
  if(!upload.ok)return res.status(400).json({
    error:'Arquivo de vídeo inválido: confira extensão, MIME e tamanho.',
    errorCode:upload.code
  });
  const {gameId,originalFilename,mimeType,sizeBytes,teamId,opponentId,filmIngestContext}=upload.data;
  const parsedFilmContext = filmIngestContext === undefined ? null : FilmIngestContextSchema.safeParse(filmIngestContext);
  if (parsedFilmContext && !parsedFilmContext.success) return res.status(400).json({ error:'Invalid film ingest context', details:parsedFilmContext.error.issues });
  if (teamId && !(await callerMayUseTeam(req.user!, teamId))) return respondTeamMembershipRequired(res);

  const game = await FirestoreRepository.getGameById(uid, gameId);
  if (!game) {
    return res.status(404).json({ error: `Game ${gameId} not found` });
  }

  const clipId = `CLIP-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
  const cleanFilename = originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const reqOrigin =
    req.headers.origin || (req.headers.host ? `${req.protocol}://${req.headers.host}` : undefined);

  try {
    const session = await CloudStorageService.createResumableUploadSession({
      userId: uid,
      teamId: teamId || game.teamId || 'default-team',
      opponentId: opponentId || game.opponent,
      gameId,
      clipId,
      originalFilename: cleanFilename,
      mimeType,
      sizeBytes,
      requestOrigin: reqOrigin
    });

    const now = new Date().toISOString();
    const clipRecord: ClipRecord = {
      clipId,
      gameId,
      ownerId: uid,
      teamId: teamId || game.teamId || 'default-team',
      opponentId: opponentId || game.opponent,
      filename: cleanFilename,
      originalFilename,
      mimeType,
      sizeBytes,
      ...(parsedFilmContext?.success?{filmIngestContext:parsedFilmContext.data}:{}),
      storageBucket: session.storageBucket,
      storageObjectPath: session.storageObjectPath,
      gcsUri: session.gcsUri,
      uploadStatus: 'PENDING',
      analysisStatus: 'NOT_STARTED',
      resumableUploadUrl: session.uploadUrl,
      createdAt: now,
      updatedAt: now
    };

    await FirestoreRepository.createClip(uid, clipRecord);

    res.status(201).json({
      clip: clipRecord,
      uploadUrl: session.uploadUrl,
      storageBucket: session.storageBucket,
      storageObjectPath: session.storageObjectPath,
      gcsUri: session.gcsUri
    });
  } catch (err: any) {
    console.error(
      JSON.stringify({
        event: 'INITIATE_RESUMABLE_UPLOAD_ERROR',
        clipId,
        gameId,
        errorType: err?.name || 'UPLOAD_INITIATION_ERROR'
      })
    );
    res.status(500).json({ error: 'Failed to initiate resumable upload session' });
  }
});

/**
 * Finalizes direct upload after GCS confirms 200/201.
 * 1. Verifies object presence and non-zero size in GCS (UPLOADED).
 * 2. Idempotently creates or retrieves the initial unanalyzed SnapMaster record (never duplicates snaps or increments counters twice).
 * 3. Runs executeSnapMediaProcessing (PROCESSING_MEDIA -> MEDIA_READY | MEDIA_PROCESSING_FAILED | PROCESSING_REQUIRES_ASYNC_WORKER).
 *    Never marks failed media processing as READY.
 */
router.post('/clips/:id/finalize-upload', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const clip = await FirestoreRepository.getClipById(uid, req.params.id);
  if (!clip) return res.status(404).json({ error: 'Clip not found' });

  try {
    // 1. Verify object presence in GCS (Fast UPLOAD FINALIZATION boundary)
    const verified = await CloudStorageService.finalizeUpload({
      clipId: clip.clipId,
      storageBucket: clip.storageBucket,
      storageObjectPath: clip.storageObjectPath,
      mimeType: clip.mimeType
    });

    let updatedClip = (await FirestoreRepository.updateClip(uid, clip.clipId, {
      uploadStatus: 'UPLOADED',
      mediaProcessingStatus: 'UPLOADED',
      analysisStatus: 'UPLOADED',
      sizeBytes: verified.sizeBytes || clip.sizeBytes,
      uploadedBytes: verified.sizeBytes || clip.sizeBytes,
      gcsUri: verified.gcsUri
    }))!;

    // 2. Idempotently create or retrieve the initial unanalyzed SnapMaster record (ZERO fabricated football values)
    const game = await FirestoreRepository.getGameById(uid, clip.gameId);
    const opponent = game ? game.opponent : 'Opponent';
    const targetUnit = game ? game.targetUnit : 'DEFENSE';

    const ensured = await FirestoreRepository.ensureInitialSnapForClip({
      ownerId: uid,
      clip: updatedClip,
      opponent,
      targetUnit
    });
    let snap = ensured.snap;

    // 3. Separate MEDIA PROCESSING boundary (ffprobe + sub-clip + 12 clamped frames)
    try {
      const processed = await executeSnapMediaProcessing(uid, updatedClip, snap);
      updatedClip = processed.clip;
      snap = processed.snap;

      res.json({
        clip: updatedClip,
        snap,
        message: 'Video upload confirmed in Google Cloud Storage and 12 coaching frames extracted (MEDIA_READY).'
      });
    } catch (mediaErr: any) {
      console.error(
        JSON.stringify({
          event: 'MEDIA_PROCESSING_FAILED_ON_FINALIZE',
          clipId: clip.clipId,
          snapId: snap.snapId,
          errorCode: mediaErr.errorCode || 'MEDIA_PROCESSING_FAILED',
          failedStage: mediaErr.failedStage || 'FRAME_EXTRACTION',
          errorType: mediaErr?.name || 'MEDIA_PROCESSING_ERROR'
        })
      );

      // Re-fetch persisted failure states (NEVER mark READY on failure!)
      updatedClip = (await FirestoreRepository.getClipById(uid, clip.clipId)) || updatedClip;
      snap = (await FirestoreRepository.getSnapById(uid, snap.snapId)) || snap;

      res.json({
        clip: updatedClip,
        snap,
        message: `Upload confirmed in GCS; media processing ended with status ${snap.mediaProcessingStatus}. See mediaError.errorCode for troubleshooting.`
      });
    }
  } catch (err: any) {
    console.error(
      JSON.stringify({
        event: 'FINALIZE_UPLOAD_ERROR',
        clipId: clip.clipId,
        errorType: err?.name || 'FINALIZE_ERROR'
      })
    );

    const mediaError = {
      errorCode: err.errorCode || 'GCS_FINALIZE_FAILED',
      errorMessage: 'Failed to verify upload in Google Cloud Storage',
      failedStage: err.failedStage || 'GCS_FINALIZE',
      retryable: true,
      failedAt: new Date().toISOString()
    };

    await FirestoreRepository.updateClip(uid, clip.clipId, {
      uploadStatus: 'FAILED',
      mediaProcessingStatus: 'MEDIA_PROCESSING_FAILED',
      analysisStatus: 'FAILED',
      errorMessage: mediaError.errorMessage,
      mediaError
    });

    res.status(err.httpStatus || 500).json({
      error: mediaError.errorMessage,
      errorCode: mediaError.errorCode,
      mediaError
    });
  }
});

// Local storage mode only: see server/routes/localUpload.ts
router.put('/local-upload/:clipId', (req: Request, res: Response) =>
  handleLocalUploadChunk(req, res, { getClipWithAccessCheck: FirestoreRepository.getClipWithAccessCheck.bind(FirestoreRepository) }));

/**
 * Returns V4 signed URL (or authenticated stream URL fallback) for private playback without making bucket public
 */
router.get('/clips/:id/playback-url', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const clipLookup = await FirestoreRepository.getClipWithAccessCheck(uid, req.params.id);
    if (clipLookup.status === 'FORBIDDEN') {
      return res.status(403).json({
        error: 'Access denied: clip belongs to another user.',
        errorCode: 'MEDIA_ACCESS_DENIED'
      });
    }
    if (clipLookup.status === 'NOT_FOUND') {
      return res.status(404).json({
        error: 'Clip not found',
        errorCode: 'CLIP_NOT_FOUND'
      });
    }

    const clip = clipLookup.clip;
    if (
      !CloudStorageService.isLocalMediaBucket(clip.storageBucket) &&
      !CloudStorageService.isObjectPathOwnedByUser({
        storageObjectPath: clip.storageObjectPath,
        userId: uid
      })
    ) {
      return res.status(403).json({
        error: 'Access denied: clip object path violates user namespace.',
        errorCode: 'CLIP_PATH_SCOPE_VIOLATION'
      });
    }

    const url = await CloudStorageService.getPlaybackUrl({
      clipId: clip.clipId,
      storageBucket: clip.storageBucket,
      storageObjectPath: clip.storageObjectPath,
      expiresInMinutes: 30
    });
    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ playbackUrl: url, clipId: clip.clipId });
  } catch (err: any) {
    res.status(err.httpStatus || 500).json({ error: 'Failed to generate playback URL' });
  }
});

/**
 * Authenticated streaming proxy with RFC 9110 HTTP byte range support for scrub / frame stepping
 */
router.get('/clips/:id/stream', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    let clip: ClipRecord | undefined;
    const clipLookup = await FirestoreRepository.getClipWithAccessCheck(uid, req.params.id);
    if (clipLookup.status === 'FOUND') {
      clip = clipLookup.clip;
    } else if (clipLookup.status === 'FORBIDDEN') {
      return res.status(403).json({
        error: 'Access denied: clip belongs to another user.',
        errorCode: 'MEDIA_ACCESS_DENIED'
      });
    } else {
      return res.status(404).json({
        error: 'Clip not found',
        errorCode: 'CLIP_NOT_FOUND'
      });
    }
    // Local-disk media is confined to VQC_LOCAL_MEDIA_ROOT when it is served (CloudStorageService), so the
    // user-namespace path rule below applies to every other clip, with no path-shape exemptions.
    const isLocalClip = CloudStorageService.isLocalMediaBucket(clip.storageBucket);
    if (!isLocalClip && !CloudStorageService.isObjectPathOwnedByUser({ storageObjectPath: clip.storageObjectPath, userId: uid })) {
      return res.status(403).json({
        error: 'Access denied: clip object path violates user namespace.',
        errorCode: 'CLIP_PATH_SCOPE_VIOLATION'
      });
    }
    const compatibility = CloudStorageService.evaluateBrowserVideoCompatibility({
      mimeType: clip.mimeType,
      videoCodec: clip.videoCodec,
      filename: clip.originalFilename || clip.filename
    });
    if (!compatibility.compatible) {
      return res.status(415).json({
        error:
          compatibility.reason ||
          'Video format or codec is incompatible with browser playback.',
        errorCode: 'UNSUPPORTED_VIDEO_FORMAT',
        mediaStatus: 'UNSUPPORTED_FORMAT'
      });
    }

    const { stream, start, end, isRange, contentLength, totalSize, contentType } =
      await CloudStorageService.getFileStream({
        storageBucket: clip.storageBucket,
        storageObjectPath: clip.storageObjectPath,
        rangeHeader: req.headers.range
      });

    if (isRange) {
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': contentLength,
        'Content-Type': contentType || clip.mimeType || 'video/mp4',
        'Cache-Control': 'private, no-store'
      });
    } else {
      res.writeHead(200, {
        'Content-Length': totalSize,
        'Content-Type': contentType || clip.mimeType || 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, no-store'
      });
    }

    pipePrivateMediaWithFailureHandling(stream, res);
  } catch (err: any) {
    const status = err.httpStatus || 500;
    if (status === 416) {
      res.setHeader('Content-Range', `bytes */${err.totalSize ?? 0}`);
    }
    return res.status(status).json({
      error: 'Streaming error',
      errorCode: err.errorCode || 'CLIP_STREAM_ERROR'
    });
  }
});

router.delete('/clips/:id', async (req: Request, res: Response) => {
  try {
    const success = await FirestoreRepository.deleteClip(req.user!.uid, req.params.id);
    if (!success) return res.status(404).json({ error: 'Clip not found' });
    res.json({ message: 'Clip deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to delete clip' });
  }
});

// ---------------- CLEAR WORKSPACE ----------------
router.post('/db/clear', async (req: Request, res: Response) => {
  try {
    await FirestoreRepository.clearOwnerData(req.user!.uid);
    res.json({ message: 'Workspace cleared in Firestore.' });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to clear workspace' });
  }
});

router.post('/db/migrate', async (req: Request, res: Response) => {
  try {
    const { MigrationService } = await import('../db/migrationService');
    const dryRun = req.body?.dryRun !== false;
    const report = await MigrationService.runFirestoreMigration({
      ownerId: req.user!.uid,
      dryRun
    });
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to run Firestore schema migration' });
  }
});


// ---------------------------------------------------------------------------
// Multi-Tenant Teams, Playbooks & Formation Counter-Matrix Routes
// ---------------------------------------------------------------------------

router.get('/teams/:teamId', requireAuth, requireTeamAuth(), async (req: Request, res: Response) => {
  try {
    const team = await FirestoreRepository.getTeam(req.params.teamId);
    if (!team) {
      return res.status(404).json({ error: 'Team not found' });
    }
    res.json(team);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch team' });
  }
});

router.get('/me/teams', requireAuth, async (req: Request, res: Response) => {
  try {
    const memberships = await FirestoreRepository.listTeamMembershipsForUser(req.user!.uid);
    const teams = await Promise.all(memberships.map(async (membership) => {
      const team = await FirestoreRepository.getTeam(membership.teamId);
      return team ? { team, membership } : null;
    }));
    res.json(teams.filter((entry): entry is NonNullable<typeof entry> => entry !== null));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch teams.' });
  }
});

router.post('/teams', requireAuth, async (req: Request, res: Response) => {
  try {
    const parsed = CreateTeamInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid team payload', details: parsed.error.issues });
    }
    const createdAt = new Date().toISOString();
    const team: Team = {
      ...parsed.data,
      teamId: crypto.randomUUID(),
      masterUserId: req.user!.uid,
      createdAt
    };

    const membership: TeamMembership = {
      membershipId: 'MEM-' + team.teamId + '-' + req.user!.uid,
      teamId: team.teamId,
      userId: req.user!.uid,
      email: req.user!.email || (req.user!.uid + '@vqc.local'),
      role: 'HEAD_COACH',
      status: 'ACTIVE',
      joinedAt: createdAt
    };
    await FirestoreRepository.createTeamWithMaster(team, membership);

    res.status(201).json(team);
  } catch (err: any) {
    sendRouteError(res, err, 'Failed to create team');
  }
});

router.patch(
  '/teams/:teamId',
  requireAuth,
  requireTeamAuth(['HEAD_COACH']),
  requireTeamMaster(),
  async (req: Request, res: Response) => {
    const parsed = UpdateTeamIdentityInputSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid team identity payload.' });
    try {
      const team = await FirestoreRepository.updateTeamIdentity(req.params.teamId, parsed.data, req.user!.uid);
      if (!team) return res.status(404).json({ error: 'Team not found.' });
      return res.json(team);
    } catch (err: any) {
      return sendRouteError(res, err, 'Failed to update team identity.');
    }
  }
);

router.post(
  '/teams/:teamId/master-claim',
  requireAuth,
  requireTeamAuth(['HEAD_COACH']),
  async (req: Request, res: Response) => {
    try {
      const team = await FirestoreRepository.claimTeamMaster(req.params.teamId, req.user!.uid);
      if (!team) return res.status(409).json({ error: 'Team master was already claimed or this account is not eligible.' });
      return res.json(team);
    } catch (err: any) {
      return sendRouteError(res, err, 'Failed to claim team master.');
    }
  }
);

router.get('/teams/:teamId/memberships', requireAuth, requireTeamAuth(), async (req: Request, res: Response) => {
  try {
    const memberships = await FirestoreRepository.getTeamMemberships(req.params.teamId);
    // Only team managers see who is who; every other role gets the roster shape without e-mails or user ids.
    const canSeeContacts = req.teamContext?.role === 'HEAD_COACH' || req.teamContext?.role === 'COORDINATOR';
    res.json(canSeeContacts ? memberships : memberships.map((m) => ({ ...m, email: '', userId: '' })));
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch memberships' });
  }
});

router.post(
  '/teams/:teamId/memberships/roles',
  requireAuth,
  requireTeamAuth(['HEAD_COACH']),
  requireTeamMaster(),
  async (req: Request, res: Response) => {
    try {
      const parsed = UpdateTeamStaffRoleInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid role update payload', details: parsed.error.issues });
      }

      if (parsed.data.role === 'HEAD_COACH') {
        return res.status(400).json({ error: 'Transfer team ownership to assign another HEAD_COACH.' });
      }
      const membership = await FirestoreRepository.updateTeamMembershipRole({
        teamId: req.params.teamId,
        targetUserId: parsed.data.targetUserId,
        role: parsed.data.role as Exclude<TeamMembership['role'], 'HEAD_COACH'>,
        unit: parsed.data.unit,
        masterUserId: req.user!.uid
      });

      if (!membership) {
        return res.status(404).json({ error: 'Active team member not found.' });
      }
      res.json(membership);
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to update member role' });
    }
  }
);

router.get('/teams/:teamId/invitations', requireAuth, requireTeamAuth(['HEAD_COACH']), requireTeamMaster(), async (req, res) => {
  try {
    const invitation = await FirestoreRepository.getActiveTeamInvitation(req.params.teamId, req.user!.uid);
    if (!invitation) return res.json(null);
    return res.json({ invitationId: invitation.invitationId, createdAt: invitation.createdAt, expiresAt: invitation.expiresAt, useCount: invitation.useCount });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to load invitation status.' });
  }
});

router.post('/teams/:teamId/invitations', requireAuth, requireTeamAuth(['HEAD_COACH']), requireTeamMaster(), async (req, res) => {
  try {
    const { token, invitation } = createTeamInvitationPayload({ teamId: req.params.teamId, createdBy: req.user!.uid });
    await FirestoreRepository.createTeamInvitation(invitation, req.user!.uid);
    return res.status(201).json({ token, invitePath: `/?invite=${encodeURIComponent(token)}`, createdAt: invitation.createdAt, expiresAt: invitation.expiresAt });
  } catch (err: any) {
    return sendRouteError(res, err, 'Failed to create invitation.');
  }
});

router.delete('/teams/:teamId/invitations', requireAuth, requireTeamAuth(['HEAD_COACH']), requireTeamMaster(), async (req, res) => {
  try {
    await FirestoreRepository.revokeTeamInvitation(req.params.teamId, req.user!.uid, new Date());
    return res.json({ revoked: true });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to revoke invitation.' });
  }
});

router.post('/team-invitations/:token/accept', requireAuth, async (req, res) => {
  try {
    const membership = await FirestoreRepository.acceptTeamInvitation(
      hashInvitationToken(req.params.token),
      {
        membershipId: '', teamId: '', userId: req.user!.uid, email: req.user!.email || '',
        role: 'COORDINATOR', status: 'ACTIVE', joinedAt: new Date().toISOString()
      },
      new Date()
    );
    const team = await FirestoreRepository.getTeam(membership.teamId);
    if (!team) return res.status(404).json({ error: 'Invitation is invalid, expired, or revoked.' });
    return res.json({ team, membership });
  } catch (err: any) {
    return res.status(err.httpStatus || 404).json({ error: 'Invitation is invalid, expired, or revoked.' });
  }
});

router.post('/teams/:teamId/ownership-transfers', requireAuth, requireTeamAuth(['HEAD_COACH']), requireTeamMaster(), async (req, res) => {
  const parsed = CreateOwnershipTransferInputSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid ownership transfer payload.' });
  const now = new Date();
  const transfer: TeamOwnershipTransfer = {
    transferId: crypto.randomUUID(), teamId: req.params.teamId, fromUserId: req.user!.uid,
    toUserId: parsed.data.targetUserId, createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString()
  };
  try {
    await FirestoreRepository.createOwnershipTransfer(transfer);
    return res.status(201).json(transfer);
  } catch (err: any) {
    return sendRouteError(res, err, 'Failed to request ownership transfer.');
  }
});

router.get('/me/ownership-transfers', requireAuth, async (req, res) => {
  try {
    const transfers = await FirestoreRepository.getOwnershipTransfersForUser(req.user!.uid);
    const items = await Promise.all(transfers.map(async (transfer) => ({
      transfer,
      team: await FirestoreRepository.getTeam(transfer.teamId)
    })));
    return res.json(items.filter((item) => item.team !== null));
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to load ownership transfers.' });
  }
});

router.post('/ownership-transfers/:transferId/accept', requireAuth, async (req, res) => {
  try {
    const team = await FirestoreRepository.acceptOwnershipTransfer(req.params.transferId, req.user!.uid, new Date());
    if (!team) return res.status(403).json({ error: 'Ownership transfer is not available to this account.' });
    return res.json(team);
  } catch (err: any) {
    return sendRouteError(res, err, 'Failed to accept ownership transfer.');
  }
});

// Spec (2026-10-30-team-identity-and-playbook-invites-design.md): head coach and coordinator edit; position coach
// and scout read; no player portal in this scope. Do not widen without changing the spec.
const PLAYBOOK_STUDIO_READ_ROLES: TeamMembership['role'][] = [
  'HEAD_COACH', 'COORDINATOR', 'POSITION_COACH', 'SCOUT'
];
const PLAYBOOK_STUDIO_WRITE_ROLES: TeamMembership['role'][] = [
  'HEAD_COACH', 'COORDINATOR'
];

function registerStudioCollection(
  pathName: string,
  collection: 'playDiagrams' | 'formationTemplates' | 'playInstalls',
  recordIdField: 'diagramId' | 'templateId' | 'installId',
  mutationSchema: typeof PlayDiagramMutationSchema | typeof FormationTemplateMutationSchema | typeof PlayInstallMutationSchema,
  listRecords: (teamId: string) => Promise<Array<{ [key: string]: any }>>,
  saveRecord: (teamId: string, recordId: string, record: any, expectedRevision: number, authorId: string) => Promise<any>
) {
  router.get(
    pathName,
    requireAuth,
    requireTeamAuth(PLAYBOOK_STUDIO_READ_ROLES),
    async (req: Request, res: Response) => {
      try {
        res.json(await listRecords(req.params.teamId));
      } catch (err: any) {
        sendRouteError(res, err, 'Failed to load playbook studio data.');
      }
    }
  );

  const persist = async (req: Request, res: Response, existingId?: string) => {
    try {
      const parsed = mutationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid playbook studio payload.', details: parsed.error.issues });
      }
      const payload = parsed.data as { teamId: string; expectedRevision: number; [key: string]: any };
      const { teamId, expectedRevision, ...fields } = payload;
      const uid = req.user!.uid;
      const recordId = existingId || crypto.randomUUID();

      if (collection === 'playInstalls') {
        for (const item of fields.items || []) {
          const referenced = await FirestoreRepository.getPlayDiagramRevision(teamId, item.diagramId, item.diagramRevision);
          if (!referenced || referenced.status !== 'READY') {
            return res.status(409).json({
              error: 'An install can include only a ready play at the selected revision.',
              errorCode: 'PLAY_REFERENCE_NOT_READY'
            });
          }
        }
      }

      const saved = await saveRecord(teamId, recordId, {
        ...fields,
        teamId,
        [recordIdField]: recordId,
        revision: 0
      }, expectedRevision, uid);
      return res.status(existingId ? 200 : 201).json(saved);
    } catch (err: any) {
      return res.status(err.httpStatus || 500).json({
        error: err.message || 'Failed to save playbook studio data.',
        errorCode: err.errorCode
      });
    }
  };

  router.post(pathName, requireAuth, requireTeamAuth(PLAYBOOK_STUDIO_WRITE_ROLES),
    (req: Request, res: Response) => persist(req, res));
  router.put(pathName + '/:recordId', requireAuth, requireTeamAuth(PLAYBOOK_STUDIO_WRITE_ROLES),
    (req: Request, res: Response) => persist(req, res, req.params.recordId));
}

registerStudioCollection(
  '/teams/:teamId/play-diagrams',
  'playDiagrams',
  'diagramId',
  PlayDiagramMutationSchema,
  (teamId) => FirestoreRepository.listPlayDiagrams(teamId),
  (teamId, id, record, revision, authorId) =>
    FirestoreRepository.savePlaybookStudioRecord(teamId, 'playDiagrams', id, record, revision, authorId)
);
registerStudioCollection(
  '/teams/:teamId/formation-templates',
  'formationTemplates',
  'templateId',
  FormationTemplateMutationSchema,
  (teamId) => FirestoreRepository.listFormationTemplates(teamId),
  (teamId, id, record, revision, authorId) =>
    FirestoreRepository.savePlaybookStudioRecord(teamId, 'formationTemplates', id, record, revision, authorId)
);
registerStudioCollection(
  '/teams/:teamId/play-installs',
  'playInstalls',
  'installId',
  PlayInstallMutationSchema,
  (teamId) => FirestoreRepository.listPlayInstalls(teamId),
  (teamId, id, record, revision, authorId) =>
    FirestoreRepository.savePlaybookStudioRecord(teamId, 'playInstalls', id, record, revision, authorId)
);

router.get(
  '/teams/:teamId/play-diagrams/:recordId/revisions/:revision',
  requireAuth,
  requireTeamAuth(PLAYBOOK_STUDIO_READ_ROLES),
  async (req: Request, res: Response) => {
    const revision = Number(req.params.revision);
    if (!Number.isSafeInteger(revision) || revision < 1) {
      return res.status(400).json({ error: 'Invalid play revision.' });
    }
    try {
      const diagram = await FirestoreRepository.getPlayDiagramRevision(
        req.params.teamId, req.params.recordId, revision
      );
      if (!diagram) return res.status(404).json({ error: 'Play revision not found.' });
      return res.json(diagram);
    } catch (err: any) {
      return sendRouteError(res, err, 'Failed to load play revision.');
    }
  }
);

router.get(
  '/teams/:teamId/playbooks',
  requireAuth,
  requireTeamAuth(['HEAD_COACH', 'COORDINATOR', 'POSITION_COACH', 'SCOUT']),
  async (req: Request, res: Response) => {
    try {
      const unit = req.query.unit as 'OFFENSE' | 'DEFENSE' | undefined;
      const playbooks = await FirestoreRepository.getPlaybooks(req.params.teamId, unit);
      res.json(playbooks);
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to fetch playbooks' });
    }
  }
);

router.post(
  '/teams/:teamId/playbooks',
  requireAuth,
  requireTeamAuth(['HEAD_COACH', 'COORDINATOR']),
  async (req: Request, res: Response) => {
    try {
      const parsed = CreatePlaybookInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid playbook payload', details: parsed.error.issues });
      }

      const playbookId = 'PB-' + Date.now();
      const playbook: TeamPlaybook = {
        playbookId,
        teamId: req.params.teamId,
        name: parsed.data.name,
        unit: parsed.data.unit,
        isDefault: parsed.data.isDefault,
        calls: parsed.data.calls.map((c, i) => ({
          ...c,
          playbookId,
          teamId: req.params.teamId,
          callId: c.callId || ('CALL-' + playbookId + '-' + i)
        })),
        counterRules: parsed.data.counterRules.map((r, i) => ({
          ...r,
          playbookId,
          teamId: req.params.teamId,
          ruleId: r.ruleId || ('RULE-' + playbookId + '-' + i)
        })),
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      await FirestoreRepository.savePlaybook(playbook);
      res.status(201).json(playbook);
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to save playbook' });
    }
  }
);

/**
 * Team-scoped views read the team's snaps. The only fallback is the caller's own legacy snaps that were never
 * assigned to any team (no `teamId`), per formation_counter_matrix_multi_team.md: snaps owned by the caller but
 * tagged for another team, or personal snaps of a different team's film, must never appear under this team.
 */
async function teamSnapsWithLegacyFallback(teamId: string, uid: string, opponent: string): Promise<SnapMaster[]> {
  const teamSnaps = await FirestoreRepository.getSnapsByTeamAndOpponent(teamId, opponent);
  if (teamSnaps.length > 0) return teamSnaps;
  const wanted = opponent.trim().toLowerCase();
  return (await FirestoreRepository.getSnaps(uid)).filter(
    (s) =>
      !s.teamId &&
      (!wanted ||
        s.opponent?.toLowerCase() === wanted ||
        s.defenseTeam?.toLowerCase() === wanted ||
        s.offenseTeam?.toLowerCase() === wanted)
  );
}

router.get(
  '/teams/:teamId/formation-matrix',
  requireAuth,
  requireTeamAuth(['HEAD_COACH', 'COORDINATOR', 'POSITION_COACH', 'SCOUT']),
  async (req: Request, res: Response) => {
    try {
      const opponent = typeof req.query.opponent === 'string' ? req.query.opponent : '';
      if (opponent.length > 120) return res.status(400).json({ error: 'Invalid opponent' });
      const snaps = await teamSnapsWithLegacyFallback(req.params.teamId, req.user!.uid, opponent);

      const playbooks = await FirestoreRepository.getPlaybooks(req.params.teamId, 'DEFENSE');
      const activePlaybook = playbooks.find((p) => p.isDefault) || playbooks[0] || null;

      const cards = FormationCounterMatrixEngine.generateMatrix(snaps, activePlaybook);
      res.json({
        teamId: req.params.teamId,
        opponent,
        totalAuditedSnaps: snaps.length,
        activePlaybookId: activePlaybook ? activePlaybook.playbookId : null,
        cards,
        liveRows: toLiveTendencyRows(snaps)
      });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to generate formation matrix' });
    }
  }
);

router.post(
  '/teams/:teamId/formation-matrix/rules',
  requireAuth,
  requireTeamAuth(['HEAD_COACH', 'COORDINATOR']),
  async (req: Request, res: Response) => {
    try {
      const parsed = UpdateFormationRuleInputSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid formation rules payload', details: parsed.error.issues });
      }

      const savedRules = await FirestoreRepository.saveFormationCounterRules(
        req.params.teamId,
        parsed.data.playbookId,
        parsed.data.rules
      );

      res.json({ success: true, count: savedRules.length, rules: savedRules });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to save formation counter rules' });
    }
  }
);

router.get(
  '/teams/:teamId/scout-packet/:opponent',
  requireAuth,
  requireTeamAuth(),
  async (req: Request, res: Response) => {
    try {
      const opponent = req.params.opponent;
      if (opponent.length > 120) return res.status(400).json({ error: 'Invalid opponent' });
      const snaps = await teamSnapsWithLegacyFallback(req.params.teamId, req.user!.uid, opponent);

      const playbooks = await FirestoreRepository.getPlaybooks(req.params.teamId, 'DEFENSE');
      const activePlaybook = playbooks.find((p) => p.isDefault) || playbooks[0] || null;

      const packet = FormationCounterMatrixEngine.generateScoutPacket(
        req.params.teamId,
        opponent,
        snaps,
        activePlaybook
      );

      res.json(packet);
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to generate scout packet' });
    }
  }
);

router.get(
  '/teams/:teamId/snaps/:snapId/stream-url',
  requireAuth,
  requireTeamAuth(),
  async (req: Request, res: Response) => {
    try {
      const { snapId } = req.params;
      const snap =
        (await FirestoreRepository.getSnapById(req.user!.uid, snapId)) ||
        (await FirestoreRepository.getSnapsByTeamAndOpponent(req.params.teamId, '')).find(
          (s) => s.snapId === snapId
        );

      if (!snap) {
        return res.status(404).json({ error: 'Snap not found', errorCode: 'SNAP_NOT_FOUND' });
      }

      if (snap.videoUrl) {
        return res.json({ streamUrl: snap.videoUrl, snapId });
      }

      if (snap.clipId) {
        const playbackUrl = '/api/clips/' + snap.clipId + '/playback-url';
        return res.json({ streamUrl: playbackUrl, clipId: snap.clipId, snapId });
      }

      return res.json({
        streamUrl: null,
        snapId,
        message: 'No video media stream associated with this snap.'
      });
    } catch (err: any) {
      res.status(500).json({ error: 'Failed to retrieve stream URL' });
    }
  }
);


export default router;

