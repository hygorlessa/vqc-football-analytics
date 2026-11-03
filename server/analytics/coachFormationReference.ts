import { z } from 'zod';
import type { SnapMaster } from '../types/football';
export const CoachFormationInputSchema=z.object({
  formation:z.enum(['TRIPS LEFT','TRIPS RIGHT','TRIPS LEFT 3X0','TRIPS RIGHT 0X3','DOUBLES 2X2','UNKNOWN']),
  expectedEvidenceVersion:z.number().int().min(1),
  expectedSnapMomentSeconds:z.number().nonnegative().refine(Number.isFinite),
  note:z.string().max(600).optional(),
  benchmarkPartition:z.enum(['DEVELOPMENT','HOLDOUT']).optional()
}).strict();
export type CoachFormationInput=z.infer<typeof CoachFormationInputSchema>;
export interface CoachFormationReference {
  referenceId:string; snapId:string; gameId:string; ownerId:string;
  reviewerUid:string; reviewerEmail?:string; source:'COACH_ATTESTATION';
  formation:CoachFormationInput['formation']; atSnapDistribution:'3X1'|'1X3'|'3X0'|'0X3'|'2X2'|'UNKNOWN';
  tripsSide:'LEFT'|'RIGHT'|'NONE'|'UNKNOWN'; evidenceVersion:number;
  analysisRunId:string|null; snapMomentSeconds:number; evidenceFrameIndices:number[];
  note:string; benchmarkPartition?:'DEVELOPMENT'|'HOLDOUT'; createdAt:string;
}
export function assessCoachFormationReference(snap:SnapMaster,raw:unknown):
 {ok:true;data:Omit<CoachFormationReference,'referenceId'|'snapId'|'gameId'|'ownerId'|'reviewerUid'|'reviewerEmail'|'createdAt'>}|
 {ok:false;status:400|409|422;errorCode:string;message:string}{
  const parsed=CoachFormationInputSchema.safeParse(raw);
  if(!parsed.success)return {ok:false,status:400,errorCode:'INVALID_COACH_REFERENCE',message:'Payload de referência inválido.'};
  if(snap.segmentationStatus!=='COACH_CONFIRMED')return {ok:false,status:422,errorCode:'SNAP_NOT_CONFIRMED',message:'Confirme T=0 antes de registrar a formação.'};
  const p=parsed.data;
  if((snap.evidenceVersion??1)!==p.expectedEvidenceVersion||!Number.isFinite(snap.snapMomentSeconds)||
     Math.abs(snap.snapMomentSeconds-p.expectedSnapMomentSeconds)>0.01)
    return {ok:false,status:409,errorCode:'STALE_REFERENCE',message:'Snap alterado; recarregue antes de salvar.'};
  const m={
   'TRIPS LEFT':{atSnapDistribution:'3X1',tripsSide:'LEFT'},
   'TRIPS RIGHT':{atSnapDistribution:'1X3',tripsSide:'RIGHT'},
   'TRIPS LEFT 3X0':{atSnapDistribution:'3X0',tripsSide:'LEFT'},
   'TRIPS RIGHT 0X3':{atSnapDistribution:'0X3',tripsSide:'RIGHT'},
   'DOUBLES 2X2':{atSnapDistribution:'2X2',tripsSide:'NONE'},
   'UNKNOWN':{atSnapDistribution:'UNKNOWN',tripsSide:'UNKNOWN'}
  } as const;
  return {ok:true,data:{source:'COACH_ATTESTATION',formation:p.formation,...m[p.formation],
    evidenceVersion:snap.evidenceVersion??1,analysisRunId:snap.currentAnalysisRunId??null,
    snapMomentSeconds:snap.snapMomentSeconds,evidenceFrameIndices:[],note:p.note?.trim()||'',
    benchmarkPartition:p.benchmarkPartition||'DEVELOPMENT'}};
}
