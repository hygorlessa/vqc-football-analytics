/**
 * P7-G10.38: Prompt-safe, deterministic labels for already selected frames.
 * The user-provided label, filename, camera notes and any other free text
 * are intentionally excluded from the model-facing description.
 */
import type {ExtractedFrameRecord} from '../types/football';

const phases:ReadonlySet<string>=new Set([
 'PRE-SNAP','SNAP','EARLY POST-SNAP','CONCEPT DEVELOPMENT',
 'DECISION / THROW','FINISH / AFTERMATH'
]);
export class VertexFrameLabelRejectedP7G1038 extends Error{
 constructor(public readonly code:string){super(code);this.name='VertexFrameLabelRejectedP7G1038';}
}
const deny=(code:string):never=>{throw new VertexFrameLabelRejectedP7G1038(code);};
export function describeEvidenceFrameP7G1038(input:{
 frame:Pick<ExtractedFrameRecord,'index'|'phase'|'offsetFromSnapSeconds'|'timestampSeconds'>;
 context:'FORMATION'|'PLAY';
}):string{
 const {frame,context}=input;
 if(!Number.isSafeInteger(frame.index)||frame.index<0||frame.index>10000||
    !Number.isFinite(frame.offsetFromSnapSeconds)||
    Math.abs(frame.offsetFromSnapSeconds)>3600||
    !Number.isFinite(frame.timestampSeconds)||
    frame.timestampSeconds<0||frame.timestampSeconds>100000||
    !phases.has(frame.phase))
   return deny('VQC_SAFE_FRAME_LABEL_METADATA_INVALID');
 const offset=frame.offsetFromSnapSeconds;
 const signed=(offset>=0?'+':'')+offset.toFixed(3);
 return '['+context+' FRAME #'+String(frame.index)+' (zero-based index; cite this number)'+
   ' | Phase: '+frame.phase+
   ' | Offset: '+signed+'s | Timestamp: '+
   frame.timestampSeconds.toFixed(3)+'s]';
}
