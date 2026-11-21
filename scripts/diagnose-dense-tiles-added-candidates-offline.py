#!/usr/bin/env python3
"""VQC 7.4.5 — offline attribution of new dense-tile candidate matches and misses.

Only a descriptive post-hoc DEVELOPMENT diagnostic. Does not filter predictions,
select a threshold, train a model, alter GOLD or open any holdout. Reuses the
strict paired benchmark/coach review provenance validation before computation.
No JPEGs included in JSON output.
"""
from __future__ import annotations

import argparse
from collections import Counter
import importlib.util
import json
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = "VQC-7.4.5-ADDED-CANDIDATE-ERROR-ATTRIBUTION-01"


def load_local(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    if not spec or not spec.loader:
        raise RuntimeError("LOCAL_DIAGNOSTIC_HELPER_MISSING")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def normalized_center(box: dict) -> tuple[float, float]:
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def center_distance(box: dict, other: dict) -> float:
    x, y = normalized_center(box)
    a, b = normalized_center(other)
    return math.hypot(x - a, y - b) / math.sqrt(2)


def geometric_bucket(gold_iou: float, baseline_iou: float) -> str:
    """Descriptive, pre-registered buckets; NOT validated role/identity classes."""
    if gold_iou >= 0.5:
        return "OVERLAPS_GOLD_BUT_MATCHED_ELSEWHERE"
    if baseline_iou >= 0.3:
        return "NEAR_EXISTING_BASELINE_BOX"
    if gold_iou >= 0.1:
        return "NEAR_GOLD_BELOW_MATCH_THRESHOLD"
    return "LOW_OVERLAP_WITH_ALL_GOLD_BOXES"


def score_band(score: float) -> str:
    if score < 0.4:
        return "0.35_to_lt_0.40"
    if score < 0.5:
        return "0.40_to_lt_0.50"
    if score < 0.65:
        return "0.50_to_lt_0.65"
    return "0.65_to_1.00"


def describe_frame(gold_boxes: list[dict], baseline: list[dict],
                   fused: list[dict], match_boxes, iou, frame_index: int) -> dict:
    """Return exact source-aware TP/FP numbers and features for NEW FP.

    A detection is a TP only if selected by the benchmark's global matching.
    A large IoU with GOLD alone does not guarantee it wins that matching.
    """
    baseline_ids = {p["detectionId"] for p in baseline}
    if len(baseline_ids) != len(baseline):
        raise ValueError("DUPLICATE_BASELINE_ID")
    by_id = {p["detectionId"]: p for p in fused}
    if len(by_id) != len(fused):
        raise ValueError("DUPLICATE_FUSED_ID")
    if any(by_id.get(p["detectionId"]) != p for p in baseline):
        raise ValueError("BASELINE_NOT_PRESERVED")
    matches = match_boxes([b["box"] for b in gold_boxes],
                          [p["box"] for p in fused])
    matched_indices = {candidate_index for _, candidate_index, _ in matches}
    if len(matched_indices) != len(matches):
        raise ValueError("INVALID_MATCHING_DUPLICATED_PREDICTION")
    matched_gold = {gold_index for gold_index, _, _ in matches}
    new = [p for p in fused if p["detectionId"] not in baseline_ids]
    new_matched_ids = {fused[index]["detectionId"] for index in matched_indices
                       if fused[index]["detectionId"] not in baseline_ids}
    buckets, scores, grid = Counter(), Counter(), Counter()
    unmatched_rows = []
    for p in new:
        if p["detectionId"] in new_matched_ids:
            continue
        box = p["box"]
        gold_overlap = max((iou(box, b["box"]) for b in gold_boxes), default=0.0)
        baseline_overlap = max((iou(box, b["box"]) for b in baseline), default=0.0)
        nearest_gold = min((center_distance(box, b["box"]) for b in gold_boxes),
                           default=None)
        bucket = geometric_bucket(gold_overlap, baseline_overlap)
        x, y = normalized_center(box)
        zone = f"row{min(2,int(y*3))}_col{min(2,int(x*3))}"
        buckets[bucket] += 1
        scores[score_band(p["modelScore"])] += 1
        grid[zone] += 1
        unmatched_rows.append({
            "frameIndex": frame_index,
            "detectionId": p["detectionId"],
            "modelScore": p["modelScore"],
            "geometryCategory": bucket,
            "maxIoUWithGold": round(gold_overlap, 6),
            "maxIoUWithBaseline": round(baseline_overlap, 6),
            "nearestGoldCenterDistance": round(nearest_gold, 6)
                                         if nearest_gold is not None else None,
            "centerNormalized": {"x": round(x, 6), "y": round(y, 6)},
            "gridCell": zone
        })
    unmatched_rows.sort(key=lambda item: (item["geometryCategory"],
                                          -item["modelScore"], item["detectionId"]))
    return {
        "frameIndex": frame_index,
        "baselineCount": len(baseline),
        "addedCount": len(new),
        "fusedCount": len(fused),
        "matchedBaseline": sum(1 for j in matched_indices
                               if fused[j]["detectionId"] in baseline_ids),
        "matchedNewTiles": len(new_matched_ids),
        "unmatchedNewTiles": len(unmatched_rows),
        "unmatchedBaseline": sum(1 for j,p in enumerate(fused)
                                if j not in matched_indices
                                and p["detectionId"] in baseline_ids),
        "matchedGold": len(matched_gold),
        "geometryBuckets": dict(sorted(buckets.items())),
        "modelScoreBands": dict(sorted(scores.items())),
        "imageGrid3x3": dict(sorted(grid.items())),
        "addedUnmatchedDetections": unmatched_rows
    }


def diagnose(paths: list[Path]) -> dict:
    if len(paths) != 8:
        raise ValueError("EXACTLY_EIGHT_INPUTS_REQUIRED")
    comparison = load_local("vqc_added_candidate_comparison",
                            "compare-rfdetr-dense-tiles-development-offline.py")
    audit = load_local("vqc_added_candidate_audit", "audit-player-detection-errors-offline.py")
    validator = load_local("vqc_added_candidate_private_path",
                           "experiment-rfdetr-native-pth-development-offline.py")
    checked = [validator.private_path(p) for p in paths]
    # This validates manifest, physical JPEG SHA-256, independent manual GOLD,
    # baseline preservation, paired benchmarks, coach review, tile sidecar.
    paired = comparison.compare(*checked)
    gold, _ = audit.bounded_json(checked[1])
    baseline, _ = audit.bounded_json(checked[2])
    tiled, _ = audit.bounded_json(checked[3])
    gold_frames = {f["frameIndex"]:f for f in gold["frames"]}
    baseline_frames = {f["frameIndex"]:f for f in baseline["frames"]}
    tiled_frames = {f["frameIndex"]:f for f in tiled["frames"]}
    rows = [
        describe_frame(gold_frames[i]["boxes"], baseline_frames[i]["candidates"],
                       tiled_frames[i]["candidates"], audit.match_boxes,
                       audit.iou, i)
        for i in sorted(gold_frames)
    ]
    all_unmatched = [item for row in rows for item in row["addedUnmatchedDetections"]]
    total_new = sum(row["addedCount"] for row in rows)
    total_new_matched = sum(row["matchedNewTiles"] for row in rows)
    total_new_unmatched = len(all_unmatched)
    total_baseline_unmatched = sum(row["unmatchedBaseline"] for row in rows)
    if total_new_matched + total_new_unmatched != total_new:
        raise ValueError("TILED_MATCHES_DO_NOT_PARTITION_CANDIDATES")
    if total_new_unmatched + total_baseline_unmatched != paired["metrics"]["tiled"]["fp"]:
        raise ValueError("TILED_FP_SUM_DOES_NOT_MATCH_VERIFIED_BENCHMARK")
    if sum(row["matchedGold"] for row in rows) != paired["metrics"]["tiled"]["tp"]:
        raise ValueError("TILED_TP_SUM_DOES_NOT_MATCH_VERIFIED_BENCHMARK")
    buckets = Counter(item["geometryCategory"] for item in all_unmatched)
    scores = Counter(score_band(item["modelScore"]) for item in all_unmatched)
    grid = Counter(item["gridCell"] for item in all_unmatched)
    return {
        "contract": CONTRACT,
        "status": "READ_ONLY_DEVELOPMENT_DIAGNOSTIC_NOT_CERTIFIED",
        "sourceHashes": paired["sourceHashes"],
        "baselineFalsePositives": paired["metrics"]["baseline"]["fp"],
        "baselineFalseNegatives": paired["metrics"]["baseline"]["fn"],
        "recoveredBaselineFN": paired["recoveredBaselineFN"],
        "tiledFalsePositives": paired["metrics"]["tiled"]["fp"],
        "newCandidates": total_new,
        "matchedNewCandidates": total_new_matched,
        "unmatchedNewCandidates": total_new_unmatched,
        "unmatchedBaselineCandidatesAfterFusion": total_baseline_unmatched,
        "geometricBucketsNewUnmatched": dict(sorted(buckets.items())),
        "scoreBandsNewUnmatched": dict(sorted(scores.items())),
        "imageGrid3x3NewUnmatched": dict(sorted(grid.items())),
        "perFrame": rows,
        "caveats": [
            "Geometric categories are descriptive. Low GOLD overlap does not prove sideline location or non-player status.",
            "An unmatched tile candidate can be a duplicate or a mislocalized player, not necessarily a new false person.",
            "Do not fit thresholds/ROI on this clip; validate independent DEVELOPMENT clips before selecting policy.",
            "No model weights, videos or JPEGs are included. No tactical or production promotion."
        ],
        "canFilterCandidatesAutomatically": False,
        "canUseInTacticalAnalysis": False
    }


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    names = ("manifest","gold","baseline","tiled","baseline-report",
             "tiled-report","review","tile-metrics")
    for name in names:
        p.add_argument("--"+name, required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--development-confirmed", action="store_true")
    args = p.parse_args()
    try:
        if not args.development_confirmed:
            raise ValueError("DEVELOPMENT_CONFIRMATION_REQUIRED")
        validator = load_local("vqc_added_candidate_input_policy",
                               "experiment-rfdetr-native-pth-development-offline.py")
        inputs = [validator.private_path(Path(getattr(args, name.replace("-","_"))))
                  for name in names]
        output = validator.private_path(Path(args.out), exists=False)
        if (output in inputs or output.suffix.lower() != ".json"
                or output.exists() or not output.parent.is_dir()):
            raise ValueError("NEW_PRIVATE_OUTPUT_JSON_REQUIRED")
        if len(set(inputs + [output])) != len(inputs)+1:
            raise ValueError("INPUT_AND_OUTPUT_PATHS_MUST_BE_DISTINCT")
        result = diagnose(inputs)
        with output.open("x",encoding="utf-8") as file:
            json.dump(result,file,ensure_ascii=False,indent=2,allow_nan=False)
            file.write("\n")
        print(json.dumps({
            "status": result["status"],
            "output": str(output),
            "newCandidates": result["newCandidates"],
            "matchedNew": result["matchedNewCandidates"],
            "unmatchedNew": result["unmatchedNewCandidates"],
            "geometry": result["geometricBucketsNewUnmatched"],
            "scoreBands": result["scoreBandsNewUnmatched"],
            "canFilterCandidatesAutomatically":False
        },indent=2))
        return 0
    except Exception as error:
        print("VQC_ADDED_CANDIDATE_DIAGNOSTIC_BLOCKED: " + str(error),file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
