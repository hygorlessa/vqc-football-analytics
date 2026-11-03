import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {
  developmentAdmissionSha256,signedInventoryMessage,signedReviewMessage,
  type InventoryManifestP7G109,type OfflineKeyRegistryP7G109,
  type ReviewApprovalP7G109,type SignedInventoryP7G109
} from '../server/football/signedDevelopmentAdmissionP7G109';
import type {OfflineDevelopmentAdmissionPacket} from '../server/football/offlineDevelopmentAdmissionP7G108';
import {
  planOfflineGovernanceDecision,offlineRegistrySha256,offlineOperatorPublicKeySha256,
  offlineGovernanceEventMessage,offlineGovernanceEventSha256,
  OFFLINE_GOVERNANCE_CONTRACT,OFFLINE_LEDGER_GENESIS_SHA256,
  type OfflineGovernanceAnchor,type OfflineGovernanceEvent,type OfflineGovernanceEventBody,
  type OfflineGovernanceRequest
} from '../server/football/offlineGovernanceLedgerP7G1010';

const key=()=>generateKeyPairSync('ed25519');
type EdKey=ReturnType<typeof key>;
const signB=(message:Buffer,k:EdKey)=>sign(null,message,k.privateKey).toString('base64');
function fixture(){
  const keys=[key(),key(),key(),key()];
  const registry:OfflineKeyRegistryP7G109=[
    {keyId:'custodian',reviewerUid:'custodian-uid',role:'DATASET_CUSTODIAN',
      publicKeyPem:keys[0].publicKey.export({format:'pem',type:'spki'}).toString(),revoked:false},
    {keyId:'security',reviewerUid:'reviewer-security',role:'SECURITY_REVIEWER',
      publicKeyPem:keys[1].publicKey.export({format:'pem',type:'spki'}).toString(),revoked:false},
    {keyId:'football',reviewerUid:'reviewer-football',role:'FOOTBALL_QC_REVIEWER',
      publicKeyPem:keys[2].publicKey.export({format:'pem',type:'spki'}).toString(),revoked:false}
  ];
  const manifest:InventoryManifestP7G109={
    contract:'VQC-P7G10.9-INVENTORY-01',inventoryId:'SYNTHETIC-001',generation:1,
    declaredCoverage:'FULL_CROSS_PARTITION_PLAY_LINEAGE',
    entries:[
      {ownerId:'O',gameId:'G',snapId:'snap-A',canonicalPlayId:'PLAY-A',
        sourceMediaSha256:'a'.repeat(64),partition:'DEVELOPMENT'},
      {ownerId:'O',gameId:'G',snapId:'snap-B',canonicalPlayId:'PLAY-B',
        sourceMediaSha256:'b'.repeat(64),partition:'HOLDOUT'}
    ]
  };
  const packet:OfflineDevelopmentAdmissionPacket={
    packetContract:'VQC-P7G10.8-DEVELOPMENT-ADMISSION-PACKET-01',
    ownerId:'O',gameId:'G',snapId:'snap-A',evidenceVersion:1,
    analysisRunId:'RUN-1',coachReviewerUid:'coach-uid',
    proposedPartition:'DEVELOPMENT',inventoryClassification:'DEVELOPMENT',
    inventorySnapshotSha256:developmentAdmissionSha256(manifest),
    sourceMediaSha256:'a'.repeat(64),trainingExposure:'KNOWN_DEVELOPMENT',
    independentlyReviewedBy:['reviewer-security','reviewer-football'],notes:'synthetic'
  };
  const signedInventory:SignedInventoryP7G109={
    manifest,signerKeyId:'custodian',
    signatureBase64:signB(signedInventoryMessage(manifest),keys[0])
  };
  const reviews:ReviewApprovalP7G109[]=[
    {keyId:'security',reviewerUid:'reviewer-security',
      role:'SECURITY_REVIEWER',decision:'RECOMMEND_DEVELOPMENT_ONLY',
      reviewedAt:'2026-10-25T12:00:00.000Z',signatureBase64:''},
    {keyId:'football',reviewerUid:'reviewer-football',
      role:'FOOTBALL_QC_REVIEWER',decision:'RECOMMEND_DEVELOPMENT_ONLY',
      reviewedAt:'2026-10-25T12:00:00.000Z',signatureBase64:''}
  ];
  const resign=()=>{
    packet.inventorySnapshotSha256=developmentAdmissionSha256(manifest);
    signedInventory.signatureBase64=signB(signedInventoryMessage(manifest),keys[0]);
    for(let i=0;i<2;i++)reviews[i].signatureBase64=signB(
      signedReviewMessage(developmentAdmissionSha256(packet),
        developmentAdmissionSha256(manifest),reviews[i]),keys[i+1]);
  };
  resign();
  const anchor:OfflineGovernanceAnchor={
    contract:OFFLINE_GOVERNANCE_CONTRACT,
    keyRegistrySha256:offlineRegistrySha256(registry),
    inventorySha256:developmentAdmissionSha256(manifest),
    operatorKeyId:'offline-record-operator',
    operatorPublicKeySha256:offlineOperatorPublicKeySha256(
      keys[3].publicKey.export({format:'pem',type:'spki'}).toString()),
    checkpointSequence:0,checkpointHeadSha256:OFFLINE_LEDGER_GENESIS_SHA256
  };
  const request:OfflineGovernanceRequest={
    action:'RECOMMEND_DEVELOPMENT',
    oneTimeNonceSha256:'d'.repeat(64),
    occurredAt:'2026-10-25T13:00:00.000Z'
  };
  const ledger:OfflineGovernanceEvent[]=[];
  const operatorPublicKeyPem=keys[3].publicKey.export({format:'pem',type:'spki'}).toString();
  const params=()=>({packet,signedInventory,reviews,keyRegistry:registry,
    trustedAnchor:anchor,operatorPublicKeyPem,ledger,request});
  const plan=()=>planOfflineGovernanceDecision(params());
  const append=(body:OfflineGovernanceEventBody)=>{
    const signatureBase64=signB(offlineGovernanceEventMessage(body),keys[3]);
    const event:OfflineGovernanceEvent={body,signatureBase64,
      eventHashSha256:offlineGovernanceEventSha256({body,signatureBase64})};
    ledger.push(event);anchor.checkpointSequence=ledger.length;
    anchor.checkpointHeadSha256=event.eventHashSha256;
    return event;
  };
  return {keys,registry,manifest,packet,signedInventory,reviews,resign,
    anchor,request,ledger,plan,params,append};
}

describe('P7-G10.10 offline governance replay/tamper-proof plan',()=>{
  it('yields unsigned pending event, never grants Firestore admission',()=>{
    const x=fixture(),p=x.plan();
    assert.equal(p.status,'PENDING_EXTERNAL_OPERATOR_SIGNATURE');
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')return;
    assert.equal(p.plannedEvent.sequence,1);
    assert.equal(p.plannedEvent.previousEventHashSha256,OFFLINE_LEDGER_GENESIS_SHA256);
    assert.equal(p.plannedEvent.operatorKeyId,'offline-record-operator');
    assert.ok(!('signatureBase64' in p.plannedEvent));
    assert.ok(!('approvedAt' in p.plannedEvent));
  });
  it('requires an external registry anchor, not caller-provided arbitrary keys',()=>{
    const x=fixture();x.anchor.keyRegistrySha256='f'.repeat(64);
    assert.deepEqual(x.plan().status,'REJECTED');
    const y=fixture();y.registry[0].revoked=true;
    assert.equal(y.plan().status,'REJECTED');
  });
  it('cannot change a trusted operator key, even with its own new signature',()=>{
    const x=fixture(),replacement=key();
    x.params().operatorPublicKeyPem=replacement.publicKey.export({format:'pem',type:'spki'}).toString();
    const q=x.params();
    q.operatorPublicKeyPem=replacement.publicKey.export({format:'pem',type:'spki'}).toString();
    assert.deepEqual(planOfflineGovernanceDecision(q).status,'REJECTED');
  });
  it('binds manifest generation to independently pinned inventory fingerprint',()=>{
    const x=fixture();x.manifest.generation=2;x.resign();
    assert.equal(x.plan().status,'REJECTED');
  });
  it('rejects same nonce after a signed event was externally checkpointed',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append(p.plannedEvent);
    assert.equal(x.plan().status,'REJECTED');
    assert.equal(x.plan().code,'REPLAYED_AUTHORIZATION_NONCE');
  });
  it('rejects a new nonce for a previously recommended snap',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append(p.plannedEvent);
    x.request.oneTimeNonceSha256='e'.repeat(64);
    assert.equal(x.plan().code,'DUPLICATE_OR_PREVIOUSLY_REVOKED_SAMPLE');
  });
  it('requires a current exact signed review for revocation',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append(p.plannedEvent);
    x.request.action='REVOKE_RECOMMENDATION';
    x.request.oneTimeNonceSha256='e'.repeat(64);
    x.request.occurredAt='2026-10-25T14:00:00.000Z';
    const rev=x.plan();
    assert.equal(rev.status,'PENDING_EXTERNAL_OPERATOR_SIGNATURE');
    if(rev.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')return;
    x.append(rev.plannedEvent);
    x.request.oneTimeNonceSha256='f'.repeat(64);
    x.request.occurredAt='2026-10-25T15:00:00.000Z';
    assert.equal(x.plan().code,'NO_ACTIVE_MATCHING_RECOMMENDATION_TO_REVOKE');
    x.request.action='RECOMMEND_DEVELOPMENT';
    assert.equal(x.plan().code,'DUPLICATE_OR_PREVIOUSLY_REVOKED_SAMPLE');
  });
  it('rejects a revocation without any prior recorded recommendation',()=>{
    const x=fixture();x.request.action='REVOKE_RECOMMENDATION';
    assert.equal(x.plan().code,'NO_ACTIVE_MATCHING_RECOMMENDATION_TO_REVOKE');
  });
  it('rejects modifying a signed event field after checkpointing',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append(p.plannedEvent);
    x.ledger[0].body.occurredAt='2026-10-25T12:00:00.000Z';
    x.request.oneTimeNonceSha256='e'.repeat(64);
    assert.equal(x.plan().code,'INVALID_AUDIT_SIGNATURE_OR_HASH');
  });
  it('rejects missing or stale anchored checkpoint (rollback attack)',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append(p.plannedEvent);
    x.ledger.splice(0,1);
    assert.equal(x.plan().code,'TRUSTED_CHECKPOINT_MISMATCH');
  });
  it('rejects altered trusted head even if the event itself is signed',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append(p.plannedEvent);
    x.anchor.checkpointHeadSha256='f'.repeat(64);
    assert.equal(x.plan().code,'TRUSTED_CHECKPOINT_MISMATCH');
  });
  it('rejects reusing a previously seen nonce with altered identity',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append(p.plannedEvent);
    // Replay in append-only history rather than just resubmitting same request.
    const replay={...p.plannedEvent,sequence:2,
      previousEventHashSha256:x.anchor.checkpointHeadSha256,
      occurredAt:'2026-10-25T14:00:00.000Z'};
    x.append(replay);
    x.request.oneTimeNonceSha256='e'.repeat(64);
    assert.equal(x.plan().code,'REPLAYED_AUDIT_NONCE');
  });
  it('rejects a chain that is signed but out of sequence',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append({...p.plannedEvent,sequence:5});
    assert.equal(x.plan().code,'BROKEN_AUDIT_CHAIN');
  });
  it('rejects reversal of audit timestamps, without relying on wall-clock access',()=>{
    const x=fixture(),p=x.plan();
    if(p.status!=='PENDING_EXTERNAL_OPERATOR_SIGNATURE')throw Error('fixture');
    x.append(p.plannedEvent);
    x.request.oneTimeNonceSha256='e'.repeat(64);
    x.request.occurredAt='2026-10-25T12:00:00.000Z';
    assert.equal(x.plan().code,'NON_MONOTONIC_AUDIT_TIME');
  });
  it('cannot turn any HOLDOUT or UNKNOWN record into a recommendation',()=>{
    for(const part of ['HOLDOUT','UNKNOWN'] as const){
      const x=fixture();x.manifest.entries[0].partition=part;x.resign();
      x.anchor.inventorySha256=developmentAdmissionSha256(x.manifest);
      assert.equal(x.plan().status,'REJECTED');
    }
  });
  it('leaves inputs unchanged: pure planning only',()=>{
    const x=fixture(),initial=JSON.stringify(x.params());
    const p=x.plan();
    assert.equal(p.status,'PENDING_EXTERNAL_OPERATOR_SIGNATURE');
    assert.equal(JSON.stringify(x.params()),initial);
    assert.equal(x.ledger.length,0);
  });
});
