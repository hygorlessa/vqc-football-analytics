#!/usr/bin/env python3
"""VQC 7.4.6: offline field-polygon editor for a SHA-verified static DEVELOPMENT frame.

Generate a single local HTML with embedded JPEG and click-to-place vertices.
Does not inspect detector output or GOLD; manual polygon stays in Downloads.
"""
from __future__ import annotations
import argparse
import base64
import hashlib
from html import escape as html_escape
import importlib.util
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[1]
def core():
    spec=importlib.util.spec_from_file_location("vqc_field_editor_geometry",ROOT/"scripts"/"vqc-field-aware-geometry-offline.py")
    assert spec and spec.loader
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

HTML = r"""<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<title>VQC 7.4.6 — demarcação manual do campo</title>
<style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,Arial,sans-serif}
*{box-sizing:border-box}body{margin:0;background:#0b1626;color:#edf5ff}
header{padding:12px 18px;background:#14263b;border-bottom:1px solid #2b435c}
h1{font-size:19px;margin:0 0 7px}p{margin:6px 0;line-height:1.5}
small{color:#bad0e2}button,input,textarea{font:inherit}
button{border:1px solid #86b7d8;background:#d8ecff;color:#08233b;padding:8px 11px;border-radius:6px;cursor:pointer}
button:disabled{opacity:.4;cursor:not-allowed}
button.active{background:#ffda84;color:#392000}
input[type=number]{width:70px;padding:7px;background:#14263b;color:white;border:1px solid #7794ac}
textarea{width:100%;max-width:550px;background:#14263b;color:white;border:1px solid #7794ac;border-radius:5px;padding:7px}
.controls{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin:12px}
#stage{height:min(68vh,780px);min-height:360px;margin:10px 12px;border:2px solid #64819c;
 overflow:hidden;position:relative;background:#030b14;touch-action:none;cursor:crosshair}
#canvas{width:100%;height:100%;display:block;transform-origin:0 0;touch-action:none}
#field{fill:rgba(31,197,119,.12);stroke:#22e3a7;stroke-width:3;stroke-linejoin:round}
#margin{fill:none;stroke:#ffc46f;opacity:.30;stroke-linejoin:round}
.vertex{fill:#fff;border:0;stroke:#00392d;stroke-width:2;cursor:grab}
#status{padding:10px 12px;margin:10px 12px;border-left:4px solid #ffc46f;background:#1b3048}
#notice{margin:10px 12px;color:#ffd891}
#export{background:#95ebd0}
footer{padding:4px 14px 20px}
</style></head><body>
<header><h1>VQC 7.4.6 — Field-Aware Selection (DEVELOPMENT)</h1>
<p>Demarque <strong>todo o campo de jogo visível</strong> (entre as linhas de limite, incluindo end zones). Não use as caixas do detector nem o GOLD para ajustar o polígono. <strong>Câmera estática confirmada pelo treinador.</strong></p>
<small>Imagem e polígono são privados. Nenhum dado é enviado pela rede. Este desenho não exclui caixas e não determina quem é atleta ou árbitro.</small>
</header>
<div class="controls">
<button id="draw" class="active">Desenhar / mover vértices</button>
<button id="pan">Arrastar imagem</button>
<button id="undo">Desfazer ponto</button>
<button id="clear">Limpar</button>
<button id="fit">Enquadrar</button>
<button id="minus">−</button><strong id="zoom">100%</strong><button id="plus">+</button>
<label>Margem de segurança <input id="marginInput" type="number" min="0" max="120" step="1" value="24"> px</label>
</div>
<div id="stage">
<svg id="canvas" viewBox="0 0 __WIDTH__ __HEIGHT__" preserveAspectRatio="xMidYMid meet" aria-label="Frame de referência SHA verificado; clique para inserir os pontos">
<image href="data:image/jpeg;base64,__JPEG__" x="0" y="0" width="__WIDTH__" height="__HEIGHT__" />
<polygon id="margin" points=""/><polygon id="field" points=""/>
<g id="vertices"></g>
</svg></div>
<div id="status">Clique para adicionar no mínimo quatro pontos ao redor do campo. Pode arrastar os pontos depois. Para navegar, use Arrastar imagem ou a roda do mouse para zoom.</div>
<div class="controls">
<label><input type="checkbox" id="confirmed"> Confirmo que a câmera permanece estática nestes frames e que o polígono foi revisado sem referência ao GOLD</label>
</div>
<div class="controls"><label>Observações (opcional) <textarea id="notes" maxlength="280" rows="2" placeholder="Ex.: limites visíveis, câmera fixa, área parcialmente fora da imagem"></textarea></label>
<button id="export" disabled>Exportar polígono JSON</button></div>
<p id="notice"></p>
<footer><small>Fonte: __META_LABEL__. Este HTML contém JPEG incorporado e não deve ser enviado ao Git. Download do JSON depende da ação de exportar.</small></footer>
<script>
"use strict";
const META=__META__;
const svg=document.getElementById('canvas');
const stage=document.getElementById('stage');
const field=document.getElementById('field');
const marginShape=document.getElementById('margin');
const handles=document.getElementById('vertices');
const status=document.getElementById('status');
const $=(id)=>document.getElementById(id);
let points=[],zoom=1,panX=0,panY=0,mode='draw',moving=-1,panning=false,start=null;
const NS='http://www.w3.org/2000/svg';
function position(event){
 const m=svg.getScreenCTM();
 if(!m)throw Error('Transformação SVG indisponível');
 const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(m.inverse());
 return [p.x,p.y];
}
function validPosition(p){
 return p[0]>=0&&p[0]<=META.width&&p[1]>=0&&p[1]<=META.height;
}
function render(){
 const vertices=points.map(p=>p.join(',')).join(' ');
 field.setAttribute('points',vertices);marginShape.setAttribute('points',vertices);
 marginShape.setAttribute('stroke-width',String(2*Number($('marginInput').value||0)));
 handles.replaceChildren();
 points.forEach((p,i)=>{
  const c=document.createElementNS(NS,'circle');
  c.setAttribute('cx',String(p[0]));c.setAttribute('cy',String(p[1]));
  c.setAttribute('r',String(7/zoom));c.setAttribute('class','vertex');
  c.dataset.vertex=String(i);
  const t=document.createElementNS(NS,'title');t.textContent='Vértice '+(i+1);c.append(t);
  handles.append(c);
 });
 const count=points.length;
 status.textContent=count+' pontos · Zoom '+Math.round(zoom*100)+'%. '+
   (count<4?'Adicione pelo menos quatro vértices.':
   'Revise o contorno, sua margem de segurança e confirme a câmera estática.');
 const valid=count>=4&&count<=16&&$('confirmed').checked&&
   Number.isFinite(Number($('marginInput').value))&&
   Number($('marginInput').value)>=0&&Number($('marginInput').value)<=120;
 $('export').disabled=!valid;
 $('zoom').textContent=Math.round(zoom*100)+'%';
}
function updateTransform(){
 svg.style.transform='translate('+panX+'px,'+panY+'px) scale('+zoom+')';
 render();
}
function setMode(value){
 mode=value;
 $('draw').classList.toggle('active',mode==='draw');
 $('pan').classList.toggle('active',mode==='pan');
 stage.style.cursor=mode==='draw'?'crosshair':'grab';
}
$('draw').onclick=()=>setMode('draw');$('pan').onclick=()=>setMode('pan');
$('undo').onclick=()=>{points.pop();render();};
$('clear').onclick=()=>{points=[];render();};
$('fit').onclick=()=>{zoom=1;panX=0;panY=0;updateTransform();};
function zoomAt(clientX,clientY,value){
 const next=Math.min(12,Math.max(1,zoom*value));
 const r=stage.getBoundingClientRect(),cx=clientX-r.left,cy=clientY-r.top;
 const x=(cx-panX)/zoom,y=(cy-panY)/zoom;
 panX=cx-x*next;panY=cy-y*next;zoom=next;updateTransform();
}
$('plus').onclick=()=>{const r=stage.getBoundingClientRect();zoomAt(r.left+r.width/2,r.top+r.height/2,1.25);};
$('minus').onclick=()=>{const r=stage.getBoundingClientRect();zoomAt(r.left+r.width/2,r.top+r.height/2,.8);};
stage.onwheel=(e)=>{e.preventDefault();zoomAt(e.clientX,e.clientY,e.deltaY<0?1.2:1/1.2);};
$('marginInput').oninput=render;$('confirmed').onchange=render;
stage.onpointerdown=(e)=>{
 if(e.button!==0)return;
 if(mode==='pan'){
  panning=true;start={x:e.clientX,y:e.clientY,panX,panY};
 }else if(e.target.dataset?.vertex!==undefined){
  moving=Number(e.target.dataset.vertex);
 }else if(points.length<16){
  const p=position(e);
  if(validPosition(p)){points.push(p);render();}
 }
 stage.setPointerCapture(e.pointerId);
};
stage.onpointermove=(e)=>{
 if(panning&&start){panX=start.panX+e.clientX-start.x;
                    panY=start.panY+e.clientY-start.y;updateTransform();}
 else if(moving>=0){const p=position(e);
  if(validPosition(p)){points[moving]=p;render();}
 }
};
stage.onpointerup=(e)=>{moving=-1;panning=false;start=null;
 if(stage.hasPointerCapture(e.pointerId))stage.releasePointerCapture(e.pointerId);};
stage.onpointercancel=()=>{moving=-1;panning=false;start=null;};
function intersects(a,b,c,d){
 const cross=(x,y,z)=>(y[0]-x[0])*(z[1]-x[1])-(y[1]-x[1])*(z[0]-x[0]);
 const on=(x,y,z)=>Math.abs(cross(x,y,z))<1e-9&&
  z[0]>=Math.min(x[0],y[0])-1e-9&&z[0]<=Math.max(x[0],y[0])+1e-9&&
  z[1]>=Math.min(x[1],y[1])-1e-9&&z[1]<=Math.max(x[1],y[1])+1e-9;
 const p=cross(a,b,c),q=cross(a,b,d),r=cross(c,d,a),s=cross(c,d,b);
 return (p*q<0&&r*s<0)||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
}
function validatePolygon(polygon){
 const n=polygon.length;
 if(n<4||n>16)throw Error('Use entre quatro e dezesseis vértices');
 const unique=new Set(polygon.map(p=>p.map(n=>n.toFixed(7)).join(',')));
 if(unique.size!==n)throw Error('Há vértices duplicados');
 for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
  if(j===i+1||(i===0&&j===n-1))continue;
  if(intersects(polygon[i],polygon[(i+1)%n],polygon[j],polygon[(j+1)%n]))
   throw Error('O polígono se cruza. Mova os vértices');
 }
 const area=Math.abs(polygon.reduce((a,p,i)=>{
  const q=polygon[(i+1)%n];return a+p[0]*q[1]-q[0]*p[1];
 },0))/2;
 if(area<.015)throw Error('Área muito pequena. Inclua o campo inteiro');
}
$('export').onclick=()=>{
 try{
  if(!$('confirmed').checked)throw Error('Confirme câmera estática');
  const polygon=points.map(p=>[
    Number((p[0]/META.width).toFixed(7)),
    Number((p[1]/META.height).toFixed(7))
  ]);
  validatePolygon(polygon);
  const polygonDocument={
   contract:'VQC-7.4.6-MANUAL-FIELD-POLYGON-01',
   datasetSplit:'DEVELOPMENT',cameraState:'STATIC_HUMAN_CONFIRMED',
   snapId:META.snapId,analysisRunId:META.analysisRunId,
   evidenceVersion:META.evidenceVersion,sourceVideoSha256:META.sourceVideoSha256,
   referenceFrameIndex:0,referenceFrameSha256:META.referenceFrameSha256,
   manifestSha256:META.manifestSha256,imageWidth:META.width,imageHeight:META.height,
   polygonNormalized:polygon,marginPx:Number($('marginInput').value),
   boundaryAnchor:'BOX_BOTTOM_CENTER',reviewerConfirmed:true,
   notes:$('notes').value
  };
  const blob=new Blob([JSON.stringify(polygonDocument,null,2)+'\n'],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;
  a.download='vqc-clip024-field-polygon-manual-001.json';
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  $('notice').textContent='Arquivo JSON exportado. Mantenha-o privado. O desenho original não foi alterado.';
 }catch(error){$('notice').textContent=String(error.message||error);}
};
render();
</script></body></html>
"""

def generate(manifest_path:Path, output:Path):
    geometry=core()
    validator=geometry.helper("vqc_field_image","detect-players-offline.py")
    manifest,mh=geometry.checked_manifest(manifest_path)
    frame=manifest["frames"][0]
    raw=validator.verified_jpeg(manifest_path.parent,frame)
    if len(raw)>6_000_000:raise ValueError("FRAME_TOO_LARGE_FOR_OFFLINE_HTML")
    width,height=geometry.jpeg_size(raw)
    metadata={
        "snapId":manifest["snapId"],"analysisRunId":manifest["analysisRunId"],
        "evidenceVersion":manifest["evidenceVersion"],
        "sourceVideoSha256":manifest["sourceVideoSha256"],
        "manifestSha256":mh,"referenceFrameSha256":frame["sha256"],
        "width":width,"height":height
    }
    embedded=json.dumps(metadata,ensure_ascii=True).replace("<","\\u003c").replace(">","\\u003e")
    html=(HTML.replace("__WIDTH__",str(width)).replace("__HEIGHT__",str(height))
           .replace("__JPEG__",base64.b64encode(raw).decode("ascii"))
           .replace("__META_LABEL__",html_escape(manifest["snapId"],quote=True))
           .replace("__META__",embedded))
    with output.open("x",encoding="utf-8") as file:
        file.write(html)
    return {"status":"FIELD_POLYGON_EDITOR_READY_OFFLINE_ONLY","outHtml":str(output),
            "referenceFrame":0,"width":width,"height":height,
            "manifestSha256":mh,"exportOnlyOnUserClick":True}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--manifest",required=True)
    p.add_argument("--out-html",required=True)
    p.add_argument("--static-camera-confirmed",action="store_true")
    p.add_argument("--development-confirmed",action="store_true")
    args=p.parse_args()
    try:
        if not args.static_camera_confirmed or not args.development_confirmed:
            raise ValueError("DEVELOPMENT_AND_STATIC_CAMERA_CONFIRMATION_REQUIRED")
        geometry=core()
        manifest=geometry.private_input(Path(args.manifest))
        target=geometry.private_input(Path(args.out_html),exists=False)
        if (target.suffix.lower()!=".html" or target.exists() or
            target==manifest or not target.parent.is_dir()):
            raise ValueError("NEW_PRIVATE_HTML_OUTPUT_REQUIRED")
        print(json.dumps(generate(manifest,target),indent=2))
        return 0
    except Exception as error:
        print("VQC_FIELD_EDITOR_BLOCKED: "+str(error),file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())
