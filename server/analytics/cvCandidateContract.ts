/**
 * Read-only contract for computer-vision CANDIDATES that the Coach Copilot may cite.
 *
 * Candidates come from OFFLINE lab tooling (line-of-scrimmage lines, field calibration, snap onsets, merged track groups).
 * They are hypotheses with provenance, never tactical facts: this validator is pure, fails closed, persists nothing and never
 * upgrades a candidate. Callers must keep the submitted record and surface the issues for review.
 *
 * Invariants (see docs/VQC_CV_CANDIDATE_CONTRACT.md):
 * - provenance is mandatory (snapId, evidenceVersion, analysisRunId, SHA-256 of the source video, tool and version);
 * - a model score is `modelConfidence`, never tactical confidence;
 * - `confirmedIdentity` is always false: boxes are not athletes and merged tracklets are not recognised players;
 * - `canUseInTacticalAnalysis` may be true only after an explicit human review with a reviewer and a timestamp;
 * - formation, motion, coverage and play-type labels are not part of a CV candidate;
 * - seek-request timestamps are not verified PTS.
 */
export type CvCandidateKind = 'LOS_LINE' | 'SNAP_ONSET' | 'FIELD_CALIBRATION' | 'MERGED_TRACK_GROUP' | 'TEAM_SPLIT';
export type CvCandidateStatus = 'CANDIDATE' | 'UNKNOWN' | 'ABSTAINED' | 'INSUFFICIENT';
export type CvReviewStatus = 'UNREVIEWED' | 'HUMAN_CONFIRMED' | 'HUMAN_REJECTED';
export type CvValidationLevel = 'SYNTHETIC' | 'DEVELOPMENT_PILOT' | 'COACH_VALIDATED' | 'REAL_VIDEO_HOMOLOGATED';
export type CvTimestampSemantics = 'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS' | 'VERIFIED_PTS';

export interface CvCandidateRecord {
  contract: string;
  kind: CvCandidateKind;
  status: CvCandidateStatus;
  snapId: string;
  evidenceVersion: number;
  analysisRunId: string;
  source: { tool: string; version: string; sourceVideoSha256: string; preregistrationSha256?: string };
  frameIndex: number | null;
  timestampSemantics: CvTimestampSemantics;
  modelConfidence: number | null;
  validation: { level: CvValidationLevel; basis: string };
  reviewStatus: CvReviewStatus;
  reviewerId?: string;
  reviewedAtUtc?: string;
  canUseInTacticalAnalysis: boolean;
  confirmedIdentity: boolean;
  persist: boolean;
  calibration?: { status: 'valid' | 'unvalidated' | 'invalid' | 'partial'; reprojectionErrorYd?: number | null; heldOutErrorYd?: number | null };
  payload: Record<string, unknown>;
}

export type CvCandidateIssueCode =
  | 'MISSING_PROVENANCE'
  | 'INVALID_SOURCE_HASH'
  | 'INVALID_KIND_OR_STATUS'
  | 'CONFIRMED_IDENTITY_FORBIDDEN'
  | 'PERSIST_FORBIDDEN'
  | 'TACTICAL_USE_WITHOUT_HUMAN_REVIEW'
  | 'REVIEW_WITHOUT_REVIEWER'
  | 'FORBIDDEN_TACTICAL_LABEL'
  | 'FORBIDDEN_IDENTITY_FIELD'
  | 'UNVERIFIED_PTS_CLAIMED_AS_VERIFIED'
  | 'CALIBRATION_REQUIRED'
  | 'INVALID_CONFIDENCE'
  | 'OVERSTATED_VALIDATION'
  | 'MISSING_ABSTENTION_POLICY';

export interface CvCandidateIssue {
  code: CvCandidateIssueCode;
  field: string;
  message: string;
}

const KINDS: CvCandidateKind[] = ['LOS_LINE', 'SNAP_ONSET', 'FIELD_CALIBRATION', 'MERGED_TRACK_GROUP', 'TEAM_SPLIT'];
const STATUSES: CvCandidateStatus[] = ['CANDIDATE', 'UNKNOWN', 'ABSTAINED', 'INSUFFICIENT'];
const FORBIDDEN_TACTICAL_KEYS = ['formation', 'motion', 'shift', 'coverage', 'playType', 'runConcept', 'passConcept', 'front', 'blitz'];
const FORBIDDEN_IDENTITY_KEYS = ['athleteName', 'playerName', 'playerId', 'athleteId', 'jersey', 'jerseyNumber', 'rosterId'];
const SHA256 = /^[0-9a-f]{64}$/;
const GEOMETRY_KINDS: CvCandidateKind[] = ['LOS_LINE', 'SNAP_ONSET', 'MERGED_TRACK_GROUP'];

function collectKeys(value: unknown, depth = 0, out: string[] = []): string[] {
  if (depth > 6 || value === null || typeof value !== 'object') return out;
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, depth + 1, out);
    return out;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out.push(k);
    collectKeys(v, depth + 1, out);
  }
  return out;
}

export function validateCvCandidate(record: CvCandidateRecord): CvCandidateIssue[] {
  const issues: CvCandidateIssue[] = [];
  const add = (code: CvCandidateIssueCode, field: string, message: string) => issues.push({ code, field, message });

  if (!KINDS.includes(record.kind) || !STATUSES.includes(record.status)) {
    add('INVALID_KIND_OR_STATUS', 'kind', `Unsupported kind/status: ${String(record.kind)}/${String(record.status)}`);
    return issues;
  }
  if (!record.snapId || !record.analysisRunId || !Number.isInteger(record.evidenceVersion) || record.evidenceVersion < 1 ||
      !record.source?.tool || !record.source?.version) {
    add('MISSING_PROVENANCE', 'snapId', 'snapId, evidenceVersion, analysisRunId and source tool/version are mandatory.');
  }
  if (!SHA256.test(record.source?.sourceVideoSha256 ?? '')) {
    add('INVALID_SOURCE_HASH', 'source.sourceVideoSha256', 'sourceVideoSha256 must be a lowercase SHA-256 hex digest.');
  }
  if (record.confirmedIdentity !== false) {
    add('CONFIRMED_IDENTITY_FORBIDDEN', 'confirmedIdentity', 'A CV candidate never confirms an athlete identity.');
  }
  if (record.persist !== false) {
    add('PERSIST_FORBIDDEN', 'persist', 'CV candidates are read-only inputs: they must not be persisted into SnapMaster, Film Tagger, Tendency or Game Plan.');
  }
  if (record.canUseInTacticalAnalysis === true && record.reviewStatus !== 'HUMAN_CONFIRMED') {
    add('TACTICAL_USE_WITHOUT_HUMAN_REVIEW', 'canUseInTacticalAnalysis', 'Tactical use requires reviewStatus HUMAN_CONFIRMED.');
  }
  if (record.reviewStatus !== 'UNREVIEWED' && (!record.reviewerId || !record.reviewedAtUtc)) {
    add('REVIEW_WITHOUT_REVIEWER', 'reviewerId', 'A reviewed candidate needs reviewerId and reviewedAtUtc.');
  }
  if (record.modelConfidence !== null && !(Number.isFinite(record.modelConfidence) && record.modelConfidence >= 0 && record.modelConfidence <= 1)) {
    add('INVALID_CONFIDENCE', 'modelConfidence', 'modelConfidence must be null or within [0, 1]; it is not tactical confidence.');
  }
  if (record.validation?.level === 'REAL_VIDEO_HOMOLOGATED' && record.reviewStatus !== 'HUMAN_CONFIRMED') {
    add('OVERSTATED_VALIDATION', 'validation.level', 'REAL_VIDEO_HOMOLOGATED cannot be claimed without human confirmation.');
  }
  if (record.timestampSemantics === 'VERIFIED_PTS' && record.payload && (record.payload as Record<string, unknown>).ptsSource === 'FFMPEG_SEEK_REQUEST') {
    add('UNVERIFIED_PTS_CLAIMED_AS_VERIFIED', 'timestampSemantics', 'A seek request is not a verified PTS.');
  }
  const keys = collectKeys(record.payload);
  const tactical = keys.find((k) => FORBIDDEN_TACTICAL_KEYS.includes(k));
  if (tactical) add('FORBIDDEN_TACTICAL_LABEL', `payload.${tactical}`, 'CV candidates do not carry formation, motion, coverage or play-type labels.');
  const identity = keys.find((k) => FORBIDDEN_IDENTITY_KEYS.includes(k));
  if (identity) add('FORBIDDEN_IDENTITY_FIELD', `payload.${identity}`, 'CV candidates do not carry names, roster ids or jersey numbers.');
  if (record.status === 'CANDIDATE' && GEOMETRY_KINDS.includes(record.kind) && record.calibration?.status !== 'valid') {
    add('CALIBRATION_REQUIRED', 'calibration.status', 'Field-space geometry may be offered as a CANDIDATE only with a valid calibration; otherwise use UNKNOWN or INSUFFICIENT.');
  }
  if (record.kind === 'MERGED_TRACK_GROUP' && record.status === 'CANDIDATE') {
    const p = record.payload as { abstentionPolicy?: unknown; gateParameters?: unknown };
    if (!p?.abstentionPolicy || !p?.gateParameters) {
      add('MISSING_ABSTENTION_POLICY', 'payload.abstentionPolicy', 'Merged track groups must declare their abstention policy and gate parameters.');
    }
  }
  return issues;
}

export interface CvCandidateDigest {
  accepted: CvCandidateRecord[];
  rejected: { snapId: string; kind: string; issues: CvCandidateIssue[] }[];
  lines: string[];
}

/**
 * Keeps only valid candidates that belong to eligible snaps and renders one cautious line per candidate for the Copilot.
 * Never invents content: with no valid candidate the digest is empty and the Copilot must say so.
 */
export function digestCvCandidates(records: CvCandidateRecord[], eligibleSnapIds: Set<string>): CvCandidateDigest {
  const accepted: CvCandidateRecord[] = [];
  const rejected: CvCandidateDigest['rejected'] = [];
  for (const r of records) {
    const issues = validateCvCandidate(r);
    if (issues.length > 0 || !eligibleSnapIds.has(r.snapId)) {
      rejected.push({ snapId: r.snapId, kind: String(r.kind), issues });
      continue;
    }
    accepted.push(r);
  }
  const lines = accepted.map((r) => {
    const review = r.reviewStatus === 'HUMAN_CONFIRMED' ? 'confirmado por humano' : r.reviewStatus === 'HUMAN_REJECTED' ? 'rejeitado por humano' : 'NÃO confirmado';
    return `[CV ${r.kind}] ${r.status} — ${review}; validação: ${r.validation.level} (${r.validation.basis}); ferramenta ${r.source.tool} ${r.source.version}; snap ${r.snapId}.`;
  });
  return { accepted, rejected, lines };
}
