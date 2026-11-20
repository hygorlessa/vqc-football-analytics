/** Synthetic-only checks for the local FP triage export, without real photos. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import path from 'node:path';

const source=readFileSync(path.resolve('scripts/audit-player-detection-errors-offline.py'),'utf8');
const html=source.split('HTML = r"""')[1]?.split('"""')[0]||'';
assert.ok(html.includes('function buildTriageExport()'));
const js=html.split('<script>')[1].split('</script>')[0];
const schema=js.slice(js.indexOf('const FP_TAGS='),js.indexOf('const opt=document.createDocumentFragment();'));
const exportFn=js.slice(js.indexOf('function buildTriageExport(){'),js.indexOf("$('exportTriage').onclick="));

function runReview(){
  const sandbox=vm.createContext({
    D:{
      frames:[
        {index:0,fp:[
          {detectionId:'frame-000-det-001',modelScore:.71},
          {detectionId:'frame-000-det-004',modelScore:.45}
        ]},
        {index:1,fp:[{detectionId:'frame-001-det-001',modelScore:.35}]}
      ],
      snapId:'DEV-SNAP',detectorId:'LOCAL-DET',
      sourceHashes:{denseManifest:'a'.repeat(64),coachGold:'b'.repeat(64),
        detectorOutput:'c'.repeat(64),visualBenchmark:'d'.repeat(64)},
      minimumIoU:0.5
    }
  });
  vm.runInContext(schema+'\n'+exportFn,sandbox);
  return {sandbox,triage:vm.runInContext('triage',sandbox),build:()=>JSON.parse(JSON.stringify(
    vm.runInContext('buildTriageExport()',sandbox)
  ))};
}

test('each FP receives one explicit category; unreviewed cannot silently disappear',()=>{
  const {triage,build}=runReview();
  triage.set('0::frame-000-det-001','REFEREE');
  triage.set('0::frame-000-det-004','SIDELINE_NON_PARTICIPANT');
  const result=build();
  assert.equal(result.fpTotal,3);
  assert.equal(result.counts.REFEREE,1);
  assert.equal(result.counts.SIDELINE_NON_PARTICIPANT,1);
  assert.equal(result.counts.UNREVIEWED,1);
  assert.equal(result.labels.length,3);
  assert.equal(result.labels[0].category,'REFEREE');
  assert.equal(result.labels[2].category,'UNREVIEWED');
});

test('outside-field referees retain their referee role and distinct field position',()=>{
  const {triage,build}=runReview();
  triage.set('0::frame-000-det-001','REFEREE_OUTSIDE_FIELD');
  triage.set('0::frame-000-det-004','REFEREE');
  triage.set('1::frame-001-det-001','SIDELINE_NON_PARTICIPANT');
  const result=build();
  assert.equal(result.counts.REFEREE_OUTSIDE_FIELD,1);
  assert.equal(result.counts.REFEREE,1);
  assert.equal(result.labels[0].humanRole,'REFEREE');
  assert.equal(result.labels[0].humanFieldLocation,'OUTSIDE_FIELD');
  assert.equal(result.labels[1].humanRole,'REFEREE');
  assert.equal(result.labels[1].humanFieldLocation,'IN_FIELD');
  assert.equal(result.labels[2].humanRole,'OTHER_NON_PARTICIPANT');
  assert.equal(result.labels[2].humanFieldLocation,'OUTSIDE_FIELD');
});

test('review labels preserve model scores and provenance, without original images',()=>{
  const {triage,build}=runReview();
  triage.set('0::frame-000-det-001','POSSIBLE_PLAYER_BOX_MISMATCH');
  const result=build();
  assert.equal(result.labels[0].modelScore,.71);
  assert.equal(result.labels[0].category,'POSSIBLE_PLAYER_BOX_MISMATCH');
  assert.equal(result.sourceHashes.coachGold,'b'.repeat(64));
  assert.equal(result.minimumIoU,.5);
  assert.equal(result.canUseInTacticalAnalysis,false);
  assert.equal(result.canSelectModelAutomatically,false);
  assert.ok(!JSON.stringify(result).includes('data:image/jpeg'));
});

test('unknown categories are refused rather than leaking arbitrary strings',()=>{
  const {triage,build}=runReview();
  triage.set('1::frame-001-det-001','DELETE_EVERYTHING');
  assert.throws(()=>build(),/Categoria de triagem desconhecida/);
});

test('visual audit has separate FP dropdowns and no automatic suppression',()=>{
  assert.ok(js.includes("selector.onchange=()=>"));
  assert.ok(js.includes("triage.set(key,selector.value)"));
  assert.ok(js.includes("const blob=new Blob("));
  assert.ok(js.includes("a.download='vqc-clip024-fp-human-triage-'"));
  assert.ok(js.includes("D.frames[frame]"));
  assert.ok(js.includes("if(enabled.fp)f.fp.forEach"));
});
