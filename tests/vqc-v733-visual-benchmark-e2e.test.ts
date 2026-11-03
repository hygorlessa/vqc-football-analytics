import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {extractDensePreSnapLocally} from '../scripts/extract-dense-pre-snap';
import {buildLocalVisualBenchmark} from '../scripts/benchmark-visual-offline';
import {DETECTION_CONTRACT_VERSION} from '../server/analytics/playerDetections';

describe('VQC 7.3.3 real JPEG offline benchmark artifact integrity',()=>{
  it('measures all human-reviewed empty frames, preserves source hashes and detects tampered JPEG',async()=>{
    const root=mkdtempSync(path.join(tmpdir(),'vqc-coach-e2e-'));
    try{
      const source=path.join(root,'dev-source.mp4');
      execFileSync(process.env.FFMPEG_PATH||'ffmpeg',[
        '-v','error','-y','-f','lavfi','-i','testsrc=size=160x90:rate=15',
        '-t','4','-c:v','mpeg4','-q:v','4',source
      ],{timeout:20000});
      const target=path.join(root,'frames');
      const m=await extractDensePreSnapLocally({
        sourceVideoPath:source,outputDirectory:target,snapId:'SYNTHETIC-DEV',
        analysisRunId:'RUN-DEV-OFFLINE',evidenceVersion:1,
        snapMomentSeconds:3,clipStartSeconds:0,clipEndSeconds:3.5,
        requestedFps:5,windowSeconds:0.6
      });
      const gold={version:'VQC-7.3.3-COACH-GOLD-01',datasetSplit:'DEVELOPMENT',
        provenance:'HUMAN_COACH_ANNOTATION',snapId:m.snapId,
        evidenceVersion:m.evidenceVersion,analysisRunId:m.analysisRunId,
        sourceVideoSha256:m.sourceVideoSha256,reviewerId:'staff-synthetic-review',
        frames:m.frames.map(f=>({frameIndex:f.index,frameSha256:f.sha256,
          timestampSeconds:f.timestampSeconds,reviewStatus:'COACH_REVIEWED',
          cameraState:'UNKNOWN',boxes:[]}))};
      const predicted={version:DETECTION_CONTRACT_VERSION,source:'EXTERNAL_OFFLINE_DETECTOR',
        snapId:m.snapId,evidenceVersion:m.evidenceVersion,
        analysisRunId:m.analysisRunId,detectorId:'SYNTHETIC-NO-DETECTION',
        detectorVersion:'local-fixture-1',
        frames:m.frames.map(f=>({frameIndex:f.index,frameSha256:f.sha256,
          timestampSeconds:f.timestampSeconds,candidates:[]}))};
      const manifestPath=path.join(target,'dense-manifest.json');
      const goldPath=path.join(root,'coach-gold.json');
      const predPath=path.join(root,'detections.json');
      writeFileSync(goldPath,JSON.stringify(gold));
      writeFileSync(predPath,JSON.stringify(predicted));
      const report=await buildLocalVisualBenchmark(manifestPath,goldPath,predPath);
      assert.equal(report.evaluatedFrames,3);
      assert.equal(report.annotatedObjects,0);
      assert.equal(report.precision,null);
      assert.equal(report.recall,null);
      assert.equal(report.footballMotion,'NOT_EVALUATED');
      assert.equal(report.split,'DEVELOPMENT');
      assert.equal(report.sourceHashes.coachGold,
        createHash('sha256').update(readFileSync(goldPath)).digest('hex'));
      assert.equal(report.canUseInTacticalAnalysis,false);
      appendFileSync(path.join(target,m.frames[0].file),Buffer.from([0,1,2]));
      await assert.rejects(buildLocalVisualBenchmark(manifestPath,goldPath,predPath),
        /JPEG_INTEGRITY_MISMATCH/);
    }finally{rmSync(root,{recursive:true,force:true});}
  });
});
