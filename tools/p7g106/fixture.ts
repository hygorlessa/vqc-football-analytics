/**
 * Synthetic, no-video fixture for P7-G10.6 browser ↔ API ↔ Firestore Emulator E2E.
 * Not loaded in production or application entrypoints.
 */
import type {SnapMaster} from '../../server/types/football';
export const P7G106_SNAP_ID='P7G106-SYNTHETIC-SNAP';
export const P7G106_GAME_ID='P7G106-SYNTHETIC-GAME';
export const P7G106_RUN_ID='P7G106-SYNTHETIC-RUN';
export const syntheticSnap={
 snapId:P7G106_SNAP_ID,gameId:P7G106_GAME_ID,ownerId:'test-owner-only',
 evidenceVersion:1,currentAnalysisRunId:P7G106_RUN_ID,
 segmentationStatus:'COACH_CONFIRMED',snapMomentSeconds:2.5,
 extractedFrames:[
  {index:0,phase:'PRE-SNAP',evidenceVersion:1,offsetFromSnapSeconds:-0.2},
  {index:1,phase:'SNAP',evidenceVersion:1,offsetFromSnapSeconds:0},
  {index:2,phase:'EARLY POST-SNAP',evidenceVersion:1,offsetFromSnapSeconds:0.2}
 ],
 qcStatus:'CONTESTED',analyticsWeight:0
} as unknown as SnapMaster;
