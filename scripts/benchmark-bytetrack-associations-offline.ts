/**
 * VQC 7.4.1: blind, development-only ByteTrack vs existing association benchmark.
 * GOLD is read ONLY here, after both prediction files have been generated.
 * Neither algorithm is trained, selected automatically or approved for tactics.
 */
import {createHash} from 'node:crypto';
import {readFile,realpath,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {z} from 'zod';
import {DensePreSnapManifestSchema} from '../server/analytics/densePreSnapFrames';
import {OfflinePlayerDetectionsSchema} from '../server/analytics/playerDetections';
import {CoachDevelopmentGoldSchema,matchBoxes} from '../server/analytics/visualBenchmark';
import {associateOfflinePlayerCandidates} from '../server/analytics/playerAssociation';
import {reviewLocalDetectionFiles} from './review-dense-detections';

const HERE=path.dirname(fileURLToPath(import.meta.url));
const ROOT=path.resolve(HERE,'..');
const CONTRACT='VQC-7.4.1-PAIRED-ASSOCIATION-BENCHMARK-01';
const SHA=/^[a-fA-F0-9]{64}$/;
const Box=z.object({x:z.number().finite().min(0).max(1),y:z.number().finite().min(0).max(1),
  width:z.number().finite().positive().max(1),height:z.number().finite().positive().max(1)}).strict()
  .refine(b=>b.x+b.width<=1.0000001&&b.y+b.height<=1.0000001);
const ByteTrackSchema=z.object({
  version:z.literal('VQC-7.4.1-BYTETRACK-PERCEPTION-PILOT-01'),
  status:z.literal('OFFLINE_CANDIDATE_NOT_CERTIFIED'),
  datasetSplit:z.literal('DEVELOPMENT'),
  lineage:z.object({
    snapId:z.string(),evidenceVersion:z.number().int(),analysisRunId:z.string(),
    sourceVideoSha256:z.string().regex(SHA).nullable().optional(),
    manifestSha256:z.string().regex(SHA),detectionsSha256:z.string().regex(SHA)
  }).strict(),
  detectorId:z.string(),detectorVersion:z.string(),frameCount:z.number().int(),
  canUseInTacticalAnalysis:z.literal(false),automaticMotionApproval:z.literal(false),
  canUseInProduction:z.literal(false),canTrainOrSelectModel:z.literal(false),
  playerIdentity:z.literal('UNVERIFIED'),motionStatus:z.literal('UNKNOWN'),
  trackSegments:z.array(z.object({
    trackId:z.string().min(1),playerIdentity:z.literal('UNKNOWN'),
    status:z.literal('UNVERIFIED_ASSOCIATION'),
    points:z.array(z.object({
      frameIndex:z.number().int(),timestampSeconds:z.number().finite(),
      detectionId:z.string(),box:Box,modelScore:z.number().finite().min(0).max(1),
      associationStatus:z.literal('UNVERIFIED_TRACKER_MATCH')
    }).strict())
  }).strict())
}).passthrough();

async function privateJson(file:string,maxBytes:number):Promise<{value:unknown;hash:string}>{
  const resolved=await realpath(path.resolve(file));
  if(resolved===ROOT||resolved.startsWith(ROOT+path.sep))
    throw Error('PRIVATE_EVIDENCE_MUST_BE_OUTSIDE_GIT');
  const meta=await stat(resolved);
  if(!meta.isFile()||meta.size<2||meta.size>maxBytes)throw Error('INPUT_SIZE_INVALID');
  const raw=await readFile(resolved);
  return {value:JSON.parse(raw.toString('utf8')) as unknown,
    hash:createHash('sha256').update(raw).digest('hex')};
}

function sameBox(a:{x:number;y:number;width:number;height:number},
                 b:{x:number;y:number;width:number;height:number}):boolean{
  return (['x','y','width','height'] as const).every(k=>Math.abs(a[k]-b[k])<=1e-7);
}
type TrackRefs=Map<string,string>;
function trackLookup(segments:readonly {
  trackId:string;points:readonly {frameIndex:number;detectionId:string}[]
}[],validKeys:Set<string>):TrackRefs{
  const linked=new Map<string,string>();
  const segmentIds=new Set<string>();
  for(const segment of segments){
    if(segmentIds.has(segment.trackId))throw Error('REUSED_SEGMENT_ID');
    segmentIds.add(segment.trackId);
    let prev=-1;
    for(const pt of segment.points){
      const key=pt.frameIndex+':'+pt.detectionId;
      if(!validKeys.has(key)||linked.has(key)||pt.frameIndex<=prev)
        throw Error('TRACK_REUSES_OR_FABRICATES_DETECTION');
      prev=pt.frameIndex;
      linked.set(key,segment.trackId);
    }
  }
  return linked;
}
function reportIdentity(gold:ReturnType<typeof CoachDevelopmentGoldSchema.parse>,
                        source:ReturnType<typeof OfflinePlayerDetectionsSchema.parse>,
                        tracks:TrackRefs){
  const byFrame=new Map(source.frames.map(f=>[f.frameIndex,f]));
  const matchedPerFrame:Map<string,string|null>[]=[];
  const confirmedPerFrame:Set<string>[]=[];
  const breakdown:{frameIndex:number;cameraState:string;confirmedIds:number;matchedIds:number}[]=[];
  for(const goldFrame of gold.frames){
    const detected=byFrame.get(goldFrame.frameIndex);
    if(!detected)throw Error('DETECTION_FRAME_MISSING');
    const pairs=matchBoxes(goldFrame.boxes.map(b=>b.box),detected.candidates.map(c=>c.box));
    const perFrame=new Map<string,string|null>();
    const confirmed=new Set<string>();
    for(const b of goldFrame.boxes){
      if(b.identityConfidence==='COACH_CONFIRMED'&&b.athleteId)confirmed.add(b.athleteId);
    }
    for(const {goldIndex,predictionIndex} of pairs){
      const label=goldFrame.boxes[goldIndex];
      if(label.identityConfidence!=='COACH_CONFIRMED'||!label.athleteId)continue;
      const detectedId=detected.candidates[predictionIndex].detectionId;
      perFrame.set(label.athleteId,tracks.get(goldFrame.frameIndex+':'+detectedId)??null);
    }
    breakdown.push({frameIndex:goldFrame.frameIndex,cameraState:goldFrame.cameraState,
      confirmedIds:confirmed.size,
      matchedIds:[...perFrame.values()].filter(Boolean).length});
    matchedPerFrame.push(perFrame);
    confirmedPerFrame.push(confirmed);
  }
  let consecutiveOpportunities=0,comparablePairs=0,switches=0;
  for(let i=1;i<gold.frames.length;i++){
    for(const athlete of confirmedPerFrame[i]){
      if(!confirmedPerFrame[i-1].has(athlete))continue;
      consecutiveOpportunities++;
      const left=matchedPerFrame[i-1].get(athlete);
      const right=matchedPerFrame[i].get(athlete);
      if(!left||!right)continue;
      comparablePairs++;
      if(left!==right)switches++;
    }
  }
  return {consecutiveOpportunities,comparablePairs,switches,
    unmatchedOpportunities:consecutiveOpportunities-comparablePairs,
    switchRate:comparablePairs?Number((switches/comparablePairs).toFixed(5)):null,
    matchedConfirmedDetections:breakdown.reduce((n,b)=>n+b.matchedIds,0),frames:breakdown};
}
export async function compareDevelopmentAssociations(
  manifestFile:string,goldFile:string,detectorFile:string,byteTrackFile:string
){
  const review=await reviewLocalDetectionFiles(manifestFile,detectorFile);
  if(review.status!=='READY_FOR_HUMAN_REVIEW')
    throw Error('PHYSICAL_JPEG_AND_DETECTION_REVIEW_FAILED: '+review.status);
  const [m,g,d,b]=await Promise.all([
    privateJson(manifestFile,500_000),privateJson(goldFile,750_000),
    privateJson(detectorFile,2_000_000),privateJson(byteTrackFile,5_000_000)
  ]);
  const manifest=DensePreSnapManifestSchema.parse(m.value);
  const gold=CoachDevelopmentGoldSchema.parse(g.value);
  const detections=OfflinePlayerDetectionsSchema.parse(d.value);
  const byte=ByteTrackSchema.parse(b.value);
  if(gold.frames.length!==manifest.frameCount||gold.sourceVideoSha256.toLowerCase()!==manifest.sourceVideoSha256.toLowerCase())
    throw Error('GOLD_COVERAGE_OR_VIDEO_MISMATCH');
  if(byte.lineage.manifestSha256.toLowerCase()!==m.hash||
     byte.lineage.detectionsSha256.toLowerCase()!==d.hash ||
     byte.lineage.sourceVideoSha256?.toLowerCase()!==manifest.sourceVideoSha256.toLowerCase() ||
     byte.frameCount!==manifest.frameCount ||
     byte.detectorId!==detections.detectorId||byte.detectorVersion!==detections.detectorVersion)
    throw Error('BYTETRACK_LINEAGE_MISMATCH');
  for(const name of ['snapId','analysisRunId','evidenceVersion'] as const){
    if(manifest[name]!==gold[name]||manifest[name]!==byte.lineage[name])
      throw Error('GOLD_OR_BYTETRACK_RUN_MISMATCH');
  }
  const goldFrames=new Map(gold.frames.map(f=>[f.frameIndex,f]));
  if(goldFrames.size!==manifest.frameCount)throw Error('DUPLICATE_GOLD_FRAME');
  for(const ref of manifest.frames){
    const gf=goldFrames.get(ref.index);
    if(!gf||gf.reviewStatus!=='COACH_REVIEWED'||
      gf.frameSha256.toLowerCase()!==ref.sha256.toLowerCase()||
      Math.abs(gf.timestampSeconds-ref.timestampSeconds)>0.0005)
      throw Error('GOLD_FRAME_LINEAGE_MISMATCH');
  }
  const validKeys=new Set<string>();
  const candidatesByKey=new Map<string,{box:z.infer<typeof Box>;timestampSeconds:number;score:number}>();
  for(const frame of detections.frames){
    for(const det of frame.candidates){
      const key=frame.frameIndex+':'+det.detectionId;
      if(validKeys.has(key))throw Error('DUPLICATE_DETECTION_KEY');
      validKeys.add(key);
      candidatesByKey.set(key,{box:det.box,timestampSeconds:frame.timestampSeconds,score:det.modelScore});
    }
  }
  for(const segment of byte.trackSegments)for(const pt of segment.points){
    const source=candidatesByKey.get(pt.frameIndex+':'+pt.detectionId);
    if(!source||!sameBox(pt.box,source.box)||
      Math.abs(pt.timestampSeconds-source.timestampSeconds)>0.0005 ||
      Math.abs(pt.modelScore-source.score)>0.000001)
      throw Error('BYTETRACK_POINT_NOT_BACKED_BY_DETECTOR');
  }
  const baseline=associateOfflinePlayerCandidates(manifest,detections);
  const aRefs=trackLookup(baseline.trackSegments,validKeys);
  const bRefs=trackLookup(byte.trackSegments,validKeys);
  const a=reportIdentity(gold,detections,aRefs),candidate=reportIdentity(gold,detections,bRefs);
  return {
    contract:CONTRACT,status:'DESCRIPTIVE_DEVELOPMENT_ONLY',split:'DEVELOPMENT',
    lineage:{snapId:manifest.snapId,evidenceVersion:manifest.evidenceVersion,
      analysisRunId:manifest.analysisRunId,manifestSha256:m.hash,coachGoldSha256:g.hash,
      detectionsSha256:d.hash,byteTrackSha256:b.hash},
    detector:{id:detections.detectorId,version:detections.detectorVersion},
    frames:manifest.frameCount,
    baseline:{name:'VQC_CONSERVATIVE_NN',trackSegments:baseline.trackSegments.length,
      linkedDetectionPoints:aRefs.size,...a},
    challenger:{name:'SUPERVISION_BYTETRACK',trackSegments:byte.trackSegments.length,
      linkedDetectionPoints:bRefs.size,...candidate},
    /** These counts are descriptive, not proof of accuracy or an adoption threshold. */
    delta:{switches:candidate.switches-a.switches,
      comparablePairs:candidate.comparablePairs-a.comparablePairs,
      linkedDetectionPoints:bRefs.size-aRefs.size},
    canUseInTacticalAnalysis:false,canSelectModelAutomatically:false,
    canUseInProduction:false,automaticMotionApproval:false,
    limitations:[
      'Same detector boxes; this is association comparison, NOT detector accuracy comparison.',
      'ID switches count consecutive coach-confirmed athletes only when both tracker points exist.',
      'More comparable pairs can raise switch count; never compare raw switches without denominators.',
      'Pan/zoom/cut, occlusion, sample rate and camera angle may invalidate apparent motion.',
      'No identification of football position, play type, assignment or route is certified.'
    ]
  };
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [manifest,gold,detector,byte,out,...rest]=process.argv.slice(2);
  if(!manifest||!gold||!detector||!byte||!out||rest.length){
    process.stderr.write('Usage: node node_modules/tsx/dist/cli.mjs scripts/benchmark-bytetrack-associations-offline.ts <manifest.json> <coach-gold.json> <detections.json> <bytetrack.json> <NEW-report.json>\n');
    process.exitCode=2;
  }else{
    compareDevelopmentAssociations(manifest,gold,detector,byte).then(async report=>{
      const absolute=path.resolve(out);
      const parent=await realpath(path.dirname(absolute));
      if(parent===ROOT||parent.startsWith(ROOT+path.sep))
        throw Error('OUTPUT_MUST_BE_OUTSIDE_GIT');
      await writeFile(absolute,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
      process.stdout.write(JSON.stringify({
        contract:report.contract,status:report.status,baseline:report.baseline,
        challenger:report.challenger,delta:report.delta,report:absolute,
        canUseInTacticalAnalysis:false
      },null,2)+'\n');
    }).catch(err=>{process.stderr.write('VQC ASSOCIATION BENCHMARK BLOCKED: '+String(err)+'\n');process.exitCode=1;});
  }
}
