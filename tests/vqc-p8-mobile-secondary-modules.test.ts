import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';

const source=(p:string)=>readFileSync(new URL('../'+p,import.meta.url),'utf8');

describe('P8.2 mobile readiness for real authenticated secondary modules',()=>{
 it('does not lock Game Plan Board into 3 narrow columns on a phone',()=>{
  const s=source('src/pages/GamePlanBoard.tsx');
  assert.match(s,/flex-none space-y-5 overflow-visible bg-slate-950/);
  assert.match(s,/lg:min-h-0 lg:flex-1 lg:overflow-y-auto/);
  assert.match(s,/grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6/);
  assert.match(s,/min-w-0 space-y-2\.5 break-words rounded-lg border border-cyan-800/);
  assert.match(s,/min-w-0 space-y-2\.5 break-words rounded-lg border border-amber-800/);
 });
 it('keeps Tactical Intelligence single-column while preserving laptop scrolling',()=>{
  const s=source('src/pages/TacticalIntelligence.tsx');
  assert.match(s,/overflow-visible bg-slate-950 p-3 text-slate-200/);
  assert.match(s,/lg:h-full lg:overflow-y-auto lg:p-6/);
  assert.match(s,/w-full min-w-0 rounded border border-slate-700 bg-slate-900/);
  assert.match(s,/grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3/);
  assert.match(s,/grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2/);
 });
 it('keeps benchmark tables scrollable horizontally inside a bounded viewport',()=>{
  const s=source('src/pages/BenchmarkCenter.tsx');
  assert.match(s,/flex-none space-y-5 overflow-visible bg-slate-950/);
  assert.match(s,/lg:min-h-0 lg:flex-1 lg:overflow-y-auto/);
  assert.match(s,/w-full min-w-0 overflow-x-auto overscroll-x-contain/);
  assert.match(s,/min-w-\[580px\] text-left text-xs/);
  assert.match(s,/min-w-0 space-y-2 break-words/);
 });
 it('optional coach Down & Distance inputs and actions work on touch-sized screens',()=>{
  const s=source('src/components/CoachSnapSituationEditor.tsx');
  assert.match(s,/grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2/);
  assert.match(s,/min-h-11 w-full min-w-0/);
  assert.match(s,/text-base text-white sm:text-xs/);
  assert.match(s,/min-h-11 rounded border border-cyan-700/);
  assert.match(s,/min-h-11 rounded border border-slate-700/);
  // Presentation changes must never require coach metadata for AI usage.
  assert.match(s,/Sem preencher, a IA analisa normalmente/);
 });
 it('short-landscape header, fixed tabbar and scroll bottom spacing share one token',()=>{
  const style=source('src/index.css');
  const app=source('src/App.tsx');
  const navigation=source('src/components/Navigation.tsx');
  assert.match(style,/@media \(orientation: landscape\) and \(max-width: 1023px\) and \(max-height: 500px\)/);
  assert.match(style,/--vqc-mobile-header-height: 3rem/);
  assert.match(style,/--vqc-mobile-tabbar-height: 3\.25rem/);
  assert.match(style,/--vqc-mobile-tabbar-height: 4rem/);
  assert.match(navigation,/h-\[var\(--vqc-mobile-header-height\)\]/);
  assert.match(navigation,/h-\[calc\(var\(--vqc-mobile-tabbar-height\)\+env\(safe-area-inset-bottom\)\)\]/);
  assert.match(app,/pb-\[calc\(var\(--vqc-mobile-tabbar-height\)\+env\(safe-area-inset-bottom\)\)\]/);
  assert.match(navigation,/aria-label=\{t\("Mobile quick navigation"\)\}/);
  assert.match(navigation,/<LanguageSelector \/>/);
 });
 it('preserves real API interactions: no dummy data or new paid inference',()=>{
  const board=source('src/pages/GamePlanBoard.tsx');
  const intel=source('src/pages/TacticalIntelligence.tsx');
  const bench=source('src/pages/BenchmarkCenter.tsx');
  const situation=source('src/components/CoachSnapSituationEditor.tsx');
  for(const s of [board,intel,bench,situation])
   assert.doesNotMatch(s,/VQC_RUN_MOBILE_BROWSER_TESTS|MOCK_MOBILE_AI/);
  assert.match(situation,/onSaved/);
  assert.match(bench,/api\./);
  assert.match(intel,/api\./);
 });
});