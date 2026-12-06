#!/usr/bin/env python3
"""VQC 7.4.2 native RF-DETR Small .pth -> private DEVELOPMENT detections.

No model weights, films, GOLD, network APIs, uploads or cloud operations.
The .pth checkpoint is a PyTorch file: only load a source you explicitly trust.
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
import os
from pathlib import Path
import socket
import sys

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = "VQC-7.3.2-PLAYER-DETECTIONS-01"
EXPECTED_RFDETR_VERSION = "1.10.1"
PRE_REGISTERED_SCORE = 0.35


def digest_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def private_path(path: Path, *, exists=True) -> Path:
    target = path.resolve(strict=exists)
    if target == ROOT or ROOT in target.parents:
        raise ValueError("PRIVATE_EVIDENCE_INSIDE_GIT")
    if any("holdout" in part.lower() for part in target.parts):
        raise ValueError("HOLDOUT_REFUSED")
    return target


def vqc_detector():
    spec = importlib.util.spec_from_file_location(
        "vqc_native_detector_validator", ROOT / "scripts" / "detect-players-offline.py")
    if spec is None or spec.loader is None:
        raise RuntimeError("VQC_DETECTOR_VALIDATOR_NOT_FOUND")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def preflight(manifest_path: Path, checkpoint_path: Path, confirmed: bool) -> dict:
    if not confirmed:
        raise ValueError("DEVELOPMENT_CONFIRMATION_REQUIRED")
    manifest_path, checkpoint_path = private_path(manifest_path), private_path(checkpoint_path)
    if (not checkpoint_path.is_file() or checkpoint_path.suffix.lower() != ".pth"
            or not 500_000 <= checkpoint_path.stat().st_size <= 500_000_000):
        raise ValueError("CHECKPOINT_MUST_BE_LOCAL_PTH_UNDER_500MB")
    if manifest_path.stat().st_size > 500_000:
        raise ValueError("OVERSIZED_MANIFEST")
    raw = manifest_path.read_bytes()
    manifest = json.loads(raw)
    validator = vqc_detector()
    validator.validate_manifest_document(manifest)
    if manifest.get("datasetSplit", "DEVELOPMENT") != "DEVELOPMENT":
        raise ValueError("NON_DEVELOPMENT_SPLIT")
    if manifest.get("automaticMotionApproval", False) is not False:
        raise ValueError("AUTOMATIC_MOTION_APPROVAL_FORBIDDEN")
    for frame in manifest["frames"]:
        validator.verified_jpeg(manifest_path.parent, frame)
    return {
        "manifest": manifest, "manifestSha256": hashlib.sha256(raw).hexdigest(),
        "modelSha256": digest_file(checkpoint_path), "frameCount": len(manifest["frames"])
    }


def get_class_names() -> dict[int, str]:
    """Use installed package metadata, never assume person class is index 0 or 1."""
    for module_name in ("rfdetr.util.coco_classes", "rfdetr.assets.coco_classes"):
        try:
            values = getattr(importlib.import_module(module_name), "COCO_CLASSES")
        except (ImportError, AttributeError):
            continue
        if isinstance(values, dict):
            names = {int(k): str(v).lower().strip() for k, v in values.items()}
            if sum(name == "person" for name in names.values()) == 1:
                return names
    raise ValueError("RFDETR_COCO_CLASS_MAP_NOT_VERIFIED")


def candidates_from_result(result, width: int, height: int, names: dict[int, str], validator,
                           frame_index: int = 0) -> list:
    if width <= 0 or height <= 0 or result.class_id is None or result.confidence is None:
        raise ValueError("RFDETR_RESPONSE_INCOMPLETE")
    if not (len(result.xyxy) == len(result.class_id) == len(result.confidence)):
        raise ValueError("RFDETR_RESULT_SHAPE_MISMATCH")
    data = getattr(result, "data", None) or {}
    labels = data.get("class_name") if hasattr(data, "get") else None
    if labels is not None and len(labels) != len(result.xyxy):
        raise ValueError("RFDETR_CLASS_NAME_LENGTH_MISMATCH")
    people = []
    for i, (xyxy, class_id, confidence) in enumerate(
            zip(result.xyxy, result.class_id, result.confidence)):
        label = names.get(int(class_id))
        if label is None:
            raise ValueError("UNKNOWN_COCO_CLASS")
        if labels is not None and str(labels[i]).lower().strip() != label:
            raise ValueError("RFDETR_CLASS_NAME_CONFLICT")
        score = float(confidence)
        if not math.isfinite(score) or not 0 <= score <= 1:
            raise ValueError("RFDETR_INVALID_CONFIDENCE")
        if label != "person":
            continue
        box = [float(n) for n in xyxy]
        if len(box) != 4 or not all(math.isfinite(n) for n in box):
            raise ValueError("RFDETR_INVALID_BOX")
        x1, y1, x2, y2 = box
        if x2 <= x1 or y2 <= y1:
            raise ValueError("RFDETR_DEGENERATE_BOX")
        normalized = validator.clamp_box(x1, y1, x2 - x1, y2 - y1, width, height)
        if normalized is not None:
            people.append((score, normalized))
    if len(people) > 80:
        raise ValueError("MORE_THAN_80_PERSON_CANDIDATES_NO_SILENT_TRUNCATION")
    people.sort(key=lambda item: (-item[0], item[1]["x"], item[1]["y"]))
    return [{
        "detectionId": f"frame-{frame_index:03d}-det-{n:03d}",
        "className": "PERSON_CANDIDATE", "box": box,
        "modelScore": round(score, 6),
    } for n, (score, box) in enumerate(people)]


def block_outbound_network():
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["WANDB_MODE"] = "disabled"
    def reject(*args, **kwargs):
        raise RuntimeError("NETWORK_DISABLED_BY_VQC_EXPERIMENT")
    socket.socket.connect = reject
    socket.socket.connect_ex = reject
    socket.create_connection = reject


def infer(prepared: dict, manifest_path: Path, checkpoint_path: Path) -> dict:
    block_outbound_network()
    from rfdetr import RFDETRSmall
    from PIL import Image
    version = importlib.metadata.version("rfdetr")
    if version != EXPECTED_RFDETR_VERSION:
        raise ValueError("EXPECTED_RFDETR_" + EXPECTED_RFDETR_VERSION + "_GOT_" + version)
    names = get_class_names()
    model = RFDETRSmall(pretrain_weights=str(checkpoint_path))
    validator = vqc_detector()
    frames = []
    for frame in prepared["manifest"]["frames"]:
        raw = validator.verified_jpeg(manifest_path.parent, frame)
        image = Image.open(io.BytesIO(raw)).convert("RGB")
        width, height = image.size
        if width * height > 8_000_000 or max(width, height) > 4096:
            raise ValueError("FRAME_RESOLUTION_OUT_OF_BOUNDS")
        detections = model.predict(image, threshold=PRE_REGISTERED_SCORE)
        frames.append({
            "frameIndex": frame["index"], "frameSha256": frame["sha256"],
            "timestampSeconds": frame["timestampSeconds"],
            "candidates": candidates_from_result(
                detections, width, height, names, validator, frame["index"]),
        })
    manifest = prepared["manifest"]
    return {
        "version": CONTRACT, "source": "EXTERNAL_OFFLINE_DETECTOR",
        "snapId": manifest["snapId"], "evidenceVersion": manifest["evidenceVersion"],
        "analysisRunId": manifest["analysisRunId"],
        "detectorId": "RFDETR_SMALL_NATIVE_PTH_LOCAL",
        "detectorVersion": "rfdetr-" + version + "-pth-" + prepared["modelSha256"][:40],
        "frames": frames
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--model", required=True)
    parser.add_argument("--out")
    parser.add_argument("--expected-model-sha256")
    parser.add_argument("--preflight-only", action="store_true")
    parser.add_argument("--development-confirmed", action="store_true")
    parser.add_argument("--trusted-checkpoint-confirmed", action="store_true")
    args = parser.parse_args()
    try:
        manifest_path, checkpoint_path = private_path(Path(args.manifest)), private_path(Path(args.model))
        prepared = preflight(manifest_path, checkpoint_path, args.development_confirmed)
        if args.expected_model_sha256 and args.expected_model_sha256.lower() != prepared["modelSha256"]:
            raise ValueError("CHECKPOINT_HASH_CHANGED")
        if args.preflight_only:
            print(json.dumps({
                "status": "MODEL_PREFLIGHT_READY_NOT_CERTIFIED",
                "modelSha256": prepared["modelSha256"],
                "manifestSha256": prepared["manifestSha256"],
                "frames": prepared["frameCount"], "inferenceRun": False
            }, indent=2))
            return 0
        if not args.trusted_checkpoint_confirmed:
            raise ValueError("TRUSTED_CHECKPOINT_CONFIRMATION_REQUIRED")
        if (not args.expected_model_sha256 or
                len(args.expected_model_sha256) != 64):
            raise ValueError("EXPECTED_CHECKPOINT_SHA256_REQUIRED")
        if not args.out:
            raise ValueError("OUTPUT_PATH_REQUIRED")
        target = private_path(Path(args.out), exists=False)
        if target.exists() or target.suffix.lower() != ".json" or not target.parent.is_dir():
            raise ValueError("OUTPUT_MUST_BE_NEW_PRIVATE_JSON")
        result = infer(prepared, manifest_path, checkpoint_path)
        rechecked = preflight(manifest_path, checkpoint_path, args.development_confirmed)
        if (prepared["manifestSha256"] != rechecked["manifestSha256"] or
                prepared["modelSha256"] != rechecked["modelSha256"]):
            raise ValueError("INPUT_CHANGED_DURING_INFERENCE")
        with target.open("x", encoding="utf-8") as handle:
            json.dump(result, handle, indent=2, ensure_ascii=False, allow_nan=False)
            handle.write("\n")
        print(json.dumps({
            "status": "RFDETR_NATIVE_DEVELOPMENT_DETECTIONS_NOT_CERTIFIED",
            "output": str(target), "frames": len(result["frames"]),
            "candidates": sum(len(f["candidates"]) for f in result["frames"]),
            "canUseInTacticalAnalysis": False
        }, indent=2))
        return 0
    except Exception as error:
        print("VQC NATIVE RFDETR BLOCKED: " + str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
