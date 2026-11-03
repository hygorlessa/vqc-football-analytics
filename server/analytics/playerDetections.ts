import {z} from 'zod';
import {
  DensePreSnapManifestSchema,type DensePreSnapManifest
} from './densePreSnapFrames';

/**
 * VQC 7.3.2 Phase 2B: detector-agnostic, offline review-only interchange format.
 * Detectors are UNTRUSTED producers. Boxes/scores are candidates, not player identity.
 * No automatic publication to Film Tagger, QC, statistics, Game Plan or Firestore.
 */
export const DETECTION_CONTRACT_VERSION='VQC-7.3.2-PLAYER-DETECTIONS-01' as const;
export const NormalizedPlayerBoxSchema=z.object({
  x:z.number().finite().min(0).max(1),
  y:z.number().finite().min(0).max(1),
  width:z.number().finite().gt(0).max(1),
  height:z.number().finite().gt(0).max(1)
}).strict().refine(v=>v.x+v.width<=1.0000001&&v.y+v.height<=1.0000001,
  'Bounding box exceeds image dimensions');

export const PlayerDetectionCandidateSchema=z.object({
  detectionId:z.string().min(1).max(120),
  className:z.literal('PERSON_CANDIDATE'),
  box:NormalizedPlayerBoxSchema,
  /** UNCALIBRATED model output. Never use as a tactical confidence score. */
  modelScore:z.number().finite().min(0).max(1)
}).strict();

const DetectorFrameSchema=z.object({
  frameIndex:z.number().int().min(0).max(44),
  /** SHA-256 of actual source JPEG bytes. */
  frameSha256:z.string().regex(/^[a-f0-9]{64}$/i),
  timestampSeconds:z.number().finite().nonnegative(),
  candidates:z.array(PlayerDetectionCandidateSchema).max(80)
}).strict();

export const OfflinePlayerDetectionsSchema=z.object({
  version:z.literal(DETECTION_CONTRACT_VERSION),
  source:z.literal('EXTERNAL_OFFLINE_DETECTOR'),
  snapId:z.string().min(1).max(120),
  evidenceVersion:z.number().int().min(1),
  analysisRunId:z.string().min(1).max(160),
  detectorId:z.string().min(1).max(120),
  detectorVersion:z.string().min(1).max(120),
  frames:z.array(DetectorFrameSchema).max(45)
}).strict();
export type OfflinePlayerDetections=z.infer<typeof OfflinePlayerDetectionsSchema>;

export interface PlayerDetectionsReview {
  status:'READY_FOR_HUMAN_REVIEW'|'INCOMPLETE_COVERAGE'|'REJECTED_MISMATCH';
  reasons:string[];
  verifiedFrameReferences:number;
  candidateCount:number;
  coveredFrameCount:number;
  expectedFrameCount:number;
  identityStatus:'UNVERIFIED';
  motionStatus:'UNKNOWN';
  canUseInTacticalAnalysis:false;
  automaticMotionApproval:false;
  detectorId:string;
  detectorVersion:string;
  evidenceVersion:number;
  analysisRunId:string;
}
/** Reject mismatched lineage rather than matching by just ordinal frame index. */
export function reviewOfflinePlayerDetections(
  manifestInput:unknown,detectionsInput:unknown
):PlayerDetectionsReview{
  const manifest:DensePreSnapManifest=DensePreSnapManifestSchema.parse(manifestInput);
  const detection=OfflinePlayerDetectionsSchema.parse(detectionsInput);
  const issues:string[]=[];
  if(detection.snapId!==manifest.snapId ||
     detection.evidenceVersion!==manifest.evidenceVersion ||
     detection.analysisRunId!==manifest.analysisRunId)
    issues.push('RUN_LINEAGE_MISMATCH: snapId/evidenceVersion/analysisRunId must agree.');
  const seen=new Set<number>();
  let count=0,matching=0;
  for(const frame of detection.frames){
    if(seen.has(frame.frameIndex)){
      issues.push('DUPLICATE_FRAME_INDEX: '+frame.frameIndex);
      continue;
    }
    seen.add(frame.frameIndex);
    const actual=manifest.frames.find(f=>f.index===frame.frameIndex);
    if(!actual || actual.sha256.toLowerCase()!==frame.frameSha256.toLowerCase() ||
       Math.abs(actual.timestampSeconds-frame.timestampSeconds)>0.0005){
      issues.push('FRAME_HASH_OR_TIMESTAMP_MISMATCH: '+frame.frameIndex);
      continue;
    }
    const detectionIds=new Set<string>();
    for(const item of frame.candidates){
      if(detectionIds.has(item.detectionId)){
        issues.push('DUPLICATE_DETECTION_ID: frame '+frame.frameIndex);
      }
      detectionIds.add(item.detectionId);
    }
    matching++;
    count+=frame.candidates.length;
  }
  const status:PlayerDetectionsReview['status']=issues.length
    ? 'REJECTED_MISMATCH'
    : matching===manifest.frameCount&&matching>0
      ? 'READY_FOR_HUMAN_REVIEW' : 'INCOMPLETE_COVERAGE';
  return {
    status,reasons:issues,verifiedFrameReferences:matching,candidateCount:count,
    coveredFrameCount:seen.size,expectedFrameCount:manifest.frameCount,
    identityStatus:'UNVERIFIED',motionStatus:'UNKNOWN',
    canUseInTacticalAnalysis:false,automaticMotionApproval:false,
    detectorId:detection.detectorId,detectorVersion:detection.detectorVersion,
    evidenceVersion:detection.evidenceVersion,analysisRunId:detection.analysisRunId
  };
}
