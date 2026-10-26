/**
 * P7-G10.6 AUDIT-FIX: fail-closed, server-authoritative dataset partition gate.
 *
 * The signed-in coach does NOT select the source partition. This attestation
 * must come from a trusted, server-only Firestore document created through a
 * separately approved dataset-admission process (NOT by this API or UI).
 * No automatic backfill or default DEVELOPMENT classification is permitted.
 */
import {z} from 'zod';
import type {SnapMaster} from '../types/football';

export const FORMATION_DATASET_GATE_CONTRACT='VQC-P7G10.6-AUDIT-PARTITION-01' as const;
export const FormationDatasetAttestationSchema=z.object({
  contract:z.literal(FORMATION_DATASET_GATE_CONTRACT),
  source:z.literal('TRUSTED_OFFLINE_ASSIGNMENT'),
  partition:z.enum(['DEVELOPMENT','HOLDOUT']),
  status:z.enum(['APPROVED','REVOKED']),
  snapId:z.string().min(1),
  gameId:z.string().min(1),
  ownerId:z.string().min(1),
  evidenceVersion:z.number().int().min(1),
  analysisRunId:z.string().min(1).nullable(),
  approvedCoachUid:z.string().min(1),
  approvedAt:z.string().datetime()
}).strict();
export type FormationDatasetAttestation=z.infer<typeof FormationDatasetAttestationSchema>;

export function assessDevelopmentPartitionAttestation(
  snap:SnapMaster,ownerId:string,reviewerUid:string,raw:unknown
):{ok:true}|{ok:false;code:string}{
  const parsed=FormationDatasetAttestationSchema.safeParse(raw);
  if(!parsed.success)return {ok:false,code:'DATASET_ATTESTATION_MISSING_OR_INVALID'};
  const p=parsed.data;
  if(p.partition!=='DEVELOPMENT')return {ok:false,code:'HOLDOUT_OR_NONDEVELOPMENT_SNAP'};
  if(p.status!=='APPROVED')return {ok:false,code:'DATASET_APPROVAL_REVOKED'};
  if(p.snapId!==snap.snapId ||p.gameId!==snap.gameId ||p.ownerId!==ownerId ||
     snap.ownerId!==ownerId ||p.approvedCoachUid!==reviewerUid ||
     p.evidenceVersion!==(snap.evidenceVersion??1) ||
     p.analysisRunId!==(snap.currentAnalysisRunId??null))
    return {ok:false,code:'DATASET_ATTESTATION_LINEAGE_MISMATCH'};
  return {ok:true};
}
