import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import type {SnapMaster} from '../server/types/football';
import {
  FORMATION_DATASET_GATE_CONTRACT,assessDevelopmentPartitionAttestation
} from '../server/football/formationDatasetGateP7G106Audit';

const snap={
  snapId:'SNAP-1',gameId:'GAME-1',ownerId:'OWNER',
  evidenceVersion:2,currentAnalysisRunId:'RUN-2'
} as SnapMaster;
const good=()=>({
  contract:FORMATION_DATASET_GATE_CONTRACT,
  source:'TRUSTED_OFFLINE_ASSIGNMENT' as const,
  partition:'DEVELOPMENT' as const,status:'APPROVED' as const,
  snapId:'SNAP-1',gameId:'GAME-1',ownerId:'OWNER',
  evidenceVersion:2,analysisRunId:'RUN-2',approvedCoachUid:'OWNER',
  approvedAt:'2026-10-25T00:00:00.000Z'
});
const check=(p:unknown)=>assessDevelopmentPartitionAttestation(snap,'OWNER','OWNER',p);
describe('P7-G10.6 audit gate — trusted immutable dataset authority',()=>{
 it('requires a server-owned attestation, never assumes DEVELOPMENT',()=>{
  assert.equal(check(undefined).ok,false);
  assert.equal(check({partition:'DEVELOPMENT'}).ok,false);
 });
 it('permits only approved exact-run DEVELOPMENT',()=>{
  assert.equal(check(good()).ok,true);
 });
 it('blocks HOLDOUT irrespective of user-provided DEVELOPMENT annotation',()=>{
  assert.deepEqual(check({...good(),partition:'HOLDOUT'}),{
    ok:false,code:'HOLDOUT_OR_NONDEVELOPMENT_SNAP'
  });
 });
 it('fails closed for revoked assignments and forged sources',()=>{
  assert.equal(check({...good(),status:'REVOKED'}).ok,false);
  assert.equal(check({...good(),source:'COACH_MANUAL'}).ok,false);
 });
 it('requires specific authorized coach and owner on the trusted record',()=>{
  assert.equal(check({...good(),approvedCoachUid:'OTHER'}).ok,false);
  assert.equal(check({...good(),ownerId:'OTHER'}).ok,false);
  assert.equal(check({...good(),gameId:'OTHER'}).ok,false);
 });
 it('rejects stale model run and evidence version',()=>{
  assert.equal(check({...good(),analysisRunId:'OLD'}).ok,false);
  assert.equal(check({...good(),evidenceVersion:1}).ok,false);
 });
 it('does not accept extra untrusted fields or malformed timestamps',()=>{
  assert.equal(check({...good(),writerOverride:true}).ok,false);
  assert.equal(check({...good(),approvedAt:'yesterday'}).ok,false);
 });
});
