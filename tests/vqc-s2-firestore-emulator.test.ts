/**
 * Gate S2: real Firestore SDK + actual committed rules in local emulators.
 * Creates and then removes at most two uniquely named synthetic games.
 * Never accesses Firebase staging or production over the network.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {Firestore} from '@google-cloud/firestore';
import {initializeApp,deleteApp,type FirebaseApp} from 'firebase/app';
import {getAuth,connectAuthEmulator,createUserWithEmailAndPassword,signOut,type Auth} from 'firebase/auth';
import {
  getFirestore,connectFirestoreEmulator,doc,getDoc,getDocs,collection,
  query,where,setDoc,updateDoc,deleteDoc,terminate,type Firestore as ClientDB
} from 'firebase/firestore';
import {
  verifyS2Environment,executeS2ScopedCrud,S2_EMULATOR_PROJECT
} from '../server/staging/s2ScopedFirestore';

const RUN=process.env.VQC_RUN_S2_EMULATOR_TESTS==='1';
function endpoints(){
  const raw=process.env.FIRESTORE_EMULATOR_HOST||'';
  const auth=process.env.FIREBASE_AUTH_EMULATOR_HOST||'';
  const isLocal=/^(127\.0\.0\.1|localhost):(\d{4,5})$/;
  assert.match(raw,isLocal);
  assert.match(auth,isLocal);
  const [host,port]=raw.split(':');
  return {host,port:Number(port),auth};
}
function createClient(label:string,e:ReturnType<typeof endpoints>){
 const app=initializeApp({
  projectId:S2_EMULATOR_PROJECT,
  apiKey:'synthetic-s2-emulator-only',
  appId:'1:000000:web:s2-'+label
 },'vqc-s2-'+label);
 const auth=getAuth(app);
 connectAuthEmulator(auth,'http://'+e.auth,{disableWarnings:true});
 const db=getFirestore(app);
 connectFirestoreEmulator(db,e.host,e.port);
 return {app,auth,db};
}
async function denied(p:Promise<unknown>,why:string){
 await assert.rejects(p,(e:unknown)=>(
   (e as {code?:string}|undefined)?.code==='permission-denied'
 ),why);
}
test('S2: scoped CRUD + transactions + owner rules + cleanup on isolated emulator', {
 skip:!RUN,timeout:120000
},async()=>{
 verifyS2Environment(process.env,'emulator');
 const e=endpoints();
 const admin=new Firestore({projectId:S2_EMULATOR_PROJECT,ignoreUndefinedProperties:true});
 const a=createClient('a',e),b=createClient('b',e),no=createClient('anonymous',e);
 let ids:{docA:string;docB:string}|undefined;
 try{
  const ac=await createUserWithEmailAndPassword(a.auth,'s2-a@example.com','SyntheticS2CoachA!42');
  const bc=await createUserWithEmailAndPassword(b.auth,'s2-b@example.com','SyntheticS2CoachB!42');
  const ownerA=ac.user.uid,ownerB=bc.user.uid;
  assert.notEqual(ownerA,ownerB);
  const report=await executeS2ScopedCrud(admin,{a:ownerA,b:ownerB},async ref=>{
   ids={docA:ref.docA,docB:ref.docB};
   const ownA=doc(a.db,'games',ref.docA),ownB=doc(b.db,'games',ref.docB);
   assert.equal((await getDoc(ownA)).data()?.ownerId,ownerA);
   assert.equal((await getDoc(ownB)).data()?.ownerId,ownerB);
   await denied(getDoc(doc(a.db,'games',ref.docB)),'A must not read B');
   await denied(getDoc(doc(b.db,'games',ref.docA)),'B must not read A');
   await denied(getDoc(doc(no.db,'games',ref.docA)),'anonymous must be denied');
   const aQuery=await getDocs(query(collection(a.db,'games'),where('ownerId','==',ownerA)));
   assert.equal(aQuery.size,1);
   await denied(getDocs(collection(a.db,'games')),'no unscoped list');
   await denied(setDoc(doc(a.db,'games','vqc_s2_illegal'),{ownerId:ownerA}),
     'client cannot create');
   await denied(updateDoc(ownA,{version:99}),'client cannot update');
   await denied(deleteDoc(ownB),'client cannot delete');
  });
  assert.equal(report.documents,2);
  assert.equal(report.cleaned,true);
  assert.ok(report.operationCount>=9); // 2 creates + 2 reads + 1 callback + 2 transactions/readbacks
  assert.ok(ids);
  assert.equal((await admin.collection('games').doc(ids!.docA).get()).exists,false);
  assert.equal((await admin.collection('games').doc(ids!.docB).get()).exists,false);
  // Test error path: creating docs followed by a thrown assertion must still clean up.
  let failureIds:{docA:string;docB:string}|undefined;
  await assert.rejects(
   executeS2ScopedCrud(admin,{a:ownerA,b:ownerB},async refs=>{
    failureIds={docA:refs.docA,docB:refs.docB};
    throw Error('SYNTHETIC_FORCED_TEST_FAILURE');
   }),
   /SYNTHETIC_FORCED_TEST_FAILURE/
  );
  assert.ok(failureIds);
  assert.equal((await admin.collection('games').doc(failureIds!.docA).get()).exists,false);
  assert.equal((await admin.collection('games').doc(failureIds!.docB).get()).exists,false);
 }finally{
  await Promise.allSettled([
    signOut(a.auth),signOut(b.auth),
    terminate(a.db),terminate(b.db),terminate(no.db),admin.terminate()
  ]);
  await Promise.allSettled([deleteApp(a.app),deleteApp(b.app),deleteApp(no.app)]);
 }
});
