/**
 * P7-G10.21: per-snap transactional lease fencing contract.
 *
 * All decisions are pure and require trusted Firestore snapshots. A lease
 * token is NOT a credential that replaces owner authorization.
 */
export interface SnapLeaseFence {
  lockedBy:string;
  leaseToken:string;
  fenceEpoch:number;
  evidenceVersion:number;
}
export interface LeaseSnapshot {
  ownerId?:string;
  evidenceVersion?:number;
  processingLeaseEpoch?:number;
  processingLock?:({
    lockedBy:string;expiresAt:string;leaseToken?:string;
    fenceEpoch?:number;
  })|null;
}
const validToken=(s:unknown):s is string=>
  typeof s==='string'&&/^[a-f0-9-]{32,64}$/i.test(s);
const epoch=(n:unknown):number|null=>
  Number.isSafeInteger(n)&&typeof n==='number'&&n>=0?n:null;
const version=(n:unknown):number=>
  typeof n==='number'&&Number.isSafeInteger(n)&&n>=1?n:1;

export function validateLeaseOwner(
  snap:LeaseSnapshot|undefined,ownerId:string,fence:SnapLeaseFence,
  nowMs:number
):boolean{
  if(!snap||snap.ownerId!==ownerId||
     !Number.isFinite(nowMs)||nowMs<0||
     !validToken(fence.leaseToken)||
     !fence.lockedBy||epoch(fence.fenceEpoch)===null||
     fence.fenceEpoch<1||
     version(snap.evidenceVersion)!==fence.evidenceVersion)return false;
  const lock=snap.processingLock,expiry=Date.parse(lock?.expiresAt??'');
  return !!lock&&lock.lockedBy===fence.lockedBy&&
    lock.leaseToken===fence.leaseToken&&
    lock.fenceEpoch===fence.fenceEpoch&&
    snap.processingLeaseEpoch===fence.fenceEpoch&&
    Number.isFinite(expiry)&&expiry>nowMs;
}
export function planLeaseAcquisition(
  snap:LeaseSnapshot|undefined,ownerId:string,lockedBy:string,
  nowMs:number,previous?:SnapLeaseFence
):{accepted:false}|{accepted:true;fence:SnapLeaseFence;renewal:boolean}{
  if(!snap||snap.ownerId!==ownerId||!lockedBy||!Number.isFinite(nowMs)||
     nowMs<0)return {accepted:false};
  const prior=snap.processingLock,expiry=Date.parse(prior?.expiresAt??'');
  const active=!!prior&&Number.isFinite(expiry)&&expiry>nowMs;
  if(previous){
    if(!active||!validateLeaseOwner(snap,ownerId,previous,nowMs)||
       previous.lockedBy!==lockedBy)return {accepted:false};
    return {accepted:true,fence:previous,renewal:true};
  }
  // Reentry using the same worker name is NOT ownership proof; only a
  // token+monotonic epoch grants renewal. Legacy active locks fail closed.
  if(active)return {accepted:false};
  const last=epoch(snap.processingLeaseEpoch??0);
  if(last===null||last>=Number.MAX_SAFE_INTEGER)return {accepted:false};
  return {accepted:true,renewal:false,fence:{
    lockedBy,leaseToken:'',fenceEpoch:last+1,
    evidenceVersion:version(snap.evidenceVersion)
  }};
}
