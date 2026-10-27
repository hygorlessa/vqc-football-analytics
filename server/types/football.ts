export type ConfidenceLevel = 'CONFIRMED' | 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';

export const CONFIDENCE_VALUES: Record<ConfidenceLevel, number> = {
  CONFIRMED: 5,
  HIGH: 4,
  MEDIUM: 3,
  LOW: 1,
  UNKNOWN: 0
};

export type FilmAngle =
  | 'ALL-22 / SIDELINE'
  | 'SIDELINE'
  | 'ENDZONE'
  | 'BROADCAST'
  | 'CROPPED'
  | 'SCREENSHOT'
  | 'UNKNOWN';
export interface FilmIngestContext {
  cameraAngle: 'WIDE' | 'ENDZONE' | 'ALL-22' | 'TV';
  offenseJerseyColor: 'WHITE' | 'BLACK' | 'RED' | 'BLUE' | 'NAVY' | 'GREEN' | 'YELLOW' | 'ORANGE' | 'PURPLE' | 'GRAY' | 'MAROON' | 'OTHER' | 'UNKNOWN';
  defenseJerseyColor: 'WHITE' | 'BLACK' | 'RED' | 'BLUE' | 'NAVY' | 'GREEN' | 'YELLOW' | 'ORANGE' | 'PURPLE' | 'GRAY' | 'MAROON' | 'OTHER' | 'UNKNOWN';
  source: 'COACH_PREUPLOAD';
}
export type FilmQuality =
  | 'A — EXCELLENT'
  | 'B — GOOD'
  | 'C — LIMITED'
  | 'D — POOR'
  | 'F — UNUSABLE'
  | 'CLEAN'
  | 'MEDIUM'
  | 'GRAINY'
  | 'CUTOFF'
  | 'USABLE'
  | 'OBSCURED'
  | 'TOO TIGHT'
  | 'UNKNOWN';

export type OffensivePersonnel =
  | '00P'
  | '10P'
  | '11P'
  | '12P'
  | '13P'
  | '20P'
  | '21P'
  | '22P'
  | 'EMPTY'
  | 'UNKNOWN';

export type DefensivePersonnel =
  | '4-3 BASE'
  | '3-4 BASE'
  | '4-2-5 NICKEL'
  | '3-3-5 NICKEL'
  | '4-1-6 DIME'
  | 'GOAL LINE'
  | 'UNKNOWN';

export type DefensiveFront =
  | 'OVER'
  | 'UNDER'
  | 'ODD'
  | 'EVEN'
  | 'TITE'
  | 'MINT'
  | 'BEAR'
  | 'OKIE'
  | 'PENNY'
  | 'UNKNOWN';

export type DLTechnique =
  | '0'
  | '1'
  | '2i'
  | '2'
  | '3'
  | '4i'
  | '4'
  | '5'
  | '6'
  | '7'
  | '9'
  | 'UNKNOWN';

export type SafetyShell =
  | '0-HIGH'
  | '1-HIGH'
  | '2-HIGH'
  | '3-HIGH'
  | 'ROTATING'
  | 'RED_GOAL'
  | 'MOFC'
  | 'MOFO'
  | 'UNKNOWN';

export type CoverageCall =
  | 'COVER 0'
  | 'COVER 1'
  | 'COVER 1 HOLE'
  | 'COVER 1 RAT'
  | 'COVER 2'
  | 'TAMPA 2'
  | 'COVER 3 SKY'
  | 'COVER 3 CLOUD'
  | 'COVER 3 BUZZ'
  | 'COVER 3 MATCH / RIP-LIZ'
  | 'COVER 4 QUARTERS'
  | 'COVER 4 MOD'
  | 'COVER 4 MEG'
  | '2-READ / PALMS'
  | 'COVER 6 / QQH'
  | 'UNKNOWN';

export type PassProtection =
  | '5-MAN'
  | 'FULL SLIDE'
  | 'HALF-SLIDE'
  | 'BOB'
  | '6-MAN'
  | '7-MAN'
  | 'MAX PROTECT'
  | 'CHECK-RELEASE'
  | 'UNKNOWN';

export type RunFamily =
  | 'INSIDE ZONE'
  | 'OUTSIDE / WIDE ZONE'
  | 'DUO'
  | 'POWER'
  | 'COUNTER'
  | 'PIN & PULL'
  | 'ZONE READ'
  | 'DRAW'
  | 'OTHER'
  | 'NONE'
  | 'UNKNOWN';

export type PassConcept =
  | 'MESH'
  | 'DAGGER'
  | 'SMASH'
  | 'FLOOD / SAIL'
  | 'Y-CROSS'
  | 'SPACING'
  | 'DRIVE'
  | 'MILLS'
  | 'VERTICALS'
  | 'STICK'
  | 'SNAG'
  | 'LEVELS'
  | 'SHALLOW'
  | 'SPOT'
  | 'CURL-FLAT'
  | 'OTHER'
  | 'UNKNOWN';

export type PressureType =
  | 'NONE'
  | '4-MAN'
  | '5-MAN'
  | '6+'
  | 'CREEPER'
  | 'SIMULATED PRESSURE'
  | 'DOUBLE MUG'
  | 'GREEN DOG'
  | 'UNKNOWN';

export type BreakdownPoint =
  | 'ALIGNMENT'
  | 'ASSIGNMENT'
  | 'TECHNIQUE'
  | 'LEVERAGE'
  | 'COMMUNICATION'
  | 'RECOGNITION'
  | 'TIMING'
  | 'DECISION'
  | 'MULTIPLE'
  | 'NONE'
  | 'UNKNOWN';

export type QCStatus =
  | 'UPLOADED'
  | 'SEGMENTED'
  | 'TAGGED'
  | 'TACTICAL_ANALYSIS_COMPLETE'
  | 'REVIEW'
  | 'REVIEW_REQUIRED'
  | 'VALIDATED'
  | 'RECLASSIFIED'
  | 'CONTESTED'
  | 'DISPUTED'
  | 'LIMITED'
  | 'EXCLUDED'
  | 'FAILED';

export type UseInAnalytics = 'YES' | 'LIMITED' | 'NO';

export type STType =
  | 'KICKOFF'
  | 'KICK_RETURN'
  | 'PUNT'
  | 'PUNT_RETURN'
  | 'FIELD_GOAL'
  | 'FG_BLOCK'
  | 'PAT'
  | 'PAT_BLOCK'
  | 'NONE';

export type FrameExtractionStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type MediaProcessingStatus =
  | 'UPLOADED'
  | 'PROCESSING_QUEUED'
  | 'PROCESSING_MEDIA'
  | 'MEDIA_READY'
  | 'MEDIA_READY_AWAITING_SNAPS'
  | 'AWAITING_SEGMENTATION'
  | 'MEDIA_PROCESSING_FAILED'
  | 'PROCESSING_REQUIRES_ASYNC_WORKER';

export type AIAnalysisStatus = 'AI_PENDING' | 'AI_PROCESSING' | 'AI_READY' | 'AI_FAILED';

export interface MediaErrorMetadata {
  errorCode: string;
  errorMessage: string;
  failedStage: string;
  retryable: boolean;
  failedAt: string;
}

export type SegmentationStatus = 'UNCONFIRMED' | 'COACH_CONFIRMED' | 'AI_ASSISTED';
export type SnapMomentSource = 'DEFAULT_ESTIMATE' | 'COACH' | 'AI';
export type MediaVerificationLevel = 'MEDIA_METADATA_VERIFIED' | 'MEDIA_DEEP_VERIFIED';

export type ReceiverDistribution =
  | '0X4' | '4X0' | '0X5' | '5X0'
  | '1X1' | '1X2' | '2X1' | '1X3' | '3X1'
  | '2X2' | '2X3' | '3X2' | '1X4' | '4X1'
  | 'UNKNOWN';
export type FormationSide = 'LEFT' | 'RIGHT' | 'NONE' | 'UNKNOWN';
export type FormationPresentation = 'NORMAL' | 'BUNCH' | 'STACK' | 'CONDENSED' | 'TIGHT' | 'NUB' | 'UNKNOWN';
export type FormationVerificationStatus = 'VERIFIED' | 'CORRECTED' | 'CONTESTED' | 'UNVERIFIED';

export interface FormationGeometry {
  classificationMoment: 'AT_SNAP';
  preMotionDistribution?: ReceiverDistribution;
  atSnapDistribution: ReceiverDistribution;
  eligibleLeft: number | null;
  eligibleRight: number | null;
  backfieldEligibleCount: number | null;
  attachedEligibleLeft: number | null;
  attachedEligibleRight: number | null;
  detachedEligibleLeft: number | null;
  detachedEligibleRight: number | null;
  emptyBackfield: boolean | null;
  tripsSide: FormationSide;
  bunchSide: FormationSide;
  stackSide: FormationSide;
  nubSide: FormationSide;
  presentation: FormationPresentation;
  evidenceFrameIndices: number[];
  confidence: ConfidenceLevel;
  notes: string[];
}

export interface FormationVerificationRecord {
  status: FormationVerificationStatus;
  agreesWithFilmTagger: boolean;
  correctedFormationFamily: string;
  correctedFormation: string;
  geometry: FormationGeometry;
  issues: string[];
  explanation: string;
  modelName: string;
  promptVersion: string;
  schemaVersion: string;
  evidenceVersion: number;
  analysisRunId: string;
  verifiedAt: string;
}
export type ObservationSource = 'AI_FILM_TAGGER' | 'AI_FORMATION_VERIFIER' | 'COACH_OBSERVATION' | 'LEGACY';
export type TacticalAnalysisSource = 'AI_TACTICAL_ANALYST' | 'COACH_MANUAL' | 'LEGACY';
export type QCReviewSource = 'AI_QC_VALIDATOR' | 'COACH_MANUAL' | 'LEGACY';

export interface ExtractedFrameRecord {
  index: number;
  offsetFromSnapSeconds: number;
  requestedRelativeOffset?: number;
  timestampSeconds: number;
  actualTimestamp?: number;
  clamped?: boolean;
  label: string;
  phaseLabel?: string;
  phase:
    | 'PRE-SNAP'
    | 'SNAP'
    | 'EARLY POST-SNAP'
    | 'CONCEPT DEVELOPMENT'
    | 'DECISION / THROW'
    | 'FINISH / AFTERMATH';
  storageBucket: string;
  storageObjectPath: string;
  gcsUri: string;
  signedUrl?: string;
  url?: string;
  width?: number;
  height?: number;
  evidenceVersion?: number;
}

export type FieldProvenance =
  | 'FILM_TAGGER'
  | 'FORMATION_VERIFIER'
  | 'TACTICAL_ANALYST'
  | 'COACH_OVERRIDE'
  | 'BACKFILLED'
  | 'LEGACY_UNVERIFIED'
  | 'UNANALYZED';

export type ClassificationDimensionKey =
  | 'offensivePersonnel'
  | 'formationFamily'
  | 'formation'
  | 'motion'
  | 'playType'
  | 'runConcept'
  | 'passConcept'
  | 'protection'
  | 'defensivePersonnel'
  | 'front'
  | 'shell'
  | 'coverage'
  | 'pressure'
  | 'result'
  | 'breakdownType';

export const CLASSIFICATION_DIMENSION_KEYS: ClassificationDimensionKey[] = [
  'offensivePersonnel',
  'formationFamily',
  'formation',
  'motion',
  'playType',
  'runConcept',
  'passConcept',
  'protection',
  'defensivePersonnel',
  'front',
  'shell',
  'coverage',
  'pressure',
  'result',
  'breakdownType'
];

export interface FieldClassificationEvidence {
  value: string;
  confidence: ConfidenceLevel;
  sourceObservationIds: string[];
  provenance: FieldProvenance;
  uncertaintyReason?: string;
  updatedAt?: string;
}

export type ClassificationEvidenceMap = Partial<
  Record<ClassificationDimensionKey, FieldClassificationEvidence>
>;

export interface VisualEvidenceLineage {
  snapClipGcsUri?: string;
  frameGcsUris: string[];
  frameTimestamps: number[];
  frameRelativeOffsets: number[];
  filmAngle: FilmAngle;
  filmQuality: FilmQuality;
  mediaWindowKey: string;
  evidenceVersion?: number;
}

export interface AIExecutionLineage {
  agentName: 'FILM_TAGGER' | 'FORMATION_VERIFIER' | 'TACTICAL_ANALYST' | 'QC_VALIDATOR';
  modelName: string;
  promptVersion: string;
  schemaVersion: string;
  executedAt: string;
  latencyMs: number;
  evidenceVersion?: number;
  analysisRunId?: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  rawModelOutput?: string;
  parsedModelOutput?: Record<string, unknown>;
  schemaValidationErrors?: string[];
  semanticValidationWarnings?: string[];
  visualEvidence?: VisualEvidenceLineage;
  supersededByTimestampChange?: boolean;
}

export interface AnalysisRunRecord {
  runId: string;
  snapId: string;
  gameId: string;
  ownerId: string;
  evidenceVersion: number;
  analysisRunId: string;
  agentName: 'FILM_TAGGER' | 'FORMATION_VERIFIER' | 'TACTICAL_ANALYST' | 'QC_VALIDATOR';
  modelName: string;
  promptVersion: string;
  schemaVersion: string;
  executedAt: string;
  latencyMs: number;
  rawModelOutput?: string;
  parsedModelOutput?: Record<string, unknown>;
  schemaValidationErrors?: string[];
  semanticValidationWarnings?: string[];
  visualEvidence?: VisualEvidenceLineage;
}

export interface EvidenceField<T> {
  value: T | null;
  confidence: ConfidenceLevel;
  evidence: string[];
  timestamps?: number[];
  alternatives?: string[];
}

export interface RawObservation {
  observationId: string;
  snapId: string;
  gameId?: string;
  ownerId?: string;
  teamId?: string;
  source?: ObservationSource;
  evidenceVersion?: number;
  analysisRunId?: string;
  promptVersion?: string;
  schemaVersion?: string;
  modelId?: string;
  phase:
    | 'PRE-SNAP'
    | 'SNAP'
    | 'SNAP / INITIAL KEYS'
    | 'EARLY POST-SNAP'
    | 'POST-SNAP DEVELOPMENT'
    | 'CONCEPT DEVELOPMENT'
    | 'DECISION / THROW'
    | 'BREAKDOWN POINT'
    | 'FINISH / AFTERMATH'
    | 'UNKNOWN';
  unit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS' | 'UNKNOWN';
  playerId?: string;
  observationType: string;
  observedFact: string;
  confidence: ConfidenceLevel;
  /** Exact extracted frame indices that visually support this observation. */
  evidenceFrameIndices?: number[];
  timestampStart?: number;
  timestampEnd?: number;
  sourceAngle: FilmAngle;
  analyst: string;
  createdAt: string;
  supersededBy?: string;
  notes?: string;
}

export interface TacticalAnalysis {
  analysisId: string;
  snapId: string;
  gameId?: string;
  ownerId?: string;
  teamId?: string;
  source?: TacticalAnalysisSource;
  evidenceVersion?: number;
  analysisRunId?: string;
  promptVersion?: string;
  schemaVersion?: string;
  modelId?: string;
  analysisType: 'DEFENSE_STRUCTURE' | 'RUN_SCHEME' | 'PASS_SCHEME' | 'PRESSURE';
  primaryHypothesis: string;
  primaryConfidence: ConfidenceLevel;
  alternativeHypothesis?: string;
  alternativeConfidence?: ConfidenceLevel;
  uncertaintyReason?: string;
  supportingObservationIds: string[];
  schemeWin: boolean;
  executionWin: boolean;
  opponentError: boolean;
  expectedResponsibility?: string;
  observedAction?: string;
  resultingConflict?: string;
  breakdownType: BreakdownPoint;
  breakdownPoint?: string;
  gamePlanNote?: string;
  analyst: string;
  qcStatus: QCStatus;
  qcComment?: string;
  createdAt: string;
}

export interface QCReview {
  reviewId: string;
  snapId: string;
  gameId?: string;
  ownerId?: string;
  teamId?: string;
  source?: QCReviewSource;
  evidenceVersion?: number;
  analysisRunId?: string;
  upstreamAnalysisId?: string;
  promptVersion?: string;
  schemaVersion?: string;
  modelId?: string;
  /** QC performs an independent at-snap formation recount as a third check. */
  formationRecount?: FormationGeometry;
  evidenceConflict: boolean;
  classificationConflict: boolean;
  cameraLimitation: boolean;
  assignmentAssumption: boolean;
  resultBias: boolean;
  confidenceInflation: boolean;
  formationConflict?: boolean;
  personnelConflict?: boolean;
  frontConflict?: boolean;
  conceptConflict?: boolean;
  concerns: string[];
  recommendedAction: 'VALIDATE' | 'LOWER_CONFIDENCE' | 'RECLASSIFY' | 'EXCLUDE';
  reviewer: string;
  comment: string;
  createdAt: string;
}

export interface RevisionLogEntry {
  revisionId: string;
  snapId: string;
  gameId?: string;
  ownerId?: string;
  teamId?: string;
  fieldName: string;
  oldValue: string;
  newValue: string;
  oldConfidence: ConfidenceLevel;
  newConfidence: ConfidenceLevel;
  reason: string;
  newEvidence?: string;
  reviewer: string;
  revisionDate: string;
}

export type SupportedTrajectoryContractVersion =
  | 'VQC-7.3.2-PLAYER-DETECTIONS-01'
  | 'VQC-7.3.4-TRACKING-CLIP-ANCHOR-01'
  | 'VQC-7.3.4-TRACKING-CLIP-ANCHOR-DRAFT-01'
  | 'VQC-7.3.4-TRAJECTORY-CALIBRATION-01'
  | 'VQC-7.3.4-TRAJECTORY-CALIBRATION-DRAFT-01'
  | 'VQC-7.3.4-TRAJECTORY-GOLD-01'
  | 'VQC-7.3.4-TRAJECTORY-GOLD-02'
  | 'VQC-7.3.4-TRAJECTORY-DRAFT-01'
  | 'VQC-7.3.4-TRAJECTORY-DRAFT-02';

export interface TrajectoryReferenceRecord {
  trajectoryRefId: string;
  snapId: string;
  gameId: string;
  ownerId: string;
  teamId: string;
  contractVersion: SupportedTrajectoryContractVersion;
  evidenceVersion: number;
  analysisRunId: string;
  storageBucket: string;
  storageObjectPath: string;
  gcsUri: string;
  payloadSha256: string;
  athleteCount: number;
  frameCount: number;
  objectGeneration?: string;
  sizeBytes?: number;
  annotatorSha256?: string;
  reviewStatus: 'DRAFT' | 'HUMAN_CONFIRMED' | 'REJECTED_MISMATCH';
  canUseInTacticalAnalysis: false;
  isArchived?: boolean;
  archivedAt?: string;
  archivedGameId?: string;
  archivedSnapId?: string;
  notes?: string;
  schemaVersion: string;
  createdAt: string;
  updatedAt: string;
}

export type HybridArtifactType =
  | 'TRAJECTORY'
  | 'DETECTIONS'
  | 'EXTRACTED_FRAMES'
  | 'CLIP_VIDEO'
  | 'CALIBRATION';

export type HybridArtifactReviewStatus =
  | 'DRAFT'
  | 'HUMAN_CONFIRMED'
  | 'GOLD'
  | 'HOLDOUT'
  | 'REJECTED_MISMATCH';

export type HybridLifecycleStatus =
  | 'PENDING_UPLOAD'
  | 'OBJECT_VERIFIED'
  | 'REFERENCE_COMMITTED'
  | 'CLEANUP_PENDING'
  | 'CLEANUP_COMPLETE'
  | 'FAILED_RECOVERABLE';

export interface GcsArtifactReferenceRecord {
  referenceId: string;
  ownerId: string;
  gameId: string;
  clipId?: string;
  snapId?: string;
  artifactType: HybridArtifactType;
  storageBucket: string;
  storageObjectPath: string;
  gcsUri: string;
  objectGeneration: string;
  sizeBytes: number;
  sha256: string;
  contentType: string;
  schemaVersion: string;
  contractVersion: string;
  evidenceVersion: number;
  analysisRunId: string;
  sourceVideoSha256?: string;
  reviewStatus: HybridArtifactReviewStatus;
  canUseInTacticalAnalysis: false;
  lifecycleStatus: HybridLifecycleStatus;
  isArchived?: boolean;
  archivedAt?: string;
  archivedGameId?: string;
  archivedSnapId?: string;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface GcsCleanupSummary {
  totalObjects: number;
  deletedObjects: number;
  skippedSharedObjects: number;
  preservedGoldObjects: number;
  failedObjects: number;
  status: 'NOT_STARTED' | 'CLEANUP_PENDING' | 'CLEANUP_COMPLETE' | 'FAILED_RECOVERABLE';
}

export interface SnapMaster {
  snapId: string;
  gameId: string;
  ownerId?: string;
  teamId?: string;
  clipId?: string;
  trajectoryReference?: TrajectoryReferenceRecord;
  clipFile: string;
  videoUrl?: string;
  snapClipGcsUri?: string;
  snapClipObjectPath?: string;
  snapClipSha256?: string;
  snapClipGeneration?: string;
  frameExtractionStatus?: FrameExtractionStatus;
  mediaProcessingStatus?: MediaProcessingStatus;
  aiAnalysisStatus?: AIAnalysisStatus;
  mediaError?: MediaErrorMetadata | null;
  extractedFrames?: ExtractedFrameRecord[];
  evidenceVersion?: number;
  currentAnalysisRunId?: string | null;
  segmentationStatus?: SegmentationStatus;
  snapMomentSource?: SnapMomentSource;
  mediaVerificationLevel?: MediaVerificationLevel;
  opponent: string;
  quarter: number | null;
  clock: string;
  down: number | null;
  distance: number | null;
  downBucket: string; // 1ST, 2ND, 3RD, 4TH, UNKNOWN
  distanceBucket: string; // SHORT (1-2), MEDIUM (3-6), LONG (7-10), VERY LONG (11+), UNKNOWN
  situationBucket: string; // e.g. "3RD LONG (7-10)" or "UNKNOWN"
  fieldZone: string; // BACKED UP, OWN, MIDFIELD, RED ZONE, GOAL LINE, UNKNOWN
  hash: 'L' | 'R' | 'M' | 'UNKNOWN';
  yardLine: number | null; // 1-99 or null when unknown
  offenseTeam: string;
  defenseTeam: string;
  targetUnit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  filmAngle: FilmAngle;
  filmQuality: FilmQuality;
  filmIngestContext?: FilmIngestContext;
  isSpecialTeams: boolean;
  stType?: STType;
  // Offensive Structure
  offensivePersonnel: OffensivePersonnel;
  formationFamily: string;
  formation: string;
  backfield: string;
  formationGeometry?: FormationGeometry;
  formationVerification?: FormationVerificationRecord;
  strength: 'FIELD' | 'BOUNDARY' | 'LEFT' | 'RIGHT' | 'UNKNOWN';
  motion: string;
  shift: string;
  playType: 'RUN' | 'PASS' | 'RPO' | 'SCREEN' | 'SPECIAL_TEAMS' | 'UNKNOWN';
  runFamily: RunFamily;
  runConceptDetailed?: string;
  passConcept: PassConcept;
  protection: PassProtection;
  // Defensive Structure
  defensivePersonnel: DefensivePersonnel;
  front: DefensiveFront;
  boxCount: number | null;
  dlTechniques?: string;
  shellPre: SafetyShell;
  rotation: string;
  coverageFamily: string;
  coverage: CoverageCall;
  pressureType: PressureType;
  pressureCount: number | null;
  // Result & Evaluation
  resultType: string;
  yardsGained: number | null;
  success: boolean | null;
  explosive: boolean | null;
  turnover: boolean | null;
  penalty: boolean | null;
  breakdownType: BreakdownPoint;
  primaryVulnerability?: string;
  // Confidence & QC
  filmTaggerConfidence: ConfidenceLevel;
  tacticalConfidence: ConfidenceLevel;
  qcStatus: QCStatus;
  finalConfidence: ConfidenceLevel;
  confidenceScore: number; // 0-5
  useInAnalytics: UseInAnalytics;
  analyticsWeight: number; // 1.0, 0.5, 0
  classificationEvidence?: ClassificationEvidenceMap;
  visualEvidenceLineage?: VisualEvidenceLineage;
  aiLineage?: Partial<Record<'FILM_TAGGER' | 'FORMATION_VERIFIER' | 'TACTICAL_ANALYST' | 'QC_VALIDATOR', AIExecutionLineage>>;
  aiLineageHistory?: AIExecutionLineage[];
  processingLock?: SnapProcessingLock | null;
  retryDiagnostics?: SnapRetryDiagnostics;
  auditVerified?: boolean;
  legacyEvidenceUnverified?: boolean;
  auditCompletionSource?: AuditCompletionSource;
  isInconsistent?: boolean;
  inconsistencyReason?: string;
  firstMissingStage?: AuditPipelineStage;
  lastModifiedBy?: string;
  notes: string;
  staffConceptAlias?: string;
  // Video Timestamps (seconds)
  clipStartSeconds: number;
  snapMomentSeconds: number;
  clipEndSeconds: number;
  extractedFrameTimestamps: number[];
  // Concurrency & Versioning (S3.2)
  recordVersion?: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Maps a SnapMaster property name to its canonical ClassificationDimensionKey for field-level confidence lookup.
 */
export function mapSnapFieldToDimensionKey(fieldName: string): ClassificationDimensionKey | null {
  switch (fieldName) {
    case 'offensivePersonnel':
      return 'offensivePersonnel';
    case 'formationFamily':
      return 'formationFamily';
    case 'formation':
    case 'backfield':
    case 'strength':
      return 'formation';
    case 'motion':
    case 'shift':
      return 'motion';
    case 'playType':
      return 'playType';
    case 'runFamily':
    case 'runConcept':
    case 'runConceptDetailed':
      return 'runConcept';
    case 'passConcept':
      return 'passConcept';
    case 'protection':
      return 'protection';
    case 'defensivePersonnel':
      return 'defensivePersonnel';
    case 'front':
    case 'boxCount':
    case 'dlTechniques':
      return 'front';
    case 'shellPre':
    case 'rotation':
    case 'shell':
      return 'shell';
    case 'coverage':
    case 'coverageFamily':
      return 'coverage';
    case 'pressureType':
    case 'pressureCount':
    case 'pressure':
      return 'pressure';
    case 'resultType':
    case 'result':
    case 'yardsGained':
      return 'result';
    case 'breakdownType':
      return 'breakdownType';
    default:
      return null;
  }
}

export function getSnapFieldValueByDimension(
  snap: Partial<SnapMaster>,
  key: ClassificationDimensionKey
): string {
  switch (key) {
    case 'offensivePersonnel':
      return snap.offensivePersonnel || 'UNKNOWN';
    case 'formationFamily':
      return snap.formationFamily || 'UNKNOWN';
    case 'formation':
      return snap.formation || 'UNKNOWN';
    case 'motion':
      return snap.motion || 'UNKNOWN';
    case 'playType':
      return snap.playType || 'UNKNOWN';
    case 'runConcept':
      return snap.runFamily || 'UNKNOWN';
    case 'passConcept':
      return snap.passConcept || 'UNKNOWN';
    case 'protection':
      return snap.protection || 'UNKNOWN';
    case 'defensivePersonnel':
      return snap.defensivePersonnel || 'UNKNOWN';
    case 'front':
      return snap.front || 'UNKNOWN';
    case 'shell':
      return snap.shellPre || 'UNKNOWN';
    case 'coverage':
      return snap.coverage || 'UNKNOWN';
    case 'pressure':
      return snap.pressureType || 'UNKNOWN';
    case 'result':
      return snap.resultType || 'UNKNOWN';
    case 'breakdownType':
      return snap.breakdownType || 'UNKNOWN';
  }
}

/**
 * Builds a complete 15-dimension classificationEvidence map for a SnapMaster record.
 * Never fabricates values or inflates UNKNOWN values above UNKNOWN confidence.
 */
export function buildClassificationEvidenceMap(
  snap: Partial<SnapMaster>,
  defaultProvenance: FieldProvenance = 'UNANALYZED',
  existing?: ClassificationEvidenceMap
): ClassificationEvidenceMap {
  const now = new Date().toISOString();
  const result: ClassificationEvidenceMap = {};

  for (const key of CLASSIFICATION_DIMENSION_KEYS) {
    const currentVal = getSnapFieldValueByDimension(snap, key);
    const prev = existing?.[key];

    if (prev && prev.value === currentVal) {
      result[key] = {
        ...prev,
        confidence: currentVal === 'UNKNOWN' ? 'UNKNOWN' : prev.confidence
      };
      continue;
    }

    let fallbackConfidence: ConfidenceLevel = 'UNKNOWN';
    const isLegacyFallback =
      defaultProvenance === 'BACKFILLED' ||
      defaultProvenance === 'LEGACY_UNVERIFIED';

    if (currentVal !== 'UNKNOWN') {
      if (isLegacyFallback) {
        fallbackConfidence = 'LOW';
      } else {
        const nonUnknown = (c?: ConfidenceLevel): ConfidenceLevel | undefined =>
          c && c !== 'UNKNOWN' ? c : undefined;

        if (
          key === 'runConcept' ||
          key === 'passConcept' ||
          key === 'protection' ||
          key === 'coverage' ||
          key === 'pressure' ||
          key === 'breakdownType'
        ) {
          fallbackConfidence =
            nonUnknown(snap.tacticalConfidence) ||
            nonUnknown(snap.finalConfidence) ||
            'LOW';
        } else {
          fallbackConfidence =
            nonUnknown(snap.filmTaggerConfidence) ||
            nonUnknown(snap.finalConfidence) ||
            'LOW';
        }
      }
    }

    const effectiveProvenance: FieldProvenance =
      currentVal === 'UNKNOWN'
        ? 'UNANALYZED'
        : isLegacyFallback
        ? 'LEGACY_UNVERIFIED'
        : defaultProvenance === 'UNANALYZED'
        ? 'FILM_TAGGER'
        : defaultProvenance;

    result[key] = {
      value: currentVal,
      confidence: currentVal === 'UNKNOWN' ? 'UNKNOWN' : fallbackConfidence,
      sourceObservationIds: prev?.sourceObservationIds || [],
      provenance: effectiveProvenance,
      updatedAt: now
    };
  }

  return result;
}

/**
 * Returns the authoritative field-level confidence for a given SnapMaster field.
 * If the field value is UNKNOWN/empty, always returns 'UNKNOWN'.
 * Never escalates AI HIGH to CONFIRMED automatically (CONFIRMED requires explicit coach override or CONFIRMED evidence).
 * Missing or legacy-backfilled field evidence is capped at LOW.
 */
export function getFieldConfidence(snap: SnapMaster, fieldName: string): ConfidenceLevel {
  const rawVal = (snap as any)[fieldName];
  if (
    rawVal === undefined ||
    rawVal === null ||
    rawVal === '' ||
    String(rawVal).toUpperCase() === 'UNKNOWN'
  ) {
    return 'UNKNOWN';
  }

  const dimKey = mapSnapFieldToDimensionKey(fieldName);
  if (dimKey) {
    const fieldEv = snap.classificationEvidence?.[dimKey];
    if (
      fieldEv &&
      fieldEv.value &&
      fieldEv.value.toUpperCase() !== 'UNKNOWN' &&
      fieldEv.value === String(rawVal)
    ) {
      if (
        fieldEv.provenance === 'BACKFILLED' ||
        fieldEv.provenance === 'LEGACY_UNVERIFIED' ||
        snap.legacyEvidenceUnverified === true ||
        (snap.auditCompletionSource === 'LEGACY_UNVERIFIED' &&
          fieldEv.provenance !== 'COACH_OVERRIDE')
      ) {
        return 'LOW';
      }
      if (fieldEv.confidence === 'CONFIRMED' && fieldEv.provenance !== 'COACH_OVERRIDE') {
        return 'HIGH';
      }
      return fieldEv.confidence;
    }
    // v7.0.0 Item 5: Tactical dimensions without field-level evidence return UNKNOWN confidence for analytics eligibility
    return 'UNKNOWN';
  }

  if (snap.auditCompletionSource === 'LEGACY_UNVERIFIED' || snap.legacyEvidenceUnverified === true) {
    return 'LOW';
  }

  if (snap.finalConfidence && snap.finalConfidence !== 'UNKNOWN') {
    return snap.finalConfidence === 'CONFIRMED' && snap.lastModifiedBy === 'AI_PIPELINE'
      ? 'HIGH'
      : snap.finalConfidence;
  }

  return 'LOW';
}

/**
 * Canonical factory for creating a new unanalyzed SnapMaster.
 * Enforces UNKNOWN / null over fabricated football values.
 */
export function createUnanalyzedSnap(params: {
  snapId: string;
  gameId: string;
  ownerId: string;
  teamId?: string;
  clipId?: string;
  clipFile: string;
  videoUrl?: string;
  opponent: string;
  targetUnit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  clipStartSeconds?: number;
  snapMomentSeconds?: number;
  clipEndSeconds?: number;
  segmentationStatus?: SegmentationStatus;
  snapMomentSource?: SnapMomentSource;
  quarter?: number | null;
  clock?: string;
  down?: number | null;
  distance?: number | null;
  fieldZone?: string;
  hash?: 'L' | 'R' | 'M' | 'UNKNOWN';
  yardLine?: number | null;
  filmAngle?: FilmAngle;
  filmQuality?: FilmQuality;
  filmIngestContext?: FilmIngestContext;
  notes?: string;
}): SnapMaster {
  const down = params.down ?? null;
  const distance = params.distance ?? null;

  const downBucket =
    down === 1 ? '1ST' : down === 2 ? '2ND' : down === 3 ? '3RD' : down === 4 ? '4TH' : 'UNKNOWN';

  let distanceBucket = 'UNKNOWN';
  if (distance !== null && distance !== undefined) {
    if (distance <= 2) distanceBucket = 'SHORT (1-2)';
    else if (distance <= 6) distanceBucket = 'MEDIUM (3-6)';
    else if (distance <= 10) distanceBucket = 'LONG (7-10)';
    else distanceBucket = 'VERY LONG (11+)';
  }

  const situationBucket =
    downBucket !== 'UNKNOWN' && distanceBucket !== 'UNKNOWN'
      ? `${downBucket} ${distanceBucket}`
      : 'UNKNOWN';

  const clipStart = params.clipStartSeconds ?? 0;
  const snapMoment = params.snapMomentSeconds ?? 3.0;
  const clipEnd = params.clipEndSeconds ?? 10.0;

  const canonicalOffsets = [-1.5, -0.75, -0.25, 0, 0.125, 0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0];
  const rawTimestamps = canonicalOffsets.map((offset) =>
    Number(Math.max(clipStart, Math.min(clipEnd, snapMoment + offset)).toFixed(3))
  );
  const extractedFrameTimestamps = Array.from(new Set(rawTimestamps));

  const now = new Date().toISOString();

  const baseSnap: SnapMaster = {
    snapId: params.snapId,
    gameId: params.gameId,
    ownerId: params.ownerId,
    teamId: params.teamId || 'default-team',
    clipId: params.clipId,
    clipFile: params.clipFile,
    videoUrl: params.videoUrl,
    frameExtractionStatus: 'PENDING',
    mediaProcessingStatus: 'UPLOADED',
    aiAnalysisStatus: 'AI_PENDING',
    mediaError: null,
    extractedFrames: [],
    evidenceVersion: 1,
    currentAnalysisRunId: null,
    segmentationStatus:
      params.segmentationStatus ||
      (params.snapMomentSeconds !== undefined ? 'COACH_CONFIRMED' : 'UNCONFIRMED'),
    snapMomentSource:
      params.snapMomentSource ||
      (params.snapMomentSeconds !== undefined ? 'COACH' : 'DEFAULT_ESTIMATE'),
    mediaVerificationLevel: 'MEDIA_METADATA_VERIFIED',
    opponent: params.opponent,
    quarter: params.quarter ?? null,
    clock: params.clock || 'UNKNOWN',
    down,
    distance,
    downBucket,
    distanceBucket,
    situationBucket,
    fieldZone: params.fieldZone || 'UNKNOWN',
    hash: params.hash || 'UNKNOWN',
    yardLine: params.yardLine ?? null,
    offenseTeam: params.targetUnit === 'DEFENSE' ? 'Our Offense' : params.opponent,
    defenseTeam: params.targetUnit === 'DEFENSE' ? params.opponent : 'Our Defense',
    targetUnit: params.targetUnit,
    filmAngle: params.filmAngle || 'UNKNOWN',
    filmQuality: params.filmQuality || 'UNKNOWN',
    ...(params.filmIngestContext?{filmIngestContext:params.filmIngestContext}:{}),
    isSpecialTeams: params.targetUnit === 'SPECIAL_TEAMS',
    offensivePersonnel: 'UNKNOWN',
    formationFamily: 'UNKNOWN',
    formation: 'UNKNOWN',
    backfield: 'UNKNOWN',
    strength: 'UNKNOWN',
    motion: 'UNKNOWN',
    shift: 'UNKNOWN',
    playType: 'UNKNOWN',
    runFamily: 'UNKNOWN',
    passConcept: 'UNKNOWN',
    protection: 'UNKNOWN',
    defensivePersonnel: 'UNKNOWN',
    front: 'UNKNOWN',
    boxCount: null,
    dlTechniques: 'UNKNOWN',
    shellPre: 'UNKNOWN',
    rotation: 'UNKNOWN',
    coverageFamily: 'UNKNOWN',
    coverage: 'UNKNOWN',
    pressureType: 'UNKNOWN',
    pressureCount: null,
    resultType: 'UNKNOWN',
    yardsGained: null,
    success: null,
    explosive: null,
    turnover: null,
    penalty: null,
    breakdownType: 'UNKNOWN',
    filmTaggerConfidence: 'UNKNOWN',
    tacticalConfidence: 'UNKNOWN',
    qcStatus: 'UPLOADED',
    finalConfidence: 'UNKNOWN',
    confidenceScore: 0,
    useInAnalytics: 'NO',
    analyticsWeight: 0,
    notes: params.notes || `Uploaded video clip: ${params.clipFile}`,
    clipStartSeconds: clipStart,
    snapMomentSeconds: snapMoment,
    clipEndSeconds: clipEnd,
    extractedFrameTimestamps,
    createdAt: now,
    updatedAt: now
  };

  baseSnap.classificationEvidence = buildClassificationEvidenceMap(baseSnap, 'UNANALYZED');
  return baseSnap;
}

export interface PlayerProfile {
  playerKey: string; // team_jersey
  ownerId?: string;
  teamId?: string;
  team: string;
  jerseyNo: number;
  playerName?: string;
  positionGroup: string; // CB, S, LB, EDGE, DT, OL, WR, RB, QB
  role: string;
  side: 'FIELD' | 'BOUNDARY' | 'LEFT' | 'RIGHT' | 'BOTH' | 'UNKNOWN';
  identifiableSnaps: number;
  identifiableCoverageSnaps?: number;
  identifiablePassRushSnaps?: number;
  identifiableRunFitSnaps?: number;
  supportingSnapIds?: string[];
  pressSnaps: number;
  offSnaps: number;
  insideLeverage: number;
  outsideLeverage: number;
  targets: number;
  verticalReleases: number;
  earlyHipOpenings: number;
  missedTackles: number;
  pressures: number;
  sacks: number;
  primaryTendency: string;
  tendencyConfidence: ConfidenceLevel;
  exploitNote: string;
  doNotAssume: string;
}

export interface TendencyRecord {
  tendencyId: string;
  ownerId?: string;
  teamId?: string;
  opponent?: string;
  unit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  primaryDimension: string;
  primaryValue: string;
  condition1?: string;
  condition1Value?: string;
  condition2?: string;
  condition2Value?: string;
  condition3?: string;
  condition3Value?: string;
  numeratorN: number;
  denominatorN: number; // comparable identifiable snaps!
  rawNumeratorN?: number;
  rawDenominatorN?: number;
  weightedNumerator?: number;
  weightedDenominator?: number;
  exploratoryMediumIncluded?: boolean;
  supportingSnapIds?: string[];
  rate: number; // weightedNumerator / weightedDenominator (or numerator / denominator)
  baselineN: number;
  baselineTotal: number;
  baselineRate: number;
  lift: number; // rate / baselineRate
  score: number; // 0-100 V5 Pattern Score
  strength: 'STRONG TENDENCY' | 'TENDENCY CANDIDATE' | 'CONTEXT / BASELINE' | 'INSUFFICIENT';
  actionable: 'YES' | 'NO';
  evidenceConfidence: ConfidenceLevel;
  repeatable: boolean;
  contextStable: boolean;
  qcStatus: QCStatus;
  scoutStatement: string;
  gamePlanImplication: string;
  notes?: string;
  primaryAttack?: string;
  counter?: string;
}

export interface VulnerabilityRecord {
  vulnerabilityId: string;
  ownerId?: string;
  teamId?: string;
  opponent?: string;
  unit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  playerOrStructure: string;
  triggerContext: string;
  observedBehavior: string;
  conflictCreated: string;
  sampleN: string; // e.g. "7 / 8"
  frequency1to5: number;
  confidence1to5: number;
  inducibility1to5: number;
  exploitability1to5: number;
  observedInducibility1to5?: number | null;
  observedExploitability1to5?: number | null;
  theoreticalInducibility1to5?: number;
  theoreticalExploitability1to5?: number;
  isProvisional?: boolean;
  evidenceBasis?: 'OBSERVED_OPPONENT_EVIDENCE' | 'PROVISIONAL_RULE_LIBRARY';
  opponentEvidence?: {
    sampleN: string;
    supportingSnapIds: string[];
    observedBreakdowns: number;
    observedRepeatable: boolean;
  };
  ruleLibrarySuggestion?: {
    ruleId: string;
    inductionMethod: string;
    primaryAttack: string;
    expectedDefensiveAnswer: string;
    counter: string;
  };
  vps: number; // sum 0-20
  priority:
    | 'PRIMARY GAME PLAN TARGET'
    | 'STRONG TARGET'
    | 'SECONDARY IDEA'
    | 'PROVISIONAL VPS'
    | 'WATCH / LOW PRIORITY'
    | 'DO NOT BUILD AROUND';
  inductionMethod: string;
  primaryAttack: string;
  expectedDefensiveAnswer: string;
  counter: string;
  supportingTendencyIds: string[];
  supportingSnapIds: string[];
  qcStatus: QCStatus;
  notes?: string;
}

export interface STSnapRecord {
  stRecordId: string;
  ownerId?: string;
  teamId?: string;
  snapId: string;
  stType: STType;
  kickType?: string;
  kickLocation?: string;
  hangTimeSeconds?: number;
  snapToPuntSeconds?: number;
  snapHoldKickSeconds?: number;
  coverageAlignment?: string;
  gunnerAlignment?: string;
  releaseResult?: string;
  laneDiscipline?: string;
  contain?: string;
  fold?: string;
  safetyValve?: string;
  firstContactYard?: number;
  returnStructure?: string;
  returnTrack?: string;
  freeDefender?: string;
  interiorPush?: string;
  edgePressure?: string;
  result: string;
  confidence: ConfidenceLevel;
  qcStatus: QCStatus;
  notes?: string;
}

export interface RuleLibraryEntry {
  ruleId: string;
  ownerId?: string;
  outcomeField: string;
  outcomeValue: string;
  defensiveBehavior: string;
  likelyConflict: string;
  inductionMethod: string;
  primaryAttack: string;
  secondaryAttack: string;
  expectedAdjustment: string;
  counter: string;
}

export const TERMINAL_AUDITED_STATUSES: readonly QCStatus[] = [
  'VALIDATED',
  'RECLASSIFIED',
  'LIMITED',
  'CONTESTED',
  'EXCLUDED'
] as const;

export type AuditPipelineStage =
  | 'MEDIA'
  | 'FILM_TAGGER'
  | 'FORMATION_VERIFIER'
  | 'TACTICAL_ANALYST'
  | 'QC_VALIDATOR'
  | 'COMPLETE';

export type AuditCompletionSource =
  | 'AI_PIPELINE_AUDITED'
  | 'COACH_VALIDATED_MANUAL'
  | 'LEGACY_UNVERIFIED'
  | 'INCOMPLETE';

/**
 * Shared authoritative helpers for classifying Snap audit state across Backend & Frontend UI.
 * Guarantees exact partition: AUDITED + FAILED + PENDING === totalSnaps.
 */
export function isFailedSnapRecord(
  snap: Pick<
    SnapMaster,
    'qcStatus' | 'mediaProcessingStatus' | 'aiAnalysisStatus' | 'frameExtractionStatus'
  >
): boolean {
  return (
    snap.qcStatus === 'FAILED' ||
    snap.mediaProcessingStatus === 'MEDIA_PROCESSING_FAILED' ||
    snap.mediaProcessingStatus === 'PROCESSING_REQUIRES_ASYNC_WORKER' ||
    snap.frameExtractionStatus === 'FAILED' ||
    snap.aiAnalysisStatus === 'AI_FAILED'
  );
}

export function isInconsistentSnapRecord(
  snap: Pick<
    SnapMaster,
    | 'qcStatus'
    | 'mediaProcessingStatus'
    | 'aiAnalysisStatus'
    | 'frameExtractionStatus'
    | 'firstMissingStage'
    | 'isInconsistent'
    | 'auditCompletionSource'
  >
): boolean {
  if (snap.isInconsistent === true) return true;
  if (isFailedSnapRecord(snap)) return false;
  const isTerminal = TERMINAL_AUDITED_STATUSES.includes(snap.qcStatus);
  if (
    isTerminal &&
    snap.firstMissingStage &&
    snap.firstMissingStage !== 'COMPLETE' &&
    snap.auditCompletionSource !== 'COACH_VALIDATED_MANUAL'
  ) {
    return true;
  }
  if (!isTerminal && snap.firstMissingStage === 'COMPLETE') {
    return true;
  }
  return false;
}

export function isTerminalAuditedSnapRecord(
  snap: Pick<
    SnapMaster,
    | 'qcStatus'
    | 'mediaProcessingStatus'
    | 'aiAnalysisStatus'
    | 'frameExtractionStatus'
    | 'auditVerified'
    | 'firstMissingStage'
    | 'isInconsistent'
    | 'auditCompletionSource'
  >
): boolean {
  if (isFailedSnapRecord(snap)) return false;
  if (isInconsistentSnapRecord(snap)) return false;
  if (!TERMINAL_AUDITED_STATUSES.includes(snap.qcStatus)) return false;
  if (snap.auditCompletionSource === 'COACH_VALIDATED_MANUAL') return false;
  if (snap.auditCompletionSource === 'LEGACY_UNVERIFIED') return false;
  if (snap.auditVerified === false) return false;
  return true;
}

export function isPendingAuditSnapRecord(
  snap: Pick<
    SnapMaster,
    | 'qcStatus'
    | 'mediaProcessingStatus'
    | 'aiAnalysisStatus'
    | 'frameExtractionStatus'
    | 'auditVerified'
    | 'firstMissingStage'
    | 'isInconsistent'
    | 'auditCompletionSource'
  >
): boolean {
  return (
    !isFailedSnapRecord(snap) &&
    !isTerminalAuditedSnapRecord(snap) &&
    snap.auditCompletionSource !== 'COACH_VALIDATED_MANUAL'
  );
}

export function classifySnapAuditBucket(
  snap: Pick<
    SnapMaster,
    | 'qcStatus'
    | 'mediaProcessingStatus'
    | 'aiAnalysisStatus'
    | 'frameExtractionStatus'
    | 'auditVerified'
    | 'firstMissingStage'
    | 'isInconsistent'
    | 'auditCompletionSource'
  >
): 'AUDITED' | 'FAILED' | 'PENDING' {
  if (isFailedSnapRecord(snap)) return 'FAILED';
  if (isTerminalAuditedSnapRecord(snap)) return 'AUDITED';
  return 'PENDING';
}

export interface SnapProcessingLock {
  lockedBy: string;
  lockedAt: string;
  expiresAt: string;
  stage: AuditPipelineStage;
}

export interface SnapRetryDiagnostics {
  retryCount: number;
  lastAttemptStage?: AuditPipelineStage;
  lastAttemptAt?: string;
  lastError?: string;
  resumedFromStage?: AuditPipelineStage;
}

export interface SnapStageVerification {
  snapId: string;
  clipId?: string;
  clipFile: string;
  mediaComplete: boolean;
  filmTaggerComplete: boolean;
  formationVerifierComplete?: boolean;
  tacticalAnalystComplete: boolean;
  qcValidatorComplete: boolean;
  allFourStagesVerified: boolean;
  coachOverridden: boolean;
  legacyEvidenceUnverified?: boolean;
  auditCompletionSource: AuditCompletionSource;
  isTerminalStatus: boolean;
  isEvidenceVerifiedAudited: boolean;
  isFailed: boolean;
  isInconsistent: boolean;
  inconsistencyReason?: string;
  firstMissingStage: AuditPipelineStage;
  qcStatus: QCStatus;
  mediaProcessingStatus?: MediaProcessingStatus;
  aiAnalysisStatus?: AIAnalysisStatus;
  lastError?: string;
}

export interface GameAuditVerificationSummary {
  gameId: string;
  verifiedAt: string;
  totalClips: number;
  mappedClips: number;
  unmappedClips: number;
  unmappedClipIds: string[];
  totalSnaps: number;
  auditedSnaps: number;
  validatedSnaps: number;
  reclassifiedSnaps: number;
  limitedSnaps: number;
  contestedSnaps: number;
  excludedSnaps: number;
  manualOverrideSnaps?: number;
  attentionSnaps?: number;
  pendingQCSnaps: number;
  failedSnaps: number;
  inconsistentSnaps: number;
  fullyVerified: boolean;
  snapVerifications: SnapStageVerification[];
}

export type GameAuditJobMode = 'VERIFY_ONLY' | 'COMPLETE_AUDIT' | 'RETRY_FAILED';
export type GameAuditJobStatus =
  | 'RUNNING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'COMPLETED_WITH_ERRORS'
  | 'FAILED';

export interface GameAuditJob {
  jobId: string;
  gameId: string;
  ownerId: string;
  mode: GameAuditJobMode;
  status: GameAuditJobStatus;
  batchSize: number;
  totalClips: number;
  mappedClips: number;
  unmappedClipsCreated: number;
  totalTargetSnaps: number;
  processedSnapIds: string[];
  remainingSnapIds: string[];
  failedSnapIds: string[];
  currentSnapId?: string | null;
  currentStage?: AuditPipelineStage | null;
  startedAt: string;
  updatedAt: string;
  completedAt?: string;
  lastError?: string;
  errors?: { snapId: string; stage: string; errorMessage: string }[];
  verificationSummary?: GameAuditVerificationSummary;
}

export interface GameRecord {
  gameId: string;
  ownerId?: string;
  teamId?: string;
  opponent: string;
  season: string;
  date: string;
  location: string;
  competition?: string;
  primaryFilmAngles?: string[];
  targetTeam: string;
  targetUnit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  notes?: string;
  totalClips: number;
  mappedClips?: number;
  unmappedClips?: number;
  unmappedClipIds?: string[];
  totalSnaps: number;
  auditedSnaps?: number;
  validatedSnaps: number;
  reclassifiedSnaps?: number;
  limitedSnaps?: number;
  contestedSnaps?: number;
  excludedSnaps?: number;
  manualOverrideSnaps?: number;
  attentionSnaps?: number;
  pendingQCSnaps: number;
  failedSnaps?: number;
  inconsistentSnaps?: number;
  fullyVerified?: boolean;
  lastAuditVerifiedAt?: string;
  // Concurrency & Cascade Deletion (S3.2)
  recordVersion?: number;
  deletionStatus?: CascadeDeletionStatus;
  createdAt: string;
}

export type CascadeDeletionStatus =
  | 'ACTIVE'
  | 'DELETE_REQUESTED'
  | 'DELETING'
  | 'DELETE_PARTIAL'
  | 'DELETED';

export interface StorageDeletionCandidate {
  bucket: string;
  path: string;
  isGold: boolean;
  entityId: string;
  generation?: string;
}

export interface DeletionPlanRecord {
  planId: string;
  gameId: string;
  ownerId: string;
  status: CascadeDeletionStatus;
  targetEntities: {
    snapIds: string[];
    clipIds: string[];
    observationIds: string[];
    tacticalAnalysisIds: string[];
    qcReviewIds: string[];
    revisionIds: string[];
    trajectoryRefIds: string[];
  };
  deletedCounts: {
    snaps: number;
    clips: number;
    observations: number;
    tacticalAnalyses: number;
    qcReviews: number;
    revisions: number;
    trajectoryRefs: number;
  };
  failedEntities: Array<{
    entityType: string;
    entityId: string;
    error: string;
  }>;
  storageCleanupScheduled: boolean;
  targetStorageObjects?: StorageDeletionCandidate[];
  gcsCleanupSummary?: GcsCleanupSummary;
  schemaVersion: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface IdempotencyRecord {
  idempotencyKey: string;
  ownerId: string;
  operation: string;
  requestSha256: string;
  responsePayload: any;
  statusCode: number;
  createdAt: string;
  expiresAt: string;
}

export interface OpponentRecord {
  opponentId: string;
  ownerId?: string;
  teamId?: string;
  name: string;
  abbreviation: string;
  conference: string;
  season: string;
  notes: string;
  gamesCount: number;
  totalSnaps: number;
}

export interface EngineConfig {
  minComparableSample: number; // default 3
  strongTendencySample: number; // default 6
  candidateMinRate: number; // default 0.50
  strongMinRate: number; // default 0.65
  candidateMinLift: number; // default 1.20
  strongMinLift: number; // default 1.35
  topGamePlanPatterns: number; // default 15
  includeExploratoryMedium?: boolean; // default true
  geminiFastModel: string; // default gemini-2.5-flash
  geminiDeepModel: string; // default gemini-2.5-pro
  geminiVideoModel: string; // default gemini-2.5-flash
}

export type UploadStatus = 'PENDING' | 'UPLOADING' | 'UPLOADED' | 'FAILED';
export type VideoProcessingStatus =
  | 'PENDING'
  | 'PROBING'
  | 'PROCESSING_QUEUED'
  | 'PROCESSING_MEDIA'
  | 'MEDIA_READY'
  | 'MEDIA_READY_AWAITING_SNAPS'
  | 'AWAITING_SEGMENTATION'
  | 'MEDIA_PROCESSING_FAILED'
  | 'PROCESSING_REQUIRES_ASYNC_WORKER'
  | 'READY'
  | 'FAILED';
export type AnalysisStatus =
  | 'NOT_STARTED'
  | 'UPLOADED'
  | 'PROCESSING'
  | 'PROCESSING_QUEUED'
  | 'PROCESSING_MEDIA'
  | 'MEDIA_READY'
  | 'MEDIA_READY_AWAITING_SNAPS'
  | 'AWAITING_SEGMENTATION'
  | 'MEDIA_PROCESSING_FAILED'
  | 'PROCESSING_REQUIRES_ASYNC_WORKER'
  | 'AI_PENDING'
  | 'AI_PROCESSING'
  | 'AI_READY'
  | 'AI_FAILED'
  | 'READY'
  | 'COMPLETE'
  | 'FAILED';

export interface ClipRecord {
  filmIngestContext?: FilmIngestContext;
  clipId: string;
  gameId: string;
  ownerId: string;
  teamId?: string;
  opponentId?: string;
  filename: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
  durationSeconds?: number;
  fps?: number;
  width?: number;
  height?: number;
  videoCodec?: string;
  storageBucket: string;
  storageObjectPath: string;
  gcsUri: string;
  uploadStatus: UploadStatus;
  videoProcessingStatus?: VideoProcessingStatus;
  mediaProcessingStatus?: MediaProcessingStatus;
  analysisStatus: AnalysisStatus;
  errorMessage?: string;
  mediaError?: MediaErrorMetadata | null;
  resumableUploadUrl?: string;
  uploadedBytes?: number;
  createdAt: string;
  updatedAt: string;
}

// ---------------- S3.4 TEMPORAL LINEAGE & READ GATE CONTRACTS ----------------
export type {
  TemporalField,
  EvidenceDomain,
  TimestampWindow,
  TemporalSnap,
  TemporalArchive,
  TemporalInvalidationEvent,
  TemporalOutcome,
  TemporalIdempotencyRecord,
  TemporalTransaction,
  TemporalStore,
  TemporalChangeRequest
} from '../services/s3TemporalLineage';

export type {
  VersionedEvidence,
  EvidenceGateReason,
  EvidenceGateResult
} from '../services/s3EvidenceReadGate';

export type {
  GcsMetadata,
  PinnedGcsProvider,
  GcsVerifiedObject,
  ReferenceLease,
  ObjectReferenceLockStore,
  VerifyOptions,
  SafeDeleteOptions
} from '../services/s3GcsIntegrityGate';

