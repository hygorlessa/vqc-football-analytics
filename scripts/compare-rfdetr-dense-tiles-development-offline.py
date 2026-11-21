#!/usr/bin/env python3
"""VQC 7.4.5: paired DEVELOPMENT dense-tile evaluation, AFTER blind inference.

Reads same coach GOLD, pre-existing baseline and fused detections, their
separately computed visual benchmarks and the 7.4.4 human error review.
Reports recovered missed players by human-stated cause; never trains, tunes
thresholds, modifies GOLD or promotes tactical claims. No JPEGs in output.
"""
from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def tools():
    import importlib.util
    modules = []
    for index, name in enumerate(("audit-player-detection-errors-offline.py",
                                  "experiment-rfdetr-native-pth-development-offline.py",
                                  "annotate-players-offline.py")):
        spec = importlib.util.spec_from_file_location(f"vqc_dense_compare_{index}", ROOT / "scripts" / name)
        if spec is None or spec.loader is None:
            raise ValueError("REQUIRED_LOCAL_VALIDATOR_MISSING")
        obj = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(obj)
        modules.append(obj)
    return modules


def compare(manifest_path: Path, gold_path: Path, baseline_path: Path,
            tiled_path: Path, baseline_report_path: Path, tiled_report_path: Path,
            review_path: Path, sidecar_path: Path) -> dict:
    audit, native, annotator = tools()
    files = [manifest_path, gold_path, baseline_path, tiled_path,
             baseline_report_path, tiled_report_path, review_path, sidecar_path]
    files = [native.private_path(p) for p in files]
    manifest, mh = audit.bounded_json(files[0])
    gold, gh = audit.bounded_json(files[1])
    baseline, bh = audit.bounded_json(files[2])
    tiled, th = audit.bounded_json(files[3])
    base_report, base_report_sha = audit.bounded_json(files[4])
    tile_report, _ = audit.bounded_json(files[5])
    review, _ = audit.bounded_json(files[6])
    sidecar, _ = audit.bounded_json(files[7])
    checker = native.vqc_detector()
    checker.validate_manifest_document(manifest)
    if manifest.get("datasetSplit", "DEVELOPMENT") != "DEVELOPMENT":
        raise ValueError("DEVELOPMENT_ONLY")
    for frame in manifest["frames"]:
        checker.verified_jpeg(files[0].parent, frame)
    annotator.validate_gold(gold, manifest)
    if (gold.get("datasetSplit") != "DEVELOPMENT" or
        any(b.get("annotationMethod", "MANUAL") != "MANUAL"
            for f in gold["frames"] for b in f["boxes"])):
        raise ValueError("INDEPENDENT_DEVELOPMENT_MANUAL_GOLD_REQUIRED")
    audit.validate_detection_document(baseline, manifest)
    audit.validate_detection_document(tiled, manifest)
    if tiled["detectorId"] != "RFDETR_DENSE_TILES_FUSION_PILOT":
        raise ValueError("WRONG_TILED_DETECTOR")
    expected = {"denseManifest": mh, "coachGold": gh}
    for report, detections_sha in ((base_report, bh), (tile_report, th)):
        if (report.get("status") != "MEASURED_WITH_HUMAN_REFERENCE" or
            report.get("sourceHashes") != {**expected,"detectorOutput":detections_sha}):
            raise ValueError("BENCHMARK_HASH_OR_STATUS_MISMATCH")
    if (sidecar.get("version") != "VQC-7.4.5-DENSE-TILE-FUSION-01" or
        sidecar.get("sourceHashes", {}).get("denseManifest") != mh or
        sidecar.get("sourceHashes", {}).get("baselineDetections") != bh or
        sidecar.get("goldUsedForInference") is not False):
        raise ValueError("DENSE_INFERENCE_PROVENANCE_INVALID")
    if (review.get("contract") != "VQC-7.4.4-MANUAL-DETECTION-ERROR-REVIEW-01" or
        review.get("split") != "DEVELOPMENT" or
        review.get("sourceHashes", {}).get("denseManifest") != mh or
        review.get("sourceHashes", {}).get("coachGold") != gh or
        review.get("sourceHashes", {}).get("detectorOutput") != bh or
        review.get("sourceHashes", {}).get("visualBenchmark") != base_report_sha or
        review.get("minimumIoU") != 0.5):
        raise ValueError("HUMAN_REVIEW_LINEAGE_INVALID")
    if (review.get("counts", {}).get("FN", {}).get("reviewed") !=
        base_report.get("falseNegative")):
        raise ValueError("HUMAN_REVIEW_NOT_COMPLETE_FOR_ALL_BASELINE_FN")

    base_frames = {f["frameIndex"]: f for f in baseline["frames"]}
    tile_frames = {f["frameIndex"]: f for f in tiled["frames"]}
    gold_frames = {f["frameIndex"]: f for f in gold["frames"]}
    human_labels = {}
    for entry in review["entries"]:
        if entry.get("type") != "FN":
            continue
        key = (entry["frameIndex"], entry["annotationId"])
        if key in human_labels:
            raise ValueError("DUPLICATE_HUMAN_FN_LABEL")
        human_labels[key] = entry["reason"]

    baseline_fn = recovered = lost_tp = retained = 0
    before_by = Counter()
    recovered_by = Counter()
    unmatched_after = Counter()
    recovered_examples = []
    for manifest_frame in manifest["frames"]:
        i = manifest_frame["index"]
        base = base_frames[i]["candidates"]
        fused = tile_frames[i]["candidates"]
        by_id = {p["detectionId"]:p for p in fused}
        if len(by_id) != len(fused):
            raise ValueError("DUPLICATE_TILED_CANDIDATES")
        if any(p["detectionId"] not in by_id or p != by_id[p["detectionId"]] for p in base):
            raise ValueError("BASELINE_CANDIDATES_NOT_PRESERVED_IN_TILES")
        gold_frame = gold_frames[i]["boxes"]
        base_match = audit.match_boxes([b["box"] for b in gold_frame], [b["box"] for b in base])
        tile_match = audit.match_boxes([b["box"] for b in gold_frame], [b["box"] for b in fused])
        matched_base = {g for g, _, _ in base_match}
        matched_tile = {g for g, _, _ in tile_match}
        for gi, item in enumerate(gold_frame):
            label = item.get("athleteId") or "(ID desconhecido)"
            key = (i, item["annotationId"])
            if gi in matched_base:
                if gi in matched_tile:
                    retained += 1
                else:
                    lost_tp += 1
                continue
            baseline_fn += 1
            reason = human_labels.get(key)
            if not reason or reason == "UNREVIEWED":
                raise ValueError("BASELINE_FN_MISSING_HUMAN_CATEGORY: " + str(key))
            before_by[reason] += 1
            if gi in matched_tile:
                recovered += 1
                recovered_by[reason] += 1
                recovered_examples.append({
                    "frameIndex":i,"athleteId":label,"annotationId":item["annotationId"],
                    "humanReason":reason
                })
            else:
                unmatched_after[reason] += 1

    if (baseline_fn != base_report["falseNegative"] or
        retained + lost_tp != base_report["truePositive"] or
        base_report["truePositive"] + recovered - lost_tp != tile_report["truePositive"]):
        raise ValueError("TP_FN_MATCHING_PARITY_MISMATCH")

    comparisons = {
        "baseline":{"tp":base_report["truePositive"],
                    "fp":base_report["falsePositive"],"fn":base_report["falseNegative"],
                    "f1":base_report["f1"],"recall":base_report["recall"]},
        "tiled":{"tp":tile_report["truePositive"],
                 "fp":tile_report["falsePositive"],"fn":tile_report["falseNegative"],
                 "f1":tile_report["f1"],"recall":tile_report["recall"]}
    }
    return {
        "contract":"VQC-7.4.5-DENSE-TILE-PAIRED-REVIEW-01",
        "status":"DEVELOPMENT_DESCRIPTIVE_ONLY_NOT_CERTIFIED",
        "sourceHashes":{"manifest":mh,"coachGold":gh,"baselineDetections":bh,
                        "tiledDetections":th},
        "sameSourceAndGold":True,
        "baselineCandidatesPreserved":True,
        "baselineTruePositivesRetained":retained,
        "baselineTruePositivesLost":lost_tp,
        "baselineFalseNegatives":baseline_fn,
        "recoveredBaselineFN":recovered,
        "humanReviewedCauses":{
            reason:{"baselineMisses":count,
                    "recovered":recovered_by[reason],
                    "stillMissed":unmatched_after[reason]}
            for reason,count in sorted(before_by.items())
        },
        "recoveredAthleteOccurrences":recovered_examples,
        "metrics":comparisons,
        "delta":{"tp":comparisons["tiled"]["tp"]-comparisons["baseline"]["tp"],
                 "fp":comparisons["tiled"]["fp"]-comparisons["baseline"]["fp"],
                 "fn":comparisons["tiled"]["fn"]-comparisons["baseline"]["fn"],
                 "f1":round(comparisons["tiled"]["f1"]-comparisons["baseline"]["f1"],5)
                       if comparisons["tiled"]["f1"] is not None and
                          comparisons["baseline"]["f1"] is not None else None},
        "canUseInTacticalAnalysis":False,
        "canSelectModelAutomatically":False,
        "caveats":["One clip and five correlated frames are only an exploratory pilot.",
                   "Fused detections intentionally retain all old FP; role filtering is a separate trial.",
                   "Independent DEVELOPMENT clips are required before discussing promotion."]
    }


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("manifest","gold","baseline","tiled","baseline-report",
                 "tiled-report","review","tile-metrics","out"):
        p.add_argument("--"+name,required=True)
    p.add_argument("--development-confirmed",action="store_true")
    args = p.parse_args()
    try:
        if not args.development_confirmed:
            raise ValueError("DEVELOPMENT_CONFIRMATION_REQUIRED")
        audit,native,_ = tools()
        output=native.private_path(Path(args.out),exists=False)
        inputs=[native.private_path(Path(getattr(args,name.replace("-","_"))))
                for name in ("manifest","gold","baseline","tiled","baseline-report",
                             "tiled-report","review","tile-metrics")]
        if output.suffix.lower() != ".json" or output.exists() or not output.parent.is_dir():
            raise ValueError("NEW_PRIVATE_OUTPUT_JSON_REQUIRED")
        if len(set(inputs+[output])) != len(inputs)+1:
            raise ValueError("OUTPUT_MUST_NOT_OVERWRITE_ANY_INPUT")
        result=compare(*inputs)
        with output.open("x",encoding="utf-8") as f:
            json.dump(result,f,indent=2,ensure_ascii=False,allow_nan=False)
            f.write("\n")
        print(json.dumps({
            "status":result["status"],"output":str(output),
            "recoveredBaselineFN":result["recoveredBaselineFN"],
            "baselineTruePositivesLost":result["baselineTruePositivesLost"],
            "deltas":result["delta"],"tacticalApproval":False
        },indent=2))
        return 0
    except Exception as exc:
        print("VQC_DENSE_TILES_COMPARE_BLOCKED: "+str(exc),file=sys.stderr)
        return 1


if __name__=="__main__":
    raise SystemExit(main())
