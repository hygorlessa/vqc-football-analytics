import assert from 'node:assert/strict';
import {describe,it} from 'node:test';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {createContext,runInContext,type Context} from 'node:vm';

/** Exercise the REAL browser annotator script inside an isolated local fake DOM. */
async function boot():Promise<{state:(expression:string)=>any}>{
  const py=readFileSync(path.resolve('scripts/annotate-players-offline.py'),'utf8');
  const script=py.match(/<\/main><script>\s*([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script,'Expected embedded local annotator JavaScript');
  const elements:Record<string,any>={};
  const newElement=()=>({
    value:'',checked:false,disabled:false,style:{},textContent:'',children:[] as any[],
    append(...args:any[]){this.children.push(...args);},
    replaceChildren(){this.children=[];},setAttribute(){},addEventListener(){},
    classList:{toggle(){}},getBoundingClientRect(){return {left:0,top:0,width:500,height:500}}
  });
  const element=(id:string)=>elements[id]??(elements[id]=newElement());
  const canvas=element('canvas');
  canvas.width=100;canvas.height=100;
  canvas.getContext=()=>({
    setTransform(){},clearRect(){},save(){},restore(){},translate(){},scale(){},
    drawImage(){},strokeRect(){},fillText(){},setLineDash(){},
    lineWidth:1,font:'',fillStyle:'',strokeStyle:''
  });
  canvas.setPointerCapture=()=>{};
  const manifest={frames:Array.from({length:10},(_,i)=>({
    index:i,sha256:'ef'.repeat(32),timestampSeconds:i/5
  })),snapId:'DEV-UI',analysisRunId:'RUN-UI',evidenceVersion:1,
    sourceVideoSha256:'bc'.repeat(32)};
  class FakeImage{
    complete=true;naturalWidth=100;naturalHeight=100;
    onload?:()=>void;onerror?:()=>void;
    set src(_v:string){this.onload?.();}
  }
  const context:Context=createContext({
    document:{getElementById:element,createElement:newElement,
      addEventListener(){},activeElement:{tagName:'BODY'}},
    Image:FakeImage,window:{confirm:()=>true,addEventListener(){}},
    fetch:async (url:string)=>({ok:true,json:async()=>url==='/api/revision-seed'?{mode:'BLANK'}:manifest}),console
  });
  runInContext(script.replace('__TOKEN__','"VQC-TEST-TOKEN"'),context,{timeout:4000});
  await new Promise(resolve=>setImmediate(resolve));
  return {state:(expr:string)=>runInContext(expr,context,{timeout:4000})};
}

const source='boxes[0]=[{annotationId:"manual-1",athleteId:"WR1",'
  +'identityConfidence:"COACH_CONFIRMED",visibility:"CLEAR",annotationMethod:"MANUAL",'
  +'box:{x:0.2,y:0.3,width:0.1,height:0.25}}];';

describe('VQC 7.3.3 static-alignment replication in actual browser UI',()=>{
  it('copies coordinates and athlete IDs to nine DRAFT frames, requiring independent identity confirmation',async()=>{
    const {state}=await boot();
    state(source+'cameras[0]="STATIC";reviewed[0]=true;controls();$("copy").onclick();');
    const result=JSON.parse(state('JSON.stringify({originals:boxes[0],drafts:boxes.slice(1),reviewed,allIds:boxes.flatMap(b=>b.map(x=>x.annotationId))})'));
    assert.equal(result.originals[0].athleteId,'WR1');
    assert.equal(result.drafts.length,9);
    for(const draft of result.drafts){
      assert.equal(draft.length,1);
      assert.equal(draft[0].athleteId,'WR1');
      assert.equal(draft[0].identityConfidence,'UNKNOWN');
      assert.equal(draft[0].annotationMethod,'COPIED_PENDING_REVIEW');
      assert.equal(draft[0].copiedFromFrameIndex,0);
      assert.equal(draft[0].box.x,0.2);
    }
    assert.equal(result.reviewed[0],true);
    assert.ok(result.reviewed.slice(1).every((v:boolean)=>!v));
    assert.equal(new Set(result.allIds).size,10);
    state('go(1);$("confirm").onclick();');
    assert.equal(state('reviewed[1]'),false);
    state('cameras[1]="STATIC";controls();$("confirm").onclick();');
    assert.equal(state('reviewed[1]'),false);
    state('copyVerified[1]=true;controls();$("confirm").onclick();');
    assert.equal(state('reviewed[1]'),false,'geometry review alone cannot verify athlete identity');
    assert.equal(state('boxes[1][0].identityConfidence'),'UNKNOWN');
    state('copyIdentityVerified[1]=true;controls();$("confirm").onclick();');
    assert.equal(state('reviewed[1]'),true);
    assert.equal(state('boxes[1][0].annotationMethod'),'COPIED_VERIFIED');
    assert.equal(state('boxes[1][0].identityConfidence'),'COACH_CONFIRMED');
    assert.equal(state('reviewed[2]'),false);
    assert.equal(state('boxes[2][0].annotationMethod'),'COPIED_PENDING_REVIEW');
    assert.equal(state('boxes[2][0].identityConfidence'),'UNKNOWN');
    assert.equal(state('copyIdentityVerified[2]'),false);
  });
  it('can correct or erase a replicated athlete ID independently without altering other frames',async()=>{
    const {state}=await boot();
    state(source+'cameras[0]="STATIC";reviewed[0]=true;controls();$("copy").onclick();go(1);');
    assert.equal(state('boxes[1][0].athleteId'),'WR1');
    assert.equal(state('boxes[2][0].athleteId'),'WR1');
    // Simulate a human changing the copied ID on the visible per-box input.
    state('$("boxes").children[0].children[1].value="WR2";$("boxes").children[0].children[1].onchange();');
    assert.equal(state('boxes[1][0].athleteId'),'WR2');
    assert.equal(state('boxes[1][0].identityConfidence'),'UNKNOWN');
    assert.equal(state('boxes[2][0].athleteId'),'WR1');
    assert.equal(state('boxes[0][0].athleteId'),'WR1');
    state('cameras[1]="STATIC";copyVerified[1]=true;controls();$("confirm").onclick();');
    assert.equal(state('reviewed[1]'),false);
    state('copyIdentityVerified[1]=true;controls();$("confirm").onclick();');
    assert.equal(state('reviewed[1]'),true);
    assert.equal(state('boxes[1][0].identityConfidence'),'COACH_CONFIRMED');

    state('go(2);$("boxes").children[0].children[1].value="";$("boxes").children[0].children[1].onchange();');
    assert.equal(state('boxes[2][0].athleteId'),null);
    state('cameras[2]="STATIC";copyVerified[2]=true;controls();$("confirm").onclick();');
    assert.equal(state('reviewed[2]'),true,'no copied identity means no identity check is required');
    assert.equal(state('boxes[2][0].identityConfidence'),'UNKNOWN');
    assert.equal(state('boxes[1][0].athleteId'),'WR2');
  });
  it('rejects duplicated identities and makes edited verified copies pending again',async()=>{
    const {state}=await boot();
    state(source+'boxes[0].push({annotationId:"manual-2",athleteId:"WR2",identityConfidence:"COACH_CONFIRMED",visibility:"CLEAR",annotationMethod:"MANUAL",box:{x:0.6,y:0.3,width:0.1,height:0.2}});'
     +'cameras[0]="STATIC";reviewed[0]=true;controls();$("copy").onclick();go(1);');
    state('$("boxes").children[1].children[1].value="WR1";$("boxes").children[1].children[1].onchange();');
    assert.equal(state('boxes[1][1].athleteId'),'WR2');
    state('cameras[1]="STATIC";copyVerified[1]=true;copyIdentityVerified[1]=true;controls();$("confirm").onclick();');
    assert.equal(state('reviewed[1]'),true);
    state('$("boxes").children[0].children[1].value="WR3";$("boxes").children[0].children[1].onchange();');
    assert.equal(state('reviewed[1]'),false);
    assert.equal(state('boxes[1][0].annotationMethod'),'COPIED_PENDING_REVIEW');
    assert.equal(state('boxes[1][0].identityConfidence'),'UNKNOWN');
    assert.equal(state('copyIdentityVerified[1]'),false);
  });
  it('does not copy from a panning camera or overwrite reviewed/previously annotated frames',async()=>{
    const {state}=await boot();
    state(source+'cameras[0]="PAN";reviewed[0]=true;controls();$("copy").onclick();');
    assert.equal(state('boxes[1].length'),0);
    state('cameras[0]="STATIC";reviewed[0]=true;'
      +'boxes[2]=[{annotationId:"preserve",athleteId:null,identityConfidence:"UNKNOWN",'
      +'visibility:"CLEAR",annotationMethod:"MANUAL",box:{x:0.4,y:0.3,width:0.1,height:0.2}}];'
      +'reviewed[2]=true;cameras[3]="ZOOM";controls();$("copy").onclick();');
    assert.equal(state('boxes[2][0].annotationId'),'preserve');
    assert.equal(state('reviewed[2]'),true);
    assert.equal(state('boxes[3].length'),0);
    assert.equal(state('boxes[1][0].annotationMethod'),'COPIED_PENDING_REVIEW');
  });
});
