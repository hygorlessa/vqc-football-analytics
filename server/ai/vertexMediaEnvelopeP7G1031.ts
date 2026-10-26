/**
 * P7-G10.31 — Strict OFFLINE physical media-envelope preflight.
 *
 * No video/frame is fetched, decoded, uploaded, or sent to Vertex here.
 * This validates *declared* frame/video dimensions only; independently
 * signed DEVELOPMENT custody and trusted storage metadata are required
 * before any real paid authorization.
 */
import type {SnapMaster} from '../types/football';

const MAX_FRAMES=12;
const MAX_VIDEO_WINDOW_SECONDS=20;
const MAX_FRAME_PIXELS=3840*2160;
const BUCKET=/^[a-z0-9][a-z0-9._-]{2,62}$/;
export const VQC_VERTEX_MEDIA_ENVELOPE_P7G1031={
  maxFrames:MAX_FRAMES,maxVideoWindowSeconds:MAX_VIDEO_WINDOW_SECONDS,
  maxFramePixels:MAX_FRAME_PIXELS
} as const;
export class VertexMediaEnvelopeErrorP7G1031 extends Error{
  constructor(public readonly code:string){
    super(code);this.name='VertexMediaEnvelopeErrorP7G1031';
  }
}
const deny=(code:string):never=>{throw new VertexMediaEnvelopeErrorP7G1031(code);};
const integer=(x:unknown):x is number=>
  typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const finite=(x:unknown):x is number=>
  typeof x==='number'&&Number.isFinite(x);
function safeGcsObject(uri:string|undefined,trustedBucket:string):string{
  if(!uri)return deny('VQC_MEDIA_GCS_OBJECT_REQUIRED');
  const prefix='gs://'+trustedBucket+'/';
  if(!uri.startsWith(prefix))return deny('VQC_MEDIA_UNTRUSTED_BUCKET');
  const path=uri.slice(prefix.length);
  if(!path||path.length>1000||path.startsWith('/')||
     path.includes('..')||path.includes('//')||
     /[%?#\\\u0000-\u001f]/.test(path))
    return deny('VQC_MEDIA_UNSAFE_GCS_PATH');
  return path;
}
export type VertexMediaEnvelopeP7G1031={
  contract:'VQC-P7G10.31-DECLARED-MEDIA-BOUNDS-01';
  snapId:string;gameId:string;ownerId:string;
  videoIncluded:boolean;frameCount:number;
  durationSeconds:number;
  maxDeclaredFramePixels:number;
  /** Does not confer partition/billing/paid permission. */
  status:'DECLARED_ENVELOPE_ONLY';
  authorizedForPaidInference:false;
};
/**
 * Proves only the shape of an immutable proposed per-snap media selection.
 * The trusted bucket must come from server-side operator config, never from
 * coach-supplied input. If a frame is included, metadata must include its
 * actual width+height and a path matching the proposed GCS URI.
 */
export function validateVertexMediaEnvelopeP7G1031(input:{
  snap:Pick<SnapMaster,'ownerId'|'snapId'|'gameId'|
    'clipStartSeconds'|'clipEndSeconds'|'snapMomentSeconds'|
    'snapClipGcsUri'|'extractedFrames'>;
  trustedBucket:string;
  includeVideo:boolean;
  includeFrames:boolean;
}):VertexMediaEnvelopeP7G1031{
  const {snap,trustedBucket,includeVideo,includeFrames}=input;
  if(!BUCKET.test(trustedBucket))
    return deny('VQC_MEDIA_TRUSTED_BUCKET_REQUIRED');
  if(!snap.ownerId||!snap.snapId||!snap.gameId)
    return deny('VQC_MEDIA_PROVENANCE_MISSING');
  const {clipStartSeconds:start,clipEndSeconds:end,
    snapMomentSeconds:moment}=snap;
  if(!finite(start)||!finite(end)||!finite(moment)||start<0||
     end<=start||moment<start||moment>end||
     end-start>MAX_VIDEO_WINDOW_SECONDS)
    return deny('VQC_MEDIA_UNBOUNDED_VIDEO_WINDOW');
  if(!includeVideo&&!includeFrames)
    return deny('VQC_MEDIA_NO_EVIDENCE');
  const used=new Set<string>();
  if(includeVideo){
    const path=safeGcsObject(snap.snapClipGcsUri,trustedBucket);
    used.add(path);
  }
  const frames=includeFrames?snap.extractedFrames:[];
  if(includeFrames&&(!Array.isArray(frames)||frames.length<1||
     frames.length>MAX_FRAMES))
    return deny('VQC_MEDIA_FRAME_COUNT_OUT_OF_BOUNDS');
  let maxPixels=0;
  const seenIndices=new Set<number>();
  for(const frame of frames||[]){
    if(!integer(frame.index)||seenIndices.has(frame.index)||
       !integer(frame.width)||!integer(frame.height)||
       frame.width<1||frame.height<1||
       frame.width>3840||frame.height>2160||
       frame.width*frame.height>MAX_FRAME_PIXELS)
      return deny('VQC_MEDIA_FRAME_GEOMETRY_INVALID');
    if(!finite(frame.timestampSeconds)||
       frame.timestampSeconds<start||frame.timestampSeconds>end||
       !finite(frame.offsetFromSnapSeconds))
      return deny('VQC_MEDIA_FRAME_TIMESTAMP_INVALID');
    if(frame.storageBucket!==trustedBucket)
      return deny('VQC_MEDIA_FRAME_BUCKET_MISMATCH');
    const path=safeGcsObject(frame.gcsUri,trustedBucket);
    if(frame.storageObjectPath!==path||used.has(path))
      return deny('VQC_MEDIA_DUPLICATE_OR_MISMATCHED_OBJECT');
    used.add(path);seenIndices.add(frame.index);
    maxPixels=Math.max(maxPixels,frame.width*frame.height);
  }
  return {
    contract:'VQC-P7G10.31-DECLARED-MEDIA-BOUNDS-01',
    snapId:snap.snapId,gameId:snap.gameId,ownerId:snap.ownerId,
    videoIncluded:includeVideo,frameCount:frames?.length??0,
    durationSeconds:end-start,maxDeclaredFramePixels:maxPixels,
    status:'DECLARED_ENVELOPE_ONLY',authorizedForPaidInference:false
  };
}
