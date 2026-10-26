/**
 * P7-G10.11 synthetic race simulator ONLY.
 *
 * This is intentionally under tools/, not under server/. It has no backend,
 * persistence, cloud, identity, access control, KMS, or authorization path.
 * It merely models why a durable compare-and-swap must be atomic.
 */
import {createPublicKey,verify} from 'node:crypto';
import {
  OFFLINE_LEDGER_GENESIS_SHA256,
  OFFLINE_GOVERNANCE_CONTRACT,
  OfflineGovernanceEventSchema,
  offlineGovernanceEventMessage,
  offlineGovernanceEventSha256,
  offlineOperatorPublicKeySha256,
  type OfflineGovernanceEvent,
  type OfflineGovernanceEventBody
} from '../../server/football/offlineGovernanceLedgerP7G1010';
import {developmentAdmissionSha256} from '../../server/football/signedDevelopmentAdmissionP7G109';

export type SyntheticCasSnapshot={sequence:number;headSha256:string};
export type SyntheticCasResult={
 status:'SIMULATED_COMMIT'|'REJECTED';
 code:string;
 snapshot:SyntheticCasSnapshot;
};
export class SyntheticOnlyCasSandbox {
 private tip:string=OFFLINE_LEDGER_GENESIS_SHA256;
 private sequence=0;
 private nonces=new Set<string>();
 private cases=new Map<string,'RECOMMENDED'|'REVOKED'>();
 private claimedPlays=new Set<string>();
 private claimedMedia=new Set<string>();
 private caseProofs=new Map<string,{review:string;play:string;media:string}>();
 constructor(private readonly operatorPublicKeyPem:string,
  private readonly expectedOperatorSha256:string){
   if(offlineOperatorPublicKeySha256(operatorPublicKeyPem)!==expectedOperatorSha256)
    throw Error('SIMULATOR_OPERATOR_KEY_MISMATCH');
 }
 snapshot():SyntheticCasSnapshot{
   return {sequence:this.sequence,headSha256:this.tip};
 }
 /**
  * Synchrony here is a single-process toy CAS guarantee. It does NOT
  * implement cross-process/Firestore atomicity or WORM persistence.
  */
 attempt(input:{
   expected:SyntheticCasSnapshot;
   plannedEvent:OfflineGovernanceEventBody;
   signedEvent:OfflineGovernanceEvent;
 }):SyntheticCasResult{
  const result=(status:SyntheticCasResult['status'],code:string):SyntheticCasResult=>
    ({status,code,snapshot:this.snapshot()});
  if(input.expected.sequence!==this.sequence||
     input.expected.headSha256!==this.tip)
    return result('REJECTED','STALE_CONCURRENT_CHECKPOINT');
  const signed=OfflineGovernanceEventSchema.safeParse(input.signedEvent);
  if(!signed.success)
    return result('REJECTED','MALFORMED_SIGNED_EVENT');
  const body=signed.data.body;
  if(developmentAdmissionSha256(body)!==
     developmentAdmissionSha256(input.plannedEvent))
    return result('REJECTED','EVENT_DIFFERS_FROM_REVIEWED_PROPOSAL');
  if(body.contract!==OFFLINE_GOVERNANCE_CONTRACT||
     body.sequence!==this.sequence+1 ||
     body.previousEventHashSha256!==this.tip)
    return result('REJECTED','INVALID_CAS_EVENT_LINEAGE');
  if(this.nonces.has(body.oneTimeNonceSha256))
    return result('REJECTED','NONCE_ALREADY_CONSUMED');
  let valid=false;
  try{
    const key=createPublicKey(this.operatorPublicKeyPem);
    const signature=Buffer.from(signed.data.signatureBase64,'base64');
    valid=signature.length===64 &&
      signature.toString('base64')===signed.data.signatureBase64 &&
      verify(null,offlineGovernanceEventMessage(body),key,signature);
  }catch{return result('REJECTED','INVALID_OPERATOR_SIGNATURE');}
  if(!valid ||
     offlineGovernanceEventSha256(signed.data)!==signed.data.eventHashSha256)
    return result('REJECTED','INVALID_OPERATOR_SIGNATURE');
  const prior=this.cases.get(body.caseSha256);
  if(body.action==='RECOMMEND_DEVELOPMENT'){
    if(prior||this.claimedPlays.has(body.canonicalPlaySha256)||
       this.claimedMedia.has(body.mediaIdentitySha256))
      return result('REJECTED','REUSED_SNAP_OR_PLAY_IDENTITY');
  }else{
    const proof=this.caseProofs.get(body.caseSha256);
    if(prior!=='RECOMMENDED'||!proof||
       proof.review!==body.reviewFingerprintSha256||
       proof.play!==body.canonicalPlaySha256||
       proof.media!==body.mediaIdentitySha256)
      return result('REJECTED','REVOCATION_WITHOUT_MATCHING_ACTIVE_RECORD');
  }
  // The mutation is visible only to this in-memory test instance.
  if(body.action==='RECOMMEND_DEVELOPMENT'){
    this.cases.set(body.caseSha256,'RECOMMENDED');
    this.caseProofs.set(body.caseSha256,{
      review:body.reviewFingerprintSha256,
      play:body.canonicalPlaySha256,media:body.mediaIdentitySha256
    });
    this.claimedPlays.add(body.canonicalPlaySha256);
    this.claimedMedia.add(body.mediaIdentitySha256);
  }else this.cases.set(body.caseSha256,'REVOKED');
  this.nonces.add(body.oneTimeNonceSha256);
  this.sequence=body.sequence;
  this.tip=signed.data.eventHashSha256;
  return result('SIMULATED_COMMIT','SYNTHETIC_ONLY_NOT_A_GRANT');
 }
}
