/** Deterministic failure/recovery decision, independent of React and the network. */
export const VIDEO_STARTUP_TIMEOUT_MS=12_000;
export type StartupRecovery='READY'|'SWITCH_TO_SUBCLIP'|'SHOW_DIAGNOSTIC';
export function decideVideoStartupRecovery(input:{
  readyState:number;videoWidth:number;videoHeight:number;
  source:string;subclipSource:string;activeSource:'PRIMARY_CLIP'|'SNAP_SUBCLIP'|'NONE';
}):StartupRecovery {
  if(input.readyState>=2 && input.videoWidth>0 && input.videoHeight>0)return 'READY';
  if(input.activeSource==='PRIMARY_CLIP' && input.subclipSource.length>0 &&
     input.source!==input.subclipSource)return 'SWITCH_TO_SUBCLIP';
  return 'SHOW_DIAGNOSTIC';
}
