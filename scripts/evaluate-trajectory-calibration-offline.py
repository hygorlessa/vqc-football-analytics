#!/usr/bin/env python3
"""Evaluate frozen blind tracker predictions on an independent calibration sidecar."""

from __future__ import annotations

import argparse
import collections
import copy
import datetime as dt
import hashlib
import importlib.util
import json
import math
import pathlib
import statistics


HERE = pathlib.Path(__file__).resolve().parent
REPOSITORY_ROOT = HERE.parent
VERSION = "VQC-7.3.4-TRAJECTORY-CALIBRATION-BENCHMARK-01"
PURPOSE = "OFFLINE_TRACKING_CALIBRATION_BENCHMARK_ONLY"


def load_module(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load local benchmark module")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


calibrator = load_module(
    "vqc_calibration_benchmark_contract", HERE / "annotate-trajectory-calibration-offline.py")
evaluator = load_module(
    "vqc_calibration_benchmark_evaluator", HERE / "evaluate-trajectory-tracking-offline.py")
contracts = evaluator.runner.contracts


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def read_json(path: pathlib.Path):
    return evaluator.read_json(path)


def mean(values):
    finite = [float(value) for value in values if value is not None and math.isfinite(value)]
    return round(statistics.fmean(finite), 8) if finite else None


def median(values):
    finite = [float(value) for value in values if value is not None and math.isfinite(value)]
    return round(statistics.median(finite), 8) if finite else None


def p90(values):
    finite = sorted(float(value) for value in values if value is not None and math.isfinite(value))
    return round(finite[math.ceil(0.9 * len(finite)) - 1], 8) if finite else None


def comparison_stats(rows: list[dict]):
    distances = [row["distancePx"] for row in rows]
    nces = [row["normalizedCenterError"] for row in rows]
    return {
        "n": len(rows),
        "meanDistancePx": mean(distances),
        "medianDistancePx": median(distances),
        "p90DistancePx": p90(distances),
        "maxDistancePx": round(max(distances), 8) if distances else None,
        "meanNormalizedCenterError": mean(nces),
        "medianNormalizedCenterError": median(nces),
        "meanDxPx": mean(row["dxPx"] for row in rows),
        "meanDyPx": mean(row["dyPx"] for row in rows),
        "within1Px": sum(row["distancePx"] <= 1 for row in rows),
        "within2Px": sum(row["distancePx"] <= 2 for row in rows),
        "within5Px": sum(row["distancePx"] <= 5 for row in rows),
        "over10Px": sum(row["distancePx"] > 10 for row in rows),
        "over20Px": sum(row["distancePx"] > 20 for row in rows),
    }


def source_reference_comparison(calibration: dict, trajectory_gold: dict,
                                predictions: list[dict]):
    width = predictions[0]["lineage"]["width"]
    height = predictions[0]["lineage"]["height"]
    normalization = {
        track["athleteId"]: track["normalizationDiagonalPx"]
        for track in predictions[0]["tracks"]
    }
    source = {
        (frame["frameIndex"], record["athleteId"]): record
        for frame in trajectory_gold["frames"] for record in frame["records"]
    }
    rows = []
    methods = collections.Counter()
    for frame in calibration["frames"]:
        for record in frame["records"]:
            original = source[(frame["frameIndex"], record["athleteId"])]
            methods[original["observationMethod"]] += 1
            if (record["presence"] != "PRESENT" or original["presence"] != "PRESENT" or
                    record["center"] is None or original["center"] is None):
                continue
            dx = (record["center"]["x"] - original["center"]["x"]) * width
            dy = (record["center"]["y"] - original["center"]["y"]) * height
            distance = math.hypot(dx, dy)
            rows.append({
                "frameIndex": frame["frameIndex"], "athleteId": record["athleteId"],
                "sourceObservationMethod": original["observationMethod"],
                "dxPx": dx, "dyPx": dy, "distancePx": distance,
                "normalizedCenterError": distance / normalization[record["athleteId"]],
            })
    by_frame = []
    for frame_index in calibration["targetFrameIndices"]:
        value = comparison_stats([row for row in rows if row["frameIndex"] == frame_index])
        by_frame.append({"frameIndex": frame_index, **value})
    by_athlete = []
    for athlete_id in calibration["rosterIds"]:
        selected = [row for row in rows if row["athleteId"] == athlete_id]
        by_athlete.append({
            "athleteId": athlete_id, "n": len(selected),
            "meanDistancePx": mean(row["distancePx"] for row in selected),
            "maxDistancePx": (round(max(row["distancePx"] for row in selected), 8)
                              if selected else None),
            "meanNormalizedCenterError": mean(
                row["normalizedCenterError"] for row in selected),
        })
    repeated = [row for row in rows
                if row["sourceObservationMethod"] == "MANUAL_CONFIRMED_PREVIOUS_CENTER"]
    return {
        "sourceObservationMethods": dict(sorted(methods.items())),
        "allComparable": comparison_stats(rows),
        "confirmedRepeatOnly": comparison_stats(repeated),
        "byFrame": by_frame,
        "byAthlete": by_athlete,
    }


def calibration_record(record: dict):
    present = record["presence"] == "PRESENT"
    return {
        "athleteId": record["athleteId"],
        "presence": record["presence"],
        "annotationType": "CENTER_POINT" if present else "UNOBSERVED",
        "pointSemantics": "TORSO_CENTER" if present else None,
        "center": copy.deepcopy(record["center"]),
        "box": None,
        "visibility": record["visibility"],
        "observationMethod": record["observationMethod"],
        "independentObservation": True,
        "sourceFrameIndex": None,
        "sourceAnnotationId": None,
        "reviewStatus": "HUMAN_CONFIRMED",
    }


def excluded_record(athlete_id: str):
    return {
        "athleteId": athlete_id, "presence": "UNCERTAIN",
        "annotationType": "UNOBSERVED", "pointSemantics": None,
        "center": None, "box": None, "visibility": None,
        "observationMethod": "MANUAL_VISIBILITY_STATE",
        "independentObservation": True, "sourceFrameIndex": None,
        "sourceAnnotationId": None, "reviewStatus": "HUMAN_CONFIRMED",
    }


def build_scoped_reference(trajectory_gold: dict, calibration: dict):
    scoped = copy.deepcopy(trajectory_gold)
    calibration_frames = {
        frame["frameIndex"]: frame for frame in calibration["frames"]
    }
    roster_ids = calibration["rosterIds"]
    for frame in scoped["frames"]:
        frame_index = frame["frameIndex"]
        if frame_index == 0:
            continue
        if frame_index in calibration_frames:
            source_by_id = {
                record["athleteId"]: record
                for record in calibration_frames[frame_index]["records"]
            }
            frame["records"] = [calibration_record(source_by_id[athlete_id])
                                for athlete_id in roster_ids]
        else:
            frame["records"] = [excluded_record(athlete_id) for athlete_id in roster_ids]
    return scoped


def validate_report(report: dict):
    required = {
        "version", "datasetSplit", "purpose", "status", "automaticTacticalApproval",
        "canUseInTacticalAnalysis", "generatedAtUtc", "sourceTrajectoryCalibrationSha256",
        "sourceTrajectoryGoldSha256", "sourceManifestSha256", "sourceClipAnchorSha256",
        "sourceInitializationSha256", "datasetContext", "targetFrameIndices",
        "referenceCounts", "sourceReferenceComparison", "coreBenchmark", "caveats",
    }
    if set(report) != required or report["version"] != VERSION or \
            report["datasetSplit"] != "DEVELOPMENT" or report["purpose"] != PURPOSE or \
            report["status"] != "EXPERIMENTAL_NOT_TACTICAL" or \
            report["automaticTacticalApproval"] is not False or \
            report["canUseInTacticalAnalysis"] is not False:
        raise ValueError("Invalid calibration benchmark wrapper")
    counts = report["referenceCounts"]
    core = report["coreBenchmark"]
    if (counts["uniqueHumanOpportunities"] !=
            counts["measurableCenterPoints"] + counts["nonMeasurableDecisions"] or
            core["goldReferenceCounts"]["independentManual"] !=
            counts["measurableCenterPoints"] or
            core["sourceTrajectoryGoldSha256"] != report["sourceTrajectoryGoldSha256"] or
            core["sourceManifestSha256"] != report["sourceManifestSha256"] or
            core["sourceInitializationSha256"] != report["sourceInitializationSha256"]):
        raise ValueError("Calibration benchmark lineage/count mismatch")
    target = set(report["targetFrameIndices"])
    primary = [row for row in core["observations"]
               if row["referenceStratum"] == "INDEPENDENT_MANUAL"]
    opportunities = {(row["athleteId"], row["frameIndex"]) for row in primary}
    if len(opportunities) != counts["measurableCenterPoints"] or \
            any(row["frameIndex"] not in target for row in primary):
        raise ValueError("Calibration benchmark includes out-of-scope primary references")


def run(args):
    manifest_path = pathlib.Path(args.manifest)
    anchor_path = pathlib.Path(args.clip_anchor)
    registry_path = pathlib.Path(args.dataset_registry)
    ledger_path = pathlib.Path(args.access_ledger)
    gold_path = pathlib.Path(args.trajectory_gold)
    calibration_path = pathlib.Path(args.trajectory_calibration)
    initialization_path = pathlib.Path(args.initialization)
    json_output = evaluator.validate_new_output(pathlib.Path(args.out_json), ".json")
    csv_output = evaluator.validate_new_output(pathlib.Path(args.out_csv), ".csv")
    assets = evaluator.validate_new_assets_dir(pathlib.Path(args.assets_dir))
    contracts.authorize_clip_operation(
        registry_path, ledger_path, clip_id=args.clip_id,
        actor=args.actor, operation="FINAL_EVALUATION")

    manifest, manifest_raw = read_json(manifest_path)
    trajectory_gold, gold_raw = read_json(gold_path)
    calibration, calibration_raw = read_json(calibration_path)
    evaluator.runner.validate_manifest(manifest)
    manifest_sha = sha256_bytes(manifest_raw)
    anchor, anchor_sha, roster, anchors, dataset_context = evaluator.annotator.read_source_anchor(
        anchor_path, manifest)
    registry, registry_raw = contracts.read_json(registry_path)
    contracts.validate_dataset(registry)
    contracts.validate_anchor_against_dataset(anchor, registry, sha256_bytes(registry_raw))
    evaluator.annotator.validate_trajectory_gold(
        trajectory_gold, manifest, anchor_sha, manifest_sha, roster, anchors,
        "CLIP_ANCHOR", dataset_context)
    gold_sha = sha256_bytes(gold_raw)

    initialization, initialization_raw = read_json(initialization_path)
    evaluator.runner.validate_initialization(initialization)
    initialization_sha = sha256_bytes(initialization_raw)
    if (initialization["version"] != evaluator.runner.MULTICLIP_INITIALIZATION_VERSION or
            initialization["lineage"]["sourceManifestSha256"] != manifest_sha or
            initialization["lineage"]["sourceClipAnchorSha256"] != anchor_sha or
            initialization["datasetContext"] != dataset_context):
        raise ValueError("Calibration benchmark initialization lineage mismatch")

    expected = {
        "snapId": trajectory_gold["snapId"],
        "evidenceVersion": trajectory_gold["evidenceVersion"],
        "analysisRunId": trajectory_gold["analysisRunId"],
        "sourceVideoSha256": trajectory_gold["sourceVideoSha256"],
        "sourceManifestSha256": manifest_sha,
        "sourceClipAnchorSha256": anchor_sha,
        "sourceInitializationSha256": initialization_sha,
        "sourceTrajectoryGoldSha256": gold_sha,
        "datasetContext": dataset_context,
    }
    roster_ids = [item["athleteId"] for item in roster]
    calibrator.validate_calibration(
        calibration, final=True, manifest=manifest,
        selected_frames=calibration["targetFrameIndices"],
        roster_ids=roster_ids, expected=expected)
    calibration_sha = sha256_bytes(calibration_raw)

    documents, metadata, seen = [], [], set()
    for value in args.predictions:
        path = pathlib.Path(value)
        document, raw = read_json(path)
        evaluator.validate_prediction(
            document, manifest, manifest_sha, trajectory_gold, initialization_sha)
        key = (document["run"]["algorithm"], document["run"]["repetition"])
        if key in seen:
            raise ValueError("Duplicate algorithm/repetition prediction input")
        seen.add(key); documents.append(document)
        metadata.append({
            "fileName": path.name, "sha256": sha256_bytes(raw),
            "algorithm": document["run"]["algorithm"],
            "repetition": document["run"]["repetition"],
            "runId": document["run"]["runId"],
        })
    if not documents:
        raise ValueError("At least one frozen prediction input is required")

    scoped = build_scoped_reference(trajectory_gold, calibration)
    core = evaluator.evaluate(
        manifest, scoped, documents, metadata, gold_sha, manifest_sha,
        initialization, initialization_sha)
    repetitions = sorted({document["run"]["repetition"] for document in documents})
    measurable = sum(record["presence"] == "PRESENT" and record["center"] is not None
                     for frame in calibration["frames"] for record in frame["records"])
    total = sum(len(frame["records"]) for frame in calibration["frames"])
    report = {
        "version": VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": PURPOSE,
        "status": "EXPERIMENTAL_NOT_TACTICAL",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "sourceTrajectoryCalibrationSha256": calibration_sha,
        "sourceTrajectoryGoldSha256": gold_sha,
        "sourceManifestSha256": manifest_sha,
        "sourceClipAnchorSha256": anchor_sha,
        "sourceInitializationSha256": initialization_sha,
        "datasetContext": dataset_context,
        "targetFrameIndices": calibration["targetFrameIndices"],
        "referenceCounts": {
            "uniqueHumanOpportunities": total,
            "measurableCenterPoints": measurable,
            "nonMeasurableDecisions": total - measurable,
            "algorithmRepetitionsPerOpportunity": len(repetitions),
        },
        "sourceReferenceComparison": source_reference_comparison(
            calibration, trajectory_gold, documents),
        "coreBenchmark": core,
        "caveats": [
            "Only the explicitly selected independent calibration frames contribute to accuracy.",
            "Non-selected later frames are excluded from reference accuracy, not treated as errors or successes.",
            "The same frozen predictions are reused; metric changes reflect the independent reference sample, not a new tracker run.",
            "Three frames from one DEVELOPMENT clip cannot establish generalization or tactical motion at T=0.",
            "IoU is unavailable because calibration references are TORSO_CENTER points.",
        ],
    }
    validate_report(report)
    evaluator.create_visuals(assets, manifest_path, manifest, scoped, documents, core)
    evaluator.write_json(json_output, report)
    primary_rows = [row for row in core["observations"]
                    if row["referenceStratum"] == "INDEPENDENT_MANUAL"]
    evaluator.write_csv(csv_output, primary_rows)
    print(json.dumps({
        "status": "COMPLETE", "json": str(json_output), "csv": str(csv_output),
        "assets": str(assets), "runs": len(core["runs"]),
        "uniqueHumanOpportunities": total,
        "primaryObservationRows": len(primary_rows),
    }))


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--clip-anchor", required=True)
    parser.add_argument("--dataset-registry", required=True)
    parser.add_argument("--clip-id", required=True)
    parser.add_argument("--access-ledger", required=True)
    parser.add_argument("--actor", required=True)
    parser.add_argument("--trajectory-gold", required=True)
    parser.add_argument("--trajectory-calibration", required=True)
    parser.add_argument("--initialization", required=True)
    parser.add_argument("--predictions", required=True, nargs="+")
    parser.add_argument("--out-json", required=True)
    parser.add_argument("--out-csv", required=True)
    parser.add_argument("--assets-dir", required=True)
    return parser


def main(argv=None):
    parser = build_parser(); args = parser.parse_args(argv)
    try:
        run(args)
    except (ValueError, OSError, KeyError, TypeError, json.JSONDecodeError) as error:
        parser.exit(1, "Calibration benchmark unavailable: " + str(error) + "\n")


if __name__ == "__main__":
    main()
