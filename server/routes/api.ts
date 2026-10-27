import { Router, Request, Response } from 'express';
import { getAuth } from 'firebase-admin/auth';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import { FirestoreRepository } from '../db/firestoreRepository';
import { GeminiAIService } from '../ai/geminiClient';
import { sendAIError,asVertexInvocationError } from '../errors/vertexQuotaHandling';
import { TendencyEngine } from '../analytics/tendencyEngine';
import { GamePlanEngine } from '../analytics/gamePlanEngine';
import { ExcelExportService } from '../exports/excelService';
import {
  SnapMaster,
  ClipRecord,
  RawObservation,
  STSnapRecord,
  createUnanalyzedSnap,
  TrajectoryReferenceRecord
} from '../types/football';
import {
  CreateGameCoachInputSchema,
  UpdateGameCoachInputSchema,
  CreateSnapCoachInputSchema,
  UpdateSnapCoachInputSchema,
  CreateCoachObservationInputSchema,
  CreateSTSnapCoachInputSchema,
  UpdateSTSnapCoachInputSchema,
  CreateTrajectoryReferenceInputSchema,
  VerifyAndCommitArtifactInputSchema,
  ChangeSnapTemporalWindowInputSchema
} from '../schemas/mutationDtoSchemas';
import { S3_SCHEMA_VERSION, CANONICAL_SCHEMA_VERSION } from '../schemas/s3PersistenceSchemas';
import { S3TemporalError } from '../services/s3TemporalLineage';
import { filterCurrentVerifiedSnaps } from '../services/s3EvidenceReadGate';
import { CloudStorageService } from '../services/cloudStorageService';
import { HybridStorageService } from '../services/hybridStorageService';
import { VideoProcessingService } from '../services/videoProcessingService';
import { AuditVerificationService } from '../services/auditVerificationService';
import { AsyncMediaQueueService } from '../services/asyncMediaQueueService';
import { GCPConfig } from '../config/gcpConfig';
import { buildAdvanceScoutBrief, buildSpecialTeamsBrief } from '../curriculum/evidenceAgents';
import { buildMultimodalReview } from '../analytics/multimodalReview';
import { assessRecordedSnapMomentConfirmation } from '../analytics/snapMomentConfirmation';
import { FilmIngestContextSchema, CAMERA_ANGLE_FILM_MAP, filmIngestHint } from '../analytics/filmIngestContext';
import { assessCoachFormationReference, type CoachFormationReference } from '../analytics/coachFormationReference';
import { buildFormationCoachComparison } from '../analytics/formationCoachComparison';
import { buildFormationBenchmark } from '../analytics/formationBenchmark';
import {SingleFrameBenchmarkInputSchema,checkSingleFrameEligibility,compareSingleFramePrediction,type SingleFrameBenchmarkRecord} from '../analytics/singleFrameBenchmark';
import { CostSettingsSchema, buildAiCostReport } from '../analytics/costIntelligence';
import { buildTacticalDossier } from '../analytics/tacticalDossier';
import {
  requireAuth,
  clearMediaSessionCookie,
  hasVerifiableMediaSessionCookie,
  revokeMediaSessionForUserAsync,
  revokeMediaSessionFromCookieHeaderAsync,
  getMediaSessionSecurityDiagnostics
} from '../middleware/authMiddleware';

const router = Router();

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

// P1-07: Public health endpoint exposes only minimal liveness information
router.get('/health', async (_req: Request, res: Response) => {
  const gcpDiag = GCPConfig.getDiagnostics();
  const ffmpegStatus = await VideoProcessingService.checkAvailability();
  res.json({
    status: gcpDiag.isConfigured && ffmpegStatus.available ? 'OK' : 'DEGRADED',
    version: '7.3.0',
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
      error: err?.message || 'Failed to persist media session revocation.'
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
        persistenceErrors.join('; ') ||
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

/**
 * Emulated Google Cloud Storage chunk receiver for offline E2E test runs.
 * Supports standard GCS Resumable Upload protocol (RFC 9110 HTTP Range / Content-Range).
 */
router.put('/emulated-storage/upload/:clipId', (req: Request, res: Response) => {
  const isLoopback =
    req.ip === '127.0.0.1' ||
    req.ip === '::1' ||
    req.ip === '::ffff:127.0.0.1' ||
    req.socket.remoteAddress === '127.0.0.1' ||
    req.socket.remoteAddress === '::1' ||
    req.socket.remoteAddress === '::ffff:127.0.0.1';

  if (
    process.env.NODE_ENV !== 'test' ||
    process.env.VQC_OFFLINE_TEST_AUTH !== '1' ||
    process.env.K_SERVICE ||
    process.env.VQC_CLOUD_STAGE === 'staging' ||
    process.env.VQC_CLOUD_STAGE === 'production' ||
    !isLoopback ||
    !process.env.STORAGE_EMULATOR_DIR
  ) {
    return res.status(403).json({
      error: 'Forbidden: Emulated storage upload is restricted to offline loopback tests',
      errorCode: 'STORAGE_EMULATOR_FORBIDDEN'
    });
  }

  const emulatorDir = process.env.STORAGE_EMULATOR_DIR;

  const ownerId = (req.query.ownerId as string) || (req.user as any)?.uid || 'coach-e2e-isolated';
  FirestoreRepository.getClipById(ownerId, req.params.clipId)
    .then((clip) => {
      if (!clip) {
        return res.status(404).json({ error: 'Clip not found' });
      }

      const destPath = path.join(emulatorDir, clip.storageObjectPath);
      fs.mkdirSync(path.dirname(destPath), { recursive: true });

      const contentRange = req.headers['content-range'] as string | undefined;
      let startByte = 0;
      let totalBytes = clip.sizeBytes;

      if (contentRange) {
        const match = contentRange.match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/);
        if (match) {
          startByte = parseInt(match[1], 10);
          if (match[3] !== '*') {
            totalBytes = parseInt(match[3], 10);
          }
        }
      }

      const chunks: Buffer[] = [];
      req.on('data', (chunk) => {
        chunks.push(chunk);
      });

      req.on('end', () => {
        const data = Buffer.concat(chunks);
        const mode = fs.existsSync(destPath) && startByte > 0 ? 'r+' : 'w';
        const fd = fs.openSync(destPath, mode);
        try {
          fs.writeSync(fd, data, 0, data.length, startByte);
        } finally {
          fs.closeSync(fd);
        }

        const currentTotal = startByte + data.length;
        if (currentTotal < totalBytes) {
          res.setHeader('Range', `bytes=0-${currentTotal - 1}`);
          return res.status(308).send('Resume Incomplete');
        } else {
          return res.status(200).json({ status: 'UPLOAD_COMPLETE', sizeBytes: currentTotal });
        }
      });

      req.on('error', (err) => {
        return res.status(500).json({ error: err.message });
      });
    })
    .catch((err) => {
      return res.status(500).json({ error: err.message });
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
    return res.status(500).json({ error: error.message || 'Multimodal verification failed' });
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
    return res.status(500).json({ error: error.message || 'Tactical dossier failed' });
  }
});

// P1-07: Detailed infrastructure diagnostics require authentication
router.get('/health/diagnostics', async (_req: Request, res: Response) => {
  const gcpDiag = GCPConfig.getDiagnostics();
  const ffmpegStatus = await VideoProcessingService.checkAvailability();
  const mediaSessionAuth = getMediaSessionSecurityDiagnostics();
  res.json({
    status: gcpDiag.isConfigured && ffmpegStatus.available ? 'OK' : 'DEGRADED',
    version: '7.3.0',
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

    if (isAsyncWorkerRequired && AsyncMediaQueueService.isQueueAvailable()) {
      try {
        const enqueued = await AsyncMediaQueueService.enqueueJob({
          ownerId: uid,
          gameId: clip.gameId,
          clipId: clip.clipId,
          snapId: snap.snapId,
          evidenceVersion: snap.evidenceVersion || 1,
          jobType: 'SNAP_MEDIA_EXTRACTION',
          timeWindow: {
            startSeconds: snap.clipStartSeconds ?? 0,
            endSeconds: snap.clipEndSeconds ?? 10,
            snapMomentSeconds: snap.snapMomentSeconds ?? 3
          },
          sourceObject: {
            storageBucket: clip.storageBucket,
            storageObjectPath: clip.storageObjectPath,
            gcsUri: clip.gcsUri,
            sizeBytes: clip.sizeBytes,
            originalFilename: clip.originalFilename || clip.filename
          }
        });

        const updatedClip = (await FirestoreRepository.updateClip(uid, clip.clipId, {
          videoProcessingStatus: 'PROCESSING_QUEUED',
          mediaProcessingStatus: 'PROCESSING_QUEUED',
          analysisStatus: 'PROCESSING_QUEUED',
          errorMessage: undefined,
          mediaError: null
        }))!;

        const updatedSnap = (await FirestoreRepository.updateSnap(
          uid,
          snap.snapId,
          {
            mediaProcessingStatus: 'PROCESSING_QUEUED',
            frameExtractionStatus: 'PROCESSING',
            mediaError: null
          },
          undefined,
          'AI_PIPELINE'
        ))!;

        return { clip: updatedClip, snap: updatedSnap };
      } catch (queueErr: any) {
        console.warn('[executeSnapMediaProcessing] Queue dispatch failed, falling back to synchronous error state:', queueErr?.message);
      }
    }

    const targetMediaStatus = isAsyncWorkerRequired
      ? 'PROCESSING_REQUIRES_ASYNC_WORKER'
      : 'MEDIA_PROCESSING_FAILED';

    const mediaError = {
      errorCode: err.errorCode || 'MEDIA_PROCESSING_FAILED',
      errorMessage: err.message || String(err),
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
    res.status(500).json({ error: err.message || 'Failed to fetch games' });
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
    const idempKey = (req.headers['idempotency-key'] as string) || dto.idempotencyKey;
    const game = {
      gameId: dto.gameId || `GAME-${crypto.randomUUID()}`,
      ownerId: uid,
      teamId: dto.teamId,
      opponent: dto.opponent,
      date: dto.date,
      season: dto.season || 'UNKNOWN',
      location: dto.location || 'UNKNOWN',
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
      recordVersion: 1,
      deletionStatus: 'ACTIVE' as const,
      createdAt: new Date().toISOString()
    };

    const created = await FirestoreRepository.createGame(uid, game, { idempotencyKey: idempKey });
    res.status(201).json(created);
  } catch (err: any) {
    const status = err.httpStatus || (err.code === 'CONCURRENCY_CONFLICT' || err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH' || err.code === 'GAME_IS_DELETING' ? 409 : 500);
    res.status(status).json({ error: err.message || 'Failed to create game', code: err.code });
  }
});

router.get('/games/:id', async (req: Request, res: Response) => {
  try {
    const game = await FirestoreRepository.getGameById(req.user!.uid, req.params.id);
    if (!game) return res.status(404).json({ error: 'Game not found' });
    res.json(game);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch game' });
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
    const idempKey = (req.headers['idempotency-key'] as string) || parsed.data.idempotencyKey;
    const { expectedRecordVersion, ...updates } = parsed.data;
    const updated = await FirestoreRepository.updateGame(req.user!.uid, req.params.id, updates, {
      expectedRecordVersion,
      idempotencyKey: idempKey
    });
    if (!updated) return res.status(404).json({ error: 'Game not found' });
    res.json(updated);
  } catch (err: any) {
    const status = err.httpStatus || (err.code === 'CONCURRENCY_CONFLICT' || err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH' || err.code === 'GAME_IS_DELETING' ? 409 : 500);
    res.status(status).json({ error: err.message || 'Failed to update game', code: err.code });
  }
});

router.delete('/games/:id', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const idempKey = (req.headers['idempotency-key'] as string) || (req.body?.idempotencyKey as string);
    const result = await FirestoreRepository.requestGameDeletion(uid, req.params.id, idempKey);
    const completedPlan = await FirestoreRepository.executeCascadeDeletionPlan(uid, result.plan.planId);
    const gcsCleanup = await HybridStorageService.executePhysicalCascadeCleanup(uid, completedPlan.planId);
    res.json({
      message: 'Game cascade deletion processed',
      plan: completedPlan,
      gcsCleanup
    });
  } catch (err: any) {
    const status = err.httpStatus || (err.code === 'CONCURRENCY_CONFLICT' || err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH' ? 409 : 500);
    res.status(status).json({ error: err.message || 'Failed to delete game', code: err.code });
  }
});

router.post('/games/:id/resume-deletion', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const completedPlan = await FirestoreRepository.resumeGameDeletion(uid, req.params.id);
    const gcsCleanup = await HybridStorageService.executePhysicalCascadeCleanup(uid, completedPlan.planId);
    res.json({
      message: 'Game cascade deletion resumed',
      plan: completedPlan,
      gcsCleanup
    });
  } catch (err: any) {
    const status = err.httpStatus || 500;
    res.status(status).json({ error: err.message || 'Failed to resume game deletion', code: err.code });
  }
});

router.post('/games/:id/reconcile-counts', async (req: Request, res: Response) => {
  try {
    const updated = await FirestoreRepository.recomputeGameCounts(req.user!.uid, req.params.id);
    if (!updated) return res.status(404).json({ error: 'Game not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to reconcile game counts' });
  }
});

router.post('/games/reconcile-all-counts', async (req: Request, res: Response) => {
  try {
    const updatedGames = await FirestoreRepository.recomputeAllGameCounts(req.user!.uid);
    res.json({ games: updatedGames, count: updatedGames.length });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to reconcile all game counts' });
  }
});

// ---------------- OPPONENTS ----------------
router.get('/opponents', async (req: Request, res: Response) => {
  try {
    const opponents = await FirestoreRepository.getOpponents(req.user!.uid);
    res.json(opponents);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch opponents' });
  }
});

router.post('/opponents', async (req: Request, res: Response) => {
  try {
    const opp = req.body || {};
    if (!opp.opponentId) {
      opp.opponentId = `OPP-${crypto.randomUUID()}`;
    }
    const created = await FirestoreRepository.createOpponent(req.user!.uid, opp);
    res.status(201).json(created);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to create opponent' });
  }
});

// ---------------- SNAPS ----------------
router.get('/snaps', async (req: Request, res: Response) => {
  try {
    const gameId = req.query.gameId as string | undefined;
    const snaps = await FirestoreRepository.getSnaps(req.user!.uid, gameId);
    res.json(snaps);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch snaps' });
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
    const snapId = dto.snapId || `SNAP-${crypto.randomUUID()}`;
    const gameId = dto.gameId;

    const game = await FirestoreRepository.getGameById(uid, gameId);
    if (!game) {
      return res.status(404).json({ error: 'Game not found or inaccessible.' });
    }
    const opponent = dto.opponent || game.opponent;
    const targetUnit = dto.targetUnit || game.targetUnit || 'DEFENSE';
    // Explicit manually-created snaps inherit the video metadata from the actual owning clip.
    // Do not accept user-supplied filmIngestContext from a snap mutation DTO.
    const linkedClip = dto.clipId ? await FirestoreRepository.getClipById(uid, dto.clipId) : null;
    if (dto.clipId && (!linkedClip || linkedClip.gameId !== gameId)) {
      return res.status(404).json({ error: 'Clip does not exist in the selected game or is not accessible.' });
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

    // Recalculate down/distance buckets safely when down/distance are provided
    snap.downBucket =
      snap.down === 1
        ? '1ST'
        : snap.down === 2
        ? '2ND'
        : snap.down === 3
        ? '3RD'
        : snap.down === 4
        ? '4TH'
        : 'UNKNOWN';

    if (snap.distance === null || snap.distance === undefined) {
      snap.distanceBucket = 'UNKNOWN';
    } else if (snap.distance <= 2) {
      snap.distanceBucket = 'SHORT (1-2)';
    } else if (snap.distance <= 6) {
      snap.distanceBucket = 'MEDIUM (3-6)';
    } else if (snap.distance <= 10) {
      snap.distanceBucket = 'LONG (7-10)';
    } else {
      snap.distanceBucket = 'VERY LONG (11+)';
    }

    snap.situationBucket =
      snap.downBucket !== 'UNKNOWN' && snap.distanceBucket !== 'UNKNOWN'
        ? `${snap.downBucket} ${snap.distanceBucket}`
        : 'UNKNOWN';

    // createSnap automatically calls FirestoreRepository.recomputeGameCounts
    const idempKey = (req.headers['idempotency-key'] as string) || dto.idempotencyKey;
    let created = await FirestoreRepository.createSnap(uid, snap, { idempotencyKey: idempKey });

    // If a clip exists for this snap, extract real sub-clip and 12 frames via ffmpeg
    try {
      const extracted = await ensureSnapMediaExtracted(uid, created);
      created = extracted.snap;
    } catch (mediaErr: any) {
      console.warn(`[POST /snaps] Media extraction deferred or failed for ${created.snapId}:`, mediaErr.message);
      const latest = await FirestoreRepository.getSnapById(uid, created.snapId);
      if (latest) created = latest;
    }

    res.status(201).json(created);
  } catch (err: any) {
    const status = err.httpStatus || (err.code === 'CONCURRENCY_CONFLICT' || err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH' || err.code === 'GAME_IS_DELETING' ? 409 : 500);
    res.status(status).json({ error: err.message || 'Failed to create snap', code: err.code });
  }
});

router.get('/snaps/:id', async (req: Request, res: Response) => {
  try {
    const snap = await FirestoreRepository.getSnapById(req.user!.uid, req.params.id);
    if (!snap) return res.status(404).json({ error: 'Snap not found' });
    res.json(snap);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch snap' });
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
    res.status(500).json({ error: err.message || 'Failed to fetch snap bundle' });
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
    const idempKey = (req.headers['idempotency-key'] as string) || parsed.data.idempotencyKey;
    const { reasonForChange, reviewer, expectedRecordVersion, ...updates } = parsed.data;
    const updated = await FirestoreRepository.updateSnap(
      uid,
      req.params.id,
      updates,
      reasonForChange,
      reviewer || req.user!.email || uid,
      {
        expectedRecordVersion,
        idempotencyKey: idempKey
      }
    );
    if (!updated) return res.status(404).json({ error: 'Snap not found' });
    res.json(updated);
  } catch (err: any) {
    const status = err.httpStatus || (err.code === 'CONCURRENCY_CONFLICT' || err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH' || err.code === 'GAME_IS_DELETING' ? 409 : 500);
    res.status(status).json({ error: err.message || 'Failed to update snap', code: err.code });
  }
});

// ---------------- S3.4 TEMPORAL WINDOW MUTATION & LINEAGE GATE ----------------
router.post('/snaps/:id/temporal-window', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snapId = req.params.id;
    const parsed = ChangeSnapTemporalWindowInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'INVALID_ARGUMENT',
        message: 'Invalid temporal window mutation payload',
        details: parsed.error.issues
      });
    }

    const { expectedRecordVersion, idempotencyKey, reason, updates } = parsed.data;
    const outcome = await FirestoreRepository.changeSnapTemporalWindow(uid, {
      actorUid: uid,
      snapId,
      expectedRecordVersion,
      idempotencyKey,
      reason,
      updates
    });

    res.status(200).json(outcome);
  } catch (err: any) {
    if (err instanceof S3TemporalError) {
      const statusMap: Record<string, number> = {
        INVALID_WINDOW: 400,
        INVALID_ARGUMENT: 400,
        UNAUTHORIZED: 403,
        NOT_FOUND: 404,
        VERSION_REQUIRED: 409,
        CONCURRENCY_CONFLICT: 409,
        IDEMPOTENCY_CONFLICT: 409
      };
      const statusCode = statusMap[err.code] || 400;
      return res.status(statusCode).json({ error: err.code, message: err.message });
    }
    const statusCode = err.httpStatus || 500;
    res.status(statusCode).json({ error: err.code || 'INTERNAL_ERROR', message: err.message });
  }
});

router.delete('/snaps/:id', async (req: Request, res: Response) => {
  try {
    const success = await FirestoreRepository.deleteSnap(req.user!.uid, req.params.id);
    if (!success) return res.status(404).json({ error: 'Snap not found' });
    res.json({ message: 'Snap deleted' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete snap' });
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
  const key=uid+':'+snap.snapId;
  const remaining=(singleFrameCooldowns.get(key)||0)-Date.now();
  if(remaining>0){
    res.setHeader('Retry-After',String(Math.ceil(remaining/1000)));
    return res.status(429).json({error:'Teste de frame recente: aguarde 10 minutos antes de repetir.',errorCode:'SINGLE_FRAME_COOLDOWN'});
  }
  const slot=acquireExpensiveRouteSlot(uid);
  if(!slot.allowed)return res.status(429).json({error:slot.reason,errorCode:'CONCURRENCY_LIMIT'});
  singleFrameCooldowns.set(key,Date.now()+SINGLE_FRAME_COOLDOWN_MS);
  const benchmarkId='SFB-'+crypto.randomUUID();
  try{
    const prediction=await GeminiAIService.runSingleFrameVision({
      ownerId:uid,gameId:snap.gameId,snapId:snap.snapId,modelName:config.geminiDeepModel,
      frameIndex:eligible.frame.index,frameUri:eligible.frame.gcsUri,
      ingestHint:filmIngestHint(snap.filmIngestContext),
      analysisRunId:benchmarkId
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

// ---------------- TRAJECTORY REFERENCES (S3.1) ----------------
router.post('/snaps/:id/trajectories/reference', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) {
      return res.status(404).json({ error: 'Snap not found or inaccessible.' });
    }

    const parsed = CreateTrajectoryReferenceInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid trajectory reference payload: server-owned attributes and unknown properties are rejected.',
        details: parsed.error.issues
      });
    }

    const dto = parsed.data;

    // Verify namespace of the GCS object strictly belongs to the user and this snap
    if (
      !CloudStorageService.isObjectPathOwnedByUser({
        storageObjectPath: dto.storageObjectPath,
        userId: uid,
        gameId: snap.gameId,
        snapId: snap.snapId
      })
    ) {
      return res.status(403).json({
        error: 'Trajectory artifact path is outside the authorized user namespace for this snap.'
      });
    }

    const now = new Date().toISOString();
    const trajectoryRefId = `TRAJ-${crypto.randomUUID()}`;
    const record: TrajectoryReferenceRecord = {
      ...dto,
      trajectoryRefId,
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: uid,
      teamId: snap.teamId || `team_${uid}`,
      canUseInTacticalAnalysis: false,
      schemaVersion: S3_SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now
    };

    const idempKey = (req.headers['idempotency-key'] as string) || dto.idempotencyKey;
    const created = await FirestoreRepository.createTrajectoryReference(uid, record, { idempotencyKey: idempKey });
    res.status(201).json(created);
  } catch (err: any) {
    const status = err.httpStatus || (err.code === 'CONCURRENCY_CONFLICT' || err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH' ? 409 : 500);
    res.status(status).json({ error: err.message || 'Failed to create trajectory reference', code: err.code });
  }
});

router.get('/snaps/:id/trajectories/reference', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) {
      return res.status(404).json({ error: 'Snap not found or inaccessible.' });
    }

    const references = await FirestoreRepository.getTrajectoryReferences(uid, snap.snapId);
    res.json(references);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch trajectory references' });
  }
});

router.post('/snaps/:id/artifacts/verify-and-commit', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) {
      return res.status(404).json({ error: 'Snap not found or inaccessible.' });
    }

    const parsed = VerifyAndCommitArtifactInputSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid artifact reference payload: server-owned fields and unknown properties are rejected.',
        details: parsed.error.issues
      });
    }

    const idempKey = (req.headers['idempotency-key'] as string) || parsed.data.idempotencyKey;
    const committed = await HybridStorageService.verifyAndCommitArtifactReference({
      ownerId: uid,
      gameId: snap.gameId,
      snapId: snap.snapId,
      clipId: snap.clipId,
      input: { ...parsed.data, idempotencyKey: idempKey }
    });

    res.status(201).json(committed);
  } catch (err: any) {
    const status =
      err.httpStatus ||
      (err.code === 'CONCURRENCY_CONFLICT' ||
      err.code === 'IDEMPOTENCY_PAYLOAD_MISMATCH' ||
      err.code === 'GAME_IS_DELETING'
        ? 409
        : err.code === 'FORBIDDEN_NAMESPACE'
        ? 403
        : err.code === 'GCS_OBJECT_NOT_FOUND'
        ? 404
        : err.code === 'SHA256_MISMATCH' || err.code === 'SIZE_MISMATCH'
        ? 422
        : 500);
    res.status(status).json({ error: err.message || 'Failed to verify and commit artifact', code: err.code });
  }
});

router.get('/snaps/:id/artifacts', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const snap = await FirestoreRepository.getSnapById(uid, req.params.id);
    if (!snap) {
      return res.status(404).json({ error: 'Snap not found or inaccessible.' });
    }

    const artifacts = await FirestoreRepository.getArtifactReferencesBySnap(uid, snap.snapId);
    res.json(artifacts);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch artifact references' });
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

    const { clipStartSeconds, snapMomentSeconds, clipEndSeconds, expectedRecordVersion, reasonForChange } = req.body || {};
    if (
      typeof clipStartSeconds === 'number' ||
      typeof snapMomentSeconds === 'number' ||
      typeof clipEndSeconds === 'number'
    ) {
      const updatedWindow = await FirestoreRepository.updateSnap(
        uid,
        snap.snapId,
        {
          clipStartSeconds: typeof clipStartSeconds === 'number' ? clipStartSeconds : snap.clipStartSeconds,
          snapMomentSeconds: typeof snapMomentSeconds === 'number' ? snapMomentSeconds : snap.snapMomentSeconds,
          clipEndSeconds: typeof clipEndSeconds === 'number' ? clipEndSeconds : snap.clipEndSeconds,
          ...(typeof snapMomentSeconds === 'number'
            ? { segmentationStatus: 'COACH_CONFIRMED' as const, snapMomentSource: 'COACH' as const }
            : {}),
          extractedFrames: [], // Clear existing frames so ensureSnapMediaExtracted re-runs ffmpeg
          mediaProcessingStatus: 'UPLOADED'
        },
        reasonForChange || 'Frame extraction timeline update',
        req.user!.email || uid,
        {
          expectedRecordVersion: expectedRecordVersion !== undefined ? expectedRecordVersion : snap.recordVersion
        }
      );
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
      error: err.message || 'Failed to resolve snap media URLs',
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
        storageBucket: CloudStorageService.getBucketName(),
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
      error: err.message || 'Sub-clip streaming error',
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
      storageBucket: frame.storageBucket || CloudStorageService.getBucketName(),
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
      error: err.message || 'Frame streaming error',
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
    res.status(500).json({ error: err.message || 'Failed to inspect snap audit state' });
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
    res.status(500).json({ error: err.message || 'Failed to inspect game audit status' });
  }
});

// Verify Audit (reconcile clip-to-snap mapping & stage artifacts without re-running AI)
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
    res.status(500).json({ error: err.message || 'Failed to verify game audit' });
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
    res.status(500).json({ error: err.message || 'Batch analysis failed' });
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
    res.status(500).json({ error: err.message || 'Failed to recompute tendencies' });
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
    res.status(500).json({ error: err.message || 'Failed to fetch observations' });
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
    res.status(500).json({ error: err.message || 'Failed to create observation' });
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
    res.status(500).json({ error: err.message || 'Failed to fetch tactical analyses' });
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
    res.status(500).json({ error: err.message || 'Failed to fetch QC reviews' });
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
    res.status(500).json({ error: err.message || 'Failed to fetch revision log' });
  }
});

router.get('/analysis-runs', async (req: Request, res: Response) => {
  try {
    const snapId = req.query.snapId as string | undefined;
    const runs = await FirestoreRepository.getAnalysisRuns(req.user!.uid, snapId);
    res.json(runs);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch analysis runs' });
  }
});

// ---------------- PLAYERS ----------------
router.get('/players', async (req: Request, res: Response) => {
  try {
    const team = req.query.team as string | undefined;
    const players = await FirestoreRepository.getPlayers(req.user!.uid, team);
    res.json(players);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch players' });
  }
});

router.patch('/players/:key', async (req: Request, res: Response) => {
  try {
    const updated = await FirestoreRepository.updatePlayer(req.user!.uid, req.params.key, req.body);
    if (!updated) return res.status(404).json({ error: 'Player not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update player' });
  }
});

// ---------------- SPECIAL TEAMS ----------------
router.get('/st-snaps', async (req: Request, res: Response) => {
  try {
    const stSnaps = await FirestoreRepository.getSTSnaps(req.user!.uid);
    res.json(stSnaps);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch ST snaps' });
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
    res.status(500).json({ error: err.message || 'Failed to create ST snap' });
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
    res.status(500).json({ error: err.message || 'Failed to update ST snap' });
  }
});

// Operational, evidence-only specialist agents (external examples never enter denominators).
router.get('/agents/advance-scout/brief', async (req: Request, res: Response) => {
  try {
    const snaps = await FirestoreRepository.getSnaps(req.user!.uid);
    const opponent = typeof req.query.opponent === 'string' ? req.query.opponent : undefined;
    return res.json(buildAdvanceScoutBrief(snaps, opponent));
  } catch (err: any) { return res.status(500).json({ error: err.message || 'Scout brief failed' }); }
});
router.get('/agents/special-teams/brief', async (req: Request, res: Response) => {
  try { return res.json(buildSpecialTeamsBrief(await FirestoreRepository.getSTSnaps(req.user!.uid))); }
  catch (err: any) { return res.status(500).json({ error: err.message || 'Special Teams brief failed' }); }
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
    res.status(500).json({ error: err.message || 'Failed to fetch tendencies' });
  }
});

router.get('/vulnerabilities', async (req: Request, res: Response) => {
  try {
    const vulnerabilities = await FirestoreRepository.getVulnerabilities(req.user!.uid);
    res.json(vulnerabilities);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch vulnerabilities' });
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

    const verifiedSnaps = filterCurrentVerifiedSnaps(allSnaps);
    const gamePlan = GamePlanEngine.generateGamePlan(verifiedSnaps, tendencies, vulnerabilities, opponent);
    res.json(gamePlan);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to generate game plan' });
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

    const verifiedSnaps = filterCurrentVerifiedSnaps(snaps);
    const result = TendencyEngine.evaluateCustomPattern(
      verifiedSnaps,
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
    res.status(500).json({ error: err.message || 'Failed to fetch rule library' });
  }
});

router.patch('/rule-library/:id', async (req: Request, res: Response) => {
  try {
    const updated = await FirestoreRepository.updateRule(req.user!.uid, req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Rule not found' });
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update rule' });
  }
});

router.get('/engine-config', async (req: Request, res: Response) => {
  try {
    const config = await FirestoreRepository.getEngineConfig(req.user!.uid);
    res.json(config);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch engine config' });
  }
});

router.patch('/engine-config', async (req: Request, res: Response) => {
  try {
    const updated = await FirestoreRepository.updateEngineConfig(req.user!.uid, req.body);
    res.json(updated);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update engine config' });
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
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="VQC_v4_Universal_Scout_Schema.xlsx"');
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to export V4 workbook' });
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
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="VQC_v5_Automated_Tendency_GamePlan_Engine.xlsx"');
    res.send(buffer);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to export V5 workbook' });
  }
});

router.get('/export/json', async (req: Request, res: Response) => {
  try {
    const allData = await FirestoreRepository.getAllData(req.user!.uid);
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="VQC_Full_Database_Backup.json"');
    res.send(JSON.stringify(allData, null, 2));
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to export JSON backup' });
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
    res.status(500).json({ error: err.message || 'Failed to fetch clips' });
  }
});

router.get('/clips/:id', async (req: Request, res: Response) => {
  try {
    const clip = await FirestoreRepository.getClipById(req.user!.uid, req.params.id);
    if (!clip) return res.status(404).json({ error: 'Clip not found' });
    res.json(clip);
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch clip' });
  }
});

/**
 * Initiates direct browser-to-GCS resumable upload session.
 * Backend creates/authorizes session and writes PENDING ClipRecord to Firestore.
 */
router.post('/clips/initiate-resumable-upload', async (req: Request, res: Response) => {
  const uid = req.user!.uid;
  const {
    gameId,
    originalFilename,
    mimeType = 'video/mp4',
    sizeBytes = 0,
    teamId,
    opponentId,
    filmIngestContext
  } = req.body;

  const parsedFilmContext = filmIngestContext === undefined ? null : FilmIngestContextSchema.safeParse(filmIngestContext);
  if (parsedFilmContext && !parsedFilmContext.success) return res.status(400).json({ error:'Invalid film ingest context', details:parsedFilmContext.error.issues });
  if (!gameId) {
    return res.status(400).json({ error: 'gameId is required' });
  }
  if (!originalFilename) {
    return res.status(400).json({ error: 'originalFilename is required' });
  }

  const validMimes = [
    'video/mp4',
    'video/quicktime',
    'video/webm',
    'video/x-m4v',
    'video/avi',
    'video/x-matroska'
  ];
  const ext = path.extname(originalFilename).toLowerCase();
  const isValidExt = ['.mp4', '.mov', '.webm', '.m4v', '.avi', '.mkv'].includes(ext);
  if (!validMimes.includes(mimeType) && !isValidExt) {
    return res.status(400).json({
      error: `Unsupported video type: ${mimeType}. Please provide MP4, MOV, or WebM video.`
    });
  }

  const game = await FirestoreRepository.getGameById(uid, gameId);
  if (!game) {
    return res.status(404).json({ error: `Game ${gameId} not found` });
  }
  if (game.deletionStatus && game.deletionStatus !== 'ACTIVE') {
    return res.status(409).json({
      error: `Game ${gameId} is currently undergoing deletion (${game.deletionStatus})`,
      code: 'GAME_IS_DELETING'
    });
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
        error: err.message || String(err)
      })
    );
    res.status(500).json({ error: err.message || 'Failed to initiate resumable upload session' });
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

  if (clip.gameId) {
    const parentGame = await FirestoreRepository.getGameById(uid, clip.gameId);
    if (parentGame && parentGame.deletionStatus && parentGame.deletionStatus !== 'ACTIVE') {
      return res.status(409).json({
        error: `Game ${clip.gameId} is currently undergoing deletion (${parentGame.deletionStatus})`,
        code: 'GAME_IS_DELETING'
      });
    }
  }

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
          error: mediaErr.message || String(mediaErr)
        })
      );

      // Re-fetch persisted failure states (NEVER mark READY on failure!)
      updatedClip = (await FirestoreRepository.getClipById(uid, clip.clipId)) || updatedClip;
      snap = (await FirestoreRepository.getSnapById(uid, snap.snapId)) || snap;

      res.json({
        clip: updatedClip,
        snap,
        message: `Upload confirmed in GCS, but media processing ended with status ${snap.mediaProcessingStatus}: ${mediaErr.message}`
      });
    }
  } catch (err: any) {
    console.error(
      JSON.stringify({
        event: 'FINALIZE_UPLOAD_ERROR',
        clipId: clip.clipId,
        error: err.message || String(err)
      })
    );

    const mediaError = {
      errorCode: err.errorCode || 'GCS_FINALIZE_FAILED',
      errorMessage: err.message || 'Failed to verify upload in Google Cloud Storage',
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
    res.status(err.httpStatus || 500).json({ error: err.message || 'Failed to generate playback URL' });
  }
});

/**
 * Authenticated streaming proxy with RFC 9110 HTTP byte range support for scrub / frame stepping
 */
router.get('/clips/:id/stream', async (req: Request, res: Response) => {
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
      error: err.message || 'Streaming error',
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
    res.status(500).json({ error: err.message || 'Failed to delete clip' });
  }
});

// ---------------- OPT-IN DEMO SEED & CLEAR WORKSPACE ----------------
router.post('/db/reset-demo', async (req: Request, res: Response) => {
  try {
    await FirestoreRepository.seedDemoDataForOwner(req.user!.uid);
    res.json({ message: 'Demo reference data loaded into your Firestore workspace.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load demo data' });
  }
});

router.post('/db/clear', async (req: Request, res: Response) => {
  try {
    await FirestoreRepository.clearOwnerData(req.user!.uid);
    res.json({ message: 'Workspace cleared in Firestore.' });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to clear workspace' });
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
    res.status(500).json({ error: err.message || 'Failed to run Firestore schema migration' });
  }
});

// Media Jobs Queue endpoints
router.get('/media-jobs/:id', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const job = await AsyncMediaQueueService.getJobById(req.params.id, uid);
    if (!job) return res.status(404).json({ error: 'Media job not found' });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(job);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to get media job' });
  }
});

router.get('/clips/:id/media-jobs', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const jobs = await AsyncMediaQueueService.listJobs({
      ownerId: uid,
      clipId: req.params.id
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(jobs);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to list media jobs' });
  }
});

router.post('/media-jobs/:id/cancel', async (req: Request, res: Response) => {
  try {
    const uid = req.user!.uid;
    const cancelled = await AsyncMediaQueueService.cancelJob(req.params.id, uid);
    return res.json({ message: 'Media job cancelled successfully', job: cancelled });
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Failed to cancel media job' });
  }
});

export default router;
