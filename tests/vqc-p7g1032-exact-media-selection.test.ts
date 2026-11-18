import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe,it} from 'node:test';
import type {Part} from '@google/genai';
import type {SnapMaster} from '../server/types/football';
import {verifyExactPaidMediaSelectionP7G1032}
  from '../server/ai/vertexExactMediaBoundaryP7G1032';

const bucket='synthetic-vqc-staging-bucket';
const mkFrame=(index:number)=>({
  index,offsetFromSnapSeconds:index*0.25,
  timestampSeconds:2+index*0.25,
  label:'SYNTHETIC',phase:'SNAP' as const,
  storageBucket:bucket,storageObjectPath:`synthetic/f${index}.jpg`,
  gcsUri:`gs://${bucket}/synthetic/f${index}.jpg`,
  width:1920,height:1080
});
const mkSnap=():SnapMaster=>({
  ownerId:'SYNTHETIC-OWNER',gameId:'SYNTHETIC-GAME',
  snapId:'SYNTHETIC-SNAP',clipStartSeconds:0,clipEndSeconds:10,
  snapMomentSeconds:2,snapClipGcsUri:`gs://${bucket}/synthetic/subclip.mp4`,
  extractedFrames:[mkFrame(0),mkFrame(1)]
} as SnapMaster);
const video:Part={fileData:{fileUri:`gs://${bucket}/synthetic/subclip.mp4`,mimeType:'video/mp4'}};
const frame=(i:number):Part=>({fileData:{fileUri:`gs://${bucket}/synthetic/f${i}.jpg`,mimeType:'image/jpeg'}});
const run=(parts:Part[],snap=mkSnap(),trustedBucket:string|undefined=bucket)=>
  verifyExactPaidMediaSelectionP7G1032({
    proposed:{snap,parts},trustedBucket
  });

describe('P7-G10.32 exact outgoing paid media gate — offline synthetic only',()=>{
  it('accepts registered short-play frame+subclip only as metadata review',()=>{
    const result=run([video,frame(0),{text:'frame offset 0'},frame(1)]);
    assert.equal(result.frameCount,2);
    assert.equal(result.videoIncluded,true);
    assert.equal(result.declaredEnvelopeVerified,true);
    assert.equal(result.actualGcsContentsVerified,false);
    assert.equal(result.developmentCustodyVerified,false);
    assert.equal(result.authorizedForPaidInference,false);
  });
  it('accepts ordered selected subset of frames, not arbitrary frame URI',()=>{
    assert.equal(run([frame(1)],mkSnap()).frameCount,1);
    assert.throws(()=>run([{fileData:{
      fileUri:`gs://${bucket}/holdout/f9.jpg`,mimeType:'image/jpeg'
    }}]),/UNREGISTERED_FRAME/);
  });
  it('refuses original full-game video fallback, duplicated objects and reversed order',()=>{
    assert.throws(()=>run([video],{...mkSnap(),snapClipGcsUri:undefined}),
      /UNVERIFIED_VIDEO_FALLBACK/);
    assert.throws(()=>run([frame(0),frame(0)]),/DUPLICATE_URI/);
    assert.throws(()=>run([frame(1),frame(0)]),/FRAME_SEQUENCE_INVALID/);
  });
  it('refuses untrusted bucket, oversized declared video and missing frame geometry',()=>{
    assert.throws(()=>run([frame(0)],mkSnap(),''),/TRUSTED_BUCKET_REQUIRED/);
    assert.throws(()=>run([video],{...mkSnap(),clipEndSeconds:45}),
      /UNBOUNDED_VIDEO_WINDOW/);
    assert.throws(()=>run([frame(0)],{...mkSnap(),
      extractedFrames:[{...mkFrame(0),width:undefined}]} as unknown as SnapMaster),
      /FRAME_GEOMETRY_INVALID/);
    assert.throws(()=>run([frame(0)],mkSnap(),'forged-bucket'),
      /UNTRUSTED_BUCKET|FRAME_BUCKET_MISMATCH/);
  });
  it('rejects inline or external media, unknown MIME and captions above cap',()=>{
    assert.throws(()=>run([{inlineData:{
      mimeType:'image/jpeg',data:'aGVsbG8='
    }}]),/UNSUPPORTED_PART/);
    assert.throws(()=>run([{fileData:{
      mimeType:'application/pdf',fileUri:`gs://${bucket}/synthetic/file.pdf`
    }}]),/TYPE_OR_COUNT_INVALID/);
    assert.throws(()=>run([frame(0),{text:'Z'.repeat(20000)}]),
      /CAPTION_TOO_LARGE/);
  });
  it('accepts the 24-frame plan (a video, 24 stills, 24 captions) and refuses a 25th still',()=>{
    const snapWith=(n:number)=>({...mkSnap(),extractedFrames:Array.from({length:n},(_,i)=>mkFrame(i))} as SnapMaster);
    const parts=(n:number)=>[video,...Array.from({length:n},(_,i)=>[frame(i),{text:`Frame ${i} | T${(i*0.25).toFixed(2)}s`}]).flat()];
    const ok=run(parts(24),snapWith(24));
    assert.equal(ok.frameCount,24);
    assert.equal(ok.videoIncluded,true);
    assert.throws(()=>run(parts(25),snapWith(25)),/TYPE_OR_COUNT_INVALID|FRAME_COUNT|PARTS_INVALID/);
  });
  it('checks four visual agent callsites and central gate before money reservation',()=>{
    const ai=readFileSync(new URL('../server/ai/geminiClient.ts',import.meta.url),'utf8');
    const meter=readFileSync(new URL('../server/services/aiUsageMeter.ts',import.meta.url),'utf8');
    assert.equal((ai.match(/media:\{snap,parts:mediaParts\}/g)||[]).length,4);
    assert.match(meter,/verifyExactPaidMediaSelectionP7G1032/);
    assert.match(meter,/VQC_EXACT_MEDIA_REVIEW_REQUIRED/);
    assert.ok(meter.indexOf('verifyExactPaidMediaSelectionP7G1032({')<
      meter.indexOf('reserve:()=>reserveVertexBudgetAtomicP7G1025'));
    assert.equal((ai.match(/models\.generateContent\(/g)||[]).length+(ai.match(/this\.callModel\(client,/g)||[]).length-1,7);
    assert.equal((ai.match(/meteredVertexCall\(/g)||[]).length,7);
  });
});
