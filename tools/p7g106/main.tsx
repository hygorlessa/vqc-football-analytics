/**
 * Browser-only synthetic test harness, reachable through Vite on loopback.
 * Does not import or use any production video/GOLD/HOLDOUT resources.
 * Uses Firebase AUTH EMULATOR only, never a live account or remote project.
 */
import React from 'react';
import {createRoot} from 'react-dom/client';
import {connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {initFirebaseAuth} from '../../src/auth/firebaseClient';
import {FormationOntologyReviewPanel} from '../../src/components/FormationOntologyReviewPanel';
import {syntheticSnap} from './fixture';

async function start():Promise<void>{
  const expected='demo-vqc-offline-runner';
  if(import.meta.env.VITE_FIREBASE_PROJECT_ID!==expected ||
     import.meta.env.VITE_P7G106_BROWSER_TEST!=='1' ||
     location.hostname!=='127.0.0.1')
    throw Error('VQC_P7G106_TEST_HARNESS_REJECTED');
  const auth=await initFirebaseAuth();
  if(!auth)throw Error('VQC_P7G106_TEST_AUTH_NOT_CONFIGURED');
  connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  await signInWithEmailAndPassword(auth,'vqc-p7g106-owner@example.com','SyntheticP7G106!42');
  createRoot(document.getElementById('root')!).render(
    <main style={{maxWidth:960,margin:'auto'}}>
      <h1>VQC — Anotação de formações (emulador)</h1>
      <FormationOntologyReviewPanel snap={syntheticSnap}/>
    </main>
  );
}
start().catch(err=>{
  document.getElementById('root')!.textContent='VQC_P7G106_HARNESS_FAILED: '+(err as Error).message;
});
