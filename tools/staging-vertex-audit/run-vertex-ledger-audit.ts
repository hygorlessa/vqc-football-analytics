/**
 * P7-G10.35 operator-only read-only audit CLI.
 * No scheduler, no GitHub runner action, no API endpoint, no Firestore
 * mutations, no paid provider, no secrets in stdout.
 *
 * THIS DOES NOT CREATE IAM PRINCIPALS OR GRANTS. The separate service account
 * must independently be provisioned with read-only Firestore IAM by a
 * trusted operator before any live run can succeed.
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Firestore} from '@google-cloud/firestore';
import {
  VQC_VERTEX_AUDIT_PROJECT_P7G1035,
  verifyVertexAuditEnvironmentP7G1035,
  verifyVertexAuditADCShapeP7G1035
} from '../../server/ai/vertexLiveAuditAdmissionP7G1035';
import {auditVertexReservationsReadOnlyP7G1034}
  from '../../server/ai/vertexLedgerSnapshotAuditP7G1034';

/**
 * The SDK is NEVER given arbitrary user-provided credential filenames.
 * An isolated Windows CLOUDSDK_CONFIG profile is mandatory. Credentials
 * must be keyless ADC impersonating only the dedicated audit principal.
 */
export function verifyLocalVertexAuditADCFileP7G1035(configDir:string):string{
  const actualDir=fs.realpathSync.native(configDir);
  const wanted=path.win32.resolve(configDir);
  if(path.win32.resolve(actualDir).toLowerCase()!==wanted.toLowerCase()||
     fs.lstatSync(configDir).isSymbolicLink())
    throw Error('VQC_AUDIT_ADC_PROFILE_LINKED');
  const p=path.join(actualDir,'application_default_credentials.json');
  if(fs.lstatSync(p).isSymbolicLink())
    throw Error('VQC_AUDIT_ADC_SYMLINK_FORBIDDEN');
  const actualFile=fs.realpathSync.native(p);
  if(path.dirname(actualFile).toLowerCase()!==actualDir.toLowerCase()||
     !fs.statSync(actualFile).isFile())
    throw Error('VQC_AUDIT_ADC_PATH_FORBIDDEN');
  const stat=fs.statSync(actualFile);
  if(stat.size<32||stat.size>20000)
    throw Error('VQC_AUDIT_ADC_SIZE_INVALID');
  const raw=JSON.parse(fs.readFileSync(actualFile,'utf8')) as unknown;
  verifyVertexAuditADCShapeP7G1035(raw);
  return actualFile;
}

export async function runVertexLedgerReadOnlyAuditP7G1035(
  env:NodeJS.ProcessEnv=process.env,args:readonly string[]=process.argv.slice(2)
):Promise<void>{
  const pinned=verifyVertexAuditEnvironmentP7G1035({
    env,platform:process.platform,args,now:new Date()
  });
  const keyFilename=verifyLocalVertexAuditADCFileP7G1035(
    pinned.isolatedConfigDir
  );
  const db=new Firestore({
    projectId:VQC_VERTEX_AUDIT_PROJECT_P7G1035,
    databaseId:'(default)',keyFilename,ignoreUndefinedProperties:true
  });
  try{
    const result=await auditVertexReservationsReadOnlyP7G1034({
      db,period:pinned.period,
      maxPages:10,maxDocsPerPage:25
    });
    // The audit emits only bounded aggregates and a digest, no raw receipt,
    // user/game/snap IDs, paths, media or credentials.
    console.log(JSON.stringify({
      ...result,
      operatorIdentity:'SEPARATE_KEYLESS_READ_ONLY_PRINCIPAL_REQUIRED',
      billingEvidence:'NOT_A_CLOUD_BILLING_ATTESTATION',
      ledgerReleasePermitted:false
    }));
    if(result.state!=='COMPLETE_MATCH_DIAGNOSTIC_ONLY')
      process.exitCode=2;
  }finally{
    await db.terminate();
  }
}
const entered=process.argv[1]?path.resolve(process.argv[1]):'';
if(entered===fileURLToPath(import.meta.url)){
  runVertexLedgerReadOnlyAuditP7G1035().catch((error:unknown)=>{
    // Never forward SDK/Google raw errors: they can include project IDs,
    // arbitrary remote payloads, credential paths or token fragments.
    const candidate=(error&&typeof error==='object'&&'code' in error&&
      typeof error.code==='string')?error.code:'';
    const code=/^VQC_AUDIT_[A-Z0-9_]{1,80}$/.test(candidate)?
      candidate:'PRECONDITION_OR_CLOUD_READ_FAILED';
    console.error('VQC_VERTEX_LEDGER_AUDIT_REJECTED '+code);
    process.exitCode=1;
  });
}
