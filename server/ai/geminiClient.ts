import crypto from 'crypto';
import { GoogleGenAI, Part } from '@google/genai';
import {
  FilmTaggerResponseSchema,
  FormationVerifierResponseSchema,
  TacticalAnalystResponseSchema,
  QCValidatorResponseSchema,
  FilmTaggerVertexResponseSchema,
  FormationVerifierVertexResponseSchema,
  TacticalAnalystVertexResponseSchema,
  QCValidatorVertexResponseSchema,
  SCHEMA_VERSION
} from '../schemas/footballSchemas';
import { FILM_TAGGER_SYSTEM_PROMPT, PROMPT_VERSION as TAGGER_PROMPT_VERSION } from '../prompts/filmTagger';
import { FORMATION_VERIFIER_SYSTEM_PROMPT, FORMATION_VERIFIER_PROMPT_VERSION } from '../prompts/formationVerifier';
import { isValidFrameDeltaCitation } from '../analytics/frameDeltaCitations';
import { normalizeDefensiveAlignment } from '../football/defensiveAlignment';
import { gateFormationFrameEvidence } from '../football/formationFrameEvidence';

import { VQC_FLAGSHIP_MODEL } from '../config/flagshipModelPricing';

/**
 * Sampling settings per model family. Gemini 3 is run at temperature 1 (lower values degrade its reasoning); for Gemini 4
 * no recommendation was found, so none is forced and the model default applies. Older families keep temperature 0.
 */
export const samplingFor = (model: string): { temperature?: number } =>
  model.startsWith('gemini-3') ? { temperature: 1 } : model.startsWith('gemini-4') ? {} : { temperature: 0 };

// 429 is Vertex shared-capacity pressure (or a quota); it does not execute the request.
const isVertexQuotaError = (err: any): boolean =>
  err?.status === 429 || err?.code === 429 || /RESOURCE_EXHAUSTED|\b429\b/.test(String(err?.message || ''));

/**
 * Retries ONE provider call a couple of times when Vertex answers 429. A 429 is not executed and not billed, and the retry
 * stays inside the reservation already taken for this stage (the caller is the closure the spend gate runs once), so it
 * neither creates a new paid request nor lifts the cap. Only 429 is retried; every other error surfaces at once. Before
 * giving up, the sanitized provider message is logged, which the plain "quota exhausted" code does not carry.
 */
/**
 * "Resource exhausted. Please try again later" (429) on a new Gemini 4 model is shared-capacity pressure on Google's side,
 * not a project quota (no quota-exceeded counter moved); it usually clears within a minute or two, so the waits grow
 * to about three minutes in total. Still well inside the 900 s Cloud Run request limit.
 */
export const VERTEX_QUOTA_RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 90_000, 100_000]; // 295 s in all: the 429s on shared capacity often last minutes

export async function retryOnVertexQuota<T>(
  call: () => Promise<T>,
  label: string,
  options: { delaysMs?: number[]; sleep?: (ms: number) => Promise<void> } = {}
): Promise<T> {
  const delays = options.delaysMs ?? VERTEX_QUOTA_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err: any) {
      const detail = String(err?.message || '').replace(/\s+/g, ' ').slice(0, 400);
      if (!isVertexQuotaError(err) || attempt >= delays.length) {
        if (isVertexQuotaError(err)) console.error(JSON.stringify({ event: 'VERTEX_429_GIVE_UP', label, attempts: attempt + 1, detail }));
        throw err;
      }
      console.warn(JSON.stringify({ event: 'VERTEX_429_RETRY', label, attempt: attempt + 1, waitMs: delays[attempt], detail }));
      await sleep(delays[attempt] + Math.floor(Math.random() * 2000));
    }
  }
}

/** Gemini 3 thinking tokens share maxOutputTokens with the answer: a cut-off JSON usually means the budget ran out. */
const truncationNote = (response: any): string =>
  response?.candidates?.[0]?.finishReason === 'MAX_TOKENS'
    ? ' The model stopped at its output limit (MAX_TOKENS; thinking and the answer share one budget), so the answer was cut off.'
    : '';
import { resolveFormationTiebreak, type TiebreakThirdRead } from '../football/formationTiebreak';
import { acrossToOffenseLane, acrossToOffenseSide, applyCensusToGeometry, compareCensuses, normalizeOffenseCensus, resolveFacing } from '../football/playerCensus';
import { coachFacingFromContext, filmIngestHint } from '../analytics/filmIngestContext';
import { TACTICAL_ANALYST_SYSTEM_PROMPT, PROMPT_VERSION as TACTICAL_PROMPT_VERSION } from '../prompts/tacticalAnalyst';
import { QC_VALIDATOR_SYSTEM_PROMPT, PROMPT_VERSION as QC_PROMPT_VERSION } from '../prompts/qcValidator';
import {
  SnapMaster,
  ClipRecord,
  RawObservation,
  TacticalAnalysis,
  QCReview,
  CONFIDENCE_VALUES,
  ConfidenceLevel,
  ClassificationEvidenceMap,
  ClassificationDimensionKey,
  FormationGeometry,
  FormationVerificationRecord,
  VisualEvidenceLineage,
  AIExecutionLineage,
  AnalysisRunRecord,
  buildClassificationEvidenceMap
} from '../types/football';
import { GCPConfig } from '../config/gcpConfig';
import { SemanticValidator } from './semanticValidator';
import {
  assessQcFormationRecount,
  decideFormationVerification,
  reconcileFormationClassification
} from '../football/formationRules';
import { StructuredOutputError, VertexAIError } from '../errors/vqcErrors';
import { asVertexInvocationError } from '../errors/vertexQuotaHandling';
import { meteredVertexCall } from '../services/aiUsageMeter';
import {derivePaidVertexStageRequestIdP7G1026} from '../services/paidVertexAdmissionP7G1026';
import {deriveWindowedPaidVertexRequestIdP0,fingerprintPaidVertexSourceP0}
  from '../services/paidVertexRequestIdentityP0';
import { buildVertexExecutionProfileP7G1013 } from './vertexExecutionProfileP7G1013';
import { probeVertexModelMetadata,type ModelMetadataReadiness } from './modelReadiness';
import { MAX_FLAGSHIP_SMOKE_OUTPUT_TOKENS,verifyFlagshipSmokeOutput,type FlagshipInferenceSmokeResult } from './flagshipInferenceSmoke';
import { parseVertexUsage } from '../analytics/costIntelligence';
import {parseSingleFramePrediction,type SingleFramePrediction} from '../analytics/singleFrameBenchmark';
import {validateMotionEvidence,cleanUnsupportedMotionObservations,suppressUnsupportedQcMotionNarrative,hasPositiveTemporalClaim,removeUnsupportedTemporalNotes} from '../analytics/temporalMotionEvidence';
import {describeEvidenceFrameP7G1038} from './vertexSafeFrameLabelP7G1038';
import { runtimeCurriculumContext } from '../curriculum/knowledgeRetrieval';
import { ADVANCE_SCOUT_SYSTEM_PROMPT, SPECIAL_TEAMS_SYSTEM_PROMPT } from '../prompts/advanceScout';
import { validateSpecialistResponse } from '../curriculum/specialistResponse';

export interface AIExecutionOptions {
  modelOverride?: string;
  analysisRunId?: string;
}

/**
 * Continuous snap-clip video is billed as paid Vertex input on top of the canonical frames, so it is opt-in:
 * only the exact value 'true' enables it. Any other value, or none, analyzes the canonical frames alone.
 */
export function isTacticalVideoEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.VQC_ENABLE_DYNAMIC_TACTICAL === 'true';
}

export class GeminiAIService {
  private static clientInstance: GoogleGenAI | null = null;

  private static getTacticalVideoFps(): number {
    const configured = Number(process.env.VQC_TACTICAL_VIDEO_FPS ?? 4);
    if (!Number.isInteger(configured) || configured < 1 || configured > 24) {
      throw new StructuredOutputError(
        'VQC_TACTICAL_VIDEO_FPS must be an integer from 1 through 24.',
        { configuredValue: process.env.VQC_TACTICAL_VIDEO_FPS }
      );
    }
    return configured;
  }

  public static setClientForTesting(fakeClient: any): void {
    this.clientInstance = fakeClient;
  }

  private static getVertexClient(): GoogleGenAI {
    if (!this.clientInstance) {
      const project = GCPConfig.getProjectId();
      // The Gemini 3.x/4 models are served through the Vertex global endpoint.
      // Keep Firestore and GCS in their existing regions; only generative inference is global.
      const location = process.env.VQC_VERTEX_INFERENCE_LOCATION || 'global';

      if (process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || process.env.GCP_SERVICE_ACCOUNT_KEY) {
        const raw =
          process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON || process.env.GCP_SERVICE_ACCOUNT_KEY!;
        const credentials = JSON.parse(raw);
        this.clientInstance = new GoogleGenAI({
          vertexai: true,
          project,
          location,
          googleAuthOptions: {
            credentials
          }
        });
      } else {
        this.clientInstance = new GoogleGenAI({
          vertexai: true,
          project,
          location
        });
      }
    }
    return this.clientInstance;
  }

  /** The one entry point of the four paid agents to the Gemini SDK (the call shape the spend gate and the 429 retry wrap). */
  private static callModel(client: GoogleGenAI, _agent: string, request: any): Promise<any> {
    return client.models.generateContent(request);
  }

  /** Read-only SDK models.get (GET): no generateContent, no video frames, no billable model tokens.
   * Visibility is not a successful inference test.
   */
  public static inspectModelMetadata(model:string):Promise<ModelMetadataReadiness>{
    return probeVertexModelMetadata(model,()=>this.getVertexClient().models.get({model}));
  }

  /**
   * EXACTLY ONE paid, bounded text-only request — called only from the
   * explicitly cost-acknowledged, authenticated smoke-test API.
   * No video, snapshots, full-game pipeline, fallback, loops or retries.
   */
  public static async runFlagshipInferenceSmoke(model:string,ownerId:string):Promise<FlagshipInferenceSmokeResult>{
    // Prompt contract version 1, not a fabricated snap evidence version.
    // A repeated smoke request in the same UTC window shares one provider
    // idempotency key across instances; the persisted budget ledger rejects replay.
    const requestId=deriveWindowedPaidVertexRequestIdP0({
      ownerId,agent:'MODEL_SMOKE_TEST',modelName:model,
      sourceSha256:fingerprintPaidVertexSourceP0({
        contract:'VQC-FLAGSHIP-SMOKE-PROMPT-01',response:'vqc_smoke_test=OK'
      }),atUtc:new Date()
    });
    const response=await meteredVertexCall(
      ()=>this.getVertexClient().models.generateContent({
        model,
        contents:[{role:'user',parts:[{text:'Return ONLY the JSON object {"vqc_smoke_test":"OK"}. Do not include any other fields.'}]}],
        config:{
          responseMimeType:'application/json',
          ...samplingFor(model),
          ...buildVertexExecutionProfileP7G1013(model,'MODEL_SMOKE_TEST'),
          maxOutputTokens:MAX_FLAGSHIP_SMOKE_OUTPUT_TOKENS
        }
      }),
      {ownerId,gameId:null,snapId:null,analysisRunId:requestId,
       agent:'MODEL_SMOKE_TEST',modelName:model,evidenceVersion:1,requestId}
    );
    const usage=parseVertexUsage(response.usageMetadata);
    const verified=verifyFlagshipSmokeOutput(response.text);
    return {status:verified?'INFERENCE_OK':'MODEL_RESPONDED_BUT_INVALID',
      model,timestamp:new Date().toISOString(),inferenceRequestCompleted:true,
      structuredOutputVerified:verified,
      tokens:{
        input:usage.inputTokens,output:usage.outputTokens,thinking:usage.thoughtsTokens??null,
        total:usage.totalTokens,source:usage.usageSource
      },
      message:verified
        ? 'Inferência de texto executada e JSON mínimo validado. Multimodalidade, quota sustentada e precisão tática ainda não foram verificadas.'
        : 'O modelo respondeu, mas não produziu o JSON esperado. A chamada pode ter sido cobrada; confira o registro de tokens.'
    };
  }

  /** ONE user-authorized image-only benchmark; no film replay or film agents.
   * No human label or reference note enters the model prompt.
   */
  public static async runSingleFrameVision(params:{
    ownerId:string;gameId:string;snapId:string;modelName:string;
    frameIndex:number;frameUri:string;ingestHint:string;analysisRunId:string;
    snap:SnapMaster;requestId:string;evidenceVersion:number
  }):Promise<SingleFramePrediction|null>{
    const prompt=`You are reviewing ONE real still image of an American football play near the snap.
Describe ONLY what is unambiguously visible. Do not invent movement, blocking,
routes, defensive coverage or team identity. You have no access to the coach's
answer or notes. The visual team-side direction is not necessarily offense-left.
Left/right MUST be determined from the offense's perspective facing the defense,
never the viewer's screen. The QB/center and line direction are evidence.
If the offense's perspective cannot be determined, return UNKNOWN.
Only SIX formation categories are allowed: TRIPS LEFT (3X1, LEFT),
TRIPS RIGHT (1X3, RIGHT), TRIPS LEFT 3X0 (3X0, LEFT),
TRIPS RIGHT 0X3 (0X3, RIGHT), DOUBLES 2X2 (2X2, NONE), UNKNOWN (UNKNOWN, UNKNOWN).
Do not count offensive linemen among receivers; avoid assuming TE attached
or offensive personnel from a cropped camera image.
Coach-declared camera/uniform metadata is UNVERIFIED and may be wrong:
${params.ingestHint}
Return ONLY an object with keys formation,distribution,tripsSide,visualEvidence,limitations.
visualEvidence and limitations must be concise plain strings (<=500 chars).
When evidence is unclear, abstain with UNKNOWN for all three categorical fields.`;
    // Reuse these exact outgoing parts for the central media-boundary check.
    const mediaParts:Part[]=[{fileData:{fileUri:params.frameUri,mimeType:'image/jpeg'}}];
    const response=await meteredVertexCall(()=>this.getVertexClient().models.generateContent({
      model:params.modelName,
      contents:[{role:'user',parts:[
        ...mediaParts,
        {text:prompt}
      ]}],
      config:{responseMimeType:'application/json',...samplingFor(params.modelName),
        ...buildVertexExecutionProfileP7G1013(params.modelName,'SINGLE_FRAME_BENCHMARK'),
        maxOutputTokens:1536}
    }),{ownerId:params.ownerId,gameId:params.gameId,snapId:params.snapId,
        analysisRunId:params.analysisRunId,agent:'SINGLE_FRAME_BENCHMARK',
        modelName:params.modelName,evidenceVersion:params.evidenceVersion,
        requestId:params.requestId,media:{snap:params.snap,parts:mediaParts}});
    return parseSingleFramePrediction(response.text);
  }

  /**
   * Model routing. Gemini 3.1 Pro Preview is the documented highest-reasoning
   * Gemini Pro in the Vertex model catalog. Legacy persisted 2.5 Pro is migrated
   * by FirestoreRepository once, but explicit overrides remain respected.
   */
  public static resolveVertexModel(
    requestedModelOrOptions: string | AIExecutionOptions | undefined,
    role: 'TAGGER' | 'FORMATION' | 'TACTICAL' | 'QC'
  ): string {
    const requested = typeof requestedModelOrOptions === 'string'
      ? requestedModelOrOptions.trim()
      : requestedModelOrOptions?.modelOverride?.trim();
    if (requested) return requested;
    // VQC 7.3 default: legacy GEMINI_DEEP_MODEL / VERTEX_* envs must not
    // silently downgrade specialist agents to 2.5. Explicit modelOverride
    // and new VQC_VERTEX_FLAGSHIP_MODEL remain user-controlled.
    return process.env.VQC_VERTEX_FLAGSHIP_MODEL || VQC_FLAGSHIP_MODEL;
  }

  /** Specialist AI reads only already-audited VQC records, never source benchmark records as opponent facts. */
  public static async runEvidenceSpecialist(
    agent: 'SCOUT' | 'SPECIAL_TEAMS',
    validatedBrief: unknown,
    evidenceIds: string[],
    ownerId: string
  ): Promise<{ model: string; claims: ReturnType<typeof validateSpecialistResponse>['claims']; rejected: string[] }> {
    if (evidenceIds.length === 0) throw new Error('No validated VQC evidence available for specialist inference');
    if (evidenceIds.length > 2000) throw new Error('Too many specialist records for a single model request');
    const input = JSON.stringify(validatedBrief);
    if (input.length > 180_000) throw new Error('Specialist request exceeds maximum evidence context');
    const model = this.resolveVertexModel(undefined, 'TACTICAL');
    // Snapshot the exact audited brief + cited evidence, not untrusted
    // coach-supplied nonce or a random requestId on each retry.
    const requestId=deriveWindowedPaidVertexRequestIdP0({
      ownerId,agent,modelName:model,
      sourceSha256:fingerprintPaidVertexSourceP0({
        contract:'VQC-SPECIALIST-BRIEF-01',brief:validatedBrief,
        evidenceIds:[...evidenceIds].sort()
      }),atUtc:new Date()
    });
    const client = this.getVertexClient();
    const system = agent === 'SCOUT' ? ADVANCE_SCOUT_SYSTEM_PROMPT : SPECIAL_TEAMS_SYSTEM_PROMPT;
    const response = await meteredVertexCall(() => client.models.generateContent({
      model,
      contents: [{ role: 'user', parts: [{ text: `${system}\n\n${runtimeCurriculumContext(agent)}\n\n` +
        'Source of truth is ONLY the following audited VQC structured evidence.\n' + input +
        '\nReturn JSON object {"claims":[{"statement":"...", "kind":"OBSERVATION|TENDENCY", ' +
        '"evidenceIds":["existing-id"], "confidence":"HIGH|MEDIUM|LOW"}]}.\n' +
        'Only include cited record identifiers from the input; no new IDs. ' +
        'A tendency requires at least five distinct evidence IDs. Empty claims is valid.' }] }],
      config: { responseMimeType: 'application/json', ...samplingFor(model),
        ...buildVertexExecutionProfileP7G1013(model,agent) }
    }), {ownerId,gameId:null,snapId:null,analysisRunId:requestId,
          agent,modelName:model,evidenceVersion:1,requestId});
    const text = response.text || '';
    if (!text) throw new StructuredOutputError('Specialist returned no JSON output', { agent });
    let parsed: unknown;
    try { parsed = JSON.parse(text); }
    catch { throw new StructuredOutputError('Specialist returned malformed JSON', { agent }); }
    return { model, ...validateSpecialistResponse(parsed, evidenceIds) };
  }

  private static capAiConfidence(c?: ConfidenceLevel): ConfidenceLevel {
    if (!c) return 'UNKNOWN';
    return c === 'CONFIRMED' ? 'HIGH' : c;
  }

  /**
   * Computes a deterministic cache/window key from a snap's clipStartSeconds, snapMomentSeconds, and clipEndSeconds.
   */
  public static getMediaWindowKey(snap: Pick<SnapMaster, 'clipStartSeconds' | 'snapMomentSeconds' | 'clipEndSeconds'>): string {
    return `${Number(snap.clipStartSeconds ?? 0).toFixed(2)}:${Number(snap.snapMomentSeconds ?? 3.0).toFixed(2)}:${Number(snap.clipEndSeconds ?? 10.0).toFixed(2)}`;
  }

  /**
   * Builds the VisualEvidenceLineage object recording the exact GCS artifacts and timestamps fed to Vertex AI.
   */
  public static buildVisualEvidenceLineage(snap: SnapMaster, clip?: ClipRecord): VisualEvidenceLineage {
    const frames = Array.isArray(snap.extractedFrames) ? snap.extractedFrames : [];
    const evidenceVersion =
      typeof snap.evidenceVersion === 'number' && snap.evidenceVersion >= 1 ? snap.evidenceVersion : 1;
    return {
      snapClipGcsUri: snap.snapClipGcsUri || clip?.gcsUri,
      frameGcsUris: frames.map((f) => f.gcsUri).filter(Boolean),
      frameTimestamps: frames.map((f) => f.timestampSeconds),
      frameRelativeOffsets: frames.map((f) => f.offsetFromSnapSeconds),
      filmAngle: snap.filmAngle,
      filmQuality: snap.filmQuality,
      mediaWindowKey: this.getMediaWindowKey(snap),
      evidenceVersion
    };
  }

  /**
   * Builds multimodal fileData parts from the snap's sliced sub-clip and 12 extracted JPEG frames in GCS.
   */
  private static buildMediaParts(params: {
    snap: SnapMaster;
    clip?: ClipRecord;
    includeVideo: boolean;
    includeFrames: boolean;
    videoFps?: number;
  }): Part[] {
    const parts: Part[] = [];

    if (params.includeVideo) {
      // Never substitute the uploaded full-game clip for a missing snap
      // subclip: a fallback bypasses the physical play window contract.
      const videoGcsUri = params.snap.snapClipGcsUri;
      if (!videoGcsUri || !videoGcsUri.startsWith('gs://')) {
        throw new VertexAIError('VQC_P7G1038_VERIFIED_SNAP_SUBCLIP_REQUIRED',false);
      }
      if (videoGcsUri.startsWith('gs://')) {
        parts.push({
          fileData: {
            fileUri: videoGcsUri,
            mimeType: 'video/mp4'
          },
          videoMetadata: { fps: params.videoFps ?? 1 }
        });
      }
    }

    if (params.includeFrames && Array.isArray(params.snap.extractedFrames)) {
      for (const frame of params.snap.extractedFrames) {
        if (frame.gcsUri && frame.gcsUri.startsWith('gs://')) {
          parts.push({
            fileData: {
              fileUri: frame.gcsUri,
              mimeType: 'image/jpeg'
            }
          });
          parts.push({
            text: describeEvidenceFrameP7G1038({frame,context:'PLAY'})
          });
        }
      }
    }

    return parts;
  }

  /**
   * Builds a narrow pre-snap/snap evidence pack for the independent Formation Verifier.
   * The verifier intentionally does not need late-play frames; reducing irrelevant evidence
   * makes eligible counting and geometry classification more stable.
   */
  private static buildFormationMediaParts(snap: SnapMaster): Part[] {
    const parts: Part[] = [];
    const allFrames = Array.isArray(snap.extractedFrames) ? snap.extractedFrames : [];
    let formationFrames = allFrames.filter(
      (frame) => frame.offsetFromSnapSeconds >= -2.0 && frame.offsetFromSnapSeconds <= 0.125
    );
    if (formationFrames.length < 2) formationFrames = allFrames.slice(0, Math.min(5, allFrames.length));

    for (const frame of formationFrames) {
      if (!frame.gcsUri || !frame.gcsUri.startsWith('gs://')) continue;
      parts.push({ fileData: { fileUri: frame.gcsUri, mimeType: 'image/jpeg' } });
      parts.push({
        text: describeEvidenceFrameP7G1038({frame,context:'FORMATION'})
      });
    }
    return parts;
  }

  /**
   * VQC 7.1 independent Formation & Structure Verifier.
   * It performs a second visual census after Film Tagger and is deliberately isolated from
   * tactical/coverage reasoning. Numeric geometry is reconciled deterministically afterward.
   */
  public static async runFormationVerifier(
    snap: SnapMaster,
    claimedGeometry: FormationGeometry,
    claimedFormationFamily: string,
    claimedFormation: string,
    options?: AIExecutionOptions
  ): Promise<{
    verification: FormationVerificationRecord;
    snapUpdates: Partial<SnapMaster>;
    aiLineage: AIExecutionLineage;
    analysisRunRecord: AnalysisRunRecord;
    rawOutput: string;
    modelUsed: string;
  }> {
    const client = this.getVertexClient();
    const modelName = this.resolveVertexModel(options, 'FORMATION');
    const startedAtMs = Date.now();
    const evidenceVersion = snap.evidenceVersion || 1;
    const analysisRunId = options?.analysisRunId || snap.currentAnalysisRunId || `RUN-${crypto.randomUUID()}`;
    const frameParts = this.buildFormationMediaParts(snap);
    if (frameParts.length === 0) {
      throw new VertexAIError(
        `Cannot execute Formation Verifier for snap ${snap.snapId}: no pre-snap/snap frames are available.`,
        false,
        { snapId: snap.snapId }
      );
    }
    // The verifier also watches the snap sub-clip: one still frame cannot show who is on the line or off it.
    const snapClip = snap.snapClipGcsUri && snap.snapClipGcsUri.startsWith('gs://')
      ? this.buildMediaParts({ snap, includeVideo: true, includeFrames: false })
      : [];
    const mediaParts = [...snapClip, ...frameParts];
    const prompt = `${filmIngestHint(snap.filmIngestContext)}\n\nIndependently verify the offensive formation for Snap ${snap.snapId}.

SECOND-CHECK RULE: you are a second, independent look at the snap video and frames. You are intentionally NOT shown the Film Tagger's reading: when a second reader is shown the first one's answer it tends to repeat it, including its mistakes. Describe only what you see. The server compares your player list with the Film Tagger's player list; where they differ, a coach decides, so neither of you is the authority.
Work in this order:
1. Use SCREEN TERMS ONLY, as the image shows them; never convert to the offense's own left/right (the server does that), and do not assume the field runs horizontally: the camera may be behind an end zone. The offensive line lies ALONG a yard line, so look first at which way the yard lines run on the screen: left-right means the line is horizontal and the defense is ABOVE or BELOW it (across = SCREEN_LEFT / SCREEN_RIGHT); up-down means the defense is LEFT or RIGHT of it (across = SCREEN_TOP / SCREEN_BOTTOM). A drone or high camera often shows the yard lines horizontal with the play going up or down the screen. Name the direction of the yard lines in census.orientationEvidence. In census.defenseOnScreen and census.orientationEvidence, say where the DEFENSE lines up relative to the offensive line on the screen (ABOVE, BELOW, LEFT, RIGHT or UNKNOWN) and why.
2. In census.players, list every offensive player you see: role (QB, RB, TE, WR, OL), across (SCREEN_LEFT or SCREEN_RIGHT of the center when the line runs across the screen, SCREEN_TOP or SCREEN_BOTTOM when it runs up and down, CENTER only for backfield players), placement (ATTACHED in the line next to the OL, DETACHED split out, BACKFIELD behind the line) and the frame index. List exactly five non-QB eligibles. Do this BEFORE comparing with the proposal. The server computes the counts from this list, so do not rely on your own summary of the counts.
3. If a player cannot be placed with confidence, leave that count UNKNOWN instead of guessing.

Return the alignment AT THE SNAP. The geometry fields are still required, but the server recomputes the counts from your player list, so fill them from that same list. The QB is excluded. A primary RB who remains in the backfield is excluded from receiver distribution; if flexed out at the snap, include that player on the appropriate side.

Critical regression rule: a 3x1/1x3 count or a two-back 3x0/0x3 count is TRIPS even when the receivers are widely spread. BUNCH/STACK/CONDENSED are modifiers. A 2x2 count is DOUBLES / 2x2.

If the camera does not support a trustworthy count, return CONTESTED and UNKNOWN rather than guessing.`;

    let response: any;
    try {
      response = await meteredVertexCall(() => retryOnVertexQuota(() => this.callModel(client, 'FORMATION_VERIFIER', {
        model: modelName,
        contents: [{ role: 'user', parts: [...mediaParts, { text: `${FORMATION_VERIFIER_SYSTEM_PROMPT}\n\n${runtimeCurriculumContext('FORMATION')}\n\n${prompt}` }] }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: FormationVerifierVertexResponseSchema,
          ...samplingFor(modelName),
          ...buildVertexExecutionProfileP7G1013(modelName,'FORMATION_VERIFIER')
        }
      }), 'FORMATION_VERIFIER'), {ownerId:snap.ownerId||'',gameId:snap.gameId,snapId:snap.snapId,
        analysisRunId:analysisRunId??null,agent:'FORMATION_VERIFIER',modelName,
        evidenceVersion,requestId:derivePaidVertexStageRequestIdP7G1026(
          snap,analysisRunId,evidenceVersion,'FORMATION_VERIFIER'),media:{snap,parts:mediaParts}});
    } catch (apiErr: any) {
      throw asVertexInvocationError(apiErr,'FORMATION_VERIFIER',modelName,snap.snapId);
    }

    const rawOutput = response.text || '';
    if (!rawOutput) throw new StructuredOutputError(`Formation Verifier returned an empty response.${truncationNote(response)}`, { snapId: snap.snapId, modelName });

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawOutput);
    } catch (err: any) {
      throw new StructuredOutputError(`Formation Verifier returned invalid JSON: ${err.message}.${truncationNote(response)}`, { snapId: snap.snapId, modelName });
    }
    const validated = FormationVerifierResponseSchema.safeParse(parsed);
    if (!validated.success) {
      throw new StructuredOutputError(`Formation Verifier output failed schema validation: ${validated.error.message}`, {
        snapId: snap.snapId,
        modelName,
        issues: validated.error.issues
      });
    }

    const d = validated.data;
    // Independent verifier recounts at-snap geometry, not a hypothetical causal
    // history. Pre-motion distribution requires proof beyond conflicting labels.
    d.geometry.preMotionDistribution='UNKNOWN';
    const verifierNotes=removeUnsupportedTemporalNotes(d.geometry.notes);
    d.geometry.notes=verifierNotes.notes;
    const verifierIssues=removeUnsupportedTemporalNotes(d.issues);
    d.issues=verifierIssues.notes;
    if(verifierNotes.removed+verifierIssues.removed>0)
      d.issues.push('FORMATION_VERIFIER_TEMPORAL_NOTES_WITHHELD: unverified movement assertions removed.');
    if(hasPositiveTemporalClaim(d.explanation)){
      d.issues=[...d.issues,
        'FORMATION_VERIFIER_TEMPORAL_UNSUPPORTED: motion/shift narrative withheld pending independent tracking.'];
      d.explanation='At-snap formation recount only. Any alleged pre-snap motion or transition is unverified.';
    }
    // Same rule as the Tagger: the verifier's counts come from the players it listed, not from its own summary.
    const verifierCensus = normalizeOffenseCensus(d.census, snap.extractedFrames?.length || 0);
    const verifierCensusApplied = applyCensusToGeometry(d.geometry as FormationGeometry, verifierCensus, coachFacingFromContext(snap.filmIngestContext));
    if (verifierCensusApplied.applied) d.geometry = verifierCensusApplied.geometry as typeof d.geometry;
    else if (verifierCensusApplied.notes.length) d.geometry.notes = [...d.geometry.notes, ...verifierCensusApplied.notes];
    d.geometry = gateFormationFrameEvidence(d.geometry as FormationGeometry, snap.extractedFrames || [], snap.snapMomentSeconds, verifierCensusApplied.applied ? verifierCensus : null) as typeof d.geometry;
    const deterministic = reconcileFormationClassification({
      geometry: d.geometry,
      claimedFamily: d.correctedFormationFamily,
      claimedFormation: d.correctedFormation,
      claimedConfidence: d.geometry.confidence
    });
    const decision = decideFormationVerification({
      verifierGeometry: d.geometry,
      taggerGeometry: claimedGeometry,
      modelStatus: d.status
    });
    let status = decision.status;
    const issues = [...d.issues, ...deterministic.warnings, ...decision.issues];
    if (decision.comparison.status !== 'AGREE') {
      issues.push(
        `Independent geometry comparison ${decision.comparison.status}: ${decision.comparison.reasons.join(', ') || 'unresolved census'}.`
      );
    }

    // Both censuses were usable and differ: keep what the Film Tagger read on the snap, record the verifier's reading
    // only in the verification record, and leave the decision to the coach.
    let keepTaggerReading = status === 'CONTESTED' && decision.comparison.status === 'DISAGREE';
    if (decision.comparison.status === 'DISAGREE' && snap.offenseCensus && verifierCensus) {
      const where = compareCensuses(snap.offenseCensus, verifierCensus, 'Tagger', 'Verifier');
      if (where.length) issues.push(`CENSUS_DIFFERENCES (eligibles by side/placement): ${where.join('; ')}.`);
    }
    let agreesWithTagger = decision.agreesWithTagger;
    let finalFamily: string = status === 'CONTESTED' ? 'UNKNOWN' : decision.canonicalFamily;
    let finalFormation: string = status === 'CONTESTED' ? 'UNKNOWN' : decision.canonicalFormation;
    // Two reads differ: a third independent, blind read breaks the tie. Two of three agree -> that reading stands (an AI
    // majority, still overridable by the coach); all three differ, or the third read fails -> still the coach's decision.
    if (keepTaggerReading) {
      const third = await this.runFormationTiebreakRead({ client, snap, modelName, mediaParts, prompt, analysisRunId, evidenceVersion });
      const outcome = resolveFormationTiebreak({
        tagger: claimedGeometry, verifier: d.geometry, third: 'error' in third ? null : third,
        taggerLabel: `"${snap.formation || 'UNKNOWN'}" (${snap.formationFamily || 'UNKNOWN'})`,
        verifierLabel: `"${decision.canonicalFormation}" (${decision.canonicalFamily})`,
        error: 'error' in third ? third.error : undefined
      });
      issues.push(...outcome.issues);
      if (outcome.winner === 'VERIFIER') {
        status = 'CORRECTED';
        keepTaggerReading = false;
        agreesWithTagger = false;
        finalFamily = decision.canonicalFamily;
        finalFormation = decision.canonicalFormation;
      } else if (outcome.winner === 'TAGGER') {
        status = 'VERIFIED';
        agreesWithTagger = true;
        finalFamily = snap.formationFamily || 'UNKNOWN';
        finalFormation = snap.formation || 'UNKNOWN';
      }
    }
    if (keepTaggerReading && status === 'CONTESTED') {
      issues.push(
        `FORMATION_AI_DISAGREEMENT: Film Tagger read "${snap.formation || 'UNKNOWN'}" (${snap.formationFamily || 'UNKNOWN'}); ` +
        `independent verifier counted "${decision.canonicalFormation}" (${decision.canonicalFamily}). Coach decision required.`
      );
    }
    const nowIso = new Date().toISOString();

    const verification: FormationVerificationRecord = {
      status,
      agreesWithFilmTagger: agreesWithTagger,
      correctedFormationFamily: finalFamily,
      correctedFormation: finalFormation,
      geometry: d.geometry,
      census: verifierCensus ?? undefined,
      issues,
      explanation: d.explanation,
      modelName,
      promptVersion: FORMATION_VERIFIER_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      evidenceVersion,
      analysisRunId,
      verifiedAt: nowIso
    };

    const nextEvidence: ClassificationEvidenceMap = {
      ...(snap.classificationEvidence || buildClassificationEvidenceMap(snap, 'FILM_TAGGER'))
    };
    const verifierConfidence = status === 'CONTESTED' ? 'UNKNOWN' : this.capAiConfidence(d.geometry.confidence);
    const priorIds = Array.from(new Set([
      ...(nextEvidence.formationFamily?.sourceObservationIds || []),
      ...(nextEvidence.formation?.sourceObservationIds || [])
    ]));
    if (!keepTaggerReading) {
    nextEvidence.formationFamily = {
      value: finalFamily,
      confidence: verifierConfidence,
      sourceObservationIds: finalFamily === 'UNKNOWN' ? [] : priorIds,
      provenance: finalFamily === 'UNKNOWN' ? 'UNANALYZED' : 'FORMATION_VERIFIER',
      uncertaintyReason: status === 'CONTESTED' ? issues.join(' | ') || 'Formation verifier could not establish geometry' : undefined,
      updatedAt: nowIso
    };
    nextEvidence.formation = {
      value: finalFormation,
      confidence: verifierConfidence,
      sourceObservationIds: finalFormation === 'UNKNOWN' ? [] : priorIds,
      provenance: finalFormation === 'UNKNOWN' ? 'UNANALYZED' : 'FORMATION_VERIFIER',
      uncertaintyReason: status === 'CONTESTED' ? issues.join(' | ') || 'Formation verifier could not establish geometry' : undefined,
      updatedAt: nowIso
    };
    }

    const visualEvidence = this.buildVisualEvidenceLineage(snap);
    const latencyMs = Date.now() - startedAtMs;
    const usage = response.usageMetadata || {};
    const aiLineage: AIExecutionLineage = {
      agentName: 'FORMATION_VERIFIER',
      modelName,
      promptVersion: FORMATION_VERIFIER_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      executedAt: nowIso,
      latencyMs,
      evidenceVersion,
      analysisRunId,
      inputTokens: usage.promptTokenCount,
      outputTokens: usage.candidatesTokenCount,
      totalTokens: usage.totalTokenCount,
      rawModelOutput: rawOutput.slice(0, 2000),
      schemaValidationErrors: [],
      semanticValidationWarnings: issues,
      visualEvidence
    };
    const analysisRunRecord: AnalysisRunRecord = {
      runId: `${analysisRunId}_FORMATION_VERIFIER`,
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: snap.ownerId || '',
      evidenceVersion,
      analysisRunId,
      agentName: 'FORMATION_VERIFIER',
      modelName,
      promptVersion: FORMATION_VERIFIER_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      executedAt: nowIso,
      latencyMs,
      rawModelOutput: rawOutput,
      parsedModelOutput: d as unknown as Record<string, unknown>,
      schemaValidationErrors: [],
      semanticValidationWarnings: issues,
      visualEvidence
    };

    return {
      verification,
      snapUpdates: keepTaggerReading
        ? { formationVerification: verification, currentAnalysisRunId: analysisRunId }
        : {
            formationGeometry: d.geometry,
            formationVerification: verification,
            formationFamily: finalFamily,
            formation: finalFormation,
            classificationEvidence: nextEvidence,
            currentAnalysisRunId: analysisRunId
          },
      aiLineage,
      analysisRunRecord,
      rawOutput,
      modelUsed: modelName
    };
  }

  /**
   * Third, blind read of the snap formation, run only when the Film Tagger and the verifier disagree. Same media and the
   * same instructions as the verifier, its own paid agent (so its request id is its own and the verifier's replay guard
   * does not block it). Any failure is returned as an error: the tie-break never breaks the verifier stage.
   */
  private static async runFormationTiebreakRead(input: {
    client: GoogleGenAI; snap: SnapMaster; modelName: string; mediaParts: Part[]; prompt: string;
    analysisRunId: string; evidenceVersion: number;
  }): Promise<TiebreakThirdRead | { error: string }> {
    const { client, snap, modelName, mediaParts, prompt, analysisRunId, evidenceVersion } = input;
    try {
      const response = await meteredVertexCall(() => retryOnVertexQuota(() => this.callModel(client, 'FORMATION_TIEBREAK', {
        model: modelName,
        contents: [{ role: 'user', parts: [...mediaParts, { text: `${FORMATION_VERIFIER_SYSTEM_PROMPT}\n\n${runtimeCurriculumContext('FORMATION')}\n\n${prompt}` }] }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: FormationVerifierVertexResponseSchema,
          ...samplingFor(modelName),
          ...buildVertexExecutionProfileP7G1013(modelName, 'FORMATION_TIEBREAK')
        }
      }), 'FORMATION_TIEBREAK'), {ownerId:snap.ownerId||'',gameId:snap.gameId,snapId:snap.snapId,
        analysisRunId:analysisRunId??null,agent:'FORMATION_TIEBREAK',modelName,
        evidenceVersion,requestId:derivePaidVertexStageRequestIdP7G1026(
          snap,analysisRunId,evidenceVersion,'FORMATION_TIEBREAK'),media:{snap,parts:mediaParts}});
      const validated = FormationVerifierResponseSchema.safeParse(JSON.parse(response.text || ''));
      if (!validated.success) return { error: 'the third read failed schema validation' };
      const d = validated.data;
      const census = normalizeOffenseCensus(d.census, snap.extractedFrames?.length || 0);
      const applied = applyCensusToGeometry(d.geometry as FormationGeometry, census, coachFacingFromContext(snap.filmIngestContext));
      return { geometry: gateFormationFrameEvidence((applied.applied ? applied.geometry : d.geometry) as FormationGeometry, snap.extractedFrames || [], snap.snapMomentSeconds, applied.applied ? census : null), modelStatus: d.status };
    } catch (err: any) {
      return { error: String(err?.code || err?.message || 'unknown error').slice(0, 160) };
    }
  }

  private static assertSnapTimingReadyForAnalysis(snap: SnapMaster): void {
    const allowAiAssisted = process.env.VQC_ALLOW_AI_ASSISTED_SNAP === 'true';
    const isConfirmed = snap.segmentationStatus === 'COACH_CONFIRMED';
    const isApprovedAiAssisted = allowAiAssisted && snap.segmentationStatus === 'AI_ASSISTED';
    if (!isConfirmed && !isApprovedAiAssisted) {
      throw new StructuredOutputError(
        `Snap ${snap.snapId} has an unconfirmed snap moment. Mark/confirm T=0 before AI film analysis so pre-snap and first-step frames are temporally valid.`,
        {
          snapId: snap.snapId,
          segmentationStatus: snap.segmentationStatus || 'UNCONFIRMED',
          snapMomentSource: snap.snapMomentSource || 'DEFAULT_ESTIMATE',
          snapMomentSeconds: snap.snapMomentSeconds
        }
      );
    }
  }

  /**
   * Stage 1A: Film Tagger (precision model via Vertex AI) + Stage 1B independent Formation Verifier
   * Receives the real gs:// snap video sub-clip + 12 gs:// extracted JPEG frames.
   * Generates a fresh analysisRunId bound to snap.evidenceVersion.
   */
  public static async runFilmTagger(
    snap: SnapMaster,
    clip?: ClipRecord,
    optionsOrModel?: string | { modelOverride?: string; analysisRunId?: string },
    explicitAnalysisRunId?: string
  ): Promise<{
    snapUpdates: Partial<SnapMaster>;
    observations: RawObservation[];
    limitations: string[];
    rawOutput: string;
    modelUsed: string;
    aiLineage: AIExecutionLineage;
    analysisRunRecord: AnalysisRunRecord;
    formationVerifier: FormationVerificationRecord;
    formationVerifierLineage: AIExecutionLineage;
    formationVerifierRunRecord: AnalysisRunRecord;
    analysisRunId: string;
  }> {
    this.assertSnapTimingReadyForAnalysis(snap);
    const client = this.getVertexClient();
    const modelName = this.resolveVertexModel(optionsOrModel, 'TAGGER');
    const startedAtMs = Date.now();
    const evidenceVersion =
      typeof snap.evidenceVersion === 'number' && snap.evidenceVersion >= 1 ? snap.evidenceVersion : 1;
    const resolvedExplicitRunId =
      explicitAnalysisRunId ||
      (typeof optionsOrModel === 'object' && optionsOrModel !== null
        ? optionsOrModel.analysisRunId
        : undefined);
    const analysisRunId = resolvedExplicitRunId || `RUN-${crypto.randomUUID()}`;

    const mediaParts = this.buildMediaParts({
      snap,
      clip,
      includeVideo: true,
      includeFrames: true
    });

    if (mediaParts.length === 0) {
      throw new VertexAIError(
        `Cannot execute Film Tagger for snap ${snap.snapId}: No gs:// video URI or extracted gs:// frame URIs are attached to this snap.`,
        false,
        { snapId: snap.snapId }
      );
    }

    const prompt = `${filmIngestHint(snap.filmIngestContext)}\n\nAnalyze this real American Football snap film clip and the chronological high-density extracted frames:
Snap ID: ${snap.snapId}
Clip Name: ${snap.clipFile}
Camera Angle Hint: ${snap.filmAngle}
Film Quality Hint: ${snap.filmQuality}
Down & Distance Context: ${snap.down !== null ? `Down ${snap.down}` : 'UNKNOWN Down'} & ${snap.distance !== null ? `${snap.distance} yds` : 'UNKNOWN Distance'} (${snap.downBucket} / ${snap.distanceBucket})
Field Position Context: ${snap.yardLine !== null ? `Yard ${snap.yardLine}` : 'UNKNOWN Yard Line'}, Hash ${snap.hash}, Zone ${snap.fieldZone}
Offense: ${snap.offenseTeam} | Defense: ${snap.defenseTeam}
Clip Window: ${snap.clipStartSeconds}s to ${snap.clipEndSeconds}s (Snap Moment at ${snap.snapMomentSeconds}s)

CRITICAL EVIDENCE-FIRST RULES:
- Observe what is actually visible in the provided video and extracted frames.
- When a formation, backfield alignment, motion, front, rotation, or play outcome IS clearly visible in the frames, classify it using the canonical football terms below.
- If a detail is cut off by the camera angle or cannot be verified visually, you MUST output "UNKNOWN" for strings/enums or null for numeric counts.
- NEVER guess or fabricate football alignments, personnel, coverages, or results when obscured.

MANDATORY NFL / NCAA QUALITY CONTROL FILM READING PROTOCOL:
1. UNIFORM & ALIGNMENT ANCHORING:
   - Identify both teams by jersey color in an early observation.
   - The OFFENSE is strictly the team whose 5 interior offensive linemen are set at the line of scrimmage protecting the Quarterback, with eligible receivers split out or attached.
   - The DEFENSE is aligned across the neutral zone attacking or covering.
   - Establish the Line of Scrimmage (yard line where ball is snapped) and the direction of advance.
   - ORIENTATION FIRST: the offensive line lies ALONG a yard line (a white line across the field). Look at which way the yard lines run on the screen before you place anyone. If they run left-right, the line of scrimmage is horizontal and the defense is ABOVE or BELOW the offensive line (positions along the line are SCREEN_LEFT / SCREEN_RIGHT); if they run up-down, the defense is LEFT or RIGHT of it (positions along the line are SCREEN_TOP / SCREEN_BOTTOM). A drone or high camera often shows the yard lines horizontal with the play going up or down the screen: do not assume the line is vertical. Say which way the yard lines run in census.orientationEvidence.
2. PRE-SNAP FORMATION & BACKFIELD:
   - Is QB Under Center or in Shotgun (~4-7 yards deep)?
   - Where is the Running Back? (Offset right, offset left, pistol, or empty).
   - Count eligible receivers on the left vs right outside the offensive tackles (2x2 Doubles, 3x1 Trips, etc.).
3. POST-SNAP PLAY TYPE (TRACK THE BALL IN QB HANDS):
   - At the snap, look directly at the Quarterback's hands:
   - Did the QB physically hand the ball off to the running back? If NOT, this is NOT an Inside Zone or Run play.
   - If the QB takes a pass drop, holds the football, and scans downfield while the OL pass blocks: this is definitively a PASS play.
4. PASS RUSH & POCKET COLLAPSE:
   - Did defensive rushers penetrate the pocket?
   - Did the QB get pressured, flushed, or forced to scramble?
5. CRITICAL PLAY RESULT RESOLUTION (NO CONTRADICTIONS):
   - DID THE QB PHYSICALLY THROW A FORWARD PASS? Look at the QB at the climax of the play:
     * If the QB NEVER released the ball forward, DO NOT CLAIM A COMPLETION! (Receivers run routes on every pass play; never confuse a receiver standing downfield with a catch).
     * If defensive rushers tackle the Quarterback behind the line of scrimmage while he is holding the ball:
       - resultType: "SACK"
       - playType: "PASS"
       - yardsGained: use a negative integer only when the loss can be measured reliably; otherwise use null. Never invent the distance.
       - pressureType: "4-MAN" (or "5-MAN" as observed).
   - Output ONE single consistent reality. Never output contradictory observations.

Extract:
1. Observed camera angle (ALL-22 / SIDELINE, SIDELINE, ENDZONE, DRONE, BROADCAST, CROPPED, UNKNOWN); coach-declared view is only a hint & film quality (CLEAN, MEDIUM, GRAINY, CUTOFF, OBSCURED, UNKNOWN).
2. Perform a mandatory formation census AT THE SNAP: locate Center/ball axis, count eligible formation threats offense-left/offense-right, count eligible backs remaining in the backfield, record attached/detached counts, derive atSnapDistribution, then label family/name. A 3x1/1x3 or two-back 3x0/0x3 count is TRIPS; a 2x2 count is DOUBLES / 2x2. BUNCH/STACK are presentation modifiers. "Spread" must never replace a visible numeric distribution. Also classify offensive personnel, backfield alignment and motion/shift when visually defensible.
3. Defensive personnel, front structure, box count (integer or null if not fully visible), DL techniques (e.g. "2i, 3, 5, 9" or "0, 4i, 4i" or "UNKNOWN"), pre-snap safety shell, and safety rotation (e.g. "NONE", "SPIN TO 1-HIGH", "ROLL TO 2-HIGH", "BUZZ", "SKY", "CLOUD", "UNKNOWN").
4. Play type, run family (if run/RPO, else "UNKNOWN"), pass concept (if pass/RPO, else "UNKNOWN"), protection, pressure type, pressure count (integer or null), result type (e.g. "COMPLETION", "INCOMPLETION", "RUSH", "SACK", "SCRAMBLE", "TOUCHDOWN", "INTERCEPTION", "UNKNOWN"), and yards gained (integer or null).
5. Field-level confidence ("fieldConfidence") for each dimension you observed (CONFIRMED, HIGH, MEDIUM, LOW, UNKNOWN). Any field set to "UNKNOWN" must have "UNKNOWN" confidence.
6. Structured phase-by-phase raw observations grounded in the video/frames.
7. Explicit camera/visibility limitations.

Return strictly JSON matching this schema. Numeric values and specific formations in this template are NOT predictions; use the video and UNKNOWN/null whenever evidence is missing. Never copy the example orientation:
{
  "filmAngle": "ALL-22 / SIDELINE"|"SIDELINE"|"ENDZONE"|"DRONE"|"BROADCAST"|"CROPPED"|"SCREENSHOT"|"UNKNOWN",
  "filmQuality": "A — EXCELLENT"|"B — GOOD"|"C — LIMITED"|"D — POOR"|"F — UNUSABLE"|"CLEAN"|"MEDIUM"|"GRAINY"|"CUTOFF"|"USABLE"|"OBSCURED"|"TOO TIGHT"|"UNKNOWN",
  "offensivePersonnel": "00P"|"10P"|"11P"|"12P"|"13P"|"20P"|"21P"|"22P"|"EMPTY"|"UNKNOWN",
  "formationFamily": "TRIPS"|"TREY"|"TRIO"|"BUNCH"|"STACK"|"DOUBLES / 2x2"|"SPREAD"|"ACE"|"SLOT"|"EMPTY"|"QUADS / 4x1"|"HEAVY"|"I-FORMATION"|"PRO"|"SPLIT-BACKS"|"2-BACK"|"UNKNOWN",
  "formation": "<coach name derived from the census, e.g. TREY RIGHT, BUNCH LEFT, ACE TWINS, I-FORM PRO RIGHT, PISTOL DIAMOND, SPREAD 2x2>"|"UNKNOWN",
  "offenseCensus": {
    "defenseOnScreen": "ABOVE"|"BELOW"|"LEFT"|"RIGHT"|"UNKNOWN",
    "orientationEvidence": "<what you see that places the defense relative to the offensive line on the screen>",
    "players": [{"role": "QB"|"RB"|"TE"|"WR"|"OL", "across": "SCREEN_LEFT"|"SCREEN_RIGHT"|"SCREEN_TOP"|"SCREEN_BOTTOM"|"CENTER", "placement": "ATTACHED"|"DETACHED"|"BACKFIELD", "frameIndex": 4, "imagePoint": {"x": 0.5, "y": 0.5}}]
  },
  "formationGeometry": {
    "classificationMoment": "AT_SNAP",
    "preMotionDistribution": "2X2"|"3X1"|"1X3"|"3X0"|"0X3"|"3X2"|"2X3"|"UNKNOWN",
    "atSnapDistribution": "3X1"|"1X3"|"3X0"|"0X3"|"2X2"|"3X2"|"2X3"|"4X1"|"1X4"|"4X0"|"0X4"|"UNKNOWN",
    "eligibleLeft": null,
    "eligibleRight": null,
    "backfieldEligibleCount": null,
    "attachedEligibleLeft": null,
    "attachedEligibleRight": null,
    "detachedEligibleLeft": null,
    "detachedEligibleRight": null,
    "emptyBackfield": null,
    "tripsSide": "UNKNOWN",
    "bunchSide": "NONE",
    "stackSide": "NONE",
    "nubSide": "NONE",
    "presentation": "NORMAL",
    "evidenceFrameIndices": [1,2,3],
    "confidence": "HIGH",
    "notes": ["Describe the observed center axis, offensive direction and reason for left/right counts"]
  },
  "backfield": "SHOTGUN"|"SHOTGUN OFFSET LEFT"|"SHOTGUN OFFSET RIGHT"|"PISTOL"|"PISTOL DIAMOND"|"UNDER CENTER"|"I-BACKS"|"OFFSET I"|"SPLIT BACKS"|"EMPTY"|"UNKNOWN",
  "motion": "NONE"|"JET"|"ORBIT"|"FLY"|"SHORT"|"RETURN"|"TRADE"|"SHIFT"|"UNKNOWN",
  "defensivePersonnel": "4-3 BASE"|"3-4 BASE"|"4-2-5 NICKEL"|"3-3-5 NICKEL"|"4-1-6 DIME"|"GOAL LINE"|"UNKNOWN",
  "front": "OVER"|"UNDER"|"ODD"|"EVEN"|"TITE"|"MINT"|"BEAR"|"OKIE"|"PENNY"|"UNKNOWN",
  "boxCount": 6,
  "dlTechniques": "2i, 3, 5, 9",
  "defensiveAlignment": null | {
    "nickelSide": "SCREEN_LEFT"|"SCREEN_RIGHT"|"SCREEN_TOP"|"SCREEN_BOTTOM"|"NONE"|"UNKNOWN",
    "dl": [{"side": "SCREEN_LEFT"|"SCREEN_RIGHT"|"SCREEN_TOP"|"SCREEN_BOTTOM"|"CENTER", "technique": "0"|"1"|"2"|"2i"|"3"|"4"|"4i"|"5"|"6"|"7"|"9", "imagePoint": {"x": 0.5, "y": 0.5}, "frameIndex": 4}],
    "linebackers": [{"side": "SCREEN_LEFT"|"SCREEN_RIGHT"|"SCREEN_TOP"|"SCREEN_BOTTOM"|"CENTER", "depth": "ON_LINE"|"SHALLOW"|"MID"|"DEEP", "imagePoint": {"x": 0.5, "y": 0.5}, "frameIndex": 4}],
    "secondary": [{"role": "CB"|"S"|"NICKEL"|"DB", "lane": "FAR_SCREEN_LEFT"|"SCREEN_LEFT"|"CENTER"|"SCREEN_RIGHT"|"FAR_SCREEN_RIGHT"|"FAR_SCREEN_TOP"|"SCREEN_TOP"|"SCREEN_BOTTOM"|"FAR_SCREEN_BOTTOM", "depth": "ON_LINE"|"SHALLOW"|"MID"|"DEEP", "imagePoint": {"x": 0.5, "y": 0.5}, "frameIndex": 4}],
    "evidenceFrameIndices": [1,2],
    "confidence": "HIGH"|"MEDIUM"|"LOW"
  },
  "shellPre": "0-HIGH"|"1-HIGH"|"2-HIGH"|"3-HIGH"|"ROTATING"|"RED_GOAL"|"MOFC"|"MOFO"|"UNKNOWN",
  "rotation": "NONE"|"SPIN TO 1-HIGH"|"ROLL TO 2-HIGH"|"BUZZ"|"SKY"|"CLOUD"|"ROBBER"|"UNKNOWN",
  "playType": "RUN"|"PASS"|"RPO"|"SCREEN"|"SPECIAL_TEAMS"|"UNKNOWN",
  "runFamily": "INSIDE ZONE"|"OUTSIDE / WIDE ZONE"|"DUO"|"POWER"|"COUNTER"|"PIN & PULL"|"ZONE READ"|"DRAW"|"OTHER"|"UNKNOWN",
  "passConcept": "MESH"|"DAGGER"|"SMASH"|"FLOOD / SAIL"|"Y-CROSS"|"SPACING"|"DRIVE"|"MILLS"|"VERTICALS"|"STICK"|"SNAG"|"LEVELS"|"SHALLOW"|"SPOT"|"CURL-FLAT"|"OTHER"|"UNKNOWN",
  "protection": "5-MAN"|"FULL SLIDE"|"HALF-SLIDE"|"BOB"|"6-MAN"|"7-MAN"|"MAX PROTECT"|"CHECK-RELEASE"|"UNKNOWN",
  "pressureType": "NONE"|"4-MAN"|"5-MAN"|"6+"|"CREEPER"|"SIMULATED PRESSURE"|"DOUBLE MUG"|"GREEN DOG"|"UNKNOWN",
  "pressureCount": 4,
  "resultType": "COMPLETION"|"INCOMPLETION"|"RUSH"|"SACK"|"SCRAMBLE"|"INTERCEPTION"|"FUMBLE"|"TOUCHDOWN"|"PENALTY"|"UNKNOWN",
  "yardsGained": null,
  "confidence": "CONFIRMED"|"HIGH"|"MEDIUM"|"LOW"|"UNKNOWN",
  "fieldConfidence": {
    "offensivePersonnel": "HIGH",
    "formationFamily": "HIGH",
    "formation": "HIGH",
    "motion": "HIGH",
    "playType": "HIGH",
    "runConcept": "UNKNOWN",
    "passConcept": "MEDIUM",
    "protection": "MEDIUM",
    "defensivePersonnel": "HIGH",
    "front": "HIGH",
    "shell": "HIGH",
    "pressure": "HIGH",
    "result": "HIGH"
  },
  "observations": [
    {
      "phase": "PRE-SNAP"|"SNAP"|"SNAP / INITIAL KEYS"|"EARLY POST-SNAP"|"POST-SNAP DEVELOPMENT"|"CONCEPT DEVELOPMENT"|"DECISION / THROW"|"BREAKDOWN POINT"|"FINISH / AFTERMATH"|"UNKNOWN",
      "unit": "OFFENSE"|"DEFENSE"|"SPECIAL_TEAMS"|"UNKNOWN",
      "observationType": "PERSONNEL_FORMATION",
      "observedFact": "...",
      "confidence": "CONFIRMED"|"HIGH"|"MEDIUM"|"LOW"|"UNKNOWN",
      "evidenceFrameIndices": [0, 1]
    }
  ],
  "limitations": ["..."]
}`;

    console.log(
      JSON.stringify({
        event: 'VERTEX_FILM_TAGGER_START',
        snapId: snap.snapId,
        evidenceVersion,
        analysisRunId,
        modelName,
        snapClipGcsUri: snap.snapClipGcsUri || clip?.gcsUri,
        frameCount: snap.extractedFrames?.length || 0
      })
    );

    let response: any;
    try {
      response = await meteredVertexCall(() => retryOnVertexQuota(() => this.callModel(client, 'FILM_TAGGER', {
        model: modelName,
        contents: [
          {
            role: 'user',
            parts: [
              ...mediaParts,
              { text: `${FILM_TAGGER_SYSTEM_PROMPT}\n\n${runtimeCurriculumContext('TAGGER')}\n\n${prompt}` }
            ]
          }
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: FilmTaggerVertexResponseSchema,
          ...samplingFor(modelName),
          ...buildVertexExecutionProfileP7G1013(modelName,'FILM_TAGGER')
        }
      }), 'FILM_TAGGER'), {ownerId:snap.ownerId||'',gameId:snap.gameId,snapId:snap.snapId,
        analysisRunId:analysisRunId??null,agent:'FILM_TAGGER',modelName,
        evidenceVersion,requestId:derivePaidVertexStageRequestIdP7G1026(
          snap,analysisRunId,evidenceVersion,'FILM_TAGGER'),media:{snap,parts:mediaParts}});
    } catch (apiErr: any) {
      throw asVertexInvocationError(apiErr,'FILM_TAGGER',modelName,snap.snapId);
    }

    const latencyMs = Date.now() - startedAtMs;
    const text = response.text || '';
    if (!text) {
      throw new StructuredOutputError(
        `Vertex AI Film Tagger (${modelName}) returned an empty response.${truncationNote(response)}`,
        { snapId: snap.snapId, modelName }
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (parseErr: any) {
      throw new StructuredOutputError(
        `Vertex AI Film Tagger returned invalid JSON: ${parseErr.message}.${truncationNote(response)} Raw output: ${text.slice(0, 500)}`,
        { snapId: snap.snapId, modelName, rawSnippet: text.slice(0, 500) }
      );
    }

    const validated = FilmTaggerResponseSchema.safeParse(parsed);
    if (!validated.success) {
      throw new StructuredOutputError(
        `Vertex AI Film Tagger output failed schema validation: ${validated.error.message}`,
        { snapId: snap.snapId, modelName, issues: validated.error.issues }
      );
    }

    const d = validated.data;
    // The Tagger lists the players it sees; the counts (and the family they imply) are computed here, not taken from its summary.
    const taggerCensus = normalizeOffenseCensus(d.offenseCensus, snap.extractedFrames?.length || 0, { analysisRunId, evidenceVersion });
    // Which way the offense moves comes from where the defense lines up on screen; every side the agents give in screen
    // terms (offense census and defensive alignment) is turned into the offense's own left/right with this one rule.
    const coachFacing = coachFacingFromContext(snap.filmIngestContext);
    const taggerFacing = taggerCensus ? resolveFacing(taggerCensus, coachFacing).facing : 'UNKNOWN';
    const censusApplied = applyCensusToGeometry(d.formationGeometry as FormationGeometry, taggerCensus, coachFacing);
    if (censusApplied.applied) {
      d.formationGeometry = censusApplied.geometry as typeof d.formationGeometry;
      const reconciled = reconcileFormationClassification({
        geometry: censusApplied.geometry,
        claimedFamily: d.formationFamily,
        claimedFormation: d.formation,
        claimedConfidence: censusApplied.geometry.confidence
      });
      if (reconciled.conflict) {
        d.formationFamily = reconciled.canonicalFamily;
        d.formation = reconciled.canonicalFormation;
        d.formationGeometry.notes = [...d.formationGeometry.notes, ...reconciled.warnings];
      }
    } else {
      d.formationGeometry.notes = [
        ...d.formationGeometry.notes,
        ...(taggerCensus ? censusApplied.notes : ['CENSUS_NOT_READ: the Film Tagger returned no valid per-player list; its stated counts are unverified.'])
      ];
    }
    const originalMotion=d.motion;
    d.formationGeometry = gateFormationFrameEvidence(d.formationGeometry as FormationGeometry, snap.extractedFrames || [], snap.snapMomentSeconds, censusApplied.applied ? taggerCensus : null) as typeof d.formationGeometry;
    const temporal=validateMotionEvidence(d.motionEvidence,snap.extractedFrames||[],snap.snapMomentSeconds);
    const gated=cleanUnsupportedMotionObservations(d.observations,temporal);
    // Only coaches can confirm motion. A self-cited AI trajectory is provisional.
    // Do not promote invented shifts or formation transitions into game statistics.
    d.motion='UNKNOWN';
    d.fieldConfidence={...(d.fieldConfidence||{}),motion:'UNKNOWN'};
    d.formationGeometry.preMotionDistribution='UNKNOWN';
    const taggerNotes=removeUnsupportedTemporalNotes(d.formationGeometry.notes);
    d.formationGeometry.notes=[...taggerNotes.notes,
      'TEMPORAL_MOTION_GATE: '+temporal.status+'; no coach-confirmed transition.'];
    const taggerLimitations=removeUnsupportedTemporalNotes(d.limitations);
    d.limitations=[...taggerLimitations.notes,
      'Motion '+originalMotion+' normalized to UNKNOWN ('+temporal.status+'). Removed '+gated.removed+' unsupported motion observations.'];
    const nowIso = new Date().toISOString();
    const obs: RawObservation[] = gated.observations.map((o) => ({
      observationId: `OBS-${crypto.randomUUID()}`,
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: snap.ownerId,
      teamId: snap.teamId,
      source: 'AI_FILM_TAGGER',
      evidenceVersion,
      analysisRunId,
      promptVersion: TAGGER_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      modelId: modelName,
      phase: o.phase,
      unit: o.unit,
      playerId: o.playerId ?? undefined,
      observationType: o.observationType,
      observedFact: o.observedFact,
      confidence: o.confidence,
      evidenceFrameIndices: o.evidenceFrameIndices || [],
      sourceAngle: d.filmAngle || snap.filmAngle,
      analyst: `Film Tagger (${modelName})`,
      createdAt: nowIso
    }));

    const candidateUpdates: Partial<SnapMaster> = {
      evidenceVersion,
      currentAnalysisRunId: analysisRunId,
      filmAngle: d.filmAngle,
      filmQuality: d.filmQuality,
      offensivePersonnel: d.offensivePersonnel,
      formationFamily: d.formationFamily,
      formation: d.formation,
      backfield: d.backfield,
      motion: d.motion,
      formationGeometry: d.formationGeometry,
      offenseCensus: taggerCensus ?? undefined,
      defensivePersonnel: d.defensivePersonnel,
      front: d.front,
      boxCount: d.boxCount,
      dlTechniques: d.dlTechniques ?? undefined,
      defensiveAlignment: normalizeDefensiveAlignment(d.defensiveAlignment, {
        evidenceVersion,
        analysisRunId: analysisRunId ?? '',
        front: d.front,
        defensivePersonnel: d.defensivePersonnel,
        frameCount: snap.extractedFrames?.length || 0,
        resolveSide: (value) => acrossToOffenseSide(value, taggerFacing),
        resolveLane: (value) => acrossToOffenseLane(value, taggerFacing)
      }) ?? undefined,
      shellPre: d.shellPre,
      rotation: d.rotation,
      playType: d.playType,
      runFamily: d.runFamily,
      passConcept: d.passConcept,
      protection: d.protection,
      pressureType: d.pressureType,
      pressureCount: d.pressureCount,
      resultType: d.resultType,
      yardsGained: d.yardsGained,
      filmTaggerConfidence: this.capAiConfidence(d.confidence),
      qcStatus: 'TAGGED',
      aiAnalysisStatus: 'AI_PROCESSING'
    };

    // Build per-field classificationEvidence for all 15 dimensions
    const mergedForEvidence: SnapMaster = { ...snap, ...candidateUpdates };
    const baseEvidence = buildClassificationEvidenceMap(
      mergedForEvidence,
      'FILM_TAGGER',
      snap.classificationEvidence
    );

    const offObsIds = obs.filter((o) => o.unit === 'OFFENSE').map((o) => o.observationId);
    const defObsIds = obs.filter((o) => o.unit === 'DEFENSE').map((o) => o.observationId);
    const allObsIds = obs.map((o) => o.observationId);

    const fieldConfMap = d.fieldConfidence || {};
    for (const [dimKeyStr, evEntry] of Object.entries(baseEvidence)) {
      const dimKey = dimKeyStr as ClassificationDimensionKey;
      if (!evEntry) continue;
      const explicitConf = fieldConfMap[dimKey];
      const isValUnknown = !evEntry.value || evEntry.value.toUpperCase() === 'UNKNOWN';
      const resolvedConf: ConfidenceLevel = isValUnknown
        ? 'UNKNOWN'
        : this.capAiConfidence(
            explicitConf && explicitConf !== 'UNKNOWN' ? explicitConf : evEntry.confidence
          );

      const isDefenseDim =
        dimKey === 'defensivePersonnel' ||
        dimKey === 'front' ||
        dimKey === 'shell' ||
        dimKey === 'coverage' ||
        dimKey === 'pressure';

      baseEvidence[dimKey] = {
        ...evEntry,
        confidence: resolvedConf,
        sourceObservationIds: isValUnknown
          ? []
          : isDefenseDim
          ? defObsIds.length > 0
            ? defObsIds
            : allObsIds
          : offObsIds.length > 0
          ? offObsIds
          : allObsIds,
        provenance: isValUnknown ? 'UNANALYZED' : 'FILM_TAGGER',
        updatedAt: nowIso
      };
    }

    // VQC 7.1: independent second-look Formation Verifier runs on pre-snap/snap frames.
    // A basic formation label cannot reach Tactical Analysis without this cross-check.
    const taggerSnapWithEvidence: SnapMaster = {
      ...mergedForEvidence,
      classificationEvidence: baseEvidence
    };
    const formationVerifierResult = await this.runFormationVerifier(
      taggerSnapWithEvidence,
      d.formationGeometry,
      d.formationFamily,
      d.formation,
      { analysisRunId }
    );

    const mergedAfterFormation: SnapMaster = {
      ...taggerSnapWithEvidence,
      ...formationVerifierResult.snapUpdates
    };
    const evidenceAfterFormation =
      (formationVerifierResult.snapUpdates.classificationEvidence as ClassificationEvidenceMap | undefined) ||
      baseEvidence;

    // Run deterministic Football Semantic Validator after the independent formation verdict.
    const semanticCheck = SemanticValidator.validateSnapClassifications(
      mergedAfterFormation,
      evidenceAfterFormation
    );

    const usage = response.usageMetadata || {};
    const visualEvidence = this.buildVisualEvidenceLineage(mergedAfterFormation, clip);
    const aiLineage: AIExecutionLineage = {
      agentName: 'FILM_TAGGER',
      modelName,
      promptVersion: TAGGER_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      executedAt: nowIso,
      latencyMs,
      evidenceVersion,
      analysisRunId,
      inputTokens: usage.promptTokenCount,
      outputTokens: usage.candidatesTokenCount,
      totalTokens: usage.totalTokenCount,
      rawModelOutput: text.slice(0, 2000),
      schemaValidationErrors: [],
      semanticValidationWarnings: [...formationVerifierResult.verification.issues, ...semanticCheck.warnings],
      visualEvidence
    };

    const analysisRunRecord: AnalysisRunRecord = {
      runId: `${analysisRunId}_FILM_TAGGER`,
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: snap.ownerId || '',
      evidenceVersion,
      analysisRunId,
      agentName: 'FILM_TAGGER',
      modelName,
      promptVersion: TAGGER_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      executedAt: nowIso,
      latencyMs,
      rawModelOutput: text,
      parsedModelOutput: d as unknown as Record<string, unknown>,
      schemaValidationErrors: [],
      semanticValidationWarnings: [...formationVerifierResult.verification.issues, ...semanticCheck.warnings],
      visualEvidence
    };

    const finalUpdates: Partial<SnapMaster> = {
      ...candidateUpdates,
      ...formationVerifierResult.snapUpdates,
      ...semanticCheck.normalizedUpdates,
      classificationEvidence: semanticCheck.adjustedEvidence || evidenceAfterFormation,
      aiLineage: {
        FILM_TAGGER: aiLineage,
        FORMATION_VERIFIER: formationVerifierResult.aiLineage
      }
    };

    return {
      snapUpdates: finalUpdates,
      observations: obs,
      limitations: [
        ...d.limitations,
        ...formationVerifierResult.verification.issues,
        ...semanticCheck.warnings
      ],
      rawOutput: text,
      modelUsed: modelName,
      aiLineage,
      analysisRunRecord,
      formationVerifier: formationVerifierResult.verification,
      formationVerifierLineage: formationVerifierResult.aiLineage,
      formationVerifierRunRecord: formationVerifierResult.analysisRunRecord,
      analysisRunId
    };
  }

  /**
   * Stage 2: Tactical Analyst (configured flagship Gemini via Vertex AI)
   * Receives the snap video when its gs:// clip exists, the 12 canonical frames, and unverified Film Tagger hypotheses.
   * Performs semantic validation and populates field-level confidence for coverage, front, run/pass concepts, and breakdownType.
   */
  public static async runTacticalAnalyst(
    snap: SnapMaster,
    observations: RawObservation[],
    optionsOrModel?: string | { modelOverride?: string; analysisRunId?: string },
    explicitAnalysisRunId?: string
  ): Promise<{
    tacticalAnalysis: TacticalAnalysis;
    snapUpdates: Partial<SnapMaster>;
    rawOutput: string;
    modelUsed: string;
    aiLineage: AIExecutionLineage;
    analysisRunRecord: AnalysisRunRecord;
    analysisRunId: string;
  }> {
    const client = this.getVertexClient();
    const modelName = this.resolveVertexModel(optionsOrModel, 'TACTICAL');
    const startedAtMs = Date.now();
    const evidenceVersion =
      typeof snap.evidenceVersion === 'number' && snap.evidenceVersion >= 1 ? snap.evidenceVersion : 1;

    const resolvedExplicitRunId =
      explicitAnalysisRunId ||
      (typeof optionsOrModel === 'object' && optionsOrModel !== null
        ? optionsOrModel.analysisRunId
        : undefined);

    const analysisRunId = resolvedExplicitRunId || snap.currentAnalysisRunId || undefined;
    if (!analysisRunId) {
      throw new StructuredOutputError(
        `Cannot run Tactical Analyst for ${snap.snapId}: currentAnalysisRunId is required in VQC 7.1.`,
        { snapId: snap.snapId, evidenceVersion }
      );
    }
    if (
      !snap.formationVerification ||
      snap.formationVerification.evidenceVersion !== evidenceVersion ||
      snap.formationVerification.analysisRunId !== analysisRunId ||
      snap.formationVerification.status === 'UNVERIFIED'
    ) {
      throw new StructuredOutputError(
        `Cannot run Tactical Analyst for ${snap.snapId}: independent Formation Verifier has not completed for the current evidenceVersion/run.`,
        { snapId: snap.snapId, evidenceVersion, analysisRunId }
      );
    }

    // VQC 7.1 strict lineage: Tactical Analyst accepts only AI observations from the
    // exact current evidenceVersion + analysisRunId. Missing run IDs are legacy, not current evidence.
    const effectiveObservations = observations.filter(
      (o) =>
        o.source !== 'COACH_OBSERVATION' &&
        o.source !== 'LEGACY' &&
        o.evidenceVersion === evidenceVersion &&
        o.analysisRunId === analysisRunId
    );
    if (effectiveObservations.length === 0) {
      throw new StructuredOutputError(
        `Cannot run Tactical Analyst for ${snap.snapId}: no current-run Film Tagger observations match evidenceVersion=${evidenceVersion}, analysisRunId=${analysisRunId}.`,
        { snapId: snap.snapId, evidenceVersion, analysisRunId }
      );
    }

    const hasTacticalVideo = Boolean(
      snap.snapClipGcsUri && snap.snapClipGcsUri.startsWith('gs://')
    );
    // Temporal video is opt-in (VQC_ENABLE_DYNAMIC_TACTICAL=true): it raises paid Vertex input and needs the
    // owner's cost authorization. Canonical frames are always included so video reasoning, when enabled, keeps
    // the exact milestone evidence.
    const includeTacticalVideo = hasTacticalVideo && isTacticalVideoEnabled();

    const mediaParts = this.buildMediaParts({
      snap,
      includeVideo: includeTacticalVideo,
      includeFrames: true,
      videoFps: includeTacticalVideo ? this.getTacticalVideoFps() : undefined
    });

    const videoStartBeforeSnapSeconds = Math.max(0, snap.snapMomentSeconds - snap.clipStartSeconds);
    const videoEndAfterSnapSeconds = Math.max(0, snap.clipEndSeconds - snap.snapMomentSeconds);
    const videoTimelineContext = includeTacticalVideo
      ? `VIDEO TIME MAP: this attached snap sub-clip begins ${videoStartBeforeSnapSeconds.toFixed(2)} seconds before coach-confirmed T=0. The frame at video-relative time +${videoStartBeforeSnapSeconds.toFixed(2)} seconds is exactly the snap. The clip continues through T+${videoEndAfterSnapSeconds.toFixed(2)} seconds. Canonical frame labels use offsets from the same T=0; align both sources to this anchor and judge run/protection action only after it.`
      : 'VIDEO TIME MAP: no continuous video part is attached; use canonical frame offsets from coach-confirmed T=0 and abstain on temporal behavior that the frames cannot establish.';

    const prompt = `${filmIngestHint(snap.filmIngestContext)}\n\n${videoTimelineContext}\n\nPerform a blind tactical analysis for Snap ${snap.snapId} using the supplied video and timestamped canonical frames. Predictions and classifications from the Film Tagger and Formation Verifier are intentionally omitted in this evaluation. Do not guess or reconstruct those missing labels.
Situation context only: ${snap.downBucket} & ${snap.distance ?? 'UNKNOWN'} at yard ${snap.yardLine ?? 'UNKNOWN'} (${snap.situationBucket})
No formation geometry or defensive classification is supplied; derive a label only when the video directly supports it, otherwise use UNKNOWN.

CRITICAL EVIDENCE-FIRST RULES:
- Base classifications on the video and frames. No upstream agent predictions or observations are provided in this blind evaluation.
- Treat verified formationGeometry as authoritative pre-snap geometry. 3x1/1x3 and two-back 3x0/0x3 = TRIPS; 2x2 = DOUBLES / 2x2. Never convert Trips into generic Spread terminology.
- If formationVerification is CONTESTED/UNVERIFIED or geometry is UNKNOWN, do not make a formation-dependent tactical claim.
- If the camera does not show the secondary and its route response, primaryCoverageHypothesis MUST be UNKNOWN. A LOW confidence label does not rescue an unsupported specific coverage call.
- Enforce football semantic consistency using primaryPlayTypeHypothesis:
  * Decide the executed play type from the snap/ball exchange and post-snap action. Record direct evidence or uncertainty; no prior source value is available for comparison.
  * RUN requires a run play; PASS and SCREEN cannot have a run family; SCREEN is a pass subtype; RPO may have a visible run concept, pass concept, or both; SPECIAL_TEAMS has no offensive concept. Use UNKNOWN when the action is not visible.
  * Do not assign both a specific run and pass concept to RUN or PASS. For RPO, both may be assigned only when both branches have direct evidence.
  * Do not infer a named pass concept from the play result or formation. Require two visible route components or their relationship; if only one is visible, use UNKNOWN.
  * For runs, require visible line movement and the back track. For protection, count blockers actually staying in and observe their behavior; never infer 6-MAN from alignment or a single frame.
  * Do not infer schemeWin, executionWin, or opponentError from a completion alone; a visible structural conflict must support the claim.
  * Two-high is a shell description, not a coverage call. Do not default to COVER 4 QUARTERS. Name COVER 4 only when visible post-snap safety/corner behavior distinguishes it from COVER 2, PALMS, and COVER 6. Name COVER 2 only with deep-half plus corner/flat evidence; COVER 3 only with a visible one-high rotation or three-deep/four-under distribution; COVER 6 only with asymmetric quarter/half behavior; PALMS only with a visible #2 read and corner/safety exchange. Otherwise output UNKNOWN.
- Prefer "UNKNOWN" over any fabricated football classification.

Return strictly JSON matching these exact enum options:
{
  "primaryPlayTypeHypothesis": "RUN"|"PASS"|"RPO"|"SCREEN"|"SPECIAL_TEAMS"|"UNKNOWN",
  "primaryCoverageHypothesis": "COVER 0"|"COVER 1"|"COVER 1 HOLE"|"COVER 1 RAT"|"COVER 2"|"TAMPA 2"|"COVER 3 SKY"|"COVER 3 CLOUD"|"COVER 3 BUZZ"|"COVER 3 MATCH / RIP-LIZ"|"COVER 4 QUARTERS"|"COVER 4 MOD"|"COVER 4 MEG"|"2-READ / PALMS"|"COVER 6 / QQH"|"UNKNOWN",
  "primaryCoverageConfidence": "CONFIRMED"|"HIGH"|"MEDIUM"|"LOW"|"UNKNOWN",
  "alternativeCoverageHypothesis": "COVER 0"|"COVER 1"|"COVER 1 HOLE"|"COVER 1 RAT"|"COVER 2"|"TAMPA 2"|"COVER 3 SKY"|"COVER 3 CLOUD"|"COVER 3 BUZZ"|"COVER 3 MATCH / RIP-LIZ"|"COVER 4 QUARTERS"|"COVER 4 MOD"|"COVER 4 MEG"|"2-READ / PALMS"|"COVER 6 / QQH"|"UNKNOWN",
  "alternativeCoverageConfidence": "CONFIRMED"|"HIGH"|"MEDIUM"|"LOW"|"UNKNOWN",
  "uncertaintyReason": "...",
  "primaryFrontHypothesis": "OVER"|"UNDER"|"ODD"|"EVEN"|"TITE"|"MINT"|"BEAR"|"OKIE"|"PENNY"|"UNKNOWN",
  "primaryRunConceptHypothesis": "INSIDE ZONE"|"OUTSIDE / WIDE ZONE"|"DUO"|"POWER"|"COUNTER"|"PIN & PULL"|"ZONE READ"|"DRAW"|"OTHER"|"UNKNOWN",
  "primaryPassConceptHypothesis": "MESH"|"DAGGER"|"SMASH"|"FLOOD / SAIL"|"Y-CROSS"|"SPACING"|"DRIVE"|"MILLS"|"VERTICALS"|"STICK"|"SNAG"|"LEVELS"|"SHALLOW"|"SPOT"|"CURL-FLAT"|"OTHER"|"UNKNOWN",
  "primaryProtectionHypothesis": "5-MAN"|"FULL SLIDE"|"HALF-SLIDE"|"BOB"|"6-MAN"|"7-MAN"|"MAX PROTECT"|"CHECK-RELEASE"|"UNKNOWN",
  "frameDeltaCitations": [],
  "schemeWin": false,
  "executionWin": false,
  "opponentError": false,
  "expectedResponsibility": "...",
  "observedAction": "...",
  "resultingConflict": "...",
  "breakdownType": "LEVERAGE"|"ASSIGNMENT"|"ALIGNMENT"|"TECHNIQUE"|"COMMUNICATION"|"RECOGNITION"|"TIMING"|"DECISION"|"MULTIPLE"|"NONE"|"UNKNOWN",
  "breakdownPoint": "...",
  "gamePlanNote": "...",
  "fieldConfidence": {
    "playType": "UNKNOWN",
    "front": "UNKNOWN",
    "coverage": "UNKNOWN",
    "runConcept": "UNKNOWN",
    "passConcept": "UNKNOWN",
    "protection": "UNKNOWN",
    "breakdownType": "UNKNOWN"
  }
}`;

    console.log(
      JSON.stringify({
        event: 'VERTEX_TACTICAL_ANALYST_START',
        videoEvidenceIncluded: includeTacticalVideo,
        snapId: snap.snapId,
        evidenceVersion,
        analysisRunId,
        modelName,
        observationCount: effectiveObservations.length,
        frameCount: snap.extractedFrames?.length || 0
      })
    );

    let response: any;
    try {
      response = await meteredVertexCall(() => retryOnVertexQuota(() => this.callModel(client, 'TACTICAL_ANALYST', {
        model: modelName,
        contents: [
          {
            role: 'user',
            parts: [
              ...mediaParts,
              { text: `${TACTICAL_ANALYST_SYSTEM_PROMPT}\n\n${runtimeCurriculumContext('TACTICAL')}\n\n${prompt}` }
            ]
          }
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: TacticalAnalystVertexResponseSchema,
          ...samplingFor(modelName),
          ...buildVertexExecutionProfileP7G1013(modelName,'TACTICAL_ANALYST')
        }
      }), 'TACTICAL_ANALYST'), {ownerId:snap.ownerId||'',gameId:snap.gameId,snapId:snap.snapId,
        analysisRunId:analysisRunId??null,agent:'TACTICAL_ANALYST',modelName,
        evidenceVersion,requestId:derivePaidVertexStageRequestIdP7G1026(
          snap,analysisRunId,evidenceVersion,'TACTICAL_ANALYST'),media:{snap,parts:mediaParts}});
    } catch (apiErr: any) {
      throw asVertexInvocationError(apiErr,'TACTICAL_ANALYST',modelName,snap.snapId);
    }

    const latencyMs = Date.now() - startedAtMs;
    const text = response.text || '';
    if (!text) {
      throw new StructuredOutputError(
        `Vertex AI Tactical Analyst (${modelName}) returned an empty response.${truncationNote(response)}`,
        { snapId: snap.snapId, modelName }
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (parseErr: any) {
      throw new StructuredOutputError(
        `Vertex AI Tactical Analyst returned invalid JSON: ${parseErr.message}.${truncationNote(response)} Raw output: ${text.slice(0, 500)}`,
        { snapId: snap.snapId, modelName, rawSnippet: text.slice(0, 500) }
      );
    }

    const val = TacticalAnalystResponseSchema.safeParse(parsed);
    if (!val.success) {
      throw new StructuredOutputError(
        `Vertex AI Tactical Analyst output failed schema validation: ${val.error.message}`,
        { snapId: snap.snapId, modelName, issues: val.error.issues }
      );
    }

    const d = val.data;
    // A tactical story about why geometry changed must not be manufactured from
    // contradictory formation labels. Preserve original raw output only in lineage.
    const rawFrameDeltaCitations = d.frameDeltaCitations || [];
    const validFrameDeltaCitations = rawFrameDeltaCitations.filter(isValidFrameDeltaCitation);
    const invalidFrameDeltaCitationCount = rawFrameDeltaCitations.length - validFrameDeltaCitations.length;
    const temporalCitationWarnings = invalidFrameDeltaCitationCount > 0
      ? [`TACTICAL_TEMPORAL_CITATION_REJECTED: ${invalidFrameDeltaCitationCount} citation(s) did not use an ordered pair of canonical milestones.`]
      : [];
    d.frameDeltaCitations = validFrameDeltaCitations;
    const hasValidCitation = validFrameDeltaCitations.length > 0;
    if (temporalCitationWarnings.length > 0) {
      d.uncertaintyReason = [d.uncertaintyReason, ...temporalCitationWarnings]
        .filter(Boolean).join(' | ');
    }
    const temporalClaims=[d.observedAction,d.resultingConflict,d.breakdownPoint,d.gamePlanNote,d.expectedResponsibility,d.uncertaintyReason]
      .filter((value):value is string=>typeof value==='string'&&hasPositiveTemporalClaim(value));
    if(temporalClaims.length && !hasValidCitation){
      if(d.expectedResponsibility&&hasPositiveTemporalClaim(d.expectedResponsibility))
        d.expectedResponsibility='Responsibility involving an alleged pre-snap movement is unverified.';
      if(d.uncertaintyReason&&hasPositiveTemporalClaim(d.uncertaintyReason))
        d.uncertaintyReason='Original temporal explanation withheld for independent verification.';
      d.observedAction=hasPositiveTemporalClaim(d.observedAction)
        ? 'Temporal player movement cannot be established from independently verified frame tracking.'
        : d.observedAction;
      d.resultingConflict=hasPositiveTemporalClaim(d.resultingConflict)
        ? 'Unverified temporal movement must not be used to infer a tactical mismatch.'
        : d.resultingConflict;
      if(d.breakdownPoint&&hasPositiveTemporalClaim(d.breakdownPoint))d.breakdownPoint='Temporal mechanism unverified';
      if(d.gamePlanNote&&hasPositiveTemporalClaim(d.gamePlanNote))d.gamePlanNote='Review alleged motion on original film before tactical planning.';
      d.uncertaintyReason=[d.uncertaintyReason,
        'TACTICAL_TEMPORAL_CLAIM_UNVERIFIED: displacement not independently validated.'].filter(Boolean).join(' | ');
    }
    const nowIso = new Date().toISOString();
    const obsIds = effectiveObservations.map((o) => o.observationId);

    const candidateUpdates: Partial<SnapMaster> = {
      evidenceVersion,
      currentAnalysisRunId: analysisRunId,
      tacticalPlayType: d.primaryPlayTypeHypothesis || 'UNKNOWN',
      coverage: d.primaryCoverageHypothesis,
      front: d.primaryFrontHypothesis !== 'UNKNOWN' ? d.primaryFrontHypothesis : snap.front,
      runFamily: d.primaryRunConceptHypothesis || 'UNKNOWN',
      passConcept: d.primaryPassConceptHypothesis || 'UNKNOWN',
      protection:
        d.primaryProtectionHypothesis && d.primaryProtectionHypothesis !== 'UNKNOWN'
          ? d.primaryProtectionHypothesis
          : snap.protection,
      frameDeltaCitations: d.frameDeltaCitations || [],
      tacticalConfidence: this.capAiConfidence(d.primaryCoverageConfidence),
      breakdownType: d.breakdownType,
      qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
      aiAnalysisStatus: 'AI_PROCESSING'
    };

    const mergedSnap: SnapMaster = { ...snap, ...candidateUpdates };
    const updatedEvidence: ClassificationEvidenceMap = {
      ...(snap.classificationEvidence || buildClassificationEvidenceMap(snap, 'FILM_TAGGER'))
    };

    const tacFieldConf = { ...(d.fieldConfidence || {}) };
    if (!d.primaryPlayTypeHypothesis || d.primaryPlayTypeHypothesis === 'UNKNOWN') tacFieldConf.playType = 'UNKNOWN';
    if (d.primaryCoverageHypothesis === "UNKNOWN") d.primaryCoverageConfidence = "UNKNOWN";
    if (d.primaryFrontHypothesis === "UNKNOWN") tacFieldConf.front = "UNKNOWN";
    if (d.primaryCoverageHypothesis === "UNKNOWN") tacFieldConf.coverage = "UNKNOWN";
    if (!d.primaryRunConceptHypothesis || d.primaryRunConceptHypothesis === "UNKNOWN") tacFieldConf.runConcept = "UNKNOWN";
    if (!d.primaryPassConceptHypothesis || d.primaryPassConceptHypothesis === "UNKNOWN") tacFieldConf.passConcept = "UNKNOWN";
    if (!d.primaryProtectionHypothesis || d.primaryProtectionHypothesis === "UNKNOWN") tacFieldConf.protection = "UNKNOWN";
    if (!d.breakdownType || d.breakdownType === "UNKNOWN") tacFieldConf.breakdownType = "UNKNOWN";
    d.fieldConfidence = tacFieldConf;

    // Update Tactical Analyst-owned dimensions in classificationEvidence
    const tacticalPlayTypeValue = mergedSnap.tacticalPlayType || 'UNKNOWN';
    updatedEvidence.tacticalPlayType = {
      value: tacticalPlayTypeValue,
      confidence: tacticalPlayTypeValue === 'UNKNOWN' ? 'UNKNOWN' : this.capAiConfidence(tacFieldConf.playType || 'MEDIUM'),
      sourceObservationIds: tacticalPlayTypeValue === 'UNKNOWN' ? [] : obsIds,
      provenance: 'TACTICAL_ANALYST',
      uncertaintyReason: tacticalPlayTypeValue === 'UNKNOWN' ? d.uncertaintyReason ?? 'Tactical play type was not visually resolved.' : undefined,
      updatedAt: nowIso
    };
    const covVal = mergedSnap.coverage || 'UNKNOWN';
    updatedEvidence.coverage = {
      value: covVal,
      confidence:
        covVal === 'UNKNOWN'
          ? 'UNKNOWN'
          : this.capAiConfidence(tacFieldConf.coverage || d.primaryCoverageConfidence || 'MEDIUM'),
      sourceObservationIds: covVal === 'UNKNOWN' ? [] : obsIds,
      provenance: covVal === 'UNKNOWN' ? 'UNANALYZED' : 'TACTICAL_ANALYST',
      uncertaintyReason: d.uncertaintyReason ?? undefined,
      updatedAt: nowIso
    };

    if (d.primaryFrontHypothesis && d.primaryFrontHypothesis !== 'UNKNOWN') {
      updatedEvidence.front = {
        value: d.primaryFrontHypothesis,
        confidence: this.capAiConfidence(
          tacFieldConf.front || snap.classificationEvidence?.front?.confidence || 'MEDIUM'
        ),
        sourceObservationIds: obsIds,
        provenance: 'TACTICAL_ANALYST',
        updatedAt: nowIso
      };
    }

    const tacticalRunConcept = mergedSnap.runFamily || 'UNKNOWN';
    updatedEvidence.runConcept = {
      value: tacticalRunConcept,
      confidence: tacticalRunConcept === 'UNKNOWN' ? 'UNKNOWN' : this.capAiConfidence(tacFieldConf.runConcept || 'MEDIUM'),
      sourceObservationIds: tacticalRunConcept === 'UNKNOWN' ? [] : obsIds,
      provenance: 'TACTICAL_ANALYST',
      uncertaintyReason: tacticalRunConcept === 'UNKNOWN' ? d.uncertaintyReason ?? 'Run concept was not visually resolved.' : undefined,
      updatedAt: nowIso
    };

    const tacticalPassConcept = mergedSnap.passConcept || 'UNKNOWN';
    updatedEvidence.passConcept = {
      value: tacticalPassConcept,
      confidence: tacticalPassConcept === 'UNKNOWN' ? 'UNKNOWN' : this.capAiConfidence(tacFieldConf.passConcept || 'MEDIUM'),
      sourceObservationIds: tacticalPassConcept === 'UNKNOWN' ? [] : obsIds,
      provenance: 'TACTICAL_ANALYST',
      uncertaintyReason: tacticalPassConcept === 'UNKNOWN' ? d.uncertaintyReason ?? 'Pass concept was not visually resolved.' : undefined,
      updatedAt: nowIso
    };

    if (d.primaryProtectionHypothesis && d.primaryProtectionHypothesis !== 'UNKNOWN') {
      updatedEvidence.protection = {
        value: d.primaryProtectionHypothesis,
        confidence: this.capAiConfidence(tacFieldConf.protection || 'MEDIUM'),
        sourceObservationIds: obsIds,
        provenance: 'TACTICAL_ANALYST',
        updatedAt: nowIso
      };
    }
    const bdVal = d.breakdownType || 'UNKNOWN';
    updatedEvidence.breakdownType = {
      value: bdVal,
      confidence:
        bdVal === 'UNKNOWN'
          ? 'UNKNOWN'
          : this.capAiConfidence(
              tacFieldConf.breakdownType || 'MEDIUM'
            ),
      sourceObservationIds: bdVal === 'UNKNOWN' ? [] : obsIds,
      provenance: bdVal === 'UNKNOWN' ? 'UNANALYZED' : 'TACTICAL_ANALYST',
      updatedAt: nowIso
    };

    // Run deterministic Football Semantic Validator
    const semanticCheck = SemanticValidator.validateSnapClassifications(
      mergedSnap,
      updatedEvidence
    );

    const effectiveCoverageConfidence = this.capAiConfidence(
      semanticCheck.adjustedEvidence?.coverage?.confidence ||
        semanticCheck.normalizedUpdates.tacticalConfidence ||
        d.primaryCoverageConfidence
    );

    const analysis: TacticalAnalysis = {
      analysisId: `TAC-${crypto.randomUUID()}`,
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: snap.ownerId,
      teamId: snap.teamId,
      source: 'AI_TACTICAL_ANALYST',
      evidenceVersion,
      analysisRunId,
      promptVersion: TACTICAL_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      modelId: modelName,
      analysisType: 'DEFENSE_STRUCTURE',
      primaryHypothesis: d.primaryCoverageHypothesis,
      tacticalPlayType: d.primaryPlayTypeHypothesis || 'UNKNOWN',
      primaryConfidence: effectiveCoverageConfidence,
      alternativeHypothesis: d.alternativeCoverageHypothesis ?? undefined,
      alternativeConfidence: d.alternativeCoverageConfidence
        ? this.capAiConfidence(d.alternativeCoverageConfidence)
        : undefined,
      uncertaintyReason:
        semanticCheck.warnings.length > 0 || temporalCitationWarnings.length > 0
          ? [d.uncertaintyReason, ...semanticCheck.warnings].filter(Boolean).join(' | ')
          : d.uncertaintyReason ?? undefined,
      supportingObservationIds: obsIds,
      schemeWin: d.schemeWin,
      executionWin: d.executionWin,
      opponentError: d.opponentError,
      expectedResponsibility: d.expectedResponsibility ?? undefined,
      observedAction: d.observedAction ?? undefined,
      resultingConflict: d.resultingConflict ?? undefined,
      breakdownType: d.breakdownType,
      breakdownPoint: d.breakdownPoint ?? undefined,
      gamePlanNote: d.gamePlanNote ?? undefined,
      analyst: `Tactical Analyst (${modelName})`,
      qcStatus: 'TACTICAL_ANALYSIS_COMPLETE',
      frameDeltaCitations: d.frameDeltaCitations || [],
      createdAt: nowIso
    };

    const usage = response.usageMetadata || {};
    const visualEvidence = this.buildVisualEvidenceLineage(mergedSnap);
    const aiLineage: AIExecutionLineage = {
      agentName: 'TACTICAL_ANALYST',
      modelName,
      promptVersion: TACTICAL_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      executedAt: nowIso,
      latencyMs,
      evidenceVersion,
      analysisRunId,
      inputTokens: usage.promptTokenCount,
      outputTokens: usage.candidatesTokenCount,
      totalTokens: usage.totalTokenCount,
      rawModelOutput: text.slice(0, 2000),
      schemaValidationErrors: [],
      semanticValidationWarnings: [...temporalCitationWarnings, ...semanticCheck.warnings],
      visualEvidence
    };

    const analysisRunRecord: AnalysisRunRecord = {
      runId: `${analysisRunId}_TACTICAL_ANALYST`,
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: snap.ownerId || '',
      evidenceVersion,
      analysisRunId,
      agentName: 'TACTICAL_ANALYST',
      modelName,
      promptVersion: TACTICAL_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      executedAt: nowIso,
      latencyMs,
      rawModelOutput: text,
      parsedModelOutput: d as unknown as Record<string, unknown>,
      schemaValidationErrors: [],
      semanticValidationWarnings: [...temporalCitationWarnings, ...semanticCheck.warnings],
      visualEvidence
    };

    const existingTaggerLineage =
      snap.aiLineage?.FILM_TAGGER?.analysisRunId === analysisRunId
        ? { FILM_TAGGER: snap.aiLineage.FILM_TAGGER }
        : {};

    const finalUpdates: Partial<SnapMaster> = {
      ...candidateUpdates,
      ...semanticCheck.normalizedUpdates,
      tacticalConfidence: effectiveCoverageConfidence,
      classificationEvidence: semanticCheck.adjustedEvidence || updatedEvidence,
      aiLineage: {
        ...existingTaggerLineage,
        TACTICAL_ANALYST: aiLineage
      }
    };

    return {
      tacticalAnalysis: analysis,
      snapUpdates: finalUpdates,
      rawOutput: text,
      modelUsed: modelName,
      aiLineage,
      analysisRunRecord,
      analysisRunId
    };
  }

  /**
   * Stage 3: QC Validator (the paid flagship model via Vertex AI)
   * Receives the gs:// snap video sub-clip + 12 gs:// extracted JPEG frames + observations + tactical analysis.
   * Performs adversarial quality control and sets analytics inclusion weight + field-level confidence caps.
   */
  public static async runQCValidator(
    snap: SnapMaster,
    analysis: TacticalAnalysis,
    observations: RawObservation[],
    clip?: ClipRecord,
    optionsOrModel?: string | { modelOverride?: string; analysisRunId?: string },
    explicitAnalysisRunId?: string
  ): Promise<{
    qcReview: QCReview;
    snapUpdates: Partial<SnapMaster>;
    rawOutput: string;
    modelUsed: string;
    aiLineage: AIExecutionLineage;
    analysisRunRecord: AnalysisRunRecord;
    analysisRunId: string;
  }> {
    const client = this.getVertexClient();
    const modelName = this.resolveVertexModel(optionsOrModel, 'QC');
    const startedAtMs = Date.now();
    const evidenceVersion =
      typeof snap.evidenceVersion === 'number' && snap.evidenceVersion >= 1 ? snap.evidenceVersion : 1;
    const resolvedExplicitRunId =
      explicitAnalysisRunId ||
      (typeof optionsOrModel === 'object' && optionsOrModel !== null
        ? optionsOrModel.analysisRunId
        : undefined);
    const analysisRunId =
      resolvedExplicitRunId ||
      analysis.analysisRunId ||
      snap.currentAnalysisRunId ||
      undefined;
    if (!analysisRunId) {
      throw new StructuredOutputError(`Cannot run QC Validator for ${snap.snapId}: current analysisRunId is required.`, { snapId: snap.snapId, evidenceVersion });
    }
    if (analysis.evidenceVersion !== evidenceVersion || analysis.analysisRunId !== analysisRunId) {
      throw new StructuredOutputError(
        `Cannot run QC Validator for ${snap.snapId}: TacticalAnalysis does not belong to current evidenceVersion/run.`,
        { snapId: snap.snapId, evidenceVersion, analysisRunId, tacticalEvidenceVersion: analysis.evidenceVersion, tacticalRunId: analysis.analysisRunId }
      );
    }
    const currentRunObservations = observations.filter(
      (o) => o.source !== 'COACH_OBSERVATION' && o.source !== 'LEGACY' && o.evidenceVersion === evidenceVersion && o.analysisRunId === analysisRunId
    );
    if (currentRunObservations.length === 0) {
      throw new StructuredOutputError(`Cannot run QC Validator for ${snap.snapId}: no current-run observations exist.`, { snapId: snap.snapId, evidenceVersion, analysisRunId });
    }

    const mediaParts = this.buildMediaParts({
      snap,
      clip,
      includeVideo: true,
      includeFrames: true
    });

    const obsSummary =
      currentRunObservations.length > 0
        ? currentRunObservations
            .map((o) => `[HYPOTHESIS | ${o.phase} | ${o.unit} | Tagger=${o.confidence} | frames=${(o.evidenceFrameIndices || []).join(',') || 'UNKNOWN'}] ${o.observationType}: ${o.observedFact}`)
            .join('\n')
        : 'No structured observations recorded.';

    const prompt = `${filmIngestHint(snap.filmIngestContext)}\n\nCritique and attempt to disprove this tactical football analysis against the actual video clip and extracted frames:
Snap: ${snap.snapId} | Film Tagger camera/quality estimate (unverified): ${snap.filmAngle} | ${snap.filmQuality}
Tagged Personnel/Formation: ${snap.offensivePersonnel} / ${snap.formationFamily} / ${snap.formation} vs ${snap.defensivePersonnel} / ${snap.front}
Formation Geometry: ${JSON.stringify(snap.formationGeometry || null)}
Independent Formation Verification: ${snap.formationVerification?.status || 'UNVERIFIED'} — ${snap.formationVerification?.explanation || 'No independent verdict'}
Tagged Pre-Snap Shell & Rotation: ${snap.shellPre} / ${snap.rotation}
Tactical Hypothesis: ${analysis.primaryHypothesis} (Confidence: ${analysis.primaryConfidence})
Alternative Hypothesis: ${analysis.alternativeHypothesis || 'None'}
Breakdown Diagnosis: ${analysis.breakdownType} — ${analysis.breakdownPoint || 'None'}

Raw Observations:
${obsSummary}

Audit strictly for:
1. FORMATION / GEOMETRY CONFLICT — Independently recount the at-snap eligible distribution. 3x1/1x3 and two-back 3x0/0x3 are TRIPS; 2x2 is DOUBLES / 2x2. Wide spacing never turns Trips into generic Spread.
2. EVIDENCE CONFLICT — Does the tactical hypothesis contradict the visible frames or raw observations?
3. CLASSIFICATION CONFLICT — Are taxonomy labels inconsistent (e.g. 0-High shell labeled Cover 2/Cover 6 without rotation, or Run playType with a Pass concept)?
3. CAMERA LIMITATION — Did the analyst claim a specific coverage when the camera angle (e.g. ENDZONE or tight zoom) cuts off the secondary?
4. ASSIGNMENT ASSUMPTION — Did the analyst guess a player's mental assignment without visual proof?
5. RESULT BIAS — Did the play outcome bias the structural tag?
6. CONFIDENCE INFLATION — Is confidence marked HIGH/CONFIRMED despite blurred/cutoff film or missing angles?

Return strictly JSON matching the structure below; UNKNOWN/null examples are NEUTRAL PLACEHOLDERS, not a default prediction. Derive all fields from actual visual evidence:
{
  "formationRecount": {
    "classificationMoment": "AT_SNAP",
    "preMotionDistribution": "UNKNOWN",
    "atSnapDistribution": "UNKNOWN",
    "eligibleLeft": null,
    "eligibleRight": null,
    "backfieldEligibleCount": null,
    "attachedEligibleLeft": null,
    "attachedEligibleRight": null,
    "detachedEligibleLeft": null,
    "detachedEligibleRight": null,
    "emptyBackfield": null,
    "tripsSide": "UNKNOWN",
    "bunchSide": "NONE",
    "stackSide": "NONE",
    "nubSide": "NONE",
    "presentation": "NORMAL",
    "evidenceFrameIndices": [1,2,3],
    "confidence": "HIGH",
    "notes": []
  },
  "evidenceConflict": false,
  "classificationConflict": false,
  "cameraLimitation": false,
  "assignmentAssumption": false,
  "resultBias": false,
  "confidenceInflation": false,
  "formationConflict": false,
  "personnelConflict": false,
  "frontConflict": false,
  "conceptConflict": false,
  "concerns": ["..."],
  "recommendedAction": "VALIDATE"|"LOWER_CONFIDENCE"|"RECLASSIFY"|"EXCLUDE",
  "adjustedConfidence": "CONFIRMED"|"HIGH"|"MEDIUM"|"LOW"|"UNKNOWN",
  "comment": "..."
}`;

    console.log(
      JSON.stringify({
        event: 'VERTEX_QC_VALIDATOR_START',
        snapId: snap.snapId,
        evidenceVersion,
        analysisRunId,
        modelName,
        analysisId: analysis.analysisId
      })
    );

    let response: any;
    try {
      response = await meteredVertexCall(() => retryOnVertexQuota(() => this.callModel(client, 'QC_VALIDATOR', {
        model: modelName,
        contents: [
          {
            role: 'user',
            parts: [
              ...mediaParts,
              { text: `${QC_VALIDATOR_SYSTEM_PROMPT}\n\n${runtimeCurriculumContext('QC')}\n\n${prompt}` }
            ]
          }
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: QCValidatorVertexResponseSchema,
          ...samplingFor(modelName),
          ...buildVertexExecutionProfileP7G1013(modelName,'QC_VALIDATOR')
        }
      }), 'QC_VALIDATOR'), {ownerId:snap.ownerId||'',gameId:snap.gameId,snapId:snap.snapId,
        analysisRunId:analysisRunId??null,agent:'QC_VALIDATOR',modelName,
        evidenceVersion,requestId:derivePaidVertexStageRequestIdP7G1026(
          snap,analysisRunId,evidenceVersion,'QC_VALIDATOR'),media:{snap,parts:mediaParts}});
    } catch (apiErr: any) {
      throw asVertexInvocationError(apiErr,'QC_VALIDATOR',modelName,snap.snapId);
    }

    const latencyMs = Date.now() - startedAtMs;
    const text = response.text || '';
    if (!text) {
      throw new StructuredOutputError(
        `Vertex AI QC Validator (${modelName}) returned an empty response.${truncationNote(response)}`,
        { snapId: snap.snapId, modelName }
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (parseErr: any) {
      throw new StructuredOutputError(
        `Vertex AI QC Validator returned invalid JSON: ${parseErr.message}.${truncationNote(response)} Raw output: ${text.slice(0, 500)}`,
        { snapId: snap.snapId, modelName, rawSnippet: text.slice(0, 500) }
      );
    }

    const val = QCValidatorResponseSchema.safeParse(parsed);
    if (!val.success) {
      throw new StructuredOutputError(
        `Vertex AI QC Validator output failed schema validation: ${val.error.message}`,
        { snapId: snap.snapId, modelName, issues: val.error.issues }
      );
    }

    const d = val.data;
    const motionCheck=suppressUnsupportedQcMotionNarrative({
      comment:d.comment,concerns:d.concerns,motionEvidence:d.motionEvidence,
      frames:snap.extractedFrames||[],snapMomentSeconds:snap.snapMomentSeconds
    });
    d.comment=motionCheck.comment;
    d.concerns=motionCheck.concerns;
    d.formationRecount.preMotionDistribution='UNKNOWN';
    const qcTemporalNotes=removeUnsupportedTemporalNotes(d.formationRecount.notes);
    d.formationRecount.notes=qcTemporalNotes.notes;
    // An upstream tactical causal hallucination must not be silently promoted by QC,
    // even when the QC model omits the story from its own comment.
    const upstreamTemporalIssue=(analysis.uncertaintyReason||'').includes('TACTICAL_TEMPORAL_CLAIM_UNVERIFIED:');
    const temporalIssue=motionCheck.flagged || qcTemporalNotes.removed>0 || upstreamTemporalIssue;
    if(temporalIssue){
      d.confidenceInflation=true;
      if(qcTemporalNotes.removed>0)
        d.concerns.push('QC_TEMPORAL_NOTES_WITHHELD: unverified movement assertions removed from formation recount.');
      if(upstreamTemporalIssue)
        d.concerns.push('QC_UPSTREAM_TEMPORAL_UNVERIFIED: Tactical Analyst motion explanation remains unverified; automatic validation blocked.');
    }
    const nowIso = new Date().toISOString();
    const semanticCheck = SemanticValidator.validateSnapClassifications(
      snap,
      snap.classificationEvidence
    );

    // VQC 7.1 third formation check: QC independently recounts geometry from the actual video/frames.
    // It must agree with the current Formation Verifier before a basic formation label can be validated.
    const savedVerifiedGeometry = snap.formationVerification?.geometry || snap.formationGeometry;
    const verifiedGeometry = savedVerifiedGeometry
      ? gateFormationFrameEvidence(savedVerifiedGeometry, snap.extractedFrames || [], snap.snapMomentSeconds)
      : undefined;
    d.formationRecount = gateFormationFrameEvidence(d.formationRecount as FormationGeometry, snap.extractedFrames || [], snap.snapMomentSeconds) as typeof d.formationRecount;
    const qcFormationAssessment = assessQcFormationRecount(d.formationRecount, verifiedGeometry);
    const qcCanonicalFamily = qcFormationAssessment.qcCanonicalFamily;
    const verifiedCanonicalFamily = qcFormationAssessment.verifiedCanonicalFamily;
    const qcFormationDisagreement = !qcFormationAssessment.validatedAgreement;

    const allConcerns = [...d.concerns, ...semanticCheck.warnings];
    if (qcFormationAssessment.issues.length > 0) {
      allConcerns.push(`QC_FORMATION_RECOUNT_UNRESOLVED: ${qcFormationAssessment.issues.join(', ')}.`);
    }
    if (qcFormationAssessment.comparison.status !== 'AGREE') {
      allConcerns.push(
        `QC_FORMATION_DISAGREEMENT: independent QC recount=${qcCanonicalFamily}, Formation Verifier=${verifiedCanonicalFamily}, comparison=${qcFormationAssessment.comparison.status}.`
      );
    }
    const hasSemanticConflict = semanticCheck.warnings.length > 0;
    const effectiveFormationConflict = d.formationConflict || qcFormationDisagreement;
    const unresolvedBasicConflict =
      effectiveFormationConflict || d.personnelConflict || d.frontConflict || d.conceptConflict || hasSemanticConflict ||
      snap.formationVerification?.status === 'CONTESTED' || snap.formationVerification?.status === 'UNVERIFIED';
    const effectiveAction = unresolvedBasicConflict && d.recommendedAction === 'VALIDATE'
      ? 'RECLASSIFY'
      : temporalIssue && (d.recommendedAction === 'VALIDATE' || 
          (d.recommendedAction === 'RECLASSIFY' && !unresolvedBasicConflict))
      ? 'LOWER_CONFIDENCE'
      : d.recommendedAction;

    if (unresolvedBasicConflict && d.recommendedAction === 'VALIDATE') {
      allConcerns.push('QC_ACTION_OVERRIDE: VALIDATE blocked because an unresolved basic football classification conflict remains.');
    }
    if (temporalIssue) {
      allConcerns.push('QC_UNSUPPORTED_TEMPORAL_CAUSALITY: original unverified motion narrative withheld from published QC comment.');
    }

    const qcReview: QCReview = {
      reviewId: `QC-${crypto.randomUUID()}`,
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: snap.ownerId,
      teamId: snap.teamId,
      source: 'AI_QC_VALIDATOR',
      evidenceVersion,
      analysisRunId,
      upstreamAnalysisId: analysis.analysisId,
      promptVersion: QC_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      modelId: modelName,
      formationRecount: d.formationRecount,
      evidenceConflict: d.evidenceConflict || temporalIssue,
      classificationConflict: d.classificationConflict || hasSemanticConflict,
      cameraLimitation: d.cameraLimitation,
      assignmentAssumption: d.assignmentAssumption,
      resultBias: d.resultBias,
      confidenceInflation: d.confidenceInflation,
      formationConflict: effectiveFormationConflict,
      personnelConflict: d.personnelConflict,
      frontConflict: d.frontConflict,
      conceptConflict: d.conceptConflict,
      concerns: allConcerns,
      recommendedAction: effectiveAction,
      reviewer: `QC Validator (${modelName})`,
      comment: d.comment,
      createdAt: nowIso
    };

    let qcStatus: SnapMaster['qcStatus'] = 'VALIDATED';
    const finalConfidence = unresolvedBasicConflict
      ? 'LOW'
      : this.capAiConfidence(d.adjustedConfidence || snap.tacticalConfidence);
    let useInAnalytics: SnapMaster['useInAnalytics'] = 'YES';
    let analyticsWeight = 1.0;

    if (effectiveAction === 'LOWER_CONFIDENCE' || finalConfidence === 'MEDIUM') {
      qcStatus = 'LIMITED';
      useInAnalytics = 'LIMITED';
      analyticsWeight = 0.5;
    } else if (
      effectiveAction === 'EXCLUDE' ||
      effectiveAction === 'RECLASSIFY' ||
      finalConfidence === 'LOW' ||
      finalConfidence === 'UNKNOWN'
    ) {
      qcStatus = effectiveAction === 'EXCLUDE' ? 'EXCLUDED' : 'CONTESTED';
      useInAnalytics = 'NO';
      analyticsWeight = 0;
    }

    const nextEvidence: ClassificationEvidenceMap = {
      ...(semanticCheck.adjustedEvidence ||
        snap.classificationEvidence ||
        buildClassificationEvidenceMap(snap, 'FILM_TAGGER'))
    };

    if (d.cameraLimitation && nextEvidence.coverage && nextEvidence.coverage.value !== 'UNKNOWN') {
      nextEvidence.coverage = {
        ...nextEvidence.coverage,
        confidence: 'LOW',
        uncertaintyReason: 'Camera limitation flagged by QC Validator'
      };
    }

    const usage = response.usageMetadata || {};
    const visualEvidence = this.buildVisualEvidenceLineage(snap, clip);
    const aiLineage: AIExecutionLineage = {
      agentName: 'QC_VALIDATOR',
      modelName,
      promptVersion: QC_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      executedAt: nowIso,
      latencyMs,
      evidenceVersion,
      analysisRunId,
      inputTokens: usage.promptTokenCount,
      outputTokens: usage.candidatesTokenCount,
      totalTokens: usage.totalTokenCount,
      rawModelOutput: text.slice(0, 2000),
      schemaValidationErrors: [],
      semanticValidationWarnings: semanticCheck.warnings,
      visualEvidence
    };

    const analysisRunRecord: AnalysisRunRecord = {
      runId: `${analysisRunId}_QC_VALIDATOR`,
      snapId: snap.snapId,
      gameId: snap.gameId,
      ownerId: snap.ownerId || '',
      evidenceVersion,
      analysisRunId,
      agentName: 'QC_VALIDATOR',
      modelName,
      promptVersion: QC_PROMPT_VERSION,
      schemaVersion: SCHEMA_VERSION,
      executedAt: nowIso,
      latencyMs,
      rawModelOutput: text,
      parsedModelOutput: d as unknown as Record<string, unknown>,
      schemaValidationErrors: [],
      semanticValidationWarnings: semanticCheck.warnings,
      visualEvidence
    };

    return {
      qcReview,
      snapUpdates: {
        evidenceVersion,
        currentAnalysisRunId: analysisRunId,
        qcStatus,
        finalConfidence,
        confidenceScore: CONFIDENCE_VALUES[finalConfidence] ?? 0,
        useInAnalytics,
        analyticsWeight,
        aiAnalysisStatus: 'AI_READY',
        classificationEvidence: nextEvidence,
        aiLineage: {
          ...(snap.aiLineage || {}),
          QC_VALIDATOR: aiLineage
        }
      },
      rawOutput: text,
      modelUsed: modelName,
      aiLineage,
      analysisRunRecord,
      analysisRunId
    };
  }
}

