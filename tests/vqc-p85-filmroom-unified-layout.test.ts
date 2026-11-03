import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';

const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

describe('P8.5 Film Room single-scroll desktop usability',()=>{
  it('has one page scroll on desktop, with video centered and reports below',()=>{
    const room=read('src/pages/FilmRoom.tsx');
    assert.match(room,/data-testid="vqc-film-room-view"/);
    assert.match(room,/lg:overflow-x-hidden lg:overflow-y-auto/);
    assert.match(room,/data-testid="vqc-film-workspace"/);
    assert.match(room,/data-testid="vqc-film-player-shell"/);
    assert.match(room,/viewMode==='normal'\?'max-w-\[860px\]':'max-w-none'/);
    assert.match(room,/data-testid="vqc-film-analysis"/);
    assert.ok(room.indexOf('data-testid="vqc-film-player-shell"')<room.indexOf('data-testid="vqc-film-analysis"'));
    assert.doesNotMatch(room,/lg:w-\[52%\]|lg:overflow-y-auto lg:border-b-0 lg:border-r/);
    assert.doesNotMatch(room,/lg:flex-row lg:overflow-hidden/);
    assert.doesNotMatch(room,/lg:flex-1 lg:overflow-y-auto/);
  });
  it('preserves Normal, Teatro, Foco, analysis tabs and a single mounted player',()=>{
    const room=read('src/pages/FilmRoom.tsx');
    for(const token of ['viewMode===\'normal\'','viewMode===\'theater\'','viewMode===\'focus\'',
      'fixed inset-0 z-[60]','CoachSnapSituationEditor','api.getObservations','api.getTacticalAnalyses',
      'api.getQCReviews','handleRunFullPipeline','handleResumeAudit','setSelectedSnapId']){
      assert.ok(room.includes(token),token);
    }
    assert.equal((room.match(/<FilmPlayer/g)||[]).length,1);
    assert.match(room,/if\(e\.key==='Escape'\)setViewMode\('normal'\)/);
  });
  it('places seek and transport immediately after the video and before coach edits/evidence',()=>{
    const player=read('src/components/FilmPlayer.tsx');
    const markers=[
      'data-testid="vqc-zoom-viewport"',
      'Interactive Timeline with Segment Markers',
      'data-testid="vqc-playback-dock"',
      'Player Controls Bar',
      'aria-label="Tempo do vídeo"',
      'View is independent of video playback and T=0',
      'Coach confirmation, snap editing and evidence remain separate',
      'T=0 already tagged?',
      'High-Density Real Extracted Frame Strip'
    ];
    const positions=markers.map(marker=>player.indexOf(marker));
    for(let i=0;i<positions.length;i++)assert.ok(positions[i]>=0,'missing '+markers[i]);
    for(let i=1;i<positions.length;i++)
      assert.ok(positions[i]>positions[i-1],markers[i]+' must follow '+markers[i-1]);
    assert.equal((player.match(/onClick=\{togglePlay\}/g)||[]).length,1);
    assert.equal((player.match(/onClick=\{\(\) => stepFrame\(/g)||[]).length,2);
    assert.equal((player.match(/aria-label="Tempo do vídeo"/g)||[]).length,1);
    assert.match(player,/onClick=\{\(\) => seekTo\(snap\.snapMomentSeconds\)\}/);
    assert.match(player,/disabled=\{!isVideoPlaybackVerified\}/);
    assert.match(player,/data-testid="vqc-playback-dock"[^\n]*Controles de reprodução do vídeo/);
    assert.match(player,/setVideoZoom\(prev,prev\.scale\*Math\.exp/);
    assert.match(player,/className="w-full h-full object-contain"/);
  });
});
