/**
 * Local-only proof-of-pixels preview. NO Vertex/GCS/Firestore requests.
 * Usage: npm run track:offline -- ./path/to/manifest.json
 * All JPEG paths are relative filenames within the manifest's directory.
 */
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,realpath,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import {trackIndependentPixelCandidate,type GrayTrackingFrame} from '../server/analytics/independentPlayerTracking';

export const OfflineTrackingManifestSchema=z.object({
  snapId:z.string().min(1).max(120),
  evidenceVersion:z.number().int().min(1),
  analysisRunId:z.string().min(1).max(160),
  snapMomentSeconds:z.number().finite().nonnegative(),
  seed:z.object({x:z.number().min(0).max(1),y:z.number().min(0).max(1),
    source:z.enum(['AI_PROVISIONAL','COACH_SELECTED'])}).strict(),
  frames:z.array(z.object({
    index:z.number().int().min(0).max(100),
    timestampSeconds:z.number().finite().nonnegative(),
    phase:z.literal('PRE-SNAP'),
    file:z.string().min(5).max(150)
  }).strict()).min(3).max(16)
}).strict();

async function decodeLocalJpeg(localJpeg:string,width=160,height=90):Promise<Uint8Array>{
  const args=['-v','error','-nostdin','-threads','1','-i',localJpeg,
    '-vf',`scale=${width}:${height}:flags=area,format=gray`,
    '-frames:v','1','-f','rawvideo','-pix_fmt','gray','pipe:1'];
  return new Promise((resolve,reject)=>{
    const proc=spawn(process.env.FFMPEG_PATH||'ffmpeg',args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
    const chunks:Buffer[]=[];
    let bytes=0,stderr='';
    let settled=false;
    const end=(err?:Error,value?:Uint8Array)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      if(err)reject(err);else resolve(value!);
    };
    const timer=setTimeout(()=>{proc.kill();end(new Error('FFmpeg decode timeout'));},15000);
    proc.on('error',e=>end(e));
    proc.stdout.on('data',(data:Buffer)=>{
      bytes+=data.length;
      if(bytes>width*height){proc.kill();end(new Error('Unexpected oversized decoder output'));return;}
      chunks.push(data);
    });
    proc.stderr.on('data',(data:Buffer)=>{stderr=(stderr+data.toString('utf8')).slice(-2000);});
    proc.on('close',code=>{
      if(code!==0||bytes!==width*height){
        end(new Error(`FFmpeg failed to return ${width}x${height} grayscale image: ${stderr || code}`));
        return;
      }
      end(undefined,new Uint8Array(Buffer.concat(chunks)));
    });
  });
}

export async function evaluateLocalTrackingManifest(manifestFile:string){
  const manifestPath=await realpath(path.resolve(manifestFile));
  const fileStats=await stat(manifestPath);
  if(fileStats.size>100_000)throw new Error('Manifest exceeds 100KB offline bound.');
  const parsed=OfflineTrackingManifestSchema.parse(JSON.parse(await readFile(manifestPath,'utf8')));
  const dir=path.dirname(manifestPath);
  const decoded:GrayTrackingFrame[]=[];
  const originalJpegHashes:{frameIndex:number;sha256:string}[]=[];
  for(const frame of parsed.frames){
    if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.jpe?g$/i.test(frame.file))
      throw new Error('Only JPEG basenames inside the manifest directory are allowed.');
    const absolute=await realpath(path.join(dir,frame.file));
    if(path.dirname(absolute)!==dir)throw new Error('Frame resolves outside the manifest directory.');
    const fileStat=await stat(absolute);
    if(!fileStat.isFile()||fileStat.size>15_000_000||fileStat.size<50)
      throw new Error('JPEG frame size outside 50B–15MB bound.');
    const jpeg=await readFile(absolute);
    originalJpegHashes.push({frameIndex:frame.index,sha256:createHash('sha256').update(jpeg).digest('hex')});
    decoded.push({...frame,width:160,height:90,pixels:await decodeLocalJpeg(absolute)});
  }
  const assessment=trackIndependentPixelCandidate({
    frames:decoded,seed:parsed.seed,snapMomentSeconds:parsed.snapMomentSeconds
  });
  return {snapId:parsed.snapId,evidenceVersion:parsed.evidenceVersion,analysisRunId:parsed.analysisRunId,
    recordKind:'OFFLINE_REVIEW_ONLY' as const,automaticApproval:false as const,
    originalJpegHashes,assessment};
}

async function main(){
  const manifest=process.argv[2];
  if(!manifest||process.argv.length!==3){
    throw new Error('Usage: npm run track:offline -- ./directory/manifest.json');
  }
  const result=await evaluateLocalTrackingManifest(manifest);
  process.stdout.write(JSON.stringify(result,null,2)+'\n');
}
// Never trigger CLI on import by offline tests or server code.
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(e=>{process.stderr.write('VQC offline tracking error: '+String(e)+'\n');process.exitCode=1;});
}
