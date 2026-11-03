import type { Response } from 'express';
import { VertexAIError, VertexQuotaExhaustedError } from './vqcErrors';

/**
 * Vertex SDKs may expose 429 as a status number, a nested error JSON string,
 * or status RESOURCE_EXHAUSTED. Inspect the provider error, never the prompt.
 */
export function isVertexQuotaExhaustion(err:unknown):boolean {
 const record=(err&&typeof err==='object')?err as Record<string,unknown>:{};
 const nested=(record.error&&typeof record.error==='object')?record.error as Record<string,unknown>:{};
 const status=record.status??record.code??nested.status??nested.code;
 if(status===429||status==='429'||status==='RESOURCE_EXHAUSTED')return true;
 const raw=[record.message,record.status,record.code,nested.message,nested.status,nested.code]
   .filter(x=>typeof x==='string'||typeof x==='number').map(String).join(' ');
 return /RESOURCE_EXHAUSTED|TPM quota exhausted|No spare capacity|quota exceeded|rate limit exceeded|"code"\s*:\s*429/i.test(raw);
}
export function asVertexInvocationError(err:unknown,agent:string,modelName:string,snapId:string):VertexAIError|VertexQuotaExhaustedError {
 if(isVertexQuotaExhaustion(err))return new VertexQuotaExhaustedError(modelName,agent,snapId);
 const record=(err&&typeof err==='object')?err as {message?:string}:{};
 return new VertexAIError(`Vertex AI ${agent} invocation failed (${modelName}): ${record.message||String(err)}`,true,
   {snapId,modelName,agent});
}
/** Serialize a safe capacity response for all AI routes, including resumption. */
export function sendAIError(res:Response,err:unknown,fallbackMessage:string):Response {
 if(err instanceof VertexQuotaExhaustedError){
   res.setHeader('Cache-Control','no-store');
   return res.status(429).json({
     error:err.message,errorCode:err.errorCode,failedStage:err.failedStage,retryable:true,
     modelName:err.context?.modelName,
     action:'WAIT_AND_RESUME_MANUALLY',
     guidance:'Não reenvie o vídeo. Quando a quota estiver disponível, use Resume para continuar a partir da primeira etapa pendente. A disponibilidade não tem horário garantido.'
   });
 }
 const obj=(err&&typeof err==='object')?err as {message?:string}:{};
 return res.status(500).json({error:obj.message||fallbackMessage});
}
