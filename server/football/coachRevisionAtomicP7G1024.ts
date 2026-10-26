/**
 * P7-G10.24: deterministic planning of coach coverage/front revision records.
 * Must be called with a freshly read snap and persisted via tx.create inside
 * the SAME Firestore transaction as the matching SnapMaster patch.
 * This helper is pure and does not grant write permission.
 */
import type {RevisionLogEntry,SnapMaster} from '../types/football';

export type CoachRevisionField='coverage'|'front';
export type CoachRevisionPlan={
  fields:CoachRevisionField[];
  records:RevisionLogEntry[];
  requireReclassifiedStatus:boolean;
};

export function planCoachRevisionRecords(input:{
  ownerId:string;
  snapId:string;
  before:Readonly<SnapMaster>;
  updates:Readonly<Partial<SnapMaster>>;
  reasonForChange?:string;
  reviewer:string;
  at:string;
  revisionIds:Partial<Record<CoachRevisionField,string>>;
}):CoachRevisionPlan{
  const {ownerId,snapId,before,updates,reasonForChange,reviewer,at,revisionIds}=input;
  if(!ownerId||!snapId||before.ownerId!==ownerId||before.snapId!==snapId)
    throw new Error('VQC_REVISION_OWNER_SNAP_MISMATCH');
  if(!Number.isFinite(Date.parse(at))||!reviewer.trim())
    throw new Error('VQC_REVISION_METADATA_INVALID');
  const fields:CoachRevisionField[]=[];
  const records:RevisionLogEntry[]=[];
  if(!reasonForChange?.trim())return {fields,records,requireReclassifiedStatus:false};
  if(reasonForChange.length>2048)
    throw new Error('VQC_REVISION_REASON_TOO_LONG');
  for(const field of ['coverage','front'] as const){
    const next=updates[field];
    if(next===undefined||next===before[field])continue;
    if(typeof next!=='string'||!next.trim())
      throw new Error('VQC_REVISION_VALUE_INVALID');
    const id=revisionIds[field];
    if(!id||!/^REV-[a-zA-Z0-9-]{8,100}$/.test(id))
      throw new Error('VQC_REVISION_ID_INVALID');
    fields.push(field);
    records.push({
      revisionId:id,snapId,gameId:before.gameId,ownerId,
      fieldName:field,oldValue:before[field],newValue:next,
      oldConfidence:before.tacticalConfidence,
      newConfidence:updates.tacticalConfidence||'CONFIRMED',
      reason:reasonForChange,reviewer,revisionDate:at
    });
  }
  if(new Set(records.map(x=>x.revisionId)).size!==records.length)
    throw new Error('VQC_REVISION_DUPLICATE_ID');
  return {fields,records,requireReclassifiedStatus:records.length>0};
}
