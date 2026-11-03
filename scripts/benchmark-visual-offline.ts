/** VQC 7.3.3: read-only offline evaluation against blinded coach GOLD on DEVELOPMENT only. */
import {createHash} from 'node:crypto';
import {readFile,realpath,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {reviewLocalDetectionFiles} from './review-dense-detections';
import {evaluateDevelopmentVisualBenchmark} from '../server/analytics/visualBenchmark';

async function readBoundedJson(file:string):Promise<{data:unknown;sha256:string}>{
  const p=await realpath(path.resolve(file)),info=await stat(p);
  if(!info.isFile()||info.size<20||info.size>750_000)throw Error('JSON input size outside 20B-750KB bound');
  const bytes=await readFile(p);
  return {data:JSON.parse(bytes.toString('utf8')) as unknown,
    sha256:createHash('sha256').update(bytes).digest('hex')};
}
export async function buildLocalVisualBenchmark(
  manifestFile:string,goldFile:string,detectionsFile:string
){
  // This verifies EVERY physical JPEG against the manifest, then the full
  // prediction lineage BEFORE evaluating human annotations.
  const review=await reviewLocalDetectionFiles(manifestFile,detectionsFile);
  if(review.status!=='READY_FOR_HUMAN_REVIEW')
    throw Error('DETECTOR_REVIEW_INCOMPLETE_OR_INVALID: '+review.status);
  const [manifest,gold,predicted]=await Promise.all([
    readBoundedJson(manifestFile),readBoundedJson(goldFile),readBoundedJson(detectionsFile)
  ]);
  const result=evaluateDevelopmentVisualBenchmark(manifest.data,gold.data,predicted.data);
  return {...result,
    sourceHashes:{denseManifest:manifest.sha256,coachGold:gold.sha256,
      detectorOutput:predicted.sha256}};
}
function toCsv(result:Awaited<ReturnType<typeof buildLocalVisualBenchmark>>):string{
  const rows=[
    'frame_index,camera_state,gold,predictions,tp,fp,fn,missed_clear,missed_partial,missed_heavily_occluded',
    ...result.frames.map(f=>[
      f.frameIndex,f.cameraState,f.goldCount,f.predictionCount,
      f.truePositive,f.falsePositive,f.falseNegative,
      f.visibilityMisses.CLEAR,f.visibilityMisses.PARTIAL,
      f.visibilityMisses.HEAVILY_OCCLUDED].join(','))
  ];
  return rows.join('\r\n')+'\r\n';
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [manifest,gold,detector,report,...extra]=process.argv.slice(2);
  if(!manifest||!gold||!detector||!report||extra.length>2 ||
     (extra.length&& (extra.length!==2||extra[0]!=='--csv'))){
    process.stderr.write('Usage: npm run benchmark:visual:offline -- <dense-manifest.json> <coach-gold.json> <detections.json> <new-report.json> [--csv <new-frames.csv>]\n');
    process.exitCode=2;
  }else{
    buildLocalVisualBenchmark(manifest,gold,detector).then(async result=>{
      // Reports are never written into Firestore, shared stores or tactical prompts.
      await writeFile(path.resolve(report),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
      if(extra.length)await writeFile(path.resolve(extra[1]),toCsv(result),{flag:'wx'});
      process.stdout.write(JSON.stringify({status:result.status,frames:result.evaluatedFrames,
        precision:result.precision,recall:result.recall,f1:result.f1,
        identity:result.identity,footballMotion:result.footballMotion,
        report:path.resolve(report),csv:extra.length?path.resolve(extra[1]):null},null,2)+'\n');
    }).catch(e=>{process.stderr.write('VQC visual benchmark blocked: '+String(e)+'\n');process.exitCode=1;});
  }
}
