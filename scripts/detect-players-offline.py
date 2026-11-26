#!/usr/bin/env python3
"""VQC 7.3.2 Phase 2C: PRIVATE / OFFLINE local player CANDIDATE detector.

Explicitly selectable real inference backends:
  hog       -- built-in pedestrian HOG+SVM baseline, no external weights
  yolox     -- locally supplied, explicitly licensed YOLOX COCO ONNX weights
  rfdetr    -- locally supplied RF-DETR folder (Hugging Face transformers format, safetensors);
               needs torch + transformers in the local venv. EXPERIMENTAL: not confirmed on real film.
No network, model download, cloud, database write, jersey identity or motion approval.
This script is NOT imported by the production Node/Cloud Run server.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import pathlib
import sys

CONTRACT = "VQC-7.3.2-PLAYER-DETECTIONS-01"
MANIFEST = "VQC-7.3.2-DENSE-PRESNAP-01"
MAX_FRAMES = 45
MAX_FRAME_BYTES = 15_000_000
MAX_JSON_BYTES = 500_000
# mode -> (upscale, NMS overlap). Only the two configurations measured in the local lab; 1.0 overlap = no suppression.
RFDETR_MODES = {"full": (1.0, 1.0), "tiles": (2.0, 0.5)}
RFDETR_FILES = ("config.json", "preprocessor_config.json", "model.safetensors")
TILE, STRIDE, RFDETR_BATCH = 640, 480, 8
# Share of a box's area inside another box that marks the pair as one person. Pre-registered in the local lab
# (2026-11-12): repeated pairs measured 0.94-1.00, neighbouring linemen at most 0.81. Do not tune here.
REPEAT_COVER = 0.90


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_manifest(filename: pathlib.Path) -> dict:
    if filename.stat().st_size > MAX_JSON_BYTES:
        raise ValueError("Manifest exceeds size limit.")
    data = json.loads(filename.read_text(encoding="utf-8"))
    return validate_manifest_document(data)


def validate_manifest_document(data: dict) -> dict:
    required = ("snapId", "analysisRunId", "evidenceVersion", "frames",
                "snapMomentSeconds", "version", "frameCount", "purpose")
    if any(k not in data for k in required):
        raise ValueError("Missing required manifest lineage.")
    if data["version"] != MANIFEST or data["purpose"] != "OFFLINE_REVIEW_ONLY":
        raise ValueError("Manifest version/purpose is incompatible.")
    frames = data["frames"]
    if not isinstance(frames, list) or not 3 <= len(frames) <= MAX_FRAMES:
        raise ValueError("Require 3-45 pre-snap frames.")
    if len(frames) != data["frameCount"]:
        raise ValueError("Frame count mismatch.")
    if not isinstance(data["evidenceVersion"], int) or isinstance(data["evidenceVersion"], bool) or data["evidenceVersion"] < 1:
        raise ValueError("Invalid evidenceVersion.")
    if not isinstance(data["snapMomentSeconds"], (int, float)) or not math.isfinite(data["snapMomentSeconds"]):
        raise ValueError("Invalid snap moment.")
    if not all(isinstance(data[k], str) and 0 < len(data[k]) <= 160 for k in ("snapId", "analysisRunId")):
        raise ValueError("Invalid snap/run identifier.")
    previous = -1.0
    for ordinal, item in enumerate(frames):
        if not isinstance(item, dict) or item.get("index") != ordinal or item.get("phase") != "PRE-SNAP":
            raise ValueError("Invalid frame index/phase.")
        time = item.get("timestampSeconds")
        if not isinstance(time, (int, float)) or not math.isfinite(time) or time <= previous or time >= data["snapMomentSeconds"]:
            raise ValueError("Invalid pre-snap chronology.")
        previous = time
        if item.get("timestampSemantics") != "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS":
            raise ValueError("Unknown frame timestamp semantics.")
        if not isinstance(item.get("sha256"), str) or len(item["sha256"]) != 64 or any(c not in "0123456789abcdefABCDEF" for c in item["sha256"]):
            raise ValueError("Invalid frame SHA-256.")
        if item.get("file") != f"pre_{ordinal:03d}.jpg":
            raise ValueError("Unexpected JPEG file name.")
    return data


def verified_jpeg(directory: pathlib.Path, frame: dict) -> bytes:
    filename = (directory / frame["file"]).resolve(strict=True)
    if filename.parent != directory:
        raise ValueError("Frame symlink escapes the manifest directory.")
    if not filename.is_file() or not 50 <= filename.stat().st_size <= MAX_FRAME_BYTES:
        raise ValueError("Unexpected JPEG size.")
    data = filename.read_bytes()
    if sha256(data) != frame["sha256"].lower():
        raise ValueError("JPEG_INTEGRITY_MISMATCH: frame " + str(frame["index"]))
    return data


def clamp_box(x: float, y: float, w: float, h: float, width: int, height: int):
    x0 = max(0.0, min(float(width), float(x)))
    y0 = max(0.0, min(float(height), float(y)))
    x1 = max(0.0, min(float(width), float(x + w)))
    y1 = max(0.0, min(float(height), float(y + h)))
    if x1 - x0 < 2 or y1 - y0 < 2:
        return None
    return {"x": round(x0 / width, 6), "y": round(y0 / height, 6),
            "width": round((x1 - x0) / width, 6),
            "height": round((y1 - y0) / height, 6)}


def detect_hog(cv2, image, hog, min_score: float):
    height, width = image.shape[:2]
    # HOG is a FULL-BODY pedestrian baseline. Overhead football angles are
    # outside its domain. Returned scores are NOT calibrated probabilities.
    rects, weights = hog.detectMultiScale(image, winStride=(8, 8),
                                          padding=(8, 8), scale=1.05,
                                          useMeanshiftGrouping=False)
    results = []
    for rect, weight in zip(rects, weights):
        raw = float(weight)
        score = 1.0 / (1.0 + math.exp(-max(-40, min(40, raw))))
        if score < min_score:
            continue
        box = clamp_box(*map(float, rect), width, height)
        if box:
            results.append((score, box))
    return results


def decode_yolox_head(np, raw, image_width: int, image_height: int,
                      input_size: int, head: str, min_score: float):
    """YOLOX COCO head: (1,N,85) or (N,85), class 0 = person.

    Only YOLOX 8/16/32 stride COCO 80-class outputs supported. An unrecognized
    ONNX output is a HARD ERROR, not silently interpreted as player detections.
    """
    array = np.asarray(raw)
    if array.ndim == 3 and array.shape[0] == 1:
        array = array[0]
    if array.ndim != 2 or array.shape[1] != 85:
        raise ValueError("Unsupported YOLOX head: expected Nx85 COCO output.")
    grids = []
    strides = []
    for stride in (8, 16, 32):
        side = input_size // stride
        for row in range(side):
            for col in range(side):
                grids.append((col, row))
                strides.append(stride)
    if array.shape[0] != len(grids):
        raise ValueError("Unsupported YOLOX N: only 8/16/32 stride non-P6 exports.")
    if not np.all(np.isfinite(array)):
        raise ValueError("Non-finite YOLOX output.")
    scale = min(input_size / image_height, input_size / image_width)
    results = []
    for i in range(array.shape[0]):
        row = array[i]
        score = float(row[4] * row[5])
        if not 0 <= float(row[4]) <= 1 or not 0 <= float(row[5]) <= 1:
            raise ValueError("YOLOX objectness and person probability must be in [0,1].")
        if not 0 <= score <= 1 or score < min_score:
            continue
        cx, cy, bw, bh = map(float, row[:4])
        if head == "raw":
            cx, cy = (cx + grids[i][0]) * strides[i], (cy + grids[i][1]) * strides[i]
            bw, bh = math.exp(min(16, bw)) * strides[i], math.exp(min(16, bh)) * strides[i]
        if not all(math.isfinite(v) for v in (cx, cy, bw, bh)):
            continue
        box = clamp_box((cx - bw / 2) / scale, (cy - bh / 2) / scale,
                        bw / scale, bh / scale, image_width, image_height)
        if box:
            results.append((score, box))
    return results


def detect_yolox(cv2, np, image, net, input_size: int, head: str, min_score: float):
    height, width = image.shape[:2]
    scale = min(input_size / height, input_size / width)
    new_w, new_h = int(width * scale), int(height * scale)
    resized = cv2.resize(image, (new_w, new_h))
    canvas = np.full((input_size, input_size, 3), 114, dtype=np.uint8)
    canvas[:new_h, :new_w] = resized
    blob = cv2.dnn.blobFromImage(canvas, scalefactor=1.0, size=(input_size, input_size),
                                 mean=(0, 0, 0), swapRB=False, crop=False)
    net.setInput(blob)
    output = net.forward()
    return decode_yolox_head(np, output, width, height, input_size, head, min_score)


def tile_origins(width: int, height: int, tile: int = TILE, stride: int = STRIDE):
    """Top-left corners of overlapping tiles that cover the whole image, last tile flush with the edge."""
    xs = sorted(set(range(0, max(width - tile, 0) + 1, stride)) | {max(width - tile, 0)})
    ys = sorted(set(range(0, max(height - tile, 0) + 1, stride)) | {max(height - tile, 0)})
    return [(x, y) for y in ys for x in xs]


def validate_rfdetr_folder(model_path: pathlib.Path) -> pathlib.Path:
    """Fail closed BEFORE importing torch: only a local RF-DETR folder with safetensors weights is accepted."""
    model = model_path.resolve(strict=True)
    if not model.is_dir() or any(not (model / name).is_file() for name in RFDETR_FILES):
        raise ValueError("RF-DETR model folder must contain " + ", ".join(RFDETR_FILES) + ".")
    if (model / "config.json").stat().st_size > MAX_JSON_BYTES:
        raise ValueError("RF-DETR config.json exceeds size limit.")
    if json.loads((model / "config.json").read_text(encoding="utf-8")).get("model_type") != "rf_detr":
        raise ValueError("Unsupported model folder: config.json model_type must be rf_detr.")
    if not 500_000 <= (model / "model.safetensors").stat().st_size <= 500_000_000:
        raise ValueError("RF-DETR weights size invalid.")
    return model


def load_rfdetr(model: pathlib.Path):
    os.environ["HF_HUB_OFFLINE"] = "1"  # the hub client must never be reached, even by accident
    try:
        import torch
        import transformers
        from transformers import AutoImageProcessor, AutoModelForObjectDetection
    except ImportError as error:
        raise RuntimeError("Install torch and transformers in a separate local venv for --backend rfdetr.") from error
    device = "cuda" if torch.cuda.is_available() else "cpu"
    processor = AutoImageProcessor.from_pretrained(str(model), local_files_only=True)
    net = AutoModelForObjectDetection.from_pretrained(
        str(model), local_files_only=True, use_safetensors=True).to(device).eval()
    person = [index for index, name in net.config.id2label.items() if name == "person"]
    if len(person) != 1:
        raise ValueError("RF-DETR label map must contain exactly one person class.")
    return (torch, processor, net, int(person[0]), device), transformers.__version__


def detect_rfdetr(cv2, runtime, image, mode: str, min_score: float):
    torch, processor, net, person, device = runtime
    upscale = RFDETR_MODES[mode][0]
    height, width = image.shape[:2]
    big = image if upscale == 1.0 else cv2.resize(
        image, (round(width * upscale), round(height * upscale)), interpolation=cv2.INTER_CUBIC)
    origins = [(0, 0)] if mode == "full" else tile_origins(big.shape[1], big.shape[0])
    crops = [big if mode == "full" else big[y:y + TILE, x:x + TILE] for x, y in origins]
    results = []
    for start in range(0, len(crops), RFDETR_BATCH):
        chunk = [cv2.cvtColor(crop, cv2.COLOR_BGR2RGB) for crop in crops[start:start + RFDETR_BATCH]]
        with torch.no_grad():
            output = net(**processor(images=chunk, return_tensors="pt").to(device))
        found = processor.post_process_object_detection(
            output, threshold=min_score, target_sizes=[crop.shape[:2] for crop in chunk])
        for (ox, oy), item in zip(origins[start:start + RFDETR_BATCH], found):
            for (x1, y1, x2, y2), score, label in zip(
                    item["boxes"].tolist(), item["scores"].tolist(), item["labels"].tolist()):
                if not all(math.isfinite(v) for v in (x1, y1, x2, y2, score)) or not 0 <= score <= 1:
                    raise ValueError("Non-finite or out-of-range RF-DETR output.")
                if label != person:
                    continue
                box = clamp_box((x1 + ox) / upscale, (y1 + oy) / upscale,
                                (x2 - x1) / upscale, (y2 - y1) / upscale, width, height)
                if box:
                    results.append((score, box))
    return results


def nms(cv2, pairs, width: int, height: int, overlap: float = 0.45):
    boxes, scores = [], []
    for score, b in pairs:
        x = int(round(b["x"] * width))
        y = int(round(b["y"] * height))
        w = int(round(b["width"] * width))
        h = int(round(b["height"] * height))
        boxes.append([x, y, w, h])
        scores.append(float(score))
    if not boxes:
        return []
    indices = cv2.dnn.NMSBoxes(boxes, scores, score_threshold=0.0,
                               nms_threshold=overlap)
    result = []
    for idx in indices.flatten().tolist() if len(indices) else []:
        result.append((scores[idx], pairs[idx][1]))
    return sorted(result, key=lambda item: (-item[0], item[1]["x"], item[1]["y"]))[:80]


def drop_repeated(chosen: list) -> list:
    """Drops the lower-score box of a pair when one box lies >= REPEAT_COVER inside the other.

    `chosen` is nms() output: (score, box) sorted best first. A box that contains TWO or more boxes is left
    alone with its contents: that is a group box, and removing either side there was not supported by evidence.
    """
    def cover(a, b):
        ix = max(0.0, min(a["x"] + a["width"], b["x"] + b["width"]) - max(a["x"], b["x"]))
        iy = max(0.0, min(a["y"] + a["height"], b["y"] + b["height"]) - max(a["y"], b["y"]))
        return ix * iy / (a["width"] * a["height"])
    boxes, dropped = [box for _, box in chosen], set()
    for outer in range(len(boxes)):
        inner = [i for i in range(len(boxes)) if i != outer and cover(boxes[i], boxes[outer]) >= REPEAT_COVER]
        if len(inner) == 1:
            keep, drop = sorted((inner[0], outer))  # lower index = higher score
            if keep not in dropped:
                dropped.add(drop)
    return [item for i, item in enumerate(chosen) if i not in dropped]


def infer(manifest_path: pathlib.Path, backend: str, model_path: pathlib.Path | None,
          min_score: float, input_size: int, head: str, rfdetr_mode: str = "full",
          drop_repeated_boxes: bool = False) -> dict:
    # No imports of cv2/numpy in module scope: schema tests work in base Python.
    try:
        import cv2
        import numpy as np
    except ImportError as error:
        raise RuntimeError("Install opencv-python-headless and numpy in a separate local venv.") from error
    cv2.setNumThreads(1)
    manifest_path = manifest_path.resolve(strict=True)
    directory = manifest_path.parent
    manifest = read_manifest(manifest_path)
    overlap = 0.45
    if backend == "rfdetr":
        if not model_path:
            raise ValueError("Explicit --model folder is mandatory for RF-DETR.")
        model = validate_rfdetr_folder(model_path)
        runtime, library_version = load_rfdetr(model)
        overlap = RFDETR_MODES[rfdetr_mode][1]
        detector_id = "RFDETR_HF_LOCAL_CANDIDATE"
        detector_version = ("transformers-" + library_version + "-safetensors-"
                            + sha256((model / "model.safetensors").read_bytes()) + "-" + rfdetr_mode
                            + ("-droprepeated90" if drop_repeated_boxes else ""))  # lineage: the output differs
    elif backend == "yolox":
        if not model_path:
            raise ValueError("Explicit --model path is mandatory for YOLOX.")
        model = model_path.resolve(strict=True)
        if not model.is_file() or not 500_000 <= model.stat().st_size <= 500_000_000 or model.suffix.lower() != ".onnx":
            raise ValueError("ONNX model path/size invalid.")
        net = cv2.dnn.readNetFromONNX(str(model))
        model_hash = sha256(model.read_bytes())
        detector_id = "YOLOX_ONNX_LOCAL_CANDIDATE"
        detector_version = "opencv-" + cv2.__version__ + "-onnx-" + model_hash + "-" + head
    else:
        hog = cv2.HOGDescriptor()
        hog.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
        detector_id = "OPENCV_HOG_PEDESTRIAN_BASELINE"
        detector_version = "opencv-" + cv2.__version__ + "-builtin-hog"
    frames = []
    for frame in manifest["frames"]:
        data = verified_jpeg(directory, frame)
        image = cv2.imdecode(np.frombuffer(data, dtype=np.uint8), cv2.IMREAD_COLOR)
        if image is None or image.ndim != 3:
            raise ValueError("Could not decode JPEG index " + str(frame["index"]))
        if max(image.shape[:2]) > 4096 or image.shape[0] * image.shape[1] > 8_000_000:
            raise ValueError("Frame resolution exceeds CPU processing bound.")
        if backend == "hog":
            raw = detect_hog(cv2, image, hog, min_score)
        elif backend == "rfdetr":
            raw = detect_rfdetr(cv2, runtime, image, rfdetr_mode, min_score)
        else:
            raw = detect_yolox(cv2, np, image, net, input_size, head, min_score)
        chosen = nms(cv2, raw, image.shape[1], image.shape[0], overlap)
        if drop_repeated_boxes:
            chosen = drop_repeated(chosen)
        frames.append({"frameIndex": frame["index"],
                       "frameSha256": frame["sha256"],
                       "timestampSeconds": frame["timestampSeconds"],
                       "candidates": [{
                           "detectionId": f"frame-{frame['index']:03d}-det-{i:03d}",
                           "className": "PERSON_CANDIDATE",
                           "box": box, "modelScore": round(float(score), 6)
                       } for i, (score, box) in enumerate(chosen)]})
    return {"version": CONTRACT, "source": "EXTERNAL_OFFLINE_DETECTOR",
            "snapId": manifest["snapId"], "evidenceVersion": manifest["evidenceVersion"],
            "analysisRunId": manifest["analysisRunId"],
            "detectorId": detector_id, "detectorVersion": detector_version,
            "frames": frames}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--out", required=True, help="New JSON file only; must not exist")
    parser.add_argument("--backend", choices=["hog", "yolox", "rfdetr"], default="hog")
    parser.add_argument("--model", help="Local YOLOX COCO ONNX file, or local RF-DETR folder; no download")
    parser.add_argument("--rfdetr-mode", choices=sorted(RFDETR_MODES), default="full",
                        help="full: whole frame; tiles: 2x upscale + 640 px tiles, FAR footage only "
                             "(on close footage it duplicates boxes and overflows the 80-box cap)")
    parser.add_argument("--drop-repeated", action="store_true",
                        help="rfdetr only, off by default: drop the lower-score box of a pair when one lies >= 90%% "
                             "inside the other (same person boxed twice). Does not fix a box covering two players")
    parser.add_argument("--yolox-head", choices=["raw", "decoded"], default="raw")
    parser.add_argument("--input-size", type=int, choices=[320, 416, 640], default=640)
    parser.add_argument("--min-score", type=float, default=0.5)
    args = parser.parse_args()
    if not math.isfinite(args.min_score) or not 0 < args.min_score < 1:
        parser.error("min-score must be strictly between 0 and 1")
    if args.backend == "hog" and args.model:
        parser.error("--model is only accepted with --backend yolox or rfdetr")
    if args.drop_repeated and args.backend != "rfdetr":
        parser.error("--drop-repeated was only measured with --backend rfdetr")
    if args.backend != "hog" and not args.model:
        parser.error(f"--backend {args.backend} requires an explicitly supplied --model")
    try:
        output = pathlib.Path(args.out).resolve(strict=False)
        if output.exists() or not output.parent.is_dir():
            raise ValueError("Output JSON must be a NEW file in an existing local folder.")
        result = infer(pathlib.Path(args.manifest), args.backend,
                       pathlib.Path(args.model) if args.model else None,
                       args.min_score, args.input_size, args.yolox_head, args.rfdetr_mode, args.drop_repeated)
        # Exclusive create prevents overwriting and stale evidence replacement.
        with output.open("x", encoding="utf-8") as dest:
            json.dump(result, dest, indent=2, allow_nan=False)
            dest.write("\n")
        print(f"OFFLINE DETECTIONS: {len(result['frames'])} frames, "
              f"{sum(len(f['candidates']) for f in result['frames'])} candidate boxes; "
              "IDENTITY=UNVERIFIED, MOTION=UNKNOWN", file=sys.stderr)
        capped = sum(len(f["candidates"]) == 80 for f in result["frames"])
        if capped:  # the contract allows 80 boxes per frame; nms() keeps the 80 best scores
            print(f"WARNING: {capped} frame(s) hit the 80-box cap; lower-score boxes were DROPPED. "
                  "Raise --min-score or use a coarser mode.", file=sys.stderr)
    except Exception as error:
        parser.exit(1, "OFFLINE DETECTOR FAILED: " + str(error) + "\n")


if __name__ == "__main__":
    main()
