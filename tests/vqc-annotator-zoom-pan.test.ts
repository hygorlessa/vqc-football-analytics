/** Synthetic-only regression of the local GOLD annotator's zoom/pan coordinates.
 *  This test never starts a web server and never loads private frames or GOLD.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import path from 'node:path';

type Point={clientX:number;clientY:number};
type State={zoom:number;panX:number;panY:number;current:number;
  independentRevision:boolean;reviewed:boolean[];
  boxes:Array<Array<{annotationMethod:string;athleteId:string|null;
  box:{x:number;y:number;width:number;height:number}}>>};

function harness(seedGold?:unknown){
  const filename=path.resolve('scripts/annotate-players-offline.py');
  const source=readFileSync(filename,'utf8');
  const html=source.split('HTML = r"""')[1]?.split('"""')[0];
  assert.ok(html?.includes('<script>'), 'Annotator HTML must be available');
  const script=html.split('<script>')[1].split('</script>')[0]
    .replace('const TOKEN=__TOKEN__;', "const TOKEN='synthetic-token';");
  const handlers=new Map<string,(event:any)=>void>();
  const keys=new Map<string,(event:any)=>void>();
  const elements=new Map<string,any>();
  function element(id:string){
    if(elements.has(id))return elements.get(id);
    const node:any={
      id,value:'',checked:false,disabled:false,style:{},textContent:'',children:[] as any[],
      append(...items:any[]){this.children.push(...items);},
      replaceChildren(){this.children=[];},setAttribute(){},
      classList:{toggle(){}},addEventListener(type:string,fn:(event:any)=>void){
        handlers.set(id+':'+type,fn);
      }
    };
    elements.set(id,node);
    return node;
  }
  const context2d:any={
    setTransform(){},clearRect(){},save(){},restore(){},translate(){},scale(){},
    drawImage(){},strokeRect(){},setLineDash(){},fillText(){}
  };
  const canvas=element('canvas');
  canvas.width=300;canvas.height=150;
  canvas.getContext=()=>context2d;
  canvas.getBoundingClientRect=()=>({left:0,top:0,width:500,height:250});
  canvas.setPointerCapture=()=>{};
  const document:any={
    getElementById:element,createElement:(tag:string)=>element('created-'+tag+'-'+Math.random()),
    activeElement:{tagName:'BODY'},addEventListener(type:string,fn:(event:any)=>void){keys.set(type,fn);}
  };
  class FakeImage {
    naturalWidth=1000;naturalHeight=500;complete=true;
    onload?:()=>void;onerror?:()=>void;
    set src(_:string){this.onload?.();}
  }
  const manifest={snapId:'fake',analysisRunId:'fake',sourceVideoSha256:'0'.repeat(64),
    evidenceVersion:1,frames:[{index:0},{index:1},{index:2}]};
  const fakeWindow:any={confirm:()=>true,addEventListener(){}};
  const sandbox=vm.createContext({
    window:fakeWindow,document,Image:FakeImage,
    fetch:async(url:string)=>({ok:true,json:async()=>url==='/api/revision-seed'
      ?(seedGold?{mode:'INDEPENDENT_MANUAL_REVISION',gold:seedGold}:{mode:'BLANK'}):manifest}),
    console
  });
  vm.runInContext(script,sandbox,{timeout:3000});
  function state():State{
    return JSON.parse(JSON.stringify(vm.runInContext('({zoom,panX,panY,current,boxes,reviewed,independentRevision})',sandbox))) as State;
  }
  function fire(type:string,props:Record<string,unknown>={}){
    const handler=handlers.get('canvas:'+type);
    assert.ok(handler,'missing event listener '+type);
    handler({pointerId:1,clientX:250,clientY:125,button:0,deltaY:0,
      preventDefault(){},...props});
  }
  function click(id:string){
    const handler=element(id).onclick;
    assert.equal(typeof handler,'function','missing click handler '+id);
    handler();
  }
  function clientFromWorld(x:number,y:number):Point{
    const s=state();
    return {clientX:(x*s.zoom+s.panX)/2,clientY:(y*s.zoom+s.panY)/2};
  }
  return {state,fire,click,clientFromWorld,keys,elements,run:(code:string)=>vm.runInContext(code,sandbox)};
}
async function ready(seedGold?:unknown){
  const h=harness(seedGold);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.elements.get('view').style.aspectRatio,'1000 / 500');
  return h;
}

test('zoom around the cursor keeps the source-image coordinate stable',async()=>{
  const h=await ready();
  const anchor={clientX:240,clientY:110};
  const s0=h.state();
  const x0=(anchor.clientX*2-s0.panX)/s0.zoom;
  const y0=(anchor.clientY*2-s0.panY)/s0.zoom;
  h.fire('wheel',{...anchor,deltaY:-170});
  const s1=h.state();
  assert.ok(s1.zoom>1);
  assert.ok(Math.abs((anchor.clientX*2-s1.panX)/s1.zoom-x0)<1e-6);
  assert.ok(Math.abs((anchor.clientY*2-s1.panY)/s1.zoom-y0)<1e-6);
  assert.equal(h.elements.get('zoomReadout').textContent,Math.round(s1.zoom*100)+'%');
});

test('a box drawn after zoom is saved in original normalized image coordinates',async()=>{
  const h=await ready();
  h.click('zoomIn');
  const start=h.clientFromWorld(200,100);
  const end=h.clientFromWorld(300,200);
  h.fire('pointerdown',{...start,pointerId:42});
  h.fire('pointermove',{...end,pointerId:42});
  h.fire('pointerup',{...end,pointerId:42});
  const s=h.state();
  assert.equal(s.boxes[0].length,1);
  assert.deepEqual(s.boxes[0][0].box,{x:0.2,y:0.2,width:0.1,height:0.2});
});

test('pan changes viewport only and cannot accidentally add a box',async()=>{
  const h=await ready();
  h.click('zoomIn');
  h.click('zoomIn');
  h.click('panTool');
  const before=h.state();
  h.fire('pointerdown',{clientX:240,clientY:125});
  h.fire('pointermove',{clientX:210,clientY:110});
  h.fire('pointerup',{clientX:210,clientY:110});
  const after=h.state();
  assert.notEqual(after.panX,before.panX);
  assert.notEqual(after.panY,before.panY);
  assert.equal(after.boxes[0].length,0);
  h.click('drawTool');
  const a=h.clientFromWorld(400,170),b=h.clientFromWorld(470,230);
  h.fire('pointerdown',a);h.fire('pointermove',b);h.fire('pointerup',b);
  assert.deepEqual(h.state().boxes[0][0].box,{x:0.4,y:0.34,width:0.07,height:0.12});
});

test('touch pinch zoom does not create GOLD boxes',async()=>{
  const h=await ready();
  h.fire('pointerdown',{pointerId:1,clientX:100,clientY:100});
  h.fire('pointerdown',{pointerId:2,clientX:300,clientY:100});
  h.fire('pointermove',{pointerId:2,clientX:370,clientY:100});
  h.fire('pointerup',{pointerId:2,clientX:370,clientY:100});
  h.fire('pointerup',{pointerId:1,clientX:100,clientY:100});
  assert.ok(h.state().zoom>1);
  assert.equal(h.state().boxes[0].length,0);
});

test('same-size frame navigation preserves zoom and boxes are frame-specific',async()=>{
  const h=await ready();
  h.click('zoomIn');
  const before=h.state();
  h.click('next');
  const after=h.state();
  assert.equal(after.current,1);
  assert.equal(after.zoom,before.zoom);
  assert.equal(after.panX,before.panX);
  assert.equal(after.panY,before.panY);
  assert.equal(after.boxes[1].length,0);
  h.click('zoomReset');
  assert.equal(h.state().zoom,1);
  assert.equal(h.state().panX,0);
  assert.equal(h.state().panY,0);
});

test('zoom and panning never change existing manual annotations',async()=>{
  const h=await ready();
  h.fire('pointerdown',{clientX:100,clientY:60});
  h.fire('pointerup',{clientX:140,clientY:100});
  const original=h.state().boxes[0][0].box;
  h.click('zoomIn');
  h.click('zoomIn');
  h.click('panTool');
  h.fire('pointerdown',{clientX:250,clientY:120});
  h.fire('pointermove',{clientX:190,clientY:95});
  h.fire('pointerup',{clientX:190,clientY:95});
  h.click('zoomReset');
  assert.deepEqual(h.state().boxes[0][0].box,original);
});

test('serialized boxes always stay inside the image after rounding',async()=>{
  const h=await ready();
  h.fire('pointerdown',{clientX:418.2875,clientY:173.9815});
  h.fire('pointerup',{clientX:500,clientY:250});
  const box=h.state().boxes[0][0].box;
  assert.ok(box.x+box.width<=1);
  assert.ok(box.y+box.height<=1);
  assert.ok(box.width>0&&box.height>0);
});

test('cancelled drawing gesture does not persist an annotation',async()=>{
  const h=await ready();
  h.fire('pointerdown',{pointerId:11,clientX:120,clientY:80});
  h.fire('pointermove',{pointerId:11,clientX:150,clientY:110});
  h.fire('pointercancel',{pointerId:11,clientX:150,clientY:110});
  assert.equal(h.state().boxes[0].length,0);
});

function syntheticSeed(){
  function box(method:'MANUAL'|'COPIED_VERIFIED',src:number){
    return {
      annotationId:'synthetic-'+method+'-'+src,
      athleteId:'WR1',identityConfidence:'COACH_CONFIRMED',
      visibility:'CLEAR',annotationMethod:method,
      ...(method==='COPIED_VERIFIED'?{copiedFromFrameIndex:0}:{}),
      box:{x:0.1,y:0.1,width:0.1,height:0.2}
    };
  }
  return {version:'VQC-7.3.3-COACH-GOLD-01',frames:[
    {frameIndex:0,reviewStatus:'COACH_REVIEWED',cameraState:'STATIC',boxes:[box('MANUAL',0)]},
    {frameIndex:1,reviewStatus:'COACH_REVIEWED',cameraState:'STATIC',boxes:[box('COPIED_VERIFIED',1)]},
    {frameIndex:2,reviewStatus:'COACH_REVIEWED',cameraState:'STATIC',boxes:[box('COPIED_VERIFIED',2)]}
  ]};
}

test('seeded temporal editor preserves original manual frames but blocks copied frame approval',async()=>{
  const h=await ready(syntheticSeed());
  assert.equal(h.state().independentRevision,true);
  assert.equal(h.state().reviewed[0],true);
  assert.equal(h.state().reviewed[1],false);
  assert.equal(h.state().boxes[0][0].annotationMethod,'MANUAL');
  assert.equal(h.elements.get('copy').disabled,true);
  h.click('next');
  assert.equal(h.state().boxes[1][0].annotationMethod,'COPIED_PENDING_REVIEW');
  assert.equal(h.state().boxes[1][0].athleteId,'WR1');
  assert.equal(h.state().boxes[1][0].annotationMethod,'COPIED_PENDING_REVIEW');
  h.click('confirm');
  assert.equal(h.state().reviewed[1],false);
  assert.match(h.elements.get('msg').textContent,/caixas COPIADAS/);
});

test('redraw action removes copied box and only a manually drawn rectangle is confirmable',async()=>{
  const h=await ready(syntheticSeed());
  h.click('next');
  const row=h.elements.get('boxes').children[0];
  const btn=row.children[2];
  assert.match(btn.textContent,/Redesenhar manualmente/);
  btn.onclick();
  assert.equal(h.elements.get('athlete').value,'WR1');
  assert.equal(h.state().boxes[1].length,0);
  const a=h.clientFromWorld(230,100),b=h.clientFromWorld(350,260);
  h.fire('pointerdown',a);h.fire('pointermove',b);h.fire('pointerup',b);
  assert.equal(h.state().boxes[1][0].annotationMethod,'MANUAL');
  assert.equal(h.state().boxes[1][0].athleteId,'WR1');
  assert.deepEqual(h.state().boxes[1][0].box,{x:0.23,y:0.2,width:0.12,height:0.32});
  h.click('confirm');
  assert.equal(h.state().reviewed[1],true);
  // Following frame remains copied and not reviewed; no automatic promotion.
  assert.equal(h.state().boxes[2][0].annotationMethod,'COPIED_PENDING_REVIEW');
  assert.equal(h.state().reviewed[2],false);
});

test('independent mode never enables the copy action',async()=>{
  const h=await ready(syntheticSeed());
  h.click('copy');
  assert.equal(h.state().boxes[1][0].annotationMethod,'COPIED_PENDING_REVIEW');
  assert.equal(h.state().reviewed[1],false);
});
