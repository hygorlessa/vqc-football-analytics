import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,rmSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {extractDensePreSnapLocally} from '../scripts/extract-dense-pre-snap';
import {reviewLocalDetectionFiles} from '../scripts/review-dense-detections';
import {DensePreSnapManifestSchema} from '../server/analytics/densePreSnapFrames';
import {DETECTION_CONTRACT_VERSION} from '../server/analytics/playerDetections';

describe('VQC 7.3.2 dense extraction integration — locally encoded real video only',()=>{
  it('creates JPEGs from a video, binds hashes to the run and rejects later tampering',async()=>{
    const work=mkdtempSync(path.join(tmpdir(),'vqc-dense-'));
    try{
      const source=path.join(work,'synthetic.mp4');
      execFileSync(process.env.FFMPEG_PATH||'ffmpeg',[
        '-v','error','-y','-f','lavfi','-i','testsrc=size=160x90:rate=15',
        '-t','4','-c:v','mpeg4','-q:v','4',source
      ],{timeout:20000});
      const output=path.join(work,'frames');
      const options={sourceVideoPath:source,outputDirectory:output,snapId:'SYNTHETIC-SNAP',
        analysisRunId:'RUN-OFFLINE-001',evidenceVersion:2,
        snapMomentSeconds:3,clipStartSeconds:0.2,clipEndSeconds:3.7,
        requestedFps:5,windowSeconds:0.6};
      const manifest=await extractDensePreSnapLocally(options);
      assert.equal(manifest.frameCount,3);
      assert.ok(DensePreSnapManifestSchema.safeParse(manifest).success);
      assert.equal(manifest.automaticMotionApproval,false);
      assert.deepEqual(manifest.frames.map(f=>f.timestampSeconds),[2.4,2.6,2.8]);
      assert.equal(manifest.sourceVideoFile,'synthetic.mp4');
      assert.equal(manifest.sourceVideoSha256,
        createHash('sha256').update(readFileSync(source)).digest('hex'));
      for(const f of manifest.frames){
        const image=readFileSync(path.join(output,f.file));
        assert.ok(image.length>50);
        assert.equal(f.sha256,createHash('sha256').update(image).digest('hex'));
        assert.equal(f.timestampSemantics,'FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS');
      }
      assert.deepEqual(
        JSON.parse(readFileSync(path.join(output,'dense-manifest.json'),'utf8')),manifest
      );
      const detectionPath=path.join(work,'detector.json');
      const detections={
        version:DETECTION_CONTRACT_VERSION,source:'EXTERNAL_OFFLINE_DETECTOR',
        snapId:manifest.snapId,evidenceVersion:manifest.evidenceVersion,
        analysisRunId:manifest.analysisRunId,detectorId:'MOCK-NO-INFERENCE',
        detectorVersion:'0',
        frames:manifest.frames.map(f=>({
          frameIndex:f.index,frameSha256:f.sha256,timestampSeconds:f.timestampSeconds,
          candidates:[]
        }))
      };
      writeFileSync(detectionPath,JSON.stringify(detections));
      const review=await reviewLocalDetectionFiles(path.join(output,'dense-manifest.json'),detectionPath);
      assert.equal(review.status,'READY_FOR_HUMAN_REVIEW');
      assert.equal(review.candidateCount,0);
      assert.equal(review.canUseInTacticalAnalysis,false);
      assert.equal(review.automaticMotionApproval,false);
      appendFileSync(path.join(output,manifest.frames[1].file),Buffer.from([1,2,3]));
      await assert.rejects(
        reviewLocalDetectionFiles(path.join(output,'dense-manifest.json'),detectionPath),
        /JPEG_INTEGRITY_MISMATCH/
      );
      await assert.rejects(extractDensePreSnapLocally(options),/EEXIST/);
    }finally{rmSync(work,{recursive:true,force:true});}
  });
  it('never creates output if a snap lacks sufficient pre-snap coverage',async()=>{
    const work=mkdtempSync(path.join(tmpdir(),'vqc-dense-short-'));
    try{
      const source=path.join(work,'short.mp4');
      execFileSync(process.env.FFMPEG_PATH||'ffmpeg',[
        '-v','error','-y','-f','lavfi','-i','testsrc=size=160x90:rate=15',
        '-t','2','-c:v','mpeg4','-q:v','4',source
      ],{timeout:20000});
      const output=path.join(work,'frames');
      await assert.rejects(extractDensePreSnapLocally({
        sourceVideoPath:source,outputDirectory:output,snapId:'SHORT',
        analysisRunId:'RUN-SHORT',evidenceVersion:1,
        snapMomentSeconds:0.25,clipStartSeconds:0.12,clipEndSeconds:1.5,
        requestedFps:10
      }),/INSUFFICIENT_PRESNAP_COVERAGE/);
      assert.equal(existsSync(output),false);
    }finally{rmSync(work,{recursive:true,force:true});}
  });
});
