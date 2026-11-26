/**
 * P7-G10.32 — exact outgoing media selection, checked before reservation.
 * A metadata-only preflight: does not fetch GCS objects or certify real
 * DEVELOPMENT custody, content lengths, actual resolution or billing.
 */
import type {Part} from '@google/genai';
import type {SnapMaster} from '../types/football';
import {validateVertexMediaEnvelopeP7G1031,VQC_VERTEX_MEDIA_ENVELOPE_P7G1031} from './vertexMediaEnvelopeP7G1031';

export type ProposedPaidMediaP7G1032={
  snap:SnapMaster;
  parts:readonly Part[];
};
export type ExactMediaCheckP7G1032={
  contract:'VQC-P7G10.32-EXACT-MEDIA-SELECTION-01';
  snapId:string;
  frameCount:number;
  videoIncluded:boolean;
  declaredEnvelopeVerified:true;
  actualGcsContentsVerified:false;
  developmentCustodyVerified:false;
  authorizedForPaidInference:false;
};
export class ExactMediaCheckErrorP7G1032 extends Error{
  constructor(public readonly code:string){
    super(code);this.name='ExactMediaCheckErrorP7G1032';
  }
}
const deny=(code:string):never=>{throw new ExactMediaCheckErrorP7G1032(code);};
// Sized for the 24-frame plan (VQC_VERTEX_MEDIA_ENVELOPE_P7G1031.maxFrames) plus one video.
const MAX_MEDIA_FILES=1+VQC_VERTEX_MEDIA_ENVELOPE_P7G1031.maxFrames;
const MAX_MEDIA_PARTS=2*MAX_MEDIA_FILES+4;
const MAX_CAPTION_BYTES=16384;

/**
 * Called inside meteredVertexCall for every film/video agent. Uses the SAME
 * fileData parts the Gemini client subsequently places in generateContent.
 * Refuses fallback to an entire unverified original clip.
 */
export function verifyExactPaidMediaSelectionP7G1032(input:{
  proposed:ProposedPaidMediaP7G1032;
  trustedBucket:string|undefined;
}):ExactMediaCheckP7G1032{
  const {snap,parts}=input.proposed;
  if(!input.trustedBucket)
    return deny('VQC_EXACT_MEDIA_TRUSTED_BUCKET_REQUIRED');
  // 24 canonical frames are two parts each (the still and its caption), plus at most one video: 49, with room to spare.
  if(!snap||!Array.isArray(parts)||parts.length<1||parts.length>MAX_MEDIA_PARTS)
    return deny('VQC_EXACT_MEDIA_PARTS_INVALID');
  const media: Array<{uri:string;mime:string}> = [];
  let bytes=0;
  for(const part of parts){
    if(!part||typeof part!=='object')
      return deny('VQC_EXACT_MEDIA_PART_INVALID');
    const data=part.fileData;
    if(data){
      if(typeof data.fileUri!=='string'||typeof data.mimeType!=='string'||
         part.text||part.inlineData||part.functionCall||
         part.functionResponse)
        return deny('VQC_EXACT_MEDIA_UNSUPPORTED_PART');
      media.push({uri:data.fileUri,mime:data.mimeType});
    }else if(typeof part.text==='string'&&!part.inlineData&&!part.functionCall&&!part.functionResponse){
      bytes+=Buffer.byteLength(part.text,'utf8');
      if(bytes>MAX_CAPTION_BYTES)return deny('VQC_EXACT_MEDIA_CAPTION_TOO_LARGE');
    }else{
      return deny('VQC_EXACT_MEDIA_UNSUPPORTED_PART');
    }
  }
  if(media.length<1)return deny('VQC_EXACT_MEDIA_NO_FILE_PARTS');
  const seen=new Set<string>();
  const video=media.filter(m=>m.mime==='video/mp4');
  if(video.length>1||media.length>MAX_MEDIA_FILES||media.some(m=>
    m.mime!=='video/mp4'&&m.mime!=='image/jpeg'))
    return deny('VQC_EXACT_MEDIA_TYPE_OR_COUNT_INVALID');
  if(video.length===1 &&
    (!snap.snapClipGcsUri||video[0].uri!==snap.snapClipGcsUri))
    return deny('VQC_EXACT_MEDIA_UNVERIFIED_VIDEO_FALLBACK');
  const registeredFrames=Array.isArray(snap.extractedFrames)?
    snap.extractedFrames:[];
  const selectedFrames:NonNullable<SnapMaster['extractedFrames']>=[];
  for(const m of media){
    if(seen.has(m.uri))return deny('VQC_EXACT_MEDIA_DUPLICATE_URI');
    seen.add(m.uri);
    if(m.mime==='video/mp4')continue;
    const matches=registeredFrames.filter(f=>f.gcsUri===m.uri);
    if(matches.length!==1)return deny('VQC_EXACT_MEDIA_UNREGISTERED_FRAME');
    selectedFrames.push(matches[0]);
  }
  if(selectedFrames.some((f,i)=>i>0&&f.index<=selectedFrames[i-1].index))
    return deny('VQC_EXACT_MEDIA_FRAME_SEQUENCE_INVALID');
  const projected={...snap,extractedFrames:selectedFrames};
  const result=validateVertexMediaEnvelopeP7G1031({
    snap:projected,trustedBucket:input.trustedBucket,
    includeVideo:video.length===1,includeFrames:selectedFrames.length>0
  });
  return {
    contract:'VQC-P7G10.32-EXACT-MEDIA-SELECTION-01',
    snapId:result.snapId,frameCount:result.frameCount,
    videoIncluded:result.videoIncluded,
    declaredEnvelopeVerified:true,
    actualGcsContentsVerified:false,developmentCustodyVerified:false,
    authorizedForPaidInference:false
  };
}
