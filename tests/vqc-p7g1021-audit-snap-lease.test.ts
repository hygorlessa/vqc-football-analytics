import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {planLeaseAcquisition,validateLeaseOwner} from '../server/football/snapLeaseFenceP7G1021';
import type {SnapLeaseFence,LeaseSnapshot} from '../server/football/snapLeaseFenceP7G1021';

const NOW=1_800_000_000_000;
const A='a'.repeat(32),B='b'.repeat(32);
function snap():LeaseSnapshot{
 return {ownerId:'TENANT-A',evidenceVersion:4,processingLeaseEpoch:0,processingLock:null};
}
function lease(fence:SnapLeaseFence,at=NOW,expiry=NOW+60_000):LeaseSnapshot{
 return {ownerId:'TENANT-A',evidenceVersion:4,
   processingLeaseEpoch:fence.fenceEpoch,processingLock:{
     lockedBy:fence.lockedBy,leaseToken:fence.leaseToken,
     fenceEpoch:fence.fenceEpoch,expiresAt:new Date(expiry).toISOString()
   }};
}
const fence=(epoch=1,token=A):SnapLeaseFence=>({
 lockedBy:'WORKER-ONE',leaseToken:token,fenceEpoch:epoch,evidenceVersion:4
});
describe('P7-G10.21 Firestore audit per-snap fencing decisions',()=>{
 it('permits first acquisition only for the exact existing tenant',()=>{
   const p=planLeaseAcquisition(snap(),'TENANT-A','WORKER-ONE',NOW);
   assert.equal(p.accepted,true);
   if(p.accepted){
     assert.equal(p.renewal,false);assert.equal(p.fence.fenceEpoch,1);
     assert.equal(p.fence.evidenceVersion,4);
   }
   assert.equal(planLeaseAcquisition(snap(),'TENANT-B','WORKER-ONE',NOW).accepted,false);
   assert.equal(planLeaseAcquisition({...snap(),ownerId:undefined},'TENANT-A','WORKER-ONE',NOW).accepted,false);
   assert.equal(planLeaseAcquisition(undefined,'TENANT-A','WORKER-ONE',NOW).accepted,false);
 });
 it('refuses reentry by same worker name without a token',()=>{
   const p=planLeaseAcquisition(lease(fence()),'TENANT-A','WORKER-ONE',NOW);
   assert.equal(p.accepted,false);
   assert.equal(planLeaseAcquisition(lease(fence()),'TENANT-A','WORKER-TWO',NOW).accepted,false);
 });
 it('renews only with exact matching worker, token, epoch and evidence version',()=>{
   const current=lease(fence(7,A));
   assert.equal(planLeaseAcquisition(current,'TENANT-A','WORKER-ONE',NOW,fence(7,A)).accepted,true);
   assert.equal(planLeaseAcquisition(current,'TENANT-A','WORKER-ONE',NOW,fence(7,B)).accepted,false);
   assert.equal(planLeaseAcquisition(current,'TENANT-A','WORKER-ONE',NOW,fence(6,A)).accepted,false);
   assert.equal(planLeaseAcquisition(current,'TENANT-A','WORKER-TWO',NOW,fence(7,A)).accepted,false);
   assert.equal(planLeaseAcquisition({...current,evidenceVersion:5},'TENANT-A','WORKER-ONE',NOW,fence(7,A)).accepted,false);
 });
 it('never renews after expiry, even if same user or identical token',()=>{
   const old=lease(fence(),NOW,NOW-1);
   assert.equal(planLeaseAcquisition(old,'TENANT-A','WORKER-ONE',NOW,fence()).accepted,false);
   assert.equal(validateLeaseOwner(old,'TENANT-A',fence(),NOW),false);
   const newClaim=planLeaseAcquisition(old,'TENANT-A','WORKER-TWO',NOW);
   assert.equal(newClaim.accepted,true);
   if(newClaim.accepted)assert.equal(newClaim.fence.fenceEpoch,2);
 });
 it('a stale prior worker cannot remove a successor lease after expiry and acquisition',()=>{
   const later=lease({...fence(2,B),lockedBy:'WORKER-TWO'});
   assert.equal(validateLeaseOwner(later,'TENANT-A',fence(1,A),NOW),false);
   assert.equal(validateLeaseOwner(later,'TENANT-A',
     {...fence(2,B),lockedBy:'WORKER-TWO'},NOW),true);
 });
 it('guards changed owner, deleted document, changed evidence and invalid expiry',()=>{
   const x=lease(fence(3));
   assert.equal(validateLeaseOwner(x,'TENANT-B',fence(3),NOW),false);
   assert.equal(validateLeaseOwner(undefined,'TENANT-A',fence(3),NOW),false);
   assert.equal(validateLeaseOwner({...x,evidenceVersion:5},'TENANT-A',fence(3),NOW),false);
   assert.equal(validateLeaseOwner({...x,processingLock:{...x.processingLock!,expiresAt:'malformed'}},
     'TENANT-A',fence(3),NOW),false);
 });
 it('rejects counter rollback, malformed counters and exhausted epoch budget',()=>{
   const s=lease(fence(4));
   assert.equal(validateLeaseOwner({...s,processingLeaseEpoch:3},'TENANT-A',fence(4),NOW),false);
   assert.equal(planLeaseAcquisition({...snap(),processingLeaseEpoch:-1},'TENANT-A','W',NOW).accepted,false);
   assert.equal(planLeaseAcquisition({...snap(),processingLeaseEpoch:Number.MAX_SAFE_INTEGER},'TENANT-A','W',NOW).accepted,false);
 });
 it('legacy active locks deny new ownership until they expire',()=>{
   const s=snap();
   s.processingLock={lockedBy:'LEGACY',expiresAt:new Date(NOW+100_000).toISOString()};
   assert.equal(planLeaseAcquisition(s,'TENANT-A','LEGACY',NOW).accepted,false);
   assert.equal(planLeaseAcquisition(s,'TENANT-A','NEW',NOW+100_001).accepted,true);
 });
 it('source requires transactional update rather than merge-set that could recreate deleted snaps',()=>{
   const source=readFileSync(new URL('../server/db/firestoreRepository.ts',import.meta.url),'utf8');
   const start=source.indexOf('public static async updateSnap(');
   const end=source.indexOf('public static async deleteSnapChildArtifacts(',start);
   assert.ok(start>0&&end>start);
   const body=source.slice(start,end);
   assert.match(body,/runTransaction/);
   assert.match(body,/tx\.get\(docRef\)/);
   assert.match(body,/!fresh\.exists/);
   assert.match(body,/data\.ownerId!==ownerId/);
   assert.match(body,/validateLeaseOwner\(data,ownerId,leaseFence,Date\.now\(\)\)/);
   assert.match(body,/tx\.update\(docRef,persisted\)/);
   assert.doesNotMatch(body,/\.set\(persisted/);
 });
 it('source checks lease on renewals, after models return and before final release',()=>{
   const source=readFileSync(new URL('../server/services/auditVerificationService.ts',import.meta.url),'utf8');
   for(const stage of ['MEDIA','FILM_TAGGER','TACTICAL_ANALYST','QC_VALIDATOR'])
     assert.match(source,new RegExp(`acquireSnapLock\\(ownerId, snapId, '${stage}', lockOwner, fence\\)`));
   assert.ok((source.match(/await this\.assertSnapLease\(ownerId,snapId,fence\)/g)||[]).length>=3);
   assert.match(source,/if\(!await this\.releaseSnapLock\(ownerId,snapId,fence\)\)/);
   assert.doesNotMatch(source,/\.set\(\{ processingLock: null \}, \{ merge: true \}\)/);
 });
});
