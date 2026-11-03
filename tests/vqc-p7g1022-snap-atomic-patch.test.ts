import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import {findConflictingSnapFields,pickSnapAtomicPatch}
  from '../server/football/snapAtomicPatchP7G1022';

describe('P7-G10.22 atomic field-only SnapMaster transaction writes',()=>{
 it('preserves unrelated changes: a pending AI update does not include coach situation',()=>{
   const patch=pickSnapAtomicPatch({aiAnalysisStatus:'AI_READY'}, {},4,
     '2026-10-26T00:00:00.000Z');
   assert.equal(patch.aiAnalysisStatus,'AI_READY');
   assert.ok(!('down' in patch));
   assert.ok(!('distance' in patch));
   assert.ok(!('situationRevision' in patch));
   assert.ok(!('manualSituation' in patch));
   assert.ok(!('qcStatus' in patch));
   assert.ok(!('processingLock' in patch));
   assert.ok(!('processingLeaseEpoch' in patch));
 });
 it('a separate coach write to a different field does NOT cause false conflict',()=>{
   const old={coverage:'COVER 3',front:'EVEN',down:2,updatedAt:'old'};
   const latest={coverage:'COVER 3',front:'ODD',down:3,updatedAt:'new'};
   const patch=pickSnapAtomicPatch({coverage:'COVER 1'}, {},1,'2026-10-26T00:00:00Z');
   assert.deepEqual(findConflictingSnapFields(old,latest,patch),[]);
 });
 it('rejects stale same-field edits instead of silent last writer wins',()=>{
   const old={coverage:'COVER 3',front:'EVEN',updatedAt:'a'};
   const current={coverage:'COVER 1',front:'ODD',updatedAt:'b'};
   const patch=pickSnapAtomicPatch({coverage:'COVER 2'}, {},1,'2026-10-26T00:00:00Z');
   assert.deepEqual(findConflictingSnapFields(old,current,patch),['coverage']);
 });
 it('rejects concurrently changed structured classification evidence',()=>{
   const old={classificationEvidence:{front:{value:'ODD'}},qcStatus:'UPLOADED'};
   const newer={classificationEvidence:{front:{value:'EVEN'}},qcStatus:'UPLOADED'};
   const patch=pickSnapAtomicPatch({qcStatus:'LIMITED'},
     {front:{value:'ODD'}},1,'2026-10-26T00:00:00Z');
   assert.deepEqual(findConflictingSnapFields(old,newer,patch),['classificationEvidence']);
 });
 it('preserves precomputed server-derived down/distance bucket independently',()=>{
   const context={down:3,distance:7,downBucket:'3RD',
     distanceBucket:'LONG (7-10)',situationBucket:'3RD LONG (7-10)'};
   const p=pickSnapAtomicPatch({down:3,distance:7}, {},1,
     '2026-10-26T00:00:00Z',context);
   assert.equal(p.downBucket,'3RD');
   assert.equal(p.situationBucket,'3RD LONG (7-10)');
   assert.ok(!('manualSituation' in p));
 });
 it('rejects forging owner, snap ID or audit-lock fields through a general snap update',()=>{
   for(const key of ['ownerId','snapId','processingLock','processingLeaseEpoch']){
     assert.throws(()=>pickSnapAtomicPatch({[key]:null},{},1,
       '2026-10-26T00:00:00Z'),/VQC_SNAP_PROTECTED_FIELDS_IMMUTABLE/,key);
   }
 });
 it('rejects invalid evidence version or timestamp',()=>{
   assert.throws(()=>pickSnapAtomicPatch({}, {},0,'2026-10-26T00:00:00Z'),/INVALID/);
   assert.throws(()=>pickSnapAtomicPatch({}, {},1,'nonsense'),/INVALID/);
 });
 it('rejects overwriting lock via derived server situation patch',()=>{
   assert.throws(()=>pickSnapAtomicPatch({}, {},1,
     '2026-10-26T00:00:00Z',{processingLock:null}),/PROTECTED_FIELDS_IMMUTABLE/);
 });
 it('never mutates caller records',()=>{
   const old={status:'READY'},newer={status:'PROCESSING'};
   const next={status:'NEW'},before=JSON.stringify(next);
   const p=pickSnapAtomicPatch(next,{},1,'2026-10-26T00:00:00Z');
   findConflictingSnapFields(old,newer,p);
   assert.equal(JSON.stringify(next),before);
 });
 it('FirestoreRepository uses a full transaction and atomic patch-only updates',()=>{
   const file=readFileSync(new URL('../server/db/firestoreRepository.ts',import.meta.url),'utf8');
   const from=file.indexOf('public static async updateSnap(');
   const to=file.indexOf('public static async deleteSnapChildArtifacts',from);
   const method=file.slice(from,to);
   assert.match(method,/pickSnapAtomicPatch\(/);
   assert.match(method,/findConflictingSnapFields\(/);
   assert.match(method,/tx\.update\(ref,persisted\)/);
   assert.match(method,/VQC_SNAP_CONCURRENT_FIELD_EDIT/);
   assert.match(method,/validateLeaseOwner\(data,ownerId,leaseFence,Date\.now\(\)\)/);
   assert.doesNotMatch(method,/const persisted:Partial<SnapMaster>=\{\.\.\.mergedSnap\}/);
 });
});
