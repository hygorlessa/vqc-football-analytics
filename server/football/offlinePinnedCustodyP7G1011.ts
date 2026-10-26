/**
 * P7-G10.11: independent, OFFLINE checkpoint-custody verification.
 *
 * This is NOT a source of trust. `trustedRoot` and custody public key must
 * originate from a distinct, pinned operator process/out-of-band channel.
 * A caller submitting their own root and key gains no authority.
 *
 * No file, Firestore, KMS, network access, private keys, admissions or grants.
 */
import {createHash,createPublicKey,verify} from 'node:crypto';
import {z} from 'zod';
import {
  OfflineGovernanceAnchorSchema,
  offlineOperatorPublicKeySha256,
  offlineRegistrySha256
} from './offlineGovernanceLedgerP7G1010';
import {
  OfflineKeyRegistryP7G109Schema,
  developmentAdmissionSha256
} from './signedDevelopmentAdmissionP7G109';

const sha=z.string().regex(/^[0-9a-f]{64}$/);
const id=z.string().min(1).max(200);
const signature=z.string().regex(/^[A-Za-z0-9+/]{86}==$/);
export const OFFLINE_CUSTODY_CONTRACT='VQC-P7G10.11-CUSTODY-01' as const;

export const OfflinePinnedCustodyRootSchema=z.object({
  contract:z.literal(OFFLINE_CUSTODY_CONTRACT),
  epoch:z.number().int().min(1),
  custodyKeyId:id,
  custodyPublicKeySha256:sha,
  operatorKeyId:id,
  operatorPublicKeySha256:sha,
  keyRegistrySha256:sha,
  inventorySha256:sha,
  expectedSequence:z.number().int().min(0),
  expectedHeadSha256:sha
}).strict();

export const OfflineSignedCheckpointSchema=z.object({
  contract:z.literal(OFFLINE_CUSTODY_CONTRACT),
  epoch:z.number().int().min(1),
  custodyKeyId:id,
  observedAt:z.string().datetime(),
  anchor:OfflineGovernanceAnchorSchema,
  custodySignatureBase64:signature
}).strict();

export type OfflinePinnedCustodyRoot=z.infer<typeof OfflinePinnedCustodyRootSchema>;
export type OfflineSignedCheckpoint=z.infer<typeof OfflineSignedCheckpointSchema>;
type CheckpointUnsigned=Omit<OfflineSignedCheckpoint,'custodySignatureBase64'>;

export function offlineCustodyCheckpointMessage(raw:CheckpointUnsigned):Buffer{
  const parsed=OfflineSignedCheckpointSchema.omit({custodySignatureBase64:true}).parse(raw);
  return Buffer.from('VQC-P7G10.11-CHECKPOINT-ED25519-V1:'+
    developmentAdmissionSha256(parsed),'utf8');
}
export function offlineCustodyPublicKeySha256(pem:string):string{
  const key=createPublicKey(pem);
  if(key.asymmetricKeyType!=='ed25519')throw Error('CUSTODY_KEY_NOT_ED25519');
  return createHash('sha256').update(key.export({format:'der',type:'spki'})).digest('hex');
}
export type OfflineCustodyVerdict={
  status:'REJECTED'|'PINNED_CHECKPOINT_VERIFIED_OFFLINE';
  reason:string;
  /** Only a decoded audit anchor, NEVER a credential or permission grant. */
  auditedAnchor:null|z.infer<typeof OfflineGovernanceAnchorSchema>;
};
const deny=(reason:string):OfflineCustodyVerdict=>({status:'REJECTED',reason,auditedAnchor:null});

/** Verify only; no creation of a trusted root, checkpoint, grant or Firestore record. */
export function verifyIndependentlyPinnedCustody(input:{
  trustedRoot:unknown;
  signedCheckpoint:unknown;
  custodyPublicKeyPem:string;
  operatorPublicKeyPem:string;
  reviewKeyRegistry:unknown;
}):OfflineCustodyVerdict{
  const root=OfflinePinnedCustodyRootSchema.safeParse(input.trustedRoot);
  const checkpoint=OfflineSignedCheckpointSchema.safeParse(input.signedCheckpoint);
  const keys=OfflineKeyRegistryP7G109Schema.safeParse(input.reviewKeyRegistry);
  if(!root.success||!checkpoint.success||!keys.success)
    return deny('INVALID_CUSTODY_SCHEMA');
  const p=root.data,c=checkpoint.data,a=c.anchor;
  if(offlineRegistrySha256(keys.data)!==p.keyRegistrySha256)
    return deny('UNTRUSTED_OR_CHANGED_KEY_REGISTRY');
  let custodyFingerprint:string,operatorFingerprint:string;
  try{
    custodyFingerprint=offlineCustodyPublicKeySha256(input.custodyPublicKeyPem);
    operatorFingerprint=offlineOperatorPublicKeySha256(input.operatorPublicKeyPem);
  }catch{return deny('INVALID_CUSTODY_OR_OPERATOR_KEY');}
  if(p.epoch!==c.epoch||p.custodyKeyId!==c.custodyKeyId||
     p.custodyPublicKeySha256!==custodyFingerprint||
     p.operatorPublicKeySha256!==operatorFingerprint||
     p.operatorKeyId!==a.operatorKeyId ||
     p.keyRegistrySha256!==a.keyRegistrySha256 ||
     p.inventorySha256!==a.inventorySha256 ||
     p.expectedHeadSha256!==a.checkpointHeadSha256||
     p.expectedSequence!==a.checkpointSequence ||
     p.operatorPublicKeySha256!==a.operatorPublicKeySha256 ||
     p.custodyKeyId===p.operatorKeyId)
    return deny('ROOT_CHECKPOINT_OR_KEY_PIN_MISMATCH');

  const reviewFingerprints=new Set<string>();
  const reviewerIdentities=new Set<string>();
  for(const key of keys.data){
    if(key.revoked)return deny('REVOKED_REVIEWER_REGISTRY_KEY');
    try{
      const f=offlineCustodyPublicKeySha256(key.publicKeyPem);
      if(reviewFingerprints.has(f))return deny('DUPLICATE_REVIEW_SIGNING_KEY');
      reviewFingerprints.add(f);
    }catch{return deny('INVALID_REVIEW_PUBLIC_KEY');}
    if(reviewerIdentities.has(key.reviewerUid))return deny('DUPLICATE_REVIEWER_ID');
    reviewerIdentities.add(key.reviewerUid);
  }
  if(reviewFingerprints.has(custodyFingerprint)||
     reviewFingerprints.has(operatorFingerprint)||
     custodyFingerprint===operatorFingerprint)
    return deny('CUSTODY_OPERATOR_REVIEW_KEYS_NOT_INDEPENDENT');

  // Checkpoint's key can only be used to VERIFY its own detached signature.
  // This function will not silently create an independent root.
  try{
    const sig=Buffer.from(c.custodySignatureBase64,'base64');
    if(sig.length!==64||sig.toString('base64')!==c.custodySignatureBase64 ||
      !verify(null,offlineCustodyCheckpointMessage({
        contract:c.contract,epoch:c.epoch,custodyKeyId:c.custodyKeyId,
        observedAt:c.observedAt,anchor:c.anchor
      }),createPublicKey(input.custodyPublicKeyPem),sig))
      return deny('CUSTODY_CHECKPOINT_SIGNATURE_INVALID');
  }catch{return deny('CUSTODY_CHECKPOINT_SIGNATURE_INVALID');}
  return {status:'PINNED_CHECKPOINT_VERIFIED_OFFLINE',
    reason:'INDEPENDENT_ROOT_STILL_REQUIRES_REAL_OPERATOR_CUSTODY',
    auditedAnchor:a};
}
