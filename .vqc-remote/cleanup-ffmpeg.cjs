'use strict';
// Post-VERIFY cleanup, bounded to one exact RUNNER_TEMP child, no user file access.
const fs=require('node:fs');
const path=require('node:path');
const temp=process.env.RUNNER_TEMP;
if(!temp||!fs.existsSync(temp)||!fs.statSync(temp).isDirectory())throw Error('VQC_FFMPEG_CLEANUP_BAD_TEMP');
const root=fs.realpathSync(temp);
const target=path.resolve(root,'vqc-ffmpeg-9_0_2-pinned');
if(path.dirname(target).toLowerCase()!==root.toLowerCase())throw Error('VQC_FFMPEG_CLEANUP_OUTSIDE_TEMP');
if(fs.existsSync(target)){
 if(fs.lstatSync(target).isSymbolicLink())throw Error('VQC_FFMPEG_CLEANUP_SYMLINK');
 fs.rmSync(target,{recursive:true,force:true});
}
const zip=path.resolve(root,'vqc-ffmpeg-9_0_2-pinned.zip');
if(path.dirname(zip).toLowerCase()!==root.toLowerCase())throw Error('VQC_FFMPEG_CLEANUP_ZIP_OUTSIDE_TEMP');
if(fs.existsSync(zip)){
 if(!fs.lstatSync(zip).isFile())throw Error('VQC_FFMPEG_CLEANUP_ZIP_NOT_FILE');
 fs.rmSync(zip,{force:true});
}
console.log('VQC_FFMPEG_TEMP_CLEANED');
