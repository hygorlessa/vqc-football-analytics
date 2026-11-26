#!/usr/bin/env python3
"""VQC 7.4.3 | Private DEVELOPMENT frame-error audit, standalone offline HTML.

Builds an inspectable, zoomable TP/FP/FN overlay without moving any source
JPEG, GOLD, model weight, annotation or detector output into Git/cloud.
Matching copies the VQC 7.3.3 maximum-cardinality augmenting-path rule.
The resulting HTML EMBEDS PRIVATE FRAMES and must remain strictly local.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
MAX_JSON = 2_000_000
MIN_IOU = .5

def load_python_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("MISSING_LOCAL_VALIDATOR: " + str(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def secure_file(value: str, must_exist=True) -> Path:
    p = Path(value).resolve(strict=must_exist)
    if p == ROOT or ROOT in p.parents:
        raise ValueError("PRIVATE_EVIDENCE_MUST_STAY_OUTSIDE_GIT")
    if any("holdout" in part.lower() for part in p.parts):
        raise ValueError("HOLDOUT_REFUSED")
    return p

def bounded_json(path: Path) -> tuple[dict, str]:
    if not path.is_file() or not 20 <= path.stat().st_size <= MAX_JSON:
        raise ValueError("JSON_INPUT_INVALID_OR_TOO_LARGE")
    raw = path.read_bytes()
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict):
        raise ValueError("JSON_OBJECT_EXPECTED")
    return data, hashlib.sha256(raw).hexdigest()

def iou(a: dict, b: dict) -> float:
    w = max(0., min(a["x"] + a["width"], b["x"] + b["width"]) - max(a["x"], b["x"]))
    h = max(0., min(a["y"] + a["height"], b["y"] + b["height"]) - max(a["y"], b["y"]))
    intersection = w * h
    area_a, area_b = a["width"] * a["height"], b["width"] * b["height"]
    return intersection / (area_a + area_b - intersection)

def match_boxes(gold: list[dict], predicted: list[dict], threshold: float = MIN_IOU):
    """Exact VQC matchBoxes cardinality/adjacency ordering, not greedy IoU."""
    if not 0 < threshold <= 1:
        raise ValueError("INVALID_IOU_GATE")
    adjacency = [
        sorted(
            ((j, iou(g, p)) for j, p in enumerate(predicted)
             if iou(g, p) >= threshold),
            key=lambda pair: (-pair[1], pair[0])
        ) for g in gold
    ]
    owner = [-1] * len(predicted)
    def augment(i: int, visited: set[int]) -> bool:
        for j, _ in adjacency[i]:
            if j in visited:
                continue
            visited.add(j)
            if owner[j] == -1 or augment(owner[j], visited):
                owner[j] = i
                return True
        return False
    for i in range(len(gold)):
        augment(i, set())
    return sorted(
        ((i, j, iou(gold[i], predicted[j]))
         for j, i in enumerate(owner) if i != -1),
        key=lambda item: item[0]
    )

def validate_detection_document(d: dict, manifest: dict) -> None:
    if set(d) != {"version", "source", "snapId", "analysisRunId", "evidenceVersion",
                  "detectorId", "detectorVersion", "frames"}:
        raise ValueError("DETECTION_CONTRACT_KEYS_INVALID")
    if d["version"] != "VQC-7.3.2-PLAYER-DETECTIONS-01" or d["source"] != "EXTERNAL_OFFLINE_DETECTOR":
        raise ValueError("DETECTION_CONTRACT_INVALID")
    for key in ("snapId", "analysisRunId", "evidenceVersion"):
        if d[key] != manifest[key]:
            raise ValueError("DETECTION_RUN_LINEAGE_MISMATCH: " + key)
    frames = d["frames"]
    if not isinstance(frames, list) or len(frames) != manifest["frameCount"]:
        raise ValueError("DETECTION_FRAME_COUNT_MISMATCH")
    by_index = {f["frameIndex"]: f for f in frames}
    if len(by_index) != len(frames):
        raise ValueError("DUPLICATE_DETECTION_FRAME")
    for reference in manifest["frames"]:
        f = by_index.get(reference["index"])
        if (not isinstance(f, dict) or
                set(f) != {"frameIndex", "frameSha256", "timestampSeconds", "candidates"} or
                f["frameSha256"].lower() != reference["sha256"].lower() or
                abs(f["timestampSeconds"] - reference["timestampSeconds"]) > .0005):
            raise ValueError("DETECTION_FRAME_LINEAGE_MISMATCH")
        candidates = f["candidates"]
        if not isinstance(candidates, list) or len(candidates) > 80:
            raise ValueError("INVALID_CANDIDATE_COUNT")
        ids = set()
        for c in candidates:
            if not isinstance(c, dict) or set(c) != {"detectionId", "className", "box", "modelScore"}:
                raise ValueError("DETECTION_SCHEMA_MISMATCH")
            if c["className"] != "PERSON_CANDIDATE" or not isinstance(c["detectionId"], str) or not 1 <= len(c["detectionId"]) <= 120:
                raise ValueError("DETECTION_ID_OR_CLASS_INVALID")
            if c["detectionId"] in ids:
                raise ValueError("DUPLICATE_DETECTION_ID")
            ids.add(c["detectionId"])
            score = c["modelScore"]
            if isinstance(score, bool) or not isinstance(score, (float, int)) or not math.isfinite(score) or not 0 <= score <= 1:
                raise ValueError("INVALID_MODEL_SCORE")
            check_box(c["box"])

def check_box(box: dict):
    if not isinstance(box, dict) or set(box) != {"x", "y", "width", "height"}:
        raise ValueError("INVALID_BOX_KEYS")
    if (any(not isinstance(box[key], (int, float)) or isinstance(box[key], bool)
            or not math.isfinite(box[key]) or not 0 <= box[key] <= 1 for key in box)
            or box["width"] <= 0 or box["height"] <= 0 or
            box["x"] + box["width"] > 1.0000001 or
            box["y"] + box["height"] > 1.0000001):
        raise ValueError("INVALID_NORMALIZED_BOX")

def analyze(manifest_path: Path, gold_path: Path, detections_path: Path,
            benchmark_path: Path) -> tuple[dict, dict]:
    detector = load_python_module("vqc_audit_local_detector", ROOT / "scripts" / "detect-players-offline.py")
    annotator = load_python_module("vqc_audit_local_annotator", ROOT / "scripts" / "annotate-players-offline.py")
    manifest, mh = bounded_json(manifest_path)
    detector.validate_manifest_document(manifest)
    if manifest.get("datasetSplit", "DEVELOPMENT") != "DEVELOPMENT":
        raise ValueError("DEVELOPMENT_ONLY")
    gold, gh = bounded_json(gold_path)
    annotator.validate_gold(gold, manifest)
    detections, dh = bounded_json(detections_path)
    validate_detection_document(detections, manifest)
    benchmark, bh = bounded_json(benchmark_path)
    if (benchmark.get("status") != "MEASURED_WITH_HUMAN_REFERENCE" or
            benchmark.get("sourceHashes") != {
                "denseManifest": mh, "coachGold": gh, "detectorOutput": dh
            }):
        raise ValueError("BENCHMARK_INPUT_HASHES_DO_NOT_MATCH")
    if any(b.get("annotationMethod", "MANUAL") != "MANUAL"
           for f in gold["frames"] for b in f["boxes"]):
        raise ValueError("INDEPENDENT_MANUAL_GOLD_REQUIRED")
    gold_by = {f["frameIndex"]: f for f in gold["frames"]}
    det_by = {f["frameIndex"]: f for f in detections["frames"]}
    frames, misses = [], {}
    counts = {"tp": 0, "fp": 0, "fn": 0}
    for reference in manifest["frames"]:
        index = reference["index"]
        raw = detector.verified_jpeg(manifest_path.parent, reference)
        if len(raw) > 6_000_000:
            raise ValueError("FRAME_TOO_LARGE_FOR_PRIVATE_HTML")
        gf, df = gold_by[index], det_by[index]
        matches = match_boxes([b["box"] for b in gf["boxes"]],
                              [c["box"] for c in df["candidates"]])
        matched_gold = {g for g, _, _ in matches}
        matched_det = {d for _, d, _ in matches}
        tps = [{"gold": gf["boxes"][gi], "pred": df["candidates"][di], "iou": round(score, 6)}
               for gi, di, score in matches]
        fns = [item for gi, item in enumerate(gf["boxes"]) if gi not in matched_gold]
        fps = [item for di, item in enumerate(df["candidates"]) if di not in matched_det]
        for item in fns:
            athlete = item["athleteId"] or "(sem ID)"
            misses[athlete] = misses.get(athlete, 0) + 1
        counts["tp"] += len(tps)
        counts["fp"] += len(fps)
        counts["fn"] += len(fns)
        frames.append({
            "index": index, "jpeg": "data:image/jpeg;base64," + base64.b64encode(raw).decode(),
            "tp": tps, "fp": fps, "fn": fns,
            "goldTotal": len(gf["boxes"]), "predictionTotal": len(df["candidates"])
        })
    expected = (benchmark.get("truePositive"), benchmark.get("falsePositive"),
                benchmark.get("falseNegative"))
    actual = counts["tp"], counts["fp"], counts["fn"]
    if actual != expected:
        raise ValueError("MATCHING_PARITY_FAILED: local=" + str(actual) + " benchmark=" + str(expected))
    payload = {
        "contract": "VQC-7.4.3-PRIVATE-DETECTION-ERROR-AUDIT-01",
        "status": "OFFLINE_DEVELOPMENT_DESCRIPTIVE_ONLY",
        "snapId": manifest["snapId"], "detectorId": detections["detectorId"],
        "minimumIoU": MIN_IOU, "totals": counts,
        "sourceHashes": {
            "denseManifest": mh, "coachGold": gh,
            "detectorOutput": dh, "visualBenchmark": bh
        },
        "frames": frames,
        "missesByAthlete": sorted(misses.items(), key=lambda pair: (-pair[1], pair[0])),
        "caveats": [
            "Unmatched detection is a geometric FP at IoU 0.5, not a certified non-player.",
            "Unmatched GOLD is a geometric FN; camera visibility labels require visual review.",
            "This report does not certify identity, motion or tactics."
        ]
    }
    summary = {key: value for key, value in payload.items() if key != "frames"}
    summary["frames"] = [{
        "frameIndex": f["index"], "gold": f["goldTotal"],
        "predictions": f["predictionTotal"],
        "tp": len(f["tp"]), "fp": len(f["fp"]), "fn": len(f["fn"])
    } for f in frames]
    summary["canUseInTacticalAnalysis"] = False
    return payload, summary

def candidate_box_overlap_suspicions(candidate: dict, others: list[dict]) -> list[dict]:
    """Conservative geometric near-overlap: review flags, NOT duplicate conclusions.

    Uses pre-registered descriptive IoU>=0.20 or containment>=0.65 to surface
    competing boxes. Adjacent clustered athletes may overlap legitimately.
    This is never used for suppression, fusion, scores or benchmark metrics.
    """
    x = candidate["box"]
    x_area = x["width"] * x["height"]
    if x_area <= 0:
        return []
    result = []
    for other in others:
        if other["detectionId"] == candidate["detectionId"]:
            continue
        y = other["box"]
        y_area = y["width"] * y["height"]
        if y_area <= 0:
            continue
        overlap_x = max(0., min(x["x"] + x["width"], y["x"] + y["width"]) -
                        max(x["x"], y["x"]))
        overlap_y = max(0., min(x["y"] + x["height"], y["y"] + y["height"]) -
                        max(x["y"], y["y"]))
        intersection = overlap_x * overlap_y
        union = x_area + y_area - intersection
        iou = intersection / union if union > 0 else 0.
        contained = intersection / min(x_area, y_area)
        if iou >= .20 or contained >= .65:
            result.append({
                "detectionId": other["detectionId"],
                "iou": round(iou, 3),
                "smallerBoxCovered": round(contained, 3)
            })
    return sorted(result, key=lambda item: (-item["iou"],
                  -item["smallerBoxCovered"], item["detectionId"]))


def add_dense_tile_origin(payload: dict, summary: dict,
                          manifest_path: Path, gold_path: Path,
                          tiled_path: Path, baseline_path: Path,
                          diagnostic_path: Path) -> None:
    """Validate a paired diagnostic and show candidate origin without mutation."""
    manifest, mh = bounded_json(manifest_path)
    baseline, bh = bounded_json(baseline_path)
    tiled, th = bounded_json(tiled_path)
    _, gh = bounded_json(gold_path)
    diagnostic, _ = bounded_json(diagnostic_path)
    validate_detection_document(baseline, manifest)
    if (tiled.get("detectorId") != "RFDETR_DENSE_TILES_FUSION_PILOT" or
            diagnostic.get("contract") != "VQC-7.4.5-ADDED-CANDIDATE-ERROR-ATTRIBUTION-01" or
            diagnostic.get("status") != "READ_ONLY_DEVELOPMENT_DIAGNOSTIC_NOT_CERTIFIED" or
            diagnostic.get("sourceHashes") != {
                "manifest": mh, "coachGold": gh,
                "baselineDetections": bh, "tiledDetections": th
            } or diagnostic.get("canFilterCandidatesAutomatically") is not False):
        raise ValueError("DENSE_DIAGNOSTIC_PROVENANCE_INVALID")
    baselines = {f["frameIndex"]: f["candidates"] for f in baseline["frames"]}
    tiled_frames = {f["frameIndex"]: f["candidates"] for f in tiled["frames"]}
    diagnostics = {f["frameIndex"]: f for f in diagnostic["perFrame"]}
    if any(len(items) != len(payload["frames"]) for items in (baselines,tiled_frames,diagnostics)):
        raise ValueError("DENSE_FRAME_DUPLICATE_OR_COUNT_INVALID")
    added = matched = missed = 0
    for frame in payload["frames"]:
        i = frame["index"]
        base = baselines[i]
        fused = tiled_frames[i]
        original = {c["detectionId"]: c for c in base}
        all_boxes = {c["detectionId"]: c for c in fused}
        if (len(original) != len(base) or len(all_boxes) != len(fused) or
                any(all_boxes.get(k) != v for k,v in original.items())):
            raise ValueError("BASELINE_CANDIDATES_NOT_PRESERVED")
        new_ids = set(all_boxes) - set(original)
        d = diagnostics[i]
        rows = d["addedUnmatchedDetections"]
        unmatched = {row["detectionId"]:row for row in rows}
        fp_ids = {p["detectionId"] for p in frame["fp"] if p["detectionId"] not in original}
        tp_ids = {p["pred"]["detectionId"] for p in frame["tp"]
                  if p["pred"]["detectionId"] not in original}
        if (len(unmatched) != len(rows) or set(unmatched) != fp_ids or
                new_ids != fp_ids|tp_ids or fp_ids&tp_ids or
                d["addedCount"] != len(new_ids) or
                d["matchedNewTiles"] != len(tp_ids) or
                d["unmatchedNewTiles"] != len(fp_ids)):
            raise ValueError("DENSE_DIAGNOSTIC_MATCHING_PARITY_FAILED")
        for p in frame["fp"]:
            is_tile = p["detectionId"] not in original
            p["sourceGroup"] = "NEW_TILE" if is_tile else "BASELINE"
            p["geometryCategory"] = (unmatched[p["detectionId"]]["geometryCategory"]
                                      if is_tile else None)
            overlaps = candidate_box_overlap_suspicions(p, fused)
            p["proximityOverlapCount"] = len(overlaps)
            p["proximityOverlaps"] = overlaps[:6]
        for pair in frame["tp"]:
            pair["pred"]["sourceGroup"] = ("NEW_TILE"
                if pair["pred"]["detectionId"] not in original else "BASELINE")
        added += len(new_ids)
        matched += len(tp_ids)
        missed += len(fp_ids)
    if (added != diagnostic["newCandidates"] or
            matched != diagnostic["matchedNewCandidates"] or
            missed != diagnostic["unmatchedNewCandidates"]):
        raise ValueError("DENSE_DIAGNOSTIC_GLOBAL_TOTALS_MISMATCH")
    payload["tilingAnalysis"] = {
        "newCandidates":added, "newMatched":matched, "newUnmatched":missed,
        "baselineCandidates":sum(len(v) for v in baselines.values()),
        "geometricOnly":True, "automaticFiltering":False
    }
    summary["tilingAnalysis"] = payload["tilingAnalysis"]


HTML = r"""<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; frame-src 'none'; object-src 'none'">
<title>VQC · Auditoria visual offline</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101827;color:#e5edf7;font-family:system-ui,Arial,sans-serif}
main{max-width:1500px;margin:auto;padding:16px}.bar{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:12px 0}
h1{font-size:21px;margin:4px 0}h2{font-size:16px}p,small{color:#cbd5e1}
button,select{font-size:14px;border-radius:6px;border:1px solid #6b7280;padding:7px 10px;cursor:pointer;background:#e5eef7;color:#111827}
button:focus-visible,select:focus-visible{outline:3px solid #93c5fd}.tag{background:#1e293b;border:1px solid #475569;padding:6px 9px;border-radius:6px}
#viewport{position:relative;width:100%;height:62vh;min-height:320px;overflow:hidden;background:#0a101d;border:1px solid #475569;touch-action:none;cursor:grab}
#viewport.dragging{cursor:grabbing}#stage{position:absolute;left:0;top:0;transform-origin:0 0}#photo{display:block;width:100%;height:100%;pointer-events:none}
#overlay{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
#overlay rect{vector-effect:non-scaling-stroke;fill:none;stroke-width:2}
#overlay text{font:13px system-ui,sans-serif;font-weight:700;paint-order:stroke;stroke:#091120;stroke-width:3;stroke-linejoin:round}
#overlay .tp{stroke:#34d399}.fp{stroke:#fb7185}.fpbaseline{stroke:#9ca3af}.fn{stroke:#fbbf24}.goldtp{stroke:#60a5fa;stroke-dasharray:6 4}
#overlay .focus-rect{stroke:#fff;stroke-width:3;stroke-dasharray:7 3;fill:rgba(255,255,255,.04)}
#overlay .focus-tag{fill:#fff;stroke:#091120}
.layout{display:grid;grid-template-columns:2fr 1fr;gap:14px}
aside{max-height:70vh;overflow:auto}table{width:100%;border-collapse:collapse;font-size:13px}
td,th{padding:7px;border-bottom:1px solid #334155;text-align:left}tr:hover{background:#1e293b}
.focus{background:none;color:#bfdbfe;border:0;text-decoration:underline;padding:1px}
.note{padding:10px;border-left:3px solid #fbbf24;background:#1e293b;margin:12px 0}
.case{border:1px solid #475569;background:#18263a;border-radius:8px;padding:10px;margin:9px 0}
.case summary{cursor:pointer;font-size:13px;font-weight:600;line-height:1.5}
.case summary::marker{color:#93c5fd}
.case .case-fields{display:grid;gap:9px;padding-top:9px}
.case select,.case textarea{display:block;width:100%;max-width:100%;font-size:13px;padding:7px;margin-top:5px}
.case textarea{min-height:54px;resize:vertical}
.case .case-meta{color:#cbd5e1;font-size:12px}
.case label{display:block;font-size:12px}
.case .focus{display:inline-flex;margin-top:7px}
#triageStatus{font-variant-numeric:tabular-nums}
#exportTriage{background:#a7f3d0;color:#042f2e}

label{display:inline-flex;gap:5px;align-items:center}input{accent-color:#93c5fd}
@media(max-width:920px){.layout{display:block}aside{max-height:none}#viewport{height:53vh}}
</style></head><body><main>
<h1>VQC · Auditoria visual de detecções | DEVELOPMENT</h1>
<div class="note">Arquivo privado e offline. Nunca compartilhe: contém os JPEGs originais embutidos. Verde = predição TP; azul tracejado = GOLD pareado; vermelho = predição FP; amarelo = GOLD FN. IoU ≥ 0,50. Sem decisão tática automática.</div>
<div class="bar"><button id="prev">◀</button><select id="frame" aria-label="Frame"></select><button id="next">▶</button>
<span class="tag" id="counts"></span><button id="minus">−</button><output id="zoom">100%</output><button id="plus">+</button><button id="reset">Enquadrar</button></div>
<div class="bar">
<label><input type="checkbox" data-show="tp" checked>TP (verde)</label>
<label><input type="checkbox" data-show="goldtp" checked>GOLD pareado (azul)</label>
<label><input type="checkbox" data-show="fp" checked>FP (vermelho)</label>
<label><input type="checkbox" data-show="fn" checked>FN (amarelo)</label>
<label id="tileFilterRow" style="display:none">Origem do FP:
<select id="tileOriginFilter">
<option value="NEW_TILE">Somente novos dos tiles</option>
<option value="BASELINE">Somente baseline</option>
<option value="ALL">Todos</option>
</select></label>
<label id="tileLabelRow" style="display:none">Textos sobre as caixas:
<select id="tileLabelMode" aria-label="Escolher rótulos das caixas">
<option value="NONE">Sem rótulos (recomendado)</option>
<option value="SHORT_ID">Código único (#) + score</option>
<option value="SCORE">Somente score</option>
</select></label>
<label id="tileBucketRow" style="display:none">Grupo geométrico:
<select id="tileBucketFilter">
<option value="ALL">Todos</option>
<option value="LOW_OVERLAP_WITH_ALL_GOLD_BOXES">Baixa sobreposição GOLD</option>
<option value="NEAR_EXISTING_BASELINE_BOX">Próximos do baseline</option>
<option value="OVERLAPS_GOLD_BUT_MATCHED_ELSEWHERE">GOLD associado a outra caixa</option>
<option value="NEAR_GOLD_BELOW_MATCH_THRESHOLD">Próximos do GOLD (IoU baixo)</option>
</select></label>
<small>Roda do mouse: zoom no cursor. Arraste para deslocar. Clique no ID abaixo para focar um erro.</small>
</div>
<div class="bar" aria-label="Revisão humana de TP FP e FN">
<strong>Revisão humana de detecções</strong>
<span id="triageStatus" class="tag">0 revisados</span>
<button id="exportTriage" type="button" title="Exportar causas, correções propostas e observações em JSON, sem JPEGs">Exportar revisão JSON</button>
<label><input type="checkbox" id="includeTpReview">Incluir TP (verificar pareamento correto)</label>
<small>Para cada FP, FN ou TP, escolha a causa observada, confira a correção sugerida e registre dúvidas. As ações são propostas de engenharia, não comandos. Nada é salvo até exportar. GOLD e detecções permanecem intactos.</small>
</div>
<div class="layout"><div><div id="viewport"><div id="stage"><img id="photo" alt="Frame original"><svg id="overlay" viewBox="0 0 1000 1000" preserveAspectRatio="none"></svg></div></div>
<p id="lineage"></p></div>
<aside><h2>Auditoria humana deste frame</h2><p class="case-meta">FP = predição sem GOLD pareado; FN = atleta GOLD sem predição; TP = par com IoU ≥ 0,50. Categorias e correções são hipóteses para revisão, nunca resultados automáticos.</p>
<div id="errors" aria-label="Ocorrências para classificação humana"></div>
<h2>GOLD não detectado — recorrência</h2><table><thead><tr><th>Atleta</th><th>Frames perdidos</th></tr></thead><tbody id="misses"></tbody></table>
<p><small>Uma previsão não pareada pode representar um jogador fora do GOLD, árbitro ou caixa imprecisa. A auditoria não altera rótulos ou pontuações.</small></p></aside>
</div></main>
<script>
'use strict';
const D=__PRIVATE_PAYLOAD__;
const $=id=>document.getElementById(id);
const NS='http://www.w3.org/2000/svg';
let frame=0,zoom=1,tx=0,ty=0,baseW=0,baseH=0,dragging=false,last=null;
const viewport=$('viewport'),stage=$('stage'),photo=$('photo'),overlay=$('overlay');
const enabled={tp:true,goldtp:true,fp:true,fn:true};
const REASONS=Object.freeze({
 FP:Object.freeze({
  UNREVIEWED:'Não revisado',
  REFEREE:'Árbitro dentro do campo',
  REFEREE_OUTSIDE_FIELD:'Árbitro fora do campo (sideline)',
  SIDELINE_NON_PARTICIPANT:'Reserva/comissão/outra pessoa na sideline',
  PLAYER_BOX_MISMATCH:'Atleta real, mas caixa IoU abaixo de 0,50',
  DUPLICATE_DETECTION:'Caixa duplicada sobre a mesma pessoa',
  NON_PERSON_OBJECT:'Objeto ou sombra confundido com pessoa',
  MISSING_GOLD:'Pessoa relevante ausente da anotação GOLD',
  OTHER_NON_PARTICIPANT:'Outra pessoa fora da jogada',
  UNCERTAIN:'Indeterminado — preciso de mais zoom/revisão'
 }),
 FN:Object.freeze({
  UNREVIEWED:'Não revisado',
  SMALL_PLAYER:'Atleta pequeno na imagem / distante da câmera',
  CROWDING:'Atleta próximo ou sobreposto a outros',
  PARTIAL_OCCLUSION:'Atleta parcialmente encoberto',
  LOW_CONTRAST:'Sombra, uniforme ou contraste insuficiente',
  MISLOCALIZED_BOX:'Caixa de detecção deslocada (IoU baixo)',
  CLEAR_PLAYER_MISSED:'Atleta visível sem detecção correspondente',
  GOLD_BOX_SUSPECT:'Caixa GOLD possivelmente imprecisa',
  UNCERTAIN:'Indeterminado — rever frame/frames adjacentes'
 }),
 TP:Object.freeze({
  UNREVIEWED:'Não revisado',
  MATCH_CONFIRMED:'Pareamento e caixa visualmente corretos',
  BBOX_NEEDS_REFINEMENT:'Atleta correto, caixa poderia melhorar',
  MATCH_SUSPECT:'Pareamento geométrico parece associar pessoas diferentes',
  GOLD_ID_SUSPECT:'ID do atleta no GOLD exige conferência',
  PARTIAL_VISIBILITY:'Detecção parcial, mas aceitável neste limiar',
  UNCERTAIN:'Indeterminado — conferir'
 })
});
const ACTIONS=Object.freeze({
 NONE:'Sem correção selecionada / revisar depois',
 KEEP_AS_REFERENCE:'Manter como exemplo de acerto; sem alteração',
 EVALUATE_PLAYER_REFEREE_ROLE:'Investigar classificador atleta × árbitro',
 EVALUATE_FIELD_MARGIN:'Testar máscara de área de jogo COM margem, sem excluir cegamente',
 EVALUATE_ROLE_AND_FIELD:'Testar papel (árbitro) + posição relativa ao campo',
 EVALUATE_BOX_LOCALIZATION:'Auditar IoU e testar refinamento de bounding boxes',
 REVIEW_DEDUP_NMS:'Auditar duplicação e supressão de caixas (NMS)',
 REVIEW_GOLD_SEPARATELY:'Conferir anotação GOLD humana em versão independente',
 EVALUATE_PERSON_FALSE_ALARM:'Investigar confusão com objetos/sombras',
 EVALUATE_HIGH_RES_CROPS:'Testar recortes de alta resolução / tiling',
 EVALUATE_DENSE_OVERLAP:'Testar detector em atletas agrupados / proximidade',
 EVALUATE_TEMPORAL_EVIDENCE:'Comparar frames adjacentes para oclusão e continuidade',
 EVALUATE_LIGHTING:'Testar contraste e iluminação em DEVELOPMENT separado',
 EVALUATE_FOOTBALL_DETECTOR:'Avaliar detector especializado em atletas, em outra amostra',
 REVIEW_PAIR_MATCH:'Auditar pareamento IoU sem assumir identidade correta',
 MORE_HUMAN_REVIEW:'Revisar manualmente com zoom e contexto do frame'
});
const SUGGEST=Object.freeze({
 FP:Object.freeze({
  REFEREE:'EVALUATE_PLAYER_REFEREE_ROLE',
  REFEREE_OUTSIDE_FIELD:'EVALUATE_ROLE_AND_FIELD',
  SIDELINE_NON_PARTICIPANT:'EVALUATE_FIELD_MARGIN',
  PLAYER_BOX_MISMATCH:'EVALUATE_BOX_LOCALIZATION',
  DUPLICATE_DETECTION:'REVIEW_DEDUP_NMS',
  NON_PERSON_OBJECT:'EVALUATE_PERSON_FALSE_ALARM',
  MISSING_GOLD:'REVIEW_GOLD_SEPARATELY',
  OTHER_NON_PARTICIPANT:'EVALUATE_FIELD_MARGIN',
  UNCERTAIN:'MORE_HUMAN_REVIEW'
 }),
 FN:Object.freeze({
  SMALL_PLAYER:'EVALUATE_HIGH_RES_CROPS',
  CROWDING:'EVALUATE_DENSE_OVERLAP',
  PARTIAL_OCCLUSION:'EVALUATE_TEMPORAL_EVIDENCE',
  LOW_CONTRAST:'EVALUATE_LIGHTING',
  MISLOCALIZED_BOX:'EVALUATE_BOX_LOCALIZATION',
  CLEAR_PLAYER_MISSED:'EVALUATE_FOOTBALL_DETECTOR',
  GOLD_BOX_SUSPECT:'REVIEW_GOLD_SEPARATELY',
  UNCERTAIN:'MORE_HUMAN_REVIEW'
 }),
 TP:Object.freeze({
  MATCH_CONFIRMED:'KEEP_AS_REFERENCE',
  BBOX_NEEDS_REFINEMENT:'EVALUATE_BOX_LOCALIZATION',
  MATCH_SUSPECT:'REVIEW_PAIR_MATCH',
  GOLD_ID_SUSPECT:'REVIEW_GOLD_SEPARATELY',
  PARTIAL_VISIBILITY:'EVALUATE_TEMPORAL_EVIDENCE',
  UNCERTAIN:'MORE_HUMAN_REVIEW'
 })
});
const HUMAN_FP_CONTEXT=Object.freeze({
 UNREVIEWED:['UNKNOWN','UNKNOWN'],
 REFEREE:['REFEREE','IN_FIELD'],
 REFEREE_OUTSIDE_FIELD:['REFEREE','OUTSIDE_FIELD'],
 SIDELINE_NON_PARTICIPANT:['OTHER_NON_PARTICIPANT','OUTSIDE_FIELD'],
 PLAYER_BOX_MISMATCH:['POSSIBLE_PLAYER','UNKNOWN'],
 DUPLICATE_DETECTION:['POSSIBLE_PLAYER','UNKNOWN'],
 NON_PERSON_OBJECT:['NOT_A_PERSON','UNKNOWN'],
 MISSING_GOLD:['POSSIBLE_PLAYER','UNKNOWN'],
 OTHER_NON_PARTICIPANT:['OTHER_NON_PARTICIPANT','UNKNOWN'],
 UNCERTAIN:['UNKNOWN','UNKNOWN']
});
const review=new Map();
const keyOf=(frameIndex,type,id)=>JSON.stringify([frameIndex,type,id]);
function casesOf(f){
 const out=[];
 for(const p of f.fp)out.push({type:'FP',frameIndex:f.index,id:p.detectionId,
  detectionId:p.detectionId,annotationId:null,athleteId:null,modelScore:p.modelScore,iou:null,box:p.box,
  sourceGroup:p.sourceGroup||null,geometryCategory:p.geometryCategory||null,
  proximityOverlapCount:p.proximityOverlapCount||0,
  proximityOverlaps:p.proximityOverlaps||[]});
 for(const g of f.fn)out.push({type:'FN',frameIndex:f.index,id:g.annotationId,
  detectionId:null,annotationId:g.annotationId,athleteId:g.athleteId||null,modelScore:null,iou:null,box:g.box});
 for(const m of f.tp)out.push({type:'TP',frameIndex:f.index,
  id:m.pred.detectionId+'|'+m.gold.annotationId,
  detectionId:m.pred.detectionId,annotationId:m.gold.annotationId,
  athleteId:m.gold.athleteId||null,modelScore:m.pred.modelScore,iou:m.iou,box:m.pred.box});
 return out;
}
const reviewCases=D.frames.flatMap(casesOf);
const casesByKey=new Map(reviewCases.map(c=>[keyOf(c.frameIndex,c.type,c.id),c]));
if(casesByKey.size!==reviewCases.length)throw Error('Duplicidade no identificador de revisão');
function currentReview(caseKey){
 return review.get(caseKey)||{reason:'UNREVIEWED',action:'NONE',notes:''};
}
function updateTriageStatus(){
 let reviewed=0,fp=0,fn=0,tp=0;
 for(const c of reviewCases){
  const record=currentReview(keyOf(c.frameIndex,c.type,c.id));
  if(record.reason!=='UNREVIEWED'){reviewed++;if(c.type==='FP')fp++;if(c.type==='FN')fn++;if(c.type==='TP')tp++;}
 }
 $('triageStatus').textContent=reviewed+' / '+reviewCases.length+
  ' revisados · FP '+fp+'/'+D.totals.fp+' · FN '+fn+'/'+D.totals.fn+
  ' · TP '+tp+'/'+D.totals.tp;
 $('exportTriage').disabled=reviewed===0;
}
function fillSelect(select,options){
 for(const [code,title] of Object.entries(options)){
  const option=document.createElement('option');option.value=code;option.textContent=title;select.append(option);
 }
}
function setReview(caseKey,record){
 const c=casesByKey.get(caseKey);
 if(!c||!Object.hasOwn(REASONS[c.type],record.reason)||
    !Object.hasOwn(ACTIONS,record.action)||
    typeof record.notes!=='string'||record.notes.length>300){
   throw Error('Registro de revisão inválido');
 }
 if(record.reason==='UNREVIEWED'&&record.action==='NONE'&&!record.notes.trim())review.delete(caseKey);
 else review.set(caseKey,{reason:record.reason,action:record.action,notes:record.notes});
 updateTriageStatus();
}
if(D.tilingAnalysis){
 $('tileFilterRow').style.display='inline-flex';
 $('tileBucketRow').style.display='inline-flex';
 $('tileLabelRow').style.display='inline-flex';
 // Focus the initial view on new unmatched tiles, without discarding evidence.
 for(const type of ['tp','goldtp','fn']){
  enabled[type]=false;
  const checkbox=document.querySelector('input[data-show="'+type+'"]');
  if(checkbox)checkbox.checked=false;
 }
}
function fpVisible(item){
 if(!D.tilingAnalysis)return true;
 const origin=$('tileOriginFilter').value,category=$('tileBucketFilter').value;
 return (origin==='ALL'||item.sourceGroup===origin)&&
  (category==='ALL'||item.geometryCategory===category);
}
const opt=document.createDocumentFragment();
D.frames.forEach((f,i)=>{const x=document.createElement('option');x.value=String(i);x.textContent='Frame '+f.index;opt.append(x);});$('frame').append(opt);
D.missesByAthlete.forEach(item=>{
 const tr=document.createElement('tr');
 [item[0],String(item[1])].forEach(value=>{const td=document.createElement('td');td.textContent=value;tr.append(td);});
 $('misses').append(tr);
});
function boxSVG(b,kind,title,visibleLabel=title){
 const r=document.createElementNS(NS,'rect');
 r.setAttribute('x',String(b.x*1000));r.setAttribute('y',String(b.y*1000));
 r.setAttribute('width',String(b.width*1000));r.setAttribute('height',String(b.height*1000));
 r.setAttribute('class',kind);
 const tooltip=document.createElementNS(NS,'title');tooltip.textContent=title;r.append(tooltip);
 overlay.append(r);
 if(!visibleLabel)return;
 const t=document.createElementNS(NS,'text');t.textContent=visibleLabel;
 t.setAttribute('x',String(b.x*1000+2));
 t.setAttribute('y',String(Math.max(14,b.y*1000-3)));
 t.setAttribute('fill',kind==='fp'?'#fb7185':kind==='fpbaseline'?'#9ca3af':kind==='fn'?'#fbbf24':kind==='goldtp'?'#60a5fa':'#34d399');
 overlay.append(t);
}
function draw(){
 overlay.replaceChildren();
 const f=D.frames[frame];
 if(enabled.goldtp)f.tp.forEach(t=>boxSVG(t.gold.box,'goldtp',(t.gold.athleteId||'?')+' G'));
 if(enabled.tp)f.tp.forEach(t=>boxSVG(t.pred.box,'tp',String(t.pred.modelScore.toFixed(2))+' P'));
 if(enabled.fp)f.fp.filter(fpVisible).forEach(t=>{
  const kind=t.sourceGroup==='BASELINE'?'fpbaseline':'fp';
  const uid='FP#'+String(f.fp.indexOf(t)+1).padStart(3,'0');
  const full=t.detectionId+' · '+(t.sourceGroup||'DETECTION')+
    ' · score '+t.modelScore.toFixed(3)+(t.geometryCategory?' · '+t.geometryCategory:'');
  const mode=D.tilingAnalysis?$('tileLabelMode').value:'SCORE';
  const visible=mode==='NONE'?'':mode==='SHORT_ID'?(uid+' '+t.modelScore.toFixed(2)):
     ('FP '+t.modelScore.toFixed(2));
  boxSVG(t.box,kind,full,visible);
 });
 if(enabled.fn)f.fn.forEach(t=>boxSVG(t.box,'fn','FN '+(t.athleteId||'?')));
 $('counts').textContent='TP '+f.tp.length+' · FP '+f.fp.length+
  (D.tilingAnalysis?' (exibidos '+f.fp.filter(fpVisible).length+')':'')+' · FN '+f.fn.length;
 const body=$('errors');body.replaceChildren();
 for(const c of casesOf(f)){
  if(c.type==='TP'&&!$('includeTpReview').checked)continue;
  if(c.type==='FP'&&!fpVisible(c))continue;
  const caseKey=keyOf(c.frameIndex,c.type,c.id);
  const entry=currentReview(caseKey);
  const details=document.createElement('details');details.className='case';
  const title=document.createElement('summary');
  const label=c.type==='FN'?(c.athleteId||c.annotationId):
   c.type==='FP'?('FP#'+String(f.fp.findIndex(p=>p.detectionId===c.detectionId)+1).padStart(3,'0')+
     ' · '+(c.sourceGroup||'')+' · '+c.detectionId+' · '+c.modelScore.toFixed(2)+
     (c.proximityOverlapCount?' · '+c.proximityOverlapCount+' sobreposições a conferir':'')+
     (c.geometryCategory?' · '+c.geometryCategory:'')):
   ((c.athleteId||'?')+' · IoU '+c.iou.toFixed(2));
  title.textContent=c.type+' · '+label+' · '+(entry.reason==='UNREVIEWED'?'Pendente':REASONS[c.type][entry.reason]);
  details.append(title);
  const fields=document.createElement('div');fields.className='case-fields';
  const focusButton=document.createElement('button');focusButton.className='focus';
  focusButton.textContent='Ampliar e destacar';focusButton.onclick=()=>focusAndMark(c);
  fields.append(focusButton);
  if(c.type==='FP' && c.proximityOverlapCount){
    const hint=document.createElement('p');hint.className='case-meta';
    hint.textContent='Possível sobreposição de caixas (não confirma duplicação): '+
      c.proximityOverlapCount+' outra(s) caixa(s). '+c.proximityOverlaps.map(o=>
      o.detectionId+' (IoU '+o.iou.toFixed(2)+')').join(' · ');
    fields.append(hint);
  }
  const cause=document.createElement('label');cause.textContent='O que observa neste frame?';
  const reasonSelect=document.createElement('select');
  reasonSelect.setAttribute('aria-label','Causa '+c.type+' '+c.id+' frame '+c.frameIndex);
  fillSelect(reasonSelect,REASONS[c.type]);reasonSelect.value=entry.reason;
  cause.append(reasonSelect);fields.append(cause);
  const proposal=document.createElement('label');proposal.textContent='Correção a investigar (sugestão, não execução)';
  const actionSelect=document.createElement('select');
  actionSelect.setAttribute('aria-label','Correção proposta '+c.type+' '+c.id);
  fillSelect(actionSelect,ACTIONS);actionSelect.value=entry.action;
  proposal.append(actionSelect);fields.append(proposal);
  const noteLabel=document.createElement('label');noteLabel.textContent='Observação opcional (ex.: sombra, posição, camisa)';
  const notes=document.createElement('textarea');notes.maxLength=300;notes.rows=2;
  notes.placeholder='Descreva o que falta ou o que corrigir...';
  notes.value=entry.notes;noteLabel.append(notes);fields.append(noteLabel);
  const change=()=>{
    const reason=reasonSelect.value,action=actionSelect.value;
    setReview(caseKey,{reason,action,notes:notes.value});
    title.textContent=c.type+' · '+label+' · '+(reason==='UNREVIEWED'?'Pendente':REASONS[c.type][reason]);
  };
  reasonSelect.onchange=()=>{
    actionSelect.value=reasonSelect.value==='UNREVIEWED'?'NONE':SUGGEST[c.type][reasonSelect.value];
    change();
  };
  actionSelect.onchange=change;notes.oninput=change;
  details.append(fields);body.append(details);
 }
 updateTriageStatus();
}
function apply(){
 stage.style.transform='translate('+tx+'px,'+ty+'px) scale('+zoom+')';
 $('zoom').textContent=Math.round(zoom*100)+'%';
}
function fit(){
 const w=viewport.clientWidth,h=viewport.clientHeight;
 if(!photo.naturalWidth||!photo.naturalHeight)return;
 const factor=Math.min(w/photo.naturalWidth,h/photo.naturalHeight);
 baseW=photo.naturalWidth*factor;baseH=photo.naturalHeight*factor;
 stage.style.width=baseW+'px';stage.style.height=baseH+'px';
 zoom=1;tx=(w-baseW)/2;ty=(h-baseH)/2;apply();
}
function zoomAt(v,cx,cy){
 const next=Math.max(1,Math.min(12,v));
 const worldX=(cx-tx)/zoom,worldY=(cy-ty)/zoom;
 zoom=next;tx=cx-worldX*zoom;ty=cy-worldY*zoom;apply();
}
function focus(b){
 const cx=(b.x+b.width/2)*baseW,cy=(b.y+b.height/2)*baseH;
 zoom=Math.max(4,zoom);
 tx=viewport.clientWidth/2-cx*zoom;ty=viewport.clientHeight/2-cy*zoom;apply();
}
function focusAndMark(c){
 focus(c.box);
 overlay.querySelectorAll('.focus-rect,.focus-tag').forEach(item=>item.remove());
 const r=document.createElementNS(NS,'rect');
 r.setAttribute('x',String(c.box.x*1000));
 r.setAttribute('y',String(c.box.y*1000));
 r.setAttribute('width',String(c.box.width*1000));
 r.setAttribute('height',String(c.box.height*1000));
 r.setAttribute('class','focus-rect');
 const title=document.createElementNS(NS,'title');title.textContent=c.detectionId||c.annotationId||c.id;
 r.append(title);overlay.append(r);
 const tag=document.createElementNS(NS,'text');
 tag.setAttribute('x',String(c.box.x*1000+3));
 tag.setAttribute('y',String(Math.max(14,c.box.y*1000-4)));
 tag.setAttribute('class','focus-tag');
 tag.textContent=c.type==='FP'?
  'FP#'+String(D.frames[frame].fp.findIndex(p=>p.detectionId===c.detectionId)+1).padStart(3,'0'):
  (c.athleteId||c.annotationId||c.detectionId||c.id);
 overlay.append(tag);
}
function choose(i){
 frame=Math.max(0,Math.min(D.frames.length-1,i));$('frame').value=String(frame);
 photo.onload=()=>{fit();draw();};
 photo.src=D.frames[frame].jpeg;
 $('lineage').textContent=D.snapId+' · '+D.detectorId+' · frame '+D.frames[frame].index;
}
$('frame').onchange=()=>choose(Number($('frame').value));
$('prev').onclick=()=>choose(frame-1);$('next').onclick=()=>choose(frame+1);
$('plus').onclick=()=>zoomAt(zoom*1.25,viewport.clientWidth/2,viewport.clientHeight/2);
$('minus').onclick=()=>zoomAt(zoom/1.25,viewport.clientWidth/2,viewport.clientHeight/2);
$('reset').onclick=fit;
$('includeTpReview').onchange=draw;
$('tileOriginFilter').onchange=draw;
$('tileBucketFilter').onchange=draw;
$('tileLabelMode').onchange=draw;
function buildReviewExport(){
 const entries=[],counts={};
 for(const type of ['FP','FN','TP'])counts[type]={total:0,reviewed:0,reasons:{},actions:{}};
 for(const c of reviewCases){
  const record=currentReview(keyOf(c.frameIndex,c.type,c.id));
  if(!Object.hasOwn(REASONS[c.type],record.reason)||!Object.hasOwn(ACTIONS,record.action))
   throw Error('Categoria de revisão desconhecida');
  const stats=counts[c.type];stats.total++;
  stats.reasons[record.reason]=(stats.reasons[record.reason]||0)+1;
  stats.actions[record.action]=(stats.actions[record.action]||0)+1;
  if(record.reason!=='UNREVIEWED')stats.reviewed++;
  const context=c.type==='FP'?(HUMAN_FP_CONTEXT[record.reason]||['UNKNOWN','UNKNOWN']):['UNKNOWN','UNKNOWN'];
  entries.push({
   frameIndex:c.frameIndex,type:c.type,detectionId:c.detectionId,
   annotationId:c.annotationId,athleteId:c.athleteId,
   modelScore:c.modelScore,matchedIoU:c.iou,
   sourceGroup:c.sourceGroup||null,geometryCategory:c.geometryCategory||null,
   proximityOverlapCount:c.proximityOverlapCount||0,
   reason:record.reason,proposedCorrection:record.action,
   notes:record.notes,humanRole:context[0],humanFieldLocation:context[1]
  });
 }
 return {
  contract:'VQC-7.4.4-MANUAL-DETECTION-ERROR-REVIEW-01',
  split:'DEVELOPMENT',status:'HUMAN_REVIEW_DESCRIPTIVE_ONLY',
  snapId:D.snapId,detectorId:D.detectorId,sourceHashes:D.sourceHashes,
  minimumIoU:D.minimumIoU,counts,entries,
  canUseInTacticalAnalysis:false,canSelectModelAutomatically:false,
  canModifyGoldOrDetector:false,
  notes:[
   'Classification and proposed correction are human hypotheses, never executed automatically.',
   'TP may still be a suspicious geometric match; FP/FN follow original IoU >=0.50 matching without mutation.',
   'Review GOLD only in a separate version and validate on independent DEVELOPMENT clips; HOLDOUT remains sealed.'
  ]
 };
}
$('exportTriage').onclick=()=>{
 const result=buildReviewExport();
 const reviewed=Object.values(result.counts).reduce((n,part)=>n+part.reviewed,0);
 if(!reviewed){$('triageStatus').textContent='Classifique ao menos uma ocorrência';return;}
 const body=JSON.stringify(result,null,2)+'\n';
 const blob=new Blob([body],{type:'application/json'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');
 a.href=url;
 a.download='vqc-clip024-manual-error-review-'+String(reviewed)+'-reviewed.json';
 document.body.append(a);
 a.click();
 a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
};
document.querySelectorAll('input[data-show]').forEach(el=>el.onchange=()=>{enabled[el.dataset.show]=el.checked;draw();});
viewport.addEventListener('wheel',e=>{
 e.preventDefault();const r=viewport.getBoundingClientRect();
 zoomAt(zoom*Math.exp(-Math.max(-240,Math.min(240,e.deltaY))*.0018),e.clientX-r.left,e.clientY-r.top);
},{passive:false});
viewport.addEventListener('pointerdown',e=>{
 if(e.button!==0&&e.button!==1)return;
 dragging=true;last={x:e.clientX,y:e.clientY};viewport.setPointerCapture(e.pointerId);viewport.classList.add('dragging');
});
viewport.addEventListener('pointermove',e=>{
 if(!dragging)return;
 tx+=e.clientX-last.x;ty+=e.clientY-last.y;last={x:e.clientX,y:e.clientY};apply();
});
function endDrag(){dragging=false;last=null;viewport.classList.remove('dragging');}
viewport.addEventListener('pointerup',endDrag);viewport.addEventListener('pointercancel',endDrag);
window.addEventListener('resize',fit);
choose(0);
</script></body></html>"""

def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--manifest", required=True)
    p.add_argument("--gold", required=True)
    p.add_argument("--detections", required=True)
    p.add_argument("--benchmark", required=True)
    p.add_argument("--out-html", required=True)
    p.add_argument("--out-summary", required=True)
    p.add_argument("--tiled-baseline", help="Original detector output for visual source provenance")
    p.add_argument("--added-diagnostic", help="Verified geometric attribution JSON")
    p.add_argument("--development-confirmed", action="store_true")
    args = p.parse_args()
    try:
        if not args.development_confirmed:
            raise ValueError("EXPLICIT_DEVELOPMENT_CONFIRMATION_REQUIRED")
        inp = [secure_file(x) for x in (args.manifest, args.gold, args.detections, args.benchmark)]
        html_path, summary_path = (secure_file(args.out_html, False),
                                   secure_file(args.out_summary, False))
        if (html_path == summary_path or html_path.suffix.lower() != ".html" or
                summary_path.suffix.lower() != ".json" or
                html_path.exists() or summary_path.exists() or
                not html_path.parent.is_dir() or not summary_path.parent.is_dir()):
            raise ValueError("OUTPUT_MUST_BE_NEW_PRIVATE_HTML_AND_JSON")
        payload, summary = analyze(*inp)
        if bool(args.tiled_baseline) != bool(args.added_diagnostic):
            raise ValueError("BOTH_TILE_BASELINE_AND_DIAGNOSTIC_REQUIRED")
        if args.tiled_baseline:
            baseline_path = secure_file(args.tiled_baseline)
            diagnostic_path = secure_file(args.added_diagnostic)
            if len(set(inp + [baseline_path,diagnostic_path,html_path,summary_path])) != 8:
                raise ValueError("PRIVATE_INPUT_AND_OUTPUT_PATHS_NOT_DISTINCT")
            add_dense_tile_origin(payload,summary,inp[0],inp[1],inp[2],
                                  baseline_path,diagnostic_path)
        encoded = json.dumps(payload, ensure_ascii=True, allow_nan=False, separators=(",", ":"))
        # Prevent any annotation text from escaping the inline script.
        encoded = encoded.replace("<", r"\u003c").replace(">", r"\u003e").replace("&", r"\u0026")
        rendered = HTML.replace("__PRIVATE_PAYLOAD__", encoded)
        with html_path.open("x", encoding="utf-8") as out:
            out.write(rendered)
        with summary_path.open("x", encoding="utf-8") as out:
            json.dump(summary, out, indent=2, ensure_ascii=False, allow_nan=False)
            out.write("\n")
        print(json.dumps({
            "status": summary["status"], "html": str(html_path),
            "summary": str(summary_path), "totals": summary["totals"],
            "offlineOnly": True, "tacticalApproval": False
        }, indent=2))
        return 0
    except Exception as error:
        print("VQC_VISUAL_ERROR_AUDIT_BLOCKED: "+str(error),file=sys.stderr)
        return 1

if __name__ == "__main__":
    raise SystemExit(main())
