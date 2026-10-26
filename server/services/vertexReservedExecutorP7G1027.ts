/**
 * P7-G10.27: isolated provider lifecycle runner, also used by the real
 * server-only meter. Dependencies are injected solely for offline tests.
 *
 * The dependency that reserves money MUST be the mandatory P7-G10.25
 * Firestore transaction in production (enforced by meteredVertexCall).
 * No provider SDK, environment variables or Firebase configuration here.
 */
export async function executeReservedVertexAttemptP7G1027<T,Receipt>(input:{
  reserve:()=>Promise<Receipt>;
  invoke:()=>Promise<T>;
  quarantine:(receipt:Receipt)=>Promise<void>;
}):Promise<T>{
  // Reserve FIRST; any failure here stops before the billable closure.
  const receipt=await input.reserve();
  let result:T|undefined;
  let failed=false;
  let providerError:unknown;
  try {
    result=await input.invoke();
  }catch(e){
    failed=true;
    providerError=e;
  }
  // Both success and failure retain the full monetary reservation pending
  // independent billing reconciliation. Never refund based on SDK outcome.
  try {
    await input.quarantine(receipt);
  }catch{
    // A failed quarantine cannot release the held cents. Treat the entire
    // operation as failed even when provider did respond successfully.
    throw new Error('VQC_VERTEX_PENDING_CHARGE_FREEZE_UNCONFIRMED');
  }
  if(failed)throw providerError;
  return result as T;
}
