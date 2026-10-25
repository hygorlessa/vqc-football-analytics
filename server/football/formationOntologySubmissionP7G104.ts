/**
 * P7-G10.4 — guarded coach annotation request.
 * Only an explicitly reviewed DEVELOPMENT snap can be appended.
 * Never modifies the legacy coach references, SnapMaster or analytics.
 */
import {z} from 'zod';
import type {SnapMaster} from '../types/football';
import {FormationOntologyAnnotationSchema} from './formationOntologyAnnotationP7G104';

export const FormationOntologySubmissionSchema=z.object({
  expectedSnapMomentSeconds:z.number().finite().nonnegative(),
  annotation:FormationOntologyAnnotationSchema
}).strict();
export type FormationOntologySubmission=z.infer<typeof FormationOntologySubmissionSchema>;
export interface StoredFormationOntologyAnnotation {
  annotationId:string;
  ownerId:string;
  gameId:string;
  snapId:string;
  evidenceVersion:number;
  snapMomentSeconds:number;
  reviewerUid:string;
  createdAt:string;
  data:FormationOntologySubmission['annotation'];
}
export type SubmissionDecision =
  | {ok:true;data:FormationOntologySubmission}
  | {ok:false;status:400|409|422;code:string;message:string};

/** Stateless gate. Repository must recheck the same predicates inside its write transaction. */
export function assessFormationOntologySubmission(snap:SnapMaster,raw:unknown):SubmissionDecision {
  const parsed=FormationOntologySubmissionSchema.safeParse(raw);
  if(!parsed.success)return {ok:false,status:400,code:'ONTOLOGY_ANNOTATION_INVALID',message:'Campos ou evidências da formação inválidos.'};
  const {annotation:a,expectedSnapMomentSeconds:t}=parsed.data;
  if(a.partition!=='DEVELOPMENT'||a.source!=='COACH_MANUAL'||a.reviewState==='UNVERIFIED_AI_HYPOTHESIS')
    return {ok:false,status:422,code:'DEVELOPMENT_COACH_ONLY',message:'Apenas anotações humanas de desenvolvimento.'};
  if(a.lineage.snapId!==snap.snapId||a.lineage.evidenceVersion!==(snap.evidenceVersion??1)||
    a.lineage.analysisRunId!==(snap.currentAnalysisRunId??null)||
    !Number.isFinite(snap.snapMomentSeconds)||Math.abs(snap.snapMomentSeconds-t)>0.01)
    return {ok:false,status:409,code:'STALE_FORMATION_EVIDENCE',message:'Snap, execução ou T=0 mudou; revise antes de salvar.'};
  if(snap.segmentationStatus!=='COACH_CONFIRMED')
    return {ok:false,status:422,code:'SNAP_NOT_CONFIRMED',message:'Confirme T=0 antes de registrar a formação.'};
  if(a.lineage.sourceSha256!==null)
    return {ok:false,status:400,code:'UNVERIFIED_SOURCE_HASH',message:'Hash de mídia só pode ser vinculado por serviço confiável.'};
  const allowed=new Set((snap.extractedFrames??[])
    .filter(f=>(f.evidenceVersion===undefined||f.evidenceVersion===(snap.evidenceVersion??1))&&
      (f.phase==='PRE-SNAP'||f.phase==='SNAP'))
    .map(f=>f.index));
  if(a.lineage.frameIndices.some(i=>!allowed.has(i)) ||
    a.atSnap.left.evidenceFrameIndices.some(i=>!allowed.has(i)) ||
    a.atSnap.right.evidenceFrameIndices.some(i=>!allowed.has(i))) {
    return {ok:false,status:409,code:'STALE_OR_NONPRESNAP_FRAME',message:'Os frames citados não estão no conjunto pré-snap/snap atual.'};
  }
  if(a.reviewState==='COACH_REVIEWED'){
    const snapFrames=new Set((snap.extractedFrames??[])
      .filter(f=>f.phase==='SNAP' &&
        (f.evidenceVersion===undefined||f.evidenceVersion===(snap.evidenceVersion??1)))
      .map(f=>f.index));
    if(!a.atSnap.left.evidenceFrameIndices.some(i=>snapFrames.has(i)) ||
       !a.atSnap.right.evidenceFrameIndices.some(i=>snapFrames.has(i)))
      return {ok:false,status:422,code:'COACH_REVIEW_NEEDS_SNAP_FRAME',
        message:'Uma revisão humana confirmada exige evidência SNAP nos dois lados.'};
  }
  return {ok:true,data:parsed.data};
}
