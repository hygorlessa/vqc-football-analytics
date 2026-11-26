import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {Firestore} from '@google-cloud/firestore';
import {auditVertexReservationsWithReconciliationsReadOnlyP7G1034}
  from '../server/ai/vertexLedgerSnapshotAuditP7G1034';

const project='analise-de-videos-vqc-staging';
const period='2026-10';
const atUtc=new Date('2026-10-26T18:00:00.000Z');
const ledgerId=project+'_'+period;
const hex=(n:number)=>n.toString(16).padStart(64,'0');
const receipt=(id:string)=>({
  schema:'VQC-P7G10.25-ATOMIC-RESERVATION-01',
  requestSha256:id,requestId:'SYNTHETIC-'+id.slice(-20),
  ownerId:'SYNTHETIC-OWNER',agent:'FILM_TAGGER',
  period,projectId:project,modelName:'gemini-4-hydrogen',
  evidenceVersion:1,reservationCents:100,
  policySha256:'c'.repeat(64),status:'RESERVED_PENDING_PROVIDER',
  chargeUnknown:true,reservedAt:'2026-10-25T10:00:00.000Z'
});
const rec=(rb:number,ra:number,sb:number,sa:number,n:number)=>({
  kind:'MANUAL_OPERATOR_RECONCILIATION',ledger:ledgerId,
  releasedReservationCount:n,reservedCentsBefore:rb,reservedCentsAfter:ra,
  settledCentsBefore:sb,settledCentsAfter:sa
});
// 161 receipts x 100 cents = 16100; 5 reconciliations release all 161, settle 23400.
const liveRecs=[
  rec(16100,12000,0,5000,41),rec(12000,8000,5000,10000,40),
  rec(8000,4000,10000,15000,40),rec(4000,1000,15000,20000,30),
  rec(1000,0,20000,23400,10)
];
const ledger=(over:Record<string,unknown>={})=>({
  contract:'VQC-P7G10.14-CONSERVATIVE-RESERVATION-01',
  period,projectId:project,operatorBudgetCapCents:100000,
  settledCents:23400,reservedCents:0,unresolvedChargeCount:0,
  usedRequestSha256:[],...over
});
function fakeDb(recs:unknown[],ledgerData=ledger(),receiptCount=161):Firestore{
  const receipts=Array.from({length:receiptCount},(_,i)=>{
    const id=hex(i+1);return {id,data:receipt(id)};
  });
  const reconDocs=recs.map((d,i)=>({id:'r'+i,data:d}));
  const q=(rows:{id:string;data:unknown}[],after:string|null=null,limit=50):any=>({
    where:()=>q(rows,after,limit),
    orderBy:()=>q(rows,after,limit),
    startAfter:(id:string)=>q(rows,id,limit),
    limit:(v:number)=>q(rows,after,v),
    get:async()=>({docs:rows.filter(d=>after===null||d.id>after).slice(0,limit)
      .map(d=>({id:d.id,data:()=>d.data}))})
  });
  return {
    collection:(name:string)=>name==='vertexBudgetLedgers'?{
      doc:()=>({get:async()=>({exists:true,
        updateTime:{seconds:100,nanoseconds:1},data:()=>ledgerData})})
    }:name==='vertexBudgetReservations'?q(receipts)
    :name==='vertexBudgetReconciliations'?q(reconDocs)
    :(()=>{throw Error('UNEXPECTED_'+name);})()
  } as unknown as Firestore;
}
const run=(db:Firestore)=>
  auditVertexReservationsWithReconciliationsReadOnlyP7G1034({
    db,period,atUtc,maxPages:20,maxDocsPerPage:50
  });

describe('P7-G10.34 reconciliation-aware ledger audit',()=>{
  it('live staging scenario: 161 receipts, 5 reconciliations match',async()=>{
    const x=await run(fakeDb(liveRecs));
    assert.equal(x.state,'COMPLETE_LEDGER_MISMATCH'); // legacy view unchanged
    assert.equal(x.reconciledState,'COMPLETE_RECONCILED_MATCH_DIAGNOSTIC_ONLY');
    assert.equal(x.reconciliationsScanned,5);
    assert.equal(x.reconciledReleasedCount,161);
    assert.equal(x.reconciledReleasedCents,16100);
    assert.equal(x.reconciledSettledCents,23400);
    assert.equal(x.quarantinedReceipts,161);
    assert.equal(x.verifiedActualCloudBilling,false);
    assert.equal(x.canSettle,false);
    assert.equal(x.canRefund,false);
    assert.equal(x.canInvokeVertex,false);
  });
  it('fails closed with no reconciliations',async()=>{
    const x=await run(fakeDb([]));
    assert.equal(x.reconciledState,'COMPLETE_UNRECONCILED_MISMATCH');
  });
  it('fails closed on tampered or broken-chain reconciliations',async()=>{
    const tamperedCount=[...liveRecs];
    tamperedCount[2]={...liveRecs[2],releasedReservationCount:39};
    assert.equal((await run(fakeDb(tamperedCount))).reconciledState,
      'COMPLETE_UNRECONCILED_MISMATCH');
    const gap=liveRecs.filter((_,i)=>i!==1);
    assert.equal((await run(fakeDb(gap))).reconciledState,
      'COMPLETE_UNRECONCILED_MISMATCH');
    const wrongSettled=[...liveRecs];
    wrongSettled[4]={...liveRecs[4],settledCentsAfter:23500};
    assert.equal((await run(fakeDb(wrongSettled))).reconciledState,
      'COMPLETE_UNRECONCILED_MISMATCH');
  });
  it('rejects schema-invalid reconciliation records',async()=>{
    await assert.rejects(run(fakeDb([{...liveRecs[0],kind:'OTHER'}])),
      /INVALID_RECONCILIATION/);
    await assert.rejects(run(fakeDb([{...liveRecs[0],ledger:'other'}])),
      /INVALID_RECONCILIATION/);
    await assert.rejects(run(fakeDb([{...liveRecs[0],reservedCentsAfter:-1}])),
      /INVALID_RECONCILIATION/);
  });
  it('mismatched ledger counters fail closed',async()=>{
    const x=await run(fakeDb(liveRecs,ledger({unresolvedChargeCount:3})));
    assert.equal(x.reconciledState,'COMPLETE_UNRECONCILED_MISMATCH');
  });
});
