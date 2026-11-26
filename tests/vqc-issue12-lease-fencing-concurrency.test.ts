import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {planLeaseAcquisition,validateLeaseOwner}
  from '../server/football/snapLeaseFenceP7G1021';
import type {SnapLeaseFence,LeaseSnapshot}
  from '../server/football/snapLeaseFenceP7G1021';
import {findConflictingSnapFields,pickSnapAtomicPatch}
  from '../server/football/snapAtomicPatchP7G1022';
import {prepareAtomicAuditStageWrites}
  from '../server/football/atomicAuditStageP7G1023';
import {planCoachRevisionRecords}
  from '../server/football/coachRevisionAtomicP7G1024';

/**
 * Issue #12 synthetic concurrency model. A single-threaded in-memory store
 * emulates Firestore transaction semantics (read-validate-write with no
 * interleaving) and drives the pure P7-G10.21..24 decision functions.
 * No network, no Vertex AI, no real data.
 */
const OWNER='ISSUE12-OWNER',SNAP='ISSUE12-SNAP',GAME='ISSUE12-GAME';
const T1='a'.repeat(32),T2='b'.repeat(32);
const T0=Date.parse('2026-01-01T00:00:00Z'),TTL=60_000;
type Doc=Record<string,any>;
function makeStore(){
  const snap:Doc={snapId:SNAP,gameId:GAME,ownerId:OWNER,evidenceVersion:1,
    processingLeaseEpoch:0,processingLock:null,coverage:'UNKNOWN',
    front:'UNKNOWN',down:null,currentAnalysisRunId:null,
    classificationEvidence:{}};
  const children=new Map<string,Doc>();
  return {snap,children};
}
type Store=ReturnType<typeof makeStore>;
function acquire(s:Store,who:string,token:string,now:number,prev?:SnapLeaseFence){
  const plan=planLeaseAcquisition(s.snap as LeaseSnapshot,OWNER,who,now,prev);
  if(!plan.accepted)return null;
  const fence={...plan.fence,leaseToken:prev?prev.leaseToken:token};
  s.snap.processingLeaseEpoch=fence.fenceEpoch;
  s.snap.processingLock={lockedBy:who,leaseToken:fence.leaseToken,
    fenceEpoch:fence.fenceEpoch,expiresAt:new Date(now+TTL).toISOString()};
  return fence;
}
const mkRun=(agent:string,runId:string,ev:number)=>({runId,agentName:agent,
  ownerId:OWNER,snapId:SNAP,gameId:GAME,evidenceVersion:ev,analysisRunId:'RUN-A'});
function publishStage(s:Store,fence:SnapLeaseFence,now:number){
  // Single transaction: validate fence, validate bundle, create children, patch.
  if(!validateLeaseOwner(s.snap as LeaseSnapshot,OWNER,fence,now))
    throw Error('VQC_LEASE_LOST');
  const writes=prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,fence.evidenceVersion,
    {currentAnalysisRunId:'RUN-A'} as any,{stage:'FILM_TAGGER',analysisRunId:'RUN-A',
      analysisRuns:[mkRun('FILM_TAGGER','R1',fence.evidenceVersion),
        mkRun('FORMATION_VERIFIER','R2',fence.evidenceVersion)] as any,
      observations:[]});
  for(const w of writes)
    if(s.children.has(w.collection+'/'+w.id))throw Error('ALREADY_EXISTS');
  for(const w of writes)s.children.set(w.collection+'/'+w.id,w.data);
  s.snap.currentAnalysisRunId='RUN-A';
}
function patchFields(s:Store,before:Doc,updates:Doc,now:number){
  const patch=pickSnapAtomicPatch(updates,{},s.snap.evidenceVersion,
    new Date(now).toISOString());
  const bad=findConflictingSnapFields(before,s.snap,updates);
  if(bad.length)throw Error('VQC_CONFLICT:'+bad.join(','));
  Object.assign(s.snap,patch);
}

describe('Issue #12 P7-G10.21 lease fencing + expiry takeover',()=>{
  it('rejects a second worker while lease is active, even with same name',()=>{
    const s=makeStore();
    const f1=acquire(s,'W1',T1,T0)!;
    assert.equal(f1.fenceEpoch,1);
    assert.equal(acquire(s,'W2',T2,T0+1000),null);
    assert.equal(acquire(s,'W1',T2,T0+1000),null,'same name is not ownership');
    assert.equal(validateLeaseOwner(s.snap as LeaseSnapshot,OWNER,f1,T0+1000),true);
  });
  it('takeover after expiry bumps epoch and fences out the stale holder',()=>{
    const s=makeStore();
    const f1=acquire(s,'W1',T1,T0)!;
    const f2=acquire(s,'W2',T2,T0+TTL+1)!;
    assert.equal(f2.fenceEpoch,2);
    assert.equal(validateLeaseOwner(s.snap as LeaseSnapshot,OWNER,f1,T0+TTL+2),false);
    assert.equal(validateLeaseOwner(s.snap as LeaseSnapshot,OWNER,f2,T0+TTL+2),true);
  });
  it('expired lease is invalid for its own holder; cross-tenant and evidence drift rejected',()=>{
    const s=makeStore();
    const f1=acquire(s,'W1',T1,T0)!;
    assert.equal(validateLeaseOwner(s.snap as LeaseSnapshot,OWNER,f1,T0+TTL),false);
    assert.equal(validateLeaseOwner(s.snap as LeaseSnapshot,'OTHER',f1,T0+1),false);
    s.snap.evidenceVersion=2;
    assert.equal(validateLeaseOwner(s.snap as LeaseSnapshot,OWNER,f1,T0+1),false);
  });
  it('renewal requires the original token+epoch',()=>{
    const s=makeStore();
    const f1=acquire(s,'W1',T1,T0)!;
    assert.ok(acquire(s,'W1',T2,T0+1000,f1));
    assert.equal(acquire(s,'W1',T2,T0+1000,{...f1,leaseToken:T2}),null);
  });
});

describe('Issue #12 P7-G10.22 CAS snap field patches',()=>{
  it('rejects stale same-field write, preserves unrelated coach edit',()=>{
    const s=makeStore();
    const before={...s.snap};
    patchFields(s,before,{coverage:'COVER_3'},T0);       // coach A wins
    assert.throws(()=>patchFields(s,before,{coverage:'COVER_2'},T0+1),
      /VQC_CONFLICT:coverage/);                          // stale writer B
    patchFields(s,before,{down:3},T0+2);                  // unrelated field ok
    assert.equal(s.snap.coverage,'COVER_3');
    assert.equal(s.snap.down,3);
  });
  it('patch cannot touch ownerId, lock, or epoch',()=>{
    for(const k of ['ownerId','snapId','processingLock','processingLeaseEpoch'])
      assert.throws(()=>pickSnapAtomicPatch({[k]:'x'},{},1,new Date(T0).toISOString()),
        /VQC_SNAP_PROTECTED_FIELDS_IMMUTABLE/);
  });
});

describe('Issue #12 P7-G10.23 atomic stage publication vs zombie lease holder',()=>{
  it('active holder publishes whole bundle atomically',()=>{
    const s=makeStore();
    const f1=acquire(s,'W1',T1,T0)!;
    publishStage(s,f1,T0+10);
    assert.deepEqual([...s.children.keys()].sort(),
      ['analysisRuns/R1','analysisRuns/R2']);
    assert.equal(s.snap.currentAnalysisRunId,'RUN-A');
  });
  it('zombie holder after expiry takeover writes nothing',()=>{
    const s=makeStore();
    const f1=acquire(s,'W1',T1,T0)!;
    const f2=acquire(s,'W2',T2,T0+TTL+1)!;
    assert.throws(()=>publishStage(s,f1,T0+TTL+2),/VQC_LEASE_LOST/);
    assert.equal(s.children.size,0);
    assert.equal(s.snap.currentAnalysisRunId,null);
    publishStage(s,f2,T0+TTL+3);
    assert.equal(s.children.size,2);
  });
  it('pre-existing child rolls back whole publication; bad lineage rejected',()=>{
    const s=makeStore();
    const f1=acquire(s,'W1',T1,T0)!;
    s.children.set('analysisRuns/R2',{});
    const before=s.children.size;
    assert.throws(()=>publishStage(s,f1,T0+10),/ALREADY_EXISTS/);
    assert.equal(s.children.size,before);
    assert.equal(s.snap.currentAnalysisRunId,null);
    assert.throws(()=>prepareAtomicAuditStageWrites(OWNER,SNAP,GAME,1,
      {currentAnalysisRunId:'RUN-A'} as any,{stage:'FILM_TAGGER',
        analysisRunId:'RUN-A',observations:[],analysisRuns:[
          mkRun('FILM_TAGGER','R1',9),mkRun('FORMATION_VERIFIER','R2',9)] as any}),
      /LINEAGE_MISMATCH/);
  });
});

describe('Issue #12 P7-G10.24 coach revision vs in-flight AI write',()=>{
  it('coach revision bumps evidenceVersion and invalidates stale AI publication',()=>{
    const s=makeStore();
    const f1=acquire(s,'W1',T1,T0)!;            // AI worker started at v1
    const plan=planCoachRevisionRecords({ownerId:OWNER,snapId:SNAP,
      before:s.snap as any,updates:{coverage:'COVER_3'} as any,
      reasonForChange:'Coach review',reviewer:'coach',
      at:new Date(T0+5).toISOString(),
      revisionIds:{coverage:'REV-issue12-cov-1'}});
    assert.deepEqual(plan.fields,['coverage']);
    assert.equal(plan.records[0].oldValue,'UNKNOWN');
    // same transaction: revision record + snap patch + evidenceVersion bump
    s.children.set('revisions/'+plan.records[0].revisionId,plan.records[0] as any);
    Object.assign(s.snap,pickSnapAtomicPatch({coverage:'COVER_3'},{},2,
      new Date(T0+5).toISOString()));
    assert.equal(s.snap.evidenceVersion,2);
    assert.throws(()=>publishStage(s,f1,T0+10),/VQC_LEASE_LOST/,
      'AI result computed on v1 must not land on v2');
    assert.equal(s.snap.currentAnalysisRunId,null);
    assert.equal(s.children.size,1);
  });
  it('revision planner rejects foreign owner and no-op/empty-reason edits',()=>{
    const s=makeStore();
    const base={snapId:SNAP,before:s.snap as any,reviewer:'coach',
      at:new Date(T0).toISOString(),revisionIds:{coverage:'REV-issue12-cov-1'}};
    assert.throws(()=>planCoachRevisionRecords({...base,ownerId:'EVIL',
      updates:{coverage:'X'} as any,reasonForChange:'r'}),/OWNER_SNAP_MISMATCH/);
    assert.equal(planCoachRevisionRecords({...base,ownerId:OWNER,
      updates:{coverage:'X'} as any}).records.length,0);
    assert.equal(planCoachRevisionRecords({...base,ownerId:OWNER,
      updates:{coverage:'UNKNOWN'} as any,reasonForChange:'r'}).records.length,0);
  });
});
