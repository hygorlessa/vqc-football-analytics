"""Offline player PROPOSALS for one frame: person boxes + jersey-colour groups (no identities).

PROPOSALS ONLY. Boxes come from a generic COCO person model (YOLOX-S via offline_person_detector_yolox) and
include referees, coaches and sideline people. The two colour groups are a plain 2-means split of the torso
colour: they say "these look alike", NOT which side is offence or defence and NOT who anyone is. The coach
chooses which group is the offence and reviews every marker. Never persists anything, never uploads, never
downloads weights (the model file is supplied by the operator and its SHA-256 must match).

Fixed, pre-registered choices (not tuned on evaluation clips): detector config "tiles" (recall equal to
"tiles2" on the first development frame, cheaper); torso region = rows 20%..55% and columns 25%..75% of the
box; grass pixels (HSV hue 35..85, saturation > 60) are ignored; at least 20 non-grass pixels are needed,
otherwise the box gets group -1 (unknown); 2-means on CIE Lab with a fixed seed; group 0 is the lighter one.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import offline_person_detector_yolox as det  # noqa: E402

CONFIG = "tiles"
TORSO_ROWS = (0.20, 0.55)
TORSO_COLS = (0.25, 0.75)
MIN_PIXELS = 20
GRASS_HUE = (35, 85)
GRASS_SAT_MIN = 60
NOTICE = ("PROPOSALS ONLY: generic person boxes (they include referees, coaches and sideline people) and a "
          "colour split. Not identities, not offence/defence, not a formation. The coach reviews every marker.")


def torso_lab(image: np.ndarray, box: dict):
    """Mean Lab colour of the non-grass torso pixels of one box, or None if too few pixels."""
    h, w = image.shape[:2]
    x1, y1, x2, y2 = box["x1"] * w, box["y1"] * h, box["x2"] * w, box["y2"] * h
    bw, bh = x2 - x1, y2 - y1
    cx1, cx2 = int(round(x1 + TORSO_COLS[0] * bw)), int(round(x1 + TORSO_COLS[1] * bw))
    cy1, cy2 = int(round(y1 + TORSO_ROWS[0] * bh)), int(round(y1 + TORSO_ROWS[1] * bh))
    crop = image[max(cy1, 0):min(cy2, h), max(cx1, 0):min(cx2, w)]
    if crop.size == 0:
        return None
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    grass = (hsv[:, :, 0] >= GRASS_HUE[0]) & (hsv[:, :, 0] <= GRASS_HUE[1]) & (hsv[:, :, 1] > GRASS_SAT_MIN)
    keep = ~grass
    if int(keep.sum()) < MIN_PIXELS:
        return None
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).astype(np.float32)
    return lab[keep].mean(axis=0)


def group_boxes(image: np.ndarray, boxes: list[dict]):
    """Adds "group" (0 lighter, 1 darker, -1 unknown) to each box and returns (boxes, groups summary)."""
    labs = [torso_lab(image, b) for b in boxes]
    known = [i for i, v in enumerate(labs) if v is not None]
    out = [dict(b, group=-1) for b in boxes]
    if len(known) >= 2:
        data = np.stack([labs[i] for i in known]).astype(np.float32)
        cv2.setRNGSeed(0)
        _, assign, centers = cv2.kmeans(
            data, 2, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 50, 0.1), 5, cv2.KMEANS_PP_CENTERS)
        order = [0, 1] if centers[0][0] >= centers[1][0] else [1, 0]  # 0 = lighter
        remap = {order[0]: 0, order[1]: 1}
        for j, i in enumerate(known):
            out[i]["group"] = remap[int(assign[j][0])]
    elif len(known) == 1:
        out[known[0]]["group"] = 0
    groups = []
    for g, label in ((0, "claro"), (1, "escuro")):
        members = [i for i, b in enumerate(out) if b["group"] == g]
        if not members:
            continue
        mean_lab = np.mean([labs[i] for i in members], axis=0).astype(np.uint8).reshape(1, 1, 3)
        b, gr, r = cv2.cvtColor(mean_lab, cv2.COLOR_LAB2BGR)[0, 0]
        groups.append({"id": g, "label": label, "count": len(members), "meanRgb": [int(r), int(gr), int(b)]})
    return out, groups


def add_feet(boxes: list[dict]):
    return [dict(b, foot={"x": (b["x1"] + b["x2"]) / 2, "y": b["y2"]}) for b in boxes]


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("--image", required=True, type=Path)
    p.add_argument("--model", required=True, type=Path)
    p.add_argument("--expected-model-sha256", required=True)
    p.add_argument("--out", required=True, type=Path)
    a = p.parse_args(argv)
    digest = det.sha256_file(a.model)
    if digest.lower() != a.expected_model_sha256.lower():
        print("model SHA-256 mismatch; refusing to run", file=sys.stderr)
        return 2
    image = cv2.imread(str(a.image))
    if image is None:
        print("cannot read image", file=sys.stderr)
        return 2
    net = cv2.dnn.readNetFromONNX(str(a.model))
    boxes = det.detect(net, image, CONFIG)
    boxes, groups = group_boxes(image, add_feet(boxes))
    record = {
        "kind": "OFFLINE_PLAYER_PROPOSALS",
        "ok": True,
        "notice": NOTICE,
        "model": {"name": a.model.name, "sha256": digest, "license": "Apache-2.0"},
        "config": CONFIG,
        "confidence": det.CONF,
        "imageSize": {"width": image.shape[1], "height": image.shape[0]},
        "boxes": boxes,
        "groups": groups,
    }
    a.out.write_text(json.dumps(record), encoding="utf-8")
    print(f"{len(boxes)} proposals -> {a.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
