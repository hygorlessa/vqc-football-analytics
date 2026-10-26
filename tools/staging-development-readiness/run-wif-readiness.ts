/**
 * P7-G10.46 — manually gated GitHub-hosted DEVELOPMENT metadata inventory.
 * NOT exposed as an API endpoint or scheduled job. Do not execute locally
 * with personal Windows credentials or a writable S2/Vertex auditor.
 */
import {readFileSync,realpathSync,lstatSync,statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Firestore} from '@google-cloud/firestore';
import {
  verifyScoutRemoteReadinessAdmissionP7G1046,
  verifyScoutRemoteWifShapeP7G1046
} from '../../server/football/scoutRemoteReadinessAdmissionP7G1046';
import {verifyScoutReadinessAdmissionP7G1045,
  inspectScoutDevelopmentReadinessP7G1045}
 from '../../server/football/scoutDevelopmentReadinessP7G1045';
import {VQC_STAGING} from '../../server/config/environmentIsolation';

/** Do not allow arbitrary path, symlinks, credential injection or JSON keys.
 * The Google auth action creates a short-lived WIF external account file.
 */
export function readScoutReadinessWifCredentialP7G1046(input:{
  path:string;workspace:string;
}):string{
 const dir=realpathSync(input.workspace),file=realpathSync(input.path);
 if(file!==path.resolve(input.path)||path.dirname(file)!==dir||
    !/^gha-creds-[A-Za-z0-9_-]+\.json$/.test(path.basename(file))||
    lstatSync(input.path).isSymbolicLink()||!statSync(file).isFile())
  throw Error('VQC_REMOTE_DEV_CREDENTIAL_PATH_BLOCKED');
 const size=statSync(file).size;
 if(size<64||size>20000)
  throw Error('VQC_REMOTE_DEV_CREDENTIAL_SIZE_REJECTED');
 let raw:unknown;
 try{raw=JSON.parse(readFileSync(file,'utf8'));}
 catch{throw Error('VQC_REMOTE_DEV_CREDENTIAL_JSON_REJECTED');}
 verifyScoutRemoteWifShapeP7G1046(raw);
 return file;
}
export async function executeScoutRemoteReadinessP7G1046(
 env:NodeJS.ProcessEnv=process.env,
 args:readonly string[]=process.argv.slice(2)
):Promise<void>{
 const admitted=verifyScoutRemoteReadinessAdmissionP7G1046({
  env,argv:args,platform:process.platform
 });
 // Match the existing P7-G10.45 admission in addition to the OIDC
 // host + principal checks. No caller-supplied owner or dataset selector.
 verifyScoutReadinessAdmissionP7G1045({
  env,uid:admitted.ownerUid,request:{}
 });
 const keyFilename=readScoutReadinessWifCredentialP7G1046({
  path:admitted.credentialPath,workspace:env.GITHUB_WORKSPACE!
 });
 const db=new Firestore({
  projectId:VQC_STAGING.projectId,
  databaseId:'(default)',
  keyFilename,
  ignoreUndefinedProperties:true
 });
 try{
  const report=await inspectScoutDevelopmentReadinessP7G1045({
   db,uid:admitted.ownerUid
  });
  // Only aggregate counts from the readonly DEVELOPMENT eligibility
  // check; NEVER print UID, credential contents, snap IDs or raw notes.
  console.log(JSON.stringify({
   ...report,
   executionMode:'GITHUB_PROTECTED_ENVIRONMENT_OIDC',
   cloudIamEffectiveRolesIndependentlyVerified:false,
   visualAccuracyNotEstablished:true,
   releasePermitted:false
  }));
  // "Missing data" or "truncated" are observations, NOT proof of zero.
  // The caller must inspect state and coverage; no model release occurs.
 }finally{
  await db.terminate();
 }
}
const requested=process.argv[1]?path.resolve(process.argv[1]):'';
if(requested===fileURLToPath(import.meta.url)){
 executeScoutRemoteReadinessP7G1046().catch(()=>{
  // Disallow raw GCP error bodies, tokens, paths, document data and IDs.
  console.error('VQC_REMOTE_DEV_CENSUS_BLOCKED PRECONDITION_OR_READ_FAILED');
  process.exitCode=1;
 });
}
