import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import {
  validateVertexOrphanPageInputP7G1028,MAX_VERTEX_ORPHAN_PAGE_P7G1028
} from '../server/ai/vertexOrphanDiscoveryP7G1028';

const now=new Date('2026-10-26T14:00:00.000Z');
const valid={period:'2026-10',atUtc:now};
describe('P7-G10.28 bounded READ-ONLY orphan discovery contract',()=>{
  it('uses a strict finite page cap and a stable hashed cursor',()=>{
    assert.equal(validateVertexOrphanPageInputP7G1028(valid).maxScan,25);
    const max=validateVertexOrphanPageInputP7G1028({
      ...valid,maxScan:MAX_VERTEX_ORPHAN_PAGE_P7G1028,
      afterRequestSha256:'a'.repeat(64)
    });
    assert.equal(max.maxScan,50);
    assert.equal(max.afterRequestSha256,'a'.repeat(64));
    for(const maxScan of [0,-1,1.5,51,100000,NaN]){
      assert.throws(()=>validateVertexOrphanPageInputP7G1028({
        ...valid,maxScan
      }),/PAGE_CAP_INVALID/);
    }
  });
  it('rejects invalid and future periods, invalid cursors and clocks',()=>{
    for(const period of ['2026-13','2026-00','2026-1','2027-01',
                          '2000-01','foo','2026-11']){
      assert.throws(()=>validateVertexOrphanPageInputP7G1028({
        ...valid,period
      }),/INVALID_PERIOD/);
    }
    assert.throws(()=>validateVertexOrphanPageInputP7G1028({
      ...valid,afterRequestSha256:'NOT-HASH'
    }),/CURSOR_INVALID/);
    assert.throws(()=>validateVertexOrphanPageInputP7G1028({
      ...valid,atUtc:new Date('invalid')
    }),/INVALID_CLOCK/);
  });
  it('is an internal read-only module without live paid inference or writes',()=>{
    const code=readFileSync(new URL(
      '../server/ai/vertexOrphanDiscoveryP7G1028.ts',import.meta.url),'utf8');
    assert.match(code,/\.orderBy\(FieldPath\.documentId\(\)\)/);
    assert.match(code,/\.limit\(params\.maxScan\+1\)/);
    assert.doesNotMatch(code,/\.runTransaction\(|\.set\(|\.update\(|\.delete\(|\.create\(/);
    assert.doesNotMatch(code,/generateContent|meteredVertexCall|axios|fetch\(/);
  });
});
