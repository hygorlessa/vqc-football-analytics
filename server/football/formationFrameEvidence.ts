import type {ExtractedFrameRecord, FormationGeometry} from '../types/football';
import type {OffenseCensus} from './playerCensus';

const ELIGIBLE_ROLES = new Set(['RB', 'TE', 'WR']);

function isPreOrAtSnapAnchor(
  frame: Pick<ExtractedFrameRecord, 'index' | 'phase' | 'timestampSeconds'> | undefined,
  snapMomentSeconds: number
): boolean {
  return Boolean(
    frame &&
    (frame.phase === 'PRE-SNAP' || frame.phase === 'SNAP') &&
    Number.isFinite(frame.timestampSeconds) &&
    frame.timestampSeconds <= snapMomentSeconds
  );
}

/** An at-snap census needs a cited frame from at or before the confirmed snap.
 * Agreement between agents cannot turn a post-snap-only citation into evidence.
 * When a per-player offense census is supplied, every eligible player that
 * determines the count must itself be anchored at or before confirmed T=0 —
 * a QB/OL or single player at SNAP cannot validate post-snap eligibles.
 * Contextual later frames may still be cited on legacy/non-census geometries
 * alongside a valid pre-snap/snap anchor.
 */
export function gateFormationFrameEvidence(
  geometry: FormationGeometry,
  frames: readonly Pick<ExtractedFrameRecord, 'index' | 'phase' | 'timestampSeconds'>[],
  snapMomentSeconds: number,
  census?: Pick<OffenseCensus, 'players'> | null
): FormationGeometry {
  if (!Number.isFinite(snapMomentSeconds)) {
    return {...geometry, confidence:'UNKNOWN', evidenceFrameIndices:[], notes:[...geometry.notes,
      'FORMATION_FRAME_EVIDENCE_INSUFFICIENT: no traceable PRE-SNAP/SNAP frame at or before confirmed T=0; post-snap agreement cannot validate this formation.']};
  }
  const cited = geometry.evidenceFrameIndices.map(index => frames.find(frame => frame.index === index));
  const anchored = cited.length > 0 && cited.every(Boolean) && cited.some(frame => isPreOrAtSnapAnchor(frame, snapMomentSeconds));
  if (!anchored) {
    return {...geometry, confidence:'UNKNOWN', evidenceFrameIndices:[], notes:[...geometry.notes,
      'FORMATION_FRAME_EVIDENCE_INSUFFICIENT: no traceable PRE-SNAP/SNAP frame at or before confirmed T=0; post-snap agreement cannot validate this formation.']};
  }
  if (census) {
    const eligibles = census.players.filter(p => ELIGIBLE_ROLES.has(p.role));
    const allEligiblesAnchored = eligibles.length > 0 && eligibles.every(p =>
      isPreOrAtSnapAnchor(frames.find(frame => frame.index === p.frameIndex), snapMomentSeconds)
    );
    if (!allEligiblesAnchored) {
      return {...geometry, confidence:'UNKNOWN', evidenceFrameIndices:[], notes:[...geometry.notes,
        'FORMATION_FRAME_EVIDENCE_INSUFFICIENT: eligible players in the offense census cite post-snap or untraceable frames after confirmed T=0; an anchor on another player cannot validate this formation.']};
    }
  }
  return geometry;
}
