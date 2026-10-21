import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyS2Environment, verifyS2Owners, assertS2OwnedDocument,
  S2_PROJECT, S2_PROJECT_NUMBER, S2_EMULATOR_PROJECT, S2_CONFIRMATION
} from '../server/staging/s2ScopedFirestore';

const live=()=>({
 VQC_ENVIRONMENT:'staging',GCP_PROJECT_ID:S2_PROJECT,
 GOOGLE_CLOUD_PROJECT:S2_PROJECT,GCP_PROJECT_NUMBER:S2_PROJECT_NUMBER,
 VQC_S2_LIVE_WRITE_CONFIRM:S2_CONFIRMATION
});
const emu=()=>({
 GCP_PROJECT_ID:S2_EMULATOR_PROJECT,GOOGLE_CLOUD_PROJECT:S2_EMULATOR_PROJECT,
 FIRESTORE_EMULATOR_HOST:'127.0.0.1:8085'
});
test('S2 refuses production or missing staging identity',()=>{
 assert.doesNotThrow(()=>verifyS2Environment(live(),'live'));
 for(const env of [
  {...live(),GCP_PROJECT_ID:'analise-de-videos-vqc'},
  {...live(),GOOGLE_CLOUD_PROJECT:'analise-de-videos-vqc'},
  {...live(),GCP_PROJECT_NUMBER:'706973594445'},
  {...live(),VQC_ENVIRONMENT:'production'},
  {...live(),VQC_S2_LIVE_WRITE_CONFIRM:''},
  {...live(),FIRESTORE_EMULATOR_HOST:'127.0.0.1:8085'},
  {...live(),GOOGLE_APPLICATION_CREDENTIALS:'/tmp/key.json'},
  {...live(),CI:'true'},
  {...live(),FIREBASE_PROJECT_ID:'analise-de-videos-vqc'}
 ])assert.throws(()=>verifyS2Environment(env,'live'),/VQC_S2_BLOCKED/);
});
test('S2 requires only isolated local emulators and synthetic project',()=>{
 assert.doesNotThrow(()=>verifyS2Environment(emu(),'emulator'));
 for(const env of [
  {...emu(),FIRESTORE_EMULATOR_HOST:'firestore.googleapis.com:443'},
  {...emu(),GCP_PROJECT_ID:S2_PROJECT},
  {...emu(),VQC_S2_LIVE_WRITE_CONFIRM:S2_CONFIRMATION},
  {...emu(),GOOGLE_APPLICATION_CREDENTIALS:'c:\\prod.json'},
  {...emu(),VQC_ENVIRONMENT:'staging'}
 ])assert.throws(()=>verifyS2Environment(env,'emulator'),/VQC_S2_BLOCKED/);
});
test('S2 never accepts duplicate users or unsafe Firestore path fragments',()=>{
 assert.doesNotThrow(()=>verifyS2Owners({a:'coach_12345',b:'coach_67890'}));
 for(const owners of [
  {a:'same-user',b:'same-user'},
  {a:'users/one',b:'users/two'},
  {a:'',b:'coach_12345'},
  {a:'coach_12345',b:'..'}
 ])assert.throws(()=>verifyS2Owners(owners),/VQC_S2_BLOCKED/);
});
test('S2 cleanup provenance rejects mismatched owners or forged markers',()=>{
 const doc={gameId:'vqc_s2_abc_a',ownerId:'coach_12345',s2RunId:'abc',s2Synthetic:true,version:1};
 assert.doesNotThrow(()=>assertS2OwnedDocument(doc,'vqc_s2_abc_a','abc','coach_12345'));
 for(const changed of [{...doc,ownerId:'coach_67890'},{...doc,s2Synthetic:false},{...doc,gameId:'other'},{...doc,s2RunId:'else'}]){
  assert.throws(()=>assertS2OwnedDocument(changed,doc.gameId,doc.s2RunId,doc.ownerId),/VQC_S2_BLOCKED/);
 }
});
