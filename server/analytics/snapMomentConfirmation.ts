import type { SnapMaster } from '../types/football';

export type RecordedSnapMomentDecision =
  | { ok: true; alreadyConfirmed: boolean; framesNeedRefresh: boolean; updates: Partial<SnapMaster> }
  | { ok: false; httpStatus: 400 | 409 | 422; errorCode: string; error: string };

/** Coach attests to the timestamp already stored: no classifications, frames, or audit history are modified. */
export function assessRecordedSnapMomentConfirmation(
  snap: SnapMaster,
  expectedSnapMomentSeconds: unknown,
  mediaPlayable: boolean
): RecordedSnapMomentDecision {
  if (typeof expectedSnapMomentSeconds !== 'number' ||
      !Number.isFinite(expectedSnapMomentSeconds) || expectedSnapMomentSeconds < 0) {
    return { ok: false, httpStatus: 400, errorCode: 'INVALID_EXPECTED_SNAP_MOMENT', error: 'Informe um T=0 registrado válido.' };
  }
  if (!Number.isFinite(snap.snapMomentSeconds) || snap.snapMomentSeconds < 0 ||
      !Number.isFinite(snap.clipEndSeconds) || snap.snapMomentSeconds > snap.clipEndSeconds) {
    return { ok: false, httpStatus: 422, errorCode: 'INVALID_STORED_SNAP_MOMENT', error: 'O T=0 registrado não está dentro da duração do clipe.' };
  }
  if (Math.abs(snap.snapMomentSeconds - expectedSnapMomentSeconds) > 0.01) {
    return { ok: false, httpStatus: 409, errorCode: 'SNAP_MOMENT_CHANGED', error: 'O T=0 foi alterado. Atualize a página e revise antes de confirmar.' };
  }
  if (!mediaPlayable) {
    return { ok: false, httpStatus: 422, errorCode: 'MEDIA_NOT_PLAYABLE', error: 'A confirmação requer vídeo real acessível.' };
  }
  const frames = snap.extractedFrames || [];
  const version = snap.evidenceVersion ?? 1;
  const framesNeedRefresh = snap.frameExtractionStatus !== 'COMPLETED' ||
    snap.mediaProcessingStatus !== 'MEDIA_READY' || frames.length < 12 ||
    frames.some(frame => frame.evidenceVersion !== version || !frame.storageBucket || !frame.storageObjectPath);
  const alreadyConfirmed = snap.segmentationStatus === 'COACH_CONFIRMED' && snap.snapMomentSource === 'COACH';
  return {
    ok: true, alreadyConfirmed, framesNeedRefresh,
    updates: alreadyConfirmed ? {} : { segmentationStatus: 'COACH_CONFIRMED', snapMomentSource: 'COACH' }
  };
}
