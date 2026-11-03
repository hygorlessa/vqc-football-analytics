/** Quarantined multi-object tracking preview; reads local files and emits a NEW JSON report. */
import {readFile,writeFile,realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DensePreSnapManifestSchema} from '../server/analytics/densePreSnapFrames';
import {associateOfflinePlayerCandidates} from '../server/analytics/playerAssociation';
import {reviewLocalDetectionFiles} from './review-dense-detections';

async function safeJson(file:string):Promise<unknown>{
  const name=await realpath(path.resolve(file));
  const size=await stat(name);
  if(!size.isFile()||size.size>500_000)
    throw new Error('Tracking input exceeds 500KB bound.');
  return JSON.parse(await readFile(name,'utf8')) as unknown;
}
export async function createOfflineAssociationReport(manifestFile:string,detectorFile:string){
  // Compare local JPEG bytes against the extracted manifest BEFORE associating.
  const review=await reviewLocalDetectionFiles(manifestFile,detectorFile);
  if(review.status!=='READY_FOR_HUMAN_REVIEW')
    throw new Error('Detections not eligible for association review: '+review.status);
  const manifest=DensePreSnapManifestSchema.parse(await safeJson(manifestFile));
  return associateOfflinePlayerCandidates(manifest,await safeJson(detectorFile));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [manifest,detector,output,...extra]=process.argv.slice(2);
  if(!manifest||!detector||!output||extra.length){
    process.stderr.write('Usage: npm run tracks:offline -- <dense-manifest.json> <detections.json> <new-tracks.json>\n');
    process.exitCode=2;
  }else{
    createOfflineAssociationReport(manifest,detector).then(async report=>{
      const target=path.resolve(output);
      await writeFile(target,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
      process.stdout.write(JSON.stringify({status:report.status,tracks:report.trackSegments.length,
        ambiguous:report.ambiguousAssociationCount,output:target,
        automaticMotionApproval:false})+'\n');
    }).catch(e=>{process.stderr.write('Offline association rejected: '+String(e)+'\n');process.exitCode=1;});
  }
}
