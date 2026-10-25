'use strict';
/*
 * VQC controlled, ephemeral FFmpeg toolchain for the offline VERIFY workflow.
 * No user-profile search, PATH change outside GitHub Actions, admin rights,
 * machine-wide installation, credentials, or media access.
 *
 * Upstream Windows binary distributor: gyan.dev, referenced by ffmpeg.org.
 * Fixed version and SHA256; refuses another version or changed bytes.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const cp = require('node:child_process');

const VERSION = '9.0.2';
const URL = 'https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.0.2-essentials_build.zip';
const SHA256 = '60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba';
const ROOT = 'ffmpeg-9.0.2-essentials_build';
const DIR_NAME = 'vqc-ffmpeg-9_0_2-pinned';
const MAX_ZIP_BYTES = 140 * 1024 * 1024;
const MAX_ENTRIES = 3000;

function fail(code) { throw new Error('VQC_FFMPEG_' + code); }
function boundedTempDir() {
  const temp = process.env.RUNNER_TEMP;
  if (!temp || !fs.existsSync(temp) || !fs.statSync(temp).isDirectory()) fail('RUNNER_TEMP_INVALID');
  const real = fs.realpathSync(temp);
  const dest = path.resolve(real, DIR_NAME);
  if (path.dirname(dest).toLowerCase() !== real.toLowerCase()) fail('DEST_NOT_TEMP');
  return {temp: real, dest};
}
function safeRemove(dest) {
  if (!fs.existsSync(dest)) return;
  if (fs.lstatSync(dest).isSymbolicLink()) fail('DEST_SYMLINK');
  fs.rmSync(dest, {recursive:true, force:true});
}
async function fetchPinnedAsset(filename) {
  let address = URL;
  let response;
  for (let attempt = 0; attempt < 3; attempt++) {
    const url = new URL(address);
    if (url.protocol !== 'https:' || url.hostname !== 'www.gyan.dev' ||
        !url.pathname.startsWith('/ffmpeg/builds/packages/')) fail('UNEXPECTED_DOWNLOAD_HOST');
    response = await fetch(url, {
      redirect: 'manual', signal: AbortSignal.timeout(180000),
      headers: {'User-Agent': 'VQC-Controlled-Runner-FFmpeg/1'}
    });
    if ([301,302,303,307,308].includes(response.status)) {
      const redirect = response.headers.get('location');
      if (!redirect) fail('REDIRECT_NO_LOCATION');
      address = new URL(redirect,url).href;
      continue;
    }
    break;
  }
  if (!response || response.status !== 200 || !response.body) fail('DOWNLOAD_HTTP_' + (response?.status || 'NO_RESPONSE'));
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > MAX_ZIP_BYTES) fail('ARCHIVE_TOO_LARGE');
  const file = fs.openSync(filename, 'wx');
  const hash = crypto.createHash('sha256');
  let bytes = 0;
  try {
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > MAX_ZIP_BYTES) fail('ARCHIVE_TOO_LARGE');
      hash.update(chunk);
      fs.writeSync(file,chunk);
    }
  } finally { fs.closeSync(file); }
  const actual = hash.digest('hex');
  if (actual !== SHA256) fail('SHA256_MISMATCH');
  console.log('VQC_FFMPEG_ARCHIVE_PINNED sha256=' + actual + ' bytes=' + bytes);
}
function inspectZip(zip) {
  const r = cp.spawnSync('tar.exe',['-tf',zip],{
    encoding:'utf8',timeout:20000,maxBuffer:4*1024*1024,windowsHide:true
  });
  if (r.error || r.status !== 0) fail('ARCHIVE_LIST_FAILED');
  const entries = r.stdout.split(/\r?\n/).filter(Boolean);
  if (!entries.length || entries.length > MAX_ENTRIES) fail('ARCHIVE_ENTRY_COUNT');
  for (const entry of entries) {
    const cleaned=entry.replace(/^\.\//,'').replace(/\/$/,'');
    const pieces=cleaned.split('/');
    if (pieces[0] !== ROOT || pieces.some(v=>v==='.'||v==='..'||v.includes('\\')||v.includes(':')) ||
        cleaned.startsWith('/') || cleaned.length > 500) fail('UNSAFE_ARCHIVE_PATH');
  }
  console.log('VQC_FFMPEG_ARCHIVE_PATHS_OK entries=' + entries.length);
}
function runBinary(binary) {
  const r=cp.spawnSync(binary,['-hide_banner','-version'],{
    encoding:'utf8',timeout:15000,windowsHide:true
  });
  if(r.error || r.status!==0) fail('EXECUTION_FAILED_' + path.basename(binary));
  const first=(r.stdout||'').split(/\r?\n/)[0];
  if(!first.startsWith(path.basename(binary, '.exe') + ' version')) fail('INVALID_BINARY_ID');
  console.log('VQC_FFMPEG_TOOL_OK '+first.slice(0,140));
}
async function main() {
  if(process.platform !== 'win32' || process.arch !== 'x64') fail('PLATFORM_UNSUPPORTED');
  if(process.env.CI!=='true') fail('CI_REQUIRED');
  const githubPath=process.env.GITHUB_PATH;
  if(!githubPath || !fs.existsSync(githubPath)) fail('GITHUB_PATH_REQUIRED');
  const {temp,dest}=boundedTempDir();
  safeRemove(dest);
  const zip=path.join(temp,'vqc-ffmpeg-9_0_2-pinned.zip');
  if(fs.existsSync(zip)) fail('ZIP_ALREADY_EXISTS');
  try {
    await fetchPinnedAsset(zip);
    inspectZip(zip);
    fs.mkdirSync(dest, {recursive:false});
    const extract=cp.spawnSync('tar.exe',['-xf',zip,'-C',dest,'--strip-components=1'],{
      encoding:'utf8',timeout:120000,maxBuffer:4*1024*1024,windowsHide:true
    });
    if(extract.error || extract.status!==0) fail('EXTRACTION_FAILED');
    const bin=path.join(dest,'bin');
    const ffmpeg=path.join(bin,'ffmpeg.exe');
    const ffprobe=path.join(bin,'ffprobe.exe');
    if(!fs.existsSync(ffmpeg)||!fs.existsSync(ffprobe)) fail('EXPECTED_BINARIES_ABSENT');
    if(!fs.statSync(ffmpeg).isFile()||!fs.statSync(ffprobe).isFile()) fail('EXPECTED_BINARIES_INVALID');
    runBinary(ffmpeg);
    runBinary(ffprobe);
    fs.appendFileSync(githubPath,bin+os.EOL,{encoding:'utf8'});
    console.log('VQC_FFMPEG_EPHEMERAL_READY (job PATH only; no permanent install)');
  } catch(err) {
    safeRemove(dest);
    throw err;
  } finally {
    fs.rmSync(zip,{force:true});
  }
}
main().catch(err=>{
  console.error(String(err?.message||'VQC_FFMPEG_PREPARE_FAILED').startsWith('VQC_FFMPEG_') ?
    err.message : 'VQC_FFMPEG_PREPARE_FAILED');
  process.exitCode=1;
});
