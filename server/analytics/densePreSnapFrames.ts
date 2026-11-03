import {z} from 'zod';

/** VQC 7.3.2 Phase 2A: offline-only temporal sampling, separate from the canonical 12-frame AI pack. */
export const DENSE_FRAME_FORMAT_VERSION='VQC-7.3.2-DENSE-PRESNAP-01' as const;
export const DENSE_DEFAULT_FPS=10;
export const DENSE_DEFAULT_WINDOW_SECONDS=3;
export const DENSE_MAX_FRAMES=45;
const round3=(v:number)=>Math.round(v*1000)/1000;
const sha256=z.string().regex(/^[a-f0-9]{64}$/i);

export interface DenseFrameSpec {
  index:number;
  timestampSeconds:number;
  offsetFromSnapSeconds:number;
  phase:'PRE-SNAP';
}
export interface DenseFrameRequest {
  clipStartSeconds:number;
  snapMomentSeconds:number;
  clipEndSeconds:number;
  sourceDurationSeconds:number;
  sourceFps:number;
  requestedFps?:number;
  windowSeconds?:number;
}
/** Anchored at T=0; NEVER clamps an absent pre-snap frame into an invented earlier image. */
export function computeDensePreSnapSpecs(request:DenseFrameRequest):DenseFrameSpec[]{
  const {clipStartSeconds:start,snapMomentSeconds:snap,clipEndSeconds:end,
    sourceDurationSeconds:duration,sourceFps}=request;
  const fps=request.requestedFps??DENSE_DEFAULT_FPS;
  const window=request.windowSeconds??DENSE_DEFAULT_WINDOW_SECONDS;
  if (![start,snap,end,duration,sourceFps,fps,window].every(Number.isFinite) ||
      start<0 || duration<=0 || end<=start || end>duration+0.001 ||
      snap<=start || snap>end || fps<2 || fps>15 || sourceFps<fps ||
      window<0.5 || window>3 || Math.floor(fps*window)>DENSE_MAX_FRAMES ||
      Math.abs(fps*window-Math.round(fps*window))>1e-8)
    throw new Error('INVALID_DENSE_SAMPLING_WINDOW: require valid T=0, video bounds, fps <= source fps, 0.5-3s and at most 45 samples.');
  const count=Math.round(fps*window);
  const specs:DenseFrameSpec[]=[];
  for(let k=count;k>=1;k--){
    const offset=round3(-k/fps);
    const absolute=round3(snap+offset);
    if (absolute<start-0.0005 || absolute<0 || absolute>=snap-0.0005)
      continue;
    // Actual FFmpeg decoded frame PTS can differ from this requested seek position.
    specs.push({index:specs.length,timestampSeconds:absolute,
      offsetFromSnapSeconds:offset,phase:'PRE-SNAP'});
  }
  return specs;
}

const DenseFrameSchema=z.object({
  index:z.number().int().min(0).max(DENSE_MAX_FRAMES-1),
  timestampSeconds:z.number().finite().nonnegative(),
  offsetFromSnapSeconds:z.number().finite().negative(),
  phase:z.literal('PRE-SNAP'),
  file:z.string().regex(/^pre_[0-9]{3}\.jpg$/),
  sha256,
  timestampSemantics:z.literal('FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS')
}).strict();

export const DensePreSnapManifestSchema=z.object({
  version:z.literal(DENSE_FRAME_FORMAT_VERSION),
  purpose:z.literal('OFFLINE_REVIEW_ONLY'),
  automaticMotionApproval:z.literal(false),
  snapId:z.string().min(1).max(120),
  evidenceVersion:z.number().int().min(1),
  analysisRunId:z.string().min(1).max(160),
  snapMomentSeconds:z.number().finite().nonnegative(),
  clipStartSeconds:z.number().finite().nonnegative(),
  clipEndSeconds:z.number().finite().positive(),
  sourceVideoFile:z.string().min(1).max(255),
  sourceVideoSha256:sha256,
  sourceFrameRate:z.number().finite().positive(),
  sampledFps:z.number().int().min(2).max(15),
  windowSeconds:z.number().min(0.5).max(3),
  frameCount:z.number().int().min(0).max(DENSE_MAX_FRAMES),
  frames:z.array(DenseFrameSchema).max(DENSE_MAX_FRAMES)
}).strict().superRefine((manifest,ctx)=>{
  if(manifest.frames.length!==manifest.frameCount)
    ctx.addIssue({code:'custom',message:'frameCount does not match frames.length'});
  if(manifest.clipStartSeconds>=manifest.snapMomentSeconds||
     manifest.snapMomentSeconds>manifest.clipEndSeconds)
    ctx.addIssue({code:'custom',message:'Snap time outside clip bounds'});
  if(manifest.sourceFrameRate<manifest.sampledFps)
    ctx.addIssue({code:'custom',message:'Sampling rate exceeds source FPS'});
  const seen=new Set<string>();
  for(let i=0;i<manifest.frames.length;i++){
    const frame=manifest.frames[i],prior=manifest.frames[i-1];
    if(frame.index!==i||frame.timestampSeconds>=manifest.snapMomentSeconds||
       frame.timestampSeconds<manifest.clipStartSeconds-0.0005||
       (prior&&frame.timestampSeconds<=prior.timestampSeconds))
      ctx.addIssue({code:'custom',message:'Frame index or strict pre-snap chronology invalid',path:['frames',i]});
    if(seen.has(frame.file))
      ctx.addIssue({code:'custom',message:'Duplicate output frame filename',path:['frames',i]});
    seen.add(frame.file);
    if(Math.abs(round3(frame.timestampSeconds-manifest.snapMomentSeconds)-frame.offsetFromSnapSeconds)>0.001)
      ctx.addIssue({code:'custom',message:'Timestamp does not match snap-relative offset',path:['frames',i]});
  }
});
export type DensePreSnapManifest=z.infer<typeof DensePreSnapManifestSchema>;
