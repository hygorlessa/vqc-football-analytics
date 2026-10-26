/**
 * P7-G10.36 - dedicated GitHub-hosted, WIF-only, read-only Firestore auditor.
 * Not attached to self-hosted Windows runner, user UI, Cloud Run or Vertex.
 */
import {readFileSync,realpathSync,lstatSync,statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Firestore} from '@google-cloud/firestore';
import {
  validateRemoteLedgerAuditAdmissionP7G1036,
  verifyRemoteAuditExternalAccountP7G1036
} from '../../server/ai/vertexRemoteAuditAdmissionP7G1036';
import {auditVertexReservationsReadOnlyP7G1034}
  from '../../server/ai/vertexLedgerSnapshotAuditP7G1034';

export function verifyRemoteAuditCredentialFileP7G1036(input:{
  filePath:string;workspace:string;
}):string{
  const dir=realpathSync(input.workspace);
  const file=realpathSync(input.filePath);
  if(path.dirname(file)!==dir||file!==path.resolve(input.filePath)||
     !/^gha-creds-[a-zA-Z0-9_-]+\.json$/.test(path.basename(file))||
     lstatSync(input.filePath).isSymbolicLink()||
     !statSync(file).isFile())
    throw Error('VQC_REMOTE_AUDIT_CREDENTIAL_PATH_BLOCKED');
  const size=statSync(file).size;
  if(size<64||size>20000)
    throw Error('VQC_REMOTE_AUDIT_CREDENTIAL_SIZE_INVALID');
  let parsed:unknown;
  try{parsed=JSON.parse(readFileSync(file,'utf8'));}
  catch{throw Error('VQC_REMOTE_AUDIT_CREDENTIAL_JSON_INVALID');}
  verifyRemoteAuditExternalAccountP7G1036(parsed);
  return file;
}

export async function executeRemoteLedgerAuditP7G1036(
  env:NodeJS.ProcessEnv=process.env,
  args:readonly string[]=process.argv.slice(2)
):Promise<void>{
  const now=new Date();
  const admitted=validateRemoteLedgerAuditAdmissionP7G1036({
    env,argv:args,now,platform:process.platform
  });
  if(!env.GITHUB_WORKSPACE)
    throw Error('VQC_REMOTE_AUDIT_WORKSPACE_REQUIRED');
  const keyFilename=verifyRemoteAuditCredentialFileP7G1036({
    filePath:env.GOOGLE_APPLICATION_CREDENTIALS!,
    workspace:env.GITHUB_WORKSPACE
  });
  const db=new Firestore({
    projectId:admitted.projectId,
    databaseId:'(default)',
    keyFilename,
    ignoreUndefinedProperties:true
  });
  try{
    const report=await auditVertexReservationsReadOnlyP7G1034({
      db,period:admitted.period,
      maxPages:10,maxDocsPerPage:25,atUtc:now
    });
    // No row exports, credential values, provider billing, individual IDs,
    // receipt hashes or media content. Only bounded aggregates and digest.
    console.log(JSON.stringify({
      ...report,
      auditMode:'GITHUB_OIDC_AGGREGATE_READ_ONLY',
      verifiedActualCloudBilling:false,
      canSettle:false,
      canRefund:false,
      canInvokeVertex:false
    }));
    if(report.state!=='COMPLETE_MATCH_DIAGNOSTIC_ONLY')
      process.exitCode=2;
  }finally{
    await db.terminate();
  }
}
const entered=process.argv[1]?path.resolve(process.argv[1]):'';
if(entered===fileURLToPath(import.meta.url)){
  executeRemoteLedgerAuditP7G1036().catch((error:unknown)=>{
    // Never log Google SDK exceptions, ADC file content or an arbitrary
    // exception string; those may contain credentials or account identifiers.
    const possible=error&&typeof error==='object'&&'code' in error&&
      typeof error.code==='string'?error.code:'';
    const code=/^VQC_REMOTE_AUDIT_[A-Z0-9_]{1,75}$/.test(possible)?
      possible:'PRECONDITION_OR_FIRESTORE_READ_FAILED';
    console.error('VQC_REMOTE_AUDIT_BLOCKED '+code);
    process.exitCode=1;
  });
}
