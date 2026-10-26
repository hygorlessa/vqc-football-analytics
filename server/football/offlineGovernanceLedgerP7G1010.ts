/**
 * P7-G10.10: tamper-evident, replay-resistant OFFLINE decision planning.
 *
 * No database, I/O, cloud, real inventory/film, private key, or APPROVED
 * Firestore attestation. A valid proposal is NOT an admission or authorization.
 * The trust anchors and ledger tip MUST come from separate operator custody;
 * passing untrusted values into this pure function confers NO security.
 */
import {createHash,createPublicKey,verify} from 'node:crypto';
import {z} from 'zod';
import {
  OfflineDevelopmentAdmissionPacketSchema
} from './offlineDevelopmentAdmissionP7G108';
import {
  OfflineKeyRegistryP7G109Schema,
  SealedInventoryP7G109Schema,
  developmentAdmissionSha256,
  reviewSignedDevelopmentAdmission
} from './signedDevelopmentAdmissionP7G109';

const digest=z.string().regex(/^[a-f0-9]{64}$/);
const id=z.string().min(1).max(200);
const utc=z.string().datetime();
const signature=z.string().regex(/^[A-Za-z0-9+/]{86}==$/);
const action=z.enum(['RECOMMEND_DEVELOPMENT','REVOKE_RECOMMENDATION']);
export const OFFLINE_LEDGER_GENESIS_SHA256='0'.repeat(64);
export const OFFLINE_GOVERNANCE_CONTRACT='VQC-P7G10.10-LEDGER-01' as const;

export const OfflineGovernanceAnchorSchema=z.object({
  contract:z.literal(OFFLINE_GOVERNANCE_CONTRACT),
  keyRegistrySha256:digest,
  inventorySha256:digest,
  operatorKeyId:id,
  operatorPublicKeySha256:digest,
  checkpointSequence:z.number().int().min(0),
  checkpointHeadSha256:digest
}).strict();
export const OfflineGovernanceEventBodySchema=z.object({
  contract:z.literal(OFFLINE_GOVERNANCE_CONTRACT),
  sequence:z.number().int().min(1),
  previousEventHashSha256:digest,
  action,
  caseSha256:digest,
  canonicalPlaySha256:digest,
  mediaIdentitySha256:digest,
  reviewFingerprintSha256:digest,
  keyRegistrySha256:digest,
  inventorySha256:digest,
  operatorKeyId:id,
  oneTimeNonceSha256:digest,
  occurredAt:utc
}).strict();
export const OfflineGovernanceEventSchema=z.object({
  body:OfflineGovernanceEventBodySchema,
  signatureBase64:signature,
  eventHashSha256:digest
}).strict();
export const OfflineGovernanceRequestSchema=z.object({
  action,
  oneTimeNonceSha256:digest,
  occurredAt:utc
}).strict();
export type OfflineGovernanceEventBody=z.infer<typeof OfflineGovernanceEventBodySchema>;
export type OfflineGovernanceEvent=z.infer<typeof OfflineGovernanceEventSchema>;
export type OfflineGovernanceAnchor=z.infer<typeof OfflineGovernanceAnchorSchema>;
export type OfflineGovernanceRequest=z.infer<typeof OfflineGovernanceRequestSchema>;

export const offlineRegistrySha256=(raw:unknown):string=>{
  const r=OfflineKeyRegistryP7G109Schema.parse(raw);
  return developmentAdmissionSha256([...r].sort((a,b)=>a.keyId.localeCompare(b.keyId)));
};
export const offlineOperatorPublicKeySha256=(pem:string):string=>{
  const key=createPublicKey(pem);
  if(key.asymmetricKeyType!=='ed25519')
    throw new Error('OFFLINE_OPERATOR_KEY_NOT_ED25519');
  return createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('hex');
};
export const offlineGovernanceEventMessage=(body:OfflineGovernanceEventBody):Buffer=>
  Buffer.from('VQC-P7G10.10-DECISION-ED25519-V1:'+
    developmentAdmissionSha256(OfflineGovernanceEventBodySchema.parse(body)),'utf8');
export const offlineGovernanceEventSha256=(raw:Pick<OfflineGovernanceEvent,
 'body'|'signatureBase64'>):string=>
  developmentAdmissionSha256({body:raw.body,signatureBase64:raw.signatureBase64});

type State={
  tip:string;sequence:number;lastTimestamp:string;
  usedNonces:Set<string>;
  decisions:Map<string,'RECOMMENDED'|'REVOKED'>;
  pinnedReviews:Map<string,string>;
  playKeys:Set<string>;mediaKeys:Set<string>;
};
type Reject={status:'REJECTED';code:string;plannedEvent:null};
type Proposed={status:'PENDING_EXTERNAL_OPERATOR_SIGNATURE';code:'OFFLINE_GOVERNANCE_ONLY';
  plannedEvent:OfflineGovernanceEventBody};
export type OfflineGovernancePlanResult=Reject|Proposed;
const rejected=(code:string):Reject=>({status:'REJECTED',code,plannedEvent:null});

const identityOf=(p:z.infer<typeof OfflineDevelopmentAdmissionPacketSchema>,
 manifest:z.infer<typeof SealedInventoryP7G109Schema>['manifest'])=>{
  const e=manifest.entries.find(x=>x.ownerId===p.ownerId&&
    x.gameId===p.gameId&&x.snapId===p.snapId);
  if(!e)throw Error('INVENTORY_CANDIDATE_NOT_FOUND');
  return {
    caseSha256:developmentAdmissionSha256([p.ownerId,p.gameId,p.snapId]),
    canonicalPlaySha256:developmentAdmissionSha256([p.ownerId,e.canonicalPlayId]),
    mediaIdentitySha256:developmentAdmissionSha256(e.sourceMediaSha256)
  };
};

function verifyLedger(
 anchor:OfflineGovernanceAnchor,ledger:readonly OfflineGovernanceEvent[],
 operatorPem:string
):{state:State}|{code:string}{
  if(anchor.checkpointSequence!==ledger.length ||
    (anchor.checkpointSequence===0&&anchor.checkpointHeadSha256!==OFFLINE_LEDGER_GENESIS_SHA256))
    return {code:'TRUSTED_CHECKPOINT_MISMATCH'};
  const s:State={
    tip:OFFLINE_LEDGER_GENESIS_SHA256,sequence:0,lastTimestamp:'',
    usedNonces:new Set(),decisions:new Map(),pinnedReviews:new Map(),
    playKeys:new Set(),mediaKeys:new Set()
  };
  const pub=createPublicKey(operatorPem);
  for(const row of ledger){
    const parsed=OfflineGovernanceEventSchema.safeParse(row);
    if(!parsed.success)return {code:'INVALID_AUDIT_EVENT'};
    const {body,signatureBase64,eventHashSha256}=parsed.data;
    if(body.sequence!==s.sequence+1 ||
      body.previousEventHashSha256!==s.tip ||
      body.operatorKeyId!==anchor.operatorKeyId ||
      body.keyRegistrySha256!==anchor.keyRegistrySha256||
      body.inventorySha256!==anchor.inventorySha256||
      body.occurredAt<s.lastTimestamp)
      return {code:'BROKEN_AUDIT_CHAIN'};
    if(s.usedNonces.has(body.oneTimeNonceSha256))
      return {code:'REPLAYED_AUDIT_NONCE'};
    const sig=Buffer.from(signatureBase64,'base64');
    if(sig.length!==64||sig.toString('base64')!==signatureBase64||
      !verify(null,offlineGovernanceEventMessage(body),pub,sig) ||
      offlineGovernanceEventSha256(parsed.data)!==eventHashSha256)
      return {code:'INVALID_AUDIT_SIGNATURE_OR_HASH'};

    const prior=s.decisions.get(body.caseSha256);
    if(body.action==='RECOMMEND_DEVELOPMENT'){
      if(prior||s.playKeys.has(body.canonicalPlaySha256)||
        s.mediaKeys.has(body.mediaIdentitySha256))
        return {code:'DUPLICATE_OR_REPLAYED_CASE'};
      s.decisions.set(body.caseSha256,'RECOMMENDED');
      s.pinnedReviews.set(body.caseSha256,body.reviewFingerprintSha256);
      s.playKeys.add(body.canonicalPlaySha256);
      s.mediaKeys.add(body.mediaIdentitySha256);
    }else{
      if(prior!=='RECOMMENDED' ||
        s.pinnedReviews.get(body.caseSha256)!==body.reviewFingerprintSha256 ||
        !s.playKeys.has(body.canonicalPlaySha256)||
        !s.mediaKeys.has(body.mediaIdentitySha256))
        return {code:'INVALID_OR_REPEATED_REVOCATION'};
      s.decisions.set(body.caseSha256,'REVOKED');
      // Tombstones intentionally persist: revocation never frees an alias.
    }
    s.usedNonces.add(body.oneTimeNonceSha256);
    s.lastTimestamp=body.occurredAt;
    s.tip=eventHashSha256;
    s.sequence=body.sequence;
  }
  if(s.tip!==anchor.checkpointHeadSha256)
    return {code:'TRUSTED_CHECKPOINT_MISMATCH'};
  return {state:s};
}

/**
 * The caller may only use an independently pinned anchor and a complete,
 * already signed ledger checkpoint. Outputs an UNSIGNED candidate event to be
 * separately signed and committed by an authorized operator in a FUTURE gate.
 * This is not an append method, not WORM storage, and not a write credential.
 */
export function planOfflineGovernanceDecision(input:{
  packet:unknown;signedInventory:unknown;reviews:unknown;keyRegistry:unknown;
  trustedAnchor:unknown;operatorPublicKeyPem:string;
  ledger:unknown;request:unknown;
}):OfflineGovernancePlanResult{
  const p=OfflineDevelopmentAdmissionPacketSchema.safeParse(input.packet);
  const inv=SealedInventoryP7G109Schema.safeParse(input.signedInventory);
  const anchor=OfflineGovernanceAnchorSchema.safeParse(input.trustedAnchor);
  const entries=z.array(OfflineGovernanceEventSchema).max(10000).safeParse(input.ledger);
  const request=OfflineGovernanceRequestSchema.safeParse(input.request);
  if(!p.success||!inv.success||!anchor.success||!entries.success||!request.success)
    return rejected('INVALID_OFFLINE_GOVERNANCE_INPUT');
  try{
    if(offlineRegistrySha256(input.keyRegistry)!==anchor.data.keyRegistrySha256||
       developmentAdmissionSha256(inv.data.manifest)!==anchor.data.inventorySha256||
       offlineOperatorPublicKeySha256(input.operatorPublicKeyPem)!==
         anchor.data.operatorPublicKeySha256)
      return rejected('UNTRUSTED_OR_STALE_OPERATOR_PIN');
  }catch{return rejected('UNTRUSTED_OR_STALE_OPERATOR_PIN');}
  const signedReview=reviewSignedDevelopmentAdmission(
    p.data,inv.data,input.reviews,input.keyRegistry
  );
  if(signedReview.status!=='PENDING_AUTHORIZED_PROVISIONING'||
     !signedReview.reviewFingerprintSha256)
    return rejected('SIGNED_DEVELOPMENT_REVIEW_REJECTED');
  let audit:{state:State}|{code:string};
  try{
    audit=verifyLedger(anchor.data,entries.data,input.operatorPublicKeyPem);
  }catch{return rejected('AUDIT_VERIFICATION_FAILED');}
  if('code' in audit)return rejected(audit.code);
  const state=audit.state;
  const {caseSha256,canonicalPlaySha256,mediaIdentitySha256}=
    identityOf(p.data,inv.data.manifest);
  if(state.usedNonces.has(request.data.oneTimeNonceSha256))
    return rejected('REPLAYED_AUTHORIZATION_NONCE');
  if(request.data.occurredAt<state.lastTimestamp)
    return rejected('NON_MONOTONIC_AUDIT_TIME');
  const prior=state.decisions.get(caseSha256);
  if(request.data.action==='RECOMMEND_DEVELOPMENT'){
    if(prior||state.playKeys.has(canonicalPlaySha256)||
       state.mediaKeys.has(mediaIdentitySha256))
      return rejected('DUPLICATE_OR_PREVIOUSLY_REVOKED_SAMPLE');
  }else if(prior!=='RECOMMENDED'||
           state.pinnedReviews.get(caseSha256)!==signedReview.reviewFingerprintSha256)
    return rejected('NO_ACTIVE_MATCHING_RECOMMENDATION_TO_REVOKE');
  // Deliberately unsigned and never an authorized grant.
  return {
    status:'PENDING_EXTERNAL_OPERATOR_SIGNATURE',code:'OFFLINE_GOVERNANCE_ONLY',
    plannedEvent:{
      contract:OFFLINE_GOVERNANCE_CONTRACT,
      sequence:state.sequence+1,previousEventHashSha256:state.tip,
      action:request.data.action,caseSha256,canonicalPlaySha256,
      mediaIdentitySha256,reviewFingerprintSha256:signedReview.reviewFingerprintSha256,
      keyRegistrySha256:anchor.data.keyRegistrySha256,
      inventorySha256:anchor.data.inventorySha256,
      operatorKeyId:anchor.data.operatorKeyId,
      oneTimeNonceSha256:request.data.oneTimeNonceSha256,
      occurredAt:request.data.occurredAt
    }
  };
}
