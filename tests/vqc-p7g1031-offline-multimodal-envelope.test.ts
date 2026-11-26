import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {validateVertexMediaEnvelopeP7G1031,
  VQC_VERTEX_MEDIA_ENVELOPE_P7G1031}
  from '../server/ai/vertexMediaEnvelopeP7G1031';

const bucket='vqc-synthetic-staging-media';
const frame={
  index:0,offsetFromSnapSeconds:0,timestampSeconds:3,
  label:'AT SNAP',phase:'SNAP' as const,
  storageBucket:bucket,storageObjectPath:'synthetic/frames/0.jpg',
  gcsUri:'gs://'+bucket+'/synthetic/frames/0.jpg',
  width:1920,height:1080
};
const snap={
  ownerId:'SYNTHETIC-COACH',gameId:'SYNTHETIC-GAME',snapId:'SYNTHETIC-SNAP',
  clipStartSeconds:0,clipEndSeconds:10,snapMomentSeconds:3,
  snapClipGcsUri:'gs://'+bucket+'/synthetic/clips/0.mp4',
  extractedFrames:[frame]
};
const validate=(o:Record<string,unknown>={})=>
  validateVertexMediaEnvelopeP7G1031({
    trustedBucket:bucket,includeVideo:true,includeFrames:true,
    snap,...o
  });
describe('P7-G10.31 offline media bounds (NOT paid authorization)',()=>{
  it('accepts one synthetic short clip and frame but never authorizes inference',()=>{
    const x=validate();
    assert.equal(x.frameCount,1);
    assert.equal(x.durationSeconds,10);
    assert.equal(x.maxDeclaredFramePixels,1920*1080);
    assert.equal(x.authorizedForPaidInference,false);
    assert.equal(x.status,'DECLARED_ENVELOPE_ONLY');
    assert.equal(VQC_VERTEX_MEDIA_ENVELOPE_P7G1031.maxFrames,24);
  });
  it('can screen an image-only frame without requiring a video URI',()=>{
    const x=validate({includeVideo:false,
      snap:{...snap,snapClipGcsUri:undefined}});
    assert.equal(x.frameCount,1);assert.equal(x.videoIncluded,false);
  });
  it('blocks unbounded duration or invalid snap position',()=>{
    for(const altered of [
      {...snap,clipEndSeconds:21},
      {...snap,clipStartSeconds:-1},
      {...snap,snapMomentSeconds:11},
      {...snap,clipEndSeconds:0}
    ])assert.throws(()=>validate({snap:altered}),/UNBOUNDED_VIDEO_WINDOW/);
  });
  it('blocks missing, oversized, duplicated or unmeasured frames',()=>{
    for(const frames of [
      [],
      Array.from({length:25},(_,i)=>({...frame,index:i,
        storageObjectPath:'synthetic/frames/'+i+'.jpg',
        gcsUri:'gs://'+bucket+'/synthetic/frames/'+i+'.jpg'})),
      [frame,{...frame,index:0,storageObjectPath:'synthetic/frames/x.jpg',
        gcsUri:'gs://'+bucket+'/synthetic/frames/x.jpg'}],
      [{...frame,width:undefined}],
      [{...frame,width:4096}],
      [{...frame,height:5000}],
      [{...frame,timestampSeconds:30}]
    ])assert.throws(()=>validate({snap:{...snap,extractedFrames:frames}}),
      /FRAME_COUNT|FRAME_GEOMETRY|FRAME_TIMESTAMP/);
  });
  it('rejects wrong GCS bucket, mismatched path and unsafe object names',()=>{
    assert.throws(()=>validate({trustedBucket:''}),/TRUSTED_BUCKET_REQUIRED/);
    assert.throws(()=>validate({snap:{...snap,snapClipGcsUri:'gs://other/clip.mp4'}}),
      /UNTRUSTED_BUCKET/);
    for(const malformed of [
      'gs://'+bucket+'/synthetic/../holdout.jpg',
      'gs://'+bucket+'/synthetic/%2f/clip.mp4',
      'gs://'+bucket+'//private/clip.mp4'
    ])assert.throws(()=>validate({snap:{...snap,snapClipGcsUri:malformed}}),
      /UNSAFE_GCS_PATH/);
    assert.throws(()=>validate({snap:{...snap,extractedFrames:[
      {...frame,storageObjectPath:'forged.jpg'}
    ]}}),/DUPLICATE_OR_MISMATCHED_OBJECT/);
    assert.throws(()=>validate({snap:{...snap,extractedFrames:[
      {...frame,storageBucket:'untrusted-media'}
    ]}}),/FRAME_BUCKET_MISMATCH/);
  });
  it('rejects missing provenance but never requires down or distance',()=>{
    assert.throws(()=>validate({snap:{...snap,ownerId:''}}),
      /PROVENANCE_MISSING/);
    assert.equal(validate().status,'DECLARED_ENVELOPE_ONLY');
  });
  it('rejects empty evidence and exact path reuse between video and image',()=>{
    assert.throws(()=>validate({includeVideo:false,includeFrames:false}),
      /NO_EVIDENCE/);
    assert.throws(()=>validate({snap:{...snap,extractedFrames:[
      {...frame,storageObjectPath:'synthetic/clips/0.mp4',
        gcsUri:snap.snapClipGcsUri}
    ]}}),/DUPLICATE_OR_MISMATCHED_OBJECT/);
  });
});
