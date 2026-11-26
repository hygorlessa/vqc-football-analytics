/** VQC 7.4.6: syntax and geometry tests for offline polygon editor JavaScript. */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const src=fs.readFileSync(path.resolve('scripts/annotate-field-polygon-offline.py'),'utf8');
const html=src.split('HTML = r"""')[1]?.split('"""')[0]??'';
assert.ok(html.length>1000);
const js=html.split('<script>')[1]?.split('</script>')[0]??'';
assert.ok(js.length>1000);

test('browser code parses and uses local standalone image, no remote or background saving',()=>{
  assert.doesNotThrow(()=>new vm.Script(js));
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes('data:image/jpeg;base64,__JPEG__'));
  assert.ok(html.includes('download'));
  assert.ok(!js.includes('localStorage'));
  assert.ok(!js.includes('fetch('));
  assert.ok(!js.includes('sendBeacon'));
  assert.ok(!js.includes('const document={'));
});

test('zoom and pan are separate from drawing a field polygon',()=>{
  for(const key of [
    "stage.onwheel=(e)=>",
    "stage.onpointerdown=(e)=>",
    "stage.onpointermove=(e)=>",
    "svg.getScreenCTM()",
    "mode==='pan'",
    "moving=Number(e.target.dataset.vertex)",
    "validPosition(p)",
    "render();",
    "setMode('draw')"
  ])assert.ok(js.includes(key),'Missing: '+key);
});

test('field polygon export includes required hashes, footpoint policy and static-camera approval',()=>{
  assert.ok(js.includes("contract:'VQC-7.4.6-MANUAL-FIELD-POLYGON-01'"));
  assert.ok(js.includes("cameraState:'STATIC_HUMAN_CONFIRMED'"));
  assert.ok(js.includes("manifestSha256:META.manifestSha256"));
  assert.ok(js.includes("referenceFrameSha256:META.referenceFrameSha256"));
  assert.ok(js.includes("boundaryAnchor:'BOX_BOTTOM_CENTER'"));
  assert.ok(js.includes("polygonNormalized:polygon"));
  assert.ok(js.includes("reviewerConfirmed:true"));
  assert.ok(js.includes("if(!$('confirmed').checked)throw Error("));
});

test('embedded polygon validation refuses self-intersection',()=>{
  const start=js.indexOf('function intersects(a,b,c,d){');
  const end=js.indexOf("$('export').onclick=",start);
  assert.ok(start>=0 && end>start);
  const context=vm.createContext({});
  vm.runInContext(js.slice(start,end),context);
  const accept=(polygon:number[][])=>vm.runInContext('validatePolygon('+JSON.stringify(polygon)+')',context);
  assert.doesNotThrow(()=>accept([[.2,.2],[.8,.2],[.8,.8],[.2,.8]]));
  assert.throws(()=>accept([[.2,.2],[.8,.8],[.8,.2],[.2,.8]]),/polígono se cruza/);
  assert.throws(()=>accept([[.2,.2],[.8,.2],[.8,.2],[.2,.8]]),/duplicados/);
});
