/** VQC 7.4.7 browser role review: syntax and strictly manual-only interaction. */
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';

const source=fs.readFileSync(path.resolve('scripts/review-field-aware-roles-offline.py'),'utf8');
const html=source.split('HTML=r"""')[1]?.split('"""')[0]??'';
const script=html.split('<script>')[1]?.split('</script>')[0]??'';

test('HTML uses CSP; JS is syntactically valid without external services',()=>{
  assert.ok(html.length>5000);
  assert.ok(script.length>3000);
  assert.doesNotThrow(()=>new vm.Script(script));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(!script.includes('fetch('));
  assert.ok(!script.includes('localStorage'));
  assert.ok(!script.includes('WebSocket'));
  assert.ok(html.includes('data:image/jpeg;base64,')===false); // inserted only after trusted SHA
});

test('allows explicit individual role labeling, NO propagation by frame or identity',()=>{
  for(const key of [
    "reviewed.set(key(current().index,c.detectionId),role)",
    "if(!c||!DATA.roles.includes(role))return",
    "method:'MANUAL_EXPLICIT'",
    "roleScope:'FIELD_AWARE_RETAINED_ONLY'",
    "sourceHashes:DATA.sourceHashes",
    "if(!$('confirmed').checked)throw Error",
    "document.body.append(a);a.click()",
    "DATA.frames.forEach((f,i)=>"
  ])assert.ok(script.includes(key),key);
  assert.ok(script.includes("'0':'UNKNOWN'"));
  assert.ok(script.includes("'2':'OFFICIAL'"));
  assert.ok(html.includes('Sem marcação significa desconhecido e preservado'));
});

test('browser input displays human review without GOLD / benchmark',()=>{
  assert.ok(script.includes('function filtered()'));
  assert.ok(script.includes("f.candidates")||script.includes("frame.candidates"));
  assert.ok(script.includes("sourceGroup"));
  assert.ok(script.includes("zone"));
  assert.ok(script.includes("function zoomBox("));
  assert.ok(script.includes("stage.addEventListener('wheel'"));
  assert.ok(script.includes("const entries=[];"));
  assert.ok(!script.includes('truePositive'));
  assert.ok(!script.includes('falsePositive'));
  assert.ok(!script.includes('goldBoxes'));
});

test('review collection is per-frame, not mistakenly shared across frames',()=>{
  const start=script.indexOf('const key=');
  const end=script.indexOf('function current()',start);
  const js=script.slice(start,end);
  const ctx=vm.createContext({});
  const makeKey=(index:number,id:string)=>vm.runInContext('key('+JSON.stringify(index)+','+JSON.stringify(id)+')',ctx);
  vm.runInContext(js,ctx);
  assert.notEqual(makeKey(0,'candidate-A'),makeKey(1,'candidate-A'));
  assert.equal(makeKey(2,'candidate-A'),makeKey(2,'candidate-A'));
});
