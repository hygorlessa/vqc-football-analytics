/**
 * Clip-source playback should never be restarted by snap timestamp, frame extraction,
 * QC metadata or sub-clip changes while a PRIMARY clip is playing.
 */
export function shouldRefreshVideoForSnapChange(
 previous: {snapId:string;clipId?:string;videoUrl?:string;snapClipObjectPath?:string},
 next: {snapId:string;clipId?:string;videoUrl?:string;snapClipObjectPath?:string},
 activeSource:'PRIMARY_CLIP'|'SNAP_SUBCLIP'|'NONE'
):boolean {
 if(previous.snapId!==next.snapId||previous.clipId!==next.clipId||previous.videoUrl!==next.videoUrl)return true;
 return activeSource==='SNAP_SUBCLIP' && previous.snapClipObjectPath!==next.snapClipObjectPath;
}
/** Cache-bust only authenticated local JPEG paths. Do not invalidate V4 signed URL signatures. */
export function versionedEvidenceFrameUrl(url:string,evidenceVersion:number):string {
 if(!url.startsWith('/api/'))return url;
 const separator=url.includes('?')?'&':'?';
 return url+separator+'evidenceVersion='+encodeURIComponent(String(evidenceVersion));
}

/** Convert timestamps between original clip coordinates and the derived H264 snap subclip. */
export function timelineToPlayerSeconds(
  absoluteSeconds:number,source:'PRIMARY_CLIP'|'SNAP_SUBCLIP'|'NONE',clipStartSeconds:number
):number {
  return Math.max(0,source==='SNAP_SUBCLIP'?absoluteSeconds-clipStartSeconds:absoluteSeconds);
}
export function playerToTimelineSeconds(
  playbackSeconds:number,source:'PRIMARY_CLIP'|'SNAP_SUBCLIP'|'NONE',clipStartSeconds:number
):number {
  return Math.max(0,source==='SNAP_SUBCLIP'?playbackSeconds+clipStartSeconds:playbackSeconds);
}
