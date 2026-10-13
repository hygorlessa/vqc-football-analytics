import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {evaluateLocalTrackingManifest} from '../scripts/verify-temporal-tracking';

describe('VQC 7.3.2 actual JPEG offline ingestion and provenance (no remote services)',()=>{
  it('decodes real FFmpeg JPEG frames and emits a quarantined, versioned review record',async()=>{
    const dir=mkdtempSync(path.join(tmpdir(),'vqc-pixel-test-'));
    try{
      const width=160,height=90;
      const raw=Buffer.alloc(width*height);
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){
        let v=Math.imul(x+151,374761393)^Math.imul(y+83,668265263);
        v=Math.imul(v^(v>>>13),1274126177);
        raw[y*width+x]=(v^(v>>>16))&255;
      }
      const pgm=path.join(dir,'image.pgm');
      writeFileSync(pgm,Buffer.concat([Buffer.from(`P5\n${width} ${height}\n255\n`),raw]));
      const frames=[];
      for(let i=0;i<3;i++){
        const jpeg=path.join(dir,`pre${i}.jpg`);
        execFileSync(process.env.FFMPEG_PATH||'ffmpeg',['-v','error','-y','-i',pgm,'-frames:v','1','-q:v','2',jpeg]);
        frames.push({index:i,timestampSeconds:7.17+i*0.75,phase:'PRE-SNAP',file:`pre${i}.jpg`});
      }
      const manifest={snapId:'SYNTHETIC',evidenceVersion:3,analysisRunId:'RUN-LOCAL-TEST',
        snapMomentSeconds:9.17,seed:{x:0.35,y:0.5,source:'COACH_SELECTED'},frames};
      const file=path.join(dir,'manifest.json');
      writeFileSync(file,JSON.stringify(manifest));
      const result=await evaluateLocalTrackingManifest(file);
      assert.equal(result.recordKind,'OFFLINE_REVIEW_ONLY');
      assert.equal(result.automaticApproval,false);
      assert.equal(result.evidenceVersion,3);
      assert.equal(result.analysisRunId,'RUN-LOCAL-TEST');
      assert.equal(result.assessment.identityStatus,'UNVERIFIED');
      assert.equal(result.assessment.mayPromoteToMotion,false);
      assert.equal(result.originalJpegHashes.length,3);
      assert.ok(result.originalJpegHashes.every(x=>x.sha256.length===64));
      assert.ok(['NO_DISPLACEMENT_DETECTED','INCONCLUSIVE'].includes(result.assessment.status));
    }finally{rmSync(dir,{recursive:true,force:true});}
  });
  it('forbids path traversal and arbitrary non-JPEG frame extensions',async()=>{
    const dir=mkdtempSync(path.join(tmpdir(),'vqc-pixel-path-'));
    try{
      const manifest={snapId:'SYNTHETIC',evidenceVersion:1,analysisRunId:'RUN-PATH',
        snapMomentSeconds:9.17,seed:{x:0.35,y:0.5,source:'AI_PROVISIONAL'},
        frames:[0,1,2].map(i=>({index:i,timestampSeconds:7.17+i*0.75,
          phase:'PRE-SNAP',file:'../private.jpg'}))};
      const file=path.join(dir,'manifest.json');
      writeFileSync(file,JSON.stringify(manifest));
      await assert.rejects(evaluateLocalTrackingManifest(file),/JPEG basenames/);
      manifest.frames[0].file='evidence.png';
      writeFileSync(file,JSON.stringify(manifest));
      await assert.rejects(evaluateLocalTrackingManifest(file),/JPEG basenames/);
    }finally{rmSync(dir,{recursive:true,force:true});}
  });
});
