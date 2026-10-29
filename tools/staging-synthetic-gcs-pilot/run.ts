/**
 * P0.5 — operator-run one-object staging-only Cloud Storage pilot.
 *
 * Modes:
 *   --plan    local gate only; NO network (default)
 *   --inspect authenticated bucket metadata GET only
 *   --apply   bounded synthetic MP4, real resumable GCS upload, verified
 *             readback and generation-bound cleanup
 *
 * Not a browser-to-GCS test or Firestore / AI / Cloud Run provisioning.
 * This source is NEVER executed in CI with real credentials.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {Storage} from '@google-cloud/storage';
import {
  PILOT_STAGING_PROJECT,PILOT_EXPECTED_LOCATION,
  PILOT_MAX_MP4_BYTES,assertPilotConfiguration,assertPilotLocalAdc,
  assertPilotBucketPolicy,pilotObjectPath,assertPilotMedia,
  type PilotMode,type PilotBucketMetadata
} from '../../server/staging/syntheticGcsPilotP05';

function code(error:unknown):string{
  // Error text from Google/auth may include secrets, signed upload URLs.
  const numeric=(error as {code?:unknown}|undefined)?.code;
  return typeof numeric==='number' && numeric>=400 && numeric<=599
    ? String(numeric) : 'PRECONDITION_OR_NETWORK';
}
function parseArgs(args:string[]):PilotMode{
  if(args.length===0 || args.length===1 && args[0]==='--plan')return 'plan';
  if(args.length===1 && args[0]==='--inspect')return 'inspect';
  if(args.length===1 && args[0]==='--apply')return 'apply';
  throw Error('VQC_P05_INVALID_ARGUMENTS');
}
async function main():Promise<void>{
  const mode=parseArgs(process.argv.slice(2));
  const bucketName=process.env.GCS_BUCKET||'';
  assertPilotConfiguration(process.env,bucketName,mode);
  if(mode==='plan'){
    console.log(JSON.stringify({status:'VQC_P05_OFFLINE_PLAN_PASS',
      targetProject:PILOT_STAGING_PROJECT,expectedLocation:PILOT_EXPECTED_LOCATION,
      bucket:bucketName,maximumBytes:PILOT_MAX_MP4_BYTES,
      writes:false,paidInference:false,realGcsContact:false}));
    return;
  }
  // Never implicitly resolve ADC through a production or personal default.
  const keyFilename=assertPilotLocalAdc();
  const storage=new Storage({projectId:PILOT_STAGING_PROJECT,keyFilename});
  const bucket=storage.bucket(bucketName);
  const [meta]=await bucket.getMetadata();
  assertPilotBucketPolicy(meta as PilotBucketMetadata);
  if(mode==='inspect'){
    console.log(JSON.stringify({status:'VQC_P05_STAGING_GCS_INSPECT_PASS',
      projectId:PILOT_STAGING_PROJECT,bucket:bucketName,
      location:PILOT_EXPECTED_LOCATION,privateAccess:true,
      created:false,deleted:false,paidInference:false}));
    return;
  }

  // Never use private film. Build original, short testsrc2 bytes in OS temp.
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'vqc-p05-gcs-'));
  const dest=path.join(temp,'p05-synthetic.mp4');
  const runId=crypto.randomUUID().replace(/-/g,'');
  const objectPath=pilotObjectPath(runId);
  const file=bucket.file(objectPath);
  let generation:string|null=null;
  let uploadAttempted=false;
  let uploaded=false;
  let cleaned=false;
  let verified=false;
  let bytesLength=0;
  let hash='';
  let primaryFailure:unknown=null;
  let cleanupFailure:unknown=null;
  try{
    execFileSync('ffmpeg',['-v','error','-nostdin','-y',
      '-f','lavfi','-i','testsrc2=size=256x144:rate=8:duration=3',
      '-c:v','mpeg4','-b:v','220k',dest],{timeout:30000,stdio:'pipe'});
    const bytes=fs.readFileSync(dest);
    bytesLength=bytes.length;
    hash=assertPilotMedia(bytes);
    // Saves through a REAL resumable upload session, not a simulated gs:// URI.
    // ifGenerationMatch:0 refuses a pre-existing live object (HTTP 412).
    uploadAttempted=true;
    await file.save(bytes,{
      resumable:true,
      validation:'crc32c',
      preconditionOpts:{ifGenerationMatch:0},
      metadata:{
        contentType:'video/mp4',
        metadata:{
          vqcTest:'P05_STAGING_SYNTHETIC_ONLY',
          syntheticOwner:'NO_REAL_COACH',
          sha256:hash
        }
      }
    });
    uploaded=true;
    const [info]=await file.getMetadata();
    generation=String(info.generation||'');
    if(!/^\d{10,24}$/.test(generation) ||
       Number(info.size)!==bytesLength ||
       info.metadata?.sha256!==hash ||
       info.metadata?.vqcTest!=='P05_STAGING_SYNTHETIC_ONLY')
      throw Error('VQC_P05_REMOTE_METADATA_MISMATCH');
    // Read exactly that immutable generation and compare all bytes, not
    // merely an application-controlled metadata checksum.
    const [remoteBytes]=await bucket.file(objectPath,{generation}).download({
      validation:'crc32c'
    });
    if(remoteBytes.length!==bytesLength || assertPilotMedia(remoteBytes)!==hash)
      throw Error('VQC_P05_GCS_READBACK_HASH_MISMATCH');
    verified=true;
  }catch(e){
    primaryFailure=e;
    // A connection can die after a committed create and before the response.
    // Only clean if we've learned the exact generation; never wildcard-delete.
    if(!generation && uploadAttempted){
      try{
        const [info]=await file.getMetadata();
        const md=info.metadata;
        const g=String(info.generation||'');
        if(md?.vqcTest==='P05_STAGING_SYNTHETIC_ONLY' &&
           md?.sha256===hash && /^\d{10,24}$/.test(g))generation=g;
      }catch{/* unknown object state: no unsafe wildcard delete */}
    }
  }finally{
    if(generation){
      try{
        // Precondition is attached to THIS object handle, not an unscoped rm.
        await bucket.file(objectPath,{
          preconditionOpts:{ifGenerationMatch:generation}
        }).delete();
        cleaned=true;
      }catch(e){cleanupFailure=e;}
    }
    fs.rmSync(temp,{recursive:true,force:true});
  }
  if(cleanupFailure || (uploadAttempted && !cleaned)){
    console.error('VQC_P05_CLEANUP_INCONCLUSIVE code='+code(cleanupFailure)+
      '; inspect the dedicated P05_SYNTHETIC_STAGING_ONLY path with authorized tools');
    process.exitCode=1;
    return;
  }
  if(primaryFailure || !verified){
    console.error('VQC_P05_PILOT_NOT_VERIFIED code='+code(primaryFailure));
    process.exitCode=1;
    return;
  }
  console.log(JSON.stringify({
    status:'VQC_P05_STAGING_GCS_RESUMABLE_READBACK_CLEANUP_PASS',
    projectId:PILOT_STAGING_PROJECT,bucket:bucketName,
    syntheticOnly:true,bytes:bytesLength,sha256:hash,
    created:true,readbackVerified:true,generationPinnedCleanup:true,
    logicalDeleteConfirmed:cleaned,
    // Bucket soft-delete retention, if enabled, can retain deleted bytes.
    softDeletePhysicalPurgeVerified:false,
    firestoreWritten:false,vertexCalled:false,paidInference:false
  }));
}
main().catch(e=>{
  console.error('VQC_P05_FAIL code='+code(e));
  process.exitCode=1;
});
