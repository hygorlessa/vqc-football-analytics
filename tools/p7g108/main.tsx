/**
 * Offline synthetic, production-shaped UI ONLY. No Firebase initialization,
 * no Auth, no API, no external access. Browser test aborts all /api requests.
 * Real production identity gate remains unchanged.
 */
import React from 'react';
import {createRoot} from 'react-dom/client';
import {CoachFormationReferencePanel} from '../../src/components/CoachFormationReferencePanel';
import {syntheticSnap} from '../p7g106/fixture';
import type {SnapMaster} from '../../server/types/football';

// The parent panel also renders SingleFrameBenchmarkPanel, which expects
// gcsUri to be defined for each extracted frame. The original E2E fixture
// only mounted the ontology editor and did not exercise this contract.
// Blank URIs ensure this OFFLINE smoke cannot request synthetic media.
const parentSnap={
  ...syntheticSnap,
  extractedFrames:(syntheticSnap.extractedFrames??[]).map(frame=>({...frame,gcsUri:''}))
} as SnapMaster;

const invalid=location.hostname!=='127.0.0.1'||
 import.meta.env.VITE_P7G108_OFFLINE_UI!=='1'||
 import.meta.env.VITE_VQC_ENVIRONMENT!=='production'||
 import.meta.env.VITE_P7G104_ENABLE_EDITOR!=='true';
if(invalid){
 document.getElementById('root')!.textContent='VQC_PRODUCTION_SHAPED_TEST_REJECTED';
}else{
 createRoot(document.getElementById('root')!).render(
   <main style={{maxWidth:960,margin:'auto'}}>
    <h1>VQC — Production-shaped offline UI gate</h1>
    <CoachFormationReferencePanel snap={parentSnap}/>
   </main>
 );
}
