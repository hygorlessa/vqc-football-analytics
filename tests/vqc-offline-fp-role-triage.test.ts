/** Synthetic-only regression for the unified human review of FP, FN and optional TP. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import path from 'node:path';

const source=readFileSync(path.resolve('scripts/audit-player-detection-errors-offline.py'),'utf8');
const html=source.split('HTML = r"""')[1]?.split('"""')[0]||'';
assert.ok(html.includes('function buildReviewExport()'));
const js=html.split('<script>')[1].split('</script>')[0];
const schema=js.slice(js.indexOf('const REASONS='),js.indexOf('const opt=document.createDocumentFragment();'));
const exportFn=js.slice(js.indexOf('function buildReviewExport(){'),js.indexOf("$('exportTriage').onclick="));

function runReview(){
  const sandbox=vm.createContext({
    D:{
      frames:[
        {index:0,fp:[
          {detectionId:'frame-000-det-001',modelScore:.37,box:{x:.1,y:.1,width:.1,height:.2}},
          {detectionId:'frame-000-det-004',modelScore:.35,box:{x:.3,y:.2,width:.1,height:.2}}
        ],fn:[
          {annotationId:'coach-000-10',athleteId:'WR-A',box:{x:.4,y:.2,width:.1,height:.2}}
        ],tp:[
          {gold:{annotationId:'coach-000-01',athleteId:'QB'},
           pred:{detectionId:'frame-000-det-002',modelScore:.9,box:{x:.5,y:.2,width:.1,height:.2}},iou:.72}
        ]},
        {index:1,fp:[],fn:[],tp:[]}
      ],
      totals:{tp:1,fp:2,fn:1},
      snapId:'DEV-SNAP',detectorId:'LOCAL-DET',
      sourceHashes:{denseManifest:'a'.repeat(64),coachGold:'b'.repeat(64),
        detectorOutput:'c'.repeat(64),visualBenchmark:'d'.repeat(64)},
      minimumIoU:0.5
    }
  });
  vm.runInContext(schema+'\n'+exportFn,sandbox);
  const review=vm.runInContext('review',sandbox) as Map<string,{reason:string;action:string;notes:string}>;
  const key=(n:number,t:string,id:string)=>JSON.stringify([n,t,id]);
  const build=()=>JSON.parse(JSON.stringify(vm.runInContext('buildReviewExport()',sandbox)));
  return {sandbox,review,key,build};
}

test('FP and FN classification and corrections are exported without altering the benchmark',()=>{
  const {review,key,build}=runReview();
  review.set(key(0,'FP','frame-000-det-001'),{
    reason:'REFEREE_OUTSIDE_FIELD',action:'EVALUATE_ROLE_AND_FIELD',notes:'Árbitro no limite lateral'});
  review.set(key(0,'FN','coach-000-10'),{
    reason:'SMALL_PLAYER',action:'EVALUATE_HIGH_RES_CROPS',notes:'Atleta distante da câmera'});
  const r=build();
  assert.equal(r.contract,'VQC-7.4.4-MANUAL-DETECTION-ERROR-REVIEW-01');
  assert.equal(r.counts.FP.total,2);
  assert.equal(r.counts.FP.reviewed,1);
  assert.equal(r.counts.FN.reviewed,1);
  assert.equal(r.counts.TP.total,1);
  assert.equal(r.counts.TP.reviewed,0);
  assert.equal(r.entries.length,4);
  assert.deepEqual(r.entries.map((x:{type:string})=>x.type),['FP','FP','FN','TP']);
  assert.equal(r.entries[0].humanRole,'REFEREE');
  assert.equal(r.entries[0].humanFieldLocation,'OUTSIDE_FIELD');
  assert.equal(r.entries[0].proposedCorrection,'EVALUATE_ROLE_AND_FIELD');
  assert.equal(r.entries[2].athleteId,'WR-A');
  assert.equal(r.entries[2].proposedCorrection,'EVALUATE_HIGH_RES_CROPS');
  assert.equal(r.entries[2].notes,'Atleta distante da câmera');
  assert.equal(r.entries[1].reason,'UNREVIEWED');
});

test('TP may be flagged for bounding-box improvement despite geometric IoU match',()=>{
  const {review,key,build}=runReview();
  review.set(key(0,'TP','frame-000-det-002|coach-000-01'),{
    reason:'BBOX_NEEDS_REFINEMENT',action:'EVALUATE_BOX_LOCALIZATION',notes:''});
  const r=build();
  assert.equal(r.counts.TP.reviewed,1);
  assert.equal(r.entries[3].matchedIoU,.72);
  assert.equal(r.entries[3].detectionId,'frame-000-det-002');
  assert.equal(r.entries[3].annotationId,'coach-000-01');
  assert.equal(r.entries[3].reason,'BBOX_NEEDS_REFINEMENT');
  assert.equal(r.entries[3].proposedCorrection,'EVALUATE_BOX_LOCALIZATION');
});

test('export preserves original SHA-256 and never includes private JPEGs',()=>{
  const {build}=runReview();
  const r=build();
  assert.equal(r.sourceHashes.coachGold,'b'.repeat(64));
  assert.equal(r.sourceHashes.visualBenchmark,'d'.repeat(64));
  assert.equal(r.minimumIoU,.5);
  assert.equal(r.canModifyGoldOrDetector,false);
  assert.equal(r.canSelectModelAutomatically,false);
  assert.equal(r.canUseInTacticalAnalysis,false);
  assert.ok(!JSON.stringify(r).includes('data:image/jpeg'));
});

test('mismatched reason/correction categories fail closed, not silently accepted',()=>{
  const {review,key,build}=runReview();
  review.set(key(0,'FN','coach-000-10'),{reason:'REFEREE',action:'NONE',notes:''});
  assert.throws(()=>build(),/Categoria de revisão desconhecida/);
  review.set(key(0,'FN','coach-000-10'),{reason:'SMALL_PLAYER',action:'DELETE_GOLD',notes:''});
  assert.throws(()=>build(),/Categoria de revisão desconhecida/);
});

test('suggested corrective actions are mapped to type-specific causes',()=>{
  const {sandbox}=runReview();
  const suggest=JSON.parse(JSON.stringify(vm.runInContext('SUGGEST',sandbox)));
  assert.equal(suggest.FP.REFEREE_OUTSIDE_FIELD,'EVALUATE_ROLE_AND_FIELD');
  assert.equal(suggest.FP.PLAYER_BOX_MISMATCH,'EVALUATE_BOX_LOCALIZATION');
  assert.equal(suggest.FN.CROWDING,'EVALUATE_DENSE_OVERLAP');
  assert.equal(suggest.FN.GOLD_BOX_SUSPECT,'REVIEW_GOLD_SEPARATELY');
  assert.equal(suggest.TP.MATCH_SUSPECT,'REVIEW_PAIR_MATCH');
});

test('HTML includes cause, human-editable correction and notes for all event types',()=>{
  assert.ok(js.includes("for(const c of casesOf(f))"));
  assert.ok(js.includes("if(c.type==='TP'&&!$('includeTpReview').checked)continue"));
  assert.ok(js.includes("fillSelect(reasonSelect,REASONS[c.type])"));
  assert.ok(js.includes("fillSelect(actionSelect,ACTIONS)"));
  assert.ok(js.includes("notes.oninput=change"));
  assert.ok(js.includes("reasonSelect.onchange=()=>"));
  assert.ok(js.includes("const blob=new Blob("));
  assert.ok(js.includes("a.download='vqc-clip024-manual-error-review-'"));
});


test('dense tile visual filters distinguish new FP from baseline and geometric groups',()=>{
  const filterCode=js.slice(js.indexOf('function fpVisible(item){'),
                            js.indexOf('const opt=document.createDocumentFragment();'));
  assert.ok(filterCode.includes('function fpVisible(item)'));
  const controls:Record<string,{value:string}>={
    tileOriginFilter:{value:'NEW_TILE'},
    tileBucketFilter:{value:'LOW_OVERLAP_WITH_ALL_GOLD_BOXES'}
  };
  const sandbox=vm.createContext({D:{tilingAnalysis:{newCandidates:272}},
    $:(name:string)=>controls[name]});
  vm.runInContext(filterCode,sandbox);
  const isVisible=(x:unknown)=>vm.runInContext('fpVisible('+JSON.stringify(x)+')',sandbox) as boolean;
  const tile={sourceGroup:'NEW_TILE',geometryCategory:'LOW_OVERLAP_WITH_ALL_GOLD_BOXES'};
  assert.equal(isVisible(tile),true);
  assert.equal(isVisible({sourceGroup:'BASELINE',geometryCategory:null}),false);
  assert.equal(isVisible({sourceGroup:'NEW_TILE',geometryCategory:'NEAR_EXISTING_BASELINE_BOX'}),false);
  controls.tileOriginFilter.value='ALL';
  controls.tileBucketFilter.value='ALL';
  assert.equal(isVisible({sourceGroup:'BASELINE',geometryCategory:null}),true);
  controls.tileOriginFilter.value='NEW_TILE';
  assert.equal(isVisible(tile),true);
});

test('tiled review can export human cause with the provenance fields',()=>{
  const {review,key,build}=runReview();
  review.set(key(0,'FP','frame-000-det-001'),{
    reason:'REFEREE',action:'EVALUATE_PLAYER_REFEREE_ROLE',notes:'Arbitro próximo ao lance'});
  const result=build();
  assert.ok('sourceGroup' in result.entries[0]);
  assert.ok('geometryCategory' in result.entries[0]);
  assert.equal(result.canModifyGoldOrDetector,false);
  assert.ok(js.includes("f.fp.filter(fpVisible)"));
  assert.ok(js.includes("if(c.type==='FP'&&!fpVisible(c))continue"));
});


test('prevents repeated tile FP labels and keeps full per-frame ID in sidebar',()=>{
  assert.ok(html.includes('<option value="NONE">Sem rótulos (recomendado)</option>'));
  assert.ok(html.includes('<option value="SHORT_ID">Código único (#) + score</option>'));
  assert.ok(html.includes('<option value="SCORE">Somente score</option>'));
  assert.ok(js.includes("const uid='FP#'+String(f.fp.indexOf(t)+1).padStart(3,'0')"));
  assert.ok(js.includes("const full=t.detectionId+"));
  assert.ok(js.includes("const visible=mode==='NONE'?'':"));
  assert.ok(js.includes('if(!visibleLabel)return;'));
  assert.ok(js.includes('focusButton.onclick=()=>focusAndMark(c)'));
  assert.ok(js.includes("r.setAttribute('class','focus-rect')"));
  assert.ok(js.includes("tag.textContent=c.detectionId||c.annotationId||c.id"));
});

test('potential overlap warnings are separate from human duplicate determination',()=>{
  assert.ok(js.includes('c.proximityOverlapCount?'));
  assert.ok(js.includes("Possível sobreposição de caixas (não confirma duplicação)"));
  assert.ok(js.includes('proximityOverlapCount:c.proximityOverlapCount||0'));
  assert.ok(js.includes('DUPLICATE_DETECTION'));
  assert.ok(js.includes("tileLabelMode"));
});
