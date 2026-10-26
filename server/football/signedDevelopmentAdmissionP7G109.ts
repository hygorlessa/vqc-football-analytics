/**
 * P7-G10.9: OFFLINE, read-only cryptographic review of proposed developmental data.
 *
 * HARD BOUNDARY: Never creates an APPROVED attestation, edits Firestore, accesses
 * videos, reads real GOLD/HOLDOUT or accepts a caller-selected key as trusted.
 * Trust keys MUST be supplied by a separately controlled, pinned operator registry.
 * A passing review only means "ready for a separate, authorized provisioning gate".
 */
import {createHash,createPublicKey,verify} from 'node:crypto';
import {z} from 'zod';
import {
  OfflineDevelopmentAdmissionPacketSchema,
  screenDevelopmentAdmissionPacket
} from './offlineDevelopmentAdmissionP7G108';

const id=z.string().min(1).max(200);
const sha=z.string().regex(/^[a-f0-9]{64}$/);
const signature=z.string().regex(/^[A-Za-z0-9+/]{86}==$/);
const timestamp=z.string().datetime();
const role=z.enum(['DATASET_CUSTODIAN','SECURITY_REVIEWER','FOOTBALL_QC_REVIEWER']);

export const SignedInventoryManifestP7G109Schema=z.object({
  contract:z.literal('VQC-P7G10.9-INVENTORY-01'),
  inventoryId:id,
  generation:z.number().int().min(1),
  declaredCoverage:z.literal('FULL_CROSS_PARTITION_PLAY_LINEAGE'),
  entries:z.array(z.object({
    snapId:id,gameId:id,ownerId:id,
    canonicalPlayId:id,
    sourceMediaSha256:sha,
    partition:z.enum(['DEVELOPMENT','HOLDOUT','GOLD','UNKNOWN'])
  }).strict()).min(1).max(20000)
}).strict();
export const SealedInventoryP7G109Schema=z.object({
  manifest:SignedInventoryManifestP7G109Schema,
  signerKeyId:id,
  signatureBase64:signature
}).strict();
export const ReviewApprovalP7G109Schema=z.object({
  keyId:id,
  reviewerUid:id,
  role:z.enum(['SECURITY_REVIEWER','FOOTBALL_QC_REVIEWER']),
  decision:z.literal('RECOMMEND_DEVELOPMENT_ONLY'),
  reviewedAt:timestamp,
  signatureBase64:signature
}).strict();
export const OfflineKeyRegistryP7G109Schema=z.array(z.object({
  keyId:id,
  reviewerUid:id,
  role,
  publicKeyPem:z.string().min(80).max(1200),
  revoked:z.boolean()
}).strict()).min(3).max(50);

export type InventoryManifestP7G109=z.infer<typeof SignedInventoryManifestP7G109Schema>;
export type ReviewApprovalP7G109=z.infer<typeof ReviewApprovalP7G109Schema>;
export type OfflineKeyRegistryP7G109=z.infer<typeof OfflineKeyRegistryP7G109Schema>;
export type SignedInventoryP7G109=z.infer<typeof SealedInventoryP7G109Schema>;

function canonicalJson(raw:unknown):string{
  if(raw===null||typeof raw==='string'||typeof raw==='number'||typeof raw==='boolean')
    return JSON.stringify(raw);
  if(Array.isArray(raw))return '['+raw.map(canonicalJson).join(',')+']';
  if(raw&&typeof raw==='object'){
    const fields=raw as Record<string,unknown>;
    return '{'+Object.keys(fields).sort().map(key=>
      JSON.stringify(key)+':'+canonicalJson(fields[key])).join(',')+'}';
  }
  throw new Error('NON_CANONICAL_ADMISSION_INPUT');
}
export function developmentAdmissionSha256(raw:unknown):string{
  return createHash('sha256').update(canonicalJson(raw),'utf8').digest('hex');
}
export function signedInventoryMessage(manifest:InventoryManifestP7G109):Buffer{
  return Buffer.from('VQC-P7G10.9-INVENTORY-ED25519-V1:'+developmentAdmissionSha256(manifest),'utf8');
}
export function signedReviewMessage(
  packetHash:string,inventoryHash:string,
  details:Pick<ReviewApprovalP7G109,'keyId'|'reviewerUid'|'role'|'decision'|'reviewedAt'>
):Buffer{
  // Never sign fields outside the explicitly defined signed envelope.
  // In particular, signatureBase64 is excluded to avoid self-reference.
  const {keyId,reviewerUid,role,decision,reviewedAt}=details;
  return Buffer.from('VQC-P7G10.9-REVIEW-ED25519-V1:'+developmentAdmissionSha256({
    packetHash,inventoryHash,details:{keyId,reviewerUid,role,decision,reviewedAt}
  }),'utf8');
}

export type AdmissionReviewResultP7G109={
  status:'REJECTED'|'PENDING_AUTHORIZED_PROVISIONING';
  reasons:string[];
  /** An unsigned diagnostic fingerprint, NEVER a Firestore admission credential. */
  reviewFingerprintSha256:string|null;
};

function verifiedEd25519(message:Buffer,base64:string,pem:string):boolean{
  try{
    const binary=Buffer.from(base64,'base64');
    if(binary.length!==64||binary.toString('base64')!==base64)return false;
    const pub=createPublicKey(pem);
    if(pub.asymmetricKeyType!=='ed25519')return false;
    return verify(null,message,pub,binary);
  }catch{return false;}
}

/**
 * Keys are NOT read from the packet or media. The caller MUST load them from a
 * separately pinned operator registry. This function has zero side effects.
 * All test fixtures are generated ephemerally and contain only fake identities.
 */
export function reviewSignedDevelopmentAdmission(
  packetRaw:unknown,
  inventoryRaw:unknown,
  approvalsRaw:unknown,
  trustedKeysRaw:unknown
):AdmissionReviewResultP7G109{
  const reject=(reason:string):AdmissionReviewResultP7G109=>({
    status:'REJECTED',reasons:[reason],reviewFingerprintSha256:null
  });
  const packet=OfflineDevelopmentAdmissionPacketSchema.safeParse(packetRaw);
  const inventory=SealedInventoryP7G109Schema.safeParse(inventoryRaw);
  const approvals=z.array(ReviewApprovalP7G109Schema).length(2).safeParse(approvalsRaw);
  const registry=OfflineKeyRegistryP7G109Schema.safeParse(trustedKeysRaw);
  if(!packet.success||!inventory.success||!approvals.success||!registry.success)
    return reject('INVALID_SIGNED_ADMISSION_INPUT');
  if(screenDevelopmentAdmissionPacket(packet.data).status!=='PENDING_TRUSTED_PROVISIONING')
    return reject('INITIAL_DEVELOPMENT_SCREENING_FAILED');

  // Registry controls live outside the document being reviewed, and identities
  // cannot be duplicated, renamed or backed by a shared cryptographic key.
  const keys=new Map<string,(typeof registry.data)[number]>();
  const publicKeys=new Set<string>();
  for(const key of registry.data){
    if(keys.has(key.keyId)||key.revoked)return reject('KEY_REGISTRY_NOT_TRUSTED');
    let fingerprint:string;
    try{
      const pub=createPublicKey(key.publicKeyPem);
      if(pub.asymmetricKeyType!=='ed25519')return reject('KEY_REGISTRY_NOT_ED25519');
      fingerprint=createHash('sha256').update(pub.export({format:'der',type:'spki'})).digest('hex');
    }catch{return reject('KEY_REGISTRY_NOT_ED25519');}
    if(publicKeys.has(fingerprint))return reject('SHARED_APPROVER_PUBLIC_KEY');
    publicKeys.add(fingerprint);
    keys.set(key.keyId,key);
  }
  const sealed=inventory.data,manifest=sealed.manifest;
  const custodian=keys.get(sealed.signerKeyId);
  if(!custodian||custodian.role!=='DATASET_CUSTODIAN'||
    custodian.reviewerUid===packet.data.coachReviewerUid||
    custodian.reviewerUid===packet.data.ownerId||
    !verifiedEd25519(signedInventoryMessage(manifest),sealed.signatureBase64,custodian.publicKeyPem))
    return reject('INVENTORY_CUSTODIAN_SIGNATURE_INVALID');

  const manifestHash=developmentAdmissionSha256(manifest);
  if(packet.data.inventorySnapshotSha256!==manifestHash)
    return reject('INVENTORY_DIGEST_MISMATCH');

  // A signed custodian declaration cannot by itself prove inventory completeness.
  // Fail on ANY visible alias of the candidate play, including distinct snap IDs,
  // content-equal media, and cross-partition play families. Never return hashes.
  const sameSnap=manifest.entries.filter(e=>
    e.ownerId===packet.data.ownerId && e.gameId===packet.data.gameId &&
    e.snapId===packet.data.snapId);
  if(sameSnap.length!==1)return reject('INVENTORY_SNAP_MISSING_OR_AMBIGUOUS');
  const candidate=sameSnap[0];
  if(candidate.partition!=='DEVELOPMENT'||
     candidate.sourceMediaSha256!==packet.data.sourceMediaSha256)
    return reject('INVENTORY_CANDIDATE_NOT_DEVELOPMENT');
  const matchingAliases=manifest.entries.filter(e=>
    e.canonicalPlayId===candidate.canonicalPlayId ||
    e.sourceMediaSha256===candidate.sourceMediaSha256);
  if(matchingAliases.length!==1)
    return reject('CROSS_PARTITION_OR_DUPLICATE_PLAY_LINEAGE');

  const packetHash=developmentAdmissionSha256(packet.data);
  const roles=new Set<string>(),reviewerIds=new Set<string>();
  const approvingKeyIds=new Set<string>();
  for(const a of approvals.data){
    const pub=keys.get(a.keyId);
    if(!pub||pub.role!==a.role||pub.reviewerUid!==a.reviewerUid||
       pub.role==='DATASET_CUSTODIAN'||
       a.keyId===sealed.signerKeyId||
       a.reviewerUid===packet.data.coachReviewerUid||
       a.reviewerUid===packet.data.ownerId||
       !verifiedEd25519(signedReviewMessage(packetHash,manifestHash,a),
         a.signatureBase64,pub.publicKeyPem))
      return reject('INDEPENDENT_REVIEW_SIGNATURE_INVALID');
    roles.add(a.role);reviewerIds.add(a.reviewerUid);approvingKeyIds.add(a.keyId);
  }
  if(roles.size!==2||reviewerIds.size!==2||approvingKeyIds.size!==2)
    return reject('INDEPENDENT_REVIEW_ROLES_MISSING');
  // Compatibility with P7-G10.8: independentlyReviewedBy must equal the
  // actual authenticated-in-cryptography reviewer identities (not self-claims).
  if(packet.data.independentlyReviewedBy.length!==2 ||
    new Set(packet.data.independentlyReviewedBy).size!==2 ||
    !packet.data.independentlyReviewedBy.every(uid=>reviewerIds.has(uid)))
    return reject('PACKET_REVIEWERS_NOT_SIGNATURE_BOUND');

  return {
    status:'PENDING_AUTHORIZED_PROVISIONING',
    reasons:['CUSTODIAN_DECLARED_COVERAGE_NOT_EXTERNALLY_PROVEN',
      'OPERATOR_TRUST_REGISTRY_NEEDS_PINNING','NO_FIRESTORE_WRITE_AUTHORITY',
      'PROVISIONING_REQUIRES_SEPARATE_APPROVAL_AND_AUDIT'],
    reviewFingerprintSha256:developmentAdmissionSha256({
      packetHash,manifestHash,approvals:approvals.data.map(a=>({
        keyId:a.keyId,reviewerUid:a.reviewerUid,role:a.role,signatureBase64:a.signatureBase64
      })).sort((a,b)=>a.role.localeCompare(b.role))
    })
  };
}
