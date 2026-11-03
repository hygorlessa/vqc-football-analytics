/**
 * Bounded output verifier for an explicitly authorized flagship smoke test.
 * The API never returns, logs or persists the raw model text.
 */
export const MAX_FLAGSHIP_SMOKE_OUTPUT_TOKENS=512 as const;
export interface FlagshipInferenceSmokeResult {
  status:'INFERENCE_OK'|'MODEL_RESPONDED_BUT_INVALID';
  model:string;
  timestamp:string;
  inferenceRequestCompleted:true;
  structuredOutputVerified:boolean;
  tokens:{
    input:number|null; output:number|null; thinking:number|null; total:number|null;
    source:'VERTEX_USAGE_METADATA'|'NOT_REPORTED';
  };
  message:string;
}
export function verifyFlagshipSmokeOutput(raw:unknown):boolean{
  if(typeof raw!=='string'||raw.length>2048)return false;
  try{
    const value=JSON.parse(raw);
    if(!value||Array.isArray(value)||typeof value!=='object')return false;
    const fields=value as Record<string,unknown>;
    return fields.vqc_smoke_test==='OK';
  }catch{return false;}
}
