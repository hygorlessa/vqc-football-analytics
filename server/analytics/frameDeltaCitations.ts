import { CANONICAL_MILESTONE_OFFSETS_SECONDS, type FrameDeltaCitation } from '../types/football';

const CANONICAL_MILESTONES = new Set<number>(CANONICAL_MILESTONE_OFFSETS_SECONDS);

/** A model citation is usable only when it spans two ordered, canonical clip milestones. */
export function isValidFrameDeltaCitation(value: FrameDeltaCitation): boolean {
  return Number.isFinite(value.startFrameOffsetSeconds) &&
    Number.isFinite(value.endFrameOffsetSeconds) &&
    CANONICAL_MILESTONES.has(value.startFrameOffsetSeconds) &&
    CANONICAL_MILESTONES.has(value.endFrameOffsetSeconds) &&
    value.startFrameOffsetSeconds < value.endFrameOffsetSeconds &&
    value.observedEntity.trim().length > 0 &&
    value.kinematicObservation.trim().length > 0 &&
    value.evidenceStatus === 'PROVISIONAL_MODEL_CITED';
}

