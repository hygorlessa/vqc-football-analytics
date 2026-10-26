/**
 * Tests the PARENT coach panel in a PRODUCTION-shaped Vite environment.
 * It signs in only to the disposable Firebase emulator (not to production).
 */
import React from 'react';
import {createRoot} from 'react-dom/client';
import {connectAuthEmulator,signInWithEmailAndPassword} from 'firebase/auth';
import {initFirebaseAuth} from '../../src/auth/firebaseClient';
import {CoachFormationReferencePanel} from '../../src/components/CoachFormationReferencePanel';
import {syntheticSnap} from '../p7g106/fixture';

async function start():Promise<void>{
  if(location.hostname!=='127.0.0.1' ||
     import.meta.env.VITE_FIREBASE_PROJECT_ID!=='demo-vqc-offline-runner' ||
     import.meta.env.VITE_P7G106_BROWSER_TEST!=='1' ||
     import.meta.env.VITE_VQC_ENVIRONMENT!=='production' ||
     import.meta.env.VITE_P7G104_ENABLE_EDITOR!=='true')
    throw Error('VQC_PRODUCTION_SHAPED_TEST_REJECTED');
  const auth=await initFirebaseAuth();
  if(!auth)throw Error('VQC_EMULATOR_AUTH_REQUIRED');
  connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  await signInWithEmailAndPassword(auth,'vqc-p7g106-owner@example.com','SyntheticP7G106!42');
  createRoot(document.getElementById('root')!).render(
    <main style={{maxWidth:960,margin:'auto'}}>
      <h1>VQC — Production-shaped synthetic gate</h1>
      <CoachFormationReferencePanel snap={syntheticSnap}/>
    </main>
  );
}
start().catch(e=>{
  document.getElementById('root')!.textContent='VQC_PRODUCTION_SHAPED_HARNESS_FAILED: '+(e as Error).message;
});
