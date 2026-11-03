/**
 * P7-G10.8: pure OFFLINE admission packet screening.
 * IMPORTANT: This DOES NOT authorize a Firestore write or create the trusted
 * formationDatasetAttestations document. Final approval requires an independently
 * controlled inventory, human dual-control and a separate authorized operation.
 * Never infer development partition from a UI label or empty blocklist.
 */
import {z} from 'zod';

export const OfflineDevelopmentAdmissionPacketSchema=z.object({
  packetContract:z.literal('VQC-P7G10.8-DEVELOPMENT-ADMISSION-PACKET-01'),
  proposedPartition:z.enum(['DEVELOPMENT','HOLDOUT']),
  snapId:z.string().min(1).max(200),
  gameId:z.string().min(1).max(200),
  ownerId:z.string().min(1).max(200),
  evidenceVersion:z.number().int().min(1),
  analysisRunId:z.string().min(1).max(200).nullable(),
  coachReviewerUid:z.string().min(1).max(200),
  sourceMediaSha256:z.string().regex(/^[a-f0-9]{64}$/),
  inventorySnapshotSha256:z.string().regex(/^[a-f0-9]{64}$/).nullable(),
  inventoryClassification:z.enum(['UNVERIFIED','DEVELOPMENT','HOLDOUT','CONFLICT']),
  independentlyReviewedBy:z.array(z.string().min(1).max(200)).max(5),
  trainingExposure:z.enum(['KNOWN_DEVELOPMENT','UNDETERMINED','RESERVED_EVALUATION']),
  notes:z.string().max(1000)
}).strict();
export type OfflineDevelopmentAdmissionPacket=z.infer<typeof OfflineDevelopmentAdmissionPacketSchema>;

export type AdmissionScreening={
  status:'REJECTED'|'PENDING_TRUSTED_PROVISIONING';
  reasons:string[];
};

/** Read-only triage: no hashes computed from private media; no trust escalation. */
export function screenDevelopmentAdmissionPacket(raw:unknown):AdmissionScreening{
  const p=OfflineDevelopmentAdmissionPacketSchema.safeParse(raw);
  if(!p.success)return {status:'REJECTED',reasons:['INVALID_PACKET']};
  const v=p.data,reasons:string[]=[];
  if(v.proposedPartition!=='DEVELOPMENT'||v.inventoryClassification==='HOLDOUT'||
     v.inventoryClassification==='CONFLICT'||v.trainingExposure==='RESERVED_EVALUATION')
    reasons.push('HOLDOUT_OR_RESERVED_SOURCE');
  if(v.inventoryClassification!=='DEVELOPMENT'||v.inventorySnapshotSha256===null)
    reasons.push('INVENTORY_NOT_INDEPENDENTLY_VERIFIED');
  if(v.trainingExposure!=='KNOWN_DEVELOPMENT')
    reasons.push('TRAINING_EXPOSURE_NOT_ADMITTED');
  if(new Set(v.independentlyReviewedBy).size<2||
     v.independentlyReviewedBy.includes(v.coachReviewerUid))
    reasons.push('INDEPENDENT_TWO_PERSON_REVIEW_MISSING');
  return reasons.length?{status:'REJECTED',reasons}:
    {status:'PENDING_TRUSTED_PROVISIONING',reasons:[
      'MANUAL_SIGNOFF_REQUIRED','NO_FIRESTORE_AUTHORITY','CROSS_DATASET_LEAKAGE_CHECK_REQUIRED'
    ]};
}
