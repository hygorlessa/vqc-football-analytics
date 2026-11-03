/** Offline detector-review gate. Reads local JSON and verifies every actual JPEG hash. */
import {createHash} from 'node:crypto';
import {readFile,realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {DensePreSnapManifestSchema} from '../server/analytics/densePreSnapFrames';
import {reviewOfflinePlayerDetections} from '../server/analytics/playerDetections';

const MAX_JSON_BYTES=500_000;
async function safeJson(file:string):Promise<unknown>{
  const resolved=await realpath(path.resolve(file));
  const s=await stat(resolved);
  if(!s.isFile()||s.size>MAX_JSON_BYTES)throw new Error('JSON file exceeds local review size limit.');
  return JSON.parse(await readFile(resolved,'utf8')) as unknown;
}
export async function reviewLocalDetectionFiles(manifestPath:string,detectionsPath:string){
  const resolved=await realpath(path.resolve(manifestPath));
  const manifest=DensePreSnapManifestSchema.parse(await safeJson(resolved));
  const baseDir=path.dirname(resolved);
  for(const frame of manifest.frames){
    const img=await realpath(path.join(baseDir,frame.file));
    if(path.dirname(img)!==baseDir)
      throw new Error('JPEG_SYMLINK_ESCAPE: frame points outside manifest directory.');
    const info=await stat(img);
    if(!info.isFile()||info.size<50||info.size>15_000_000)
      throw new Error('INVALID_JPEG_SIZE: '+frame.index);
    const sha=createHash('sha256').update(await readFile(img)).digest('hex');
    if(sha!==frame.sha256.toLowerCase())
      throw new Error('JPEG_INTEGRITY_MISMATCH: frame '+frame.index);
  }
  const result=reviewOfflinePlayerDetections(manifest,await safeJson(detectionsPath));
  return {...result,manifestVersion:manifest.version,
    sourceVideoSha256:manifest.sourceVideoSha256,
    purpose:'OFFLINE_REVIEW_ONLY' as const};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [manifest,detectorJson,...extra]=process.argv.slice(2);
  if(!manifest||!detectorJson||extra.length){
    process.stderr.write('Usage: npm run detections:review -- path/dense-manifest.json path/detections.json\n');
    process.exitCode=2;
  }else{
    reviewLocalDetectionFiles(manifest,detectorJson)
      .then(result=>process.stdout.write(JSON.stringify(result,null,2)+'\n'))
      .catch(e=>{process.stderr.write('Offline detections rejected: '+String(e)+'\n');process.exitCode=1;});
  }
}
