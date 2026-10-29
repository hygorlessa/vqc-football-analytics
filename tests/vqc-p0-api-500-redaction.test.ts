import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

test('P0 API: direct HTTP 500 handlers never send raw exception messages',()=>{
  const api=readFileSync(new URL('../server/routes/api.ts',import.meta.url),'utf8');
  const lines=api.split('\n');
  let checked=0;
  for(let i=0;i<lines.length;i++){
    if(!/res\.status\(500\)\.json\(/.test(lines[i]))continue;
    checked++;
    let response='';
    for(let j=i;j<Math.min(i+8,lines.length);j++){
      response+=lines[j]+'\n';
      if(j>i && /\}\s*\);/.test(lines[j]))break;
    }
    assert.doesNotMatch(response,/error:\s*(?:err|error)\.message/,
      'Unhandled HTTP 500 exception text at route line '+(i+1));
  }
  assert.ok(checked>=50,'expected the full source-backed family of 500 responses');
  // Error responses may still return stable public descriptions, e.g. when
  // a coach needs to distinguish backup/export vs media failures.
  assert.match(api,/error: 'Failed to export JSON backup'/);
  assert.match(api,/error: 'Failed to fetch snap'/);
  assert.match(api,/error: 'Failed to generate game plan'/);
});
