import {z} from 'zod';
import type {SnapMaster,ExtractedFrameRecord} from '../types/football';
import type {CoachFormationReference} from './coachFormationReference';

export const SingleFrameBenchmarkInputSchema=z.object({
  frameIndex:z.number().int().min(0).max(99),
  referenceId:z.string().min(5).max(150),
  expectedEvidenceVersion:z.number().int().min(1),
  expectedSnapMomentSeconds:z.number().finite().nonnegative(),
  expectedModel:z.string().min(1).max(120),
  acknowledgeCost:z.literal(true)
}).strict();
export type SingleFrameBenchmarkInput=z.infer<typeof SingleFrameBenchmarkInputSchema>;
export const SingleFramePredictionSchema=z.object({
  formation:z.enum(['TRIPS LEFT','TRIPS RIGHT','TRIPS LEFT 3X0','TRIPS RIGHT 0X3','DOUBLES 2X2','UNKNOWN']),
  distribution:z.enum(['3X1','1X3','3X0','0X3','2X2','UNKNOWN']),
  tripsSide:z.enum(['LEFT','RIGHT','NONE','UNKNOWN']),
  visualEvidence:z.string().trim().max(500),
  limitations:z.string().trim().max(500)
}).strict();
export type SingleFramePrediction=z.infer<typeof SingleFramePredictionSchema>;
export interface SingleFrameBenchmarkRecord {
  benchmarkId:string;ownerId:string;gameId:string;snapId:string;
  modelName:string;analysisRunId:string;
  referenceId:string;partition:'DEVELOPMENT'|'HOLDOUT';
  coachFormation:string;predictedFormation:SingleFramePrediction['formation'];
  verdict:'MATCH'|'MISMATCH'|'INDETERMINATE';reason:string;
  frameIndex:number;frameGcsUri:string;frameOffsetSeconds:number;frameTimestampSeconds:number;
  snapMomentSeconds:number;evidenceVersion:number;
  parsed:boolean;prediction:SingleFramePrediction|null;
  createdAt:string;
}
/** Static constraints on the input before any Vertex call. */
export function checkSingleFrameEligibility(snap:SnapMaster,references:readonly CoachFormationReference[],
  input:SingleFrameBenchmarkInput):{ok:true;frame:ExtractedFrameRecord;reference:CoachFormationReference}|
  {ok:false;code:string;message:string}{
  if(snap.segmentationStatus!=='COACH_CONFIRMED'||snap.frameExtractionStatus!=='COMPLETED')
    return {ok:false,code:'MEDIA_NOT_READY',message:'Confirme T=0 e extraia os frames antes do teste.'};
  if((snap.evidenceVersion??1)!==input.expectedEvidenceVersion||
    !Number.isFinite(snap.snapMomentSeconds)||
    Math.abs(snap.snapMomentSeconds-input.expectedSnapMomentSeconds)>0.01)
    return {ok:false,code:'STALE_EVIDENCE',message:'O T=0 ou a versão dos frames mudou. Atualize os dados.'};
  const frame=snap.extractedFrames?.find(f=>f.index===input.frameIndex);
  if(!frame||frame.evidenceVersion!==undefined&&frame.evidenceVersion!==input.expectedEvidenceVersion ||
    !frame.gcsUri.startsWith('gs://')||
    !(frame.phase==='SNAP'||frame.phase==='PRE-SNAP')||
    frame.offsetFromSnapSeconds < -0.30 || frame.offsetFromSnapSeconds > 0.125)
    return {ok:false,code:'FRAME_NOT_ELIGIBLE',message:'Selecione um frame pré-snap ou do snap, correspondente à versão atual.'};
  const current=references.filter(r=>r.evidenceVersion===input.expectedEvidenceVersion&&
    Math.abs(r.snapMomentSeconds-input.expectedSnapMomentSeconds)<=0.01&&r.ownerId===snap.ownerId);
  const ref=current.find(r=>r.referenceId===input.referenceId);
  if(!ref||ref.gameId!==snap.gameId||ref.snapId!==snap.snapId)
    return {ok:false,code:'REFERENCE_NOT_CURRENT',message:'Cadastre ou selecione uma referência humana da versão atual.'};
  if(new Set(current.map(r=>r.formation)).size>1)
    return {ok:false,code:'CONFLICTING_REFERENCES',message:'Referências humanas divergentes: resolva o conflito antes do benchmark.'};
  return {ok:true,frame,reference:ref};
}
export function parseSingleFramePrediction(text:unknown):SingleFramePrediction|null{
  if(typeof text!=='string'||text.length>4096)return null;
  let data:unknown;
  try{data=JSON.parse(text)}catch{return null}
  const parsed=SingleFramePredictionSchema.safeParse(data);
  if(!parsed.success)return null;
  const p=parsed.data;
  const mapped={
    'TRIPS LEFT':['3X1','LEFT'],'TRIPS RIGHT':['1X3','RIGHT'],
    'TRIPS LEFT 3X0':['3X0','LEFT'],'TRIPS RIGHT 0X3':['0X3','RIGHT'],
    'DOUBLES 2X2':['2X2','NONE'],'UNKNOWN':['UNKNOWN','UNKNOWN']
  } as const;
  const [expectedDistribution,expectedSide]=mapped[p.formation];
  if(p.distribution!==expectedDistribution||p.tripsSide!==expectedSide)return null;
  return p;
}
export function compareSingleFramePrediction(prediction:SingleFramePrediction|null,
 reference:CoachFormationReference):{verdict:SingleFrameBenchmarkRecord['verdict'];reason:string}{
  if(!prediction || prediction.formation==='UNKNOWN'||reference.formation==='UNKNOWN')return {
    verdict:'INDETERMINATE',reason:'Sem classificação sustentada, ou saída estruturada inconsistente.'
  };
  if(prediction.formation===reference.formation)return {verdict:'MATCH',reason:'Formação coincide com a referência humana atual.'};
  return {verdict:'MISMATCH',reason:'Formação diverge da referência humana atual; revisar frame e orientação ofensiva.'};
}
