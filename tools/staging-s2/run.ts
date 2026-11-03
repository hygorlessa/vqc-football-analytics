/**
 * VQC Gate S2: defaults to dry-run (NO NETWORK ACCESS).
 * Real mode is opt-in only, staging-specific, keyless impersonated ADC,
 * exactly two synthetic games; run-scoped cleanup even on test failure.
 */
import {Firestore} from '@google-cloud/firestore';
import {
 S2_PROJECT,S2_SERVICE_ACCOUNT,S2_CONFIRMATION,
 verifyS2Environment,verifyS2Owners,executeS2ScopedCrud
} from '../../server/staging/s2ScopedFirestore';
import {assertLocalS2ADC} from './adc';

async function main():Promise<void>{
 const live=process.argv.includes('--live');
 if(process.argv.slice(2).some(arg=>!['--live','--dry-run'].includes(arg))) {
  throw Error('VQC_S2_BLOCKED: supported arguments --dry-run / --live only');
 }
 const target={
  project:S2_PROJECT,collection:'games',maxDocuments:2,runScopedCleanup:true,
  identity:S2_SERVICE_ACCOUNT
 };
 if (!live){
  console.log('VQC_S2_DRY_RUN_ONLY '+JSON.stringify(target));
  console.log('No cloud clients, credentials, data reads or writes were performed.');
  return;
 }
 verifyS2Environment(process.env,'live');
 const owners={
  a:process.env.VQC_S2_USER_A_UID||'',
  b:process.env.VQC_S2_USER_B_UID||''
 };
 verifyS2Owners(owners);
 const keyFilename=assertLocalS2ADC();
 // Explicit keyFilename prevents fallback to unrelated default ADC credentials.
 const db=new Firestore({projectId:S2_PROJECT,databaseId:'(default)',keyFilename,ignoreUndefinedProperties:true});
 try {
  console.log('VQC_S2_LIVE_SCOPED_START '+JSON.stringify({
    project:S2_PROJECT,collection:'games',maxDocuments:2,approved:true
  }));
  const result=await executeS2ScopedCrud(db,owners);
  console.log('VQC_S2_LIVE_SCOPED_RESULT '+JSON.stringify(result));
  console.log('VQC_S2_ADMIN_CRUD_PASS. Client cross-user checks remain a separate S2 gate.');
 }finally{
  await db.terminate();
 }
}
main().catch(e=>{
 // Only error codes / messages, never env vars or credential data.
 console.error(e instanceof Error ? e.message : 'VQC_S2_UNKNOWN_FAILURE');
 process.exitCode=1;
});
