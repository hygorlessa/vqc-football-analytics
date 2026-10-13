import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {computeDensePreSnapSpecs,DENSE_FRAME_FORMAT_VERSION} from '../server/analytics/densePreSnapFrames';
import {DETECTION_CONTRACT_VERSION} from '../server/analytics/playerDetections';
import {associateOfflinePlayerCandidates,TRACK_ASSOCIATION_VERSION} from '../server/analytics/playerAssociation';

const hash='13'.repeat(32);
function fixture(xs:number[][]){
  const manifestFrames=computeDensePreSnapSpecs({
    clipStartSeconds:0,snapMomentSeconds:2,clipEndSeconds:2.5,
    sourceDurationSeconds:3,sourceFps:30,requestedFps:10,windowSeconds:0.5
  }).map(s=>({...s,file:'pre_'+String(s.index).padStart(3,'0')+'.jpg',
    sha256:hash,timestampSemantics:'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS' as const}));
  const manifest={version:DENSE_FRAME_FORMAT_VERSION,purpose:'OFFLINE_REVIEW_ONLY' as const,
    automaticMotionApproval:false as const,snapId:'SYNTHETIC',evidenceVersion:3,
    analysisRunId:'RUN-1',snapMomentSeconds:2,clipStartSeconds:0,clipEndSeconds:2.5,
    sourceVideoFile:'synthetic.mp4',sourceVideoSha256:hash,
    sourceFrameRate:30,sampledFps:10,windowSeconds:0.5,
    frameCount:manifestFrames.length,frames:manifestFrames};
  const batch={version:DETECTION_CONTRACT_VERSION,source:'EXTERNAL_OFFLINE_DETECTOR' as const,
    snapId:manifest.snapId,analysisRunId:manifest.analysisRunId,
    evidenceVersion:manifest.evidenceVersion,detectorId:'SYNTHETIC-OFFLINE',
    detectorVersion:'unit-test-1',
    frames:manifestFrames.map((f,i)=>({
      frameIndex:f.index,frameSha256:f.sha256,timestampSeconds:f.timestampSeconds,
      candidates:(xs[i]??[]).map((x,j)=>({detectionId:'F'+i+'-D'+j,
        className:'PERSON_CANDIDATE' as const,modelScore:0.9,
        box:{x,y:0.3,width:0.06,height:0.25}}))
    }))};
  return {manifest,batch};
}
describe('VQC 7.3.2 Phase 2C candidate association — offline and fail-closed',()=>{
  it('links two clearly separated candidates into two temporary segments without identity or motion certification',()=>{
    const {manifest,batch}=fixture([[0.1,0.7],[0.105,0.695],[0.11,0.69],[0.115,0.685],[0.12,0.68]]);
    const report=associateOfflinePlayerCandidates(manifest,batch);
    assert.equal(report.version,TRACK_ASSOCIATION_VERSION);
    assert.equal(report.trackSegments.length,2);
    assert.deepEqual(report.trackSegments.map(s=>s.points.length),[5,5]);
    assert.ok(report.trackSegments.every(s=>s.playerIdentity==='UNKNOWN'));
    assert.ok(report.trackSegments.every(s=>s.status==='UNVERIFIED_ASSOCIATION'));
    assert.equal(report.playerIdentity,'UNVERIFIED');
    assert.equal(report.cameraStabilization,'NOT_VERIFIED');
    assert.equal(report.motion,'UNKNOWN');
    assert.equal(report.automaticMotionApproval,false);
    assert.equal(report.canUseInTacticalAnalysis,false);
    assert.equal(report.ambiguousAssociationCount,0);
  });
  it('creates a fresh segment after missing detections instead of inventing occlusion recovery',()=>{
    const {manifest,batch}=fixture([[0.2],[0.21],[],[0.23],[0.24]]);
    const r=associateOfflinePlayerCandidates(manifest,batch);
    assert.equal(r.trackSegments.length,2);
    assert.deepEqual(r.trackSegments.map(s=>s.points.length),[2,2]);
    assert.equal(r.motion,'UNKNOWN');
  });
  it('does not bridge long screen-space jumps that could represent camera pan',()=>{
    const {manifest,batch}=fixture([[0.2],[0.3],[0.4],[0.5],[0.6]]);
    const r=associateOfflinePlayerCandidates(manifest,batch);
    assert.equal(r.trackSegments.length,5);
    assert.ok(r.rejectedLongJumpCount>=4);
    assert.equal(r.cameraStabilization,'NOT_VERIFIED');
  });
  it('abstains on near-ties and stops candidate identity from silently crossing players',()=>{
    const {manifest,batch}=fixture([[0.2,0.32],[0.255,0.265],[],[],[]]);
    const r=associateOfflinePlayerCandidates(manifest,batch);
    assert.equal(r.trackSegments.length,4);
    assert.ok(r.ambiguousAssociationCount>=2);
    assert.equal(r.motion,'UNKNOWN');
  });
  it('rejects substituted frame SHA and run lineage even if boxes look physically plausible',()=>{
    const {manifest,batch}=fixture([[0.1],[0.1],[0.1],[0.1],[0.1]]);
    assert.throws(()=>associateOfflinePlayerCandidates(manifest,{...batch,analysisRunId:'OTHER'}),
      /ASSOCIATION_REQUIRES_COMPLETE_VERIFIED_LINEAGE/);
    assert.throws(()=>associateOfflinePlayerCandidates(manifest,{...batch,frames:[
      {...batch.frames[0],frameSha256:'aa'.repeat(32)},...batch.frames.slice(1)
    ]}),/ASSOCIATION_REQUIRES_COMPLETE_VERIFIED_LINEAGE/);
  });
  it('rejects incomplete detection submissions, not mistaking no boxes for no motion',()=>{
    const {manifest,batch}=fixture([[],[],[],[],[]]);
    const r=associateOfflinePlayerCandidates(manifest,batch);
    assert.equal(r.trackSegments.length,0);
    assert.equal(r.motion,'UNKNOWN');
    assert.throws(()=>associateOfflinePlayerCandidates(manifest,{...batch,frames:batch.frames.slice(0,3)}),
      /ASSOCIATION_REQUIRES_COMPLETE_VERIFIED_LINEAGE/);
  });
  it('is deterministic when frames are supplied out of order',()=>{
    const {manifest,batch}=fixture([[0.2],[0.21],[0.22],[0.23],[0.24]]);
    const r1=associateOfflinePlayerCandidates(manifest,batch);
    const r2=associateOfflinePlayerCandidates(manifest,{...batch,frames:[...batch.frames].reverse()});
    assert.deepEqual(r1.trackSegments,r2.trackSegments);
  });
});
