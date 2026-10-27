/**
 * VQC 7.4.0 — read-only, same-frame, same-human-GOLD detector A/B.
 * Does not run any detector, contact a cloud API or change the originals.
 */
import {createHash} from 'node:crypto';
import {readFile,realpath,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {reviewLocalDetectionFiles} from './review-dense-detections';
import {comparePairedDevelopmentDetectors} from '../server/analytics/pairedVisualGroundingP740';

async function boundedJson(input:string):Promise<{json:unknown;hash:string}>{
  const filename=await realpath(path.resolve(input)),metadata=await stat(filename);
  if(!metadata.isFile()||metadata.size<20||metadata.size>750_000)
    throw Error('PAIRED_INPUT_NOT_BOUNDED_FILE');
  const bytes=await readFile(filename);
  return{json:JSON.parse(bytes.toString('utf8')) as unknown,
    hash:createHash('sha256').update(bytes).digest('hex')};
}
export async function runPairedOfflineVisualBenchmark(
  manifest:string,gold:string,baseline:string,challenger:string
){
  // Independently verify physical JPEG hashes, frame coverage and detector
  // lineage before any report-level arithmetic. Both arms must pass.
  const [a,b]=await Promise.all([
    reviewLocalDetectionFiles(manifest,baseline),
    reviewLocalDetectionFiles(manifest,challenger)
  ]);
  if(a.status!=='READY_FOR_HUMAN_REVIEW'||b.status!=='READY_FOR_HUMAN_REVIEW')
    throw Error('PAIRED_PHYSICAL_JPEG_OR_DETECTOR_VERIFICATION_FAILED');
  const [m,g,x,y]=await Promise.all([
    boundedJson(manifest),boundedJson(gold),boundedJson(baseline),boundedJson(challenger)
  ]);
  return{
    ...comparePairedDevelopmentDetectors(m.json,g.json,x.json,y.json),
    inputHashes:{manifest:m.hash,humanDevelopmentGold:g.hash,
      baselinePredictions:x.hash,challengerPredictions:y.hash}
  };
}
function csvRows(report:Awaited<ReturnType<typeof runPairedOfflineVisualBenchmark>>):string{
  const header='frame_index,camera_state,gold,baseline_tp,baseline_fp,baseline_fn,challenger_tp,challenger_fp,challenger_fn,both_detected,baseline_only,challenger_only,neither_detected';
  const rows=report.frames.map(f=>[
    f.index,f.cameraState,f.annotated,f.baseline.tp,f.baseline.fp,f.baseline.fn,
    f.challenger.tp,f.challenger.fp,f.challenger.fn,f.paired.bothDetected,
    f.paired.baselineOnly,f.paired.challengerOnly,f.paired.neitherDetected
  ].join(','));
  return [header,...rows].join('\r\n')+'\r\n';
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);
  if(args.length!==5&&!(args.length===7&&args[5]==='--csv')){
    process.stderr.write('Usage: npm run benchmark:detectors:paired -- <dense-manifest.json> <coach-development-gold.json> <baseline-detector.json> <challenger-detector.json> <NEW-report.json> [--csv <NEW-frames.csv>]\n');
    process.exitCode=2;
  }else{
    const [manifest,gold,baseline,challenger,out]=args;
    runPairedOfflineVisualBenchmark(manifest,gold,baseline,challenger).then(async report=>{
      await writeFile(path.resolve(out),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
      if(args.length===7)
        await writeFile(path.resolve(args[6]),csvRows(report),{flag:'wx'});
      process.stdout.write(JSON.stringify({contract:report.contract,status:report.status,
        evaluatedFrames:report.frames.length,paired:report.total,
        baseline:report.baseline.totals,challenger:report.challenger.totals,
        canUseInTacticalAnalysis:false,report:path.resolve(out)},null,2)+'\n');
    }).catch(error=>{
      process.stderr.write('VQC 7.4 paired detector benchmark blocked: '+String(error)+'\n');
      process.exitCode=1;
    });
  }
}
