#!/usr/bin/env python3
"""Local human-only TORSO_CENTER calibration annotator for selected frames.

The calibration is a separate sidecar. It never modifies or displays the
source trajectory GOLD and never loads detector/tracker predictions.
"""

from __future__ import annotations

import argparse
import hashlib
import http.server
import importlib.util
import json
import math
import pathlib
import secrets
import threading
import webbrowser
from datetime import datetime


HERE = pathlib.Path(__file__).resolve().parent
REPOSITORY_ROOT = HERE.parent
VERSION = "VQC-7.3.4-TRAJECTORY-CALIBRATION-01"
DRAFT_VERSION = "VQC-7.3.4-TRAJECTORY-CALIBRATION-DRAFT-01"
PURPOSE = "INDEPENDENT_TORSO_CENTER_CALIBRATION_ONLY"
PROVENANCE = "HUMAN_COACH_INDEPENDENT_REOBSERVATION"
MAX_PAYLOAD_BYTES = 1_000_000
PRESENCE_STATES = {"PRESENT", "OCCLUDED", "OUT_OF_FRAME", "UNCERTAIN"}
PRESENT_VISIBILITIES = {"CLEAR", "PARTIAL", "HEAVILY_OCCLUDED"}


def load_module(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load local validation module")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


trajectory = load_module("vqc_calibration_trajectory", HERE / "annotate-trajectories-offline.py")
runner = load_module("vqc_calibration_runner", HERE / "run-trajectory-trackers-offline.py")
contracts = trajectory.contracts


HTML = r"""<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>VQC — Calibração independente TORSO_CENTER</title>
<style>
:root{color-scheme:dark;--bg:#07101d;--panel:#101d2d;--line:#294057;--text:#e6edf3;--muted:#9fb0c2;--ok:#38d996;--warn:#ffc857;--bad:#ff6b7a;--cyan:#51d5ff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px system-ui,sans-serif}header{padding:14px 18px;border-bottom:1px solid var(--line);display:flex;gap:10px;align-items:center;flex-wrap:wrap}h1{font-size:18px;margin:0}.badge{border:1px solid var(--line);border-radius:999px;padding:4px 9px;color:var(--muted)}main{display:grid;grid-template-columns:minmax(560px,1fr) 310px;gap:12px;padding:12px;height:calc(100vh - 62px)}.panel{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px;min-height:0}.viewer{display:flex;flex-direction:column;gap:8px}.canvas-wrap{flex:1;min-width:0;min-height:360px;display:flex;align-items:center;justify-content:center;overflow:auto;background:#02060b;border-radius:8px;scrollbar-gutter:stable}.canvas-wrap.manual-zoom{align-items:flex-start;justify-content:flex-start}canvas{max-width:none;max-height:none;cursor:crosshair;display:block;flex:0 0 auto}.toolbar{display:flex;gap:7px;align-items:center;flex-wrap:wrap}button,input,select{background:#14273a;color:var(--text);border:1px solid #3a556d;border-radius:6px;padding:7px}button{cursor:pointer}button:hover{border-color:#6685a3}button.active{background:#075985;border-color:var(--cyan);color:#fff}button:disabled{opacity:.42;cursor:not-allowed}.primary{border-color:var(--cyan)}.danger{border-color:var(--bad)}.sidebar{display:flex;flex-direction:column;gap:8px;overflow:hidden}.roster{overflow:auto;display:grid;grid-template-columns:1fr 1fr;gap:5px}.athlete{display:flex;justify-content:space-between;text-align:left}.athlete.active{outline:2px solid var(--cyan)}.state{font-size:11px;color:var(--warn)}.state.ok{color:var(--ok)}.state.draft{color:var(--warn)}.state.empty{color:var(--bad)}.msg{min-height:42px;color:var(--muted);white-space:pre-wrap}.notice{padding:8px;border:1px solid var(--warn);border-radius:7px;color:#ffe29a}.progress{font-weight:700}.hidden{display:none!important}@media(max-width:980px){main{grid-template-columns:1fr;height:auto}.canvas-wrap{height:60vh}.sidebar{max-height:none}}
</style></head><body>
<header><h1>Calibração independente TORSO_CENTER</h1><span class="badge" id="frameBadge">carregando</span><span class="badge" id="progressBadge">0/66</span><span class="badge">sem predições</span></header>
<main><section class="panel viewer">
  <div class="notice">Marque o centro do tronco observando somente os pixels deste frame. Nenhum ponto anterior, GOLD posterior ou resultado automático é exibido.</div>
  <div class="toolbar"><strong>Zoom:</strong><button id="zoomOut" title="Diminuir zoom">-</button><button id="zoomIn" title="Aumentar zoom">+</button><button id="zoomFit" class="active">Ajustar</button><button id="zoom100">100%</button><button id="zoom150">150%</button><button id="zoom200">200%</button><span class="badge" id="zoomBadge">ajustando</span></div>
  <div class="canvas-wrap" id="canvasWrap"><canvas id="canvas"></canvas></div>
  <div class="toolbar"><button id="prev">Frame anterior</button><button id="next">Próximo frame</button><span id="athleteLabel"></span>
    <select id="visibility"><option>CLEAR</option><option>PARTIAL</option><option>HEAVILY_OCCLUDED</option></select>
    <select id="presence"><option>PRESENT</option><option>OCCLUDED</option><option>OUT_OF_FRAME</option><option>UNCERTAIN</option></select>
    <button id="markState">Aplicar estado</button><button id="clear" class="danger">Limpar</button></div>
  <div class="toolbar"><button id="confirmAthlete" class="primary">Confirmar atleta/frame</button><button id="confirmFrame">Confirmar frame completo</button><button id="saveDraft">Salvar rascunho</button></div>
  <div class="msg" id="msg"></div>
</section><aside class="panel sidebar">
  <label>Revisor humano <input id="reviewer" maxlength="120" autocomplete="off"></label>
  <div class="progress" id="frameProgress"></div><div class="roster" id="roster"></div>
  <button id="export" class="primary">Exportar calibração final</button>
</aside></main>
<script>
const TOKEN=__TOKEN__;const $=id=>document.getElementById(id);let boot,frames=[],roster=[],slot=0,activeId=null,image=null,records={},reviewed={};let zoomMode='fit',zoomScale=1;
const clone=x=>JSON.parse(JSON.stringify(x));
function fitScale(){if(!image?.naturalWidth)return 1;const wrap=$('canvasWrap');return Math.min(Math.max(200,wrap.clientWidth-4)/image.naturalWidth,Math.max(160,wrap.clientHeight-4)/image.naturalHeight)}
function viewportFocus(){const wrap=$('canvasWrap'),c=$('canvas'),wr=wrap.getBoundingClientRect(),cr=c.getBoundingClientRect();if(!cr.width||!cr.height)return{x:.5,y:.5};return{x:Math.max(0,Math.min(1,(wr.left+wrap.clientWidth/2-cr.left)/cr.width)),y:Math.max(0,Math.min(1,(wr.top+wrap.clientHeight/2-cr.top)/cr.height))}}
function updateZoom(){if(!image?.naturalWidth)return;const wrap=$('canvasWrap'),c=$('canvas'),focus=viewportFocus();const scale=zoomMode==='fit'?fitScale():zoomScale;const width=Math.max(1,Math.round(image.naturalWidth*scale)),height=Math.max(1,Math.round(image.naturalHeight*scale));wrap.classList.toggle('manual-zoom',zoomMode!=='fit');c.style.width=width+'px';c.style.height=height+'px';$('zoomBadge').textContent=`${Math.round(scale*100)}% - ${width}x${height}`;for(const id of ['zoomFit','zoom100','zoom150','zoom200'])$(id).classList.remove('active');if(zoomMode==='fit')$('zoomFit').classList.add('active');else if(zoomScale===1)$('zoom100').classList.add('active');else if(zoomScale===1.5)$('zoom150').classList.add('active');else if(zoomScale===2)$('zoom200').classList.add('active');requestAnimationFrame(()=>{if(zoomMode==='fit'){wrap.scrollTo({left:0,top:0})}else{const rect=c.getBoundingClientRect();wrap.scrollLeft=Math.max(0,focus.x*rect.width-wrap.clientWidth/2);wrap.scrollTop=Math.max(0,focus.y*rect.height-wrap.clientHeight/2)}});paint()}
function setZoom(mode,scale){zoomMode=mode;zoomScale=scale;updateZoom()}
$('zoomFit').onclick=()=>setZoom('fit',1);$('zoom100').onclick=()=>setZoom('abs',1);$('zoom150').onclick=()=>setZoom('abs',1.5);$('zoom200').onclick=()=>setZoom('abs',2);$('zoomIn').onclick=()=>{const current=zoomMode==='fit'?fitScale():zoomScale;setZoom('abs',Math.min(3,+(current*1.2).toFixed(2)))};$('zoomOut').onclick=()=>{const current=zoomMode==='fit'?fitScale():zoomScale;setZoom('abs',Math.max(.25,+(current/1.2).toFixed(2)))};
function currentFrame(){return frames[slot]}
function recMap(index){records[index]??={};return records[index]}
function record(index,id){return recMap(index)[id]||null}
function totalConfirmed(){return frames.reduce((n,f)=>n+Object.values(recMap(f.index)).filter(r=>r.reviewStatus==='HUMAN_CONFIRMED').length,0)}
function stateLabel(r){if(!r)return ['VAZIO','empty'];if(r.reviewStatus==='HUMAN_CONFIRMED')return [r.presence==='PRESENT'?'PONTO':r.presence,'ok'];return [r.presence==='PRESENT'?'RASCUNHO':r.presence,'draft']}
function renderRoster(){const frame=currentFrame();$('roster').innerHTML='';for(const a of roster){const b=document.createElement('button');b.className='athlete'+(a.athleteId===activeId?' active':'');b.dataset.athleteId=a.athleteId;const [label,kind]=stateLabel(record(frame.index,a.athleteId));b.innerHTML=`<span>${a.athleteId}</span><span class="state ${kind}">${label}</span>`;b.onclick=()=>{activeId=a.athleteId;renderAll()};$('roster').appendChild(b)}}
function renderAll(){const frame=currentFrame(),r=record(frame.index,activeId);$('frameBadge').textContent=`frame ${frame.index} · ${frame.timestampSeconds.toFixed(3)} s`;$('progressBadge').textContent=`${totalConfirmed()}/${frames.length*roster.length}`;$('frameProgress').textContent=`Frame ${frame.index}: ${Object.values(recMap(frame.index)).filter(x=>x.reviewStatus==='HUMAN_CONFIRMED').length}/22 · ${reviewed[frame.index]?'COACH_REVIEWED':'PENDENTE'}`;$('athleteLabel').textContent=activeId||'';if(r?.visibility)$('visibility').value=r.visibility;if(r)$('presence').value=r.presence;$('prev').disabled=slot===0;$('next').disabled=slot===frames.length-1;$('confirmAthlete').disabled=!r||r.reviewStatus==='HUMAN_CONFIRMED';const all=roster.every(a=>record(frame.index,a.athleteId)?.reviewStatus==='HUMAN_CONFIRMED');$('confirmFrame').disabled=!all||reviewed[frame.index];$('export').disabled=!frames.every(f=>reviewed[f.index])||!$('reviewer').value.trim();renderRoster();paint()}
function paint(){const c=$('canvas'),ctx=c.getContext('2d');if(!image)return;c.width=image.naturalWidth;c.height=image.naturalHeight;ctx.drawImage(image,0,0);for(const a of roster){const r=record(currentFrame().index,a.athleteId);if(r?.presence!=='PRESENT'||!r.center)continue;const x=r.center.x*c.width,y=r.center.y*c.height;ctx.beginPath();ctx.arc(x,y,a.athleteId===activeId?8:5,0,Math.PI*2);ctx.strokeStyle=r.reviewStatus==='HUMAN_CONFIRMED'?'#38d996':'#ffc857';ctx.lineWidth=3;ctx.stroke();ctx.font='14px system-ui';ctx.fillStyle='#fff';ctx.fillText(a.athleteId,x+8,y-8)}}
function setMessage(v){$('msg').textContent=v}
async function loadFrame(){image=new Image();image.onload=()=>{updateZoom();renderAll()};image.onerror=()=>setMessage('Falha ao carregar frame verificado.');image.src=`/frame/${currentFrame().index}?v=${currentFrame().sha256.slice(0,10)}`}
function firstPending(){const f=currentFrame();return roster.find(a=>record(f.index,a.athleteId)?.reviewStatus!=='HUMAN_CONFIRMED')?.athleteId||roster[0].athleteId}
function changeSlot(next){slot=next;activeId=firstPending();loadFrame();renderAll()}
$('canvas').onclick=e=>{if(!activeId||!image)return;const rect=e.currentTarget.getBoundingClientRect();const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height;if(!(x>=0&&x<=1&&y>=0&&y<=1))return;recMap(currentFrame().index)[activeId]={athleteId:activeId,presence:'PRESENT',center:{x,y},visibility:$('visibility').value,observationMethod:'MANUAL_OBSERVATION',independentObservation:true,sourceFrameIndex:null,sourceAnnotationId:null,reviewStatus:'DRAFT'};reviewed[currentFrame().index]=false;renderAll();setMessage(`${activeId}: ponto independente registrado; confirme individualmente.`)};
$('markState').onclick=()=>{if(!activeId)return;const p=$('presence').value;if(p==='PRESENT'){setMessage('Para PRESENT, clique diretamente no centro do tronco.');return}recMap(currentFrame().index)[activeId]={athleteId:activeId,presence:p,center:null,visibility:null,observationMethod:'MANUAL_VISIBILITY_STATE',independentObservation:true,sourceFrameIndex:null,sourceAnnotationId:null,reviewStatus:'DRAFT'};reviewed[currentFrame().index]=false;renderAll()};
$('clear').onclick=()=>{delete recMap(currentFrame().index)[activeId];reviewed[currentFrame().index]=false;renderAll()};
$('confirmAthlete').onclick=()=>{const r=record(currentFrame().index,activeId);if(!r){setMessage('Registre um ponto ou estado antes de confirmar.');return}r.reviewStatus='HUMAN_CONFIRMED';renderAll();const pending=roster.find(a=>record(currentFrame().index,a.athleteId)?.reviewStatus!=='HUMAN_CONFIRMED');if(pending){activeId=pending.athleteId;renderAll()}setMessage('Decisão humana confirmada para atleta/frame.')};
$('confirmFrame').onclick=()=>{const f=currentFrame();if(!roster.every(a=>record(f.index,a.athleteId)?.reviewStatus==='HUMAN_CONFIRMED')){setMessage('Confirme os 22 atletas antes do frame.');return}reviewed[f.index]=true;renderAll();setMessage(`Frame ${f.index} confirmado.`)};
$('prev').onclick=()=>changeSlot(slot-1);$('next').onclick=()=>changeSlot(slot+1);$('reviewer').oninput=renderAll;
function build(version){return {version,datasetSplit:'DEVELOPMENT',purpose:boot.purpose,automaticTacticalApproval:false,canUseInTacticalAnalysis:false,provenance:boot.provenance,createdAtUtc:new Date().toISOString(),snapId:boot.snapId,evidenceVersion:boot.evidenceVersion,analysisRunId:boot.analysisRunId,sourceVideoSha256:boot.sourceVideoSha256,sourceManifestSha256:boot.sourceManifestSha256,sourceClipAnchorSha256:boot.sourceClipAnchorSha256,sourceInitializationSha256:boot.sourceInitializationSha256,sourceTrajectoryGoldSha256:boot.sourceTrajectoryGoldSha256,datasetContext:clone(boot.datasetContext),reviewerId:$('reviewer').value.trim(),pointSemantics:'TORSO_CENTER',targetFrameIndices:frames.map(f=>f.index),rosterIds:roster.map(a=>a.athleteId),frames:frames.map(f=>({frameIndex:f.index,frameSha256:f.sha256,timestampSeconds:f.timestampSeconds,timestampSemantics:f.timestampSemantics,reviewStatus:reviewed[f.index]?'COACH_REVIEWED':'PENDING_REVIEW',records:Object.values(recMap(f.index))}))}}
async function post(path,doc){const res=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json','X-VQC-Token':TOKEN},body:JSON.stringify(doc)});const out=await res.json();if(!res.ok)throw new Error(out.error||`HTTP ${res.status}`);return out}
$('saveDraft').onclick=async()=>{try{const x=await post('/api/draft',build(boot.draftVersion));setMessage(`Rascunho salvo: ${x.file}`)}catch(e){setMessage(`Falha: ${e.message}`)}};
$('export').onclick=async()=>{try{const x=await post('/api/save',build(boot.finalVersion));setMessage(`Calibração final salva: ${x.file}`);$('export').disabled=true}catch(e){setMessage(`Exportação bloqueada: ${e.message}`)}};
(async()=>{try{const res=await fetch('/api/bootstrap',{cache:'no-store'});boot=await res.json();if(!res.ok)throw new Error(boot.error);frames=boot.frames;roster=boot.roster;for(const f of frames){records[f.index]={};reviewed[f.index]=false}if(boot.draft){$('reviewer').value=boot.draft.reviewerId||'';for(const f of boot.draft.frames){reviewed[f.frameIndex]=f.reviewStatus==='COACH_REVIEWED';for(const r of f.records)records[f.frameIndex][r.athleteId]=r}}activeId=firstPending();await loadFrame();renderAll()}catch(e){setMessage(`Inicialização bloqueada: ${e.message}`)}})();
</script></body></html>"""


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def sha256_file(path: pathlib.Path) -> str:
    return contracts.sha256_file(path)


def exact(document: dict, fields: set[str], label: str):
    if not isinstance(document, dict) or set(document) != fields:
        raise ValueError(f"Malformed {label} fields")


def valid_sha(value, label: str):
    if not isinstance(value, str) or len(value) != 64 or any(c not in "0123456789abcdefABCDEF" for c in value):
        raise ValueError(f"Invalid {label} SHA-256")


def valid_point(value):
    if not isinstance(value, dict) or set(value) != {"x", "y"}:
        raise ValueError("Malformed TORSO_CENTER point")
    for coordinate in (value["x"], value["y"]):
        if (not isinstance(coordinate, (int, float)) or isinstance(coordinate, bool) or
                not math.isfinite(coordinate) or not 0 <= coordinate <= 1):
            raise ValueError("TORSO_CENTER coordinate outside normalized image bounds")


ROOT_FIELDS = {
    "version", "datasetSplit", "purpose", "automaticTacticalApproval",
    "canUseInTacticalAnalysis", "provenance", "createdAtUtc", "snapId",
    "evidenceVersion", "analysisRunId", "sourceVideoSha256",
    "sourceManifestSha256", "sourceClipAnchorSha256", "sourceInitializationSha256",
    "sourceTrajectoryGoldSha256", "datasetContext", "reviewerId", "pointSemantics",
    "targetFrameIndices", "rosterIds", "frames",
}
FRAME_FIELDS = {
    "frameIndex", "frameSha256", "timestampSeconds", "timestampSemantics",
    "reviewStatus", "records",
}
RECORD_FIELDS = {
    "athleteId", "presence", "center", "visibility", "observationMethod",
    "independentObservation", "sourceFrameIndex", "sourceAnnotationId", "reviewStatus",
}


def validate_calibration(document: dict, *, final: bool, manifest: dict,
                         selected_frames: list[int], roster_ids: list[str],
                         expected: dict):
    exact(document, ROOT_FIELDS, "calibration document")
    expected_version = VERSION if final else DRAFT_VERSION
    if (document["version"] != expected_version or document["datasetSplit"] != "DEVELOPMENT" or
            document["purpose"] != PURPOSE or document["automaticTacticalApproval"] is not False or
            document["canUseInTacticalAnalysis"] is not False or
            document["provenance"] != PROVENANCE or document["pointSemantics"] != "TORSO_CENTER"):
        raise ValueError("Invalid calibration contract or attempted tactical/HOLDOUT use")
    try:
        created = datetime.fromisoformat(document["createdAtUtc"].replace("Z", "+00:00"))
    except (TypeError, ValueError) as error:
        raise ValueError("Invalid calibration timestamp") from error
    if created.tzinfo is None:
        raise ValueError("Calibration timestamp must include a timezone")
    for key, value in expected.items():
        if document[key] != value:
            raise ValueError("Calibration lineage mismatch: " + key)
    for key in ("sourceVideoSha256", "sourceManifestSha256", "sourceClipAnchorSha256",
                "sourceInitializationSha256", "sourceTrajectoryGoldSha256"):
        valid_sha(document[key], key)
    if document["targetFrameIndices"] != selected_frames or document["rosterIds"] != roster_ids:
        raise ValueError("Calibration frame/roster selection mismatch")
    reviewer = document["reviewerId"]
    if not isinstance(reviewer, str) or len(reviewer) > 120 or (final and len(reviewer.strip()) < 2):
        raise ValueError("Final calibration requires a human reviewer ID")
    if not isinstance(document["frames"], list) or len(document["frames"]) != len(selected_frames):
        raise ValueError("Calibration frame count mismatch")
    roster_set = set(roster_ids)
    for slot, frame in enumerate(document["frames"]):
        exact(frame, FRAME_FIELDS, "calibration frame")
        frame_index = selected_frames[slot]
        source = manifest["frames"][frame_index]
        if (frame["frameIndex"] != frame_index or frame["frameSha256"] != source["sha256"] or
                frame["timestampSeconds"] != source["timestampSeconds"] or
                frame["timestampSemantics"] != source["timestampSemantics"] or
                frame["reviewStatus"] not in {"PENDING_REVIEW", "COACH_REVIEWED"}):
            raise ValueError("Calibration frame lineage mismatch")
        if not isinstance(frame["records"], list) or len(frame["records"]) > 22:
            raise ValueError("Invalid calibration record list")
        seen = set()
        for record in frame["records"]:
            exact(record, RECORD_FIELDS, "calibration record")
            athlete_id = record["athleteId"]
            if athlete_id not in roster_set or athlete_id in seen:
                raise ValueError("Duplicate or unknown calibration athlete")
            seen.add(athlete_id)
            if (record["presence"] not in PRESENCE_STATES or
                    record["independentObservation"] is not True or
                    record["sourceFrameIndex"] is not None or record["sourceAnnotationId"] is not None or
                    record["reviewStatus"] not in {"DRAFT", "HUMAN_CONFIRMED"}):
                raise ValueError("Calibration record is not an independent human decision")
            if record["presence"] == "PRESENT":
                valid_point(record["center"])
                if (record["visibility"] not in PRESENT_VISIBILITIES or
                        record["observationMethod"] != "MANUAL_OBSERVATION"):
                    raise ValueError("PRESENT calibration requires manual TORSO_CENTER and visibility")
            elif (record["center"] is not None or record["visibility"] is not None or
                  record["observationMethod"] != "MANUAL_VISIBILITY_STATE"):
                raise ValueError("Unobservable calibration state cannot contain coordinates")
        complete = seen == roster_set and all(r["reviewStatus"] == "HUMAN_CONFIRMED" for r in frame["records"])
        if frame["reviewStatus"] == "COACH_REVIEWED" and not complete:
            raise ValueError("Reviewed calibration frame contains incomplete decisions")
        if final and (not complete or frame["reviewStatus"] != "COACH_REVIEWED"):
            raise ValueError("Final calibration requires 22 confirmed decisions in every selected frame")


def resolve_outputs(output_path: pathlib.Path, draft_path: pathlib.Path | None,
                    protected: list[pathlib.Path]):
    output = contracts.absolute_local_path(output_path)
    draft = contracts.absolute_local_path(draft_path or output.with_name(output.stem + ".draft.json"))
    for path, label in ((output, "output"), (draft, "draft")):
        if path.suffix.lower() != ".json" or not path.parent.is_dir():
            raise ValueError(f"Calibration {label} must be a JSON path in an existing directory")
        contracts._assert_no_reparse_components(path.parent)
        if path in protected:
            raise ValueError("Calibration cannot overwrite an input")
        try:
            path.relative_to(REPOSITORY_ROOT)
            raise ValueError("Calibration artifacts must remain outside the Git repository")
        except ValueError as error:
            if str(error).startswith("Calibration artifacts"):
                raise
    if output == draft or output.exists() or output.is_symlink() or draft.is_symlink():
        raise ValueError("Calibration output must be new and draft must be a distinct regular path")
    return output, draft


def parse_frame_indices(value: str) -> list[int]:
    try:
        indices = [int(item.strip()) for item in value.split(",")]
    except ValueError as error:
        raise argparse.ArgumentTypeError("--frames must be comma-separated integers") from error
    if not indices or len(indices) != len(set(indices)) or indices != sorted(indices):
        raise argparse.ArgumentTypeError("--frames must be unique ascending indices")
    return indices


def run(args):
    exporter_path = pathlib.Path(__file__).resolve(strict=True)
    exporter_sha = sha256_file(exporter_path)
    manifest_path = contracts.absolute_local_path(pathlib.Path(args.manifest))
    anchor_path = contracts.absolute_local_path(pathlib.Path(args.source_anchor))
    gold_path = contracts.absolute_local_path(pathlib.Path(args.source_trajectory_gold))
    initialization_path = contracts.absolute_local_path(pathlib.Path(args.initialization))
    registry_path = contracts.absolute_local_path(pathlib.Path(args.dataset_registry))
    ledger_path = contracts.absolute_local_path(pathlib.Path(args.access_ledger))
    contracts.authorize_clip_operation(registry_path, ledger_path, clip_id=args.clip_id,
                                       actor=args.actor, operation="ANNOTATION")
    manifest, manifest_raw = contracts.read_json(manifest_path)
    manifest = trajectory.detector.validate_manifest_document(manifest)
    manifest_sha = sha256_bytes(manifest_raw)
    anchor, anchor_sha, roster, anchors, dataset_context = trajectory.read_source_anchor(anchor_path, manifest)
    registry, registry_raw = contracts.read_json(registry_path)
    contracts.validate_dataset(registry)
    contracts.validate_anchor_against_dataset(anchor, registry, sha256_bytes(registry_raw))
    if dataset_context["clipId"] != args.clip_id:
        raise ValueError("Calibration source does not match authorized clip")
    gold, gold_raw = contracts.read_json(gold_path)
    trajectory.validate_trajectory_gold(gold, manifest, anchor_sha, manifest_sha, roster, anchors,
                                        "CLIP_ANCHOR", dataset_context)
    gold_sha = sha256_bytes(gold_raw)
    initialization, initialization_raw = contracts.read_json(initialization_path)
    runner.validate_initialization(initialization)
    initialization_sha = sha256_bytes(initialization_raw)
    lineage = initialization["lineage"]
    if (initialization["version"] != runner.MULTICLIP_INITIALIZATION_VERSION or
            lineage["sourceManifestSha256"] != manifest_sha or
            lineage["sourceClipAnchorSha256"] != anchor_sha or
            initialization["datasetContext"] != dataset_context or
            any(a["initialPointSemantics"] != "TORSO_CENTER" for a in initialization["athletes"])):
        raise ValueError("Calibration requires matching human TORSO_CENTER initialization")
    selected = args.frames
    if any(index <= 0 or index >= manifest["frameCount"] for index in selected):
        raise ValueError("Calibration frames must be later frames inside the manifest")
    roster_ids = [item["athleteId"] for item in roster]
    output, draft = resolve_outputs(pathlib.Path(args.out), pathlib.Path(args.draft) if args.draft else None,
                                    [manifest_path, anchor_path, gold_path, initialization_path,
                                     registry_path, ledger_path])
    base = manifest_path.parent
    for index in selected:
        trajectory.verified_frame_bytes(base, manifest["frames"][index])
    expected = {
        "snapId": gold["snapId"], "evidenceVersion": gold["evidenceVersion"],
        "analysisRunId": gold["analysisRunId"], "sourceVideoSha256": gold["sourceVideoSha256"],
        "sourceManifestSha256": manifest_sha, "sourceClipAnchorSha256": anchor_sha,
        "sourceInitializationSha256": initialization_sha,
        "sourceTrajectoryGoldSha256": gold_sha, "datasetContext": dataset_context,
    }

    def verify_inputs():
        checks = ((exporter_path, exporter_sha), (manifest_path, manifest_sha),
                  (anchor_path, anchor_sha), (gold_path, gold_sha),
                  (initialization_path, initialization_sha),
                  (registry_path, sha256_bytes(registry_raw)))
        for path, expected_sha in checks:
            if sha256_file(path) != expected_sha:
                raise ValueError("Calibration input changed during session: " + path.name)
        for index in selected:
            trajectory.verified_frame_bytes(base, manifest["frames"][index])

    def load_draft():
        if not draft.exists():
            return None
        document, raw = contracts.read_json(draft)
        if len(raw) > MAX_PAYLOAD_BYTES:
            raise ValueError("Calibration draft is oversized")
        validate_calibration(document, final=False, manifest=manifest,
                             selected_frames=selected, roster_ids=roster_ids, expected=expected)
        return document

    load_draft()
    token = secrets.token_urlsafe(32)
    lock = threading.Lock()

    class Handler(http.server.BaseHTTPRequestHandler):
        def reply(self, status, content, mime):
            self.send_response(status)
            for key, value in (("Content-Type", mime), ("Cache-Control", "no-store"),
                               ("X-Content-Type-Options", "nosniff"),
                               ("Referrer-Policy", "no-referrer"),
                               ("Content-Security-Policy", "default-src 'self'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'"),
                               ("Content-Length", str(len(content)))):
                self.send_header(key, value)
            self.end_headers(); self.wfile.write(content)

        def json_reply(self, status, payload):
            self.reply(status, json.dumps(payload).encode(), "application/json")

        def trusted(self):
            return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

        def do_GET(self):
            if not self.trusted():
                self.reply(403, b"Local host only", "text/plain"); return
            try:
                if self.path == "/":
                    self.reply(200, HTML.replace("__TOKEN__", json.dumps(token)).encode(),
                               "text/html; charset=utf-8"); return
                if self.path == "/api/bootstrap":
                    verify_inputs()
                    self.json_reply(200, {
                        "finalVersion": VERSION, "draftVersion": DRAFT_VERSION,
                        "purpose": PURPOSE, "provenance": PROVENANCE,
                        **expected, "roster": roster,
                        "frames": [manifest["frames"][index] for index in selected],
                        "draft": load_draft(), "exporterSha256": exporter_sha,
                    }); return
                if self.path.startswith("/frame/"):
                    index = int(self.path.split("?", 1)[0][len("/frame/"):])
                    if index not in selected:
                        raise ValueError("Frame is not part of calibration")
                    self.reply(200, trajectory.verified_frame_bytes(base, manifest["frames"][index]),
                               "image/jpeg"); return
            except (ValueError, OSError, KeyError, json.JSONDecodeError) as error:
                self.json_reply(409, {"error": str(error)}); return
            self.reply(404, b"Not found", "text/plain")

        def do_POST(self):
            origin = f"http://127.0.0.1:{self.server.server_port}"
            if (not self.trusted() or self.path not in {"/api/draft", "/api/save"} or
                    self.headers.get("X-VQC-Token") != token or self.headers.get("Origin") != origin):
                self.json_reply(403, {"error": "Invalid local origin or access token"}); return
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if not 10 <= size <= MAX_PAYLOAD_BYTES:
                    raise ValueError("Unexpected calibration payload size")
                document = json.loads(self.rfile.read(size))
                final = self.path == "/api/save"
                with lock:
                    verify_inputs()
                    validate_calibration(document, final=final, manifest=manifest,
                                         selected_frames=selected, roster_ids=roster_ids,
                                         expected=expected)
                    if final:
                        trajectory.write_new_json(output, document); target = output
                    else:
                        trajectory.atomic_write_json(draft, document); target = draft
                self.json_reply(201, {"file": str(target)})
            except (ValueError, OSError, KeyError, TypeError, json.JSONDecodeError) as error:
                self.json_reply(422, {"error": str(error)})

        def log_message(self, format, *args):
            return

    with http.server.ThreadingHTTPServer(("127.0.0.1", args.port), Handler) as server:
        address = f"http://127.0.0.1:{server.server_port}/"
        print("VQC independent trajectory calibration listening ONLY on " + address, flush=True)
        print("Selected frames: " + ",".join(map(str, selected)), flush=True)
        print("No previous centers or model predictions are loaded.", flush=True)
        if not args.no_open_browser:
            webbrowser.open(address)
        server.serve_forever()


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--source-anchor", required=True)
    parser.add_argument("--source-trajectory-gold", required=True)
    parser.add_argument("--initialization", required=True)
    parser.add_argument("--dataset-registry", required=True)
    parser.add_argument("--access-ledger", required=True)
    parser.add_argument("--actor", required=True)
    parser.add_argument("--clip-id", required=True)
    parser.add_argument("--frames", type=parse_frame_indices, default=parse_frame_indices("3,6,9"))
    parser.add_argument("--out", required=True)
    parser.add_argument("--draft")
    parser.add_argument("--port", type=int, default=0)
    parser.add_argument("--no-open-browser", action="store_true", help=argparse.SUPPRESS)
    return parser


def main(argv=None):
    parser = build_parser(); args = parser.parse_args(argv)
    try:
        run(args)
    except (ValueError, OSError, KeyError, TypeError, json.JSONDecodeError) as error:
        parser.exit(1, "Trajectory calibration unavailable: " + str(error) + "\n")


if __name__ == "__main__":
    main()
