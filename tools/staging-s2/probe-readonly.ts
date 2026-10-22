/**
 * VQC S2 READ-ONLY: one server SDK document GET in staging.
 * Never enumerates or exposes stored records, and has no write calls.
 */
import {randomUUID} from 'node:crypto';
import {Firestore} from '@google-cloud/firestore';
import {
  S2_PROJECT,S2_COLLECTION,verifyS2ReadOnlyEnvironment
} from '../../server/staging/s2ScopedFirestore';
import {assertLocalS2ADC} from './adc';

type ReadDB={
  collection(name:string):{
    doc(id:string):{get():Promise<{exists:boolean}>}
  }
};

/** Injectable and testable single-document read; no collection queries. */
export async function probeS2MissingDocument(db:ReadDB,id?:string):Promise<void> {
  const docId=id||'vqc_s2_readonly_probe_'+randomUUID().replace(/-/g,'');
  if(!/^vqc_s2_readonly_probe_[A-Za-z0-9_-]{16,128}$/.test(docId)) {
    throw Error('VQC_S2_READ_ONLY_BLOCKED: invalid probe document ID');
  }
  const snapshot=await db.collection(S2_COLLECTION).doc(docId).get();
  if(snapshot.exists) {
    throw Error('VQC_S2_READ_ONLY_INCONCLUSIVE: random probe ID already exists');
  }
}

async function main():Promise<void>{
  if(process.argv.length!==2){
    throw Error('VQC_S2_READ_ONLY_BLOCKED: this command accepts no flags');
  }
  verifyS2ReadOnlyEnvironment(process.env);
  // Return only the path, not any credential/token; verified file is passed
  // directly to the SDK to avoid implicit/default ADC search.
  const keyFilename=assertLocalS2ADC();
  const db=new Firestore({
    projectId:S2_PROJECT,databaseId:'(default)',keyFilename,
    ignoreUndefinedProperties:true
  });
  try{
    await probeS2MissingDocument(db);
    console.log('VQC_S2_FIRESTORE_READ_ONLY_PASS');
    console.log('Validated authenticated GET on one nonexistent staging games document.');
    console.log('No stored game data was read, listed, created, updated or deleted.');
  }finally{
    await db.terminate();
  }
}
if(process.argv[1] && /probe-readonly\.(ts|js|mjs)$/.test(process.argv[1])){
  main().catch(error=>{
    // No raw errors may leak URLs, identities, or token fragments.
    const kind=(error as {code?:unknown}|undefined)?.code;
    console.error('VQC_S2_FIRESTORE_READ_ONLY_FAIL code=' +
      (typeof kind==='number' || typeof kind==='string'?String(kind).slice(0,12):'preflight'));
    process.exitCode=1;
  });
}
