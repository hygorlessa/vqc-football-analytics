/**
 * VQC 7.3.0: deterministic, READ-ONLY multimodal evidence adjudication.
 * This does not infer tactics from images; it verifies that tactical interpretations
 * cite current-run observations and actual frames at the appropriate phase.
 */
import type {
  ExtractedFrameRecord, FormationGeometry, QCReview, RawObservation,
  SnapMaster, TacticalAnalysis
} from '../types/football';

type Phase = 'PRE_SNAP' | 'AT_SNAP' | 'POST_SNAP';
type Status = 'READY_FOR_COACH_REVIEW' | 'CONTESTED' | 'LIMITED' | 'INSUFFICIENT_MEDIA';
export interface EvidenceFinding {
  id: string;
  kind: 'OBSERVATION' | 'TACTICAL_ANALYSIS';
  verdict: 'SUPPORTED' | 'REVIEW' | 'REJECTED';
  frameIndices: number[];
  observationIds: string[];
  reasons: string[];
  lineage: 'CURRENT_RUN' | 'HISTORICAL_OR_OTHER';
}

function phaseOf(frame: ExtractedFrameRecord): Phase {
  if (frame.phase === 'PRE-SNAP') return 'PRE_SNAP';
  if (frame.phase === 'SNAP') return 'AT_SNAP';
  return 'POST_SNAP';
}
function expectedPhase(phase: RawObservation['phase']): Phase | null {
  if (phase === 'PRE-SNAP') return 'PRE_SNAP';
  if (phase === 'SNAP' || phase === 'SNAP / INITIAL KEYS') return 'AT_SNAP';
  if (phase === 'UNKNOWN') return null;
  return 'POST_SNAP';
}
function geometryDistribution(g?: FormationGeometry): string | null {
  const d = g?.atSnapDistribution;
  return d && d !== 'UNKNOWN' ? d : null;
}
function confidenceOK(confidence: string): boolean {
  return ['CONFIRMED', 'HIGH', 'MEDIUM'].includes(confidence);
}

export function buildMultimodalReview(snap: SnapMaster, observations: RawObservation[], analyses: TacticalAnalysis[], qcReviews: QCReview[]) {
  const evidenceVersion = snap.evidenceVersion ?? 1;
  const runId = snap.currentAnalysisRunId ?? null;
  const errors: string[] = [];
  const warnings: string[] = [];
  const frames = new Map<number, ExtractedFrameRecord>();
  const phases = new Set<Phase>();
  for (const frame of snap.extractedFrames || []) {
    if (!Number.isInteger(frame.index) || frame.index < 0 || frames.has(frame.index) ||
      !Number.isFinite(frame.timestampSeconds) || frame.timestampSeconds < 0 ||
      frame.evidenceVersion !== evidenceVersion || !frame.storageObjectPath || !frame.storageBucket) {
      errors.push(`Invalid, duplicate or stale frame index ${frame.index}`);
      continue;
    }
    frames.set(frame.index, frame);
    phases.add(phaseOf(frame));
  }
  if (snap.frameExtractionStatus !== 'COMPLETED' || snap.mediaProcessingStatus !== 'MEDIA_READY') errors.push('Media extraction is not verified ready');
  if (snap.segmentationStatus !== 'COACH_CONFIRMED') warnings.push('Snap moment is not coach-confirmed');
  if (!phases.has('PRE_SNAP')) warnings.push('Missing pre-snap frame');
  if (!phases.has('AT_SNAP')) warnings.push('Missing snap frame');
  if (!phases.has('POST_SNAP')) warnings.push('Missing post-snap frame');
  if (!runId) warnings.push('No current AI analysis run');

  const findings: EvidenceFinding[] = [];
  const accepted = new Map<string, EvidenceFinding>();
  const seenObservationIds = new Set<string>();
  for (const o of observations) {
    const reasons: string[] = [];
    if (!o.observationId || seenObservationIds.has(o.observationId)) reasons.push('Missing or duplicate observation ID');
    seenObservationIds.add(o.observationId);
    if (!['AI_FILM_TAGGER','AI_FORMATION_VERIFIER'].includes(o.source || '')) reasons.push('Observation is not an independent visual AI artifact');
    if (o.snapId !== snap.snapId || (o.ownerId && o.ownerId !== snap.ownerId) || (o.gameId && o.gameId !== snap.gameId)) reasons.push('Cross-snap/owner/game evidence');
    if (o.evidenceVersion !== evidenceVersion) reasons.push('Stale evidence version');
    if (!runId || o.analysisRunId !== runId || o.source === 'LEGACY') reasons.push('Not an observation from the current AI run');
    if (!o.evidenceFrameIndices?.length) reasons.push('No frame citations');
    const refs = [...new Set(o.evidenceFrameIndices || [])];
    if (refs.some((i) => !Number.isInteger(i) || !frames.has(i))) reasons.push('Frame citation absent from current media');
    const p = expectedPhase(o.phase);
    if (p && refs.length && refs.every((i) => !frames.has(i) || phaseOf(frames.get(i)!) !== p)) reasons.push(`No frame supporting ${p} phase`);
    if (o.confidence === 'UNKNOWN') reasons.push('Unknown confidence');
    const verdict: EvidenceFinding['verdict'] = reasons.length ? 'REJECTED' : confidenceOK(o.confidence) ? 'SUPPORTED' : 'REVIEW';
    const lineage = Boolean(runId) && o.analysisRunId === runId && o.evidenceVersion === evidenceVersion &&
      o.snapId === snap.snapId && (!o.ownerId || o.ownerId === snap.ownerId) && (!o.gameId || o.gameId === snap.gameId)
      ? 'CURRENT_RUN' as const : 'HISTORICAL_OR_OTHER' as const;
    const finding: EvidenceFinding = { id: o.observationId, kind: 'OBSERVATION', verdict, frameIndices: refs, observationIds: [], reasons, lineage };
    findings.push(finding);
    if (verdict === 'SUPPORTED' && o.observationId && !accepted.has(o.observationId)) accepted.set(o.observationId, finding);
  }
  const currentAnalyses = analyses.filter((t) => t.snapId === snap.snapId && (!t.ownerId || t.ownerId === snap.ownerId) &&
    (!t.gameId || t.gameId === snap.gameId) && t.evidenceVersion === evidenceVersion && Boolean(runId) && t.analysisRunId === runId);
  for (const t of analyses) {
    const reasons: string[] = [];
    if (!currentAnalyses.includes(t) || t.source !== 'AI_TACTICAL_ANALYST') reasons.push('Stale, non-AI or cross-scope tactical analysis');
    if (!t.supportingObservationIds?.length) reasons.push('No observation citations');
    if (t.supportingObservationIds?.some((id) => !accepted.has(id))) reasons.push('Observation ID is not supported by current visual evidence');
    if (!t.primaryHypothesis?.trim() || t.primaryConfidence === 'UNKNOWN') reasons.push('Unspecified or unknown hypothesis');
    const refs = [...new Set((t.supportingObservationIds || []).flatMap((id) => accepted.get(id)?.frameIndices || []))];
    const verdict: EvidenceFinding['verdict'] = reasons.length ? 'REJECTED' : confidenceOK(t.primaryConfidence) ? 'SUPPORTED' : 'REVIEW';
    findings.push({ id: t.analysisId, kind: 'TACTICAL_ANALYSIS', verdict, frameIndices: refs, observationIds: t.supportingObservationIds || [], reasons,
      lineage: currentAnalyses.includes(t) ? 'CURRENT_RUN' : 'HISTORICAL_OR_OTHER' });
  }
  const qcs = qcReviews.filter((q) => q.snapId === snap.snapId && (!q.ownerId || q.ownerId === snap.ownerId) &&
    (!q.gameId || q.gameId === snap.gameId) && q.evidenceVersion === evidenceVersion && Boolean(runId) && q.analysisRunId === runId);
  const qc = qcs.at(-1);
  if (!qc) warnings.push('Current-run QC review is missing');
  else if (qc.source !== 'AI_QC_VALIDATOR' || qc.recommendedAction !== 'VALIDATE') warnings.push('QC did not independently recommend validation');
  if (qc?.evidenceConflict || qc?.classificationConflict || qc?.formationConflict || qc?.confidenceInflation || qc?.cameraLimitation) warnings.push('QC flagged a conflict, limitation or confidence inflation');
  const atSnap = geometryDistribution(snap.formationGeometry);
  const verified = geometryDistribution(snap.formationVerification?.geometry);
  const recount = geometryDistribution(qc?.formationRecount);
  const conflict = Boolean((atSnap && verified && atSnap !== verified) || (atSnap && recount && atSnap !== recount) ||
    (verified && recount && verified !== recount) || qc?.evidenceConflict || qc?.classificationConflict || qc?.formationConflict);
  if (conflict) warnings.push('Independent at-snap formation evidence conflicts');
  const supportedObservations = findings.filter((f) => f.kind === 'OBSERVATION' && f.verdict === 'SUPPORTED').length;
  const supportedAnalyses = findings.filter((f) => f.kind === 'TACTICAL_ANALYSIS' && f.verdict === 'SUPPORTED').length;
  const enoughMedia = frames.size > 0 && phases.size === 3 && errors.length === 0;
  const status: Status = !enoughMedia ? 'INSUFFICIENT_MEDIA' : conflict ? 'CONTESTED' :
    supportedObservations && supportedAnalyses && qc?.source === 'AI_QC_VALIDATOR' && qc.recommendedAction === 'VALIDATE' && snap.segmentationStatus === 'COACH_CONFIRMED' &&
    !warnings.length && snap.auditVerified === true ? 'READY_FOR_COACH_REVIEW' : 'LIMITED';
  return {
    version: '7.3.0', snapId: snap.snapId, gameId: snap.gameId, evidenceVersion, analysisRunId: runId,
    status, frameTimeline: [...frames.values()].sort((a,b) => a.timestampSeconds - b.timestampSeconds).map((f) =>
      ({ index:f.index, timestampSeconds:f.timestampSeconds, relativeToSnapSeconds:Number((f.timestampSeconds - snap.snapMomentSeconds).toFixed(3)), phase:phaseOf(f) })),
    phaseCoverage: { preSnap:phases.has('PRE_SNAP'), atSnap:phases.has('AT_SNAP'), postSnap:phases.has('POST_SNAP') },
    formationAgreement: { tagger:atSnap || 'UNKNOWN', verifier:verified || 'UNKNOWN', qcRecount:recount || 'UNKNOWN', contested:conflict },
    supportedObservations, supportedAnalyses, rejectedFindings:findings.filter((f) => f.verdict === 'REJECTED').length,
    findings, errors, warnings, provenance:'CURRENT_VQC_MEDIA_ONLY',
    note:'No tactical interpretation is invented by this validator; READY_FOR_COACH_REVIEW is not proof of tactical correctness.'
  };
}
