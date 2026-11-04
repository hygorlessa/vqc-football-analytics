"""Offline person detector (YOLOX ONNX via OpenCV DNN) for single frames.

PROPOSALS ONLY. Boxes are hypotheses from a generic COCO model: not identities, not roles, not a
formation. This script never writes to Film Tagger, RawObservations, SnapMaster, Firestore, GCS, QC,
Tendency or Game Plan, never uploads, never calls Vertex and never downloads weights: the model file
is supplied by the operator and its SHA-256 is recorded in the output.

Model: YOLOX (Apache-2.0, Megvii-BaseDetection) exported to ONNX; class 0 = person (COCO).
Pre-registered configurations (fixed BEFORE looking at any result, never tuned on evaluation clips):
  full  : whole frame letterboxed to 640x640
  tiles : native-resolution 640x640 windows, stride 480, scale 1.0
  tiles2: same windows after a 2.0x upscale of the frame
Thresholds are fixed: confidence 0.30, NMS IoU 0.45.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

import cv2
import numpy as np

INPUT = 640
STRIDES = (8, 16, 32)
CONF = 0.30
NMS_IOU = 0.45
CONFIGS = {
    "full": {"tile": None, "scale": 1.0},
    "tiles": {"tile": (640, 480), "scale": 1.0},
    "tiles2": {"tile": (640, 480), "scale": 2.0},
}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def letterbox(img: np.ndarray, size: int = INPUT):
    """YOLOX preprocessing: keep aspect ratio, pad with 114, BGR, no normalisation."""
    h, w = img.shape[:2]
    ratio = min(size / h, size / w)
    nh, nw = int(round(h * ratio)), int(round(w * ratio))
    resized = cv2.resize(img, (nw, nh), interpolation=cv2.INTER_LINEAR)
    canvas = np.full((size, size, 3), 114, dtype=np.uint8)
    canvas[:nh, :nw] = resized
    return canvas, ratio


def decode_outputs(raw: np.ndarray, size: int = INPUT) -> np.ndarray:
    """raw: (N, 85) = [x, y, w, h, obj, 80 class scores] before grid decoding."""
    grids, strides = [], []
    for s in STRIDES:
        n = size // s
        xv, yv = np.meshgrid(np.arange(n), np.arange(n))
        grids.append(np.stack((xv, yv), 2).reshape(-1, 2))
        strides.append(np.full((n * n, 1), s))
    grid = np.concatenate(grids, 0)
    stride = np.concatenate(strides, 0)
    if raw.shape[0] != grid.shape[0]:
        raise ValueError(f"unexpected output length {raw.shape[0]} (expected {grid.shape[0]})")
    out = raw.copy()
    out[:, :2] = (out[:, :2] + grid) * stride
    out[:, 2:4] = np.exp(out[:, 2:4]) * stride
    return out


def person_boxes(decoded: np.ndarray, ratio: float, conf: float = CONF, nms_iou: float = NMS_IOU):
    scores = decoded[:, 4] * decoded[:, 5]  # objectness * P(person)
    keep = scores >= conf
    d, s = decoded[keep], scores[keep]
    if len(s) == 0:
        return []
    cx, cy, w, h = d[:, 0], d[:, 1], d[:, 2], d[:, 3]
    x1, y1, x2, y2 = (cx - w / 2) / ratio, (cy - h / 2) / ratio, (cx + w / 2) / ratio, (cy + h / 2) / ratio
    xywh = np.stack([x1, y1, x2 - x1, y2 - y1], 1).tolist()
    idx = cv2.dnn.NMSBoxes(xywh, s.tolist(), conf, nms_iou)
    idx = np.array(idx).reshape(-1)
    return [(float(x1[i]), float(y1[i]), float(x2[i]), float(y2[i]), float(s[i])) for i in idx]


def tile_windows(width: int, height: int, size: int, stride: int):
    xs = list(range(0, max(width - size, 0) + 1, stride))
    ys = list(range(0, max(height - size, 0) + 1, stride))
    if xs[-1] + size < width:
        xs.append(width - size)
    if ys[-1] + size < height:
        ys.append(height - size)
    return [(x, y, min(size, width - x), min(size, height - y)) for y in ys for x in xs]


def _infer(net, img):
    canvas, ratio = letterbox(img)
    blob = canvas.astype(np.float32).transpose(2, 0, 1)[None]
    net.setInput(blob)
    out = net.forward()
    return person_boxes(decode_outputs(out.reshape(-1, out.shape[-1])), ratio)


def detect(net, image: np.ndarray, config: str):
    cfg = CONFIGS[config]
    h, w = image.shape[:2]
    scale = cfg["scale"]
    work = image if scale == 1.0 else cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    boxes = []
    if cfg["tile"] is None:
        boxes = _infer(net, work)
    else:
        size, stride = cfg["tile"]
        for x, y, tw, th in tile_windows(work.shape[1], work.shape[0], size, stride):
            for b in _infer(net, work[y:y + th, x:x + tw]):
                boxes.append((b[0] + x, b[1] + y, b[2] + x, b[3] + y, b[4]))
    if scale != 1.0:
        boxes = [(a / scale, b / scale, c / scale, d / scale, s) for a, b, c, d, s in boxes]
    if cfg["tile"] is not None and boxes:  # merge duplicates across tile overlaps
        xywh = [[a, b, c - a, d - b] for a, b, c, d, _ in boxes]
        idx = np.array(cv2.dnn.NMSBoxes(xywh, [s for *_, s in boxes], CONF, NMS_IOU)).reshape(-1)
        boxes = [boxes[i] for i in idx]
    return [
        {"x1": a / w, "y1": b / h, "x2": c / w, "y2": d / h, "score": s}
        for a, b, c, d, s in boxes
    ]


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--image", required=True, type=Path)
    p.add_argument("--model", required=True, type=Path)
    p.add_argument("--expected-model-sha256", required=True)
    p.add_argument("--config", choices=sorted(CONFIGS), required=True)
    p.add_argument("--out", required=True, type=Path, help="JSON written ONLY here; keep it outside the repository")
    a = p.parse_args(argv)
    digest = sha256_file(a.model)
    if digest.lower() != a.expected_model_sha256.lower():
        print("model SHA-256 mismatch; refusing to run", file=sys.stderr)
        return 2
    image = cv2.imread(str(a.image))
    if image is None:
        print("cannot read image", file=sys.stderr)
        return 2
    net = cv2.dnn.readNetFromONNX(str(a.model))
    boxes = detect(net, image, a.config)
    record = {
        "kind": "OFFLINE_PERSON_DETECTION_PROPOSALS",
        "notice": "Hypotheses from a generic COCO person model; not identities, roles or formations.",
        "model": {"name": "yolox_s.onnx", "sha256": digest, "license": "Apache-2.0"},
        "config": a.config,
        "confidence": CONF,
        "nmsIou": NMS_IOU,
        "imageSha256": sha256_file(a.image),
        "imageSize": {"width": image.shape[1], "height": image.shape[0]},
        "boxes": boxes,
    }
    a.out.write_text(json.dumps(record, indent=1), encoding="utf-8")
    print(f"{len(boxes)} person boxes -> {a.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
