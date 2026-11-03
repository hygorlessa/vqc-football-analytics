#!/usr/bin/env python3
"""Local blind annotator for 22 frame-0 boxes and human TORSO_CENTER points."""

from __future__ import annotations

import argparse
import hashlib
import http.server
import importlib.util
import json
import pathlib
import secrets
import socket
import sys
import threading
import webbrowser
from urllib.parse import urlparse

import cv2
import numpy as np


ROOT = pathlib.Path(__file__).resolve().parent


def load_module(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load module {path}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


contracts = load_module("vqc_multiclip_contracts", ROOT / "multiclip_tracking_dataset.py")


HTML = r"""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>VQC 7.3.4-E — Âncoras do frame 0</title><style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#0d1117;color:#e6edf3}
*{box-sizing:border-box}
body{margin:0;display:flex;flex-direction:column;height:100vh;overflow:hidden;background:#0b0f17}
header{padding:10px 18px;background:#161f2e;border-bottom:1px solid #283548;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.header-title{font-size:16px;font-weight:700;color:#f0f6fc;display:flex;align-items:center;gap:10px}
.header-sub{font-size:12px;color:#8b949e}
main{display:grid;grid-template-columns:minmax(600px,1fr) 390px;gap:12px;padding:12px;flex:1;overflow:hidden}
.panel{background:#131c2a;border:1px solid #283548;border-radius:8px;padding:12px;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.stage-panel{position:relative;display:flex;flex-direction:column;overflow:hidden}
.step-card{background:#1a2638;border:1px solid #384d6b;border-radius:6px;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.step-info{display:flex;align-items:center;gap:10px}
.step-badge{background:#0284c7;color:#fff;font-weight:700;padding:4px 10px;border-radius:4px;font-size:13px}
.step-text{font-size:13px;font-weight:600;color:#e2e8f0}
.toolbar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
button,input,select{font:inherit;border-radius:5px;border:1px solid #3b4d66;background:#1a2536;color:#e2e8f0;padding:7px 11px;font-size:13px}
button{cursor:pointer;font-weight:600;transition:all .15s ease}
button:hover{background:#2a3a52;border-color:#536c8f}
button.active{background:#0284c7;border-color:#38bdf8;color:#fff}
.btn-primary{background:#0284c7;border-color:#0284c7;color:#fff}
.btn-primary:hover{background:#0369a1}
.btn-success{background:#15803d;border-color:#22c55e;color:#fff}
.btn-success:hover{background:#166534}
.progress-bar-bg{height:8px;background:#1f2937;border-radius:4px;overflow:hidden;border:1px solid #374151}
.progress-bar-fill{height:100%;width:0%;background:#22c55e;transition:width .2s ease}
.canvas-wrap{flex:1;min-width:0;min-height:0;overflow:auto;display:flex;align-items:center;justify-content:center;background:#030712;border-radius:6px;border:1px solid #1f2937;position:relative;scrollbar-gutter:stable}
.canvas-wrap.manual-zoom{align-items:flex-start;justify-content:flex-start}
canvas{max-width:100%;max-height:100%;cursor:crosshair;display:block;flex:0 0 auto}
#list{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:6px;padding-right:4px}
.athlete{border:1px solid #2d3c50;border-radius:6px;padding:8px;background:#162130;display:flex;flex-direction:column;gap:6px;transition:all .15s ease}
.athlete.selected{border-color:#38bdf8;background:#0c4a6e33;box-shadow:0 0 0 1px #38bdf8}
.athlete.confirmed{border-left:4px solid #22c55e;background:#14532d22}
.athlete.uncertain{border-left:4px solid #f59e0b;background:#78350f22}
.row{display:flex;gap:6px;align-items:center}
.row input{min-width:0;flex:1}
.small{font-size:12px;color:#94a3b8}
#coordIndicator{flex:0 0 170px;white-space:nowrap;font-variant-numeric:tabular-nums}
.warn{color:#fcd34d;font-size:12px;line-height:1.4}
.ok{color:#4ade80;font-size:12px;line-height:1.4}
#msg{padding:8px 10px;border-radius:6px;background:#16202e;border:1px solid #2d3c50;min-height:36px;white-space:pre-wrap;font-size:12px}
.shortcuts{font-size:11px;color:#64748b;line-height:1.4;border-top:1px solid #283548;padding-top:6px}
</style></head><body>
<header>
  <div class="header-title">
    <span>🏈 VQC 7.3.4-E — Anotação Sequencial de Âncoras</span>
    <span class="header-sub">(Frame 0 · 22 atletas independentes)</span>
  </div>
  <div class="small">Sem detector ou tracker prévio · Validação e confirmação atleta por atleta</div>
</header>
<main>
  <section class="panel stage-panel">
    <div class="step-card">
      <div class="step-info">
        <span class="step-badge" id="stepBadge">Atleta 1 de 22</span>
        <span class="step-text" id="stepInstruction">Passo 1: Arraste o retângulo sobre o jogador</span>
      </div>
      <div class="toolbar">
        <button id="btnPrevAthlete" title="Atleta anterior (←)">◀ Anterior</button>
        <button id="btnNextAthlete" title="Próximo atleta (→)">Próximo ▶</button>
        <button class="btn-success" id="btnConfirmAndNext" title="Confirmar atleta atual e avançar (Enter)">✅ Confirmar e Avançar ▶</button>
      </div>
    </div>
    <div class="toolbar">
      <button id="boxMode" class="active">1. Desenhar caixa</button>
      <button id="pointMode">2. Marcar TORSO_CENTER</button>
      <button id="clear">Limpar atleta selecionado</button>
      <button id="btnZoomFit">Ajustar tela</button>
      <button id="btnZoom100">100%</button>
      <button id="btnZoom150">150%</button>
      <span class="small" id="coordIndicator">X: — | Y: —</span>
    </div>
    <div class="canvas-wrap" id="canvasWrap">
      <canvas id="canvas"></canvas>
    </div>
    <div id="mode" class="small">Modo: arraste a caixa delimitadora do jogador selecionado.</div>
    <div id="msg" class="ok">Arraste a caixa sobre o primeiro atleta. O sistema avançará automaticamente para o ponto e para o próximo jogador.</div>
  </section>
  <aside class="panel">
    <label class="small" style="display:flex;flex-direction:column;gap:4px">
      <strong>Revisor humano:</strong>
      <input id="reviewer" placeholder="ex.: Coach-Lessa" autocomplete="off">
    </label>
    <div>
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px">
        <strong id="count">0/22 confirmados · 0 incertos</strong>
        <span id="pctCount">0%</span>
      </div>
      <div class="progress-bar-bg"><div class="progress-bar-fill" id="progressFill"></div></div>
    </div>
    <div class="toolbar">
      <button id="save" style="flex:1">Salvar rascunho</button>
      <button id="export" class="btn-primary" style="flex:1">Exportar 22 âncoras</button>
    </div>
    <div id="list"></div>
    <div class="shortcuts">
      <b>Atalhos:</b> [Enter/Espaço] confirma e avança · [Setas ← / →] troca atleta · [1] caixa · [2] ponto · [Del] limpa
    </div>
  </aside>
</main>
<script>
const $=id=>document.getElementById(id),canvas=$('canvas'),ctx=canvas.getContext('2d');
let boot,image=new Image(),records=[],selected=0,mode='BOX',drag=null,currentPointer=null;
let zoomScale=1.0;
const clone=x=>JSON.parse(JSON.stringify(x));

function blank(i){
  return {
    athleteId:`ATH-${String(i+1).padStart(2,'0')}`,
    annotationId:'anchor-'+String(i+1).padStart(2,'0'),
    observationStatus:'OBSERVED',
    box:null,
    torsoCenter:null,
    pointSemantics:null,
    visibility:'CLEAR',
    annotationMethod:'MANUAL_DRAW_AND_CLICK',
    reviewStatus:'DRAFT',
    uncertaintyReason:null
  };
}

function resetConfirmation(r){r.reviewStatus='DRAFT';}

function normalized(ev){
  const rect=canvas.getBoundingClientRect();
  return {
    x:Math.max(0,Math.min(1,(ev.clientX-rect.left)/rect.width)),
    y:Math.max(0,Math.min(1,(ev.clientY-rect.top)/rect.height))
  };
}

function viewportFocus(){
  const wrap=$('canvasWrap');
  const wrapRect=wrap.getBoundingClientRect();
  const canvasRect=canvas.getBoundingClientRect();
  if(!canvasRect.width||!canvasRect.height)return{x:.5,y:.5};
  return{
    x:Math.max(0,Math.min(1,(wrapRect.left+wrap.clientWidth/2-canvasRect.left)/canvasRect.width)),
    y:Math.max(0,Math.min(1,(wrapRect.top+wrap.clientHeight/2-canvasRect.top)/canvasRect.height))
  };
}

function updateZoom(scale,fit=false){
  const wrap=$('canvasWrap'),focus=viewportFocus();
  zoomScale=scale;
  wrap.classList.toggle('manual-zoom',!fit);
  if(fit){
    canvas.style.maxWidth='100%';
    canvas.style.maxHeight='100%';
    canvas.style.width='auto';
    canvas.style.height='auto';
    wrap.scrollTo({left:0,top:0});
  }else{
    canvas.style.maxWidth='none';
    canvas.style.maxHeight='none';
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

function draw(){
  if(!boot||!image.complete)return;
  canvas.width=image.naturalWidth;
  canvas.height=image.naturalHeight;
  ctx.drawImage(image,0,0);

  records.forEach((r,i)=>{
    if(!r.box)return;
    const b=r.box,x=b.x*canvas.width,y=b.y*canvas.height,w=b.width*canvas.width,h=b.height*canvas.height;
    const isCur=i===selected;
    const isConf=r.reviewStatus==='HUMAN_CONFIRMED';

    if(isCur){
      ctx.fillStyle='rgba(56, 189, 248, 0.16)';
      ctx.fillRect(x,y,w,h);
      ctx.strokeStyle='#38bdf8';
      ctx.lineWidth=4;
      ctx.strokeRect(x,y,w,h);
    }else{
      ctx.strokeStyle=isConf?'#22c55e':'#f59e0b';
      ctx.lineWidth=2;
      ctx.strokeRect(x,y,w,h);
    }

    if(r.torsoCenter){
      const px=r.torsoCenter.x*canvas.width,py=r.torsoCenter.y*canvas.height;
      ctx.strokeStyle='#020617';
      ctx.lineWidth=3;
      ctx.beginPath();
      ctx.moveTo(px-10,py);ctx.lineTo(px+10,py);
      ctx.moveTo(px,py-10);ctx.lineTo(px,py+10);
      ctx.stroke();

      ctx.strokeStyle=isConf?'#22c55e':'#f59e0b';
      ctx.lineWidth=1.5;
      ctx.beginPath();
      ctx.moveTo(px-10,py);ctx.lineTo(px+10,py);
      ctx.moveTo(px,py-10);ctx.lineTo(px,py+10);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px,py,7,0,Math.PI*2);
      ctx.fillStyle=isConf?'#22c55e':'#f59e0b';
      ctx.fill();
      ctx.lineWidth=2;
      ctx.strokeStyle='#020617';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px,py,2,0,Math.PI*2);
      ctx.fillStyle='#ffffff';
      ctx.fill();
    }
  });

  if(drag&&mode==='BOX'&&currentPointer){
    const x=Math.min(drag.x,currentPointer.x)*canvas.width;
    const y=Math.min(drag.y,currentPointer.y)*canvas.height;
    const w=Math.abs(currentPointer.x-drag.x)*canvas.width;
    const h=Math.abs(currentPointer.y-drag.y)*canvas.height;
    ctx.strokeStyle='#38bdf8';
    ctx.lineWidth=2;
    ctx.setLineDash([6,4]);
    ctx.strokeRect(x,y,w,h);
    ctx.fillStyle='rgba(56, 189, 248, 0.2)';
    ctx.fillRect(x,y,w,h);
    ctx.setLineDash([]);
  }
}

function renderList(){
  const list=$('list');
  list.innerHTML='';
  records.forEach((r,i)=>{
    const div=document.createElement('div');
    const isCur=i===selected;
    const isConf=r.reviewStatus==='HUMAN_CONFIRMED';
    const isUnc=r.observationStatus==='UNCERTAIN';
    div.className='athlete '+(isCur?'selected ':'')+(isConf?'confirmed ':'')+(isUnc?'uncertain':'');
    div.id='athlete-row-'+i;
    div.innerHTML=`<div class="row">
      <strong>${i+1}</strong>
      <input aria-label="ID atleta ${i+1}" value="${r.athleteId.replaceAll('&','&amp;').replaceAll('"','&quot;')}" placeholder="ID do atleta (ex.: QB)">
    </div>
    <div class="row">
      <select aria-label="Visibilidade">
        <option value="">visibilidade</option>
        <option>CLEAR</option>
        <option>PARTIAL</option>
        <option>HEAVILY_OCCLUDED</option>
      </select>
    </div>
    <div class="small" style="display:flex;justify-content:space-between">
      <span>${r.box?'caixa ✓':'caixa —'} · ${r.torsoCenter?'TORSO_CENTER ✓':'ponto —'}</span>
      <span style="font-weight:700;color:${isConf?'#4ade80':'#94a3b8'}">${isConf?'CONFIRMADO':isUnc?'INCERTO':'PENDENTE'}</span>
    </div>
    <div class="row">
      <button data-act="select" style="flex:1">Editar</button>
      <button data-act="confirm" style="flex:1" class="${isConf?'':'btn-primary'}">Confirmar</button>
      <button data-act="uncertain">Incerto</button>
    </div>`;

    const input=div.querySelector('input'),visibility=div.querySelector('select');
    visibility.value=r.visibility||'';
    input.oninput=()=>{
      r.athleteId=input.value.trim();
      resetConfirmation(r);
      renderStatus();
      draw();
    };
    visibility.onchange=()=>{
      r.visibility=visibility.value||null;
      resetConfirmation(r);
      renderStatus();
    };
    div.querySelector('[data-act=select]').onclick=()=>{
      selected=i;
      mode='BOX';
      renderList();
      draw();
      renderStatus();
    };
    div.querySelector('[data-act=confirm]').onclick=()=>{
      confirmAthlete(i);
    };
    div.querySelector('[data-act=uncertain]').onclick=()=>{
      const reason=prompt('Por que este atleta não pode ser identificado/localizado com segurança?');
      if(!reason?.trim())return;
      r.observationStatus='UNCERTAIN';
      r.box=null;
      r.torsoCenter=null;
      r.pointSemantics=null;
      r.visibility=null;
      r.uncertaintyReason=reason.trim();
      r.reviewStatus='DRAFT';
      renderList();
      draw();
      renderStatus();
      message('Incerteza salva no rascunho.',false);
    };
    list.appendChild(div);
  });
  renderStatus();
}

function renderStatus(){
  const confirmed=records.filter(r=>r.reviewStatus==='HUMAN_CONFIRMED').length;
  const uncertain=records.filter(r=>r.observationStatus==='UNCERTAIN').length;
  const pct=Math.round((confirmed/records.length)*100);
  $('count').textContent=`${confirmed}/22 confirmados · ${uncertain} incertos`;
  $('pctCount').textContent=pct+'%';
  $('progressFill').style.width=pct+'%';

  const cur=records[selected];
  $('stepBadge').textContent=`Atleta #${selected+1} de 22: ${cur?.athleteId||('ATH-'+(selected+1))}`;

  if(!cur?.box){
    $('stepInstruction').textContent='Passo 1: Arraste a caixa sobre o jogador na imagem';
    $('mode').textContent='Modo: arraste a caixa delimitadora do jogador selecionado.';
    setModeUI('BOX');
  }else if(!cur?.torsoCenter){
    $('stepInstruction').textContent='Passo 2: Clique no centro do tronco (TORSO_CENTER) dentro da caixa';
    $('mode').textContent='Modo: clique no centro do tronco do jogador dentro da caixa.';
    setModeUI('POINT');
  }else if(cur?.reviewStatus==='HUMAN_CONFIRMED'){
    $('stepInstruction').textContent='Atleta confirmado ✓ (Clique em Próximo ▶ ou edite)';
    $('mode').textContent='Atleta já confirmado. Clique em Próximo para ir ao seguinte.';
  }else{
    $('stepInstruction').textContent='Passo 3: Pressione "Confirmar e Avançar ▶" (ou tecle Enter)';
    $('mode').textContent='Pronto! Confirme para registrar e avançar ao próximo atleta.';
  }
}

function setModeUI(m){
  mode=m;
  $('boxMode').classList.toggle('active',m==='BOX');
  $('pointMode').classList.toggle('active',m==='POINT');
}

function scrollSelectedIntoView(){
  const el=$('athlete-row-'+selected);
  if(el){
    el.scrollIntoView({behavior:'smooth',block:'nearest'});
  }
}

function message(text,ok){
  $('msg').className=ok?'ok':'warn';
  $('msg').textContent=text;
}

function confirmAthlete(i){
  const r=records[i];
  if(!r.athleteId?.trim()){
    r.athleteId=`ATH-${String(i+1).padStart(2,'0')}`;
  }
  if(!r.visibility){
    r.visibility='CLEAR';
  }
  if(!r.box){
    message(`Atleta #${i+1}: desenhe primeiro a caixa delimitadora na imagem.`,false);
    setModeUI('BOX');
    renderStatus();
    return false;
  }
  if(!r.torsoCenter){
    message(`Atleta #${i+1}: marque o ponto TORSO_CENTER no centro do tronco dentro da caixa.`,false);
    setModeUI('POINT');
    renderStatus();
    return false;
  }
  if(records.some((x,j)=>j!==i&&x.athleteId&&x.athleteId.toLowerCase()===r.athleteId.toLowerCase())){
    message(`ID "${r.athleteId}" duplicado. Cada atleta deve ter identificação única.`,false);
    return false;
  }
  r.reviewStatus='HUMAN_CONFIRMED';
  r.observationStatus='OBSERVED';
  message(`Atleta #${i+1} (${r.athleteId}) confirmado com sucesso!`,true);

  let nextIdx=records.findIndex((rec,idx)=>idx>i&&rec.reviewStatus!=='HUMAN_CONFIRMED');
  if(nextIdx===-1){
    nextIdx=records.findIndex(rec=>rec.reviewStatus!=='HUMAN_CONFIRMED');
  }
  if(nextIdx!==-1){
    selected=nextIdx;
    setModeUI('BOX');
    renderList();
    draw();
    scrollSelectedIntoView();
  }else{
    renderList();
    draw();
    message('Excelente! Todos os 22 atletas foram confirmados individualmente. Salve o rascunho ou exporte.',true);
  }
  return true;
}

$('btnConfirmAndNext').onclick=()=>confirmAthlete(selected);
$('btnPrevAthlete').onclick=()=>{
  selected=(selected-1+records.length)%records.length;
  setModeUI('BOX');
  renderList();
  draw();
  scrollSelectedIntoView();
};
$('btnNextAthlete').onclick=()=>{
  selected=(selected+1)%records.length;
  setModeUI('BOX');
  renderList();
  draw();
  scrollSelectedIntoView();
};

canvas.onpointermove=ev=>{
  const p=normalized(ev);
  $('coordIndicator').textContent=`X: ${p.x.toFixed(4)} | Y: ${p.y.toFixed(4)}`;
  if(mode==='BOX'&&drag){
    currentPointer=p;
    draw();
  }
};

canvas.onpointerdown=ev=>{
  if(mode!=='BOX')return;
  drag=normalized(ev);
  currentPointer=drag;
  canvas.setPointerCapture(ev.pointerId);
};

canvas.onpointerup=ev=>{
  if(mode!=='BOX'||!drag)return;
  const end=normalized(ev);
  const x=Math.min(drag.x,end.x),y=Math.min(drag.y,end.y);
  const width=Math.abs(end.x-drag.x),height=Math.abs(end.y-drag.y);
  drag=null;
  currentPointer=null;
  if(width<.003||height<.003){
    message('Caixa pequena demais. Arraste para envolver o corpo do jogador.',false);
    draw();
    return;
  }
  const r=records[selected];
  r.observationStatus='OBSERVED';
  r.box={x,y,width,height};
  r.torsoCenter=null;
  r.pointSemantics=null;
  r.uncertaintyReason=null;
  if(!r.athleteId)r.athleteId=`ATH-${String(selected+1).padStart(2,'0')}`;
  if(!r.visibility)r.visibility='CLEAR';
  resetConfirmation(r);
  setModeUI('POINT');
  renderList();
  draw();
  message(`Caixa do atleta #${selected+1} registrada! Agora clique no centro do tronco dentro da caixa.`,true);
};

canvas.onclick=ev=>{
  if(mode!=='POINT')return;
  const p=normalized(ev),r=records[selected];
  if(!r.box){
    message('Desenhe a caixa primeiro.',false);
    setModeUI('BOX');
    return;
  }
  const b=r.box;
  if(p.x<b.x||p.x>b.x+b.width||p.y<b.y||p.y>b.y+b.height){
    message('O ponto TORSO_CENTER deve ficar dentro da caixa do atleta.',false);
    return;
  }
  r.torsoCenter=p;
  r.pointSemantics='TORSO_CENTER';
  r.observationStatus='OBSERVED';
  r.uncertaintyReason=null;
  resetConfirmation(r);
  renderList();
  draw();
  message(`TORSO_CENTER marcado para #${selected+1}! Clique em "Confirmar e Avançar" ou aperte Enter.`,true);
};

$('boxMode').onclick=()=>{setModeUI('BOX');renderStatus();};
$('pointMode').onclick=()=>{setModeUI('POINT');renderStatus();};
$('clear').onclick=()=>{
  records[selected]=blank(selected);
  setModeUI('BOX');
  renderList();
  draw();
  message(`Atleta #${selected+1} limpo.`,true);
};

window.addEventListener('keydown',ev=>{
  if(ev.target&&(ev.target.tagName==='INPUT'||ev.target.tagName==='SELECT'||ev.target.tagName==='TEXTAREA'))return;
  if(ev.key==='Enter'||ev.key===' '){
    ev.preventDefault();
    confirmAthlete(selected);
  }else if(ev.key==='ArrowRight'||ev.key==='ArrowDown'){
    ev.preventDefault();
    $('btnNextAthlete').click();
  }else if(ev.key==='ArrowLeft'||ev.key==='ArrowUp'){
    ev.preventDefault();
    $('btnPrevAthlete').click();
  }else if(ev.key==='1'){
    ev.preventDefault();
    setModeUI('BOX');
  }else if(ev.key==='2'){
    ev.preventDefault();
    setModeUI('POINT');
  }else if(ev.key==='Delete'||ev.key==='Backspace'){
    ev.preventDefault();
    $('clear').click();
  }
});

async function send(final){
  const payload={reviewerId:$('reviewer').value.trim(),athletes:clone(records)};
  const response=await fetch(final?'/api/export':'/api/draft',{
    method:'POST',
    headers:{'Content-Type':'application/json','X-VQC-Session':boot.sessionToken},
    body:JSON.stringify(payload)
  });
  const result=await response.json();
  if(!response.ok)throw Error(result.error||'Falha');
  return result;
}

$('save').onclick=async()=>{
  try{
    const r=await send(false);
    message('Rascunho salvo: '+r.path,true);
  }catch(e){
    message(e.message,false);
  }
};

$('export').onclick=async()=>{
  try{
    const r=await send(true);
    message('Âncora final salva: '+r.path,true);
  }catch(e){
    message('Exportação bloqueada: '+e.message,false);
  }
};

fetch('/api/bootstrap').then(r=>r.json()).then(data=>{
  boot=data;
  records=data.draft?.athletes?.length?data.draft.athletes:Array.from({length:22},(_,i)=>blank(i));
  while(records.length<22)records.push(blank(records.length));
  $('reviewer').value=data.draft?.reviewerId||'';
  image.onload=()=>{
    draw();
    renderList();
    const firstUnconf=records.findIndex(r=>r.reviewStatus!=='HUMAN_CONFIRMED');
    if(firstUnconf!==-1)selected=firstUnconf;
    renderStatus();
    draw();
  };
  image.src='/frame0';
}).catch(e=>message(e.message,false));
</script></body></html>"""


def frame_set_sha(manifest: dict) -> str:
    return contracts.sha256_bytes(contracts.canonical_json([
        {"index": frame["index"], "sha256": frame["sha256"]}
        for frame in manifest["frames"]
    ]))


def load_context(registry_path: pathlib.Path, clip_id: str,
                 manifest_path: pathlib.Path, expected_registry_sha: str | None = None) -> dict:
    registry, registry_raw = contracts.read_json(registry_path)
    contracts.validate_dataset(registry)
    registry_sha = contracts.sha256_bytes(registry_raw)
    if expected_registry_sha is not None and registry_sha != expected_registry_sha:
        raise ValueError("Dataset registry changed after access authorization")
    clip = next((item for item in registry["clips"] if item["clipId"] == clip_id), None)
    if clip is None:
        raise ValueError("Clip ID is absent from the frozen dataset registry")
    if clip["eligibility"] == "INELIGIBLE":
        raise ValueError("Ineligible clip cannot be annotated")
    manifest, manifest_raw = contracts.read_json(manifest_path)
    required_manifest = {"version", "purpose", "automaticMotionApproval", "snapId",
                         "evidenceVersion", "analysisRunId", "snapMomentSeconds",
                         "clipStartSeconds", "clipEndSeconds", "sourceVideoFile",
                         "sourceVideoSha256", "sourceFrameRate", "sampledFps",
                         "windowSeconds", "frameCount", "frames"}
    if set(manifest) != required_manifest or manifest.get("purpose") != "OFFLINE_REVIEW_ONLY":
        raise ValueError("Invalid dense manifest")
    if not manifest["frames"] or manifest["frameCount"] != len(manifest["frames"]):
        raise ValueError("Dense manifest has incomplete frame coverage")
    video = next(item for item in registry["videos"] if item["videoId"] == clip["videoId"])
    manifest_sha = contracts.sha256_bytes(manifest_raw)
    checks = (
        (manifest["sourceVideoSha256"], video["sourceVideoSha256"], "source video hash"),
        (manifest["sourceVideoSha256"], clip["lineage"]["sourceVideoSha256"], "clip source hash"),
        (manifest["clipStartSeconds"], clip["clipStartSeconds"], "clip start"),
        (manifest["clipEndSeconds"], clip["clipEndSeconds"], "clip end"),
        (manifest["snapMomentSeconds"], clip["snapMomentSeconds"], "snap timestamp"),
        (manifest["sampledFps"], clip["extraction"]["sampledFps"], "sampled FPS"),
        (manifest["windowSeconds"], clip["extraction"]["windowSeconds"], "window"),
        (manifest["frameCount"], clip["extraction"]["expectedFrameCount"], "frame count"),
    )
    if any(actual != expected for actual, expected, _ in checks):
        failed = [label for actual, expected, label in checks if actual != expected]
        raise ValueError("Manifest does not match frozen clip registry: " + ", ".join(failed))
    if clip["lineage"]["denseManifestSha256"] != manifest_sha:
        raise ValueError("Manifest hash does not match registered artifact")
    if clip["lineage"]["frameSetSha256"] != frame_set_sha(manifest):
        raise ValueError("Frame-set hash does not match registered artifact")
    frame0 = manifest["frames"][0]
    if frame0["index"] != 0 or pathlib.Path(frame0["file"]).name != frame0["file"]:
        raise ValueError("Unsafe or invalid frame-0 reference")
    frame_path = contracts.absolute_local_path(manifest_path.parent / frame0["file"])
    raw = contracts.secure_read_bytes(
        frame_path, allowed_root=manifest_path.parent,
        expected_sha256=frame0["sha256"], max_bytes=80_000_000)
    image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Frame 0 is not a decodable JPEG")
    height, width = image.shape[:2]
    return {
        "registry": registry,
        "registrySha256": registry_sha,
        "clip": clip,
        "manifest": manifest,
        "manifestSha256": manifest_sha,
        "frame0": frame0,
        "frame0Path": frame_path,
        "frame0Bytes": raw,
        "width": width,
        "height": height,
    }


def build_document(payload: dict, context: dict, annotator_sha: str, final: bool) -> dict:
    if not isinstance(payload, dict) or set(payload) != {"reviewerId", "athletes"}:
        raise ValueError("Malformed annotation payload")
    clip, manifest, frame0 = context["clip"], context["manifest"], context["frame0"]
    athletes = payload["athletes"]
    completion = "HUMAN_CONFIRMED_22_OF_22" if final else (
        "READY_FOR_FINAL_REVIEW" if isinstance(athletes, list) and len(athletes) == 22 and
        all(item.get("reviewStatus") == "HUMAN_CONFIRMED" and
            item.get("observationStatus") == "OBSERVED" for item in athletes) else "INCOMPLETE")
    document = {
        "version": contracts.ANCHOR_VERSION if final else contracts.ANCHOR_DRAFT_VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": "HUMAN_FRAME_0_TRACKING_ANCHORS_ONLY",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "lineage": {
            "datasetId": context["registry"]["datasetId"],
            "videoId": clip["videoId"],
            "clipId": clip["clipId"],
            "correlationGroupId": clip["correlationGroupId"],
            "split": clip["split"],
            "sourceDatasetRegistrySha256": context["registrySha256"],
            "snapId": manifest["snapId"],
            "evidenceVersion": manifest["evidenceVersion"],
            "analysisRunId": manifest["analysisRunId"],
            "sourceVideoSha256": manifest["sourceVideoSha256"],
            "sourceManifestSha256": context["manifestSha256"],
            "sourceFrame0Sha256": frame0["sha256"],
            "frame0TimestampSeconds": frame0["timestampSeconds"],
            "timestampSemantics": frame0["timestampSemantics"],
            "width": context["width"],
            "height": context["height"],
        },
        "reviewerId": payload["reviewerId"],
        "createdAtUtc": __import__("datetime").datetime.now(
            __import__("datetime").timezone.utc).isoformat(),
        "annotatorSha256": annotator_sha,
        "completionStatus": completion,
        "athletes": athletes,
    }
    contracts.validate_anchor(document, final=final)
    contracts.validate_anchor_against_dataset(document, context["registry"],
                                              context["registrySha256"])
    return document


def validate_paths(output: pathlib.Path, draft: pathlib.Path, protected: list[pathlib.Path]) -> None:
    output = contracts.private_output_path(output, label="Anchor output")
    draft = contracts.private_output_path(draft, label="Anchor draft")
    if output == draft or output.exists():
        raise ValueError("Final output must be a new path distinct from the draft")
    for candidate in (output, draft):
        if candidate.suffix.lower() != ".json":
            raise ValueError("Anchor outputs must use .json")
        contracts._assert_no_reparse_components(candidate.parent, allow_missing_tail=True)
        if candidate in [contracts.absolute_local_path(item) for item in protected]:
            raise ValueError("Output cannot overwrite an input artifact")


def run(registry_path: pathlib.Path, clip_id: str, manifest_path: pathlib.Path,
        output_path: pathlib.Path, draft_path: pathlib.Path | None, port: int,
        open_browser: bool, access_ledger_path: pathlib.Path, actor: str) -> None:
    registry_path = contracts.absolute_local_path(registry_path)
    manifest_path = contracts.absolute_local_path(manifest_path)
    output_path = contracts.absolute_local_path(output_path)
    draft = contracts.absolute_local_path(draft_path or output_path.with_suffix(".draft.json"))
    validate_paths(output_path, draft, [registry_path, manifest_path])
    registry, registry_raw = contracts.read_json(registry_path)
    contracts.validate_dataset(registry)
    registry_sha = contracts.sha256_bytes(registry_raw)
    clip = next((item for item in registry["clips"] if item["clipId"] == clip_id), None)
    if clip is None:
        raise ValueError("Clip ID is absent from the frozen dataset registry")
    if clip["eligibility"] == "INELIGIBLE":
        raise ValueError("Ineligible clip cannot be annotated")
    contracts.authorize_clip_operation(
        registry_path, access_ledger_path, clip_id=clip_id, actor=actor,
        operation="ANNOTATION")
    context = load_context(registry_path, clip_id, manifest_path, registry_sha)
    script_path = pathlib.Path(__file__).resolve(strict=True)
    annotator_sha = contracts.sha256_file(script_path)
    loaded_draft = None
    if draft.exists():
        loaded_draft, _ = contracts.read_json(draft)
        contracts.validate_anchor(loaded_draft, final=False)
        contracts.validate_anchor_against_dataset(loaded_draft, context["registry"],
                                                  context["registrySha256"])
        if loaded_draft["lineage"]["sourceManifestSha256"] != context["manifestSha256"]:
            raise ValueError("Draft manifest hash mismatch")
        if loaded_draft["annotatorSha256"] != annotator_sha:
            raise ValueError("Draft was created by a different annotator implementation")
    session_state = {"draftSha256": contracts.sha256_file(draft) if draft.exists() else None}
    session_token = secrets.token_urlsafe(32)

    def revalidate_inputs() -> None:
        if contracts.sha256_file(script_path) != annotator_sha:
            raise ValueError("Annotator changed while session was open")
        if contracts.sha256_file(registry_path) != context["registrySha256"]:
            raise ValueError("Dataset registry changed while session was open")
        if contracts.sha256_file(manifest_path) != context["manifestSha256"]:
            raise ValueError("Manifest changed while session was open")
        if contracts.sha256_file(context["frame0Path"]) != context["frame0"]["sha256"]:
            raise ValueError("Frame 0 changed while session was open")

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_args):
            return

        def reply(self, status: int, body: bytes, content_type: str) -> None:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            path = urlparse(self.path).path
            try:
                if path == "/":
                    self.reply(200, HTML.encode("utf-8"), "text/html; charset=utf-8")
                elif path == "/frame0":
                    revalidate_inputs()
                    self.reply(200, context["frame0Bytes"], "image/jpeg")
                elif path == "/api/bootstrap":
                    body = json.dumps({
                        "datasetId": context["registry"]["datasetId"],
                        "clipId": clip_id,
                        "split": context["clip"]["split"],
                        "sessionToken": session_token,
                        "draft": loaded_draft,
                    }).encode("utf-8")
                    self.reply(200, body, "application/json")
                else:
                    self.reply(404, b"not found", "text/plain")
            except Exception as error:
                self.reply(400, json.dumps({"error": str(error)}).encode(), "application/json")

        def do_POST(self):
            path = urlparse(self.path).path
            try:
                if path not in {"/api/draft", "/api/export"}:
                    raise ValueError("Unknown endpoint")
                if self.headers.get("X-VQC-Session") != session_token:
                    raise ValueError("Invalid local session token")
                origin = self.headers.get("Origin")
                if origin and not origin.startswith("http://127.0.0.1:"):
                    raise ValueError("Non-local origin rejected")
                length = int(self.headers.get("Content-Length", "0"))
                if not 0 < length <= 2_000_000:
                    raise ValueError("Invalid payload size")
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
                revalidate_inputs()
                current_draft_sha = contracts.sha256_file(draft) if draft.exists() else None
                if current_draft_sha != session_state["draftSha256"]:
                    raise ValueError("Draft changed outside this annotation session")
                final = path == "/api/export"
                document = build_document(payload, context, annotator_sha, final)
                if final:
                    contracts.secure_create_bytes(
                        output_path,
                        json.dumps(document, ensure_ascii=False, indent=2).encode("utf-8") + b"\n")
                    saved = output_path
                else:
                    contracts.atomic_write_json(draft, document)
                    session_state["draftSha256"] = contracts.sha256_file(draft)
                    saved = draft
                self.reply(200, json.dumps({"status": "SAVED", "path": str(saved)}).encode(),
                           "application/json")
            except Exception as error:
                self.reply(400, json.dumps({"error": str(error)}).encode(), "application/json")

    with socket.socket() as probe:
        probe.bind(("127.0.0.1", port))
        selected_port = probe.getsockname()[1]
    server = http.server.ThreadingHTTPServer(("127.0.0.1", selected_port), Handler)
    address = f"http://127.0.0.1:{selected_port}/"
    print(address, flush=True)
    if open_browser:
        threading.Timer(0.25, lambda: webbrowser.open(address)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset-registry", required=True)
    parser.add_argument("--clip-id", required=True)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--draft")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--access-ledger", required=True)
    parser.add_argument("--actor", required=True)
    return parser


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    try:
        run(pathlib.Path(args.dataset_registry), args.clip_id, pathlib.Path(args.manifest),
            pathlib.Path(args.out), pathlib.Path(args.draft) if args.draft else None,
            args.port, not args.no_browser, pathlib.Path(args.access_ledger), args.actor)
        return 0
    except (ValueError, OSError, json.JSONDecodeError, cv2.error) as error:
        print(f"Clip-anchor annotation failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
