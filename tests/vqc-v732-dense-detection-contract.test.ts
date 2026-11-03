import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {computeDensePreSnapSpecs,DensePreSnapManifestSchema,
  DENSE_FRAME_FORMAT_VERSION} from '../server/analytics/densePreSnapFrames';
import {reviewOfflinePlayerDetections,OfflinePlayerDetectionsSchema,
  DETECTION_CONTRACT_VERSION} from '../server/analytics/playerDetections';

const hash='ab'.repeat(32);
const base={clipStartSeconds:1,snapMomentSeconds:5,clipEndSeconds:5.9,
  sourceDurationSeconds:6,sourceFps:30};
function fixture(){
  const frames=computeDensePreSnapSpecs({...base,requestedFps:10,windowSeconds:0.5})
    .map(s=>({...s,file:'pre_'+String(s.index).padStart(3,'0')+'.jpg',
      sha256:hash,timestampSemantics:'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS' as const}));
  return {
    version:DENSE_FRAME_FORMAT_VERSION,purpose:'OFFLINE_REVIEW_ONLY' as const,
    automaticMotionApproval:false as const,snapId:'SNAP-1',evidenceVersion:4,
    analysisRunId:'RUN-PRIVATE-1',snapMomentSeconds:5,clipStartSeconds:1,clipEndSeconds:5.9,
    sourceVideoFile:'clip.mp4',sourceVideoSha256:hash,
    sourceFrameRate:30,sampledFps:10,windowSeconds:0.5,
    frameCount:frames.length,frames
  };
}
function detectionBatch(){
  const m=fixture();
  return {version:DETECTION_CONTRACT_VERSION,source:'EXTERNAL_OFFLINE_DETECTOR' as const,
    snapId:m.snapId,evidenceVersion:m.evidenceVersion,analysisRunId:m.analysisRunId,
    detectorId:'OFFLINE-ADAPTER',detectorVersion:'test-0',
    frames:m.frames.map(f=>({frameIndex:f.index,frameSha256:f.sha256,
      timestampSeconds:f.timestampSeconds,candidates:[{detectionId:'P-'+f.index,
        className:'PERSON_CANDIDATE' as const,box:{x:0.3,y:0.2,width:0.15,height:0.3},
        modelScore:0.85}]}))}
}
describe('VQC 7.3.2 Phase 2A — dense pre-snap sampling without manufactured history',()=>{
  it('generates precisely 30 strictly pre-snap timestamps at 10 FPS without modifying canonical snap pack',()=>{
    const frames=computeDensePreSnapSpecs(base);
    assert.equal(frames.length,30);
    assert.equal(frames[0].timestampSeconds,2);
    assert.equal(frames.at(-1)?.timestampSeconds,4.9);
    assert.equal(frames[0].offsetFromSnapSeconds,-3);
    assert.equal(frames.at(-1)?.offsetFromSnapSeconds,-0.1);
    assert.ok(frames.every(f=>f.phase==='PRE-SNAP'&&f.timestampSeconds<5));
  });
  it('skips unavailable early history without duplicating or clamping images',()=>{
    const f=computeDensePreSnapSpecs({...base,clipStartSeconds:4.63});
    assert.deepEqual(f.map(x=>x.timestampSeconds),[4.7,4.8,4.9]);
    assert.deepEqual(f.map(x=>x.index),[0,1,2]);
  });
  it('rejects snap outside clip, oversampling, invalid bounds and unsupported camera fps',()=>{
    assert.throws(()=>computeDensePreSnapSpecs({...base,snapMomentSeconds:6}),/INVALID_DENSE/);
    assert.throws(()=>computeDensePreSnapSpecs({...base,sourceFps:8}),/INVALID_DENSE/);
    assert.throws(()=>computeDensePreSnapSpecs({...base,requestedFps:16}),/INVALID_DENSE/);
    assert.throws(()=>computeDensePreSnapSpecs({...base,clipEndSeconds:7}),/INVALID_DENSE/);
    assert.throws(()=>computeDensePreSnapSpecs({...base,windowSeconds:5}),/INVALID_DENSE/);
  });
  it('verifies a hashed offline manifest and rejects post-snap, forged timestamps and duplicate paths',()=>{
    const m=fixture();
    assert.ok(DensePreSnapManifestSchema.safeParse(m).success);
    assert.equal(DensePreSnapManifestSchema.safeParse({...m,frameCount:300}).success,false);
    assert.equal(DensePreSnapManifestSchema.safeParse({...m,
      frames:[{...m.frames[0],timestampSeconds:5},...m.frames.slice(1)]}).success,false);
    assert.equal(DensePreSnapManifestSchema.safeParse({...m,
      frames:[m.frames[0],{...m.frames[1],file:m.frames[0].file},...m.frames.slice(2)]}).success,false);
  });
});
describe('VQC 7.3.2 Phase 2B — detection adapter is NOT motion evidence',()=>{
  it('allows an externally generated set of player candidates for review without validation',()=>{
    const r=reviewOfflinePlayerDetections(fixture(),detectionBatch());
    assert.equal(r.status,'READY_FOR_HUMAN_REVIEW');
    assert.equal(r.verifiedFrameReferences,5);
    assert.equal(r.candidateCount,5);
    assert.equal(r.identityStatus,'UNVERIFIED');
    assert.equal(r.motionStatus,'UNKNOWN');
    assert.equal(r.canUseInTacticalAnalysis,false);
    assert.equal(r.automaticMotionApproval,false);
  });
  it('refuses mismatched run lineage, substituted source frame or falsified frame time',()=>{
    const batch=detectionBatch();
    assert.equal(reviewOfflinePlayerDetections(fixture(),{...batch,analysisRunId:'DIFFERENT'}).status,'REJECTED_MISMATCH');
    assert.equal(reviewOfflinePlayerDetections(fixture(),{...batch,frames:[
      {...batch.frames[0],frameSha256:'cd'.repeat(32)},...batch.frames.slice(1)
    ]}).status,'REJECTED_MISMATCH');
    assert.equal(reviewOfflinePlayerDetections(fixture(),{...batch,frames:[
      {...batch.frames[0],timestampSeconds:3},...batch.frames.slice(1)
    ]}).status,'REJECTED_MISMATCH');
  });
  it('never interprets sparse detections as evidence of absent players or no motion',()=>{
    const batch=detectionBatch();
    const partial=reviewOfflinePlayerDetections(fixture(),{...batch,frames:batch.frames.slice(0,1)});
    assert.equal(partial.status,'INCOMPLETE_COVERAGE');
    assert.equal(partial.motionStatus,'UNKNOWN');
    assert.equal(partial.automaticMotionApproval,false);
  });
  it('rejects bounding boxes outside the frame and invalid detector scores',()=>{
    const d=detectionBatch();
    assert.ok(OfflinePlayerDetectionsSchema.safeParse(d).success);
    const c=d.frames[0].candidates[0];
    assert.equal(OfflinePlayerDetectionsSchema.safeParse({...d,frames:[
      {...d.frames[0],candidates:[{...c,box:{x:0.9,y:0.2,width:0.3,height:0.3}}]},
      ...d.frames.slice(1)]}).success,false);
    assert.equal(OfflinePlayerDetectionsSchema.safeParse({...d,frames:[
      {...d.frames[0],candidates:[{...c,modelScore:1.5}]},...d.frames.slice(1)
    ]}).success,false);
  });
  it('rejects duplicate frame IDs and duplicate candidates inside one image',()=>{
    const batch=detectionBatch();
    assert.equal(reviewOfflinePlayerDetections(fixture(),{...batch,
      frames:[batch.frames[0],batch.frames[0]]}).status,'REJECTED_MISMATCH');
    assert.equal(reviewOfflinePlayerDetections(fixture(),{...batch,
      frames:[{...batch.frames[0],candidates:[
        batch.frames[0].candidates[0],batch.frames[0].candidates[0]]},
        ...batch.frames.slice(1)]}).status,'REJECTED_MISMATCH');
  });
});
