import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {
  reviewSignedDevelopmentAdmission,developmentAdmissionSha256,
  signedInventoryMessage,signedReviewMessage,
  type InventoryManifestP7G109,type ReviewApprovalP7G109,
  type OfflineKeyRegistryP7G109,type SignedInventoryP7G109
} from '../server/football/signedDevelopmentAdmissionP7G109';
import type {OfflineDevelopmentAdmissionPacket} from '../server/football/offlineDevelopmentAdmissionP7G108';

type Key=ReturnType<typeof generateKeyPairSync<'ed25519'>>;
const signer=()=>generateKeyPairSync('ed25519');
const signature=(message:Buffer,key:Key)=>
  sign(null,message,key.privateKey).toString('base64');
const fixture=()=>{
  const keys=[signer(),signer(),signer()];
  const registry:OfflineKeyRegistryP7G109=[
    {keyId:'CUSTODIAN',reviewerUid:'CUSTODIAN-A',role:'DATASET_CUSTODIAN',
      revoked:false,publicKeyPem:keys[0].publicKey.export({format:'pem',type:'spki'}).toString()},
    {keyId:'AUDITOR',reviewerUid:'INDEPENDENT-B',role:'SECURITY_REVIEWER',
      revoked:false,publicKeyPem:keys[1].publicKey.export({format:'pem',type:'spki'}).toString()},
    {keyId:'QC',reviewerUid:'INDEPENDENT-C',role:'FOOTBALL_QC_REVIEWER',
      revoked:false,publicKeyPem:keys[2].publicKey.export({format:'pem',type:'spki'}).toString()}
  ];
  const manifest:InventoryManifestP7G109={
    contract:'VQC-P7G10.9-INVENTORY-01',inventoryId:'SYNTHETIC-SEALED-01',
    generation:1,declaredCoverage:'FULL_CROSS_PARTITION_PLAY_LINEAGE',
    entries:[{ownerId:'O',gameId:'G',snapId:'SNAP-A',
      canonicalPlayId:'PLAY-A',sourceMediaSha256:'a'.repeat(64),partition:'DEVELOPMENT'},
      {ownerId:'O',gameId:'G',snapId:'SNAP-PROTECTED',
        canonicalPlayId:'PLAY-PROTECTED',sourceMediaSha256:'b'.repeat(64),partition:'HOLDOUT'},
      {ownerId:'O',gameId:'G',snapId:'SNAP-GOLD-METADATA',
        canonicalPlayId:'PLAY-GOLD',sourceMediaSha256:'c'.repeat(64),partition:'GOLD'}]
  };
  const packet:OfflineDevelopmentAdmissionPacket={
    packetContract:'VQC-P7G10.8-DEVELOPMENT-ADMISSION-PACKET-01',
    proposedPartition:'DEVELOPMENT',
    ownerId:'O',gameId:'G',snapId:'SNAP-A',
    evidenceVersion:2,analysisRunId:'RUN-2',coachReviewerUid:'COACH-A',
    sourceMediaSha256:'a'.repeat(64),
    inventorySnapshotSha256:developmentAdmissionSha256(manifest),
    inventoryClassification:'DEVELOPMENT',
    independentlyReviewedBy:['INDEPENDENT-B','INDEPENDENT-C'],
    trainingExposure:'KNOWN_DEVELOPMENT',notes:'SYNTHETIC ONLY'
  };
  const inventory:SignedInventoryP7G109={
    manifest,signerKeyId:'CUSTODIAN',
    signatureBase64:signature(signedInventoryMessage(manifest),keys[0])
  };
  const reviews:ReviewApprovalP7G109[]=[
    {keyId:'AUDITOR',reviewerUid:'INDEPENDENT-B',
      role:'SECURITY_REVIEWER',decision:'RECOMMEND_DEVELOPMENT_ONLY',
      reviewedAt:'2026-10-25T00:00:00.000Z',signatureBase64:''},
    {keyId:'QC',reviewerUid:'INDEPENDENT-C',
      role:'FOOTBALL_QC_REVIEWER',decision:'RECOMMEND_DEVELOPMENT_ONLY',
      reviewedAt:'2026-10-25T00:00:00.000Z',signatureBase64:''}
  ];
  const resign=()=>{
    inventory.signatureBase64=signature(signedInventoryMessage(manifest),keys[0]);
    packet.inventorySnapshotSha256=developmentAdmissionSha256(manifest);
    const packetHash=developmentAdmissionSha256(packet);
    const inventoryHash=developmentAdmissionSha256(manifest);
    for(let i=0;i<2;i++){
      reviews[i].signatureBase64=signature(
        signedReviewMessage(packetHash,inventoryHash,reviews[i]),keys[i+1]);
    }
  };
  resign();
  const review=()=>reviewSignedDevelopmentAdmission(packet,inventory,reviews,registry);
  return {keys,registry,manifest,packet,inventory,reviews,resign,review};
};
describe('P7-G10.9 independently signed offline development admission',()=>{
  it('returns pending, never a trusted APPROVED attestation',()=>{
    const f=fixture(),v=f.review();
    assert.equal(v.status,'PENDING_AUTHORIZED_PROVISIONING');
    assert.match(v.reviewFingerprintSha256!,/^[a-f0-9]{64}$/);
    assert.ok(v.reasons.includes('NO_FIRESTORE_WRITE_AUTHORITY'));
  });
  it('produces a stable fingerprint across reordered manifest object keys',()=>{
    const f=fixture(),v=f.review();
    assert.equal(v.status,'PENDING_AUTHORIZED_PROVISIONING');
    assert.equal(developmentAdmissionSha256({b:1,a:2}),developmentAdmissionSha256({a:2,b:1}));
  });
  it('rejects inventory whose manifest changes after custodian signature',()=>{
    const f=fixture();f.manifest.entries[0].canonicalPlayId='PLAY-TAMPERED';
    assert.equal(f.review().status,'REJECTED');
  });
  it('rejects a stale packet snapshot digest after valid re-signing',()=>{
    const f=fixture();f.packet.inventorySnapshotSha256='f'.repeat(64);
    f.inventory.signatureBase64=signature(signedInventoryMessage(f.manifest),f.keys[0]);
    assert.equal(f.review().status,'REJECTED');
  });
  it('rejects explicitly protected HOLDOUT and GOLD candidates',()=>{
    for(const partition of ['HOLDOUT','GOLD'] as const){
      const f=fixture();f.manifest.entries[0].partition=partition;f.resign();
      assert.equal(f.review().status,'REJECTED',partition);
    }
  });
  it('rejects copied media digest in another snap regardless of its partition',()=>{
    const f=fixture();f.manifest.entries[1].sourceMediaSha256='a'.repeat(64);
    f.resign();
    assert.deepEqual(f.review().reasons,['CROSS_PARTITION_OR_DUPLICATE_PLAY_LINEAGE']);
  });
  it('rejects same-play transcodes with distinct content digest and snap ID',()=>{
    const f=fixture();f.manifest.entries[1].canonicalPlayId='PLAY-A';
    f.resign();assert.equal(f.review().status,'REJECTED');
  });
  it('rejects multiple development entries that refer to the same play',()=>{
    const f=fixture();f.manifest.entries[1].partition='DEVELOPMENT';
    f.manifest.entries[1].canonicalPlayId='PLAY-A';
    f.resign();assert.equal(f.review().status,'REJECTED');
  });
  it('rejects ambiguous inventory entries with the same snap ID',()=>{
    const f=fixture();f.manifest.entries[1].snapId='SNAP-A';
    f.resign();assert.deepEqual(f.review().reasons,['INVENTORY_SNAP_MISSING_OR_AMBIGUOUS']);
  });
  it('rejects unknown source instead of defaulting to DEVELOPMENT',()=>{
    const f=fixture();f.manifest.entries[0].partition='UNKNOWN';
    f.resign();assert.equal(f.review().status,'REJECTED');
  });
  it('rejects a coach choosing HOLDOUT, reserved data or missing approval',()=>{
    const f=fixture();f.packet.proposedPartition='HOLDOUT';f.resign();
    assert.equal(f.review().status,'REJECTED');
    const g=fixture();g.packet.trainingExposure='RESERVED_EVALUATION';g.resign();
    assert.equal(g.review().status,'REJECTED');
  });
  it('rejects tampered reviewer signature or role substitution',()=>{
    const f=fixture();f.reviews[0].signatureBase64=f.reviews[1].signatureBase64;
    assert.equal(f.review().status,'REJECTED');
    const g=fixture();g.reviews[1].role='SECURITY_REVIEWER';
    assert.equal(g.review().status,'REJECTED');
  });
  it('requires actual signatures to match the two reviewers claimed in packet',()=>{
    const f=fixture();f.packet.independentlyReviewedBy=['SOMEONE-ELSE','INDEPENDENT-C'];
    f.resign();assert.equal(f.review().status,'REJECTED');
  });
  it('rejects revoked signers even if their signatures are valid',()=>{
    const f=fixture();f.registry[1].revoked=true;
    assert.equal(f.review().status,'REJECTED');
  });
  it('rejects two distinct signer IDs sharing one public key',()=>{
    const f=fixture();f.registry[2].publicKeyPem=f.registry[1].publicKeyPem;
    assert.deepEqual(f.review().reasons,['SHARED_APPROVER_PUBLIC_KEY']);
  });
  it('rejects a duplicate reviewer even with valid-shaped signature',()=>{
    const f=fixture();f.reviews[1].reviewerUid=f.reviews[0].reviewerUid;
    assert.equal(f.review().status,'REJECTED');
  });
  it('rejects unsigned or invalid key registry without a trust fallback',()=>{
    const f=fixture();assert.equal(
      reviewSignedDevelopmentAdmission(f.packet,f.inventory,f.reviews,[]).status,'REJECTED');
    f.registry[0].publicKeyPem='not-a-public-key';
    assert.equal(f.review().status,'REJECTED');
  });
  it('does not mutate input objects or produce any signed provisioning credential',()=>{
    const f=fixture(),before=JSON.stringify({
      packet:f.packet,inventory:f.inventory,reviews:f.reviews,registry:f.registry
    });
    const result=f.review();assert.equal(result.status,'PENDING_AUTHORIZED_PROVISIONING');
    assert.equal(JSON.stringify({packet:f.packet,inventory:f.inventory,
      reviews:f.reviews,registry:f.registry}),before);
    assert.ok(!('approvedAt' in result));assert.ok(!('attestation' in result));
  });
});
