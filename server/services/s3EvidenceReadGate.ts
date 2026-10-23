/** Mandatory pre-filter for Tendency/Vulnerability/GamePlan/Excel input arrays.
 * IMPORTANT: this is an integration boundary, not a modification to those engines.
 */
import type { TemporalSnap } from './s3TemporalLineage';

export interface VersionedEvidence {
  snapId: string;
  ownerId: string;
  evidenceVersion: number | null | undefined;
  qcStatus?: string;
  freshness?: 'ACTIVE' | 'STALE' | 'ARCHIVED' | 'PENDING';
  split?: 'DEVELOPMENT' | 'VALIDATION' | 'HOLDOUT' | 'GOLD';
  humanCertified?: boolean;
}

export type EvidenceGateReason =
  | 'NO_SNAP' | 'OWNER_MISMATCH' | 'STALE_VERSION' | 'NOT_ACTIVE'
  | 'HOLDOUT_ISOLATED' | 'GOLD_REVALIDATION_REQUIRED' | 'UNVERIFIED';

export interface EvidenceGateResult {
  eligible: boolean;
  reason: EvidenceGateReason | 'ELIGIBLE';
}

export function evaluateEvidenceForCurrentAnalysis(
  evidence: VersionedEvidence,
  snap: Pick<TemporalSnap, 'snapId' | 'ownerId' | 'evidenceVersion' | 'auditVerified' | 'qcStatus'> | undefined,
): EvidenceGateResult {
  if (!snap || !snap.ownerId) return { eligible: false, reason: 'NO_SNAP' };
  if (evidence.ownerId !== snap.ownerId || evidence.snapId !== snap.snapId) {
    return { eligible: false, reason: 'OWNER_MISMATCH' };
  }
  if (evidence.split === 'HOLDOUT') return { eligible: false, reason: 'HOLDOUT_ISOLATED' };
  if (evidence.evidenceVersion !== snap.evidenceVersion) {
    return { eligible: false, reason: 'STALE_VERSION' };
  }
  if (evidence.freshness && evidence.freshness !== 'ACTIVE') {
    return { eligible: false, reason: 'NOT_ACTIVE' };
  }
  if (evidence.split === 'GOLD' && evidence.humanCertified !== true) {
    return { eligible: false, reason: 'GOLD_REVALIDATION_REQUIRED' };
  }
  if (!snap.auditVerified || !['VALIDATED', 'RECLASSIFIED'].includes(snap.qcStatus)) {
    return { eligible: false, reason: 'UNVERIFIED' };
  }
  return { eligible: true, reason: 'ELIGIBLE' };
}

/**
 * CALL BEFORE aggregating tendencies, calculating VPS, making game plans, or exporting XLSX.
 * Do not rely solely on asynchronous cache invalidation: this version check is synchronous.
 */
export function filterCurrentVerifiedEvidence<T extends VersionedEvidence>(
  items: readonly T[],
  snapshots: ReadonlyMap<string, TemporalSnap | { snapId: string; ownerId?: string; evidenceVersion?: number; auditVerified?: boolean; qcStatus: string }>,
): T[] {
  return items.filter(item => {
    const rawSnap = snapshots.get(item.snapId);
    if (!rawSnap) return false;
    const snap: Pick<TemporalSnap, 'snapId' | 'ownerId' | 'evidenceVersion' | 'auditVerified' | 'qcStatus'> = {
      snapId: rawSnap.snapId,
      ownerId: rawSnap.ownerId || null,
      evidenceVersion: rawSnap.evidenceVersion ?? 1,
      auditVerified: Boolean(rawSnap.auditVerified),
      qcStatus: rawSnap.qcStatus
    };
    return evaluateEvidenceForCurrentAnalysis(item, snap).eligible;
  });
}

export function filterCurrentVerifiedSnaps<T extends { ownerId?: string | null; auditVerified?: boolean; qcStatus: string; evidenceVersion?: number }>(
  snaps: readonly T[],
): T[] {
  return snaps.filter(s => Boolean(s.ownerId) && s.auditVerified === true &&
    ['VALIDATED', 'RECLASSIFIED'].includes(s.qcStatus) &&
    Number.isSafeInteger(s.evidenceVersion) && (s.evidenceVersion ?? 0) >= 1);
}
