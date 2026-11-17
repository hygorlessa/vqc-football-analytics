/**
 * P0: stable, source-bound identity for opt-in non-canonical Vertex operations.
 *
 * NOT a spend authorization: meteredVertexCall still requires staging-only
 * operator policy, hard monetary cap, atomic Firestore reservation and replay
 * protection. The stable window prevents repeated HTTP retries across Cloud
 * Run instances from obtaining distinct payable request IDs.
 */
import {createHash} from 'node:crypto';
import type {AiCostAgent} from '../analytics/costIntelligence';

const SHA256=/^[a-f0-9]{64}$/;
const WINDOW_MS=10*60*1000;
const ALLOWED=new Set<AiCostAgent>([
  'MODEL_SMOKE_TEST','SINGLE_FRAME_BENCHMARK','SCOUT','SPECIAL_TEAMS'
]);

export function fingerprintPaidVertexSourceP0(value:unknown):string {
  const serialized=JSON.stringify(value);
  if(typeof serialized!=='string'||serialized.length<2||
     serialized.length>250_000)
    throw new Error('VQC_PAID_VERTEX_SOURCE_FINGERPRINT_INVALID');
  return createHash('sha256').update(serialized,'utf8').digest('hex');
}

import {VQC_FLAGSHIP_MODEL} from '../config/flagshipModelPricing';

export function deriveWindowedPaidVertexRequestIdP0(input:{
  ownerId:string;agent:AiCostAgent;modelName:string;
  sourceSha256:string;atUtc:Date;
}):string {
  if(typeof input.ownerId!=='string'||!input.ownerId.trim()||
     input.ownerId.length>200||!ALLOWED.has(input.agent)||
     input.modelName!==VQC_FLAGSHIP_MODEL||
     !SHA256.test(input.sourceSha256)||
     !(input.atUtc instanceof Date)||!Number.isFinite(input.atUtc.valueOf()))
    throw new Error('VQC_PAID_VERTEX_REQUEST_IDENTITY_INVALID');
  // The UTC window is only an additional replay boundary. A Firestore
  // transaction and global monthly cap remain the actual admission gate.
  const period=input.atUtc.toISOString().slice(0,7);
  const window=Math.floor(input.atUtc.getTime()/WINDOW_MS);
  return 'VQC-'+createHash('sha256').update(JSON.stringify([
    'VQC-P0-WINDOWED-PAID-REQUEST-01',period,window,
    input.ownerId,input.agent,input.modelName,input.sourceSha256
  ]),'utf8').digest('hex');
}
