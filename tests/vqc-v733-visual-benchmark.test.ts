import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {computeDensePreSnapSpecs,DENSE_FRAME_FORMAT_VERSION} from '../server/analytics/densePreSnapFrames';
import {DETECTION_CONTRACT_VERSION} from '../server/analytics/playerDetections';
import {
  evaluateDevelopmentVisualBenchmark,CoachDevelopmentGoldSchema,
  intersectionOverUnion,matchBoxes,VISUAL_BENCHMARK_VERSION
} from '../server/analytics/visualBenchmark';
const sha='ad'.repeat(32);
const box=(x:number,y=0.3,width=0.08,height=0.25)=>({x,y,width,height});
function fixture(goldXs:number[][],predictionXs:number[][],options:{identity?:boolean}={}){
  const spec=computeDensePreSnapSpecs({clipStartSeconds:0,snapMomentSeconds:2,clipEndSeconds:2.5,
    sourceDurationSeconds:3,sourceFps:30,requestedFps:10,windowSeconds:0.5});
  const frames=spec.map(s=>({...s,file:'pre_'+String(s.index).padStart(3,'0')+'.jpg',
    sha256:sha,timestampSemantics:'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS' as const}));
  const manifest={version:DENSE_FRAME_FORMAT_VERSION,purpose:'OFFLINE_REVIEW_ONLY' as const,
    automaticMotionApproval:false as const,snapId:'SYNTHETIC-DEV',
    evidenceVersion:3,analysisRunId:'RUN-LOCAL-TEST',snapMomentSeconds:2,
    clipStartSeconds:0,clipEndSeconds:2.5,sourceVideoFile:'video.mp4',
    sourceVideoSha256:sha,sourceFrameRate:30,sampledFps:10,windowSeconds:0.5,
    frameCount:frames.length,frames};
  const gold={version:'VQC-7.3.3-COACH-GOLD-01' as const,
    datasetSplit:'DEVELOPMENT' as const,provenance:'HUMAN_COACH_ANNOTATION' as const,
    snapId:manifest.snapId,evidenceVersion:manifest.evidenceVersion,
    analysisRunId:manifest.analysisRunId,sourceVideoSha256:sha,reviewerId:'coach-synthetic',
    frames:frames.map((f,i)=>({frameIndex:f.index,frameSha256:f.sha256,
      timestampSeconds:f.timestampSeconds,reviewStatus:'COACH_REVIEWED' as const,
      cameraState:'STATIC' as const,
      boxes:(goldXs[i]??[]).map((x,j)=>({annotationId:'anno-'+i+'-'+j,
        athleteId:options.identity?'ATH-'+j:null,
        identityConfidence:(options.identity?'COACH_CONFIRMED':'UNKNOWN') as 'COACH_CONFIRMED'|'UNKNOWN',
        visibility:'CLEAR' as const,box:box(x)}))}))};
  const predicted={version:DETECTION_CONTRACT_VERSION,source:'EXTERNAL_OFFLINE_DETECTOR' as const,
    snapId:manifest.snapId,evidenceVersion:manifest.evidenceVersion,
    analysisRunId:manifest.analysisRunId,detectorId:'SYNTHETIC-DETECTOR',
    detectorVersion:'test-0',frames:frames.map((f,i)=>({
      frameIndex:f.index,frameSha256:f.sha256,timestampSeconds:f.timestampSeconds,
      candidates:(predictionXs[i]??[]).map((x,j)=>({detectionId:'D'+i+'-'+j,
        className:'PERSON_CANDIDATE' as const,modelScore:0.8,box:box(x)}))
    }))};
  return {manifest,gold,predicted};
}
describe('VQC 7.3.3 — blinded human-development visual benchmark',()=>{
  it('measures exact TP FP FN, precision recall F1 and visibility misses over all reviewed frames',()=>{
    const rowsG=[[0.1,0.7],[0.11,0.7],[0.12,0.7],[0.13,0.7],[0.14,0.7]];
    const rowsP=[[0.1,0.7],[0.11,0.7],[0.12,0.45],[0.13,0.7],[0.14,0.7]];
    const {manifest,gold,predicted}=fixture(rowsG,rowsP,{identity:true});
    const r=evaluateDevelopmentVisualBenchmark(manifest,gold,predicted);
    assert.equal(r.version,VISUAL_BENCHMARK_VERSION);
    assert.equal(r.evaluatedFrames,5);
    assert.deepEqual([r.truePositive,r.falsePositive,r.falseNegative],[9,1,1]);
    assert.equal(r.precision,0.9);assert.equal(r.recall,0.9);assert.equal(r.f1,0.9);
    assert.equal(r.frames[2].visibilityMisses.CLEAR,1);
    assert.equal(r.frames[2].cameraState,'STATIC');
    assert.equal(r.identity.goldConsecutiveOpportunities,8);
    assert.equal(r.identity.unmatchedOpportunities,2);
    assert.equal(r.identity.switches,0);
    assert.equal(r.footballMotion,'NOT_EVALUATED');
    assert.equal(r.automaticMotionApproval,false);
    assert.equal(r.canUseInTacticalAnalysis,false);
  });
  it('reports a track-ID switch only across consecutive confirmed and matched identity frames',()=>{
    const xs=[[0.1],[0.15],[0.23],[0.26],[0.29]];
    const {manifest,gold,predicted}=fixture(xs,xs,{identity:true});
    const r=evaluateDevelopmentVisualBenchmark(manifest,gold,predicted);
    assert.equal(r.truePositive,5);
    assert.equal(r.identity.goldConsecutiveOpportunities,4);
    assert.equal(r.identity.comparablePairs,4);
    assert.equal(r.identity.switches,1);
    assert.equal(r.identity.switchRate,0.25);
  });
  it('reports F1=0 when all labeled people were missed and false boxes were produced',()=>{
    const {manifest,gold,predicted}=fixture(
      [[0.1],[0.1],[0.1],[0.1],[0.1]],
      [[0.65],[0.65],[0.65],[0.65],[0.65]]
    );
    const r=evaluateDevelopmentVisualBenchmark(manifest,gold,predicted);
    assert.equal(r.truePositive,0);
    assert.equal(r.falsePositive,5);
    assert.equal(r.falseNegative,5);
    assert.equal(r.precision,0);
    assert.equal(r.recall,0);
    assert.equal(r.f1,0);
  });
  it('does not report an ID-switch rate without coach-confirmed repeated identity',()=>{
    const xs=[[0.1],[0.15],[0.23],[0.26],[0.29]];
    const {manifest,gold,predicted}=fixture(xs,xs);
    const r=evaluateDevelopmentVisualBenchmark(manifest,gold,predicted);
    assert.equal(r.identity.goldConsecutiveOpportunities,0);
    assert.equal(r.identity.switchRate,null);
  });
  it('distinguishes a confirmed empty frame from unreviewed/missing annotations',()=>{
    const {manifest,gold,predicted}=fixture([[],[],[],[],[]],[[],[],[],[],[]]);
    const r=evaluateDevelopmentVisualBenchmark(manifest,gold,predicted);
    assert.equal(r.precision,null);assert.equal(r.recall,null);
    assert.equal(r.f1,null);assert.equal(r.frames[0].goldCount,0);
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...gold,frames:gold.frames.slice(1)}).success,true);
    assert.throws(()=>evaluateDevelopmentVisualBenchmark(manifest,{...gold,frames:gold.frames.slice(1)},predicted),
      /BENCHMARK_GOLD_COVERAGE_INCOMPLETE/);
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...gold,frames:[
      {...gold.frames[0],reviewStatus:'PENDING'},...gold.frames.slice(1)
    ]}).success,false);
  });
  it('rejects reserved HOLDOUT and substituted JPEG/source hash or run identity',()=>{
    const {manifest,gold,predicted}=fixture([[0.1],[0.1],[0.1],[0.1],[0.1]],[[0.1],[0.1],[0.1],[0.1],[0.1]]);
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...gold,datasetSplit:'HOLDOUT'}).success,false);
    assert.throws(()=>evaluateDevelopmentVisualBenchmark(manifest,{...gold,analysisRunId:'OTHER'},predicted),
      /BENCHMARK_GOLD_LINEAGE_MISMATCH/);
    assert.throws(()=>evaluateDevelopmentVisualBenchmark(manifest,{...gold,sourceVideoSha256:'ab'.repeat(32)},predicted),
      /BENCHMARK_GOLD_LINEAGE_MISMATCH/);
    assert.throws(()=>evaluateDevelopmentVisualBenchmark(manifest,{...gold,frames:[
      {...gold.frames[0],frameSha256:'cd'.repeat(32)},...gold.frames.slice(1)
    ]},predicted),/BENCHMARK_GOLD_FRAME_MISMATCH/);
  });
  it('rejects forged duplicate athlete identities and duplicate frame index',()=>{
    const {manifest,gold,predicted}=fixture([[0.1,0.7],[],[],[],[]],[[],[],[],[],[]],{identity:true});
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...gold,frames:[
      {...gold.frames[0],boxes:[gold.frames[0].boxes[0],{...gold.frames[0].boxes[1],athleteId:'ATH-0'}]},
      ...gold.frames.slice(1)
    ]}).success,false);
    assert.throws(()=>evaluateDevelopmentVisualBenchmark(manifest,{...gold,frames:[
      gold.frames[0],gold.frames[0],...gold.frames.slice(2)
    ]},predicted),/BENCHMARK_DUPLICATE_GOLD_FRAME/);
  });
  it('counts individually verified copied gold boxes without inferring football motion',()=>{
    const {manifest,gold,predicted}=fixture([[0.1],[0.1],[0.1],[0.1],[0.1]],[[0.1],[0.1],[0.1],[0.1],[0.1]]);
    const boxes=gold.frames[1].boxes.map(b=>({...b,annotationMethod:'COPIED_VERIFIED' as const,copiedFromFrameIndex:0}));
    const copiedGold={...gold,frames:[gold.frames[0],{...gold.frames[1],boxes},...gold.frames.slice(2)]};
    const score=evaluateDevelopmentVisualBenchmark(manifest,copiedGold,predicted);
    assert.deepEqual(score.annotationProvenance,{manuallyDrawn:4,copiedAndIndividuallyVerified:1});
    assert.equal(score.precision,1);
    assert.equal(score.footballMotion,'NOT_EVALUATED');
    assert.equal(score.automaticMotionApproval,false);
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...copiedGold,frames:[
      copiedGold.frames[0],{...copiedGold.frames[1],boxes:[{...boxes[0],annotationMethod:'COPIED_PENDING_REVIEW'}]},
      ...copiedGold.frames.slice(2)
    ]}).success,false);
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...copiedGold,frames:[
      copiedGold.frames[0],{...copiedGold.frames[1],boxes:[{...boxes[0],copiedFromFrameIndex:1}]},
      ...copiedGold.frames.slice(2)
    ]}).success,false);
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...copiedGold,frames:[
      {...copiedGold.frames[0],cameraState:'PAN'},
      copiedGold.frames[1],...copiedGold.frames.slice(2)
    ]}).success,false);
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...copiedGold,frames:[
      copiedGold.frames[0],
      {...copiedGold.frames[1],cameraState:'ZOOM'},
      ...copiedGold.frames.slice(2)
    ]}).success,false);
    assert.equal(CoachDevelopmentGoldSchema.safeParse({...copiedGold,frames:[
      copiedGold.frames[0],{...copiedGold.frames[1],boxes:[{...boxes[0],copiedFromFrameIndex:undefined}]},
      ...copiedGold.frames.slice(2)
    ]}).success,false);
  });
  it('never counts boxes below IoU 0.5 as correct player detections',()=>{
    const g=box(0.1),p=box(0.14);
    assert.ok(Math.abs(intersectionOverUnion(g,p)-1/3)<1e-10);
    assert.equal(matchBoxes([g],[p]).length,0);
    assert.equal(matchBoxes([g],[g]).length,1);
    assert.equal(matchBoxes([g],[g,g]).length,1);
  });
  it('refuses incomplete detector submissions even with all gold labels reviewed',()=>{
    const {manifest,gold,predicted}=fixture([[0.1],[],[],[],[]],[[0.1],[],[],[],[]]);
    assert.throws(()=>evaluateDevelopmentVisualBenchmark(manifest,gold,{
      ...predicted,frames:predicted.frames.slice(1)
    }),/BENCHMARK_DETECTIONS_UNVERIFIED/);
  });
});
