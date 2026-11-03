import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {decideVideoStartupRecovery,VIDEO_STARTUP_TIMEOUT_MS} from '../src/utils/mediaPlaybackRecovery';
const sample={readyState:0,videoWidth:0,videoHeight:0,
 source:'/api/clips/abc/stream',subclipSource:'/api/snaps/S001/subclip/stream',
 activeSource:'PRIMARY_CLIP' as const};
describe('VQC 7.3 video playback stall recovery regression',()=>{
 it('requires a decoded browser frame, not just metadata',()=>{
  assert.equal(decideVideoStartupRecovery({...sample,readyState:2,videoWidth:1920,videoHeight:1080}),'READY');
  assert.equal(decideVideoStartupRecovery({...sample,readyState:1,videoWidth:1920,videoHeight:1080}),'SWITCH_TO_SUBCLIP');
 });
 it('tries H264 fallback if original does not decode',()=>{
  assert.equal(decideVideoStartupRecovery(sample),'SWITCH_TO_SUBCLIP');
  assert.equal(decideVideoStartupRecovery({...sample,subclipSource:''}),'SHOW_DIAGNOSTIC');
  assert.equal(decideVideoStartupRecovery({...sample,subclipSource:sample.source}),'SHOW_DIAGNOSTIC');
  assert.equal(decideVideoStartupRecovery({...sample,activeSource:'SNAP_SUBCLIP'}),'SHOW_DIAGNOSTIC');
 });
 it('surfaces a bounded diagnostic for an actual network/codec stall',()=>{
  assert.ok(VIDEO_STARTUP_TIMEOUT_MS>=5000&&VIDEO_STARTUP_TIMEOUT_MS<=20000);
  const s=readFileSync(new URL('../src/components/FilmPlayer.tsx',import.meta.url),'utf8');
  assert.match(s,/VIDEO_STARTUP_TIMEOUT_MS/);
  assert.match(s,/setMediaErrorCode\('VIDEO_START_TIMEOUT'\)/);
  assert.match(s,/setMediaStatus\('CONNECTION_ERROR'\)/);
  assert.match(s,/onLoadedData={markDecodedFrameReady}/);
  assert.match(s,/onSeeked={markDecodedFrameReady}/);
 });
 it('never restarts media fetches simply because snap frame arrays changed',()=>{
  const s=readFileSync(new URL('../src/components/FilmPlayer.tsx',import.meta.url),'utf8');
  assert.doesNotMatch(s,/snap\.extractedFrames,\s*resolveUrls/);
  assert.match(s,/previous !== resolvedPrimary/);
  assert.match(s,/handleReloadVideo/);
 });
 it('propagates GCS stream errors to the client for all private media routes',()=>{
  const s=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  assert.match(s,/function pipePrivateMediaWithFailureHandling/);
  assert.equal((s.match(/pipePrivateMediaWithFailureHandling\(stream, res\)/g)||[]).length,3);
  assert.match(s,/res\.destroy\(error\)/);
 });
 it('keeps authentication inside headers/cookies and not video URL query parameters',()=>{
  const p=readFileSync(new URL('../src/components/FilmPlayer.tsx',import.meta.url),'utf8');
  const a=readFileSync(new URL('../server/middleware/authMiddleware.ts',import.meta.url),'utf8');
  assert.match(a,/verifyMediaSessionCookieFromHeaderAsync/);
  assert.match(p,/credentials: 'same-origin'/);
  assert.doesNotMatch(p,/token=\$\{/);
 });
});
