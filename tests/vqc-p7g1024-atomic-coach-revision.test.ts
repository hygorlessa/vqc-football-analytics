import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {createUnanalyzedSnap} from '../server/types/football';
import {planCoachRevisionRecords} from '../server/football/coachRevisionAtomicP7G1024';

const baseline=()=>createUnanalyzedSnap({
  snapId:'P7G1024-SYNTHETIC-SNAP',gameId:'P7G1024-SYNTHETIC-GAME',
  ownerId:'P7G1024-OWNER',opponent:'SYNTHETIC',
  clipFile:'SYNTHETIC.mp4',targetUnit:'DEFENSE'
});
const ids={coverage:'REV-p7g1024-coverage',front:'REV-p7g1024-front'};
const plan=(overrides:Record<string,unknown>={})=>planCoachRevisionRecords({
  ownerId:'P7G1024-OWNER',snapId:'P7G1024-SYNTHETIC-SNAP',
  before:baseline(),updates:{coverage:'COVER 1',front:'ODD'},
  reasonForChange:'Coach reviewed synthetic footage',
  reviewer:'Coach Staff',at:'2026-10-26T14:00:00.000Z',
  revisionIds:ids,...overrides
});
describe('P7-G10.24 coach revision atomic transaction planning',()=>{
  it('plans two independent immutable records from original snap evidence',()=>{
    const p=plan();
    assert.deepEqual(p.fields,['coverage','front']);
    assert.equal(p.records.length,2);
    assert.equal(p.requireReclassifiedStatus,true);
    for(const record of p.records){
      assert.equal(record.ownerId,'P7G1024-OWNER');
      assert.equal(record.snapId,'P7G1024-SYNTHETIC-SNAP');
      assert.equal(record.gameId,'P7G1024-SYNTHETIC-GAME');
      assert.equal(record.reason,'Coach reviewed synthetic footage');
      assert.equal(record.newConfidence,'CONFIRMED');
      assert.equal(record.oldValue,baseline()[record.fieldName as 'coverage'|'front']);
    }
  });
  it('creates no log without an explicit reason or a changed reviewed field',()=>{
    assert.equal(plan({reasonForChange:''}).records.length,0);
    assert.equal(plan({updates:{playType:'PASS'}}).records.length,0);
    assert.equal(plan({updates:{coverage:baseline().coverage}}).records.length,0);
  });
  it('only writes the changed field and respects explicit confidence',()=>{
    const p=plan({updates:{front:'TITE',tacticalConfidence:'HIGH'}});
    assert.deepEqual(p.fields,['front']);
    assert.equal(p.records[0].newValue,'TITE');
    assert.equal(p.records[0].newConfidence,'HIGH');
  });
  it('rejects foreign owner, wrong snap, invalid ID, duplicate ID and invalid metadata',()=>{
    assert.throws(()=>plan({ownerId:'OTHER'}),/OWNER_SNAP_MISMATCH/);
    assert.throws(()=>plan({snapId:'OTHER'}),/OWNER_SNAP_MISMATCH/);
    assert.throws(()=>plan({revisionIds:{...ids,front:ids.coverage}}),/DUPLICATE_ID/);
    assert.throws(()=>plan({revisionIds:{...ids,front:''}}),/ID_INVALID/);
    assert.throws(()=>plan({at:'not-a-date'}),/METADATA_INVALID/);
    assert.throws(()=>plan({reasonForChange:'x'.repeat(2049)}),/REASON_TOO_LONG/);
  });
});
