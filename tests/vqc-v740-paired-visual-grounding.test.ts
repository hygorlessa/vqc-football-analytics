import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {computeDensePreSnapSpecs,DENSE_FRAME_FORMAT_VERSION}
  from '../server/analytics/densePreSnapFrames';
import {DETECTION_CONTRACT_VERSION} from '../server/analytics/playerDetections';
import {comparePairedDevelopmentDetectors,PAIRED_VISUAL_CONTRACT}
  from '../server/analytics/pairedVisualGroundingP740';

const sha='ac'.repeat(32);
const box=(x:number,w=0.02,h=0.05)=>({x,y:0.2,width:w,height:h});
function fixture(){
  const frameSpecs=computeDensePreSnapSpecs({
    clipStartSeconds:0,snapMomentSeconds:2,clipEndSeconds:2.5,
    sourceDurationSeconds:3,sourceFps:30,requestedFps:10,windowSeconds:0.5
  });
  const frames=frameSpecs.map(s=>({...s,file:'pre_'+String(s.index).padStart(3,'0')+'.jpg',
    sha256:sha,timestampSemantics:'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS' as const}));
  const manifest={version:DENSE_FRAME_FORMAT_VERSION,purpose:'OFFLINE_REVIEW_ONLY' as const,
    automaticMotionApproval:false as const,snapId:'SYNTHETIC-PAIR',evidenceVersion:2,
    analysisRunId:'SYNTHETIC-RUN',snapMomentSeconds:2,clipStartSeconds:0,clipEndSeconds:2.5,
    sourceVideoFile:'synthetic.mp4',sourceVideoSha256:sha,sourceFrameRate:30,
    sampledFps:10,windowSeconds:0.5,frameCount:5,frames};
  const mk=(i:number,j:number,b:ReturnType<typeof box>,
    visibility:'CLEAR'|'PARTIAL'|'HEAVILY_OCCLUDED'='CLEAR')=>({
      annotationId:'G'+i+'-'+j,athleteId:null,identityConfidence:'UNKNOWN' as const,
      visibility,box:b
    });
  const A=box(0.1),B=box(0.5,0.05,0.1),C=box(0.7,0.1,0.15);
  const gt=[
    [mk(0,0,A),mk(0,1,B,'PARTIAL')],
    [mk(1,0,A),mk(1,1,C,'HEAVILY_OCCLUDED')],
    [],
    [{...mk(3,0,A),annotationMethod:'COPIED_VERIFIED' as const,copiedFromFrameIndex:0}],
    [mk(4,0,C,'PARTIAL')]
  ];
  const gold={version:'VQC-7.3.3-COACH-GOLD-01' as const,datasetSplit:'DEVELOPMENT' as const,
    provenance:'HUMAN_COACH_ANNOTATION' as const,snapId:manifest.snapId,
    evidenceVersion:manifest.evidenceVersion,analysisRunId:manifest.analysisRunId,
    sourceVideoSha256:sha,reviewerId:'synthetic-coach',
    frames:frames.map((f,i)=>({frameIndex:i,frameSha256:f.sha256,
      timestampSeconds:f.timestampSeconds,reviewStatus:'COACH_REVIEWED' as const,
      cameraState:i===4?'PAN' as const:'STATIC' as const,boxes:gt[i]}))};
  const candidate=(i:number,j:number,b:ReturnType<typeof box>)=>({
    detectionId:'D'+i+'-'+j,className:'PERSON_CANDIDATE' as const,modelScore:0.75,box:b
  });
  function predicted(id:string,items:ReturnType<typeof candidate>[][]){
    return {version:DETECTION_CONTRACT_VERSION,source:'EXTERNAL_OFFLINE_DETECTOR' as const,
      snapId:manifest.snapId,evidenceVersion:manifest.evidenceVersion,
      analysisRunId:manifest.analysisRunId,detectorId:id,detectorVersion:'test-fixture-1',
      frames:frames.map((f,i)=>({frameIndex:i,frameSha256:f.sha256,
        timestampSeconds:f.timestampSeconds,candidates:items[i]}))};
  }
  const baseline=predicted('BASELINE',[
    [candidate(0,0,A)],[candidate(1,0,A),candidate(1,1,C)],
    [candidate(2,0,box(0.85))],[],[]
  ]);
  const challenger=predicted('CHALLENGER',[
    [candidate(0,0,B)],[candidate(1,0,A),candidate(1,1,box(0.85))],
    [],[candidate(3,0,A)],[]
  ]);
  return {manifest,gold,baseline,challenger};
}
const run=()=>{const f=fixture();return comparePairedDevelopmentDetectors(
  f.manifest,f.gold,f.baseline,f.challenger);};

describe('VQC 7.4.0 paired visual grounding against reviewed DEVELOPMENT only',()=>{
  it('compares identical reviewed opportunities and never picks a model for tactical analysis',()=>{
    const r=run();
    assert.equal(r.contract,PAIRED_VISUAL_CONTRACT);
    assert.equal(r.split,'DEVELOPMENT');
    assert.equal(r.total.opportunities,6);
    assert.deepEqual([r.total.bothDetected,r.total.baselineOnly,
      r.total.challengerOnly,r.total.neitherDetected],[1,2,2,1]);
    assert.equal(r.total.baselineRecall,0.5);
    assert.equal(r.total.challengerRecall,0.5);
    assert.equal(r.total.recallDeltaPercentagePoints,0);
    assert.deepEqual(
      [r.baseline.totals.tp,r.baseline.totals.fp,r.baseline.totals.fn],
      [3,1,3]);
    assert.deepEqual(
      [r.challenger.totals.tp,r.challenger.totals.fp,r.challenger.totals.fn],
      [3,1,3]);
    assert.equal(r.canSelectModelAutomatically,false);
    assert.equal(r.canUseInTraining,false);
    assert.equal(r.canUseInTacticalAnalysis,false);
    assert.equal(r.automaticMotionApproval,false);
    assert.equal(r.frames.length,5);
    assert.equal(r.frames[2].annotated,0);
    assert.equal(r.frames[2].baseline.fp,1);
  });
  it('reveals how occlusion, relative player size and camera movement affect paired recall',()=>{
    const r=run();
    assert.deepEqual([r.visibility.PARTIAL.opportunities,r.visibility.PARTIAL.challengerRecall],[2,0.5]);
    assert.deepEqual([r.visibility.HEAVILY_OCCLUDED.opportunities,
      r.visibility.HEAVILY_OCCLUDED.baselineRecall,
      r.visibility.HEAVILY_OCCLUDED.challengerRecall],[1,1,0]);
    assert.equal(r.normalizedBoxArea.AREA_LT_0_002.opportunities,3);
    assert.equal(r.normalizedBoxArea.AREA_0_002_TO_LT_0_01.opportunities,1);
    assert.equal(r.normalizedBoxArea.AREA_GTE_0_01.opportunities,2);
    assert.equal(r.cameraState.PAN.neitherDetected,1);
    assert.equal(r.cameraState.STATIC.opportunities,5);
    assert.equal(r.annotationMethod.COPIED_VERIFIED.opportunities,1);
    assert.equal(r.annotationMethod.MANUAL.opportunities,5);
    assert.equal(r.visibility.CLEAR.challengerOnly,1);
  });
  it('rejects forged lineage, missing frames, HOLDOUT and identical configuration',()=>{
    const f=fixture();
    assert.throws(()=>comparePairedDevelopmentDetectors(
      f.manifest,{...f.gold,datasetSplit:'HOLDOUT'},f.baseline,f.challenger));
    assert.throws(()=>comparePairedDevelopmentDetectors(
      f.manifest,f.gold,{...f.baseline,frames:f.baseline.frames.slice(1)},f.challenger),
      /BENCHMARK_DETECTIONS_UNVERIFIED/);
    assert.throws(()=>comparePairedDevelopmentDetectors(
      f.manifest,f.gold,f.baseline,{...f.challenger,analysisRunId:'MISMATCH'}),
      /BENCHMARK_DETECTIONS_UNVERIFIED/);
    assert.throws(()=>comparePairedDevelopmentDetectors(
      f.manifest,f.gold,f.baseline,{...f.challenger,
        frames:[{...f.challenger.frames[0],frameSha256:'df'.repeat(32)},...f.challenger.frames.slice(1)]}),
      /BENCHMARK_DETECTIONS_UNVERIFIED/);
    assert.throws(()=>comparePairedDevelopmentDetectors(
      f.manifest,f.gold,f.baseline,{...f.challenger,detectorId:'BASELINE'}),
      /PAIRED_IDENTICAL_DETECTOR_VERSION/);
    assert.throws(()=>comparePairedDevelopmentDetectors(
      f.manifest,f.gold,f.baseline,{...f.challenger,
        frames:[{...f.challenger.frames[0],candidates:[
          f.challenger.frames[0].candidates[0],f.challenger.frames[0].candidates[0]
        ]},...f.challenger.frames.slice(1)]}),
      /BENCHMARK_DETECTIONS_UNVERIFIED/);
  });
  it('keeps undefined denominators null when reviewed video has no people',()=>{
    const f=fixture();
    const emptyGold={...f.gold,frames:f.gold.frames.map(g=>({...g,boxes:[]}))};
    const emptyA={...f.baseline,frames:f.baseline.frames.map(g=>({...g,candidates:[]}))};
    const emptyB={...f.challenger,frames:f.challenger.frames.map(g=>({...g,candidates:[]}))};
    const r=comparePairedDevelopmentDetectors(f.manifest,emptyGold,emptyA,emptyB);
    assert.equal(r.total.opportunities,0);
    assert.equal(r.total.baselineRecall,null);
    assert.equal(r.total.challengerRecall,null);
    assert.equal(r.total.recallDeltaPercentagePoints,null);
    assert.equal(r.baseline.totals.precision,null);
    assert.equal(r.challenger.totals.recall,null);
    assert.equal(r.normalizedBoxArea.AREA_LT_0_002.baselineRecall,null);
  });
});
