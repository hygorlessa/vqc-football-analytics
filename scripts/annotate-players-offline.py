#!/usr/bin/env python3
"""VQC 7.3.3 local-only blinded coach annotation UI. No cloud, no external scripts."""
import argparse
import hashlib
import http.server
import json
import pathlib
import secrets
import socket
import threading
import webbrowser

from importlib.util import module_from_spec, spec_from_file_location

HERE = pathlib.Path(__file__).resolve().parent
spec = spec_from_file_location("vqc_local_detector_util", HERE / "detect-players-offline.py")
detector = module_from_spec(spec)
spec.loader.exec_module(detector)

HTML = r"""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>VQC · Anotação humana offline</title>
<style>
body{background:#111827;color:#eef2ff;font-family:system-ui,sans-serif;margin:0}
main{max-width:1100px;margin:0 auto;padding:16px}h1{font-size:21px}
p,small{color:#cbd5e1}#view{width:100%;aspect-ratio:16/9;overflow:hidden;position:relative;background:#172034;border:1px solid #475569;border-radius:6px;touch-action:none}
canvas{display:block;width:100%;height:100%;touch-action:none;cursor:crosshair}
canvas.pan-mode{cursor:grab}canvas.panning{cursor:grabbing}
.toolbar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:10px 0}
.toolbar button[aria-pressed="true"]{background:#bae6fd;font-weight:700}
#zoomReadout{min-width:5ch;text-align:center;font-variant-numeric:tabular-nums}
.hint{font-size:13px;color:#cbd5e1;margin:6px 0 10px}
fieldset{border:1px solid #374151;border-radius:8px;margin:12px 0;padding:12px}
label{display:inline-block;margin:5px}input,select,button{font-size:15px;padding:8px;border-radius:6px;border:1px solid #475569;background:#f8fafc;color:#111827}
button{cursor:pointer;margin:4px}button:disabled{opacity:.5}#msg{white-space:pre-wrap;color:#fdba74}
#boxes button{font-size:12px;padding:4px}#boxes{display:flex;flex-direction:column;gap:6px}
#boxes>div{padding:5px;border:1px solid #475569;border-radius:6px}
#boxes input{max-width:150px;font-size:13px;padding:5px}
.copy-note{color:#fdba74;font-size:13px}
button.primary{background:#bae6fd}#counter{font-weight:bold}
</style></head><body><main>
<h1>VQC · Gold Label Humano | Desenvolvimento</h1>
<p>Somente neste computador (127.0.0.1). Não veja as predições do detector antes de anotar. Arraste um retângulo sobre cada pessoa visível no quadro. Confirme também quadros vazios. Não use filmes HOLDOUT.</p>
<p id="revisionBanner" class="copy-note" style="display:none">REVISÃO TEMPORAL INDEPENDENTE: o frame 0 MANUAL está preservado. Caixas copiadas dos demais frames NÃO aparecem sobre a imagem e NÃO podem ser confirmadas como manuais. Clique em "Redesenhar" na lista, identifique o mesmo atleta e desenhe a nova caixa sobre o JPEG. Nenhuma caixa copiada será aceita no GOLD final.</p>
<div><button id="prev">◀ Anterior</button> <span id="counter"></span> <button id="next">Próximo ▶</button></div>
<div class="toolbar" aria-label="Navegação da imagem">
 <button id="drawTool" type="button" aria-pressed="true" title="Arraste para desenhar uma caixa">✏ Desenhar caixa</button>
 <button id="panTool" type="button" aria-pressed="false" title="Arraste para mover a imagem ampliada">✋ Mover imagem</button>
 <button id="zoomOut" type="button" title="Diminuir o zoom">−</button>
 <output id="zoomReadout" aria-live="polite" aria-label="Nível de zoom">100%</output>
 <button id="zoomIn" type="button" title="Aumentar o zoom">+</button>
 <button id="zoomReset" type="button" title="Restaurar enquadramento">Ajustar 100%</button>
</div>
<p class="hint">Roda do mouse: zoom no ponto indicado (100%–1200%). Para deslocar: selecione Mover imagem, segure Espaço e arraste, ou use o botão do meio. No celular: gesto de pinça para ampliar, Mover imagem para arrastar. Volte a Desenhar caixa para marcar o atleta.</p>
<div id="view"><canvas id="canvas" aria-label="Frame do vídeo para anotação de atletas"></canvas></div>
<fieldset><legend>Anotação do próximo retângulo</legend>
<label>ID do atleta (opcional, apenas se for realmente o mesmo): <input id="athlete" placeholder="ex.: WR_A ou vazio"></label>
<label>Visibilidade: <select id="visibility"><option>CLEAR</option><option>PARTIAL</option><option>HEAVILY_OCCLUDED</option></select></label>
<label>Câmera: <select id="camera"><option>UNKNOWN</option><option>STATIC</option><option>PAN</option><option>ZOOM</option><option>CUT</option></select></label>
<p><small>ID em branco significa identidade DESCONHECIDA. O retângulo é uma observação humana, não uma classificação tática.</small></p>
<div id="boxes"></div>
<button id="confirm" class="primary">Confirmar revisão deste quadro</button>
<fieldset><legend>Reutilizar alinhamento estático — opcional</legend>
<p><small>Desenhe e confirme um frame com câmera STATIC. Replique as posições E os IDs dos atletas como rascunho nos quadros vazios. Cada identidade copiada é apenas uma SUGESTÃO até sua confirmação humana naquele quadro. Confira o jogador, reposicione/redesenhe quando necessário e confirme cada quadro; copiar não prova ausência de motion.</small></p>
<button id="copy" type="button">Replicar caixas para os demais frames vazios</button>
<p class="copy-note" id="copyStatus"></p>
<label id="copyCheckRow" style="display:none"><input type="checkbox" id="copyVerified"> Conferi visualmente TODAS as caixas copiadas neste frame; geometria, pessoas e câmera estão corretas.</label>
<label id="copyIdentityCheckRow" style="display:none"><input type="checkbox" id="copyIdentityVerified"> Conferi individualmente os IDs copiados neste frame e confirmei que correspondem aos MESMOS atletas; corrigi ou apaguei IDs incertos.</label>
</fieldset>
</fieldset>
<fieldset><legend>Fechamento do lote</legend>
<label>Identificação do revisor: <input id="reviewer" placeholder="ex.: staff-01"></label>
<button id="save" class="primary">Salvar GOLD JSON local (todos os quadros revisados)</button>
<p id="msg"></p></fieldset>
</main><script>
'use strict';
const TOKEN=__TOKEN__;
let manifest=null,current=0,image=new Image(),drag=null,nextAnnotation=1;
let reviewed=[],boxes=[],cameras=[],copyVerified=[],copyIdentityVerified=[];
let independentRevision=false;
const canvas=document.getElementById('canvas'),ctx=canvas.getContext('2d');
const $=id=>document.getElementById(id);
const MIN_ZOOM=1,MAX_ZOOM=12;
let zoom=1,panX=0,panY=0,tool='draw',spacePan=false,loaded=false;
let action=null,origin=null,pinch=null,requestId=0;
const pointers=new Map();
function cbox(x,y,w,h){
 // Round corners, not x and width independently: a box at the image edge
 // must remain inside [0,1] even after six-decimal serialization.
 const x0=clamp(+x.toFixed(6),0,1),y0=clamp(+y.toFixed(6),0,1);
 const x1=clamp(+(x+w).toFixed(6),x0,1),y1=clamp(+(y+h).toFixed(6),y0,1);
 return {x:x0,y:y0,width:+(x1-x0).toFixed(6),height:+(y1-y0).toFixed(6)};
}
function clamp(n,min,max){return Math.min(max,Math.max(min,n))}
function clampPan(){
 panX=clamp(panX,canvas.width*(1-zoom),0);
 panY=clamp(panY,canvas.height*(1-zoom),0);
}
function canvasPoint(e){
 const rect=canvas.getBoundingClientRect();
 return {x:(e.clientX-rect.left)*canvas.width/rect.width,
         y:(e.clientY-rect.top)*canvas.height/rect.height};
}
function worldPoint(p){
 return {x:clamp((p.x-panX)/zoom,0,canvas.width),
         y:clamp((p.y-panY)/zoom,0,canvas.height)};
}
function changeZoom(next,anchor,worldAnchor){
 if(!loaded)return;
 const newZoom=clamp(next,MIN_ZOOM,MAX_ZOOM);
 const world=worldAnchor||worldPoint(anchor);
 zoom=newZoom;
 panX=anchor.x-world.x*zoom;
 panY=anchor.y-world.y*zoom;
 clampPan();paint();updateZoomControls();
}
function zoomCenter(factor){
 changeZoom(zoom*factor,{x:canvas.width/2,y:canvas.height/2});
}
function updateZoomControls(){
 $('zoomReadout').textContent=Math.round(zoom*100)+'%';
 $('zoomIn').disabled=zoom>=MAX_ZOOM;
 $('zoomOut').disabled=zoom<=MIN_ZOOM;
 $('drawTool').setAttribute('aria-pressed',String(tool==='draw'));
 $('panTool').setAttribute('aria-pressed',String(tool==='pan'));
 canvas.classList.toggle('pan-mode',tool==='pan'||spacePan);
 canvas.classList.toggle('panning',!!action&&action.mode==='pan');
}
function paint(){
 if(!loaded||!image.complete||!image.naturalWidth)return;
 ctx.setTransform(1,0,0,1,0,0);
 ctx.clearRect(0,0,canvas.width,canvas.height);
 ctx.save();
 ctx.translate(panX,panY);ctx.scale(zoom,zoom);
 ctx.imageSmoothingEnabled=true;
 ctx.imageSmoothingQuality='high';
 ctx.drawImage(image,0,0,canvas.width,canvas.height);
 const cssScale=canvas.width/Math.max(1,canvas.getBoundingClientRect().width);
 ctx.lineWidth=Math.max(.75,2*cssScale/zoom);
 for(const item of boxes[current]){
   // Avoid geometry anchoring bias: copied boxes are only pending tasks, never
   // displayed over the unmodified JPEG during independent temporal revision.
   if(independentRevision&&item.annotationMethod?.startsWith('COPIED_'))continue;
   const b=item.box;
   ctx.strokeStyle=item.annotationMethod==='COPIED_PENDING_REVIEW'?'#fb923c':'#facc15';
   ctx.setLineDash(item.annotationMethod==='COPIED_PENDING_REVIEW'?[8*cssScale/zoom,5*cssScale/zoom]:[]);
   ctx.strokeRect(b.x*canvas.width,b.y*canvas.height,b.width*canvas.width,b.height*canvas.height);
   ctx.setLineDash([]);
   ctx.font=Math.max(12,13*cssScale/zoom)+'px sans-serif';
   ctx.fillStyle='#facc15';
   ctx.fillText(item.athleteId||'?',b.x*canvas.width,Math.max(13*cssScale/zoom,b.y*canvas.height-3*cssScale/zoom));
 }
 if(drag){ctx.strokeStyle='#4ade80';ctx.setLineDash([]);
   ctx.strokeRect(drag.x,drag.y,drag.w,drag.h);}
 ctx.restore();
}
function controls(){
 $('counter').textContent='Quadro '+(current+1)+' / '+manifest.frames.length+' · '+reviewed.filter(Boolean).length+' revisados';
 $('prev').disabled=current===0;$('next').disabled=current===manifest.frames.length-1;
 $('confirm').textContent=reviewed[current]?'Revisado ✓ (reconfirmar)':'Confirmar revisão deste quadro';
 $('camera').value=cameras[current];
 $('copy').disabled=independentRevision||!reviewed[current]||cameras[current]!=='STATIC'||boxes[current].length===0;
 $('copy').style.display=independentRevision?'none':'';
 $('copyCheckRow').style.display=independentRevision?'none':'';
 $('copyIdentityCheckRow').style.display=independentRevision?'none':'';
 const pending=boxes[current].filter(b=>b.annotationMethod?.startsWith('COPIED_')).length;
 $('counter').textContent='Quadro '+(current+1)+' / '+manifest.frames.length+' · '+reviewed.filter(Boolean).length+' revisados'
   +(independentRevision?' · '+pending+' caixas copiadas para REDESENHAR':'');

 const hasCopies=boxes[current].some(b=>b.annotationMethod?.startsWith('COPIED_'));
 $('copyCheckRow').style.display=!independentRevision&&hasCopies?'block':'none';
 const copiedWithIds=boxes[current].some(b=>b.annotationMethod?.startsWith('COPIED_')&&b.athleteId);
 $('copyIdentityCheckRow').style.display=!independentRevision&&copiedWithIds?'block':'none';
 $('copyVerified').checked=copyVerified[current]||false;
 $('copyIdentityVerified').checked=copyIdentityVerified[current]||false;
 $('copyStatus').textContent=independentRevision
   ?'MODO MANUAL: caixas copiadas são apenas uma lista de tarefas. Remova cada cópia pelo botão REDESENHAR e marque a pessoa no próprio frame, com zoom.'
   :hasCopies?'CAIXAS E IDs COPIADOS COMO RASCUNHO: confira cada jogador e ID neste quadro antes de confirmar. Corrija ou apague IDs incertos.':'Ao copiar, posições e IDs acompanham como rascunhos; a identidade só é confirmada por você em cada frame.';
 const list=$('boxes');list.replaceChildren();
 boxes[current].forEach((a,i)=>{
   const wrap=document.createElement('div');
   const tag=document.createElement('span');
   tag.textContent='Caixa '+(i+1)+(a.annotationMethod?.startsWith('COPIED_')?' · CÓPIA':' · MANUAL')+' · ';
   const input=document.createElement('input');
   input.placeholder='ID humano ou vazio';input.value=a.athleteId||'';
   input.setAttribute('aria-label','ID do atleta na caixa '+(i+1));
   input.onchange=()=>{
     const raw=input.value.trim();
     if(raw.length>80||(raw&&boxes[current].some((other,j)=>j!==i&&other.athleteId===raw))){
       $('msg').textContent='ID inválido/duplicado. Corrija a identificação.';input.value=a.athleteId||'';return;
     }
     a.athleteId=raw||null;
     const isCopied=a.annotationMethod?.startsWith('COPIED_');
     if(isCopied)a.annotationMethod='COPIED_PENDING_REVIEW';
     a.identityConfidence=isCopied?'UNKNOWN':raw?'COACH_CONFIRMED':'UNKNOWN';
     reviewed[current]=false;copyVerified[current]=false;copyIdentityVerified[current]=false;
     controls();paint();
   };
   const btn=document.createElement('button');
   btn.textContent=independentRevision&&a.annotationMethod?.startsWith('COPIED_')
     ?'Redesenhar manualmente '+(i+1):'Excluir e redesenhar '+(i+1);
   btn.onclick=()=>{
     // A copied identity is only a proposed label. Re-enter it only by drawing
     // a fresh box over the unmodified frame and visually verifying the player.
     if(independentRevision&&a.annotationMethod?.startsWith('COPIED_')){
       $('athlete').value=a.athleteId||'';
       $('visibility').value=a.visibility;
       tool='draw';updateZoomControls();
       $('msg').textContent='Cópia removida. Identifique o atleta visualmente e DESENHE uma caixa nova; o ID é apenas sugestão e pode ser apagado.';
     }
     boxes[current].splice(i,1);
     reviewed[current]=false;copyVerified[current]=false;copyIdentityVerified[current]=false;
     controls();paint();
   };
   wrap.append(tag,input,btn);list.append(wrap);
 });
}
function go(i){
 current=i;controls();loaded=false;drag=null;origin=null;action=null;pinch=null;pointers.clear();
 const id=++requestId,next=new Image();
 next.onload=()=>{
   if(id!==requestId)return;
   const sameSize=canvas.width===next.naturalWidth&&canvas.height===next.naturalHeight;
   image=next;canvas.width=next.naturalWidth;canvas.height=next.naturalHeight;
   $('view').style.aspectRatio=next.naturalWidth+' / '+next.naturalHeight;
   if(!sameSize){zoom=1;panX=0;panY=0;}
   clampPan();loaded=true;paint();updateZoomControls();
 };
 next.onerror=()=>{if(id===requestId)$('msg').textContent='Falha ao abrir JPEG';};
 next.src='/frame/'+i;
}
function pointerPair(){
 const values=[...pointers.values()];
 const a=values[0],b=values[1];
 return {center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2},
         distance:Math.hypot(a.x-b.x,a.y-b.y)};
}
function cancelDrawing(){
 origin=null;drag=null;action=null;paint();updateZoomControls();
}
function endDrawing(p){
 if(!origin)return;
 const end=worldPoint(p);
 const x=Math.min(origin.x,end.x),y=Math.min(origin.y,end.y);
 const w=Math.abs(end.x-origin.x),h=Math.abs(end.y-origin.y);
 origin=null;drag=null;
 // Two source-image pixels suffice when zoomed; geometry is saved in source coords.
 if(w<2||h<2){paint();return;}
 const rawId=$('athlete').value.trim();
 if(rawId.length>80){$('msg').textContent='ID muito longo';paint();return;}
 if(rawId&&boxes[current].some(a=>a.athleteId===rawId)){
   $('msg').textContent='ID duplicado no mesmo frame. Use outro ID ou apague a caixa.';
   paint();return;
 }
 boxes[current].push({annotationId:'manual-'+String(nextAnnotation++),athleteId:rawId||null,
   identityConfidence:rawId?'COACH_CONFIRMED':'UNKNOWN',
   visibility:$('visibility').value,annotationMethod:'MANUAL',
   box:cbox(x/canvas.width,y/canvas.height,w/canvas.width,h/canvas.height)});
 reviewed[current]=false;copyVerified[current]=false;copyIdentityVerified[current]=false;
 controls();paint();
}
canvas.addEventListener('pointerdown',e=>{
 if(!loaded||e.button>2)return;
 e.preventDefault();
 const p=canvasPoint(e);
 pointers.set(e.pointerId,p);
 canvas.setPointerCapture(e.pointerId);
 if(pointers.size===2){
   // Two touches cancel a drawing gesture; pinch zoom never creates a box.
   cancelDrawing();
   const pair=pointerPair();
   pinch={distance:Math.max(1,pair.distance),zoom,world:worldPoint(pair.center)};
   return;
 }
 if(pointers.size>2){cancelDrawing();pinch=null;return;}
 const pan=(tool==='pan'||spacePan||e.button===1||e.button===2);
 action={pointerId:e.pointerId,mode:pan?'pan':'draw',prev:p};
 if(!pan)origin=worldPoint(p);
 updateZoomControls();
});
canvas.addEventListener('pointermove',e=>{
 if(!loaded||!pointers.has(e.pointerId))return;
 e.preventDefault();
 const p=canvasPoint(e);
 pointers.set(e.pointerId,p);
 if(pointers.size===2&&pinch){
   const pair=pointerPair();
   changeZoom(pinch.zoom*pair.distance/pinch.distance,pair.center,pinch.world);
   return;
 }
 if(!action||action.pointerId!==e.pointerId||pointers.size!==1)return;
 if(action.mode==='pan'){
   panX+=p.x-action.prev.x;panY+=p.y-action.prev.y;
   clampPan();action.prev=p;paint();
 }else if(origin){
   const w=worldPoint(p);
   drag={x:Math.min(origin.x,w.x),y:Math.min(origin.y,w.y),
         w:Math.abs(w.x-origin.x),h:Math.abs(w.y-origin.y)};
   paint();
 }
});
function stopPointer(e,cancel){
 if(!pointers.has(e.pointerId))return;
 e.preventDefault();
 const p=canvasPoint(e);
 const wasGesture=pointers.size>1||!!pinch;
 pointers.delete(e.pointerId);
 if(!cancel&&!wasGesture&&action?.pointerId===e.pointerId&&action.mode==='draw')endDrawing(p);
 if(action?.pointerId===e.pointerId)action=null;
 if(pointers.size<2)pinch=null;
 if(!pointers.size)cancelDrawing();
 else updateZoomControls();
}
canvas.addEventListener('pointerup',e=>stopPointer(e,false));
canvas.addEventListener('pointercancel',e=>stopPointer(e,true));
canvas.addEventListener('lostpointercapture',e=>{
 if(pointers.has(e.pointerId))stopPointer(e,true);
});
canvas.addEventListener('contextmenu',e=>e.preventDefault());
canvas.addEventListener('wheel',e=>{
 if(!loaded)return;
 e.preventDefault();
 const factor=Math.exp(-Math.max(-240,Math.min(240,e.deltaY))*.0018);
 changeZoom(zoom*factor,canvasPoint(e));
},{passive:false});
$('zoomIn').onclick=()=>zoomCenter(1.25);
$('zoomOut').onclick=()=>zoomCenter(1/1.25);
$('zoomReset').onclick=()=>{zoom=1;panX=0;panY=0;paint();updateZoomControls();};
$('drawTool').onclick=()=>{tool='draw';cancelDrawing();};
$('panTool').onclick=()=>{tool='pan';cancelDrawing();};
document.addEventListener('keydown',e=>{
 const tag=document.activeElement?.tagName;
 if(['INPUT','TEXTAREA','SELECT'].includes(tag))return;
 if(e.code==='Space'&&!e.repeat){spacePan=true;updateZoomControls();e.preventDefault();}
 if(e.key==='Escape'){cancelDrawing();}
});
document.addEventListener('keyup',e=>{
 if(e.code==='Space'){spacePan=false;updateZoomControls();e.preventDefault();}
});
window.addEventListener('blur',()=>{spacePan=false;cancelDrawing();});
$('camera').onchange=()=>{cameras[current]=$('camera').value;reviewed[current]=false;copyVerified[current]=false;copyIdentityVerified[current]=false;controls();};
$('copyVerified').onchange=()=>{copyVerified[current]=$('copyVerified').checked;reviewed[current]=false;controls();};
$('copyIdentityVerified').onchange=()=>{copyIdentityVerified[current]=$('copyIdentityVerified').checked;reviewed[current]=false;controls();};
$('prev').onclick=()=>go(Math.max(0,current-1));
$('next').onclick=()=>go(Math.min(manifest.frames.length-1,current+1));
$('copy').onclick=()=>{
 if(independentRevision){$('msg').textContent='Modo de revisão temporal: copiar caixas é proibido.';return;}
 if(!reviewed[current]||cameras[current]!=='STATIC'||boxes[current].length===0){
   $('msg').textContent='Confirme primeiro um frame com caixas e câmera STATIC.';return;
 }
 const targets=manifest.frames.map((_,i)=>i).filter(i=>i!==current&&!reviewed[i]&&boxes[i].length===0&&!['PAN','ZOOM','CUT'].includes(cameras[i]));
 if(!targets.length){$('msg').textContent='Sem frames vazios elegíveis; nenhum dado foi sobrescrito.';return;}
 if(!window.confirm('Copiar '+boxes[current].length+' caixas e respectivos IDs para '+targets.length+' frames como RASCUNHO? Todos ficarão NÃO REVISADOS. Confirme os MESMOS atletas visualmente em cada imagem antes de salvar.'))return;
 for(const i of targets){
   boxes[i]=boxes[current].map(b=>({
     annotationId:'copy-'+String(nextAnnotation++),
     athleteId:b.athleteId||null,identityConfidence:'UNKNOWN',visibility:b.visibility,
     annotationMethod:'COPIED_PENDING_REVIEW',copiedFromFrameIndex:current,
     box:{...b.box}
   }));
   reviewed[i]=false;copyVerified[i]=false;copyIdentityVerified[i]=false;
 }
 $('msg').textContent='Caixas e IDs copiados para '+targets.length+' frames como rascunhos (IDs ainda NÃO CONFIRMADOS). Revise cada atleta individualmente. Frames já anotados foram preservados.';
 controls();
};
$('confirm').onclick=()=>{
 const copied=boxes[current].some(b=>b.annotationMethod?.startsWith('COPIED_'));
 if(independentRevision&&copied){
   $('msg').textContent='Ainda há '+boxes[current].filter(b=>b.annotationMethod?.startsWith('COPIED_')).length
    +' caixas COPIADAS. Use Redesenhar; somente caixas desenhadas manualmente serão aceitas.';
   return;
 }
 if(copied&&(cameras[current]!=='STATIC'||!copyVerified[current])){
   $('msg').textContent='Para confirmar caixas copiadas: confira a geometria de cada uma, selecione câmera STATIC e marque a revisão de caixas.';return;
 }
 const identifiedCopies=boxes[current].some(b=>b.annotationMethod?.startsWith('COPIED_')&&b.athleteId);
 if(identifiedCopies&&!copyIdentityVerified[current]){
   $('msg').textContent='Os IDs copiados são provisórios. Confira o MESMO atleta em cada caixa, corrija ou apague IDs incertos e marque a confirmação de identidades copiadas.';return;
 }
 boxes[current].forEach(b=>{
   if(b.annotationMethod==='COPIED_PENDING_REVIEW'){
     b.annotationMethod='COPIED_VERIFIED';
     b.identityConfidence=b.athleteId?'COACH_CONFIRMED':'UNKNOWN';
   }
 });
 reviewed[current]=true;controls();$('msg').textContent='Quadro '+(current+1)+' confirmado pelo revisor.';
};
$('save').onclick=async()=>{
 if(independentRevision&&boxes.some(frame=>frame.some(b=>b.annotationMethod!=='MANUAL'))){
   $('msg').textContent='Revisão temporal incompleta: cada caixa deve ser redesenhada manualmente.';
   return;
 }
 const reviewerId=$('reviewer').value.trim();
 if(reviewerId.length<2||reviewerId.length>120){$('msg').textContent='Identifique o revisor (2-120 caracteres).';return;}
 if(reviewed.some(v=>!v)){$('msg').textContent='Todos os quadros devem ser marcados como revisados, inclusive vazios.';return;}
 if(boxes.some(frame=>frame.some(b=>b.annotationMethod==='COPIED_PENDING_REVIEW'))){
   $('msg').textContent='Existem cópias pendentes de revisão; não é permitido salvar.';return;
 }
 const gold={version:'VQC-7.3.3-COACH-GOLD-01',datasetSplit:'DEVELOPMENT',
   provenance:'HUMAN_COACH_ANNOTATION',snapId:manifest.snapId,
   evidenceVersion:manifest.evidenceVersion,analysisRunId:manifest.analysisRunId,
   sourceVideoSha256:manifest.sourceVideoSha256,reviewerId,
   frames:manifest.frames.map((f,i)=>({frameIndex:f.index,frameSha256:f.sha256,
     timestampSeconds:f.timestampSeconds,reviewStatus:'COACH_REVIEWED',
     cameraState:cameras[i],boxes:boxes[i]}))};
 try{
   const response=await fetch('/api/save',{method:'POST',headers:{'Content-Type':'application/json','X-VQC-Token':TOKEN},body:JSON.stringify(gold)});
   const result=await response.json();
   $('msg').textContent=response.ok?'Salvo localmente: '+result.file:'Erro ao salvar: '+result.error;
 }catch(e){$('msg').textContent='Falha local: '+String(e);}
};
Promise.all([
 fetch('/api/manifest').then(r=>{if(!r.ok)throw Error('Manifesto inválido');return r.json();}),
 fetch('/api/revision-seed').then(r=>{if(!r.ok)throw Error('Semente de revisão indisponível');return r.json();})
]).then(([m,seed])=>{
 manifest=m;reviewed=m.frames.map(()=>false);boxes=m.frames.map(()=>[]);
 cameras=m.frames.map(()=>'UNKNOWN');
 copyVerified=m.frames.map(()=>false);copyIdentityVerified=m.frames.map(()=>false);
 if(seed&&seed.mode==='INDEPENDENT_MANUAL_REVISION'){
   independentRevision=true;
   $('revisionBanner').style.display='block';
   for(let i=0;i<m.frames.length;i++){
     const f=seed.gold.frames[i];
     cameras[i]=f.cameraState;
     boxes[i]=f.boxes.map(b=>{
       const copy=b.annotationMethod==='COPIED_VERIFIED';
       return {...b,box:{...b.box},
         annotationMethod:copy?'COPIED_PENDING_REVIEW':'MANUAL',
         identityConfidence:copy?'UNKNOWN':b.identityConfidence};
     });
     reviewed[i]=f.reviewStatus==='COACH_REVIEWED'&&
       boxes[i].every(b=>b.annotationMethod==='MANUAL');
   }
   $('msg').textContent='Revisão temporal carregada em memória. Somente o frame manual foi preservado; redesenhe as caixas copiadas nos demais.';
 }else if(seed&&seed.mode!=='BLANK'){
   throw Error('Modo de anotação desconhecido');
 }
 go(0);
}).catch(e=>{$('msg').textContent=String(e);});
</script></body></html>"""


def validate_gold(gold: dict, manifest: dict):
    if not isinstance(gold, dict):
        raise ValueError("GOLD must be an object")
    fields = {"version","datasetSplit","provenance","snapId","evidenceVersion","analysisRunId",
              "sourceVideoSha256","reviewerId","frames"}
    if set(gold) != fields or gold["version"] != "VQC-7.3.3-COACH-GOLD-01" or gold["datasetSplit"] != "DEVELOPMENT" or gold["provenance"] != "HUMAN_COACH_ANNOTATION":
        raise ValueError("Invalid GOLD contract or attempted HOLDOUT")
    for field in ("snapId","evidenceVersion","analysisRunId","sourceVideoSha256"):
        if gold[field] != manifest[field]:
            raise ValueError("GOLD provenance mismatch: " + field)
    reviewer=gold["reviewerId"]
    if not isinstance(reviewer,str) or not 2<=len(reviewer)<=120:
        raise ValueError("Missing coach reviewer ID")
    frames=gold["frames"]
    if not isinstance(frames,list) or len(frames)!=manifest["frameCount"]:
        raise ValueError("All frames must be reviewed")
    for ref, frame in zip(manifest["frames"],frames):
        if not isinstance(frame,dict) or set(frame)!={"frameIndex","frameSha256","timestampSeconds","reviewStatus","cameraState","boxes"}:
            raise ValueError("Malformed frame annotation")
        if (frame["frameIndex"]!=ref["index"] or frame["frameSha256"]!=ref["sha256"] or
            frame["timestampSeconds"]!=ref["timestampSeconds"] or frame["reviewStatus"]!="COACH_REVIEWED" or
            frame["cameraState"] not in ("UNKNOWN","STATIC","PAN","ZOOM","CUT")):
            raise ValueError("Frame reference/review mismatch")
        box_list=frame["boxes"]
        if not isinstance(box_list,list) or len(box_list)>80:
            raise ValueError("Too many annotations")
        used_ids=set();athletes=set()
        for box in box_list:
            base_fields={"annotationId","athleteId","identityConfidence","visibility","box"}
            optional_fields={"annotationMethod","copiedFromFrameIndex"}
            if not isinstance(box,dict) or not base_fields.issubset(box) or not set(box).issubset(base_fields|optional_fields):
                raise ValueError("Malformed box")
            method=box.get("annotationMethod","MANUAL")
            if method not in ("MANUAL","COPIED_VERIFIED"):
                raise ValueError("Unverified or invalid copied annotation method")
            if method=="COPIED_VERIFIED":
                src=box.get("copiedFromFrameIndex")
                if (not isinstance(src,int) or isinstance(src,bool) or
                    not 0<=src<manifest["frameCount"] or src==frame["frameIndex"]):
                    raise ValueError("Copied box needs a different source frame")
                if frame["cameraState"]!="STATIC" or frames[src]["cameraState"]!="STATIC":
                    raise ValueError("Copied box requires STATIC camera at source and destination")
            elif "copiedFromFrameIndex" in box:
                raise ValueError("Manual boxes cannot claim copied source")
            annotation_id=box["annotationId"]
            if not isinstance(annotation_id,str) or not 1<=len(annotation_id)<=120 or annotation_id in used_ids:
                raise ValueError("Duplicate/invalid annotation ID")
            used_ids.add(annotation_id)
            athlete=box["athleteId"]
            if athlete is not None:
                if not isinstance(athlete,str) or not 1<=len(athlete)<=80 or athlete in athletes:
                    raise ValueError("Duplicate/invalid athlete ID")
                athletes.add(athlete)
            if box["identityConfidence"] != ("COACH_CONFIRMED" if athlete else "UNKNOWN"):
                raise ValueError("Identity confirmation mismatch")
            if box["visibility"] not in ("CLEAR","PARTIAL","HEAVILY_OCCLUDED"):
                raise ValueError("Unknown visibility")
            b=box["box"]
            if not isinstance(b,dict) or set(b)!={"x","y","width","height"}:
                raise ValueError("Malformed bounding box")
            if any(not isinstance(b[k],(int,float)) or isinstance(b[k],bool) or
                   not (0<=b[k]<=1) for k in b):
                raise ValueError("Box coordinates outside 0-1")
            if b["width"]<=0 or b["height"]<=0 or b["x"]+b["width"]>1.0000001 or b["y"]+b["height"]>1.0000001:
                raise ValueError("Box exceeds frame")


def validate_independent_revision(gold: dict, seed: dict) -> None:
    """Never promote copied geometry or change pre-existing manual evidence."""
    if any(b.get("annotationMethod", "MANUAL") != "MANUAL"
           for f in gold["frames"] for b in f["boxes"]):
        raise ValueError("Independent temporal GOLD requires every box MANUAL")
    baseline = {f["frameIndex"]: f for f in seed["frames"]}
    for frame in gold["frames"]:
        original = baseline[frame["frameIndex"]]
        if all(b.get("annotationMethod", "MANUAL") == "MANUAL"
               for b in original["boxes"]):
            if frame["boxes"] != original["boxes"]:
                raise ValueError("Previously manual seed frame changed")


def run(manifest_path: pathlib.Path, output: pathlib.Path, port: int,
        seed_path: pathlib.Path | None = None):
    manifest_path=manifest_path.resolve(strict=True)
    manifest=detector.read_manifest(manifest_path)
    if manifest.get("datasetSplit")=="HOLDOUT":
        raise ValueError("Cannot annotate reserved HOLDOUT with development tooling")
    base=manifest_path.parent
    output=output.resolve(strict=False)
    if output.exists() or not output.parent.is_dir():
        raise ValueError("Output file must be a NEW JSON path in an existing directory")
    if "holdout" in [part.lower() for part in output.parts]:
        raise ValueError("HOLDOUT output forbidden")
    seed = None
    if seed_path is not None:
        seed_path = seed_path.resolve(strict=True)
        repo_root = HERE.parent.resolve()
        for private_file in (manifest_path, output, seed_path):
            if private_file == repo_root or repo_root in private_file.parents:
                raise ValueError("Independent DEVELOPMENT evidence must stay outside Git")
            if any("holdout" in part.lower() for part in private_file.parts):
                raise ValueError("HOLDOUT source, seed or destination forbidden")
        if seed_path == output or seed_path == manifest_path or seed_path.is_dir():
            raise ValueError("Revision seed must be a distinct private JSON file")
        if any("holdout" in part.lower() for part in seed_path.parts):
            raise ValueError("HOLDOUT revision seed forbidden")
        if seed_path.stat().st_size > 500_000:
            raise ValueError("Revision seed too large")
        seed = json.loads(seed_path.read_text(encoding="utf-8"))
        validate_gold(seed, manifest)
        if not any(b.get("annotationMethod") == "COPIED_VERIFIED"
                   for f in seed["frames"] for b in f["boxes"]):
            raise ValueError("Revision seed has no copied geometry to redraw")
    # Verify all frames BEFORE serving any content.
    for frame in manifest["frames"]:
        detector.verified_jpeg(base,frame)
    token=secrets.token_urlsafe(32)

    class Handler(http.server.BaseHTTPRequestHandler):
        def reply(self,status:int,content:bytes,mime:str):
            self.send_response(status)
            self.send_header("Content-Type",mime)
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            self.send_header("Content-Security-Policy","default-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'")
            self.send_header("Content-Length",str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def trusted_host(self):
            return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

        def do_GET(self):
            if not self.trusted_host():
                self.reply(403,b"Local host only","text/plain")
                return
            if self.path=="/":
                html=HTML.replace("__TOKEN__",json.dumps(token)).encode("utf-8")
                self.reply(200,html,"text/html; charset=utf-8")
            elif self.path=="/api/manifest":
                self.reply(200,json.dumps(manifest).encode(),"application/json")
            elif self.path=="/api/revision-seed":
                # Only the localhost page accesses seed data. Do not expose
                # any input path in the client response.
                self.reply(200,json.dumps(
                    {"mode":"INDEPENDENT_MANUAL_REVISION","gold":seed}
                    if seed is not None else {"mode":"BLANK"}
                ).encode(),"application/json")
            elif self.path.startswith("/frame/"):
                try:
                    index=int(self.path[len("/frame/"):])
                    if index < 0 or index >= manifest["frameCount"]:
                        raise ValueError("Frame index outside manifest")
                    data=detector.verified_jpeg(base,manifest["frames"][index])
                    self.reply(200,data,"image/jpeg")
                except (ValueError,IndexError,OSError):
                    self.reply(404,b"Missing/altered image","text/plain")
            else:
                self.reply(404,b"Not found","text/plain")

        def do_POST(self):
            length=self.headers.get("Content-Length","")
            if not self.trusted_host() or self.path!="/api/save" or self.headers.get("X-VQC-Token")!=token or self.headers.get("Origin")!=f"http://127.0.0.1:{self.server.server_port}":
                self.reply(403,b'{"error":"Invalid local origin or access token"}',"application/json")
                return
            try:
                size=int(length)
                if not 10<=size<=500_000:raise ValueError("Unexpected annotation size")
                raw=self.rfile.read(size)
                gold=json.loads(raw)
                validate_gold(gold,manifest)
                if seed is not None:
                    validate_independent_revision(gold, seed)
                for frame in manifest["frames"]:detector.verified_jpeg(base,frame)
                with output.open("x",encoding="utf-8") as dest:
                    json.dump(gold,dest,indent=2,allow_nan=False)
                    dest.write("\n")
                self.reply(201,json.dumps({"file":str(output)}).encode(),"application/json")
            except (ValueError,TypeError,KeyError,OSError) as error:
                self.reply(422,json.dumps({"error":str(error)}).encode(),"application/json")

        def log_message(self,format,*args):
            # No names, media filenames or tokens in logs.
            return

    with http.server.ThreadingHTTPServer(("127.0.0.1",port),Handler) as server:
        address=f"http://127.0.0.1:{server.server_port}/"
        print("VQC coach annotation listening ONLY on "+address,flush=True)
        print("Press Ctrl+C after saving the new GOLD JSON.",flush=True)
        webbrowser.open(address)
        server.serve_forever()


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest",required=True)
    parser.add_argument("--out",required=True,help="New GOLD JSON file: must not exist")
    parser.add_argument("--seed-gold",help="Existing DEVELOPMENT coach GOLD with copied boxes; open for manual redrawing without changing original")
    parser.add_argument("--port",type=int,default=0,help="localhost only; 0 selects free ephemeral port")
    args=parser.parse_args()
    if not 0<=args.port<=65535:parser.error("Invalid local port")
    try:
        run(pathlib.Path(args.manifest),pathlib.Path(args.out),args.port,
            pathlib.Path(args.seed_gold) if args.seed_gold else None)
    except KeyboardInterrupt:
        print("Annotation server stopped.")
    except Exception as error:
        parser.exit(1,"Annotation UI unavailable: "+str(error)+"\n")


if __name__=="__main__":
    main()
