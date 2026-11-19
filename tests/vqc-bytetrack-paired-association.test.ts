import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {compareDevelopmentAssociations} from '../scripts/benchmark-bytetrack-associations-offline';

const sha=(value:Buffer|string)=>createHash('sha256').update(value).digest('hex');
async function fixture(){
  const dir=await mkdtemp(path.join(os.tmpdir(),'vqc-bytetrack-paired-test-'));
  const times=[0.2,0.4,0.6];
  const frames=[];
  const detectorFrames=[];
  const goldFrames=[];
  const trackPoints=[];
  for(let i=0;i<3;i++){
    const bytes=Buffer.alloc(80,i+1);
    await writeFile(path.join(dir,`pre_${String(i).padStart(3,'0')}.jpg`),bytes);
    const hash=sha(bytes),x=0.1+i*0.01;
    const box={x,y:0.2,width:0.1,height:0.2};
    frames.push({index:i,timestampSeconds:times[i],offsetFromSnapSeconds:times[i]-0.8,
      phase:'PRE-SNAP',file:`pre_${String(i).padStart(3,'0')}.jpg`,
      sha256:hash,timestampSemantics:'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS'});
    const detectionId=`frame-${String(i).padStart(3,'0')}-det-000`;
    detectorFrames.push({frameIndex:i,frameSha256:hash,timestampSeconds:times[i],
      candidates:[{detectionId,className:'PERSON_CANDIDATE',box,modelScore:0.9}]});
    goldFrames.push({frameIndex:i,frameSha256:hash,timestampSeconds:times[i],
      reviewStatus:'COACH_REVIEWED',cameraState:'STATIC',
      boxes:[{annotationId:`synthetic-box-${i}`,athleteId:'synthetic-A',
        identityConfidence:'COACH_CONFIRMED',visibility:'CLEAR',annotationMethod:'MANUAL',box}]});
    trackPoints.push({frameIndex:i,timestampSeconds:times[i],detectionId,box,
      modelScore:0.9,associationStatus:'UNVERIFIED_TRACKER_MATCH'});
  }
  const manifest={version:'VQC-7.3.2-DENSE-PRESNAP-01',purpose:'OFFLINE_REVIEW_ONLY',
    automaticMotionApproval:false,snapId:'synthetic-snap',evidenceVersion:1,
    analysisRunId:'synthetic-run',snapMomentSeconds:0.8,clipStartSeconds:0,
    clipEndSeconds:1,sourceVideoFile:'synthetic-only.mp4',sourceVideoSha256:'a'.repeat(64),
    sourceFrameRate:30,sampledFps:5,windowSeconds:0.6,frameCount:3,frames};
  const detections={version:'VQC-7.3.2-PLAYER-DETECTIONS-01',
    source:'EXTERNAL_OFFLINE_DETECTOR',snapId:manifest.snapId,
    evidenceVersion:1,analysisRunId:manifest.analysisRunId,
    detectorId:'SYNTHETIC_DETECTOR',detectorVersion:'1.0.0',frames:detectorFrames};
  const gold={version:'VQC-7.3.3-COACH-GOLD-01',datasetSplit:'DEVELOPMENT',
    provenance:'HUMAN_COACH_ANNOTATION',snapId:manifest.snapId,evidenceVersion:1,
    analysisRunId:manifest.analysisRunId,sourceVideoSha256:manifest.sourceVideoSha256,
    reviewerId:'coach-synthetic',frames:goldFrames};
  const byte={
    version:'VQC-7.4.1-BYTETRACK-PERCEPTION-PILOT-01',
    status:'OFFLINE_CANDIDATE_NOT_CERTIFIED',datasetSplit:'DEVELOPMENT',
    lineage:{snapId:manifest.snapId,evidenceVersion:1,analysisRunId:manifest.analysisRunId,
      sourceVideoSha256:manifest.sourceVideoSha256,manifestSha256:sha(JSON.stringify(manifest)),
      detectionsSha256:sha(JSON.stringify(detections))},
    detectorId:detections.detectorId,detectorVersion:detections.detectorVersion,
    frameCount:3,canUseInTacticalAnalysis:false,automaticMotionApproval:false,
    canUseInProduction:false,canTrainOrSelectModel:false,playerIdentity:'UNVERIFIED',
    motionStatus:'UNKNOWN',trackSegments:[
      {trackId:'bytetrack-synthetic-01',playerIdentity:'UNKNOWN',status:'UNVERIFIED_ASSOCIATION',
       points:trackPoints}
    ]
  };
  async function save(){
    const files=['manifest.json','gold.json','detections.json','byte.json'];
    const values=[manifest,gold,detections,byte];
    for(let i=0;i<files.length;i++)await writeFile(path.join(dir,files[i]),JSON.stringify(values[i]));
    return files.map(file=>path.join(dir,file));
  }
  return {dir,manifest,detections,gold,byte,save};
}

test('paired association report is descriptive and evaluates same confirmed athlete frames',async()=>{
  const f=await fixture();
  try{
    const args=await f.save();
    const result=await compareDevelopmentAssociations(...args as [string,string,string,string]);
    assert.equal(result.baseline.comparablePairs,2);
    assert.equal(result.challenger.comparablePairs,2);
    assert.equal(result.baseline.switches,0);
    assert.equal(result.challenger.switches,0);
    assert.equal(result.canUseInTacticalAnalysis,false);
    assert.equal(result.canSelectModelAutomatically,false);
  }finally{await rm(f.dir,{recursive:true,force:true});}
});

test('paired report rejects fabricated ByteTrack source detection',async()=>{
  const f=await fixture();
  try{
    f.byte.trackSegments[0].points[1].detectionId='fabricated-detection';
    const args=await f.save();
    await assert.rejects(
      compareDevelopmentAssociations(...args as [string,string,string,string]),
      /BYTETRACK_POINT_NOT_BACKED_BY_DETECTOR/
    );
  }finally{await rm(f.dir,{recursive:true,force:true});}
});

test('paired report refuses contaminated or non-development GOLD',async()=>{
  const f=await fixture();
  try{
    f.gold.datasetSplit='HOLDOUT';
    const args=await f.save();
    await assert.rejects(compareDevelopmentAssociations(...args as [string,string,string,string]));
  }finally{await rm(f.dir,{recursive:true,force:true});}
});
