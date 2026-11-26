#!/usr/bin/env python3
"""VQC 7.4.5: deterministic dense overlapping RF-DETR crop experiment (DEVELOPMENT only).

Blind inference on authenticated source JPEGs. GOLD and manual review are NEVER
read by this producer. Original baseline detections are kept byte-for-byte in
their candidate values; additional cropped-frame detections get new IDs.
Private evidence and results stay outside Git; no download, install, cloud or
automatic tactical promotion. Run against a local, trusted RF-DETR .pth only.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib
import importlib.metadata
import importlib.util
import io
import json
import math
from pathlib import Path
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
TILE_PX = 640
STRIDE_PX = 480
SCORE_THRESHOLD = 0.35
DEDUPE_IOU = 0.55
INTERNAL_EDGE_PX = 10
MAX_FRAMES = 10
MAX_TILES_PER_FRAME = 48
MAX_TILES_ALL = 180
MAX_OUTPUT_CANDIDATES = 80
VERSION = "VQC-7.4.5-DENSE-TILE-FUSION-01"


def module(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    if spec is None or spec.loader is None:
        raise RuntimeError("LOCAL_EXPERIMENT_DEPENDENCY_NOT_FOUND")
    imported = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(imported)
    return imported


def digest_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def steps(length: int, tile: int = TILE_PX, stride: int = STRIDE_PX) -> list[int]:
    """Inclusive right/bottom coverage: no repeated end tile."""
    if length <= 0 or tile <= 0 or stride <= 0:
        raise ValueError("INVALID_TILE_GEOMETRY")
    if length <= tile:
        return [0]
    if stride > tile:
        raise ValueError("INVALID_TILE_GEOMETRY")
    last = length - tile
    starts = list(range(0, last + 1, stride))
    if starts[-1] != last:
        starts.append(last)
    return starts


def tile_grid(width: int, height: int) -> list[tuple[int, int, int, int]]:
    if width < 64 or height < 64 or width * height > 8_000_000 or max(width, height) > 4096:
        raise ValueError("FRAME_RESOLUTION_OUT_OF_BOUNDS")
    size_x, size_y = min(width, TILE_PX), min(height, TILE_PX)
    grid = [(x, y, size_x, size_y)
            for y in steps(height, size_y) for x in steps(width, size_x)]
    if len(grid) > MAX_TILES_PER_FRAME:
        raise ValueError("TOO_MANY_TILES_PER_FRAME_NO_SILENT_TRUNCATION")
    return grid


def to_global_box(candidate_box: dict, tile: tuple[int, int, int, int],
                  frame_size: tuple[int, int], validator) -> dict | None:
    """Project relative tile coordinates into source-JPEG normalized coordinates."""
    x, y, tw, th = tile
    fw, fh = frame_size
    bx = candidate_box["x"] * tw
    by = candidate_box["y"] * th
    bw = candidate_box["width"] * tw
    bh = candidate_box["height"] * th
    # Reject truncated crops at *internal* boundaries only. The 25%-overlap
    # ensures a second tile can see the complete object.
    if ((x > 0 and bx < INTERNAL_EDGE_PX) or
        (y > 0 and by < INTERNAL_EDGE_PX) or
        (x + tw < fw and bx + bw > tw - INTERNAL_EDGE_PX) or
        (y + th < fh and by + bh > th - INTERNAL_EDGE_PX)):
        return None
    return validator.clamp_box(x + bx, y + by, bw, bh, fw, fh)


def box_iou(a: dict, b: dict) -> float:
    w = max(0.0, min(a["x"] + a["width"], b["x"] + b["width"]) - max(a["x"], b["x"]))
    h = max(0.0, min(a["y"] + a["height"], b["y"] + b["height"]) - max(a["y"], b["y"]))
    intersect = w * h
    area = a["width"] * a["height"] + b["width"] * b["height"] - intersect
    return intersect / area if area > 0 else 0.0


def fuse(base: list[dict], proposals: list[dict], frame_index: int) -> tuple[list[dict], dict]:
    """Conservative union: baseline always retained, new tile boxes suppressed by IoU.

    No arbitrary 22-player cap, no score pruning, and never discard a baseline
    detection. Excess is a hard error, not a silent loss of potentially valid
    athletes. The baseline may include referees; separate role review is needed.
    """
    base_ids = {c["detectionId"] for c in base}
    if len(base_ids) != len(base):
        raise ValueError("DUPLICATE_BASELINE_DETECTION_ID")
    chosen = list(base)
    suppressed_base = suppressed_new = 0
    # Stable order handles overlapping crops and exact score ties.
    ordered = sorted(proposals, key=lambda c: (
        -c["modelScore"], c["tileIndex"], c["box"]["x"], c["box"]["y"],
        c["box"]["width"], c["box"]["height"]
    ))
    serial = 0
    for candidate in ordered:
        new_box = candidate["box"]
        if any(box_iou(new_box, old["box"]) >= DEDUPE_IOU for old in base):
            suppressed_base += 1
            continue
        if any(box_iou(new_box, old["box"]) >= DEDUPE_IOU for old in chosen[len(base):]):
            suppressed_new += 1
            continue
        det_id = f"frame-{frame_index:03d}-tile-{serial:03d}"
        serial += 1
        if det_id in base_ids:
            raise ValueError("TILE_ID_COLLISION_WITH_BASELINE")
        chosen.append({
            "detectionId": det_id, "className": "PERSON_CANDIDATE",
            "box": candidate["box"], "modelScore": candidate["modelScore"]
        })
        if len(chosen) > MAX_OUTPUT_CANDIDATES:
            raise ValueError("DETECTION_CONTRACT_MAX_80_EXCEEDED_NO_SILENT_TRUNCATION")
    return chosen, {
        "baselineRetained": len(base), "rawTileProposals": len(proposals),
        "suppressedByBaseline": suppressed_base, "suppressedByOtherTiles": suppressed_new,
        "addedTileCandidates": len(chosen) - len(base),
        "totalCandidates": len(chosen)
    }


def bounded_json(path: Path) -> tuple[dict, str]:
    if not path.is_file() or not 20 <= path.stat().st_size <= 2_000_000:
        raise ValueError("JSON_INPUT_MISSING_OR_OVERSIZED")
    raw = path.read_bytes()
    data = json.loads(raw.decode("utf-8"))
    if not isinstance(data, dict):
        raise ValueError("INVALID_JSON_OBJECT")
    return data, hashlib.sha256(raw).hexdigest()


def preflight(manifest_path: Path, baseline_path: Path, model_path: Path,
              *, confirmed: bool) -> dict:
    native = module("vqc_dense_native_adapter", "experiment-rfdetr-native-pth-development-offline.py")
    audit = module("vqc_dense_contract_validator", "audit-player-detection-errors-offline.py")
    prepared = native.preflight(manifest_path, model_path, confirmed)
    manifest = prepared["manifest"]
    if manifest.get("datasetSplit", "DEVELOPMENT") != "DEVELOPMENT":
        raise ValueError("ONLY_DEVELOPMENT_ALLOWED")
    if not 3 <= len(manifest["frames"]) <= MAX_FRAMES:
        raise ValueError("PILOT_REQUIRES_3_TO_10_FRAMES")
    baseline, bh = bounded_json(baseline_path)
    audit.validate_detection_document(baseline, manifest)
    if (baseline["detectorId"] != "RFDETR_SMALL_NATIVE_PTH_LOCAL" or
        baseline["detectorVersion"] != "rfdetr-1.10.1-pth-" + prepared["modelSha256"][:40]):
        raise ValueError("BASELINE_MUST_USE_EXACT_SAME_LOCAL_CHECKPOINT")
    if baseline_path == manifest_path or baseline_path == model_path:
        raise ValueError("MIXED_INPUT_PATHS_FORBIDDEN")
    return {**prepared, "baseline": baseline, "baselineSha256": bh}


def infer(prepared: dict, manifest_path: Path, model_path: Path) -> tuple[dict, dict]:
    native = module("vqc_dense_native_infer", "experiment-rfdetr-native-pth-development-offline.py")
    native.block_outbound_network()
    installed = importlib.metadata.version("rfdetr")
    if installed != native.EXPECTED_RFDETR_VERSION:
        raise ValueError("RFDETR_PACKAGE_VERSION_MISMATCH: " + installed)
    from rfdetr import RFDETRSmall
    from PIL import Image
    model = RFDETRSmall(pretrain_weights=str(model_path))
    names = native.get_class_names()
    validator = native.vqc_detector()
    baseline_by = {f["frameIndex"]: f for f in prepared["baseline"]["frames"]}
    frames, audit_rows = [], []
    total_tiles = 0
    for frame in prepared["manifest"]["frames"]:
        source = validator.verified_jpeg(manifest_path.parent, frame)
        image = Image.open(io.BytesIO(source)).convert("RGB")
        width, height = image.size
        grid = tile_grid(width, height)
        total_tiles += len(grid)
        if total_tiles > MAX_TILES_ALL:
            raise ValueError("TOTAL_TILE_BUDGET_EXCEEDED_NO_SILENT_TRUNCATION")
        proposals: list[dict] = []
        seen = discarded = 0
        beginning = time.monotonic()
        for tile_index, tile in enumerate(grid):
            x, y, w, h = tile
            crop = image.crop((x, y, x + w, y + h))
            result = model.predict(crop, threshold=SCORE_THRESHOLD)
            local_people = native.candidates_from_result(
                result, w, h, names, validator, frame["index"])
            for item in local_people:
                if item["modelScore"] < SCORE_THRESHOLD - 0.000001:
                    raise ValueError("MODEL_RETURNED_CANDIDATE_BELOW_REGISTERED_GATE")
                seen += 1
                box = to_global_box(item["box"], tile, (width, height), validator)
                if box is None:
                    discarded += 1
                    continue
                proposals.append({
                    "box": box, "modelScore": item["modelScore"], "tileIndex": tile_index
                })
        source_frame = baseline_by[frame["index"]]
        selected, stats = fuse(source_frame["candidates"], proposals, frame["index"])
        frames.append({
            "frameIndex": frame["index"],
            "frameSha256": frame["sha256"],
            "timestampSeconds": frame["timestampSeconds"],
            "candidates": selected
        })
        audit_rows.append({
            "frameIndex": frame["index"],
            "frameSha256": frame["sha256"],
            "imageSizePx": [width, height],
            "tiles": [{"x": x, "y": y, "width": w, "height": h} for x, y, w, h in grid],
            "tileModelPredictions": seen,
            "internalEdgeDiscarded": discarded,
            "inferenceSeconds": round(time.monotonic() - beginning, 3),
            **stats
        })
    manifest = prepared["manifest"]
    output = {
        "version": native.CONTRACT,
        "source": "EXTERNAL_OFFLINE_DETECTOR",
        "snapId": manifest["snapId"],
        "evidenceVersion": manifest["evidenceVersion"],
        "analysisRunId": manifest["analysisRunId"],
        "detectorId": "RFDETR_DENSE_TILES_FUSION_PILOT",
        "detectorVersion": f"rfdetr-{installed}-dense-tiles-{prepared['modelSha256'][:40]}",
        "frames": frames
    }
    summary = {
        "version": VERSION, "status": "DEVELOPMENT_ONLY_NOT_ACCURACY_CERTIFIED",
        "split": "DEVELOPMENT", "sourceHashes": {
            "denseManifest": prepared["manifestSha256"],
            "baselineDetections": prepared["baselineSha256"],
            "modelPth": prepared["modelSha256"]
        },
        "policy": {"cropPx": TILE_PX, "stridePx": STRIDE_PX,
                   "scoreThreshold": SCORE_THRESHOLD,
                   "duplicateIoU": DEDUPE_IOU, "internalEdgePx": INTERNAL_EDGE_PX,
                   "fusion": "PRESERVE_ALL_BASELINE_PLUS_NON_OVERLAPPING_TILES"},
        "perFrame": audit_rows,
        "tilesEvaluated": total_tiles,
        "baselineCandidates": sum(len(f["candidates"]) for f in prepared["baseline"]["frames"]),
        "candidateCount": sum(len(f["candidates"]) for f in frames),
        "canUseInTacticalAnalysis": False,
        "automaticMotionApproval": False,
        "goldUsedForInference": False
    }
    return output, summary


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--baseline", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--out")
    parser.add_argument("--out-metrics")
    parser.add_argument("--development-confirmed", action="store_true")
    parser.add_argument("--trusted-checkpoint-confirmed", action="store_true")
    parser.add_argument("--expected-model-sha256")
    parser.add_argument("--expected-baseline-sha256")
    parser.add_argument("--preflight-only", action="store_true")
    args = parser.parse_args()
    try:
        native = module("vqc_dense_path_policy", "experiment-rfdetr-native-pth-development-offline.py")
        paths = [native.private_path(Path(item)) for item in (
            args.manifest, args.baseline, args.model)]
        manifest_path, baseline_path, model_path = paths
        if len(set(paths)) != 3:
            raise ValueError("INPUT_FILES_MUST_BE_DISTINCT")
        prepared = preflight(manifest_path, baseline_path, model_path,
                             confirmed=args.development_confirmed)
        for option, calculated, label in (
            (args.expected_model_sha256, prepared["modelSha256"], "MODEL"),
            (args.expected_baseline_sha256, prepared["baselineSha256"], "BASELINE")):
            if option and option.lower() != calculated:
                raise ValueError(label + "_SHA256_MISMATCH")
        if args.preflight_only:
            print(json.dumps({
                "status": "DENSE_TILES_PREFLIGHT_READY_NOT_EXECUTED",
                "manifestSha256": prepared["manifestSha256"],
                "modelSha256": prepared["modelSha256"],
                "baselineSha256": prepared["baselineSha256"],
                "frames": prepared["frameCount"], "baselineCandidates":
                    sum(len(f["candidates"]) for f in prepared["baseline"]["frames"]),
                "tilePx": TILE_PX, "stridePx": STRIDE_PX, "inferenceRun": False,
                "canUseInTacticalAnalysis": False
            }, indent=2))
            return 0
        if (not args.trusted_checkpoint_confirmed or
            not args.expected_model_sha256 or not args.expected_baseline_sha256 or
            len(args.expected_model_sha256) != 64 or
            len(args.expected_baseline_sha256) != 64):
            raise ValueError("TRUST_AND_BOTH_EXPECTED_SHA256_FLAGS_REQUIRED")
        if not args.out or not args.out_metrics:
            raise ValueError("BOTH_NEW_OUTPUT_PATHS_REQUIRED")
        targets = [native.private_path(Path(args.out), exists=False),
                   native.private_path(Path(args.out_metrics), exists=False)]
        if (len(set(targets + paths)) != 5 or
            targets[0].suffix.lower() != ".json" or targets[1].suffix.lower() != ".json" or
            any(t.exists() or not t.parent.is_dir() for t in targets)):
            raise ValueError("OUTPUTS_MUST_BE_NEW_DISTINCT_PRIVATE_JSON_FILES")
        predictions, metrics = infer(prepared, manifest_path, model_path)
        # Freeze lineage before writing either result; immutable source JPEG hashes
        # and checkpoint/baseline hashes are rechecked after inference.
        rechecked = preflight(manifest_path, baseline_path, model_path, confirmed=True)
        if any(prepared[key] != rechecked[key] for key in (
            "manifestSha256", "baselineSha256", "modelSha256")):
            raise ValueError("INPUTS_CHANGED_DURING_TILED_INFERENCE")
        audit = module("vqc_dense_post_infer_contract", "audit-player-detection-errors-offline.py")
        audit.validate_detection_document(predictions, prepared["manifest"])
        with targets[0].open("x", encoding="utf-8") as out:
            json.dump(predictions, out, ensure_ascii=False, indent=2, allow_nan=False)
            out.write("\n")
        with targets[1].open("x", encoding="utf-8") as out:
            json.dump(metrics, out, ensure_ascii=False, indent=2, allow_nan=False)
            out.write("\n")
        print(json.dumps({
            "status": metrics["status"], "output": str(targets[0]),
            "metrics": str(targets[1]),
            "tiles": metrics["tilesEvaluated"],
            "baselineCandidates": metrics["baselineCandidates"],
            "fusedCandidates": metrics["candidateCount"],
            "goldUsedForInference": False, "canUseInTacticalAnalysis": False
        }, indent=2))
        return 0
    except Exception as error:
        print("VQC_DENSE_TILES_PILOT_BLOCKED: " + str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
