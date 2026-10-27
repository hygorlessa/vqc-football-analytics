import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {
 DEFAULT_VIDEO_VIEW,MAX_VIDEO_ZOOM,MIN_VIDEO_ZOOM,
 clampVideoZoom,clampVideoPan,moveVideoPan,setVideoZoom
} from '../src/utils/videoPanZoom';

const source=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
describe('P8.3 visual-only zoom and position math',()=>{
 it('limits zoom to 1x..5x, rejects NaN and infinity',()=>{
  assert.equal(clampVideoZoom(0),MIN_VIDEO_ZOOM);
  assert.equal(clampVideoZoom(9),MAX_VIDEO_ZOOM);
  assert.equal(clampVideoZoom(NaN),1);
  assert.equal(clampVideoZoom(Infinity),1);
  assert.equal(clampVideoZoom(2.25),2.25);
 });
 it('zooms around cursor without artificial drift at center',()=>{
  const v=setVideoZoom(DEFAULT_VIDEO_VIEW,2,400,200,200,100);
  assert.deepEqual(v,{scale:2,x:0,y:0});
  const left=setVideoZoom(DEFAULT_VIDEO_VIEW,2,400,200,0,100);
  assert.deepEqual(left,{scale:2,x:200,y:0});
  const next=setVideoZoom(left,2.5,400,200,0,100);
  assert.equal(next.scale,2.5);
  assert.equal(next.x,300);
 });
 it('keeps pan inside viewport bounds and cleans up after returning to 1x',()=>{
  const p=moveVideoPan({scale:3,x:0,y:0},900,-900,400,200);
  assert.deepEqual(p,{scale:3,x:400,y:-200});
  assert.deepEqual(clampVideoPan(NaN,Infinity,2,400,200),{x:0,y:0});
  assert.deepEqual(setVideoZoom(p,1,400,200),DEFAULT_VIDEO_VIEW);
  assert.deepEqual(moveVideoPan(DEFAULT_VIDEO_VIEW,500,500,400,200),DEFAULT_VIDEO_VIEW);
 });
 it('does not spread or serialize media identity or modify timing fields',()=>{
  assert.deepEqual(Object.keys(DEFAULT_VIDEO_VIEW).sort(),['scale','x','y']);
  const v=setVideoZoom(DEFAULT_VIDEO_VIEW,5,600,400);
  assert.equal(v.scale,5);
  assert.equal((v as any).snapMomentSeconds,undefined);
  assert.equal((v as any).evidenceVersion,undefined);
 });
});
describe('P8.3 zoom independent of player window size and backend',()=>{
 it('real FilmPlayer uses decoded media stage for wheel, pointer pan/pinch and reset',()=>{
  const player=source('src/components/FilmPlayer.tsx');
  for(const fragment of [
   "addEventListener('wheel',wheel,{passive:false})",
   "event.preventDefault()",
   "onPointerDown={onZoomPointerDown}",
   "onPointerMove={onZoomPointerMove}",
   "onPointerCancel={releaseZoomPointer}",
   "onDoubleClick={()=>setVideoView({...DEFAULT_VIDEO_VIEW})}",
   "style={{touchAction:videoView.scale>1?'none':'pan-y'}}",
   "draggable={false}",
   "playsInline",
   "disabled={!isVideoPlaybackVerified||videoView.scale>=5}",
   'Zoom {Math.round(videoView.scale*100)}%',
   'src={playbackSrc}',
   "setVideoView({...DEFAULT_VIDEO_VIEW})"
  ]) assert.ok(player.includes(fragment),fragment);
  assert.match(player,/\[snap\.snapId,activeSourceType\]/);
  assert.match(player,/setVideoZoom\(prev,prev\.scale\*Math\.exp/);
  assert.doesNotMatch(source('src/utils/videoPanZoom.ts'),/api\.|fetch\(|Firebase|Firestore|Vertex/);
 });
 it('Film Room has three view modes, one continuous player and reports beneath',()=>{
  const room=source('src/pages/FilmRoom.tsx');
  assert.match(room,/data-view-mode=\{viewMode\}/);
  assert.match(room,/viewMode==='normal'/);
  assert.match(room,/viewMode==='theater'/);
  assert.match(room,/viewMode==='focus'/);
  assert.match(room,/aria-label="Modo de exibição do vídeo"/);
  assert.match(room,/aria-pressed=\{viewMode==='theater'\}/);
  assert.match(room,/fixed inset-0 z-\[60\]/);
  assert.match(room,/data-testid="vqc-film-workspace"/);
  assert.match(room,/data-testid="vqc-film-analysis"/);
  assert.match(room,/Uma única rolagem/);
  assert.equal((room.match(/<FilmPlayer/g)||[]).length,1,'switch must not remount media component');
  assert.match(room,/if\(e\.key==='Escape'\)setViewMode\('normal'\)/);
  for(const handler of ['handleRunFullPipeline','handleResumeAudit','onSnapUpdated',
    'CoachSnapSituationEditor','api.getObservations','api.getTacticalAnalyses',
    'api.getQCReviews'])
     assert.ok(room.includes(handler),handler);
 });
});