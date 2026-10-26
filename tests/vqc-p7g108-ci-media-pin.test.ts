import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';

const require=createRequire(import.meta.url);
const {validateCiMediaLock,specs}=require('../scripts/vqc-verify-ci-media.cjs') as {
  validateCiMediaLock:()=>boolean;
  specs:Record<string,{version:string;integrity:string;resolved:string;bin:string}>;
};
const workflow=readFileSync(new URL('../.github/workflows/vqc-verify.yml',import.meta.url),'utf8');

describe('P7-G10.8 CI real-media provision safety gate',()=>{
  it('accepts only two known static Linux-x64 package versions and fixed SRI',()=>{
    assert.equal(validateCiMediaLock(),true);
    assert.deepEqual(Object.keys(specs).sort(),[
      '@ffmpeg-installer/linux-x64','@ffprobe-installer/linux-x64'
    ]);
    for(const pin of Object.values(specs)){
      assert.match(pin.integrity,/^sha512-[A-Za-z0-9+/]{86}==$/);
      assert.match(pin.resolved,/^https:\/\/registry\.npmjs\.org\//);
    }
  });
  it('installs only pinned CI binaries without arbitrary install scripts',()=>{
    assert.match(workflow,/vqc-verify-ci-media\.cjs --lock-only/);
    assert.match(workflow,/npm ci --prefix tools\/vqc-ci-media --ignore-scripts --no-audit --no-fund/);
    assert.match(workflow,/vqc-verify-ci-media\.cjs --verify-binaries/);
    assert.match(workflow,/GITHUB_PATH/);
    assert.doesNotMatch(workflow,/apt-get update|apt-get install/);
  });
  it('keeps actual media tests and fails if FFmpeg or FFprobe is absent',()=>{
    assert.match(workflow,/test -x "\$bin_dir\/ffmpeg"/);
    assert.match(workflow,/test -x "\$bin_dir\/ffprobe"/);
    assert.match(workflow,/npm test/);
    assert.match(workflow,/Test real offline OpenCV/);
    assert.match(workflow,/Test real offline annotation interfaces in Chromium/);
  });
});
