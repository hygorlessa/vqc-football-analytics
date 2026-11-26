#!/usr/bin/env python3
"""VQC 7.4.7 GOLD-blind offline coach role-review editor.

Only candidates retained by the frozen 7.4.6 field proposal are displayed.
All five physical DEVELOPMENT JPEGs are SHA-verified and embedded locally.
No model, automatic role inference, uploading, tracking or GOLD is involved.
"""
from __future__ import annotations
import argparse
import base64
import html as html_module
import importlib.util
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[1]

def load_contract():
    spec=importlib.util.spec_from_file_location(
        "vqc_747_editor_contract",ROOT/"scripts"/"vqc-role-review-contract-offline.py")
    assert spec is not None and spec.loader is not None
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

HTML=r"""<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>VQC 7.4.7 — revisão de papéis (offline)</title>
<style>
:root{font-family:system-ui,Arial,sans-serif;color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:#0a1421;color:#e7f2ff}
header{padding:14px 18px;background:#12243a;border-bottom:1px solid #37506b}
h1{font-size:20px;margin:0 0 7px}p{margin:5px 0;line-height:1.42}
small{color:#b9d0e4}button,select{font:inherit}
button,select{background:#183551;color:#e7f2ff;border:1px solid #5c89aa;border-radius:6px;padding:7px 9px}
button{cursor:pointer}button.active{background:#93ecd1;color:#092b2a;font-weight:700}
button:disabled{opacity:.4;cursor:default}
#layout{display:grid;grid-template-columns:minmax(0,1fr) 350px;gap:12px;padding:12px}
#stage{height:min(75vh,810px);min-height:420px;border:1px solid #6585a1;position:relative;
 background:#050d19;overflow:hidden;touch-action:none;cursor:crosshair}
#scene{height:100%;width:100%;transform-origin:0 0;display:block;touch-action:none}
.box{fill:rgba(244,192,94,.08);stroke:#f3be59;stroke-width:3;vector-effect:non-scaling-stroke;cursor:pointer}
.box.reviewed{stroke:#43d4ab}.box.selected{stroke:#fff;stroke-width:4}
#stage text{fill:#fff}aside{padding:14px;background:#12243a;border:1px solid #304962;border-radius:8px;overflow:auto}
#crop{width:100%;height:190px;background:#071321;border:1px solid #395c78;border-radius:5px}
.bar{display:flex;gap:8px;flex-wrap:wrap;padding:9px 12px}
.bar label{display:flex;align-items:center;gap:5px}
#roles{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:12px 0}
#roles button{min-height:42px}
#candidateInfo{word-break:break-word;font-size:13px;color:#cae0f1;margin:12px 0}
#state{padding:9px;background:#0c253a;border-left:3px solid #f3be59}
footer{padding:10px 15px;color:#bed3e7}
code{color:#a5f5e7}#list{max-height:160px;overflow:auto}
.list-item{display:block;width:100%;text-align:left;padding:4px 5px;margin:2px 0;font-size:11px}
.list-item.selected{background:#396c8d}
@media(max-width:900px){#layout{grid-template-columns:1fr}#stage{height:55vh;min-height:300px}}
</style></head><body>
<header><h1>VQC 7.4.7 — papéis visuais dos candidatos restantes</h1>
<p>Marque apenas o que está <strong>visualmente confirmado</strong>. O mesmo indivíduo pode aparecer em frames diferentes: <strong>não há propagação automática de papel ou identidade</strong>.</p>
<small>Offline e somente DEVELOPMENT; nenhum GOLD é carregado, nenhuma detecção será apagada. Atletas e desconhecidos são preservados na simulação.</small></header>
<div class="bar">
<label>Frame <select id="frames"></select></label>
<button id="previous">◀</button><button id="next">▶</button>
<label>Origem <select id="source"><option value="ALL">Todas</option><option value="NEW_TILE">Recortes adicionais</option><option value="BASELINE">Detector original</option></select></label>
<label>Zona <select id="zone"><option value="ALL">Campo e margem</option><option value="INSIDE_FIELD">Dentro</option><option value="BOUNDARY_REVIEW">Margem</option></select></label>
<label>Revisão <select id="filter"><option value="ALL">Todos</option><option value="UNREVIEWED">Ainda não revisados</option><option value="REVIEWED">Revisados</option></select></label>
<button id="minus">−</button><strong id="zoom">100%</strong><button id="plus">+</button><button id="fit">Enquadrar</button>
<button id="pan">Arrastar imagem</button>
</div>
<div id="layout">
<section><div id="stage"><svg id="scene" viewBox="0 0 __WIDTH__ __HEIGHT__" preserveAspectRatio="xMidYMid meet" aria-label="Frame privado com caixas, clique numa caixa para selecionar">
<image id="frameImage" x="0" y="0" width="__WIDTH__" height="__HEIGHT__"/>
<g id="overlays"></g></svg></div>
<p><small>Roda: zoom no cursor. Arraste usando o modo Arrastar imagem. Clique em uma caixa para classificá-la; teclas 1–4 ou 0 para revisão rápida.</small></p>
</section>
<aside>
<h2 style="font-size:17px;margin-top:0">Classificação humana</h2>
<svg id="crop" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" aria-label="Recorte ampliado da ocorrência">
<image id="cropImage" x="0" y="0" width="__WIDTH__" height="__HEIGHT__"/></svg>
<div id="candidateInfo">Clique em uma caixa para selecionar.</div>
<div id="roles">
<button data-role="ATHLETE">1 · Atleta</button>
<button data-role="OFFICIAL">2 · Árbitro</button>
<button data-role="TEAM_STAFF">3 · Staff/equipe</button>
<button data-role="OTHER_PERSON">4 · Outra pessoa</button>
<button data-role="UNKNOWN">0 · Incerto / abster</button>
<button id="unmark">Limpar marcação</button></div>
<p id="state">Revisão parcial permitida. Sem marcação significa desconhecido e preservado.</p>
<h3 style="font-size:14px">Ocorrências visíveis</h3><div id="list"></div>
<hr style="border-color:#38516a">
<label><input id="confirmed" type="checkbox"> Confirmo revisão visual manual individual, sem usar GOLD, sem atribuição automática por outro frame.</label>
<p><button id="export" disabled>Exportar revisão JSON privada</button></p>
<p id="notice" style="color:#fce0ad"></p>
</aside></div>
<footer><small>Todos os frames e caixas são locais e privados. O JSON exportado registra somente rótulos explicitamente marcados. Para validação de FP/TP, execute o benchmark separado depois.</small></footer>
<script>
"use strict";
const DATA=__DATA__;
const $=id=>document.getElementById(id);
const W=DATA.width,H=DATA.height,NS='http://www.w3.org/2000/svg';
const scene=$('scene'),stage=$('stage'),overlay=$('overlays'),crop=$('crop');
let fi=0,selected=null,zoom=1,tx=0,ty=0,pan=false,panStart=null;
const reviewed=new Map();
const key=(i,id)=>String(i)+':'+id;
function current(){return DATA.frames[fi];}
function filtered(){
 const frame=current();
 return frame.candidates.filter(c=>
   ($('source').value==='ALL'||c.sourceGroup===$('source').value)&&
   ($('zone').value==='ALL'||c.zone===$('zone').value)&&
   ($('filter').value==='ALL'||
    ($('filter').value==='REVIEWED')===reviewed.has(key(frame.index,c.detectionId))));
}
function sceneTransform(){
 scene.style.transform='translate('+tx+'px,'+ty+'px) scale('+zoom+')';
 $('zoom').textContent=Math.round(100*zoom)+'%';
}
function imageSource(){
 return current().jpeg;
}
function paint(){
 const frame=current();
 $('frameImage').setAttribute('href',imageSource());
 $('cropImage').setAttribute('href',imageSource());
 overlay.replaceChildren();
 for(const c of filtered()){
  const r=document.createElementNS(NS,'rect');
  for(const [name,value] of Object.entries({
    x:c.box.x*W,y:c.box.y*H,width:c.box.width*W,height:c.box.height*H
  }))r.setAttribute(name,String(value));
  r.setAttribute('class','box'+(reviewed.has(key(frame.index,c.detectionId))?' reviewed':'')+
    (selected===c.detectionId?' selected':''));
  const title=document.createElementNS(NS,'title');
  title.textContent=c.detectionId+' · '+c.zone+' · '+c.sourceGroup;
  r.append(title);
  r.addEventListener('click',e=>{e.stopPropagation();select(c.detectionId)});
  overlay.append(r);
 }
 const list=$('list');
 list.replaceChildren();
 for(const c of filtered()){
  const b=document.createElement('button');b.className='list-item'+
    (selected===c.detectionId?' selected':'');
  const label=reviewed.get(key(frame.index,c.detectionId))||'NÃO REVISADO';
  b.textContent=c.detectionId+' · '+c.zone+' · '+label;
  b.onclick=()=>{select(c.detectionId);zoomBox(c.box);};
  list.append(b);
 }
 renderSelection();
 const n=[...reviewed.keys()].length;
 const marked=[...reviewed.values()].filter(role=>role!=='UNKNOWN').length;
 $('state').textContent=DATA.frames.length+' frames · '+DATA.retainedCount+' candidatos do campo/margem · '+
   n+' marcações explícitas ('+marked+' papéis não incertos). '+
   'Não classificados permanecem preservados.';
 $('export').disabled=!$('confirmed').checked||n===0;
}
function select(id){selected=id;renderSelection();paint();}
function renderSelection(){
 const c=current().candidates.find(c=>c.detectionId===selected);
 if(!c){$('candidateInfo').textContent='Selecione uma ocorrência no campo ou na lista.';
  crop.setAttribute('viewBox','0 0 '+W+' '+H);return;}
 const b=c.box,padX=Math.max(b.width*2,.025),padY=Math.max(b.height,.035);
 const x=Math.max(0,(b.x-padX)*W),y=Math.max(0,(b.y-padY)*H);
 const w=Math.min(W-x,(b.width+2*padX)*W),h=Math.min(H-y,(b.height+2*padY)*H);
 crop.setAttribute('viewBox',[x,y,w,h].join(' '));
 $('candidateInfo').textContent='ID: '+c.detectionId+' · Frame '+current().index+
    ' · '+c.sourceGroup+' · '+c.zone+' · Score '+c.score.toFixed(3)+
    ' · Papel: '+(reviewed.get(key(current().index,c.detectionId))||'não revisado');
 const currentRole=reviewed.get(key(current().index,c.detectionId));
 document.querySelectorAll('[data-role]').forEach(btn=>
   btn.classList.toggle('active',btn.dataset.role===currentRole));
}
function zoomBox(b){
 const midx=(b.x+b.width/2)*W,midy=(b.y+b.height/2)*H;
 zoom=Math.max(zoom,4);tx=stage.clientWidth/2-midx*zoom;
 ty=stage.clientHeight/2-midy*zoom;sceneTransform();
}
function annotate(role){
 const c=current().candidates.find(c=>c.detectionId===selected);
 if(!c||!DATA.roles.includes(role))return;
 reviewed.set(key(current().index,c.detectionId),role);
 paint();
}
function resetMark(){
 if(!selected)return;
 reviewed.delete(key(current().index,selected));paint();
}
document.querySelectorAll('[data-role]').forEach(b=>
 b.onclick=()=>annotate(b.dataset.role));
$('unmark').onclick=resetMark;
function changeFrame(next){
 fi=Math.min(DATA.frames.length-1,Math.max(0,next));
 selected=null;zoom=1;tx=0;ty=0;sceneTransform();paint();
 $('frames').value=String(fi);
}
$('previous').onclick=()=>changeFrame(fi-1);
$('next').onclick=()=>changeFrame(fi+1);
DATA.frames.forEach((f,i)=>{
 const opt=document.createElement('option');opt.value=String(i);
 opt.textContent='Frame '+f.index+' ('+f.candidates.length+' candidatos)';
 $('frames').append(opt);
});
$('frames').onchange=()=>changeFrame(Number($('frames').value));
for(const id of ['source','zone','filter'])$(id).onchange=paint;
$('confirmed').onchange=paint;
function zoomAt(e,amount){
 const bounds=stage.getBoundingClientRect();
 const x=e.clientX-bounds.left,y=e.clientY-bounds.top;
 const next=Math.max(1,Math.min(14,zoom*amount));
 tx=x-(x-tx)*next/zoom;
 ty=y-(y-ty)*next/zoom;zoom=next;sceneTransform();
}
stage.addEventListener('wheel',e=>{e.preventDefault();zoomAt(e,e.deltaY<0?1.25:.8)},{passive:false});
$('plus').onclick=()=>{const r=stage.getBoundingClientRect();
 zoomAt({clientX:r.left+r.width/2,clientY:r.top+r.height/2},1.25)};
$('minus').onclick=()=>{const r=stage.getBoundingClientRect();
 zoomAt({clientX:r.left+r.width/2,clientY:r.top+r.height/2},.8)};
$('fit').onclick=()=>{zoom=1;tx=0;ty=0;sceneTransform()};
$('pan').onclick=()=>{
 pan=!pan;$('pan').classList.toggle('active',pan);
 stage.style.cursor=pan?'grab':'crosshair';
};
stage.onpointerdown=e=>{
 if(!pan||e.button!==0)return;
 panStart={x:e.clientX,y:e.clientY,tx,ty};stage.setPointerCapture(e.pointerId);
};
stage.onpointermove=e=>{
 if(!panStart)return;
 tx=panStart.tx+e.clientX-panStart.x;
 ty=panStart.ty+e.clientY-panStart.y;sceneTransform();
};
stage.onpointerup=e=>{panStart=null;if(stage.hasPointerCapture(e.pointerId))
 stage.releasePointerCapture(e.pointerId)};
stage.onpointercancel=()=>{panStart=null};
document.onkeydown=e=>{
 if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return;
 const roles={'1':'ATHLETE','2':'OFFICIAL','3':'TEAM_STAFF',
              '4':'OTHER_PERSON','0':'UNKNOWN'};
 if(roles[e.key]){annotate(roles[e.key]);e.preventDefault();}
 else if(e.key==='ArrowRight'){changeFrame(fi+1);}
 else if(e.key==='ArrowLeft'){changeFrame(fi-1);}
};
$('export').onclick=()=>{
 try{
  if(!$('confirmed').checked)throw Error('Confirme a revisão humana');
  const entries=[];
  for(const frame of DATA.frames)for(const c of frame.candidates){
   const role=reviewed.get(key(frame.index,c.detectionId));
   if(role)entries.push({frameIndex:frame.index,detectionId:c.detectionId,
                        role,method:'MANUAL_EXPLICIT'});
  }
  if(!entries.length)throw Error('Marque pelo menos um candidato');
  const result={
   contract:'VQC-7.4.7-HUMAN-ROLE-REVIEW-01',
   datasetSplit:'DEVELOPMENT',provenance:'PER_CANDIDATE_HUMAN_VISUAL_REVIEW',
   humanConfirmed:true,roleScope:'FIELD_AWARE_RETAINED_ONLY',
   sourceHashes:DATA.sourceHashes,entries
  };
  const blob=new Blob([JSON.stringify(result,null,2)+'\n'],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;
  a.download='vqc-clip024-human-role-review-747-001.json';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  $('notice').textContent='Revisão JSON exportada. Salve-a fora do Git e preserve o arquivo original.';
 }catch(error){$('notice').textContent=String(error.message||error);}
};
changeFrame(0);
</script></body></html>
"""

def generate(manifest_path:Path,polygon_path:Path,baseline_path:Path,
             tiled_path:Path,field_proposal_path:Path,out_html:Path):
    contract=load_contract()
    field,geom,manifest,polygon,baseline,tiled,proposal,hashes,eligible=contract.context(
        manifest_path,polygon_path,baseline_path,tiled_path,field_proposal_path)
    detector=contract.load("vqc_role_frames","detect-players-offline.py")
    tile_frames={f["frameIndex"]:f for f in tiled["frames"]}
    zone_frames={f["frameIndex"]:f for f in proposal["frames"]}
    frames=[]
    for mf in manifest["frames"]:
        i=mf["index"]
        raw=detector.verified_jpeg(manifest_path.parent,mf)
        if len(raw)>6_000_000:raise ValueError("FRAME_TOO_LARGE_FOR_PRIVATE_BROWSER")
        if geom.jpeg_size(raw)!=(polygon["imageWidth"],polygon["imageHeight"]):
            raise ValueError("FRAME_RESOLUTION_MISMATCH")
        zs={q["detectionId"]:q for q in zone_frames[i]["candidates"]}
        candidates=[]
        for det in tile_frames[i]["candidates"]:
            if (i,det["detectionId"]) not in eligible:continue
            q=zs[det["detectionId"]]
            candidates.append({"detectionId":det["detectionId"],"box":det["box"],
                "score":det["modelScore"],"sourceGroup":q["sourceGroup"],
                "zone":q["zone"]})
        frames.append({"index":i,"jpeg":"data:image/jpeg;base64,"+
             base64.b64encode(raw).decode("ascii"),"candidates":candidates})
    data={"sourceHashes":hashes,"frames":frames,
          "width":polygon["imageWidth"],"height":polygon["imageHeight"],
          "retainedCount":len(eligible),"roles":sorted(contract.ROLE_VALUES)}
    safe_json=json.dumps(data,ensure_ascii=True,separators=(",",":")).replace("<","\\u003c").replace(">","\\u003e")
    html=HTML.replace("__DATA__",safe_json).replace("__WIDTH__",str(data["width"])).replace("__HEIGHT__",str(data["height"]))
    with out_html.open("x",encoding="utf-8") as dest:dest.write(html)
    return {"status":"ROLE_EDITOR_READY_BLIND_TO_GOLD","outHtml":str(out_html),
            "frames":len(frames),"retainedCandidates":len(eligible),"goldLoaded":False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ("manifest","polygon","baseline","tiled","field-proposal","out-html"):
        p.add_argument("--"+name,required=True)
    p.add_argument("--development-confirmed",action="store_true")
    args=p.parse_args()
    try:
        if not args.development_confirmed:raise ValueError("DEVELOPMENT_CONFIRMATION_REQUIRED")
        contract=load_contract()
        geometry=contract.load("vqc_role_output_path","vqc-field-aware-geometry-offline.py")
        paths=[geometry.private_input(Path(getattr(args,name))) for name in
               ("manifest","polygon","baseline","tiled","field_proposal")]
        output=geometry.private_input(Path(args.out_html),exists=False)
        if output.exists() or output.suffix.lower()!=".html" or output in paths or not output.parent.is_dir():
            raise ValueError("NEW_PRIVATE_HTML_REQUIRED")
        print(json.dumps(generate(*paths,output),indent=2))
        return 0
    except Exception as exc:
        print("VQC_ROLE_EDITOR_BLOCKED: "+str(exc),file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())
