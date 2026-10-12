import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {shouldRefreshVideoForSnapChange,versionedEvidenceFrameUrl,timelineToPlayerSeconds,playerToTimelineSeconds} from '../src/utils/snapMomentPlaybackIsolation';
const snap={snapId:'S001',clipId:'C001',videoUrl:'/api/clips/C001/stream',snapClipObjectPath:'snap-clips/old.mp4'};
describe('VQC v7.3: timeline correction must not interrupt original video',()=>{
 it('keeps primary video mounted when only the subclip path changes',()=>{
  const next={...snap,snapClipObjectPath:'snap-clips/new.mp4'};
  assert.equal(shouldRefreshVideoForSnapChange(snap,next,'PRIMARY_CLIP'),false);
  assert.equal(shouldRefreshVideoForSnapChange(snap,next,'SNAP_SUBCLIP'),true);
 });
 it('restarts on a different snap or primary clip identity, never for annotation-only changes',()=>{
  assert.equal(shouldRefreshVideoForSnapChange(snap,{...snap,snapId:'S002'},'PRIMARY_CLIP'),true);
  assert.equal(shouldRefreshVideoForSnapChange(snap,{...snap,clipId:'C002'},'PRIMARY_CLIP'),true);
  assert.equal(shouldRefreshVideoForSnapChange(snap,snap,'PRIMARY_CLIP'),false);
 });
 it('cache-busts authenticated JPEG routes by evidenceVersion without changing signed URLs',()=>{
  assert.equal(versionedEvidenceFrameUrl('/api/snaps/S001/frames/2',3),'/api/snaps/S001/frames/2?evidenceVersion=3');
  assert.equal(versionedEvidenceFrameUrl('/api/snaps/S001/frames/2?x=1',4),'/api/snaps/S001/frames/2?x=1&evidenceVersion=4');
  const signed='https://storage.googleapis.com/obj?X-Goog-Signature=abc';
  assert.equal(versionedEvidenceFrameUrl(signed,4),signed);
 });
 it('player does not resolve the main playback stream on updated clipEndSeconds or extractedFrames',()=>{
  const s=readFileSync(new URL('../src/components/FilmPlayer.tsx',import.meta.url),'utf8');
  const start=s.indexOf('// Load the source only when clip identity changes');
  const end=s.indexOf('const markDecodedFrameReady',start);
  const effect=s.slice(start,end);
  assert.ok(start>0&&end>start);
  assert.doesNotMatch(effect,/snap\.clipEndSeconds,[\s\S]*resolveUrls/);
  assert.doesNotMatch(effect,/snap\.snapClipObjectPath,[\s\S]*resolveUrls/);
  assert.match(effect,/\[snap\.snapId, snap\.videoUrl, snap\.clipId, resolveUrls\]/);
  assert.match(s,/refreshEvidenceAfterSnapCorrection\(res\.snap\)/);
 });
 it('converts original-clip T=0 into zero-based H264 subclip playhead time',()=>{
  assert.equal(timelineToPlayerSeconds(4.39,'SNAP_SUBCLIP',1.39),3);
  assert.equal(playerToTimelineSeconds(3,'SNAP_SUBCLIP',1.39),4.39);
  assert.equal(timelineToPlayerSeconds(4.39,'PRIMARY_CLIP',1.39),4.39);
  assert.equal(playerToTimelineSeconds(4.39,'PRIMARY_CLIP',1.39),4.39);
  assert.equal(timelineToPlayerSeconds(0.5,'SNAP_SUBCLIP',1.39),0);
 });
 it('mounts a fresh derived clip on evidenceVersion change without remounting primary clip',()=>{
  const s=readFileSync(new URL('../src/components/FilmPlayer.tsx',import.meta.url),'utf8');
  assert.match(s,/snap\.evidenceVersion\?\?1/);
  assert.match(s,/timelineToPlayerSeconds\(/);
  assert.match(s,/playerToTimelineSeconds\(/);
 });
 it('does not lose the persisted snap when server changed T=0 but FFmpeg later fails',()=>{
  const s=readFileSync(new URL('../src/components/FilmPlayer.tsx',import.meta.url),'utf8');
  assert.match(s,/err\?\.body\?\.snap/);
  assert.match(s,/onSnapUpdated\?\.\(persisted\)/);
 });
});
