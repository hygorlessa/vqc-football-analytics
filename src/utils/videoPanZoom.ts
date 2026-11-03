/** Pure per-player visual zoom geometry: never mutates footage or evidence. */
export type VideoViewport={scale:number;x:number;y:number};
export const DEFAULT_VIDEO_VIEW:VideoViewport={scale:1,x:0,y:0};
export const MAX_VIDEO_ZOOM=5;
export const MIN_VIDEO_ZOOM=1;
export const clampVideoZoom=(scale:number):number=>
 Number.isFinite(scale)?Math.min(MAX_VIDEO_ZOOM,Math.max(MIN_VIDEO_ZOOM,scale)):1;
const finite=(n:number):number=>Number.isFinite(n)?n:0;
/** Translation applies after CSS scaling around the stage center. */
export function clampVideoPan(
 x:number,y:number,scale:number,width:number,height:number
):{x:number;y:number}{
 const s=clampVideoZoom(scale);
 const maxX=Math.max(0,finite(width))*(s-1)/2;
 const maxY=Math.max(0,finite(height))*(s-1)/2;
 return {
  x:Math.max(-maxX,Math.min(maxX,finite(x))),
  y:Math.max(-maxY,Math.min(maxY,finite(y)))
 };
}
export function setVideoZoom(
 prev:VideoViewport,nextScale:number,width:number,height:number,
 anchorX=width/2,anchorY=height/2
):VideoViewport{
 const scale=clampVideoZoom(nextScale);
 if(scale===1)return {...DEFAULT_VIDEO_VIEW};
 const oldScale=clampVideoZoom(prev.scale);
 const ratio=scale/oldScale;
 const pan=clampVideoPan(
  finite(prev.x)*ratio+(width/2-finite(anchorX))*(ratio-1),
  finite(prev.y)*ratio+(height/2-finite(anchorY))*(ratio-1),
  scale,width,height
 );
 return {scale,...pan};
}
export function moveVideoPan(
 prev:VideoViewport,dx:number,dy:number,width:number,height:number
):VideoViewport{
 const scale=clampVideoZoom(prev.scale);
 if(scale===1)return {...DEFAULT_VIDEO_VIEW};
 return {scale,...clampVideoPan(prev.x+finite(dx),prev.y+finite(dy),scale,width,height)};
}
