import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {
  validateInitiateUploadP03,MAX_RESUMABLE_UPLOAD_BYTES_P03
} from '../server/football/resumableUploadAdmissionP03';

import {resolveUploadMimeP03} from '../src/services/resumableUploader';

const base={
  gameId:'P03-COACH-EXAMPLE',originalFilename:'Wide - Clip 001.mp4',
  mimeType:'video/mp4',sizeBytes:1000
};
describe('P0.3 GCS resumable upload validation — NO network or storage',()=>{
  it('accepts standard football film containers with consistent MIME, without camera hint',()=>{
    for(const [filename,mimeType] of [
      ['game.mp4','video/mp4'],['snap.MOV','video/quicktime'],
      ['drone.webm','video/webm'],['endzone.m4v','video/x-m4v'],
      ['broadcast.avi','video/avi'],['game.mkv','video/x-matroska']
    ])assert.deepEqual(validateInitiateUploadP03({...base,
      originalFilename:filename,mimeType}).ok,true);
  });
  it('rejects invalid MIME/extension, traversal and forged file size before GCS',()=>{
    for(const invalid of [
      {mimeType:'application/javascript'},
      {originalFilename:'film.mp4',mimeType:'text/html'},
      {originalFilename:'film.mov',mimeType:'video/mp4'},
      {originalFilename:'film.exe'},
      {originalFilename:'../film.mp4'},
      {originalFilename:'C:\\temp\\film.mp4'},
      {sizeBytes:0},{sizeBytes:-1},{sizeBytes:1.5},
      {sizeBytes:Number.NaN},{sizeBytes:Number.POSITIVE_INFINITY},
      {sizeBytes:MAX_RESUMABLE_UPLOAD_BYTES_P03+1},
      {gameId:''},{gameId:'x'.repeat(129)},
      {teamId:42},{badAdminField:true}
    ])assert.equal(validateInitiateUploadP03({...base,...invalid}).ok,false,
      JSON.stringify(invalid));
  });
  it('derives a real MIME for camera footage whose browser File.type is blank',()=>{
    for(const [file,expected] of [
      ['Drone.WEBM','video/webm'],['Endzone.MOV','video/quicktime'],
      ['Broadcast.mkv','video/x-matroska'],['All22.avi','video/avi'],
      ['Snap.MP4','video/mp4']
    ])assert.equal(resolveUploadMimeP03(file,''),expected);
    assert.equal(resolveUploadMimeP03('unknown.exe',''),'application/octet-stream');
    assert.equal(resolveUploadMimeP03('clip.mov','application/octet-stream'),'video/quicktime');
    assert.equal(resolveUploadMimeP03('clip.mp4','video/mp4'),'video/mp4');
  });
  it('rejects null, arrays and undefined body even before accessing its fields',()=>{
    for(const value of [null,undefined,[],3,'hello',{}])
      assert.equal(validateInitiateUploadP03(value).ok,false);
  });
});
