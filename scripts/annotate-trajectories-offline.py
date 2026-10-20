#!/usr/bin/env python3
"""VQC 7.3.4 local, human-only trajectory GOLD annotator.

The tool imports 22 identities and frame-0 human boxes from an existing
VQC-7.3.3 COACH GOLD. A trainer may preview one or all confirmed TORSO_CENTER
points from the immediately preceding frame, but they are never serialized
until explicitly confirmed against the current frame. The tool never consumes
detector or tracker output. Media and annotations remain on localhost.
"""

import argparse
import copy
import hashlib
import http.server
import json
import math
import os
import pathlib
import secrets
import sys
import tempfile
import threading
import webbrowser
from datetime import datetime, timezone
from importlib.util import module_from_spec, spec_from_file_location

HERE = pathlib.Path(__file__).resolve().parent
REPOSITORY_ROOT = HERE.parent
spec = spec_from_file_location("vqc_local_detector_util", HERE / "detect-players-offline.py")
detector = module_from_spec(spec)
spec.loader.exec_module(detector)
contracts_spec = spec_from_file_location(
    "vqc_multiclip_contracts_for_trajectory", HERE / "multiclip_tracking_dataset.py")
contracts = module_from_spec(contracts_spec)
contracts_spec.loader.exec_module(contracts)

FINAL_VERSION = "VQC-7.3.4-TRAJECTORY-GOLD-01"
DRAFT_VERSION = "VQC-7.3.4-TRAJECTORY-DRAFT-01"
MULTICLIP_FINAL_VERSION = "VQC-7.3.4-TRAJECTORY-GOLD-02"
MULTICLIP_DRAFT_VERSION = "VQC-7.3.4-TRAJECTORY-DRAFT-02"
PURPOSE = "OFFLINE_TRACKING_BENCHMARK_REFERENCE_ONLY"
PROVENANCE = "HUMAN_COACH_TRAJECTORY_ANNOTATION"
SOURCE_GOLD_VERSION = "VQC-7.3.3-COACH-GOLD-01"
RECOVERY_VERSION = "VQC-7.3.4-TRAJECTORY-RECOVERY-01"
RECOVERY_PURPOSE = "LOCAL_HUMAN_ANNOTATION_RECOVERY_ONLY"
MAX_SOURCE_GOLD_BYTES = 2_000_000
MAX_PAYLOAD_BYTES = 1_000_000
MAX_LEGACY_RECOVERY_BYTES = 2_000_000
PRESENT_VISIBILITIES = {"CLEAR", "PARTIAL", "HEAVILY_OCCLUDED"}
PRESENCE_STATES = {"PRESENT", "OCCLUDED", "OUT_OF_FRAME", "UNCERTAIN"}
CAMERA_STATES = {"STATIC", "PAN", "ZOOM", "CUT", "UNKNOWN"}


HTML = r"""<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>VQC 7.3.4 · Trajectory GOLD humano</title>
  <style>
    :root{color-scheme:dark;--bg:#08111f;--panel:#111c30;--border:#2a3a55;
      --text:#eef4ff;--muted:#9cabc1;--accent:#38bdf8;--ok:#34d399;
      --draft:#fbbf24;--bad:#fb7185}
    *{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);
      font-family:system-ui,sans-serif}header{padding:12px 18px;background:var(--panel);
      border-bottom:1px solid var(--border);display:flex;gap:15px;align-items:center;
      justify-content:space-between}h1{font-size:18px;margin:0}.badges{display:flex;gap:8px;
      flex-wrap:wrap}.badge{border:1px solid var(--border);border-radius:5px;padding:4px 8px;
      color:var(--muted);font:12px ui-monospace,monospace}.layout{display:grid;
      grid-template-columns:310px 1fr;gap:14px;padding:14px}.panel{background:var(--panel);
      border:1px solid var(--border);border-radius:9px;padding:12px}.sidebar{max-height:calc(100vh - 90px);
      overflow:auto}.warning{font-size:12px;line-height:1.4;color:#fdba74;margin:8px 0 12px}
    #rosterList{display:grid;gap:4px}.athlete{display:flex;justify-content:space-between;
      align-items:center;width:100%;border:1px solid var(--border);border-radius:5px;
      background:#0b1527;color:var(--text);padding:6px 8px;text-align:left;cursor:pointer}
    .athlete.active{border-color:var(--accent);background:#102842}.state{font-size:10px;
      font-weight:700}.state.pending{color:var(--bad)}.state.draft{color:var(--draft)}
    .state.confirmed{color:var(--ok)}.ghost-row{border-top:1px solid var(--border);
      margin-top:12px;padding-top:10px;font-size:12px}.workspace{display:grid;gap:10px}
    .recovery{border:1px solid #a855f7;background:#2e1065;border-radius:7px;margin-top:12px;
      padding:9px;font-size:12px;line-height:1.4}.recovery strong{color:#e9d5ff}.recovery button{margin-top:7px}
    .recovery label{display:block;margin-top:7px;color:#f5d0fe}[hidden]{display:none!important}
    .controls{display:flex;gap:9px;flex-wrap:wrap;align-items:center}.group{display:flex;
      gap:5px;align-items:center;border-right:1px solid var(--border);padding-right:9px}
    button,select,input{background:#17243a;color:var(--text);border:1px solid #40506a;
      border-radius:5px;padding:6px 9px}button{cursor:pointer}button:disabled{opacity:.42;cursor:not-allowed}
    button.selected,button.primary,button.active{background:#0369a1;border-color:var(--accent)}
    .canvas-wrap{position:relative;background:#020617;border:1px solid var(--border);
      border-radius:8px;overflow:auto;height:clamp(520px,72vh,760px);display:flex;align-items:center;
      justify-content:center;scrollbar-gutter:stable}.canvas-wrap.manual-zoom{align-items:flex-start;
      justify-content:flex-start}canvas{display:block;max-width:100%;max-height:100%;width:auto;height:auto;
      cursor:crosshair;flex:0 0 auto}
    #banner{position:absolute;left:10px;top:10px;background:#0b1527e6;border:1px solid var(--border);
      padding:6px 10px;border-radius:5px;font-size:12px;pointer-events:none}.footer{display:grid;
      grid-template-columns:auto 1fr auto;gap:10px;align-items:center}.msg{color:#fdba74;
      font:12px ui-monospace,monospace}.save-row{display:flex;gap:6px;align-items:center}
    @media(max-width:1000px){.layout{grid-template-columns:1fr}.sidebar{max-height:300px}
      .footer{grid-template-columns:1fr}}
  </style>
</head>
<body>
<header>
  <h1>VQC 7.3.4 · Trajectory GOLD humano</h1>
  <div class="badges">
    <span class="badge" id="lineageBadge">Linhagem pendente</span>
    <span class="badge" id="exporterBadge">Exportador pendente</span>
    <span class="badge" id="frameBadge">Quadro —</span>
    <span class="badge" id="reviewBadge">0 revisados</span>
    <span class="badge" id="modeBadge" hidden>Observação independente</span>
  </div>
</header>
<main class="layout">
  <aside class="panel sidebar">
    <strong>22 identidades do GOLD humano</strong>
    <p class="warning">Os nomes são identificadores importados. A ferramenta não infere equipe ou posição.
      Frames posteriores começam sem coordenadas.</p>
    <div id="rosterList"></div>
    <label class="ghost-row" id="ghostControl"><input type="checkbox" id="chkGhost">
      Ghosting opcional: auxílio visual humano do frame anterior, nunca uma observação.</label>
    <div class="recovery" id="recoveryPanel" hidden>
      <strong>Coordenada humana recuperada - pendente</strong>
      <div id="recoveryDescription"></div>
      <label><input type="checkbox" id="chkRecoveryReviewed">
        Revisei esta marca nos pixels originais e confirmo sua semantica humana, sem usar detector ou tracker.</label>
      <button id="btnAdoptRecovery" disabled>Adotar como rascunho nao confirmado</button>
    </div>
  </aside>
  <section class="workspace">
    <div class="panel controls">
      <div class="group"><button id="btnPrev">◀ Anterior</button><button id="btnNext">Próximo ▶</button></div>
      <div class="group"><span>Marcação:</span><button id="modePoint" class="selected">Centro do tronco</button>
        <button id="modeBox">Caixa humana</button></div>
      <div class="group" id="repeatControls"><button id="btnRepeatPrevious">Repetir TORSO_CENTER anterior (pre-visualizar)</button>
        <button id="btnRepeatAllPrevious">Pre-visualizar todos os centros anteriores</button>
        <button id="btnConfirmAllRepeated" class="primary">Confirmar centros mantidos em lote</button></div>
      <div class="group"><span>Visibilidade:</span><select id="visibilitySelect">
        <option value="CLEAR">CLEAR</option><option value="PARTIAL">PARTIAL</option>
        <option value="HEAVILY_OCCLUDED">HEAVILY_OCCLUDED</option></select></div>
      <div class="group"><button id="btnOccluded">OCCLUDED</button>
        <button id="btnOutOfFrame">OUT_OF_FRAME</button><button id="btnUncertain">UNCERTAIN</button></div>
      <div class="group"><span>Câmera:</span><select id="cameraSelect">
        <option value="UNKNOWN">UNKNOWN</option><option value="STATIC">STATIC</option>
        <option value="PAN">PAN</option><option value="ZOOM">ZOOM</option><option value="CUT">CUT</option>
      </select></div>
      <div class="group"><span>Zoom:</span><button id="btnZoomFit" class="active">Ajustar tela</button>
        <button id="btnZoom100">100%</button><button id="btnZoom150">150%</button></div>
      <button id="btnClear">Limpar marca atual</button>
    </div>
    <div class="canvas-wrap" id="canvasWrap"><canvas id="canvas"></canvas><div id="banner">Carregando…</div></div>
    <div class="panel footer">
      <div><button id="btnConfirmAthlete" class="primary">Confirmar atleta neste frame</button>
        <button id="btnConfirmFrame">Confirmar frame</button></div>
      <div class="msg" id="msg">Carregando arquivos locais…</div>
      <div class="save-row"><input id="reviewerInput" placeholder="ID do novo revisor">
        <button id="btnSaveDraft">Salvar rascunho</button><button id="btnSaveGold" class="primary">Exportar GOLD final</button></div>
    </div>
  </section>
</main>
<script>
'use strict';
const TOKEN=__TOKEN__;
let FINAL_VERSION=null,DRAFT_VERSION=null;
let bootstrap=null,manifest=null,roster=[],currentFrame=0,activeAthleteId=null;
  let annotationMode='CENTER_POINT',records=[],reviewed=[],cameras=[],images=[];
  let recoveryCandidates=[],repeatCandidates={};
let dragging=false,dragStart=null;
let zoomScale=1.0,zoomFit=true;
const $=id=>document.getElementById(id),canvas=$('canvas'),ctx=canvas.getContext('2d');
const clone=value=>JSON.parse(JSON.stringify(value));

function listRecords(frameIndex){
  const map=records[frameIndex]||{};
  return roster.filter(item=>map[item.athleteId]).map(item=>map[item.athleteId]);
}
function recoveryFor(frameIndex,athleteId){
  return recoveryCandidates.find(item=>item.frameIndex===frameIndex&&item.athleteId===athleteId)||null;
}
function repeatKey(frameIndex,athleteId){return `${frameIndex}:${athleteId}`;}
function activeRepeatCandidate(athleteId=activeAthleteId){
  return repeatCandidates[repeatKey(currentFrame,athleteId)]||null;
}
function repeatedForCurrentFrame(){
  return roster.map(item=>activeRepeatCandidate(item.athleteId)).filter(Boolean);
}
function previousTorsoCenter(athleteId=activeAthleteId){
  if(currentFrame<1||!athleteId||records[currentFrame]?.[athleteId])return null;
  if(currentFrame===1){
    return bootstrap.initialTorsoCenters?.find(item=>item.athleteId===athleteId)||null;
  }
  const previous=records[currentFrame-1]?.[athleteId];
  return previous?.presence==='PRESENT'&&previous.annotationType==='CENTER_POINT'&&
    previous.pointSemantics==='TORSO_CENTER'&&previous.center&&
    previous.reviewStatus==='HUMAN_CONFIRMED'?previous:null;
}
function eligiblePreviousCenters(){
  return currentFrame<1?[]:roster.map(item=>({athlete:item,previous:previousTorsoCenter(item.athleteId)}))
    .filter(item=>item.previous);
}
function statusFor(rec,athleteId){
  if(!rec&&recoveryFor(currentFrame,athleteId))return ['RECUPERADO','draft'];
  if(!rec&&activeRepeatCandidate(athleteId))return ['PREVIA','draft'];
  if(!rec)return ['PENDENTE','pending'];
  if(rec.reviewStatus==='HUMAN_CONFIRMED')return ['CONFIRMADO','confirmed'];
  return [rec.presence==='PRESENT'?rec.annotationType:rec.presence,'draft'];
}
function renderRoster(){
  const list=$('rosterList');list.replaceChildren();
  for(const athlete of roster){
    const rec=records[currentFrame]?.[athlete.athleteId];
    const button=document.createElement('button');button.className='athlete'+(athlete.athleteId===activeAthleteId?' active':'');
    button.dataset.athleteId=athlete.athleteId;button.onclick=()=>selectAthlete(athlete.athleteId);
    const name=document.createElement('span');name.textContent=athlete.athleteId;
    const state=document.createElement('span');const [label,css]=statusFor(rec,athlete.athleteId);state.textContent=label;state.className='state '+css;
    button.append(name,state);list.append(button);
  }
}
function selectAthlete(id){activeAthleteId=id;renderRoster();updateControls();paint();}
function nextUnconfirmed(){
  const next=roster.find(item=>records[currentFrame]?.[item.athleteId]?.reviewStatus!=='HUMAN_CONFIRMED');
  if(next)selectAthlete(next.athleteId);else setMessage('Todos os atletas estão confirmados; confirme o frame.');
}
function setMessage(text){$('msg').textContent=text;}
function setFrame(index){
  const nextFrame=Math.max(0,Math.min(manifest.frames.length-1,index));
  if(nextFrame!==currentFrame)repeatCandidates={};currentFrame=nextFrame;
  if(!activeAthleteId)activeAthleteId=roster[0]?.athleteId||null;
  $('btnPrev').disabled=currentFrame===0;$('btnNext').disabled=currentFrame===manifest.frames.length-1;
  $('cameraSelect').value=cameras[currentFrame];$('frameBadge').textContent=`Frame ${currentFrame+1}/${manifest.frames.length} · ${manifest.frames[currentFrame].timestampSeconds.toFixed(2)}s`;
  renderRoster();updateControls();updateReviewBadge();const image=images[currentFrame];
  if(image?.complete&&image.naturalWidth)paint();else if(image)image.onload=paint;
}
function updateReviewBadge(){
  $('reviewBadge').textContent=`${reviewed.filter(Boolean).length}/${manifest.frames.length} frames revisados`;
  $('btnConfirmFrame').textContent=reviewed[currentFrame]?'Frame revisado ✓ (reconfirmar)':'Confirmar frame';
}
function updateControls(){
  const rec=records[currentFrame]?.[activeAthleteId];const anchored=currentFrame===0;
  const independentOnly=Boolean(bootstrap?.requireIndependentLaterPoints);
  const repeated=activeRepeatCandidate();const previous=previousTorsoCenter();
  const eligible=eligiblePreviousCenters();const repeatedCount=repeatedForCurrentFrame().length;
  $('modePoint').disabled=anchored;$('modeBox').disabled=anchored;$('visibilitySelect').disabled=anchored;
  $('btnOccluded').disabled=anchored;$('btnOutOfFrame').disabled=anchored;$('btnUncertain').disabled=anchored;$('btnClear').disabled=anchored;
  $('btnRepeatPrevious').disabled=independentOnly||anchored||Boolean(rec)||!previous;
  $('btnRepeatPrevious').title=previous?'Copia somente para pre-visualizacao; exige confirmacao humana no frame atual.':
    'Disponivel a partir do frame 2 quando o mesmo atleta possui TORSO_CENTER confirmado no frame anterior.';
  $('btnRepeatAllPrevious').disabled=independentOnly||anchored||eligible.length===0;
  $('btnConfirmAllRepeated').disabled=independentOnly||repeatedCount===0;
  $('btnConfirmAllRepeated').textContent=repeatedCount?
    `Confirmar ${repeatedCount} centros/visibilidades mantidos`:'Confirmar centros mantidos em lote';
  $('btnConfirmAthlete').disabled=(!rec&&!repeated)||rec?.reviewStatus==='HUMAN_CONFIRMED';
  $('btnConfirmAthlete').textContent=repeated?'Confirmar que o centro se manteve':'Confirmar atleta neste frame';
  if(rec?.presence==='PRESENT'&&rec.visibility)$('visibilitySelect').value=rec.visibility;
  else if(repeated?.visibility)$('visibilitySelect').value=repeated.visibility;
  const candidate=!anchored&&!rec?recoveryFor(currentFrame,activeAthleteId):null;
  $('recoveryPanel').hidden=!candidate;
  $('chkRecoveryReviewed').checked=false;$('btnAdoptRecovery').disabled=true;
  if(candidate){
    const kind=candidate.legacyAnnotationType==='POINT'?'ponto candidato; confirme TORSO_CENTER':
      candidate.legacyAnnotationType==='BOX'?'caixa candidata; confirme a extensao visivel':
      `estado candidato ${candidate.presence}; confirme que nao ha posicao observavel`;
    $('recoveryDescription').textContent=`Frame ${candidate.frameIndex} · ${candidate.athleteId} · ${kind}. O dado legado nao prova confirmacao nem independencia.`;
  }
  const text=anchored?'Âncora humana do GOLD 7.3.3; geometria bloqueada, confirmação explícita exigida.':
    rec?`${activeAthleteId}: ${rec.presence==='PRESENT'?rec.annotationType:rec.presence} · ${rec.reviewStatus}`:
    repeated?`${activeAthleteId}: TORSO_CENTER anterior em pre-visualizacao; confirme somente apos revisar os pixels atuais.`:
    `${activeAthleteId||'Atleta'}: sem observação neste frame.`;
  $('banner').textContent=text;
}
function markRecord(record){
  delete repeatCandidates[repeatKey(currentFrame,activeAthleteId)];
  record.reviewStatus='DRAFT';records[currentFrame][activeAthleteId]=record;reviewed[currentFrame]=false;
  renderRoster();updateControls();updateReviewBadge();paint();
}
function manualBase(){return {athleteId:activeAthleteId,independentObservation:true,
  sourceFrameIndex:null,sourceAnnotationId:null,reviewStatus:'DRAFT'};}
function coords(event){
  const rect=canvas.getBoundingClientRect();return {
    x:Math.max(0,Math.min(canvas.width,(event.clientX-rect.left)*canvas.width/rect.width)),
    y:Math.max(0,Math.min(canvas.height,(event.clientY-rect.top)*canvas.height/rect.height))};
}
function viewportFocus(){
  const wrap=$('canvasWrap'),wrapRect=wrap.getBoundingClientRect(),canvasRect=canvas.getBoundingClientRect();
  if(!canvasRect.width||!canvasRect.height)return{x:.5,y:.5};
  return{
    x:Math.max(0,Math.min(1,(wrapRect.left+wrap.clientWidth/2-canvasRect.left)/canvasRect.width)),
    y:Math.max(0,Math.min(1,(wrapRect.top+wrap.clientHeight/2-canvasRect.top)/canvasRect.height))};
}
function updateZoom(scale,fit=false){
  const wrap=$('canvasWrap'),focus=viewportFocus(),image=images[currentFrame];
  zoomScale=scale;zoomFit=fit;wrap.classList.toggle('manual-zoom',!fit);
  if(fit){
    canvas.style.maxWidth='100%';canvas.style.maxHeight='100%';
    canvas.style.width='auto';canvas.style.height='auto';wrap.scrollTo({left:0,top:0});
  }else if(image?.naturalWidth){
    canvas.style.maxWidth='none';canvas.style.maxHeight='none';
    canvas.style.width=Math.round(image.naturalWidth*scale)+'px';
    canvas.style.height=Math.round(image.naturalHeight*scale)+'px';
    requestAnimationFrame(()=>{
      const rect=canvas.getBoundingClientRect();
      wrap.scrollLeft=Math.max(0,focus.x*rect.width-wrap.clientWidth/2);
      wrap.scrollTop=Math.max(0,focus.y*rect.height-wrap.clientHeight/2);
    });
  }
  $('btnZoomFit').classList.toggle('active',fit);
  $('btnZoom100').classList.toggle('active',!fit&&scale===1.0);
  $('btnZoom150').classList.toggle('active',!fit&&scale===1.5);
}
$('btnZoomFit').onclick=()=>updateZoom(1.0,true);
$('btnZoom100').onclick=()=>updateZoom(1.0,false);
$('btnZoom150').onclick=()=>updateZoom(1.5,false);
function paint(){
  const image=images[currentFrame];if(!image?.naturalWidth)return;
  canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;ctx.drawImage(image,0,0);
  if(!zoomFit){
    canvas.style.width=Math.round(image.naturalWidth*zoomScale)+'px';
    canvas.style.height=Math.round(image.naturalHeight*zoomScale)+'px';
  }
  const recovered=!records[currentFrame]?.[activeAthleteId]?recoveryFor(currentFrame,activeAthleteId):null;
  if(recovered){
    ctx.save();ctx.strokeStyle='#d946ef';ctx.fillStyle='#f0abfc';ctx.lineWidth=3;ctx.setLineDash([8,5]);
    if(recovered.center){const x=recovered.center.x*canvas.width,y=recovered.center.y*canvas.height;
      ctx.beginPath();ctx.arc(x,y,10,0,Math.PI*2);ctx.stroke();ctx.fillRect(x-2,y-2,4,4);}
    if(recovered.box)ctx.strokeRect(recovered.box.x*canvas.width,recovered.box.y*canvas.height,
      recovered.box.width*canvas.width,recovered.box.height*canvas.height);
    ctx.setLineDash([]);ctx.font='bold 14px system-ui';ctx.fillText('RECUPERADO · PENDENTE · NAO E OBSERVACAO',14,22);ctx.restore();
  }
  const repeated=repeatedForCurrentFrame();
  for(const candidate of repeated){
    const active=candidate.athleteId===activeAthleteId;
    const x=candidate.center.x*canvas.width,y=candidate.center.y*canvas.height;
    ctx.save();ctx.strokeStyle='#22d3ee';ctx.fillStyle='#67e8f9';ctx.lineWidth=active?4:2;ctx.setLineDash([8,5]);
    ctx.beginPath();ctx.arc(x,y,active?12:8,0,Math.PI*2);ctx.stroke();ctx.fillRect(x-2,y-2,4,4);
    ctx.setLineDash([]);ctx.font='bold 13px system-ui';ctx.fillText(candidate.athleteId,x+9,y-7);ctx.restore();
  }
  if(repeated.length){
    ctx.save();ctx.fillStyle='#67e8f9';ctx.font='bold 14px system-ui';
    ctx.fillText('PREVIA DO FRAME ANTERIOR - AINDA NAO E OBSERVACAO',14,22);ctx.restore();
  }
  if(!bootstrap?.requireIndependentLaterPoints&&$('chkGhost').checked&&currentFrame>0&&activeAthleteId){
    const ghost=records[currentFrame-1]?.[activeAthleteId];
    if(ghost?.presence==='PRESENT'){
      ctx.save();ctx.strokeStyle='#94a3b8';ctx.fillStyle='#cbd5e1';ctx.lineWidth=2;ctx.setLineDash([7,5]);
      if(ghost.center){ctx.beginPath();ctx.arc(ghost.center.x*canvas.width,ghost.center.y*canvas.height,12,0,Math.PI*2);ctx.stroke();}
      if(ghost.box)ctx.strokeRect(ghost.box.x*canvas.width,ghost.box.y*canvas.height,ghost.box.width*canvas.width,ghost.box.height*canvas.height);
      ctx.setLineDash([]);ctx.font='bold 14px system-ui';ctx.fillText('GHOST · AUXÍLIO VISUAL · NÃO É OBSERVAÇÃO',14,canvas.height-18);ctx.restore();
    }
  }
  for(const rec of listRecords(currentFrame)){
    if(rec.presence!=='PRESENT')continue;const active=rec.athleteId===activeAthleteId;
    ctx.strokeStyle=active?'#38bdf8':'#facc15';ctx.fillStyle=ctx.strokeStyle;ctx.lineWidth=active?3:2;
    if(rec.center){const x=rec.center.x*canvas.width,y=rec.center.y*canvas.height;ctx.beginPath();ctx.arc(x,y,active?7:5,0,Math.PI*2);ctx.fill();ctx.font='bold 13px system-ui';ctx.fillText(rec.athleteId,x+8,y-6);}
    if(rec.box){const x=rec.box.x*canvas.width,y=rec.box.y*canvas.height,w=rec.box.width*canvas.width,h=rec.box.height*canvas.height;ctx.strokeRect(x,y,w,h);ctx.font='bold 13px system-ui';ctx.fillText(rec.athleteId,x+3,Math.max(14,y-4));}
  }
  if(dragging&&dragStart){ctx.save();ctx.strokeStyle='#4ade80';ctx.setLineDash([5,4]);ctx.strokeRect(dragStart.x,dragStart.y,dragStart.w,dragStart.h);ctx.restore();}
}

canvas.addEventListener('pointerdown',event=>{
  if(!activeAthleteId||currentFrame===0)return;const point=coords(event);
  if(annotationMode==='CENTER_POINT'){
    markRecord({...manualBase(),presence:'PRESENT',annotationType:'CENTER_POINT',pointSemantics:'TORSO_CENTER',
      center:{x:+(point.x/canvas.width).toFixed(6),y:+(point.y/canvas.height).toFixed(6)},box:null,
      visibility:$('visibilitySelect').value,observationMethod:'MANUAL_OBSERVATION'});
    setMessage(`${activeAthleteId}: centro do tronco marcado; confirme explicitamente o atleta.`);
  }else{dragging=true;dragStart={x:point.x,y:point.y,w:0,h:0};canvas.setPointerCapture?.(event.pointerId);}
});
canvas.addEventListener('pointermove',event=>{if(!dragging)return;const point=coords(event);dragStart.w=point.x-dragStart.x;dragStart.h=point.y-dragStart.y;paint();});
canvas.addEventListener('pointerup',event=>{
  if(!dragging||annotationMode!=='BOUNDING_BOX')return;dragging=false;const point=coords(event);
  const x=Math.min(dragStart.x,point.x),y=Math.min(dragStart.y,point.y),w=Math.abs(point.x-dragStart.x),h=Math.abs(point.y-dragStart.y);dragStart=null;
  if(w<4||h<4){paint();setMessage('Caixa pequena demais; nenhuma observação foi criada.');return;}
  markRecord({...manualBase(),presence:'PRESENT',annotationType:'BOUNDING_BOX',pointSemantics:null,center:null,
    box:{x:+(x/canvas.width).toFixed(6),y:+(y/canvas.height).toFixed(6),width:+(w/canvas.width).toFixed(6),height:+(h/canvas.height).toFixed(6)},
    visibility:$('visibilitySelect').value,observationMethod:'MANUAL_OBSERVATION'});
  setMessage(`${activeAthleteId}: caixa humana marcada; confirme explicitamente o atleta.`);
});

function setVisibilityState(presence){
  if(currentFrame===0||!activeAthleteId)return;
  markRecord({...manualBase(),presence,annotationType:'UNOBSERVED',pointSemantics:null,center:null,box:null,
    visibility:null,observationMethod:'MANUAL_VISIBILITY_STATE'});
  setMessage(`${activeAthleteId}: ${presence}, sem coordenadas; confirme explicitamente.`);
}
$('chkRecoveryReviewed').onchange=()=>{$('btnAdoptRecovery').disabled=!$('chkRecoveryReviewed').checked;};
$('btnAdoptRecovery').onclick=()=>{
  const candidate=recoveryFor(currentFrame,activeAthleteId);
  if(!candidate||!$('chkRecoveryReviewed').checked||records[currentFrame]?.[activeAthleteId]){
    setMessage('Revise a coordenada recuperada nos pixels originais antes de adotar.');return;
  }
  if(candidate.legacyAnnotationType==='POINT'){
    markRecord({...manualBase(),presence:'PRESENT',annotationType:'CENTER_POINT',pointSemantics:'TORSO_CENTER',
      center:clone(candidate.center),box:null,visibility:candidate.visibility,observationMethod:'MANUAL_OBSERVATION'});
  }else if(candidate.legacyAnnotationType==='BOX'){
    markRecord({...manualBase(),presence:'PRESENT',annotationType:'BOUNDING_BOX',pointSemantics:null,
      center:null,box:clone(candidate.box),visibility:candidate.visibility,observationMethod:'MANUAL_OBSERVATION'});
  }else{
    markRecord({...manualBase(),presence:candidate.presence,annotationType:'UNOBSERVED',pointSemantics:null,
      center:null,box:null,visibility:null,observationMethod:'MANUAL_VISIBILITY_STATE'});
  }
  setMessage(`${activeAthleteId}: dado recuperado adotado apos revisao; ainda exige confirmacao explicita.`);
};
$('btnOccluded').onclick=()=>setVisibilityState('OCCLUDED');
$('btnOutOfFrame').onclick=()=>setVisibilityState('OUT_OF_FRAME');
$('btnUncertain').onclick=()=>setVisibilityState('UNCERTAIN');
$('btnRepeatPrevious').onclick=()=>{
  if(bootstrap?.requireIndependentLaterPoints){setMessage('Modo independente: marque o TORSO_CENTER diretamente nos pixels atuais.');return;}
  const previous=previousTorsoCenter();
  if(!previous){setMessage('Repeticao indisponivel: e necessario um TORSO_CENTER confirmado no frame imediatamente anterior.');return;}
  repeatCandidates[repeatKey(currentFrame,activeAthleteId)]={frameIndex:currentFrame,
    athleteId:activeAthleteId,center:clone(previous.center),visibility:previous.visibility};
  renderRoster();updateControls();paint();
  setMessage(`${activeAthleteId}: centro anterior pre-visualizado. Confirme somente se ele se manteve nos pixels deste frame.`);
};
$('btnRepeatAllPrevious').onclick=()=>{
  if(bootstrap?.requireIndependentLaterPoints){setMessage('Modo independente: repetição em lote desativada.');return;}
  const eligible=eligiblePreviousCenters();
  for(const {athlete,previous} of eligible){
    repeatCandidates[repeatKey(currentFrame,athlete.athleteId)]={frameIndex:currentFrame,
      athleteId:athlete.athleteId,center:clone(previous.center),visibility:previous.visibility};
  }
  renderRoster();updateControls();paint();
  setMessage(`${eligible.length} centros anteriores em pre-visualizacao. Corrija excecoes antes da confirmacao humana em lote.`);
};
$('btnConfirmAllRepeated').onclick=()=>{
  if(bootstrap?.requireIndependentLaterPoints){setMessage('Modo independente: confirmação de centros repetidos desativada.');return;}
  const candidates=repeatedForCurrentFrame();
  if(!candidates.length){setMessage('Nao ha centros repetidos pendentes de confirmacao.');return;}
  for(const candidate of candidates){
    records[currentFrame][candidate.athleteId]={athleteId:candidate.athleteId,presence:'PRESENT',
      annotationType:'CENTER_POINT',pointSemantics:'TORSO_CENTER',center:clone(candidate.center),box:null,
      visibility:candidate.visibility,observationMethod:'MANUAL_CONFIRMED_PREVIOUS_CENTER',
      independentObservation:false,sourceFrameIndex:currentFrame-1,sourceAnnotationId:null,
      reviewStatus:'HUMAN_CONFIRMED'};
    delete repeatCandidates[repeatKey(currentFrame,candidate.athleteId)];
  }
  reviewed[currentFrame]=false;renderRoster();updateControls();updateReviewBadge();paint();
  setMessage(`${candidates.length} centros e visibilidades confirmados em lote apos revisao humana do frame atual.`);
  nextUnconfirmed();
};
$('btnClear').onclick=()=>{if(currentFrame===0)return;delete repeatCandidates[repeatKey(currentFrame,activeAthleteId)];delete records[currentFrame][activeAthleteId];reviewed[currentFrame]=false;renderRoster();updateControls();updateReviewBadge();paint();setMessage('Observação removida; identidade mantida no roster sem coordenadas.');};
$('modePoint').onclick=()=>{annotationMode='CENTER_POINT';$('modePoint').classList.add('selected');$('modeBox').classList.remove('selected');};
$('modeBox').onclick=()=>{annotationMode='BOUNDING_BOX';$('modeBox').classList.add('selected');$('modePoint').classList.remove('selected');};
$('visibilitySelect').onchange=()=>{const rec=records[currentFrame]?.[activeAthleteId];const repeated=activeRepeatCandidate();if(repeated){repeated.visibility=$('visibilitySelect').value;renderRoster();updateControls();paint();}else if(currentFrame>0&&rec?.presence==='PRESENT'){rec.visibility=$('visibilitySelect').value;rec.reviewStatus='DRAFT';reviewed[currentFrame]=false;renderRoster();updateControls();updateReviewBadge();}};
$('cameraSelect').onchange=()=>{cameras[currentFrame]=$('cameraSelect').value;reviewed[currentFrame]=false;updateReviewBadge();};
$('chkGhost').onchange=paint;$('btnPrev').onclick=()=>setFrame(currentFrame-1);$('btnNext').onclick=()=>setFrame(currentFrame+1);
$('btnConfirmAthlete').onclick=()=>{
  let rec=records[currentFrame]?.[activeAthleteId];const repeated=activeRepeatCandidate();
  if(!rec&&repeated){
    rec={...manualBase(),presence:'PRESENT',annotationType:'CENTER_POINT',pointSemantics:'TORSO_CENTER',
      center:clone(repeated.center),box:null,visibility:$('visibilitySelect').value,
      observationMethod:'MANUAL_CONFIRMED_PREVIOUS_CENTER',independentObservation:false,
      sourceFrameIndex:currentFrame-1};
    records[currentFrame][activeAthleteId]=rec;delete repeatCandidates[repeatKey(currentFrame,activeAthleteId)];
  }
  if(!rec){setMessage('Marque uma posição ou um estado antes de confirmar.');return;}
  rec.reviewStatus='HUMAN_CONFIRMED';reviewed[currentFrame]=false;renderRoster();updateControls();updateReviewBadge();paint();setMessage(`${activeAthleteId} confirmado explicitamente no frame ${currentFrame}.`);nextUnconfirmed();
};
$('btnConfirmFrame').onclick=()=>{
  const missing=roster.filter(item=>!records[currentFrame]?.[item.athleteId]);
  if(missing.length){setMessage(`Frame incompleto: faltam ${missing.length} atletas, começando por ${missing[0].athleteId}.`);selectAthlete(missing[0].athleteId);return;}
  const pending=roster.filter(item=>records[currentFrame][item.athleteId].reviewStatus!=='HUMAN_CONFIRMED');
  if(pending.length){setMessage(`Confirmação atleta/frame pendente: ${pending[0].athleteId} e mais ${pending.length-1}.`);selectAthlete(pending[0].athleteId);return;}
  reviewed[currentFrame]=true;updateReviewBadge();setMessage(`Frame ${currentFrame} confirmado após 22 confirmações humanas.`);
};

function buildDocument(version){
  const document={version,datasetSplit:'DEVELOPMENT',purpose:'OFFLINE_TRACKING_BENCHMARK_REFERENCE_ONLY',
    automaticTacticalApproval:false,provenance:'HUMAN_COACH_TRAJECTORY_ANNOTATION',snapId:manifest.snapId,
    evidenceVersion:manifest.evidenceVersion,analysisRunId:manifest.analysisRunId,sourceVideoSha256:manifest.sourceVideoSha256,
    sourceManifestSha256:bootstrap.sourceManifestSha256,
    reviewerId:$('reviewerInput').value.trim(),frameCount:manifest.frameCount,roster:clone(roster),
    frames:manifest.frames.map((frame,index)=>({frameIndex:frame.index,frameSha256:frame.sha256,
      timestampSeconds:frame.timestampSeconds,timestampSemantics:frame.timestampSemantics,cameraState:cameras[index],
      reviewStatus:reviewed[index]?'COACH_REVIEWED':'PENDING_REVIEW',records:clone(listRecords(index))}))};
  if(bootstrap.sourceKind==='CLIP_ANCHOR'){
    document.datasetContext=clone(bootstrap.datasetContext);document.sourceClipAnchorSha256=bootstrap.sourceSha256;
  }else document.sourceCoachGoldSha256=bootstrap.sourceSha256;
  return document;
}
async function postDocument(path,payload){
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-VQC-Token':TOKEN},body:JSON.stringify(payload)});
  const result=await response.json();if(!response.ok)throw new Error(result.error||`HTTP ${response.status}`);return result;
}
$('btnSaveDraft').onclick=async()=>{try{const result=await postDocument('/api/draft',buildDocument(DRAFT_VERSION));setMessage(`Rascunho local salvo com hashes validados: ${result.file}`);}catch(error){setMessage('Falha ao salvar rascunho: '+error.message);}};
$('btnSaveGold').onclick=async()=>{
  const reviewer=$('reviewerInput').value.trim();if(reviewer.length<2||reviewer.length>120){setMessage('Informe o ID do novo revisor (2–120 caracteres).');return;}
  const incomplete=reviewed.findIndex(value=>!value);if(incomplete>=0){setMessage(`Exportação bloqueada: frame ${incomplete} ainda não foi confirmado.`);setFrame(incomplete);return;}
  try{const result=await postDocument('/api/save',buildDocument(FINAL_VERSION));setMessage(`GOLD final salvo em novo arquivo: ${result.file}`);}catch(error){setMessage('Exportação bloqueada: '+error.message);}
};

async function init(){
  try{
    const response=await fetch('/api/bootstrap');if(!response.ok)throw new Error(`Bootstrap HTTP ${response.status}`);bootstrap=await response.json();
    manifest=bootstrap.manifest;FINAL_VERSION=bootstrap.finalVersion;DRAFT_VERSION=bootstrap.draftVersion;roster=bootstrap.roster;records=manifest.frames.map(()=>({}));reviewed=manifest.frames.map(()=>false);cameras=manifest.frames.map(()=>'UNKNOWN');
    if(bootstrap.requireIndependentLaterPoints){
      $('modeBadge').hidden=false;$('repeatControls').hidden=true;$('ghostControl').hidden=true;
      $('chkGhost').checked=false;
    }
    recoveryCandidates=bootstrap.recovery?.candidates||[];
    if(bootstrap.draft){
      $('reviewerInput').value=bootstrap.draft.reviewerId||'';
      bootstrap.draft.frames.forEach((frame,index)=>{cameras[index]=frame.cameraState;reviewed[index]=frame.reviewStatus==='COACH_REVIEWED';for(const rec of frame.records)records[index][rec.athleteId]=rec;});
      setMessage(recoveryCandidates.length?`Rascunho recuperado retomado; ${recoveryCandidates.length} candidatos continuam sujeitos a revisão humana.`:'Rascunho retomado após validação de hashes e linhagem.');
    }else{
      for(const rec of bootstrap.initialRecords)records[0][rec.athleteId]=rec;
      $('reviewerInput').value='';setMessage(bootstrap.requireIndependentLaterPoints?
        'Modo independente: frame 0 e somente identidades importados; marque cada frame posterior diretamente nos pixels atuais.':
        'Frame 0 importado do GOLD humano como âncora; confirme cada atleta. Frames posteriores estão vazios.');
    }
    $('lineageBadge').textContent=`fonte humana ${bootstrap.sourceSha256.slice(0,10)}… · manifesto ${bootstrap.sourceManifestSha256.slice(0,10)}…`;
    $('exporterBadge').textContent=`exportador ${bootstrap.exporterSha256.slice(0,10)}…`;
    images=manifest.frames.map((_,index)=>{const image=new Image();image.src='/frame/'+index;return image;});
    activeAthleteId=roster[0].athleteId;setFrame(0);
  }catch(error){setMessage('Interface indisponível: '+error.message);}
}
init();
</script>
</body>
</html>"""


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: pathlib.Path) -> str:
    return contracts.sha256_file(path)


def verified_frame_bytes(base: pathlib.Path, frame: dict) -> bytes:
    return contracts.secure_read_bytes(
        base / frame["file"], allowed_root=base,
        expected_sha256=frame["sha256"], max_bytes=detector.MAX_FRAME_BYTES)


def is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def validate_point(point: dict):
    if not isinstance(point, dict) or set(point) != {"x", "y"}:
        raise ValueError("Malformed center point")
    if any(not is_number(point[key]) or not 0 <= point[key] <= 1 for key in ("x", "y")):
        raise ValueError("Center point outside 0-1")


def validate_box(box: dict):
    if not isinstance(box, dict) or set(box) != {"x", "y", "width", "height"}:
        raise ValueError("Malformed bounding box")
    if any(not is_number(box[key]) or not 0 <= box[key] <= 1 for key in box):
        raise ValueError("Box outside 0-1")
    if (box["width"] <= 0 or box["height"] <= 0 or
            box["x"] + box["width"] > 1.000001 or box["y"] + box["height"] > 1.000001):
        raise ValueError("Box exceeds frame bounds")


def read_source_gold(path: pathlib.Path, manifest: dict):
    """Validate the human COACH GOLD and return its immutable frame-0 lineage."""
    raw = contracts.secure_read_bytes(path, max_bytes=MAX_SOURCE_GOLD_BYTES)
    try:
        source = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError("Source COACH GOLD is not valid UTF-8 JSON") from error
    if (not isinstance(source, dict) or source.get("version") != SOURCE_GOLD_VERSION or
            source.get("datasetSplit") != "DEVELOPMENT" or
            source.get("provenance") != "HUMAN_COACH_ANNOTATION"):
        raise ValueError("Source must be a DEVELOPMENT human COACH GOLD")
    for key in ("snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256"):
        if source.get(key) != manifest.get(key):
            raise ValueError("Source COACH GOLD lineage mismatch: " + key)
    frames = source.get("frames")
    if not isinstance(frames, list) or len(frames) != manifest["frameCount"]:
        raise ValueError("Source COACH GOLD frame count mismatch")
    for reference, frame in zip(manifest["frames"], frames):
        if (not isinstance(frame, dict) or frame.get("frameIndex") != reference["index"] or
                frame.get("frameSha256") != reference["sha256"] or
                frame.get("timestampSeconds") != reference["timestampSeconds"] or
                frame.get("reviewStatus") != "COACH_REVIEWED"):
            raise ValueError("Source COACH GOLD frame lineage mismatch")

    boxes = frames[0].get("boxes")
    if not isinstance(boxes, list) or len(boxes) != 22:
        raise ValueError("Frame 0 must contain exactly 22 human athlete boxes")
    roster = []
    initial_records = []
    seen_ids = set()
    seen_annotations = set()
    for annotation in boxes:
        if not isinstance(annotation, dict):
            raise ValueError("Malformed frame-0 human annotation")
        athlete_id = annotation.get("athleteId")
        annotation_id = annotation.get("annotationId")
        if (not isinstance(athlete_id, str) or not 1 <= len(athlete_id) <= 80 or
                athlete_id in seen_ids):
            raise ValueError("Frame 0 requires 22 unique confirmed athlete IDs")
        if (not isinstance(annotation_id, str) or not 1 <= len(annotation_id) <= 120 or
                annotation_id in seen_annotations):
            raise ValueError("Frame 0 requires unique source annotation IDs")
        if annotation.get("identityConfidence") != "COACH_CONFIRMED":
            raise ValueError("Frame-0 athlete identity is not human-confirmed: " + athlete_id)
        visibility = annotation.get("visibility")
        if visibility not in PRESENT_VISIBILITIES:
            raise ValueError("Invalid frame-0 visibility: " + str(visibility))
        validate_box(annotation.get("box"))
        seen_ids.add(athlete_id)
        seen_annotations.add(annotation_id)
        roster.append({
            "athleteId": athlete_id,
            "sourceFrameIndex": 0,
            "sourceAnnotationId": annotation_id,
        })
        initial_records.append({
            "athleteId": athlete_id,
            "presence": "PRESENT",
            "annotationType": "BOUNDING_BOX",
            "pointSemantics": None,
            "center": None,
            "box": dict(annotation["box"]),
            "visibility": visibility,
            "observationMethod": "ANCHORED_FRAME_0",
            "independentObservation": False,
            "sourceFrameIndex": 0,
            "sourceAnnotationId": annotation_id,
            "reviewStatus": "DRAFT",
        })
    return source, sha256_bytes(raw), roster, initial_records


def read_source_anchor(path: pathlib.Path, manifest: dict):
    """Validate a complete frame-0 clip anchor without reading later human labels."""
    source, raw = contracts.read_json(path)
    if len(raw) > MAX_SOURCE_GOLD_BYTES:
        raise ValueError("Source clip anchor exceeds size limit")
    contracts.validate_anchor(source, final=True)
    lineage = source["lineage"]
    for actual, expected, label in (
        (lineage["snapId"], manifest["snapId"], "snapId"),
        (lineage["evidenceVersion"], manifest["evidenceVersion"], "evidenceVersion"),
        (lineage["analysisRunId"], manifest["analysisRunId"], "analysisRunId"),
        (lineage["sourceVideoSha256"], manifest["sourceVideoSha256"], "sourceVideoSha256"),
        (lineage["sourceFrame0Sha256"], manifest["frames"][0]["sha256"], "frame0 SHA-256"),
        (lineage["frame0TimestampSeconds"], manifest["frames"][0]["timestampSeconds"], "frame0 timestamp"),
    ):
        if actual != expected:
            raise ValueError("Source clip anchor lineage mismatch: " + label)
    roster = []
    initial_records = []
    for athlete in source["athletes"]:
        roster.append({
            "athleteId": athlete["athleteId"],
            "sourceFrameIndex": 0,
            "sourceAnnotationId": athlete["annotationId"],
        })
        initial_records.append({
            "athleteId": athlete["athleteId"],
            "presence": "PRESENT",
            "annotationType": "BOUNDING_BOX",
            "pointSemantics": None,
            "center": None,
            "box": copy.deepcopy(athlete["box"]),
            "visibility": athlete["visibility"],
            "observationMethod": "ANCHORED_FRAME_0",
            "independentObservation": False,
            "sourceFrameIndex": 0,
            "sourceAnnotationId": athlete["annotationId"],
            "reviewStatus": "DRAFT",
        })
    dataset_context = {
        "datasetId": lineage["datasetId"],
        "videoId": lineage["videoId"],
        "clipId": lineage["clipId"],
        "correlationGroupId": lineage["correlationGroupId"],
        "split": lineage["split"],
        "sourceDatasetRegistrySha256": lineage["sourceDatasetRegistrySha256"],
    }
    return source, sha256_bytes(raw), roster, initial_records, dataset_context


def require_exact_fields(value: dict, fields: set[str], label: str):
    if not isinstance(value, dict) or set(value) != fields:
        raise ValueError(f"Malformed {label}")


def read_legacy_recovery(path: pathlib.Path, expected_sha256: str, manifest: dict,
                         manifest_sha: str, source_gold_sha: str, roster: list) -> dict:
    """Read the known legacy export as pending candidates, never as confirmed records."""
    raw = contracts.secure_read_bytes(path, max_bytes=MAX_LEGACY_RECOVERY_BYTES)
    actual_sha = sha256_bytes(raw)
    if actual_sha != expected_sha256.lower():
        raise ValueError("Legacy trajectory SHA-256 mismatch")
    try:
        legacy = json.loads(raw)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError("Legacy trajectory recovery input is not valid UTF-8 JSON") from error

    require_exact_fields(legacy, {
        "version", "datasetSplit", "provenance", "snapId", "evidenceVersion",
        "analysisRunId", "sourceVideoSha256", "sourceGoldDetectionSha256", "reviewerId",
        "frameCount", "roster", "frames"
    }, "legacy trajectory root")
    if (legacy["version"] != FINAL_VERSION or legacy["datasetSplit"] != "DEVELOPMENT" or
            legacy["provenance"] != PROVENANCE):
        raise ValueError("Legacy trajectory is not the supported DEVELOPMENT human export")
    if legacy["sourceGoldDetectionSha256"] != source_gold_sha:
        raise ValueError("Legacy trajectory does not reference the current source COACH GOLD")
    for key in ("snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256"):
        if legacy[key] != manifest[key]:
            raise ValueError("Legacy trajectory lineage mismatch: " + key)
    if legacy["frameCount"] != manifest["frameCount"]:
        raise ValueError("Legacy trajectory frame count mismatch")

    expected_ids = [entry["athleteId"] for entry in roster]
    legacy_roster = legacy["roster"]
    if not isinstance(legacy_roster, list) or len(legacy_roster) != 22:
        raise ValueError("Legacy trajectory roster must contain exactly 22 athletes")
    legacy_ids = []
    for entry in legacy_roster:
        require_exact_fields(entry, {"athleteId", "side"}, "legacy roster entry")
        if not isinstance(entry["athleteId"], str) or not isinstance(entry["side"], str):
            raise ValueError("Malformed legacy roster identity")
        legacy_ids.append(entry["athleteId"])
    if legacy_ids != expected_ids or len(set(legacy_ids)) != 22:
        raise ValueError("Legacy roster identities/order do not match the source COACH GOLD")

    frames = legacy["frames"]
    if not isinstance(frames, list) or len(frames) != manifest["frameCount"]:
        raise ValueError("Legacy trajectory must contain every manifest frame")
    candidates = []
    for reference, frame in zip(manifest["frames"], frames):
        require_exact_fields(frame, {
            "frameIndex", "frameSha256", "timestampSeconds", "cameraState",
            "reviewStatus", "records"
        }, "legacy trajectory frame")
        if (frame["frameIndex"] != reference["index"] or
                frame["frameSha256"] != reference["sha256"] or
                frame["timestampSeconds"] != reference["timestampSeconds"] or
                frame["cameraState"] not in CAMERA_STATES):
            raise ValueError("Legacy trajectory frame lineage mismatch")
        records = frame["records"]
        if not isinstance(records, list) or len(records) != 22:
            raise ValueError("Legacy trajectory frame must contain 22 records")
        seen = set()
        by_id = {}
        for record in records:
            require_exact_fields(record, {
                "athleteId", "presence", "annotationType", "center", "box", "visibility",
                "observationMethod"
            }, "legacy athlete record")
            athlete_id = record["athleteId"]
            if athlete_id not in expected_ids or athlete_id in seen:
                raise ValueError("Duplicate or unknown legacy athlete record")
            seen.add(athlete_id)
            by_id[athlete_id] = record
        if [record["athleteId"] for record in records] != expected_ids:
            raise ValueError("Legacy athlete record order does not match the imported roster")

        for athlete_id in expected_ids:
            record = by_id[athlete_id]
            if reference["index"] == 0:
                if record["observationMethod"] != "ANCHORED_FRAME_0":
                    raise ValueError("Legacy frame 0 is not marked as an anchor")
                continue
            presence = record["presence"]
            if presence not in PRESENCE_STATES:
                raise ValueError("Invalid legacy presence state")
            candidate = {
                "frameIndex": reference["index"],
                "athleteId": athlete_id,
                "presence": presence,
                "legacyAnnotationType": record["annotationType"],
                "center": copy.deepcopy(record["center"]),
                "box": copy.deepcopy(record["box"]),
                "visibility": record["visibility"],
                "legacyObservationMethod": record["observationMethod"],
                "recoveryStatus": "PENDING_HUMAN_REVIEW",
            }
            if presence == "PRESENT":
                if record["visibility"] not in PRESENT_VISIBILITIES or record["observationMethod"] != "MANUAL_OBSERVATION":
                    raise ValueError("Malformed legacy present observation")
                if record["annotationType"] == "POINT":
                    validate_point(record["center"])
                    if record["box"] is not None:
                        raise ValueError("Legacy POINT unexpectedly contains a box")
                elif record["annotationType"] == "BOX":
                    validate_box(record["box"])
                    if record["center"] is not None:
                        raise ValueError("Legacy BOX unexpectedly contains a center")
                else:
                    raise ValueError("Unsupported legacy spatial annotation type")
            else:
                if (record["annotationType"] != "UNOBSERVED" or record["center"] is not None or
                        record["box"] is not None or record["visibility"] is not None or
                        record["observationMethod"] != "MANUAL_VISIBILITY_STATE"):
                    raise ValueError("Malformed legacy non-observable state")
            candidates.append(candidate)

    coordinate_count = sum(item["center"] is not None or item["box"] is not None
                           for item in candidates)
    return {
        "version": RECOVERY_VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": RECOVERY_PURPOSE,
        "automaticTacticalApproval": False,
        "sourceLegacyTrajectoryPath": str(path),
        "sourceLegacyTrajectorySha256": actual_sha,
        "sourceManifestSha256": manifest_sha,
        "sourceCoachGoldSha256": source_gold_sha,
        "snapId": manifest["snapId"],
        "analysisRunId": manifest["analysisRunId"],
        "evidenceVersion": manifest["evidenceVersion"],
        "createdAtUtc": datetime.now(timezone.utc).isoformat(),
        "candidateCount": len(candidates),
        "coordinateCandidateCount": coordinate_count,
        "candidates": candidates,
    }


def build_recovery_draft(manifest: dict, manifest_sha: str, source_gold_sha: str,
                         roster: list, initial_records: list) -> dict:
    pending_anchors = copy.deepcopy(initial_records)
    for record in pending_anchors:
        record["reviewStatus"] = "DRAFT"
    return {
        "version": DRAFT_VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": PURPOSE,
        "automaticTacticalApproval": False,
        "provenance": PROVENANCE,
        "snapId": manifest["snapId"],
        "evidenceVersion": manifest["evidenceVersion"],
        "analysisRunId": manifest["analysisRunId"],
        "sourceVideoSha256": manifest["sourceVideoSha256"],
        "sourceManifestSha256": manifest_sha,
        "sourceCoachGoldSha256": source_gold_sha,
        "reviewerId": "",
        "frameCount": manifest["frameCount"],
        "roster": copy.deepcopy(roster),
        "frames": [{
            "frameIndex": frame["index"],
            "frameSha256": frame["sha256"],
            "timestampSeconds": frame["timestampSeconds"],
            "timestampSemantics": frame["timestampSemantics"],
            "cameraState": "UNKNOWN",
            "reviewStatus": "PENDING_REVIEW",
            "records": copy.deepcopy(pending_anchors) if frame["index"] == 0 else [],
        } for frame in manifest["frames"]],
    }


def validate_record(record: dict, frame_index: int, roster_entry: dict, anchor: dict, final: bool):
    fields = {
        "athleteId", "presence", "annotationType", "pointSemantics", "center", "box",
        "visibility", "observationMethod", "independentObservation", "sourceFrameIndex",
        "sourceAnnotationId", "reviewStatus"
    }
    if not isinstance(record, dict) or set(record) != fields:
        raise ValueError("Malformed athlete trajectory record")
    if record["athleteId"] != roster_entry["athleteId"]:
        raise ValueError("Athlete record does not match imported roster")
    if record["reviewStatus"] not in ("DRAFT", "HUMAN_CONFIRMED"):
        raise ValueError("Invalid athlete review status")
    if final and record["reviewStatus"] != "HUMAN_CONFIRMED":
        raise ValueError("Every athlete/frame requires explicit human confirmation")

    if frame_index == 0:
        for key, expected in anchor.items():
            if key != "reviewStatus" and record[key] != expected:
                raise ValueError("Frame-0 anchor provenance or geometry changed")
    else:
        repeated_center = record["observationMethod"] == "MANUAL_CONFIRMED_PREVIOUS_CENTER"
        if repeated_center:
            if (record["reviewStatus"] != "HUMAN_CONFIRMED" or
                    record["independentObservation"] is not False or
                    record["sourceFrameIndex"] != frame_index - 1 or
                    record["sourceAnnotationId"] is not None):
                raise ValueError("Repeated center requires explicit confirmation and previous-frame provenance")
        elif (record["observationMethod"] == "ANCHORED_FRAME_0" or
              record["independentObservation"] is not True or
              record["sourceFrameIndex"] is not None or record["sourceAnnotationId"] is not None):
            raise ValueError("Later frames must be independent human observations")

    presence = record["presence"]
    if presence not in PRESENCE_STATES:
        raise ValueError("Invalid presence state")
    annotation_type = record["annotationType"]
    if presence == "PRESENT":
        if record["visibility"] not in PRESENT_VISIBILITIES:
            raise ValueError("PRESENT athlete requires explicit visibility")
        if frame_index > 0 and record["observationMethod"] not in (
                "MANUAL_OBSERVATION", "MANUAL_CONFIRMED_PREVIOUS_CENTER"):
            raise ValueError("Later PRESENT athlete must be a manual observation")
        if (record["observationMethod"] == "MANUAL_CONFIRMED_PREVIOUS_CENTER" and
                annotation_type != "CENTER_POINT"):
            raise ValueError("Repeated previous-frame observation is valid only for TORSO_CENTER")
        if annotation_type == "CENTER_POINT":
            if (record["pointSemantics"] != "TORSO_CENTER" or record["box"] is not None or
                    record["center"] is None):
                raise ValueError("CENTER_POINT requires TORSO_CENTER only")
            validate_point(record["center"])
        elif annotation_type == "BOUNDING_BOX":
            if (record["pointSemantics"] is not None or record["center"] is not None or
                    record["box"] is None):
                raise ValueError("BOUNDING_BOX cannot contain a manual center point")
            validate_box(record["box"])
        else:
            raise ValueError("PRESENT athlete cannot be UNOBSERVED")
    else:
        if (annotation_type != "UNOBSERVED" or record["pointSemantics"] is not None or
                record["center"] is not None or record["box"] is not None or
                record["visibility"] is not None):
            raise ValueError("Non-present athlete cannot have spatial coordinates or visibility")
        if frame_index == 0 or record["observationMethod"] != "MANUAL_VISIBILITY_STATE":
            raise ValueError("Non-present state must be an independent manual visibility state")


def validate_document(document: dict, manifest: dict, expected_source_gold_sha: str,
                       expected_manifest_sha: str, expected_roster: list,
                       initial_records: list, final: bool,
                       source_kind: str = "COACH_GOLD", dataset_context: dict | None = None):
    top_fields = {
        "version", "datasetSplit", "purpose", "automaticTacticalApproval", "provenance",
        "snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256",
        "sourceManifestSha256", "reviewerId", "frameCount",
        "roster", "frames"
    }
    if source_kind == "CLIP_ANCHOR":
        top_fields.update({"datasetContext", "sourceClipAnchorSha256"})
    else:
        top_fields.add("sourceCoachGoldSha256")
    if not isinstance(document, dict) or set(document) != top_fields:
        raise ValueError("Malformed Trajectory GOLD structure")
    expected_version = ((MULTICLIP_FINAL_VERSION if final else MULTICLIP_DRAFT_VERSION)
                        if source_kind == "CLIP_ANCHOR" else
                        (FINAL_VERSION if final else DRAFT_VERSION))
    if (document["version"] != expected_version or document["datasetSplit"] != "DEVELOPMENT" or
            document["purpose"] != PURPOSE or document["automaticTacticalApproval"] is not False or
            document["provenance"] != PROVENANCE):
        raise ValueError("Invalid trajectory contract, purpose, or attempted HOLDOUT")
    for key in ("snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256"):
        if document[key] != manifest[key]:
            raise ValueError("Manifest provenance mismatch: " + key)
    if source_kind == "CLIP_ANCHOR":
        if document["sourceClipAnchorSha256"] != expected_source_gold_sha:
            raise ValueError("Source clip-anchor SHA-256 mismatch")
        if document["datasetContext"] != dataset_context:
            raise ValueError("Trajectory dataset context does not preserve clip-anchor lineage")
    elif document["sourceCoachGoldSha256"] != expected_source_gold_sha:
        raise ValueError("Source COACH GOLD SHA-256 mismatch")
    if document["sourceManifestSha256"] != expected_manifest_sha:
        raise ValueError("Manifest SHA-256 mismatch")
    reviewer = document["reviewerId"]
    if not isinstance(reviewer, str) or len(reviewer) > 120 or (final and len(reviewer) < 2):
        raise ValueError("Missing or invalid reviewer ID")
    if document["frameCount"] != manifest["frameCount"]:
        raise ValueError("Frame count mismatch")
    if document["roster"] != expected_roster:
        raise ValueError("Roster must exactly preserve the 22 imported identities and provenance")

    frames = document["frames"]
    if not isinstance(frames, list) or len(frames) != manifest["frameCount"]:
        raise ValueError("All manifest frames must be represented")
    roster_by_id = {item["athleteId"]: item for item in expected_roster}
    anchors_by_id = {item["athleteId"]: item for item in initial_records}
    frame_fields = {
        "frameIndex", "frameSha256", "timestampSeconds", "timestampSemantics",
        "cameraState", "reviewStatus", "records"
    }
    for reference, frame in zip(manifest["frames"], frames):
        if not isinstance(frame, dict) or set(frame) != frame_fields:
            raise ValueError("Malformed trajectory frame")
        if (frame["frameIndex"] != reference["index"] or frame["frameSha256"] != reference["sha256"] or
                frame["timestampSeconds"] != reference["timestampSeconds"] or
                frame["timestampSemantics"] != reference["timestampSemantics"] or
                frame["cameraState"] not in CAMERA_STATES):
            raise ValueError("Frame reference/review mismatch")
        if frame["reviewStatus"] not in ("PENDING_REVIEW", "COACH_REVIEWED"):
            raise ValueError("Invalid frame review status")
        if final and frame["reviewStatus"] != "COACH_REVIEWED":
            raise ValueError("Final export requires every frame to be reviewed")
        frame_records = frame["records"]
        if not isinstance(frame_records, list) or len(frame_records) > 22:
            raise ValueError("Invalid trajectory record list")
        if reference["index"] == 0 and len(frame_records) != 22:
            raise ValueError("Frame 0 must retain all 22 imported anchors")
        if (final or frame["reviewStatus"] == "COACH_REVIEWED") and len(frame_records) != 22:
            raise ValueError("Reviewed frame is incomplete")
        seen = set()
        for record in frame_records:
            athlete_id = record.get("athleteId") if isinstance(record, dict) else None
            if athlete_id not in roster_by_id or athlete_id in seen:
                raise ValueError("Duplicate or unknown athlete record")
            seen.add(athlete_id)
            validate_record(record, reference["index"], roster_by_id[athlete_id],
                            anchors_by_id.get(athlete_id), final)
        if frame["reviewStatus"] == "COACH_REVIEWED" and any(
                record["reviewStatus"] != "HUMAN_CONFIRMED" for record in frame_records):
            raise ValueError("Reviewed frame contains unconfirmed athlete records")
        if final and seen != set(roster_by_id):
            raise ValueError("Final frame does not contain all imported identities")


def validate_trajectory_gold(document: dict, manifest: dict, expected_source_gold_sha: str,
                              expected_manifest_sha: str, expected_roster: list,
                              initial_records: list, source_kind: str = "COACH_GOLD",
                              dataset_context: dict | None = None):
    validate_document(document, manifest, expected_source_gold_sha, expected_manifest_sha,
                      expected_roster, initial_records, final=True,
                      source_kind=source_kind, dataset_context=dataset_context)


def validate_trajectory_draft(document: dict, manifest: dict, expected_source_gold_sha: str,
                               expected_manifest_sha: str, expected_roster: list,
                               initial_records: list, source_kind: str = "COACH_GOLD",
                               dataset_context: dict | None = None):
    validate_document(document, manifest, expected_source_gold_sha, expected_manifest_sha,
                      expected_roster, initial_records, final=False,
                      source_kind=source_kind, dataset_context=dataset_context)


def validate_independent_later_points(document: dict):
    """Reject copied spatial references in the independent re-observation mode."""
    for frame in document["frames"]:
        if frame["frameIndex"] == 0:
            continue
        for record in frame["records"]:
            if (record["observationMethod"] == "MANUAL_CONFIRMED_PREVIOUS_CENTER" or
                    record["independentObservation"] is not True or
                    record["sourceFrameIndex"] is not None or
                    record["sourceAnnotationId"] is not None):
                raise ValueError(
                    "Independent review forbids repeated or source-derived later positions")


def atomic_write_json(path: pathlib.Path, document: dict):
    contracts.atomic_write_json(path, document)


def write_new_json(path: pathlib.Path, document: dict):
    encoded = (json.dumps(document, indent=2, allow_nan=False) + "\n").encode("utf-8")
    contracts.secure_create_bytes(path, encoded)


def recovery_metadata_path(draft_path: pathlib.Path) -> pathlib.Path:
    return draft_path.with_name(draft_path.name + ".recovery.json")


def validate_recovery_metadata(document: dict, expected: dict):
    require_exact_fields(document, set(expected), "trajectory recovery metadata")
    for key, value in expected.items():
        if key != "createdAtUtc" and document[key] != value:
            raise ValueError("Trajectory recovery metadata mismatch: " + key)
    try:
        created = datetime.fromisoformat(document["createdAtUtc"])
    except (TypeError, ValueError) as error:
        raise ValueError("Invalid trajectory recovery creation timestamp") from error
    if created.tzinfo is None:
        raise ValueError("Trajectory recovery timestamp must include a timezone")


def prepare_legacy_recovery(legacy_path: pathlib.Path, expected_legacy_sha: str,
                            draft_path: pathlib.Path, manifest: dict, manifest_sha: str,
                            source_gold_sha: str, roster: list, initial_records: list):
    expected = read_legacy_recovery(legacy_path, expected_legacy_sha, manifest, manifest_sha,
                                    source_gold_sha, roster)
    metadata_path = recovery_metadata_path(draft_path)
    try:
        metadata_path.relative_to(REPOSITORY_ROOT)
        raise ValueError("Recovery metadata must remain outside the Git repository")
    except ValueError as error:
        if str(error).endswith("outside the Git repository"):
            raise
    if metadata_path.exists():
        metadata, metadata_raw = contracts.read_json(metadata_path)
        if len(metadata_raw) > MAX_PAYLOAD_BYTES:
            raise ValueError("Oversized trajectory recovery metadata")
        validate_recovery_metadata(metadata, expected)
    else:
        metadata = expected
        write_new_json(metadata_path, metadata)

    if not draft_path.exists():
        draft = build_recovery_draft(manifest, manifest_sha, source_gold_sha,
                                     roster, initial_records)
        validate_trajectory_draft(draft, manifest, source_gold_sha, manifest_sha,
                                  roster, initial_records)
        write_new_json(draft_path, draft)
    return metadata, metadata_path


def resolve_output_paths(output_path: pathlib.Path, draft_path: pathlib.Path | None,
                         manifest_path: pathlib.Path, source_gold_path: pathlib.Path,
                         protected_paths: tuple[pathlib.Path, ...] = ()):
    output = contracts.absolute_local_path(output_path)
    draft = (draft_path if draft_path is not None else
             output.with_name(output.stem + ".draft.json"))
    draft = contracts.absolute_local_path(draft)
    for path, label in ((output, "output"), (draft, "draft")):
        if path.suffix.lower() != ".json" or not path.parent.is_dir():
            raise ValueError(f"{label} must be a JSON path in an existing directory")
        contracts._assert_no_reparse_components(path.parent)
        if path in (manifest_path, source_gold_path, *protected_paths):
            raise ValueError(f"{label} cannot overwrite an input file")
        try:
            path.relative_to(REPOSITORY_ROOT)
            raise ValueError(f"{label} must remain outside the Git repository")
        except ValueError as error:
            if str(error).endswith("outside the Git repository"):
                raise
    if output == draft:
        raise ValueError("Draft and final output must use different paths")
    if output.exists():
        raise ValueError("Final output must be a NEW path; existing GOLD is never overwritten")
    if draft.exists() and draft.is_symlink():
        raise ValueError("Draft path cannot be a symbolic link")
    return output, draft


def run(manifest_path: pathlib.Path, source_gold_path: pathlib.Path,
        output_path: pathlib.Path, draft_path: pathlib.Path | None,
        port: int, open_browser: bool = True,
        legacy_recovery_path: pathlib.Path | None = None,
        expected_legacy_sha: str | None = None,
         prepare_recovery_only: bool = False,
         source_anchor: bool = False,
         dataset_registry_path: pathlib.Path | None = None,
         access_ledger_path: pathlib.Path | None = None,
         actor: str | None = None,
         clip_id: str | None = None,
         require_independent_later_points: bool = False):
    exporter_path = pathlib.Path(__file__).resolve(strict=True)
    exporter_sha = sha256_file(exporter_path)
    manifest_path = contracts.absolute_local_path(manifest_path)
    source_gold_path = contracts.absolute_local_path(source_gold_path)
    registry_path = contracts.absolute_local_path(dataset_registry_path) if dataset_registry_path else None
    if source_anchor:
        if registry_path is None or access_ledger_path is None or actor is None:
            raise ValueError("Multiclip annotation requires registry, access ledger and actor")
        preflight_registry, preflight_registry_raw = contracts.read_json(registry_path)
        contracts.validate_dataset(preflight_registry)
        if clip_id is None:
            if len(preflight_registry["clips"]) != 1:
                raise ValueError("Multiclip annotation requires an explicit clip ID")
            clip_id = preflight_registry["clips"][0]["clipId"]
        if not any(item["clipId"] == clip_id for item in preflight_registry["clips"]):
            raise ValueError("Unknown multiclip annotation clip ID")
        contracts.authorize_clip_operation(
            registry_path, access_ledger_path,
            clip_id=clip_id, actor=actor, operation="ANNOTATION")
    if (legacy_recovery_path is None) != (expected_legacy_sha is None):
        raise ValueError("Legacy recovery path and expected SHA-256 must be provided together")
    if expected_legacy_sha is not None and (
            len(expected_legacy_sha) != 64 or
            any(character not in "0123456789abcdefABCDEF" for character in expected_legacy_sha)):
        raise ValueError("Expected legacy recovery SHA-256 must be 64 hexadecimal characters")
    legacy_path = contracts.absolute_local_path(legacy_recovery_path) if legacy_recovery_path else None
    manifest, manifest_raw = contracts.read_json(manifest_path)
    manifest_sha = sha256_bytes(manifest_raw)
    manifest = detector.validate_manifest_document(manifest)
    dataset_context = None
    registry_sha = None
    if source_anchor:
        source_gold, source_gold_sha, roster, initial_records, dataset_context = read_source_anchor(
            source_gold_path, manifest)
        initial_torso_centers = [{
            "athleteId": athlete["athleteId"],
            "center": copy.deepcopy(athlete["torsoCenter"]),
            "visibility": athlete["visibility"],
            "reviewStatus": athlete["reviewStatus"],
        } for athlete in source_gold["athletes"]]
        if registry_path is None:
            raise ValueError("Multiclip source anchor requires --dataset-registry")
        registry, registry_raw = contracts.read_json(registry_path)
        registry_sha = sha256_bytes(registry_raw)
        contracts.validate_anchor_against_dataset(source_gold, registry, registry_sha)
        if source_gold["lineage"]["clipId"] != clip_id:
            raise ValueError("Source clip anchor does not match the authorized clip")
        if source_gold["lineage"]["sourceManifestSha256"] != manifest_sha:
            raise ValueError("Source clip-anchor manifest SHA-256 mismatch")
        if legacy_path:
            raise ValueError("Legacy recovery is supported only with the historical COACH GOLD source")
        source_kind = "CLIP_ANCHOR"
    else:
        source_gold, source_gold_sha, roster, initial_records = read_source_gold(source_gold_path, manifest)
        source_kind = "COACH_GOLD"
        initial_torso_centers = []
    output, draft = resolve_output_paths(
        output_path, draft_path, manifest_path, source_gold_path,
        tuple(path for path in (legacy_path, registry_path) if path is not None))
    base = manifest_path.parent
    for frame in manifest["frames"]:
        verified_frame_bytes(base, frame)
    recovery = None
    recovery_path = None
    recovery_sha = None
    if legacy_path:
        recovery, recovery_path = prepare_legacy_recovery(
            legacy_path, expected_legacy_sha, draft, manifest, manifest_sha,
            source_gold_sha, roster, initial_records)
        recovery_sha = sha256_file(recovery_path)

    def verify_inputs_unchanged():
        if sha256_file(exporter_path) != exporter_sha:
            raise ValueError("Exporter source changed during the session; restart the annotator")
        if sha256_file(manifest_path) != manifest_sha:
            raise ValueError("Manifest changed during annotation session")
        if sha256_file(source_gold_path) != source_gold_sha:
            raise ValueError("Source human anchor changed during annotation session")
        if registry_path and sha256_file(registry_path) != registry_sha:
            raise ValueError("Dataset registry changed during annotation session")
        if legacy_path and sha256_file(legacy_path) != expected_legacy_sha.lower():
            raise ValueError("Legacy trajectory changed during recovery session")
        if recovery_path and sha256_file(recovery_path) != recovery_sha:
            raise ValueError("Recovery metadata changed during annotation session")
        for frame in manifest["frames"]:
            verified_frame_bytes(base, frame)

    def load_draft():
        if not draft.exists():
            return None
        candidate, raw = contracts.read_json(draft)
        if len(raw) > MAX_PAYLOAD_BYTES:
            raise ValueError("Unsafe or oversized draft file")
        validate_trajectory_draft(candidate, manifest, source_gold_sha, manifest_sha,
                                  roster, initial_records, source_kind, dataset_context)
        if require_independent_later_points:
            validate_independent_later_points(candidate)
        return candidate

    # Invalid drafts fail closed instead of being silently ignored.
    load_draft()
    if prepare_recovery_only:
        if recovery is None:
            raise ValueError("--prepare-recovery-only requires --recover-legacy")
        print("Recovery draft prepared: " + str(draft), flush=True)
        print("Recovery metadata prepared: " + str(recovery_path), flush=True)
        print(f"Coordinates recovered as pending candidates: {recovery['coordinateCandidateCount']}",
              flush=True)
        return {
            "draft": draft,
            "metadata": recovery_path,
            "candidateCount": recovery["candidateCount"],
            "coordinateCandidateCount": recovery["coordinateCandidateCount"],
        }
    token = secrets.token_urlsafe(32)
    write_lock = threading.Lock()

    class Handler(http.server.BaseHTTPRequestHandler):
        def reply(self, status: int, content: bytes, mime: str):
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Content-Security-Policy",
                             "default-src 'self'; img-src 'self' data:; style-src 'unsafe-inline'; "
                             "script-src 'unsafe-inline'; connect-src 'self'; font-src 'self'")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def json_reply(self, status: int, payload: dict):
            self.reply(status, json.dumps(payload).encode("utf-8"), "application/json")

        def trusted_host(self):
            return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

        def do_GET(self):
            if not self.trusted_host():
                self.reply(403, b"Local host only", "text/plain")
                return
            if self.path == "/":
                content = HTML.replace("__TOKEN__", json.dumps(token)).encode("utf-8")
                self.reply(200, content, "text/html; charset=utf-8")
                return
            if self.path == "/api/bootstrap":
                try:
                    verify_inputs_unchanged()
                    payload = {
                        "manifest": manifest,
                        "roster": roster,
                        "initialRecords": initial_records,
                        "initialTorsoCenters": initial_torso_centers,
                        "sourceManifestSha256": manifest_sha,
                        "sourceKind": source_kind,
                        "sourceSha256": source_gold_sha,
                        "datasetContext": dataset_context,
                        "finalVersion": (MULTICLIP_FINAL_VERSION if source_anchor else FINAL_VERSION),
                        "draftVersion": (MULTICLIP_DRAFT_VERSION if source_anchor else DRAFT_VERSION),
                        "sourceReviewerId": source_gold.get("reviewerId"),
                        "requireIndependentLaterPoints": require_independent_later_points,
                        "exporterSha256": exporter_sha,
                        "recovery": None if recovery is None else {
                            "sourceLegacyTrajectorySha256": recovery["sourceLegacyTrajectorySha256"],
                            "candidateCount": recovery["candidateCount"],
                            "coordinateCandidateCount": recovery["coordinateCandidateCount"],
                            "candidates": recovery["candidates"],
                        },
                        "draft": load_draft(),
                    }
                    self.json_reply(200, payload)
                except (ValueError, OSError, json.JSONDecodeError) as error:
                    self.json_reply(409, {"error": str(error)})
                return
            if self.path.startswith("/frame/"):
                try:
                    index = int(self.path[len("/frame/"):])
                    if index < 0 or index >= manifest["frameCount"]:
                        raise ValueError("Frame index outside manifest")
                    self.reply(200, verified_frame_bytes(base, manifest["frames"][index]), "image/jpeg")
                except (ValueError, IndexError, OSError):
                    self.reply(404, b"Missing or altered image", "text/plain")
                return
            self.reply(404, b"Not found", "text/plain")

        def do_POST(self):
            expected_origin = f"http://127.0.0.1:{self.server.server_port}"
            if (not self.trusted_host() or self.path not in ("/api/draft", "/api/save") or
                    self.headers.get("X-VQC-Token") != token or
                    self.headers.get("Origin") != expected_origin):
                self.json_reply(403, {"error": "Invalid local origin or access token"})
                return
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 10 <= size <= MAX_PAYLOAD_BYTES:
                    raise ValueError("Unexpected payload size")
                document = json.loads(self.rfile.read(size))
                with write_lock:
                    verify_inputs_unchanged()
                    if self.path == "/api/draft":
                        validate_trajectory_draft(document, manifest, source_gold_sha, manifest_sha,
                                                  roster, initial_records, source_kind, dataset_context)
                        if require_independent_later_points:
                            validate_independent_later_points(document)
                        atomic_write_json(draft, document)
                        target = draft
                    else:
                        validate_trajectory_gold(document, manifest, source_gold_sha, manifest_sha,
                                                 roster, initial_records, source_kind, dataset_context)
                        if require_independent_later_points:
                            validate_independent_later_points(document)
                        write_new_json(output, document)
                        target = output
                self.json_reply(201, {"file": str(target)})
            except (ValueError, TypeError, KeyError, OSError, json.JSONDecodeError) as error:
                self.json_reply(422, {"error": str(error)})

        def log_message(self, format, *args):
            return

    with http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        address = f"http://127.0.0.1:{server.server_port}/"
        print("VQC Trajectory GOLD annotator listening ONLY on " + address, flush=True)
        print("Exporter SHA-256: " + exporter_sha, flush=True)
        if recovery is not None:
            print(f"Recovery candidates pending human review: {recovery['candidateCount']}", flush=True)
        print("No detector/tracker predictions are loaded. Press Ctrl+C to stop.", flush=True)
        if open_browser:
            webbrowser.open(address)
        server.serve_forever()


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True, help="Path to dense-manifest.json")
    parser.add_argument("--source-gold", help="Immutable VQC 7.3.3 human COACH GOLD")
    parser.add_argument("--source-anchor", help="Immutable VQC 7.3.4-E human frame-0 clip anchor")
    parser.add_argument("--dataset-registry", help="Frozen multiclip dataset registry; required with --source-anchor")
    parser.add_argument("--access-ledger", help="Local append-only access ledger; required with --source-anchor")
    parser.add_argument("--actor", help="Human/process audit identifier; required with --source-anchor")
    parser.add_argument("--clip-id", help="Frozen multiclip clip ID; required for multi-clip registries")
    parser.add_argument("--detection-gold", help=argparse.SUPPRESS)
    parser.add_argument("--out", required=True, help="New final trajectory GOLD JSON; must not exist")
    parser.add_argument("--draft", help="Local draft JSON; defaults next to --out")
    parser.add_argument("--recover-legacy", help="Read-only legacy trajectory JSON to recover as pending candidates")
    parser.add_argument("--recover-legacy-sha256", help="Expected SHA-256 of --recover-legacy")
    parser.add_argument("--prepare-recovery-only", action="store_true",
                        help="Create/validate recovery draft and metadata, then exit")
    parser.add_argument("--port", type=int, default=0, help="Localhost port; 0 selects an ephemeral port")
    parser.add_argument("--no-open-browser", action="store_true", help=argparse.SUPPRESS)
    parser.add_argument("--require-independent-later-points", action="store_true",
                        help="Disable repeat/ghost aids and reject copied later-frame positions")
    return parser


def parse_args(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if args.detection_gold:
        parser.error("--detection-gold is a rejected legacy option; use --source-gold")
    if bool(args.source_gold) == bool(args.source_anchor):
        parser.error("provide exactly one of --source-gold or --source-anchor")
    multiclip_fields = [args.dataset_registry, args.access_ledger, args.actor]
    if args.source_anchor and not all(multiclip_fields):
        parser.error("--source-anchor requires --dataset-registry, --access-ledger and --actor")
    if args.source_gold and any(multiclip_fields + [args.clip_id]):
        parser.error("multiclip access arguments are not valid with historical --source-gold")
    if bool(args.recover_legacy) != bool(args.recover_legacy_sha256):
        parser.error("--recover-legacy and --recover-legacy-sha256 are required together")
    if args.prepare_recovery_only and not args.recover_legacy:
        parser.error("--prepare-recovery-only requires --recover-legacy")
    if not 0 <= args.port <= 65535:
        parser.error("Invalid local port")
    return args


def main(argv=None):
    args = parse_args(argv)
    try:
        source = args.source_anchor or args.source_gold
        run(pathlib.Path(args.manifest), pathlib.Path(source), pathlib.Path(args.out),
            pathlib.Path(args.draft) if args.draft else None, args.port,
            open_browser=not args.no_open_browser,
            legacy_recovery_path=pathlib.Path(args.recover_legacy) if args.recover_legacy else None,
            expected_legacy_sha=args.recover_legacy_sha256,
            prepare_recovery_only=args.prepare_recovery_only,
            source_anchor=bool(args.source_anchor),
            dataset_registry_path=pathlib.Path(args.dataset_registry) if args.dataset_registry else None,
            access_ledger_path=pathlib.Path(args.access_ledger) if args.access_ledger else None,
            actor=args.actor,
            clip_id=args.clip_id,
            require_independent_later_points=args.require_independent_later_points)
    except KeyboardInterrupt:
        print("\nTrajectory annotator stopped.")
    except Exception as error:
        build_parser().exit(1, "Trajectory annotator unavailable: " + str(error) + "\n")


if __name__ == "__main__":
    main()
