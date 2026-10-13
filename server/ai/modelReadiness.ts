/** An explicitly invoked, metadata-only Model Garden/Vertex check.
 * This does NOT send a prompt or establish real inference throughput/quotas.
 * Never return provider error messages containing project identifiers or credentials.
 */
export type ModelMetadataState=
 'METADATA_VISIBLE'|'ACCESS_DENIED'|'METADATA_UNAVAILABLE'|'CAPACITY_LIMITED'|'AUTH_ERROR'|'CHECK_FAILED';
export interface ModelMetadataReadiness {
 model:string;status:ModelMetadataState;checkedAt:string;checkMode:'METADATA_ONLY';
 inferenceVerified:false;generatedTokens:0;
 detail:string;
}
export function classifyModelMetadataError(error:unknown):ModelMetadataState{
 const item=(error&&typeof error==='object'?error as Record<string,unknown>:{});
 const text=[item.status,item.code,item.message].filter(x=>typeof x==='string'||typeof x==='number').map(String).join(' ');
 if(/(?:^|\W)429(?:\W|$)|RESOURCE_EXHAUSTED|quota exhausted/i.test(text))return 'CAPACITY_LIMITED';
 if(/(?:^|\W)403(?:\W|$)|PERMISSION_DENIED/i.test(text))return 'ACCESS_DENIED';
 if(/(?:^|\W)401(?:\W|$)|UNAUTHENTICATED/i.test(text))return 'AUTH_ERROR';
 if(/(?:^|\W)404(?:\W|$)|NOT_FOUND/i.test(text))return 'METADATA_UNAVAILABLE';
 return 'CHECK_FAILED';
}
const detail:Record<ModelMetadataState,string>={
 METADATA_VISIBLE:'O endpoint retornou metadados do modelo. Isso NÃO comprova que inferência esteja autorizada ou com quota.',
 ACCESS_DENIED:'A conta de serviço não tem acesso a estes metadados (403). Verifique IAM/Vertex AI e ativação do modelo.',
 AUTH_ERROR:'A credencial não autenticou o pedido de metadados (401). Verifique as credenciais do servidor.',
 METADATA_UNAVAILABLE:'Metadados indisponíveis (404). Esse endpoint pode não expor modelos preview; isso não comprova que a inferência falhará.',
 CAPACITY_LIMITED:'A consulta de metadados foi limitada pelo provedor; tente novamente mais tarde.',
 CHECK_FAILED:'Não foi possível consultar os metadados. Confira a conectividade e os logs do servidor sem repetir auditorias.'
};
export async function probeVertexModelMetadata(model:string,fetchModel:()=>Promise<unknown>):Promise<ModelMetadataReadiness>{
 let status:ModelMetadataState='METADATA_VISIBLE';
 try{
  const result=await fetchModel();
  if(!result || typeof result!=='object')status='METADATA_UNAVAILABLE';
 }catch(err){status=classifyModelMetadataError(err);}
 return {model,status,checkedAt:new Date().toISOString(),checkMode:'METADATA_ONLY',
  inferenceVerified:false,generatedTokens:0,detail:detail[status]};
}
