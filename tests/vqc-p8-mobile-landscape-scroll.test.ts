import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';

const read=(file:string)=>readFileSync(
 new URL('../'+file,import.meta.url),'utf8'
);

describe('P8.1 real workspace mobile and landscape scroll ownership',()=>{
 it('makes main the sole vertical scroll owner on handheld viewports',()=>{
  const app=read('src/App.tsx');
  assert.match(app,/overflow-y-auto overscroll-y-contain/);
  assert.match(app,/lg:overflow-hidden/);
  assert.match(app,/safe-area-inset-bottom/);
  const film=read('src/pages/FilmRoom.tsx');
  assert.match(film,/flex-none flex-col overflow-visible bg-slate-950 lg:h-full/);
  assert.match(film,/flex-col overflow-visible lg:min-h-0 lg:flex-1/);
  assert.match(film,/viewMode==='normal'\?'lg:flex-row lg:overflow-hidden':'lg:flex-col lg:overflow-visible'/);
  assert.match(film,/flex-none space-y-4 overflow-visible break-words/);
  const qc=read('src/pages/QCQueue.tsx');
  assert.match(qc,/flex-none space-y-4 overflow-visible bg-slate-950/);
  assert.match(qc,/lg:flex-1 lg:overflow-y-auto/);
 });
 it('QC long IDs, narrative and action bars do not force horizontal overflow',()=>{
  const qc=read('src/pages/QCQueue.tsx');
  assert.match(qc,/break-all text-sm font-bold/);
  assert.match(qc,/grid min-w-0 grid-cols-1 gap-3 text-xs md:grid-cols-2/);
  assert.match(qc,/break-words text-amber-300/);
  assert.match(qc,/flex min-w-0 flex-col gap-3 border-t border-slate-800/);
  assert.match(qc,/flex min-w-0 flex-wrap items-center gap-2/);
  assert.match(qc,/min-h-11 px-3 py-2/);
  assert.match(qc,/max-h-\[calc\(100dvh-2rem\)\]/);
 });
 it('Film Room top status, evidence and player controls reflow on mobile',()=>{
  const film=read('src/pages/FilmRoom.tsx');
  const player=read('src/components/FilmPlayer.tsx');
  assert.match(film,/flex min-w-0 flex-wrap items-center gap-2/);
  assert.match(film,/min-w-0 break-all font-mono text-xs text-slate-300/);
  assert.match(film,/flex w-full min-w-0 flex-col gap-2 border-b border-slate-800 bg-slate-900\/90/);
  assert.match(film,/grid min-w-0 grid-cols-1 gap-2 text-\[11px\] sm:grid-cols-2/);
  assert.match(film,/overflow-x-auto overscroll-x-contain whitespace-nowrap/);
  assert.match(player,/flex min-w-0 flex-col items-start gap-3 border-t border-slate-900/);
  assert.match(player,/flex w-full min-w-0 items-center gap-1\.5 overflow-x-auto overscroll-x-contain/);
  assert.match(player,/min-h-10 min-w-10 p-2 rounded bg-slate-800/);
  assert.match(player,/className="w-full h-full object-contain"/);
  assert.match(player,/playsInline/);
 });
 it('keeps original desktop independent panes and preserves read/write actions',()=>{
  const film=read('src/pages/FilmRoom.tsx');
  const qc=read('src/pages/QCQueue.tsx');
  assert.match(film,/lg:w-\[52%\]/);
  assert.match(film,/lg:overflow-y-auto lg:border-b-0 lg:border-r/);
  assert.match(film,/lg:min-h-0/);
  assert.match(film,/viewMode==='normal'\?'lg:w-auto lg:flex-1 lg:overflow-hidden':'lg:w-full lg:overflow-visible'/);
  assert.match(film,/viewMode==='normal'\?'lg:flex-1 lg:overflow-y-auto':'lg:overflow-visible'/);
  for(const preserved of [
   'handleRunFullPipeline','handleResumeAudit','CoachSnapSituationEditor',
   'onSnapUpdated','onSnapCreated'
  ]) assert.ok(film.includes(preserved));
  for(const preserved of [
   'handleValidate','handleLowerConfidence','handleExclude',
   'handleReclassify','onOpenFilmRoomSnap'
  ]) assert.ok(qc.includes(preserved));
 });
});