import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

const api=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
test('P0 private GCS media failures preserve static responses, never raw SDK error text',()=>{
  const messages=[
    'Failed to resolve snap media URLs',
    'Sub-clip streaming error',
    'Frame streaming error',
    'Failed to initiate resumable upload session',
    'Failed to generate playback URL',
    'Streaming error'
  ];
  for(const message of messages){
    assert.ok(api.includes(`error: '${message}'`),`missing static error: ${message}`);
    assert.ok(!api.includes(`error: err.message || '${message}'`),
      `raw SDK errors cannot appear in private media response: ${message}`);
  }
  const begin=api.indexOf("event: 'INITIATE_RESUMABLE_UPLOAD_ERROR'");
  assert.ok(begin>0,'upload initiation failure log missing');
  const log=api.slice(begin,begin+220);
  assert.match(log,/errorType:/);
  assert.doesNotMatch(log,/err\.message|String\(err\)/,
    'upload failure log must not write raw SDK credentials or URL detail');
});
test('P0 media error handling keeps tenant scope and HTTP status contracts',()=>{
  assert.match(api,/getSnapWithAccessCheck\(uid, req\.params\.id\)/);
  assert.match(api,/getClipWithAccessCheck\(uid, req\.params\.id\)/);
  assert.match(api,/isObjectPathOwnedByUser\(/);
  assert.match(api,/const status = err\.httpStatus \|\| 500/);
  assert.match(api,/if \(status === 416\)/);
  assert.match(api,/Content-Range/);
});
