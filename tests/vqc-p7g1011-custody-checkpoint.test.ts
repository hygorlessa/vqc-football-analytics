import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {
 verifyIndependentlyPinnedCustody,offlineCustodyCheckpointMessage,
 offlineCustodyPublicKeySha256,OFFLINE_CUSTODY_CONTRACT,
 type OfflinePinnedCustodyRoot,type OfflineSignedCheckpoint
} from '../server/football/offlinePinnedCustodyP7G1011';
import {
 offlineRegistrySha256,offlineOperatorPublicKeySha256,
 OFFLINE_GOVERNANCE_CONTRACT,OFFLINE_LEDGER_GENESIS_SHA256
} from '../server/football/offlineGovernanceLedgerP7G1010';
import type {OfflineKeyRegistryP7G109} from '../server/football/signedDevelopmentAdmissionP7G109';
import {assessDevelopmentPartitionAttestation} from '../server/football/formationDatasetGateP7G106Audit';

const key=()=>generateKeyPairSync('ed25519');
function fixture(){
  const keys=Array.from({length:5},()=>key());
  const publicPem=(i:number)=>keys[i].publicKey.export({format:'pem',type:'spki'}).toString();
  const registry:OfflineKeyRegistryP7G109=[
    {keyId:'inventory-custodian',reviewerUid:'inventory-uid',
      role:'DATASET_CUSTODIAN',publicKeyPem:publicPem(0),revoked:false},
    {keyId:'security-reviewer',reviewerUid:'security-uid',
      role:'SECURITY_REVIEWER',publicKeyPem:publicPem(1),revoked:false},
    {keyId:'football-reviewer',reviewerUid:'football-uid',
      role:'FOOTBALL_QC_REVIEWER',publicKeyPem:publicPem(2),revoked:false}
  ];
  const anchor={
    contract:OFFLINE_GOVERNANCE_CONTRACT,
    keyRegistrySha256:offlineRegistrySha256(registry),
    inventorySha256:'a'.repeat(64),
    operatorKeyId:'operator-independent',
    operatorPublicKeySha256:offlineOperatorPublicKeySha256(publicPem(3)),
    checkpointSequence:0,
    checkpointHeadSha256:OFFLINE_LEDGER_GENESIS_SHA256
  } as const;
  const root:OfflinePinnedCustodyRoot={
    contract:OFFLINE_CUSTODY_CONTRACT,
    epoch:1,custodyKeyId:'checkpoint-independent',
    custodyPublicKeySha256:offlineCustodyPublicKeySha256(publicPem(4)),
    operatorKeyId:anchor.operatorKeyId,
    operatorPublicKeySha256:anchor.operatorPublicKeySha256,
    keyRegistrySha256:anchor.keyRegistrySha256,
    inventorySha256:anchor.inventorySha256,
    expectedSequence:anchor.checkpointSequence,
    expectedHeadSha256:anchor.checkpointHeadSha256
  };
  const checkpoint:OfflineSignedCheckpoint={
    contract:OFFLINE_CUSTODY_CONTRACT,epoch:1,custodyKeyId:root.custodyKeyId,
    observedAt:'2026-10-25T14:00:00.000Z',anchor, custodySignatureBase64:''
  };
  const resign=()=>{
    const {custodySignatureBase64,...data}=checkpoint;
    checkpoint.custodySignatureBase64=sign(
      null,offlineCustodyCheckpointMessage(data),keys[4].privateKey).toString('base64');
  };
  resign();
  const input=()=>({
    trustedRoot:root,signedCheckpoint:checkpoint,
    custodyPublicKeyPem:publicPem(4),
    operatorPublicKeyPem:publicPem(3),
    reviewKeyRegistry:registry
  });
  const verify=()=>verifyIndependentlyPinnedCustody(input());
  return {keys,registry,root,checkpoint,resign,input,verify,publicPem};
}
describe('P7-G10.11 externally pinned custody — offline only',()=>{
 it('verifies one synthetic out-of-band pinned checkpoint, grants nothing',()=>{
   const x=fixture();const r=x.verify();
   assert.equal(r.status,'PINNED_CHECKPOINT_VERIFIED_OFFLINE');
   assert.deepEqual(r.auditedAnchor,x.checkpoint.anchor);
   assert.ok(!('attestation' in r));
   assert.ok(!('approvedAt' in r));
 });
 it('rejects untrusted roots or missing checkpoint entirely',()=>{
   const x=fixture();
   assert.equal(verifyIndependentlyPinnedCustody({...x.input(),trustedRoot:{}}).status,'REJECTED');
   assert.equal(verifyIndependentlyPinnedCustody({...x.input(),signedCheckpoint:null}).status,'REJECTED');
 });
 it('rejects tampered checkpoint even when the root retains a valid digest',()=>{
   const x=fixture();x.checkpoint.observedAt='2026-10-25T15:00:00.000Z';
   assert.equal(x.verify().reason,'CUSTODY_CHECKPOINT_SIGNATURE_INVALID');
 });
 it('rejects unpinned future or earlier checkpoint epoch',()=>{
   const x=fixture();x.checkpoint.epoch=2;x.resign();
   assert.equal(x.verify().reason,'ROOT_CHECKPOINT_OR_KEY_PIN_MISMATCH');
 });
 it('rejects rollback to older chain head and sequence',()=>{
   const x=fixture();x.root.expectedSequence=3;x.root.expectedHeadSha256='f'.repeat(64);
   assert.equal(x.verify().reason,'ROOT_CHECKPOINT_OR_KEY_PIN_MISMATCH');
 });
 it('rejects a key whose PEM was silently replaced by a collaborator',()=>{
   const x=fixture();
   const replacement=key().publicKey.export({format:'pem',type:'spki'}).toString();
   assert.equal(verifyIndependentlyPinnedCustody({...x.input(),
     custodyPublicKeyPem:replacement}).status,'REJECTED');
 });
 it('rejects role reuse: custody key is operator key',()=>{
   const x=fixture();const inp=x.input();
   x.root.custodyPublicKeySha256=x.root.operatorPublicKeySha256;
   inp.custodyPublicKeyPem=inp.operatorPublicKeyPem;
   x.resign();
   assert.equal(verifyIndependentlyPinnedCustody(inp).reason,
     'CUSTODY_OPERATOR_REVIEW_KEYS_NOT_INDEPENDENT');
 });
 it('rejects shared custody key with any inventory or reviewer key',()=>{
   const x=fixture();
   const inp=x.input();
   x.root.custodyPublicKeySha256=offlineCustodyPublicKeySha256(x.publicPem(1));
   inp.custodyPublicKeyPem=x.publicPem(1);
   assert.equal(verifyIndependentlyPinnedCustody(inp).reason,
     'CUSTODY_OPERATOR_REVIEW_KEYS_NOT_INDEPENDENT');
 });
 it('rejects unsanctioned key-registry mutation, including revocation',()=>{
   const x=fixture();x.registry[1].revoked=true;
   assert.equal(x.verify().reason,'UNTRUSTED_OR_CHANGED_KEY_REGISTRY');
 });
 it('rejects different inventory pin even with a valid original checkpoint signature',()=>{
   const x=fixture();x.root.inventorySha256='c'.repeat(64);
   assert.equal(x.verify().reason,'ROOT_CHECKPOINT_OR_KEY_PIN_MISMATCH');
 });
 it('rejects operator public key substitution',()=>{
   const x=fixture();const q=x.input();q.operatorPublicKeyPem=key().publicKey
     .export({format:'pem',type:'spki'}).toString();
   assert.equal(verifyIndependentlyPinnedCustody(q).status,'REJECTED');
 });
 it('does not mutate the inputs or read real Firestore records',()=>{
   const x=fixture();const original=JSON.stringify(x.input());
   const r=x.verify();assert.equal(r.status,'PINNED_CHECKPOINT_VERIFIED_OFFLINE');
   assert.equal(JSON.stringify(x.input()),original);
 });
 it('cannot override the independent server-only admission gate',()=>{
   const x=fixture();assert.equal(x.verify().status,'PINNED_CHECKPOINT_VERIFIED_OFFLINE');
   const fakeSnap={
     snapId:'SYNTHETIC-001',gameId:'SYNTHETIC-G',ownerId:'SYNTHETIC-O',
     evidenceVersion:1,currentAnalysisRunId:'SYNTHETIC-R'
   };
   assert.equal(assessDevelopmentPartitionAttestation(
     fakeSnap as any,'SYNTHETIC-O','SYNTHETIC-COACH',null).ok,false);
 });
});
