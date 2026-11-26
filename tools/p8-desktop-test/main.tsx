/** P8.4 — OFFLINE TEST ONLY: mounts the real FilmRoom against fictional data.
 * This fixture MUST NOT be included in production routing or used for coaching evidence.
 * A local H.264 color-only MP4 is injected by the opt-in Playwright test.
 */
import React from 'react';
import {createRoot} from 'react-dom/client';
import {FilmRoom} from '../../src/pages/FilmRoom';
import {LocaleProvider} from '../../src/i18n/LocaleContext';
import {api} from '../../src/api/client';
import {createUnanalyzedSnap} from '../../server/types/football';
import '../../src/index.css';

declare global {
  interface Window { __VQC_SYNTHETIC_VIDEO?:string }
}

const syntheticVideo=window.__VQC_SYNTHETIC_VIDEO;
if(!syntheticVideo?.startsWith('data:video/mp4;base64,')) {
  throw new Error('P8.4 requires an explicitly injected local synthetic MP4');
}
const snap=createUnanalyzedSnap({
  snapId:'SYNTHETIC_P84_SNAP_01',
  gameId:'SYNTHETIC_P84_GAME',
  ownerId:'NOT_A_REAL_USER',
  clipId:'SYNTHETIC_P84_CLIP',
  clipFile:'synthetic-solid-color.mp4',
  opponent:'FICTIONAL OPPONENT — NO SCOUT DATA',
  targetUnit:'OFFENSE',
  clipStartSeconds:0,
  snapMomentSeconds:1,
  clipEndSeconds:3,
  notes:'Local computer test fixture; NOT football evidence'
});
snap.mediaProcessingStatus='MEDIA_READY';

const forbidden=async()=>{throw new Error('P8.4 fixture disallows API mutations')};
Object.assign(api,{
  getSnaps:async()=>[snap],
  // The real player reads clip FPS; keep this synthetic test entirely offline.
  getClip:async()=>({fps:12}),
  getSnapMediaUrls:async()=>({
    mediaStatus:'PLAYABLE',
    playbackUrl:syntheticVideo,
    activeSource:'PRIMARY_CLIP',
    deliveryMode:'SIGNED_URL',
    durationSeconds:3,
    clipId:snap.clipId,
    frameUrls:{}
  }),
  getObservations:async()=>[],
  getTacticalAnalyses:async()=>[],
  getQCReviews:async()=>[],
  getRevisions:async()=>[],
  getSnapAuditState:async()=>null,
  updateSnap:forbidden,
  extractSnapFrames:forbidden,
  confirmRecordedSnapMoment:forbidden,
  createSnap:forbidden,
  runFullPipeline:forbidden,
  runFilmTagger:forbidden,
  runTacticalAnalyst:forbidden,
  runQCValidator:forbidden,
  resumeSnapAudit:forbidden
});
createRoot(document.getElementById('root')!).render(
  <div style={{height:'100dvh',display:'flex',flexDirection:'column',background:'#020617'}}>
    <LocaleProvider>
      <FilmRoom selectedGameId={snap.gameId} onBackToGames={()=>{}}/>
    </LocaleProvider>
  </div>
);
