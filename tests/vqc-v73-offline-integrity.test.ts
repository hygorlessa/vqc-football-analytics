import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { checkManifest } = require('../scripts/validate-offline-film.cjs') as {
  checkManifest(file: string): { verified:boolean; errors:string[]; snaps: Array<{ status:string }> };
};
function fixture() {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'vqc73-offline-'));
  const snap=1.5;
  const rows=[['PRE_SNAP',1],['SNAP',1.5],['FIRST_STEP',1.75]] as const;
  const frames=rows.map(([phase,t],i)=>{
    const image=`img-${i}.jpg`;const contents=Buffer.from(`not a real photo ${i}`);
    fs.writeFileSync(path.join(root,image),contents);
    return { image, phase, timestampSeconds:t, actualOffsetFromSnapSeconds:t-snap,
      sha256:crypto.createHash('sha256').update(contents).digest('hex') };
  });
  const manifest={sourceName:'synthetic-only.mp4',snaps:[{snapIndex:1,snapMomentSeconds:snap,frames}]};
  const file=path.join(root,'evidence-manifest.json');fs.writeFileSync(file,JSON.stringify(manifest));
  return {root,file,manifest};
}
describe('VQC v7.3 offline evidence validation',()=>{
  it('verifies intact timestamps and hashes without claiming video understanding',()=>{
    const x=fixture();try {const report=checkManifest(x.file);assert.equal(report.verified,true);
      assert.equal(report.snaps[0].status,'EVIDENCE_VALID');}finally{fs.rmSync(x.root,{recursive:true,force:true});}
  });
  it('detects tampering in an extracted frame',()=>{
    const x=fixture();try {fs.writeFileSync(path.join(x.root,'img-1.jpg'),'tampered');
      const report=checkManifest(x.file);assert.equal(report.verified,false);
      assert.ok(report.errors.some(e=>e.includes('Hash mismatch')));}finally{fs.rmSync(x.root,{recursive:true,force:true});}
  });
  it('rejects attempted path traversal outside the evidence root',()=>{
    const x=fixture();try {x.manifest.snaps[0].frames[0].image='../outside.jpg';fs.writeFileSync(x.file,JSON.stringify(x.manifest));
      const report=checkManifest(x.file);assert.equal(report.verified,false);
      assert.ok(report.errors.some(e=>e.includes('Escaping')));}finally{fs.rmSync(x.root,{recursive:true,force:true});}
  });
  it('does not silently mark a missing phase as full evidence',()=>{
    const x=fixture();try {x.manifest.snaps[0].frames.pop();fs.writeFileSync(x.file,JSON.stringify(x.manifest));
      const report=checkManifest(x.file);assert.equal(report.snaps[0].status,'LIMITED');}finally{fs.rmSync(x.root,{recursive:true,force:true});}
  });
});
