/**
 * VQC 7.3.2 Phase 2A: explicit, local/offline dense pre-snap extraction.
 * No GCS upload, Vertex invocation, Firestore write or changes to canonical frames.
 */
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {mkdir,readFile,realpath,rm,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {VideoProcessingService} from '../server/services/videoProcessingService';
import {
  computeDensePreSnapSpecs,DENSE_DEFAULT_FPS,DENSE_DEFAULT_WINDOW_SECONDS,
  DENSE_MAX_FRAMES,DensePreSnapManifestSchema,type DensePreSnapManifest,
  DENSE_FRAME_FORMAT_VERSION
} from '../server/analytics/densePreSnapFrames';

export interface DenseOfflineOptions {
  sourceVideoPath:string;
  outputDirectory:string;
  snapId:string;
  analysisRunId:string;
  evidenceVersion:number;
  snapMomentSeconds:number;
  clipStartSeconds:number;
  clipEndSeconds:number;
  requestedFps?:number;
  windowSeconds?:number;
}
async function hashFile(file:string):Promise<string>{
  const sha=createHash('sha256');
  for await (const bytes of createReadStream(file))sha.update(bytes as Buffer);
  return sha.digest('hex');
}
export async function extractDensePreSnapLocally(options:DenseOfflineOptions):Promise<DensePreSnapManifest>{
  if(!options.sourceVideoPath||!options.outputDirectory||!options.snapId||!options.analysisRunId)
    throw new Error('Source, output path, snap ID and analysis run ID are required.');
  if(!Number.isInteger(options.evidenceVersion)||options.evidenceVersion<1)
    throw new Error('Invalid evidenceVersion.');
  const source=await realpath(path.resolve(options.sourceVideoPath));
  const output=path.resolve(options.outputDirectory);
  if(source===output||path.dirname(source)===output)
    throw new Error('Output directory must not contain the source video.');
  const sourceInfo=await stat(source);
  if(!sourceInfo.isFile()||sourceInfo.size===0||sourceInfo.size>250*1024*1024)
    throw new Error('Source video must be a local file no larger than 250 MiB.');
  if(!/\.(mp4|mov|mkv)$/i.test(source))
    throw new Error('Only local MP4, MOV or MKV source video is supported.');
  const probe=await VideoProcessingService.probeLocalVideo(source);
  const sampledFps=options.requestedFps??DENSE_DEFAULT_FPS;
  const windowSeconds=options.windowSeconds??DENSE_DEFAULT_WINDOW_SECONDS;
  const specs=computeDensePreSnapSpecs({
    clipStartSeconds:options.clipStartSeconds,
    snapMomentSeconds:options.snapMomentSeconds,
    clipEndSeconds:options.clipEndSeconds,
    sourceDurationSeconds:probe.durationSeconds,
    sourceFps:probe.fps,
    requestedFps:sampledFps,windowSeconds
  });
  if(specs.length<3)
    throw new Error('INSUFFICIENT_PRESNAP_COVERAGE: fewer than three usable pre-snap samples.');
  if(specs.length>DENSE_MAX_FRAMES)throw new Error('Dense frame count exceeds safety bound.');
  // mkdir without recursive is deliberate: do not overwrite or modify existing reviews.
  await mkdir(output);
  try{
    const frames:DensePreSnapManifest['frames']=[];
    for(const spec of specs){
      const filename='pre_'+String(spec.index).padStart(3,'0')+'.jpg';
      const dest=path.join(output,filename);
      await VideoProcessingService.extractSingleFrameJpeg({
        sourceVideoPath:source,outputJpegPath:dest,timestampSeconds:spec.timestampSeconds
      });
      const image=await readFile(dest);
      if(image.length<50||image.length>15_000_000)
        throw new Error('Extracted JPEG violates 50B-15MB evidence size bound.');
      frames.push({...spec,file:filename,
        sha256:createHash('sha256').update(image).digest('hex'),
        timestampSemantics:'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS'});
    }
    const manifest=DensePreSnapManifestSchema.parse({
      version:DENSE_FRAME_FORMAT_VERSION,purpose:'OFFLINE_REVIEW_ONLY',
      automaticMotionApproval:false,
      snapId:options.snapId,evidenceVersion:options.evidenceVersion,
      analysisRunId:options.analysisRunId,snapMomentSeconds:options.snapMomentSeconds,
      clipStartSeconds:options.clipStartSeconds,clipEndSeconds:options.clipEndSeconds,
      sourceVideoFile:path.basename(source),sourceVideoSha256:await hashFile(source),
      sourceFrameRate:probe.fps,sampledFps,windowSeconds,
      frameCount:frames.length,frames
    });
    await writeFile(path.join(output,'dense-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
    return manifest;
  }catch(error){
    await rm(output,{recursive:true,force:true});
    throw error;
  }
}
function parseArgs(argv:string[]):DenseOfflineOptions{
  const args=new Map<string,string>();
  for(let i=0;i<argv.length;i+=2){
    const flag=argv[i],value=argv[i+1];
    if(!flag?.startsWith('--')||!value||value.startsWith('--')||args.has(flag))
      throw new Error('Invalid CLI arguments; supply unique --key value pairs.');
    args.set(flag,value);
  }
  const permitted=new Set(['--source','--out','--snap-id','--run-id','--evidence-version',
    '--snap','--clip-start','--clip-end','--fps','--window']);
  for(const key of args.keys())if(!permitted.has(key))throw new Error('Unknown flag '+key);
  const required=(key:string)=>{const value=args.get(key);if(!value)throw new Error('Missing '+key);return value;};
  return {
    sourceVideoPath:required('--source'),
    outputDirectory:required('--out'),
    snapId:required('--snap-id'),
    analysisRunId:required('--run-id'),
    evidenceVersion:Number(required('--evidence-version')),
    snapMomentSeconds:Number(required('--snap')),
    clipStartSeconds:Number(required('--clip-start')),
    clipEndSeconds:Number(required('--clip-end')),
    requestedFps:args.has('--fps')?Number(args.get('--fps')):undefined,
    windowSeconds:args.has('--window')?Number(args.get('--window')):undefined
  };
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  extractDensePreSnapLocally(parseArgs(process.argv.slice(2)))
    .then(result=>process.stdout.write(JSON.stringify({
      status:'OFFLINE_EXTRACTED',automaticMotionApproval:false,
      manifest:path.resolve(parseArgs(process.argv.slice(2)).outputDirectory,'dense-manifest.json'),
      frameCount:result.frameCount,firstRequestedFrame:result.frames[0]?.timestampSeconds,
      lastRequestedFrame:result.frames.at(-1)?.timestampSeconds
    },null,2)+'\n'))
    .catch(e=>{process.stderr.write('Dense pre-snap extraction failed: '+String(e)+'\n');process.exitCode=1;});
}
