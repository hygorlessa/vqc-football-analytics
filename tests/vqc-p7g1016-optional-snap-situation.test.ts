import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {CreateSnapCoachInputSchema,UpdateSnapCoachInputSchema}
  from '../server/schemas/mutationDtoSchemas';
import {
  deriveOptionalSnapSituation,OptionalDownDistanceCoachSchema
} from '../server/football/optionalSnapSituationP7G1016';
import {createUnanalyzedSnap} from '../server/types/football';
import {CoachSnapSituationEditor} from '../src/components/CoachSnapSituationEditor';
import type {SnapMaster} from '../server/types/football';

const newSnap=()=>createUnanalyzedSnap({
 snapId:'SYNTHETIC-SNAP-A',gameId:'SYNTHETIC-GAME',ownerId:'SYNTHETIC-COACH',
 opponent:'SYNTHETIC-OPPONENT',clipFile:'SYNTHETIC.mp4',targetUnit:'DEFENSE'
});

describe('P7-G10.16 optional coach-entered down and distance',()=>{
 it('leaves new snaps without down/distance and does not gate AI analysis',()=>{
   const snap=newSnap();
   assert.equal(snap.down,null);
   assert.equal(snap.distance,null);
   assert.equal(snap.downBucket,'UNKNOWN');
   assert.equal(snap.distanceBucket,'UNKNOWN');
   assert.equal(snap.situationBucket,'UNKNOWN');
   assert.equal(snap.aiAnalysisStatus,'AI_PENDING');
   assert.equal(snap.qcStatus,'UPLOADED');
 });
 it('derives three situation buckets and retains the concrete down/distance',()=>{
   assert.deepEqual(deriveOptionalSnapSituation({down:3,distance:7}),{
     down:3,distance:7,downBucket:'3RD',
     distanceBucket:'LONG (7-10)',situationBucket:'3RD LONG (7-10)'
   });
 });
 it('accepts any down individually, independent from distance',()=>{
   const expected=['1ST','2ND','3RD','4TH'];
   for(let i=1;i<=4;i++){
     const v=deriveOptionalSnapSituation({down:i,distance:null});
     assert.equal(v.downBucket,expected[i-1]);
     assert.equal(v.distanceBucket,'UNKNOWN');
     assert.equal(v.situationBucket,'UNKNOWN');
   }
 });
 it('accepts distance alone for distance-conditioned trends',()=>{
   for(const [yards,expected] of [
     [0,'SHORT (1-2)'],[2,'SHORT (1-2)'],
     [3,'MEDIUM (3-6)'],[6,'MEDIUM (3-6)'],
     [7,'LONG (7-10)'],[10,'LONG (7-10)'],
     [11,'VERY LONG (11+)'],[99,'VERY LONG (11+)']
   ] as const){
     const v=deriveOptionalSnapSituation({down:null,distance:yards});
     assert.equal(v.downBucket,'UNKNOWN');
     assert.equal(v.distanceBucket,expected);
     assert.equal(v.situationBucket,'UNKNOWN');
   }
 });
 it('allows coaches to clear both fields without affecting any analysis flag',()=>{
   const old=newSnap();old.aiAnalysisStatus='AI_READY';
   const situation=deriveOptionalSnapSituation({down:null,distance:null});
   const updated={...old,...situation};
   assert.equal(updated.aiAnalysisStatus,'AI_READY');
   assert.equal(updated.currentAnalysisRunId,old.currentAnalysisRunId);
   assert.equal(updated.evidenceVersion,old.evidenceVersion);
 });
 it('rejects invalid down, fractional yards, negative yardage and untrusted fields',()=>{
   const base={down:1,distance:7,expectedSituationRevision:0};
   assert.equal(OptionalDownDistanceCoachSchema.safeParse(base).success,true);
   for(const x of [
     {...base,down:0},{...base,down:5},{...base,distance:-1},
     {...base,distance:3.5},{...base,distance:100},
     {...base,down:'1'}, {...base,distance:'7'},
     {...base,expectedSituationRevision:-1},
     {...base,aiAnalysisStatus:'AI_READY'},
     {...base,ownerId:'INJECTED'},
     {...base,situationBucket:'4TH LONG (7-10)'},
     {...base,down:undefined}
   ]) assert.equal(OptionalDownDistanceCoachSchema.safeParse(x).success,false,JSON.stringify(x));
 });
 it('accepts nullable optional context in existing create/update endpoints',()=>{
   const input={gameId:'SYNTHETIC-GAME',down:null,distance:null};
   assert.equal(CreateSnapCoachInputSchema.safeParse(input).success,true);
   assert.equal(UpdateSnapCoachInputSchema.safeParse({
     down:null,distance:null
   }).success,true);
   assert.equal(UpdateSnapCoachInputSchema.safeParse({down:3,distance:8}).success,true);
 });
 it('disallows injecting derived buckets or AI server-owned state',()=>{
   for(const p of [{downBucket:'4TH'},{distanceBucket:'SHORT (1-2)'},
     {situationBucket:'4TH SHORT (1-2)'},{situationRevision:999},
     {manualSituation:{source:'AI'}},{aiAnalysisStatus:'AI_READY'}])
     assert.equal(UpdateSnapCoachInputSchema.safeParse(p).success,false);
 });
 it('renders a usable optional control even when the snap has no metadata',()=>{
   const snap=newSnap();
   const html=renderToStaticMarkup(
     createElement(CoachSnapSituationEditor,{snap,onSaved:()=>{}})
   );
   assert.match(html,/Down &amp; Distance/);
   assert.match(html,/opcional/);
   assert.match(html,/Não informado/);
   assert.match(html,/Distância \(jardas\)/);
   assert.match(html,/Salvar situação/);
   assert.match(html,/Limpar ambos/);
   assert.match(html,/Sem preencher, a IA analisa normalmente/);
 });
 it('renders saved inputs from a selected snap',()=>{
   const snap={...newSnap(),...deriveOptionalSnapSituation({down:4,distance:9})} as SnapMaster;
   const html=renderToStaticMarkup(
     createElement(CoachSnapSituationEditor,{snap,onSaved:()=>{}})
   );
   assert.match(html,/<option value="4" selected="">4th down<\/option>/);
   assert.match(html,/value="9"/);
 });
 it('requires authenticated owner and atomic situation revision to persist',()=>{
   const repo=readFileSync(new URL('../server/db/firestoreRepository.ts',import.meta.url),'utf8');
   const start=repo.indexOf('public static async updateOptionalSnapSituation(');
   const end=repo.indexOf('public static async updateSnap(',start);
   assert.ok(start>=0&&end>start);
   const section=repo.slice(start,end);
   assert.match(section,/runTransaction/);
   assert.match(section,/current.ownerId!==ownerId/);
   assert.match(section,/revision!==input.expectedSituationRevision/);
   assert.match(section,/tx.update\(ref,patch\)/);
   assert.doesNotMatch(section,/evidenceVersion|currentAnalysisRunId|qcStatus|GeminiAIService/);
 });
 it('protects coach context from inherited stale writes by AI pipeline',()=>{
   const repo=readFileSync(new URL('../server/db/firestoreRepository.ts',import.meta.url),'utf8');
   assert.match(repo,/updates.down===undefined&&updates.distance===undefined/);
   assert.match(repo,/pickSnapAtomicPatch\\(/);
 });
 it('uses a separate PATCH endpoint, never a Vertex inference request',()=>{
   const route=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
   assert.match(route,/router.patch\('\/snaps\/:id\/situation'/);
   assert.match(route,/OptionalDownDistanceCoachSchema.safeParse\(req.body/);
   assert.match(route,/updateOptionalSnapSituation\(/);
   const api=readFileSync(new URL('../src/api/client.ts',import.meta.url),'utf8');
   assert.match(api,/updateOptionalSnapSituation:/);
 });
});
