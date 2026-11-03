import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {screenDevelopmentAdmissionPacket} from '../server/football/offlineDevelopmentAdmissionP7G108';

const fixture=()=>({
 packetContract:'VQC-P7G10.8-DEVELOPMENT-ADMISSION-PACKET-01',
 proposedPartition:'DEVELOPMENT',
 snapId:'SYNTHETIC-SNAP-01',gameId:'SYNTHETIC-GAME',ownerId:'SYNTHETIC-OWNER',
 evidenceVersion:4,analysisRunId:'SYNTHETIC-RUN',
 coachReviewerUid:'COACH-A',
 sourceMediaSha256:'a'.repeat(64),
 inventorySnapshotSha256:'b'.repeat(64),
 inventoryClassification:'DEVELOPMENT',
 independentlyReviewedBy:['REVIEWER-B','REVIEWER-C'],
 trainingExposure:'KNOWN_DEVELOPMENT',
 notes:'SYNTHETIC ONLY'
});
describe('P7-G10.8 offline development-only admission screening',()=>{
 it('never returns APPROVED or creates a trusted server attestation',()=>{
   assert.deepEqual(screenDevelopmentAdmissionPacket(fixture()),{
     status:'PENDING_TRUSTED_PROVISIONING',
     reasons:['MANUAL_SIGNOFF_REQUIRED','NO_FIRESTORE_AUTHORITY','CROSS_DATASET_LEAKAGE_CHECK_REQUIRED']
   });
 });
 it('rejects HOLDOUT even if proposed partition claims DEVELOPMENT',()=>{
   const x=fixture();x.inventoryClassification='HOLDOUT';
   assert.equal(screenDevelopmentAdmissionPacket(x).status,'REJECTED');
 });
 it('rejects explicitly reserved evaluation material',()=>{
   const x=fixture();x.trainingExposure='RESERVED_EVALUATION';
   assert.equal(screenDevelopmentAdmissionPacket(x).status,'REJECTED');
 });
 it('rejects missing snapshot provenance or unknown classification',()=>{
   const x=fixture();x.inventorySnapshotSha256=null as any;
   assert.equal(screenDevelopmentAdmissionPacket(x).status,'REJECTED');
   const y=fixture();y.inventoryClassification='UNVERIFIED';
   assert.equal(screenDevelopmentAdmissionPacket(y).status,'REJECTED');
 });
 it('requires independent dual review, not coach self-review',()=>{
   const x=fixture();x.independentlyReviewedBy=['REVIEWER-B','REVIEWER-B'];
   assert.equal(screenDevelopmentAdmissionPacket(x).status,'REJECTED');
   const y=fixture();y.independentlyReviewedBy=['COACH-A','REVIEWER-B'];
   assert.equal(screenDevelopmentAdmissionPacket(y).status,'REJECTED');
 });
 it('rejects extra fields and invalid media SHA without any inference',()=>{
   assert.equal(screenDevelopmentAdmissionPacket({...fixture(),approve:true}).status,'REJECTED');
   assert.equal(screenDevelopmentAdmissionPacket({...fixture(),sourceMediaSha256:'synthetic'}).status,'REJECTED');
 });
});
