import crypto from 'crypto';
import { GCPConfig } from '../config/gcpConfig';
import { isVertexQuotaExhaustion } from '../errors/vertexQuotaHandling';
import { parseVertexUsage, type AiCostAgent, type AiUsageEvent } from '../analytics/costIntelligence';
export interface MeterContext {ownerId:string;gameId:string|null;snapId:string|null;
 analysisRunId:string|null;agent:AiCostAgent;modelName:string;}
/** Exactly one accounting attempt per provider request, independent of QC persistence.
 * Never persists request prompts, film, raw model output, private keys or player data.
 */
export async function meteredVertexCall<T extends {usageMetadata?:unknown}>(
 invoke:()=>Promise<T>,ctx:MeterContext
):Promise<T>{
 const started=Date.now();let result:T|undefined;
 let status:AiUsageEvent['status']='RESPONDED';
 try{result=await invoke();return result;}
 catch(e){status=isVertexQuotaExhaustion(e)?'QUOTA_REJECTED':'REQUEST_FAILED';throw e;}
 finally{
  if(ctx.ownerId){
   const record:AiUsageEvent={eventId:'COST-'+crypto.randomUUID(),ownerId:ctx.ownerId,
    gameId:ctx.gameId,snapId:ctx.snapId,analysisRunId:ctx.analysisRunId,agent:ctx.agent,
    modelName:ctx.modelName,status,occurredAt:new Date().toISOString(),
    latencyMs:Date.now()-started,...parseVertexUsage(result?.usageMetadata)};
   try{await GCPConfig.getFirestore().collection('aiUsageEvents').doc(record.eventId).create(record);}
   catch(e){console.error('[VQC cost telemetry] Write unavailable; billing view may be incomplete:',(e as Error)?.name||'Error');}
  }
 }
}
