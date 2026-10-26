import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import type {Firestore} from '@google-cloud/firestore';
import {auditVertexReservationsReadOnlyP7G1034}
  from '../server/ai/vertexLedgerSnapshotAuditP7G1034';

const project='analise-de-videos-vqc-staging';
const period='2026-10';
const atUtc=new Date('2026-10-26T18:00:00.000Z');
const ledger={
  contract:'VQC-P7G10.14-CONSERVATIVE-RESERVATION-01',
  period,projectId:project,operatorBudgetCapCents:500,
  settledCents:0,reservedCents:100,unresolvedChargeCount:1,
  usedRequestSha256:[]
};
const receipt=(id:string,unknown=true)=>({
  schema:'VQC-P7G10.25-ATOMIC-RESERVATION-01',
  requestSha256:id,requestId:'SYNTHETIC-AUDIT-'+id.slice(0,20),
  ownerId:'SYNTHETIC-OWNER',agent:'FILM_TAGGER',
  period,projectId:project,modelName:'gemini-3.1-pro-preview',
  evidenceVersion:1,reservationCents:100,
  policySha256:'c'.repeat(64),status:'RESERVED_PENDING_PROVIDER',
  chargeUnknown:unknown,reservedAt:'2026-10-25T10:00:00.000Z'
});
const idA='a'.repeat(64),idB='b'.repeat(64);
function fakeDb(config:{
  rows?:Array<{id:string;data:unknown}>;
  ledgerRaw?:unknown;
  ledgerAfter?:unknown;
  mutateVersion?:boolean;
  missingLedger?:boolean;
}={}):Firestore{
  const rows=config.rows??[{id:idA,data:receipt(idA)}];
  let fetches=0;
  const ledgerDoc={
    exists:!config.missingLedger,
    get updateTime(){return {seconds:100+((config.mutateVersion&&fetches>1)?1:0),
      nanoseconds:100};},
    data:()=>fetches>1&&config.ledgerAfter!==undefined?
      config.ledgerAfter:(config.ledgerRaw??ledger)
  };
  const docs=rows.map(x=>({id:x.id,data:()=>x.data}));
  const query=(after:string|null=null,limit=50):any=>({
    orderBy:()=>query(after,limit),
    startAfter:(id:string)=>query(id,limit),
    limit:(value:number)=>query(after,value),
    get:async()=>({docs:docs.filter(d=>after===null||d.id>after).slice(0,limit)})
  });
  return {
    collection:(name:string)=>name==='vertexBudgetLedgers'?{
      doc:(_id:string)=>({
        get:async()=>{fetches++;return {
          ...ledgerDoc,
          updateTime:{seconds:100+((config.mutateVersion&&fetches>1)?1:0),
            nanoseconds:100},
          data:()=>fetches>1&&config.ledgerAfter!==undefined?
            config.ledgerAfter:(config.ledgerRaw??ledger)
        };}
      })
    }:name==='vertexBudgetReservations'?query():throwDb(name)
  } as unknown as Firestore;
}
function throwDb(name:string):never{throw Error('UNEXPECTED_COLLECTION_'+name);}
const audit=(db=fakeDb(),overrides:Record<string,unknown>={})=>
  auditVertexReservationsReadOnlyP7G1034({
    db,period,atUtc,...overrides
  });

describe('P7-G10.34 read-only real-ledger snapshot audit contract',()=>{
  it('checks ledger & quarantined receipt totals but never settles money',async()=>{
    const x=await audit();
    assert.equal(x.state,'COMPLETE_MATCH_DIAGNOSTIC_ONLY');
    assert.equal(x.scannedAllReceipts,true);
    assert.equal(x.matchingReceipts,1);
    assert.equal(x.quarantinedReceipts,1);
    assert.equal(x.summedReservedCents,100);
    assert.equal(x.ledgerReservedCents,100);
    assert.match(x.inventoryDigestSha256,/^[a-f0-9]{64}$/);
    assert.equal(x.verifiedActualCloudBilling,false);
    assert.equal(x.canSettle,false);
    assert.equal(x.canRefund,false);
    assert.equal(x.canInvokeVertex,false);
  });
  it('does not misreport limited pages as complete',async()=>{
    const x=await audit(fakeDb({rows:[
      {id:idA,data:receipt(idA)},
      {id:idB,data:{...receipt(idB),reservationCents:1}}
    ]}),{maxPages:1,maxDocsPerPage:1});
    assert.equal(x.state,'INCOMPLETE_SCAN');
    assert.equal(x.scannedAllReceipts,false);
    assert.equal(x.documentsScanned,1);
  });
  it('detects mismatch in held cents and unresolved counter',async()=>{
    const missingCents=await audit(fakeDb({
      ledgerRaw:{...ledger,reservedCents:101}
    }));
    assert.equal(missingCents.state,'COMPLETE_LEDGER_MISMATCH');
    const wrongCounter=await audit(fakeDb({
      ledgerRaw:{...ledger,unresolvedChargeCount:0}
    }));
    assert.equal(wrongCounter.state,'COMPLETE_LEDGER_MISMATCH');
  });
  it('detects any ledger update even if monetary values revert to original',async()=>{
    const x=await audit(fakeDb({mutateVersion:true}));
    assert.equal(x.state,'LEDGER_CHANGED_DURING_SCAN');
    assert.equal(x.canRefund,false);
  });
  it('excludes other months from the same project without hiding pagination',async()=>{
    const x=await audit(fakeDb({rows:[
      {id:'0'.repeat(64),data:{...receipt('0'.repeat(64)),period:'2026-09'}},
      {id:idA,data:receipt(idA)}
    ]}),{maxDocsPerPage:1});
    assert.equal(x.state,'COMPLETE_MATCH_DIAGNOSTIC_ONLY');
    assert.equal(x.documentsScanned,2);
    assert.equal(x.matchingReceipts,1);
    assert.equal(x.pagesRead,2);
  });
  it('fails on missing/unprovisioned ledgers and corrupted receipts',async()=>{
    await assert.rejects(audit(fakeDb({missingLedger:true})),/LEDGER_NOT_PROVISIONED/);
    await assert.rejects(audit(fakeDb({rows:[
      {id:idA,data:{...receipt(idA),requestSha256:idB}}
    ]})),/INVALID_RECEIPT/);
    await assert.rejects(audit(fakeDb({
      ledgerRaw:{...ledger,reservedCents:499,settledCents:20}
    })),/LEDGER_OVER_CAP/);
  });
  it('rejects unbounded calls and future reporting periods',async()=>{
    for(const bad of [
      {maxPages:21},{maxPages:0},{maxDocsPerPage:0},
      {maxDocsPerPage:51},{maxDocsPerPage:NaN},{period:'2026-11'},
      {atUtc:new Date('invalid')}
    ])await assert.rejects(audit(fakeDb(),bad),/SCOPE_INVALID|UNBOUNDED_SCAN/);
  });
  it('contains no public routes, transactional writes or provider invocations',()=>{
    const source=readFileSync(new URL(
      '../server/ai/vertexLedgerSnapshotAuditP7G1034.ts',import.meta.url),'utf8');
    assert.match(source,/\.limit\(maxDocsPerPage\+1\)/);
    assert.match(source,/last=await ledgerRef\.get\(\)/);
    assert.doesNotMatch(source,/\.runTransaction\(|tx\.update\(|tx\.set\(|tx\.create\(|generateContent\(/);
  });
});
