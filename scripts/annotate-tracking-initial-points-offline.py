#!/usr/bin/env python3
"""Local frame-0 annotator for 22 human-confirmed TORSO_CENTER points.

The tool shows only the original frame-0 JPEG, human COACH GOLD boxes and IDs.
It never loads tracker predictions. Drafts are resumable; final output is created
only after every point has been individually clicked and confirmed by a human.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import http.server
import importlib.util
import json
import math
import pathlib
import secrets
import threading
import urllib.parse
import webbrowser


VERSION = "VQC-7.3.4-TRACKING-INITIAL-POINTS-01"
DRAFT_VERSION = "VQC-7.3.4-TRACKING-INITIAL-POINTS-DRAFT-01"
REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[1]
MAX_PAYLOAD_BYTES = 500_000


def load_module(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load local tracking initialization validator")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


initializer = load_module(
    "vqc_tracking_initialization",
    REPOSITORY_ROOT / "scripts" / "prepare-trajectory-tracking-initialization.py")


HTML = r"""<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VQC — TORSO_CENTER frame 0</title><style>
:root{color-scheme:dark;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#07111f;color:#e5edf8}
*{box-sizing:border-box}
body{margin:0;display:grid;grid-template-columns:minmax(0,1fr) 360px;height:100vh;overflow:hidden}
main{display:flex;flex-direction:column;height:100vh;background:#020617;overflow:hidden;position:relative}
.toolbar{display:flex;align-items:center;justify-content:space-between;padding:8px 14px;background:#0b1527;border-bottom:1px solid #1e293b;gap:10px;flex-wrap:wrap;z-index:10}
.toolbar-group{display:flex;align-items:center;gap:6px}
.tool-btn{background:#1e293b;border:1px solid #334155;color:#e2e8f0;padding:5px 10px;border-radius:5px;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:4px;transition:all .15s ease}
.tool-btn:hover{background:#334155;border-color:#64748b}
.tool-btn.active{background:#0284c7;border-color:#38bdf8;color:#fff}
.badge{padding:4px 8px;border-radius:4px;font-size:12px;background:#1e293b;border:1px solid #334155;color:#94a3b8;font-family:ui-monospace,monospace}
.active-pill{padding:4px 10px;border-radius:5px;font-size:12px;background:#0c4a6e;border:1px solid #0284c7;color:#38bdf8;font-weight:600}
#viewport{flex:1;overflow:auto;display:flex;align-items:center;justify-content:center;padding:16px;background:radial-gradient(circle at center,#091428 0%,#020617 100%);cursor:crosshair}
#stage{position:relative;line-height:0;box-shadow:0 12px 36px rgba(0,0,0,0.85);border:1px solid #334155;border-radius:4px;overflow:hidden;background:#000}
canvas{display:block;cursor:crosshair}
aside{padding:16px;overflow-y:auto;border-left:1px solid #1e293b;background:#0b1527;display:flex;flex-direction:column;gap:10px}
h1{font-size:17px;margin:0;color:#f8fafc;font-weight:700}
.warn{font-size:12px;color:#fcd34d;background:#78350f2b;border:1px solid #b45309;padding:8px 10px;border-radius:6px;margin:0;line-height:1.4}
.progress-wrap{display:flex;flex-direction:column;gap:4px}
.progress-bar-bg{height:8px;background:#1e293b;border-radius:4px;overflow:hidden;border:1px solid #334155}
.progress-bar-fill{height:100%;width:0%;background:#22c55e;transition:width .2s ease}
.progress-label{font-size:12px;color:#94a3b8;display:flex;justify-content:space-between}
input{width:100%;padding:8px 10px;border-radius:6px;border:1px solid #334155;background:#0f172a;color:#fff;font-size:13px}
input:focus{outline:none;border-color:#38bdf8}
.btn-action{width:100%;padding:9px;border-radius:6px;border:1px solid #334155;background:#1e293b;color:#fff;font-size:13px;font-weight:600;cursor:pointer;transition:all .15s ease}
.btn-action:hover{background:#334155}
.btn-primary{background:#0284c7;border-color:#0284c7;color:#fff}
.btn-primary:hover{background:#0369a1}
.btn-success{background:#15803d;border-color:#22c55e;color:#fff}
.btn-success:hover{background:#166534}
.row{display:grid;grid-template-columns:1fr 1fr;gap:6px}
#list{display:flex;flex-direction:column;gap:4px;overflow-y:auto;max-height:38vh;padding-right:4px}
.athlete{display:flex;align-items:center;justify-content:space-between;text-align:left;font:12px ui-monospace,monospace;padding:7px 10px;border-radius:6px;border:1px solid #1e293b;background:#0f172a;color:#cbd5e1;cursor:pointer}
.athlete:hover{background:#1e293b}
.athlete.active{border-color:#38bdf8;background:#0c4a6e;color:#fff}
.athlete.done{border-left:3px solid #22c55e}
.status-tag{font-size:10px;font-weight:700;padding:2px 6px;border-radius:3px}
.tag-done{background:#14532d;color:#4ade80}
.tag-pending{background:#78350f;color:#fcd34d}
.tag-none{background:#1e293b;color:#94a3b8}
#message{white-space:pre-wrap;font-size:12px;line-height:1.4;padding:8px;border-radius:6px;background:#0f172a;border:1px solid #1e293b;min-height:36px}
.shortcuts{font-size:11px;color:#64748b;line-height:1.4;border-top:1px solid #1e293b;padding-top:8px}
</style></head><body>
<main>
  <div class="toolbar">
    <div class="toolbar-group">
      <span style="font-size:12px;color:#94a3b8;font-weight:600">Zoom:</span>
      <button class="tool-btn" id="btnZoomOut" title="Diminuir zoom (−)">−</button>
      <button class="tool-btn" id="btnZoomIn" title="Aumentar zoom (+)">+</button>
      <button class="tool-btn active" id="btnZoomFit" title="Ajustar à tela">⛶ Ajustar tela</button>
      <button class="tool-btn" id="btnZoom100" title="100% (Pixel real)">100%</button>
      <button class="tool-btn" id="btnZoom150" title="150%">150%</button>
      <button class="tool-btn" id="btnZoom200" title="200%">200%</button>
      <span class="badge" id="zoomBadge">100%</span>
    </div>
    <div class="toolbar-group">
      <span class="active-pill" id="activeAthletePill">Atleta #1: Carregando...</span>
      <button class="tool-btn" id="btnFocus" title="Centralizar visualização no atleta atual">🎯 Focar atleta</button>
      <span class="badge" id="coordBadge">X: — | Y: —</span>
    </div>
  </div>
  <div id="viewport">
    <div id="stage"><canvas id="canvas"></canvas></div>
  </div>
</main>
<aside>
  <h1>22 pontos TORSO_CENTER</h1>
  <p class="warn">Marque manualmente o centro do tronco do atleta selecionado (caixa azul-clara). As caixas vêm do GOLD humano do frame 0.</p>
  <div class="progress-wrap">
    <div class="progress-label"><span id="progressText">0 / 22 confirmados</span><span id="progressPct">0%</span></div>
    <div class="progress-bar-bg"><div class="progress-bar-fill" id="progressBar"></div></div>
  </div>
  <input id="reviewer" placeholder="ID do revisor humano" autocomplete="off">
  <div id="list"></div>
  <div class="row">
    <button class="btn-action btn-primary" id="confirm">Confirmar atleta</button>
    <button class="btn-action" id="clear">Limpar ponto</button>
  </div>
  <button class="btn-action" id="draft">Salvar rascunho local</button>
  <button class="btn-action btn-success" id="final">Exportar sidecar final</button>
  <div id="message">Clique dentro da caixa azul do atleta selecionado para marcar o centro do tronco.</div>
  <div class="shortcuts">
    <b>Atalhos:</b><br>
    • <b>Clique</b>: marca o centro do tronco<br>
    • <b>Enter / Espaço</b>: confirma atleta e avança<br>
    • <b>Setas ↑ / ↓</b>: seleciona atleta anterior / seguinte<br>
    • <b>+ / − / 0</b>: zoom in, zoom out e ajustar tela
  </div>
</aside>
<script>
const token=__TOKEN__;
let boot,img,current=0,points=[];
let zoomMode='fit',zoomScale=1.0;
const $=id=>document.getElementById(id);

function getFitScale(){
  const vp=$('viewport');
  const availW=Math.max(300,vp.clientWidth-36);
  const availH=Math.max(200,vp.clientHeight-36);
  return Math.min(availW/boot.width,availH/boot.height);
}

function updateCanvasSize(){
  if(!boot)return;
  const c=$('canvas');
  let scale=1.0;
  if(zoomMode==='fit'){
    scale=getFitScale()*zoomScale;
  }else{
    scale=zoomScale;
  }
  const dispW=Math.round(boot.width*scale);
  const dispH=Math.round(boot.height*scale);
  c.style.width=dispW+'px';
  c.style.height=dispH+'px';
  $('zoomBadge').textContent=Math.round(scale*100)+'% ('+dispW+'×'+dispH+')';
  draw();
}

function setZoomPreset(mode,scale){
  zoomMode=mode;
  zoomScale=scale;
  $('btnZoomFit').classList.toggle('active',mode==='fit'&&scale===1.0);
  $('btnZoom100').classList.toggle('active',mode==='abs'&&scale===1.0);
  $('btnZoom150').classList.toggle('active',mode==='abs'&&scale===1.5);
  $('btnZoom200').classList.toggle('active',mode==='abs'&&scale===2.0);
  updateCanvasSize();
}

$('btnZoomFit').onclick=()=>setZoomPreset('fit',1.0);
$('btnZoom100').onclick=()=>setZoomPreset('abs',1.0);
$('btnZoom150').onclick=()=>setZoomPreset('abs',1.5);
$('btnZoom200').onclick=()=>setZoomPreset('abs',2.0);
$('btnZoomIn').onclick=()=>{
  const cur=zoomMode==='fit'?getFitScale()*zoomScale:zoomScale;
  setZoomPreset('abs',Math.min(3.0,+(cur*1.2).toFixed(2)));
};
$('btnZoomOut').onclick=()=>{
  const cur=zoomMode==='fit'?getFitScale()*zoomScale:zoomScale;
  setZoomPreset('abs',Math.max(0.3,+(cur/1.2).toFixed(2)));
};

function focusAthlete(index){
  if(!boot||!boot.athletes[index])return;
  const a=boot.athletes[index];
  const c=$('canvas');
  const vp=$('viewport');
  const targetX=(a.box.x+a.box.width/2)*c.offsetWidth;
  const targetY=(a.box.y+a.box.height/2)*c.offsetHeight;
  vp.scrollTo({
    left:targetX-vp.clientWidth/2,
    top:targetY-vp.clientHeight/2,
    behavior:'smooth'
  });
}
$('btnFocus').onclick=()=>focusAthlete(current);

function draw(){
  if(!img||!boot)return;
  const c=$('canvas'),ctx=c.getContext('2d');
  ctx.drawImage(img,0,0,c.width,c.height);

  boot.athletes.forEach((a,i)=>{
    const b=a.box;
    const isCur=i===current;
    const bx=b.x*c.width,by=b.y*c.height,bw=b.width*c.width,bh=b.height*c.height;

    if(isCur){
      ctx.fillStyle='rgba(56, 189, 248, 0.16)';
      ctx.fillRect(bx,by,bw,bh);
      ctx.strokeStyle='#38bdf8';
      ctx.lineWidth=4;
      ctx.strokeRect(bx,by,bw,bh);
    }else{
      const p=points[i];
      const isConfirmed=p&&p.reviewStatus==='HUMAN_CONFIRMED';
      ctx.strokeStyle=isConfirmed?'#22c55e':'#10b981';
      ctx.lineWidth=2;
      ctx.strokeRect(bx,by,bw,bh);
    }

    const p=points[i];
    if(p&&p.point){
      const px=p.point.x*c.width,py=p.point.y*c.height;
      const confirmed=p.reviewStatus==='HUMAN_CONFIRMED';

      ctx.strokeStyle='rgba(0, 0, 0, 0.8)';
      ctx.lineWidth=3;
      ctx.beginPath();
      ctx.moveTo(px-12,py);ctx.lineTo(px+12,py);
      ctx.moveTo(px,py-12);ctx.lineTo(px,py+12);
      ctx.stroke();

      ctx.strokeStyle=confirmed?'#22c55e':'#f59e0b';
      ctx.lineWidth=1.5;
      ctx.beginPath();
      ctx.moveTo(px-12,py);ctx.lineTo(px+12,py);
      ctx.moveTo(px,py-12);ctx.lineTo(px,py+12);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px,py,8,0,Math.PI*2);
      ctx.fillStyle=confirmed?'#22c55e':'#f59e0b';
      ctx.fill();
      ctx.lineWidth=2;
      ctx.strokeStyle='#020617';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(px,py,2.5,0,Math.PI*2);
      ctx.fillStyle='#ffffff';
      ctx.fill();
    }
  });
}

function render(){
  const list=$('list');
  list.textContent='';
  let confirmedCount=0;

  boot.athletes.forEach((a,i)=>{
    const b=document.createElement('button');
    const p=points[i];
    const isDone=p&&p.reviewStatus==='HUMAN_CONFIRMED';
    const hasPoint=p&&p.point!==null;
    if(isDone)confirmedCount++;

    b.className='athlete '+(i===current?'active ':'')+(isDone?'done':'');
    const label=document.createElement('span');
    label.textContent=`${String(i+1).padStart(2,'0')} ${a.athleteId}`;

    const tag=document.createElement('span');
    tag.className='status-tag '+(isDone?'tag-done':(hasPoint?'tag-pending':'tag-none'));
    tag.textContent=isDone?'CONFIRMADO':(hasPoint?'PENDENTE':'SEM PONTO');

    b.appendChild(label);
    b.appendChild(tag);
    b.onclick=()=>{
      current=i;
      render();
      focusAthlete(i);
    };
    list.appendChild(b);
  });

  const pct=Math.round((confirmedCount/boot.athletes.length)*100);
  $('progressText').textContent=`${confirmedCount} / ${boot.athletes.length} confirmados`;
  $('progressPct').textContent=pct+'%';
  $('progressBar').style.width=pct+'%';

  const curAthlete=boot.athletes[current];
  $('activeAthletePill').textContent=`🎯 #${current+1} ${curAthlete.athleteId}`;
  draw();
}

function setMessage(txt,type='info'){
  const el=$('message');
  el.textContent=txt;
  el.style.color=type==='error'?'#f87171':type==='warn'?'#fcd34d':type==='ok'?'#4ade80':'#cbd5e1';
}

$('canvas').onmousemove=e=>{
  const c=$('canvas'),r=c.getBoundingClientRect();
  const x=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));
  const y=Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));
  const h=boot?.athletes?.find(a=>x>=a.box.x&&x<=a.box.x+a.box.width&&y>=a.box.y&&y<=a.box.y+a.box.height);
  $('coordBadge').textContent=`X: ${x.toFixed(4)} | Y: ${y.toFixed(4)}${h?' · '+h.athleteId:''}`;
};

$('canvas').onclick=e=>{
  const c=$('canvas'),r=c.getBoundingClientRect();
  const x=(e.clientX-r.left)/r.width;
  const y=(e.clientY-r.top)/r.height;
  const b=boot.athletes[current].box;

  if(x<b.x||x>b.x+b.width||y<b.y||y>b.y+b.height){
    setMessage(`O ponto deve estar dentro da caixa do atleta #${current+1} (${boot.athletes[current].athleteId}).`,'warn');
    return;
  }
  points[current]={
    athleteId:boot.athletes[current].athleteId,
    point:{x:+x.toFixed(6),y:+y.toFixed(6)},
    reviewStatus:'PENDING'
  };
  setMessage(`Ponto registrado para #${current+1} ${boot.athletes[current].athleteId}. Pressione Enter ou clique em Confirmar.`,'ok');
  render();
};

function confirmCurrentAthlete(){
  if(!points[current]||!points[current].point){
    setMessage(`Clique no centro do tronco dentro da caixa do atleta #${current+1} antes de confirmar.`,'warn');
    return;
  }
  points[current].reviewStatus='HUMAN_CONFIRMED';
  setMessage(`Atleta #${current+1} ${boot.athletes[current].athleteId} confirmado com sucesso.`,'ok');

  let nextIdx=points.findIndex((p,idx)=>idx>current&&p.reviewStatus!=='HUMAN_CONFIRMED');
  if(nextIdx===-1){
    nextIdx=points.findIndex(p=>p.reviewStatus!=='HUMAN_CONFIRMED');
  }
  if(nextIdx!==-1){
    current=nextIdx;
    render();
    focusAthlete(current);
  }else{
    render();
    setMessage('Todos os 22 atletas confirmados! Salve o rascunho ou exporte o sidecar final.','ok');
  }
}

$('confirm').onclick=confirmCurrentAthlete;

$('clear').onclick=()=>{
  points[current]={athleteId:boot.athletes[current].athleteId,point:null,reviewStatus:'PENDING'};
  setMessage(`Ponto do atleta #${current+1} removido.`,'info');
  render();
};

window.addEventListener('keydown',e=>{
  if(e.target&&e.target.tagName==='INPUT')return;
  if(e.key==='Enter'||e.key===' '){
    e.preventDefault();
    confirmCurrentAthlete();
  }else if(e.key==='ArrowDown'){
    e.preventDefault();
    current=(current+1)%boot.athletes.length;
    render();
    focusAthlete(current);
  }else if(e.key==='ArrowUp'){
    e.preventDefault();
    current=(current-1+boot.athletes.length)%boot.athletes.length;
    render();
    focusAthlete(current);
  }else if(e.key==='Delete'||e.key==='Backspace'){
    e.preventDefault();
    $('clear').click();
  }else if(e.key==='+'||e.key==='='){
    e.preventDefault();
    $('btnZoomIn').click();
  }else if(e.key==='-'||e.key==='_'){
    e.preventDefault();
    $('btnZoomOut').click();
  }else if(e.key==='0'){
    e.preventDefault();
    $('btnZoomFit').click();
  }
});

async function post(path){
  const body={reviewerId:$('reviewer').value,points};
  const response=await fetch(path,{
    method:'POST',
    headers:{'Content-Type':'application/json','X-VQC-Token':token},
    body:JSON.stringify(body)
  });
  const value=await response.json();
  if(!response.ok)throw new Error(value.error||'Falha na requisição');
  return value;
}

$('draft').onclick=async()=>{
  try{
    const r=await post('/api/draft');
    setMessage('Rascunho salvo com sucesso: '+r.file,'ok');
  }catch(e){
    setMessage('Falha ao salvar rascunho: '+e.message,'error');
  }
};

$('final').onclick=async()=>{
  try{
    const r=await post('/api/final');
    setMessage('Sidecar final exportado: '+r.file,'ok');
  }catch(e){
    setMessage('Exportação bloqueada: '+e.message,'error');
  }
};

async function start(){
  boot=await (await fetch('/api/bootstrap')).json();
  $('reviewer').value=boot.draft?.reviewerId||'';
  points=boot.athletes.map(a=>{
    const old=boot.draft?.points?.find(p=>p.athleteId===a.athleteId);
    return old||{athleteId:a.athleteId,point:null,reviewStatus:'PENDING'};
  });
  const c=$('canvas');
  c.width=boot.width;
  c.height=boot.height;

  img=new Image();
  img.onload=()=>{
    updateCanvasSize();
    render();
    setTimeout(()=>focusAthlete(current),100);
  };
  img.src='/frame0.jpg';
  window.addEventListener('resize',()=>{
    if(zoomMode==='fit')updateCanvasSize();
  });
}
start().catch(e=>setMessage(e.message,'error'));
</script></body></html>"""


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat()


def load_context(manifest_path: pathlib.Path, coach_gold_path: pathlib.Path) -> dict:
    initialization = initializer.build_initialization(manifest_path, coach_gold_path)
    manifest, manifest_raw = initializer.read_json(manifest_path)
    _, coach_raw = initializer.read_json(coach_gold_path)
    frame0 = manifest["frames"][0]
    frame_path = (manifest_path.resolve(strict=True).parent / frame0["file"]).resolve(strict=True)
    frame_raw = frame_path.read_bytes()
    if sha256_bytes(frame_raw) != frame0["sha256"].lower():
        raise ValueError("Frame-0 JPEG hash mismatch")
    return {
        "manifest": manifest,
        "manifestSha256": sha256_bytes(manifest_raw),
        "coachGoldSha256": sha256_bytes(coach_raw),
        "framePath": frame_path,
        "frameRaw": frame_raw,
        "lineage": initialization["lineage"],
        "athletes": initialization["athletes"],
    }


def validate_output_paths(output_path: pathlib.Path, draft_path: pathlib.Path | None):
    output = output_path.resolve(strict=False)
    draft = (draft_path or output.with_name(output.stem + ".draft.json")).resolve(strict=False)
    for path, label in ((output, "output"), (draft, "draft")):
        if path.suffix.lower() != ".json" or not path.parent.is_dir() or path.is_symlink():
            raise ValueError(f"Invalid {label} JSON path")
        try:
            path.relative_to(REPOSITORY_ROOT)
        except ValueError:
            pass
        else:
            raise ValueError("Sidecar and draft must remain outside the Git repository")
    if output == draft or output.exists():
        raise ValueError("Final sidecar path must be new and distinct from the draft")
    return output, draft


def point_in_box(point: dict, box: dict) -> bool:
    return (box["x"] <= point["x"] <= box["x"] + box["width"] and
            box["y"] <= point["y"] <= box["y"] + box["height"])


def build_document(payload: dict, context: dict, annotator_sha: str, final: bool) -> dict:
    if not isinstance(payload, dict) or set(payload) != {"reviewerId", "points"}:
        raise ValueError("Malformed annotation payload")
    reviewer = payload["reviewerId"]
    if not isinstance(reviewer, str) or not 2 <= len(reviewer.strip()) <= 120:
        raise ValueError("Human reviewer ID is required")
    supplied = payload["points"]
    if not isinstance(supplied, list) or len(supplied) != 22:
        raise ValueError("Exactly 22 athlete records are required")
    by_id = {}
    for item in supplied:
        if (not isinstance(item, dict) or set(item) != {"athleteId", "point", "reviewStatus"} or
                item["athleteId"] in by_id or item["reviewStatus"] not in {"PENDING", "HUMAN_CONFIRMED"}):
            raise ValueError("Malformed or duplicate athlete point")
        by_id[item["athleteId"]] = item
    records = []
    for athlete in context["athletes"]:
        item = by_id.get(athlete["athleteId"])
        if item is None:
            raise ValueError("Sidecar roster mismatch")
        point = item["point"]
        if point is not None:
            if (not isinstance(point, dict) or set(point) != {"x", "y"} or
                    any(not isinstance(point[key], (int, float)) or isinstance(point[key], bool) or
                        not math.isfinite(point[key]) or not 0 <= point[key] <= 1
                        for key in ("x", "y")) or not point_in_box(point, athlete["box"])):
                raise ValueError("Point must be finite, normalized and inside its human box")
            normalized = {"x": float(point["x"]), "y": float(point["y"])}
        else:
            normalized = None
        if item["reviewStatus"] == "HUMAN_CONFIRMED" and normalized is None:
            raise ValueError("A confirmed athlete requires a clicked point")
        if final and (normalized is None or item["reviewStatus"] != "HUMAN_CONFIRMED"):
            raise ValueError("Final sidecar requires 22 individually confirmed human points")
        record = {
            "athleteId": athlete["athleteId"],
            "sourceAnnotationId": athlete["sourceAnnotationId"],
            "sourceBox": athlete["box"],
            "point": normalized,
            "pointSemantics": "TORSO_CENTER" if normalized is not None else None,
            "annotationMethod": "MANUAL_CLICK" if normalized is not None else None,
            "reviewStatus": item["reviewStatus"],
        }
        records.append(record)
    lineage = context["lineage"]
    base = {
        "version": VERSION if final else DRAFT_VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": "HUMAN_FRAME_0_TORSO_CENTER_INITIALIZATION_ONLY",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "snapId": lineage["snapId"],
        "evidenceVersion": lineage["evidenceVersion"],
        "analysisRunId": lineage["analysisRunId"],
        "sourceManifestSha256": context["manifestSha256"],
        "sourceCoachGoldSha256": context["coachGoldSha256"],
        "sourceFrame0Sha256": lineage["sourceFrame0Sha256"],
        "frame0TimestampSeconds": context["manifest"]["frames"][0]["timestampSeconds"],
        "timestampSemantics": lineage["timestampSemantics"],
        "width": lineage["width"],
        "height": lineage["height"],
        "reviewerId": reviewer.strip(),
        "createdAtUtc" if final else "savedAtUtc": utc_now(),
        "annotatorSha256": annotator_sha,
        "points": records,
    }
    return base


def validate_draft(document: dict, context: dict, annotator_sha: str):
    required = {
        "version", "datasetSplit", "purpose", "automaticTacticalApproval",
        "canUseInTacticalAnalysis", "snapId", "evidenceVersion", "analysisRunId",
        "sourceManifestSha256", "sourceCoachGoldSha256", "sourceFrame0Sha256",
        "frame0TimestampSeconds", "timestampSemantics", "width", "height",
        "reviewerId", "savedAtUtc", "annotatorSha256", "points"
    }
    if not isinstance(document, dict) or set(document) != required or \
            document["version"] != DRAFT_VERSION or document["datasetSplit"] != "DEVELOPMENT":
        raise ValueError("Invalid sidecar draft contract")
    expected = build_document({
        "reviewerId": document["reviewerId"],
        "points": [{"athleteId": point["athleteId"], "point": point["point"],
                    "reviewStatus": point["reviewStatus"]} for point in document["points"]],
    }, context, annotator_sha, False)
    for key in required - {"savedAtUtc", "points"}:
        if document[key] != expected[key]:
            raise ValueError("Sidecar draft lineage or annotator hash mismatch: " + key)
    if document["points"] != expected["points"]:
        raise ValueError("Sidecar draft roster or point metadata mismatch")


def encode_json(document: dict) -> bytes:
    return (json.dumps(document, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")


def atomic_write(path: pathlib.Path, document: dict):
    temporary = path.with_name(path.name + "." + secrets.token_hex(8) + ".tmp")
    try:
        with temporary.open("xb") as destination:
            destination.write(encode_json(document))
        temporary.replace(path)
    finally:
        if temporary.exists():
            temporary.unlink()


def run(manifest_path: pathlib.Path, coach_path: pathlib.Path, output_path: pathlib.Path,
        draft_path: pathlib.Path | None, port: int, no_browser: bool = False):
    context = load_context(manifest_path.resolve(strict=True), coach_path.resolve(strict=True))
    output, draft = validate_output_paths(output_path, draft_path)
    script_path = pathlib.Path(__file__).resolve(strict=True)
    annotator_sha = initializer.sha256_bytes(script_path.read_bytes())
    token = secrets.token_urlsafe(32)

    def read_draft():
        if not draft.exists():
            return None
        if draft.is_symlink() or draft.stat().st_size > MAX_PAYLOAD_BYTES:
            raise ValueError("Unsafe sidecar draft")
        document = json.loads(draft.read_text(encoding="utf-8"))
        validate_draft(document, context, annotator_sha)
        return document

    read_draft()

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, _format, *_args):
            return

        def trusted(self):
            host = self.headers.get("Host", "").split(":", 1)[0]
            return host in {"127.0.0.1", "localhost"}

        def json_reply(self, status: int, value: dict):
            body = json.dumps(value, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if not self.trusted():
                self.send_error(403)
                return
            path = urllib.parse.urlsplit(self.path).path
            if path == "/":
                body = HTML.replace("__TOKEN__", json.dumps(token)).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
            elif path == "/frame0.jpg":
                if initializer.sha256_bytes(context["framePath"].read_bytes()) != context["lineage"]["sourceFrame0Sha256"]:
                    self.send_error(409, "Frame hash changed")
                    return
                body = context["frameRaw"]
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
            elif path == "/api/bootstrap":
                self.json_reply(200, {
                    "width": context["lineage"]["width"], "height": context["lineage"]["height"],
                    "athletes": [{"athleteId": item["athleteId"], "box": item["box"]}
                                 for item in context["athletes"]],
                    "draft": read_draft(),
                })
                return
            else:
                self.send_error(404)
                return
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):
            if (not self.trusted() or self.headers.get("X-VQC-Token") != token or
                    urllib.parse.urlsplit(self.path).path not in {"/api/draft", "/api/final"}):
                self.json_reply(403, {"error": "Invalid local origin or token"})
                return
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 2 <= size <= MAX_PAYLOAD_BYTES:
                    raise ValueError("Payload size outside allowed range")
                payload = json.loads(self.rfile.read(size))
                final = urllib.parse.urlsplit(self.path).path == "/api/final"
                document = build_document(payload, context, annotator_sha, final)
                if final:
                    with output.open("xb") as destination:
                        destination.write(encode_json(document))
                    target = output
                else:
                    atomic_write(draft, document)
                    target = draft
                self.json_reply(200, {"status": "SAVED", "file": str(target)})
            except (ValueError, OSError, KeyError, TypeError, json.JSONDecodeError) as error:
                self.json_reply(400, {"error": str(error)})

    with http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print("VQC human TORSO_CENTER annotator: " + url, flush=True)
        print("Final sidecar: " + str(output), flush=True)
        print("Draft: " + str(draft), flush=True)
        if not no_browser:
            threading.Timer(0.25, lambda: webbrowser.open(url)).start()
        server.serve_forever()


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--coach-gold", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--draft")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-browser", action="store_true")
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if not 0 <= args.port <= 65535:
        parser.error("--port must be in 0..65535")
    try:
        run(pathlib.Path(args.manifest), pathlib.Path(args.coach_gold),
            pathlib.Path(args.out), pathlib.Path(args.draft) if args.draft else None,
            args.port, args.no_browser)
    except (ValueError, OSError, KeyError, TypeError, json.JSONDecodeError) as error:
        parser.exit(1, "Initial torso annotation unavailable: " + str(error) + "\n")


if __name__ == "__main__":
    main()
