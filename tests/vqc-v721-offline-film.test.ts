import { it, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { prepareFilm } from '../scripts/prepare-offline-film';
import { evaluate } from '../scripts/evaluate-curriculum-benchmark';
const ffmpegPresent = (() => { try { execFileSync('ffmpeg',['-version'],{stdio:'ignore'});return true; } catch { return false; } })();
describe('VQC 7.2.1 external movie path and benchmark contract',()=>{
  it('extracts frames at snap and end-boundaries without upload', { skip: !ffmpegPresent },()=>{
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vqc-film-'));
    try {
      const video=path.join(dir,'test.mp4');
      execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=green:s=320x240:r=10:d=4','-c:v','mpeg4',video]);
      const manifest=JSON.parse(fs.readFileSync(prepareFilm(video,path.join(dir,'frames'),[1.5,3.5]),'utf8'));
      assert.equal(manifest.snaps.length,2);
      assert.ok(manifest.snaps[0].frames.length>=10);
      assert.ok(manifest.snaps[1].frames.length>=7);
      for (const snap of manifest.snaps) for(const f of snap.frames) {
        const image=path.join(dir,'frames',f.image);
        assert.ok(fs.statSync(image).size>0);
        assert.equal(crypto.createHash('sha256').update(fs.readFileSync(image)).digest('hex'),f.sha256);
      }
      assert.equal(manifest.classificationStatus,'NOT_ANALYZED');
      assert.ok(manifest.snaps[1].frames.some((f:any)=>f.clamped));
    } finally { fs.rmSync(dir,{recursive:true,force:true}); }
  });
  it('reports coverage/abstention and field-level correctness against HUMAN labels',()=>{
    const gold=new Map([['1',{formationFamily:'TRIPS'}],['2',{formationFamily:'DOUBLES'}]]);
    const pred=new Map([['1',{formationFamily:'TRIPS'}],['2',{formationFamily:'UNKNOWN'}]]);
    const result=evaluate(gold,pred,['formationFamily']) as any;
    assert.equal(result.formationFamily.eligible,2);
    assert.equal(result.formationFamily.correctOverGold,0.5);
    assert.equal(result.formationFamily.abstained,1);
  });
});
