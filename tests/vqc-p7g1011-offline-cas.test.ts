import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {
 SyntheticOnlyCasSandbox
} from '../tools/p7g1011/offlineCasSimulator';
import {
  offlineGovernanceEventMessage,offlineGovernanceEventSha256,
  offlineOperatorPublicKeySha256,
  OFFLINE_GOVERNANCE_CONTRACT
} from '../server/football/offlineGovernanceLedgerP7G1010';

function fixture(){
  const pair=generateKeyPairSync('ed25519');
  const pem=pair.publicKey.export({format:'pem',type:'spki'}).toString();
  const store=new SyntheticOnlyCasSandbox(pem,offlineOperatorPublicKeySha256(pem));
  const create=(seq:number,previous:string,caseId:string,nonce:string,
    action:'RECOMMEND_DEVELOPMENT'|'REVOKE_RECOMMENDATION'='RECOMMEND_DEVELOPMENT')=>{
    const body={
      contract:OFFLINE_GOVERNANCE_CONTRACT,sequence:seq,previousEventHashSha256:previous,
      action,caseSha256:caseId.repeat(64),canonicalPlaySha256:'b'.repeat(64),
      mediaIdentitySha256:'c'.repeat(64),reviewFingerprintSha256:'d'.repeat(64),
      keyRegistrySha256:'e'.repeat(64),inventorySha256:'f'.repeat(64),
      operatorKeyId:'SYNTHETIC-OPERATOR',
      oneTimeNonceSha256:nonce.repeat(64),
      occurredAt:'2026-10-26T00:00:00.000Z'
    };
    const signatureBase64=sign(null,offlineGovernanceEventMessage(body),
      pair.privateKey).toString('base64');
    const signedEvent={body,signatureBase64,
      eventHashSha256:offlineGovernanceEventSha256({body,signatureBase64})};
    return {body,signedEvent};
  };
  return {store,pem,create};
}

describe('P7-G10.11 synthetic-only atomic CAS and concurrency',()=>{
  it('accepts a single correct signed event in memory, not an approval grant',()=>{
    const x=fixture(),expected=x.store.snapshot();
    const p=x.create(1,expected.headSha256,'a','1');
    const r=x.store.attempt({expected,plannedEvent:p.body,signedEvent:p.signedEvent});
    assert.equal(r.status,'SIMULATED_COMMIT');
    assert.equal(r.code,'SYNTHETIC_ONLY_NOT_A_GRANT');
    assert.equal(r.snapshot.sequence,1);
  });
  it('rejects a simultaneous second request after another won the CAS',()=>{
    const x=fixture(),shared=x.store.snapshot();
    const one=x.create(1,shared.headSha256,'a','1');
    const two=x.create(1,shared.headSha256,'2','2');
    assert.equal(x.store.attempt({expected:shared,plannedEvent:one.body,signedEvent:one.signedEvent}).status,'SIMULATED_COMMIT');
    assert.equal(x.store.attempt({expected:shared,plannedEvent:two.body,signedEvent:two.signedEvent}).code,'STALE_CONCURRENT_CHECKPOINT');
  });
  it('rejects replayed nonce under a new sequence',()=>{
    const x=fixture(),base=x.store.snapshot();
    const first=x.create(1,base.headSha256,'a','1');
    x.store.attempt({expected:base,plannedEvent:first.body,signedEvent:first.signedEvent});
    const next=x.store.snapshot();
    const replay=x.create(2,next.headSha256,'2','1');
    assert.equal(x.store.attempt({expected:next,plannedEvent:replay.body,signedEvent:replay.signedEvent}).code,'NONCE_ALREADY_CONSUMED');
  });
  it('rejects reidentifying the same canonical play and source media',()=>{
    const x=fixture(),base=x.store.snapshot();
    const first=x.create(1,base.headSha256,'a','1');
    x.store.attempt({expected:base,plannedEvent:first.body,signedEvent:first.signedEvent});
    const next=x.store.snapshot(),copy=x.create(2,next.headSha256,'2','2');
    assert.equal(x.store.attempt({expected:next,plannedEvent:copy.body,signedEvent:copy.signedEvent}).code,'REUSED_SNAP_OR_PLAY_IDENTITY');
  });
  it('requires signed event to match its exact reviewed proposal',()=>{
    const x=fixture(),base=x.store.snapshot(),p=x.create(1,base.headSha256,'a','1');
    assert.equal(x.store.attempt({expected:base,plannedEvent:{...p.body,action:'REVOKE_RECOMMENDATION'},signedEvent:p.signedEvent}).code,'EVENT_DIFFERS_FROM_REVIEWED_PROPOSAL');
  });
  it('rejects corrupted operator signature without changing checkpoint',()=>{
    const x=fixture(),base=x.store.snapshot(),p=x.create(1,base.headSha256,'a','1');
    p.signedEvent.signatureBase64='A'.repeat(86)+'==';
    assert.equal(x.store.attempt({expected:base,plannedEvent:p.body,signedEvent:p.signedEvent}).code,'INVALID_OPERATOR_SIGNATURE');
    assert.deepEqual(x.store.snapshot(),base);
  });
  it('rejects forged operator public key at sandbox creation',()=>{
    const one=generateKeyPairSync('ed25519'),two=generateKeyPairSync('ed25519');
    const first=one.publicKey.export({format:'pem',type:'spki'}).toString();
    const second=two.publicKey.export({format:'pem',type:'spki'}).toString();
    assert.throws(()=>new SyntheticOnlyCasSandbox(first,offlineOperatorPublicKeySha256(second)),
      /SIMULATOR_OPERATOR_KEY_MISMATCH/);
  });
  it('enforces revocation and permanent tombstone on original play',()=>{
    const x=fixture(),base=x.store.snapshot(),p=x.create(1,base.headSha256,'a','1');
    x.store.attempt({expected:base,plannedEvent:p.body,signedEvent:p.signedEvent});
    const next=x.store.snapshot(),revoke=x.create(2,next.headSha256,'a','2','REVOKE_RECOMMENDATION');
    assert.equal(x.store.attempt({expected:next,plannedEvent:revoke.body,signedEvent:revoke.signedEvent}).status,'SIMULATED_COMMIT');
    const after=x.store.snapshot(),again=x.create(3,after.headSha256,'a','3');
    assert.equal(x.store.attempt({expected:after,plannedEvent:again.body,signedEvent:again.signedEvent}).code,'REUSED_SNAP_OR_PLAY_IDENTITY');
  });
  it('does not revoke an unrelated prior record or grant a missing one',()=>{
    const x=fixture(),base=x.store.snapshot(),rev=x.create(1,base.headSha256,'a','1','REVOKE_RECOMMENDATION');
    assert.equal(x.store.attempt({expected:base,plannedEvent:rev.body,signedEvent:rev.signedEvent}).code,'REVOCATION_WITHOUT_MATCHING_ACTIVE_RECORD');
  });
  it('does not mutate original expected checkpoint objects',()=>{
    const x=fixture(),base=x.store.snapshot(),saved=JSON.stringify(base),p=x.create(1,base.headSha256,'a','1');
    x.store.attempt({expected:base,plannedEvent:p.body,signedEvent:p.signedEvent});
    assert.equal(JSON.stringify(base),saved);
  });
});
