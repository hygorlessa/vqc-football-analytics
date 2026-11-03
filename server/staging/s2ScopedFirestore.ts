/**
 * S2 Firestore-only synthetic persistence, with hard environment isolation.
 * Never touches real production. No cloud access in this module.
 */
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { Firestore, DocumentReference } from '@google-cloud/firestore';

export const S2_PROJECT = 'analise-de-videos-vqc-staging';
export const S2_PROJECT_NUMBER = '86434161634';
export const S2_SERVICE_ACCOUNT = 'vqc-s2-firestore@' + S2_PROJECT + '.iam.gserviceaccount.com';
export const S2_EMULATOR_PROJECT = 'demo-vqc-s2-firestore';
export const S2_COLLECTION = 'games';
export const S2_CONFIRMATION = 'I_AUTHORIZE_S2_SYNTHETIC_STAGING_WRITES';
type Vars = Record<string, string | undefined>;
export type S2Mode = 'emulator' | 'live';
export interface S2OwnerPair { a: string; b: string }
type Doc = {ownerId: string; s2RunId: string; s2Synthetic: true; version: number; gameId: string; title: string};

function reject(reason: string): never { throw Error('VQC_S2_BLOCKED: ' + reason); }
const noSecrets = (env: Vars) => {
  if (env.GCP_SERVICE_ACCOUNT_KEY || env.GOOGLE_APPLICATION_CREDENTIALS || env.FIREBASE_TOKEN) {
    reject('service account JSON/token credentials not accepted');
  }
};
export function verifyS2Environment(env: Vars, mode: S2Mode): void {
  noSecrets(env);
  if (mode === 'emulator') {
    const host = env.FIRESTORE_EMULATOR_HOST || '';
    if (!/^(localhost|127\.0\.0\.1):\d{4,5}$/.test(host)) reject('loopback Firestore emulator required');
    if (env.GCP_PROJECT_ID !== S2_EMULATOR_PROJECT ||
        env.GOOGLE_CLOUD_PROJECT !== S2_EMULATOR_PROJECT ||
        env.VQC_ENVIRONMENT || env.GCP_PROJECT_NUMBER) reject('emulator must use demo-only project');
    if (env.VQC_S2_LIVE_WRITE_CONFIRM) reject('emulator cannot accept live write approval');
    return;
  }
  if (env.VQC_ENVIRONMENT !== 'staging' ||
      env.GCP_PROJECT_ID !== S2_PROJECT ||
      env.GOOGLE_CLOUD_PROJECT !== S2_PROJECT ||
      env.GCP_PROJECT_NUMBER !== S2_PROJECT_NUMBER ||
      (env.GCLOUD_PROJECT && env.GCLOUD_PROJECT !== S2_PROJECT) ||
      (env.FIREBASE_PROJECT_ID && env.FIREBASE_PROJECT_ID !== S2_PROJECT) ||
      (env.CLOUDSDK_CORE_PROJECT && env.CLOUDSDK_CORE_PROJECT !== S2_PROJECT)) {
    reject('live execution requires exact staging project id and number');
  }
  if (env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST ||
      env.FIRESTORE_HOST) {
    reject('live cannot use emulators or custom endpoints');
  }
  if (env.CI === 'true' || env.GITHUB_ACTIONS === 'true') reject('live writes forbidden on CI');
  if (env.VQC_S2_LIVE_WRITE_CONFIRM !== S2_CONFIRMATION) {
    reject('explicit S2 live-write approval missing');
  }
}
/**
 * No-write S2 real Firestore preflight. This is intentionally separate from
 * verifyS2Environment(...,'live') and must reject a write authorization.
 */
export function verifyS2ReadOnlyEnvironment(env: Vars): void {
  noSecrets(env);
  if (env.VQC_ENVIRONMENT !== 'staging' ||
      env.GCP_PROJECT_ID !== S2_PROJECT ||
      env.GOOGLE_CLOUD_PROJECT !== S2_PROJECT ||
      env.GCP_PROJECT_NUMBER !== S2_PROJECT_NUMBER ||
      (env.GCLOUD_PROJECT && env.GCLOUD_PROJECT !== S2_PROJECT) ||
      (env.FIREBASE_PROJECT_ID && env.FIREBASE_PROJECT_ID !== S2_PROJECT) ||
      (env.CLOUDSDK_CORE_PROJECT && env.CLOUDSDK_CORE_PROJECT !== S2_PROJECT)) {
    reject('readonly requires the exact staging project ID and number');
  }
  if (env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST ||
      env.FIRESTORE_HOST) {
    reject('readonly may not override the Firestore endpoint');
  }
  if (env.CI === 'true' || env.GITHUB_ACTIONS === 'true') {
    reject('real readonly probe cannot run from CI');
  }
  if (env.VQC_S2_LIVE_WRITE_CONFIRM) {
    reject('readonly never accepts a live-write approval token');
  }
}

export function verifyS2Owners(owner: S2OwnerPair): void {
  const valid = (s: string) => /^[A-Za-z0-9_-]{6,128}$/.test(s);
  if (!valid(owner.a) || !valid(owner.b) || owner.a === owner.b) {
    reject('two distinct Firebase Auth test user UIDs are required');
  }
}
function validRunDocument(data: FirebaseFirestore.DocumentData | undefined, id:string, runId:string, ownerId:string): data is Doc {
  return data?.gameId === id && data?.s2RunId === runId &&
    data?.s2Synthetic === true && data?.ownerId === ownerId;
}
export function assertS2OwnedDocument(data: FirebaseFirestore.DocumentData | undefined, id:string, runId:string, ownerId:string): void {
  if (!validRunDocument(data,id,runId,ownerId)) reject('document identity/provenance mismatch');
}
export interface S2Refs { docA:string;docB:string;ownerA:string;ownerB:string }
export interface S2Result { operationCount: number; cleaned: true; documents: number }

/** Two documents only. Never does collection scans, bulk deletes or upserts. */
export async function executeS2ScopedCrud(
  db: Firestore, owners: S2OwnerPair,
  afterCreate?: (refs: S2Refs) => Promise<void>
): Promise<S2Result> {
  verifyS2Owners(owners);
  const envRunId = process.env.VQC_S2_RUN_ID;
  const runId = (envRunId && /^[0-9a-f]{32}$/.test(envRunId)) ? envRunId : randomUUID().replace(/-/g,'');
  const idA='vqc_s2_'+runId+'_a',idB='vqc_s2_'+runId+'_b';
  const scopeData = {
    project: S2_PROJECT, database: '(default)', collection: S2_COLLECTION,
    docA: idA, docB: idB, runId, recordedAt: new Date().toISOString()
  };
  console.log('VQC_S2_RUN_SCOPE ' + JSON.stringify(scopeData));
  if (process.env.VQC_S2_RUN_SCOPE_FILE) {
    fs.writeFileSync(process.env.VQC_S2_RUN_SCOPE_FILE, JSON.stringify(scopeData, null, 2) + '\n', { flag: 'wx' });
  }
  const entries: Array<{ref:DocumentReference;owner:string;id:string}> = [
    {ref:db.collection(S2_COLLECTION).doc(idA),owner:owners.a,id:idA},
    {ref:db.collection(S2_COLLECTION).doc(idB),owner:owners.b,id:idB}
  ];
  const created: typeof entries=[];
  let operations=0;
  let failure:unknown;
  try {
    for (const item of entries) {
      // create() rejects collisions. Never overwrite existing user data.
      await item.ref.create({
        gameId:item.id,ownerId:item.owner,s2RunId:runId,s2Synthetic:true,
        title:'VQC S2 SYNTHETIC TEST ONLY',version:1
      } satisfies Doc);
      created.push(item);
      operations++;
    }
    for (const item of created) {
      const snap=await item.ref.get();
      assertS2OwnedDocument(snap.data(),item.id,runId,item.owner);
      if (snap.get('version')!==1) reject('create/read mismatch');
      operations++;
    }
    if (afterCreate) {
      await afterCreate({docA:idA,docB:idB,ownerA:owners.a,ownerB:owners.b});
      operations++;
    }
    for (const item of created) {
      await db.runTransaction(async tx => {
        const snap=await tx.get(item.ref);
        assertS2OwnedDocument(snap.data(),item.id,runId,item.owner);
        if(snap.get('version')!==1)reject('transaction precondition failed');
        tx.update(item.ref,{version:2});
      });
      const changed=await item.ref.get();
      assertS2OwnedDocument(changed.data(),item.id,runId,item.owner);
      if(changed.get('version')!==2)reject('transaction read-after-write mismatch');
      operations+=2;
    }
  } catch (error) { failure=error; }
  const cleanupErrors:string[]=[];
  // Scoped cleanup checks all run entries, including on ambiguous create() or test failure.
  for(const item of entries.slice().reverse()) {
    try{
      const before=await item.ref.get();
      if (!before.exists) continue;
      // Pre-deletion provenance check: verify runId, ownerId, gameId and s2Synthetic
      // Never delete a document without strictly verified provenance.
      assertS2OwnedDocument(before.data(),item.id,runId,item.owner);
      if(!before.updateTime)reject('no updateTime for delete precondition');
      // Prevent deletion if any other process modified the document.
      await item.ref.delete({lastUpdateTime:before.updateTime});
      if((await item.ref.get()).exists)reject('residual synthetic document found');
    }catch(error){
      cleanupErrors.push(item.id+': '+(error instanceof Error?error.message:'unknown'));
    }
  }
  if (cleanupErrors.length) {
    throw new Error('VQC_S2_CLEANUP_FAILED: '+cleanupErrors.join('; ') +
      (failure?' (other test failure also occurred)':''));
  }
  if(failure)throw failure;
  return {operationCount:operations,cleaned:true,documents:entries.length};
}
