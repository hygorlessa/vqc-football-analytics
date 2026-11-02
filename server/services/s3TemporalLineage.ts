/**
 * VQC-S3.4-TACTICAL-LINEAGE-01: independent, offline-safe domain core.
 * Integration note: implement TemporalStore with the actual FirestoreRepository;
 * this module does not open connections or mutate cloud resources.
 */
import { createHash } from 'crypto';

export type TemporalField = 'clipStartSeconds' | 'snapMomentSeconds' | 'clipEndSeconds';
export type EvidenceDomain =
  | 'FRAMES' | 'DETECTIONS' | 'TRACKING' | 'TRAJECTORIES'
  | 'FORMATION' | 'MOTION' | 'FRONT' | 'COVERAGE' | 'PRESSURE'
  | 'RUN_PASS' | 'TENDENCIES' | 'VULNERABILITIES' | 'GAME_PLAN' | 'EXPORTS';

export const TEMPORAL_DEPENDENCIES: readonly EvidenceDomain[] = [
  'FRAMES', 'DETECTIONS', 'TRACKING', 'TRAJECTORIES', 'FORMATION', 'MOTION',
  'FRONT', 'COVERAGE', 'PRESSURE', 'RUN_PASS', 'TENDENCIES',
  'VULNERABILITIES', 'GAME_PLAN', 'EXPORTS',
] as const;

export type TimestampWindow = Pick<TemporalSnap, TemporalField>;
export type UnknownRecord = Readonly<Record<string, unknown>>;

export interface TemporalSnap {
  snapId: string;
  gameId: string;
  ownerId: string | null;
  clipStartSeconds: number;
  snapMomentSeconds: number;
  clipEndSeconds: number;
  recordVersion: number;
  evidenceVersion: number;
  qcStatus: string;
  auditVerified: boolean;
  auditCompletionSource: string;
  aiAnalysisStatus: string;
  aiLineage: UnknownRecord | null;
  aiLineageHistory?: readonly UnknownRecord[];
  currentAnalysisRunId: string | null;
  classificationEvidence: UnknownRecord | null;
  visualEvidenceLineage: UnknownRecord | null;
  tacticalFields: Readonly<Record<string, unknown>>;
  /** Human revisions are not erased; their validity is evaluated per evidence version. */
  revisions: readonly UnknownRecord[];
  updatedAt: string;
}

export interface TemporalArchive {
  archiveId: string;
  snapId: string;
  gameId: string;
  ownerId: string;
  priorEvidenceVersion: number;
  reason: string;
  actorUid: string;
  supersededAt: string;
  previousWindow: TimestampWindow;
  previousAiLineage: UnknownRecord | null;
  previousClassificationEvidence: UnknownRecord | null;
  previousVisualEvidenceLineage: UnknownRecord | null;
  previousTacticalFields: Readonly<Record<string, unknown>>;
  previousAnalysisRunId: string | null;
  previousAuditVerified: boolean;
  previousQcStatus: string;
  /** Revisions remain in their original authoritative log, not duplicated or mutated here. */
  humanRevisionCount: number;
}

export interface TemporalInvalidationEvent {
  eventId: string;
  snapId: string;
  gameId: string;
  ownerId: string;
  fromEvidenceVersion: number;
  toEvidenceVersion: number;
  createdAt: string;
  status: 'PENDING';
  domains: readonly EvidenceDomain[];
  changedFields: readonly TemporalField[];
}

export interface TemporalOutcome {
  status: 'UPDATED' | 'UNCHANGED';
  snap: TemporalSnap;
  eventId: string | null;
  archiveId: string | null;
  replayed: boolean;
}

export interface TemporalIdempotencyRecord {
  id: string;
  actorUid: string;
  snapId: string;
  requestHash: string;
  outcome: TemporalOutcome;
}

/**
 * Concrete Firestore adapter must perform ALL reads before the first write,
 * and commit staged snap/archive/outbox/idempotency writes in one transaction.
 */
export interface TemporalTransaction {
  readSnap(snapId: string): Promise<TemporalSnap | null>;
  readIdempotency(id: string): Promise<TemporalIdempotencyRecord | null>;
  writeSnap(snap: TemporalSnap): void;
  createArchive(archive: TemporalArchive): void;
  createInvalidation(event: TemporalInvalidationEvent): void;
  createIdempotency(record: TemporalIdempotencyRecord): void;
}
export interface TemporalStore {
  runTransaction<T>(callback: (tx: TemporalTransaction) => Promise<T>): Promise<T>;
}

export class S3TemporalError extends Error {
  readonly code:
    | 'INVALID_WINDOW' | 'INVALID_ARGUMENT' | 'UNAUTHORIZED' | 'NOT_FOUND'
    | 'VERSION_REQUIRED' | 'CONCURRENCY_CONFLICT' | 'IDEMPOTENCY_CONFLICT'
  ;
  constructor(code: S3TemporalError['code'], message: string) {
    super(message); this.code = code; this.name = 'S3TemporalError';
  }
}

export interface TemporalChangeRequest {
  actorUid: string;
  snapId: string;
  expectedRecordVersion: number;
  idempotencyKey: string;
  reason: string;
  updates: Partial<TimestampWindow>;
}

function sortedRequestHash(req: TemporalChangeRequest): string {
  const { clipStartSeconds, snapMomentSeconds, clipEndSeconds } = req.updates;
  return createHash('sha256').update(JSON.stringify([
    req.actorUid, req.snapId, req.expectedRecordVersion,
    clipStartSeconds ?? null, snapMomentSeconds ?? null, clipEndSeconds ?? null,
    req.reason,
  ])).digest('hex');
}

function deterministicId(prefix: string, ...parts: string[]): string {
  const hash = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  return `${prefix}_${hash}`;
}

export function validateWindow(window: TimestampWindow): void {
  const values = [window.clipStartSeconds, window.snapMomentSeconds, window.clipEndSeconds];
  if (values.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0)
      || values[0]! > values[1]! || values[1]! > values[2]!) {
    throw new S3TemporalError('INVALID_WINDOW', 'Temporal window must be finite, non-negative and ordered');
  }
}

function checkedRequest(request: TemporalChangeRequest): void {
  if (!request.actorUid || !request.snapId || typeof request.reason !== 'string'
      || request.reason.trim().length < 3 || request.reason.length > 1000
      || !/^[A-Za-z0-9_-]{8,128}$/.test(request.idempotencyKey)) {
    throw new S3TemporalError('INVALID_ARGUMENT', 'Actor, snap, reason and idempotency key are required');
  }
  if (!Number.isSafeInteger(request.expectedRecordVersion) || request.expectedRecordVersion < 1) {
    throw new S3TemporalError('VERSION_REQUIRED', 'A valid expectedRecordVersion is mandatory for temporal edits');
  }
  if (!request.updates || Object.keys(request.updates).length === 0) {
    throw new S3TemporalError('INVALID_ARGUMENT', 'At least one temporal field must be specified');
  }
  if (Object.keys(request.updates).some(k => ![
    'clipStartSeconds', 'snapMomentSeconds', 'clipEndSeconds',
  ].includes(k))) {
    throw new S3TemporalError('INVALID_ARGUMENT', 'Only temporal fields may be updated');
  }
}

/** No I/O except the supplied transactional boundary. Clock injected for repeatable tests. */
export async function changeSnapTemporalWindow(
  store: TemporalStore,
  request: TemporalChangeRequest,
  now: () => string = () => new Date().toISOString(),
): Promise<TemporalOutcome> {
  checkedRequest(request);
  const id = deterministicId('TEMP_IDEMP', request.actorUid, request.snapId, request.idempotencyKey);
  const requestHash = sortedRequestHash(request);
  return store.runTransaction(async tx => {
    // Reads must precede EVERY write, even on retries.
    const snap = await tx.readSnap(request.snapId);
    const prior = await tx.readIdempotency(id);
    if (!snap || snap.ownerId !== request.actorUid) {
      throw new S3TemporalError('NOT_FOUND', 'Snap unavailable');
    }
    if (prior) {
      if (prior.actorUid !== request.actorUid || prior.snapId !== request.snapId
          || prior.requestHash !== requestHash) {
        throw new S3TemporalError('IDEMPOTENCY_CONFLICT', 'Idempotency key reused with different request');
      }
      return { ...structuredClone(prior.outcome), replayed: true };
    }
    if (snap.recordVersion !== request.expectedRecordVersion) {
      throw new S3TemporalError('CONCURRENCY_CONFLICT', 'The snap has changed since this version was read');
    }
    const nextWindow: TimestampWindow = {
      clipStartSeconds: request.updates.clipStartSeconds ?? snap.clipStartSeconds,
      snapMomentSeconds: request.updates.snapMomentSeconds ?? snap.snapMomentSeconds,
      clipEndSeconds: request.updates.clipEndSeconds ?? snap.clipEndSeconds,
    };
    validateWindow(nextWindow);
    const changedFields = (Object.keys(nextWindow) as TemporalField[]).filter(
      f => nextWindow[f] !== snap[f],
    );
    if (changedFields.length === 0) {
      const outcome: TemporalOutcome = {
        status: 'UNCHANGED', snap: structuredClone(snap), archiveId: null, eventId: null, replayed: false,
      };
      tx.createIdempotency({ id, actorUid: request.actorUid, snapId: snap.snapId, requestHash, outcome });
      return outcome;
    }
    if (!Number.isSafeInteger(snap.evidenceVersion) || snap.evidenceVersion < 1
      || !Number.isSafeInteger(snap.recordVersion) || snap.recordVersion < 1) {
      throw new S3TemporalError('INVALID_ARGUMENT', 'Corrupt recordVersion or evidenceVersion');
    }
    const stamp = now();
    const archiveId = deterministicId('TEMP_HISTORY', request.actorUid, snap.snapId, String(snap.evidenceVersion + 1));
    const eventId = deterministicId('TEMP_EVENT', request.actorUid, snap.snapId, String(snap.evidenceVersion + 1));
    const archive: TemporalArchive = {
      archiveId, snapId: snap.snapId, gameId: snap.gameId, ownerId: request.actorUid,
      priorEvidenceVersion: snap.evidenceVersion, reason: request.reason.trim(),
      actorUid: request.actorUid, supersededAt: stamp,
      previousWindow: {
        clipStartSeconds: snap.clipStartSeconds,
        snapMomentSeconds: snap.snapMomentSeconds,
        clipEndSeconds: snap.clipEndSeconds,
      },
      previousAiLineage: structuredClone(snap.aiLineage),
      previousClassificationEvidence: structuredClone(snap.classificationEvidence),
      previousVisualEvidenceLineage: structuredClone(snap.visualEvidenceLineage),
      previousTacticalFields: structuredClone(snap.tacticalFields),
      previousAnalysisRunId: snap.currentAnalysisRunId,
      previousAuditVerified: snap.auditVerified,
      previousQcStatus: snap.qcStatus,
      humanRevisionCount: snap.revisions.length,
    };
    // Keep original human revision log and old lineage immutable in archive.
    // Current derived classifications are unsafe after ANY temporal evidence change.
    const nextSnap: TemporalSnap = {
      ...structuredClone(snap), ...nextWindow,
      recordVersion: snap.recordVersion + 1,
      evidenceVersion: snap.evidenceVersion + 1,
      aiLineage: null,
      currentAnalysisRunId: null,
      classificationEvidence: null,
      visualEvidenceLineage: null,
      tacticalFields: Object.fromEntries(Object.keys(snap.tacticalFields).map(k => [k, 'UNKNOWN'])),
      qcStatus: 'REVIEW_REQUIRED',
      aiAnalysisStatus: 'AI_PENDING',
      auditVerified: false,
      auditCompletionSource: 'INCOMPLETE',
      updatedAt: stamp,
    };
    const event: TemporalInvalidationEvent = {
      eventId, snapId: snap.snapId, gameId: snap.gameId,
      ownerId: request.actorUid,
      fromEvidenceVersion: snap.evidenceVersion,
      toEvidenceVersion: nextSnap.evidenceVersion,
      createdAt: stamp, status: 'PENDING',
      domains: [...TEMPORAL_DEPENDENCIES], changedFields,
    };
    const outcome: TemporalOutcome = {
      status: 'UPDATED', snap: nextSnap, eventId, archiveId, replayed: false,
    };
    // Adapter stages writes and commits all-or-nothing.
    tx.writeSnap(nextSnap);
    tx.createArchive(archive);
    tx.createInvalidation(event);
    tx.createIdempotency({ id, actorUid: request.actorUid, snapId: snap.snapId, requestHash, outcome });
    return outcome;
  });
}
