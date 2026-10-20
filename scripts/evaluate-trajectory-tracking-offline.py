#!/usr/bin/env python3
"""Evaluate completed blind tracking predictions against human trajectory GOLD.

This process runs only after prediction files exist. It validates both lineages,
excludes frame 0 from accuracy, keeps IoU null when later human boxes are absent,
and writes new local JSON/CSV/PNG artifacts without tactical promotion.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import io
import importlib.util
import json
import math
import pathlib
import statistics

import cv2
import numpy as np


REPORT_VERSION = "VQC-7.3.4-TRACKING-BENCHMARK-01"
SEMANTIC_REPORT_VERSION = "VQC-7.3.4-TRACKING-BENCHMARK-02"
MULTICLIP_REPORT_VERSION = "VQC-7.3.4-MULTICLIP-TRACKING-BENCHMARK-01"
STRATIFIED_MULTICLIP_REPORT_VERSION = "VQC-7.3.4-MULTICLIP-TRACKING-BENCHMARK-02"
SUPERVISOR_ALGORITHM = "SUPERVISOR_MIL_FLOW"
SUPERVISOR_VERSION = "VQC-7.3.4-MULTIATHLETE-SUPERVISOR-01"
SUPERVISOR_CONFIG_VERSION = "VQC-7.3.4-SUPERVISOR-CONFIG-01"
SUPERVISOR_RISK_VERSION = "VQC-7.3.4-MULTIATHLETE-SUPERVISOR-02"
SUPERVISOR_RISK_CONFIG_VERSION = "VQC-7.3.4-SUPERVISOR-CONFIG-02"
REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[1]
MAX_JSON_BYTES = 20_000_000


def load_module(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load local validation module")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


runner = load_module("vqc_tracking_runner", REPOSITORY_ROOT / "scripts" /
                     "run-trajectory-trackers-offline.py")
annotator = load_module("vqc_trajectory_gold_validator", REPOSITORY_ROOT / "scripts" /
                        "annotate-trajectories-offline.py")
supervisor_contract = load_module(
    "vqc_multiathlete_supervisor_contract", REPOSITORY_ROOT / "scripts" /
    "supervise-multiathlete-tracking-offline.py")


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def read_json(path: pathlib.Path) -> tuple[dict, bytes]:
    document, raw = runner.contracts.read_json(path)
    if not 2 <= len(raw) <= MAX_JSON_BYTES:
        raise ValueError("JSON input size outside allowed range")
    return document, raw


def _nullable_nonnegative(value) -> bool:
    return value is None or (isinstance(value, (int, float)) and
                             not isinstance(value, bool) and
                             math.isfinite(value) and value >= 0)


def validate_risk_anchor(anchor: dict, athlete_id: str,
                         expected_ids: set[str]):
    required = {
        "ownDistanceInitialDiagonals", "nearestOtherDistanceInitialDiagonals",
        "nearestOtherAthleteId", "otherToOwnDistanceRatio",
        "ambiguousWithInitialAnchor",
    }
    if not isinstance(anchor, dict) or set(anchor) != required:
        raise ValueError("Malformed inference-only initial-anchor diagnostic")
    if any(not _nullable_nonnegative(anchor[field]) for field in (
            "ownDistanceInitialDiagonals", "nearestOtherDistanceInitialDiagonals",
            "otherToOwnDistanceRatio")):
        raise ValueError("Invalid initial-anchor diagnostic distance")
    nearest = anchor["nearestOtherAthleteId"]
    if nearest is not None and (nearest not in expected_ids or nearest == athlete_id):
        raise ValueError("Initial-anchor diagnostic references an invalid athlete")
    if not isinstance(anchor["ambiguousWithInitialAnchor"], bool):
        raise ValueError("Initial-anchor ambiguity must be boolean")


def validate_supervisor_decisions(document: dict, manifest: dict,
                                  expected_ids: list[str]):
    supervision = document["supervision"]
    decisions = supervision["decisions"]
    implementation = document["run"]["implementationVersion"]
    base_fields = {
        "athleteId", "frameIndex", "primaryState", "verifierState", "outputState",
        "backendDisagreementPx", "backendDisagreementInitialDiagonals",
        "stabilizedStepInitialDiagonals", "maximumOtherPrimaryBoxIoU",
        "cameraStatus", "flags", "identityCertified",
    }
    risk_fields = base_fields | {"policyDecision", "triggeredGuardrails", "riskVector"}
    state_values = {"TRACKED", "UNCERTAIN", "LOST", "OCCLUDED", "ABSTAINED"}
    expected_keys = {(athlete_id, frame_index)
                     for frame_index in range(manifest["frameCount"])
                     for athlete_id in expected_ids}
    actual_keys = {(decision.get("athleteId"), decision.get("frameIndex"))
                   for decision in decisions}
    if len(actual_keys) != len(decisions) or actual_keys != expected_keys:
        raise ValueError("Supervisor decisions must form an exact athlete/frame bijection")
    output_points = {
        (track["athleteId"], point["frameIndex"]): point
        for track in document["tracks"] for point in track["points"]
    }
    id_set = set(expected_ids)
    for decision in decisions:
        expected_fields = risk_fields if implementation == SUPERVISOR_RISK_VERSION else base_fields
        if not isinstance(decision, dict) or set(decision) != expected_fields:
            raise ValueError("Malformed supervisor decision contract")
        athlete_id, frame_index = decision["athleteId"], decision["frameIndex"]
        if (decision["primaryState"] not in state_values or
                decision["verifierState"] not in state_values or
                decision["outputState"] not in state_values or
                decision["cameraStatus"] not in {"IDENTITY", "ESTIMATED", "ABSTAINED"} or
                decision["identityCertified"] is not False or
                not isinstance(decision["flags"], list) or not decision["flags"] or
                len(decision["flags"]) != len(set(decision["flags"])) or
                any(not isinstance(flag, str) or not flag for flag in decision["flags"])):
            raise ValueError("Invalid supervisor decision state or flags")
        if any(not _nullable_nonnegative(decision[field]) for field in (
                "backendDisagreementPx", "backendDisagreementInitialDiagonals",
                "stabilizedStepInitialDiagonals", "maximumOtherPrimaryBoxIoU")):
            raise ValueError("Invalid supervisor decision diagnostic")
        if output_points[(athlete_id, frame_index)]["state"] != decision["outputState"]:
            raise ValueError("Supervisor decision/output state mismatch")
        if implementation != SUPERVISOR_RISK_VERSION:
            continue
        if decision["policyDecision"] not in {
                "HUMAN_INITIALIZATION", "ACCEPT_PRIMARY", "WITHHOLD_PRIMARY",
                "NO_PRIMARY_OBSERVATION"}:
            raise ValueError("Invalid frozen risk-policy decision")
        guardrails = decision["triggeredGuardrails"]
        if (not isinstance(guardrails, list) or len(guardrails) != len(set(guardrails)) or
                any(not isinstance(value, str) or not value for value in guardrails)):
            raise ValueError("Invalid frozen risk-policy guardrails")
        vector = decision["riskVector"]
        vector_fields = {
            "version", "eligibleAtInference", "primaryInitialAnchor",
            "verifierInitialAnchor", "sharedNearestOtherAnchorId",
            "commonModeAnchorAmbiguity", "recoveryReviewStatus",
        }
        if (not isinstance(vector, dict) or set(vector) != vector_fields or
                vector["version"] != supervisor_contract.RISK_VECTOR_VERSION or
                vector["eligibleAtInference"] is not True or
                not isinstance(vector["commonModeAnchorAmbiguity"], bool) or
                vector["recoveryReviewStatus"] not in {
                    "NOT_REQUIRED", "WAITING_FOR_TRACKED_CANDIDATE",
                    "PENDING_HUMAN_REVIEW"}):
            raise ValueError("Malformed inference-only risk vector")
        validate_risk_anchor(vector["primaryInitialAnchor"], athlete_id, id_set)
        validate_risk_anchor(vector["verifierInitialAnchor"], athlete_id, id_set)
        shared = vector["sharedNearestOtherAnchorId"]
        if shared is not None and (shared not in id_set or shared == athlete_id):
            raise ValueError("Invalid shared initial-anchor reference")
        if vector["commonModeAnchorAmbiguity"]:
            if (shared is None or
                    not vector["primaryInitialAnchor"]["ambiguousWithInitialAnchor"] or
                    not vector["verifierInitialAnchor"]["ambiguousWithInitialAnchor"] or
                    "COMMON_MODE_INITIAL_ANCHOR_AMBIGUITY" not in guardrails or
                    decision["outputState"] != "UNCERTAIN"):
                raise ValueError("Common-mode anchor risk is internally inconsistent")


def validate_prediction(document: dict, manifest: dict, manifest_sha: str,
                         trajectory_gold: dict, expected_initialization_sha: str | None = None):
    is_supervisor = document.get("run", {}).get("algorithm") == SUPERVISOR_ALGORITHM
    is_multiclip = trajectory_gold.get("version") == annotator.MULTICLIP_FINAL_VERSION
    root_fields = {
        "version", "datasetSplit", "purpose", "automaticTacticalApproval",
        "canUseInTacticalAnalysis", "identityStatus", "inputPolicy",
        "sourceInitializationSha256", "lineage", "run", "camera", "tracks"
    }
    if is_supervisor:
        root_fields.add("supervision")
    if is_multiclip:
        root_fields.add("datasetContext")
    if (set(document) != root_fields or
            document.get("version") != runner.PREDICTIONS_VERSION or
            document.get("datasetSplit") != "DEVELOPMENT" or
            document.get("purpose") != ("OFFLINE_MULTIATHLETE_SUPERVISION_ONLY" if is_supervisor
                                        else "OFFLINE_TRACKING_BENCHMARK_PREDICTIONS_ONLY") or
            document.get("automaticTacticalApproval") is not False or
            document.get("canUseInTacticalAnalysis") is not False or
            document.get("identityStatus") != "INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0" or
            document.get("inputPolicy") != ("PRIMARY_AND_VERIFIER_PREDICTIONS_ONLY" if is_supervisor
                                             else "MANIFEST_PIXELS_AND_FRAME_0_INITIALIZATION_ONLY")):
        raise ValueError("Invalid prediction contract or attempted tactical/HOLDOUT promotion")
    runner.validate_sha(document["sourceInitializationSha256"], "initialization")
    if (expected_initialization_sha is not None and
            document["sourceInitializationSha256"] != expected_initialization_sha):
        raise ValueError("Prediction does not use the required semantic initialization")
    lineage = document.get("lineage")
    expected_lineage = {
        "snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256",
        "sourceManifestSha256", "sourceFrame0Sha256",
        "frameCount", "width", "height", "timestampSemantics"
    }
    expected_lineage.add("sourceClipAnchorSha256" if is_multiclip else "sourceCoachGoldSha256")
    if not isinstance(lineage, dict) or set(lineage) != expected_lineage:
        raise ValueError("Malformed prediction lineage")
    if lineage["sourceManifestSha256"] != manifest_sha:
        raise ValueError("Prediction manifest hash mismatch")
    if is_multiclip:
        if (lineage["sourceClipAnchorSha256"] != trajectory_gold["sourceClipAnchorSha256"] or
                document.get("datasetContext") != trajectory_gold.get("datasetContext")):
            raise ValueError("Prediction clip-anchor/dataset lineage mismatch")
    elif lineage["sourceCoachGoldSha256"] != trajectory_gold["sourceCoachGoldSha256"]:
        raise ValueError("Prediction COACH GOLD lineage mismatch")
    for key in ("snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256", "frameCount"):
        if lineage.get(key) != manifest.get(key) or lineage.get(key) != trajectory_gold.get(key):
            raise ValueError("Prediction lineage mismatch: " + key)
    if lineage["sourceFrame0Sha256"] != manifest["frames"][0]["sha256"]:
        raise ValueError("Prediction frame-0 hash mismatch")
    if lineage["timestampSemantics"] != "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS":
        raise ValueError("Prediction timestamp semantics mismatch")

    run = document.get("run")
    expected_run = {
        "runId", "createdAtUtc", "algorithm", "repetition", "seed",
        "implementationVersion", "configurationSha256", "configuration",
        "environment", "performance"
    }
    if not isinstance(run, dict) or set(run) != expected_run:
        raise ValueError("Malformed prediction run metadata")
    if run["algorithm"] not in set(runner.ALGORITHMS.values()) | {SUPERVISOR_ALGORITHM}:
        raise ValueError("Unsupported prediction algorithm")
    if is_supervisor:
        config = run.get("configuration")
        implementation = run.get("implementationVersion")
        supported = {
            SUPERVISOR_VERSION: (SUPERVISOR_CONFIG_VERSION,
                                 supervisor_contract.SUPERVISOR_CONFIG),
            SUPERVISOR_RISK_VERSION: (SUPERVISOR_RISK_CONFIG_VERSION,
                                      supervisor_contract.RISK_POLICY_CONFIG),
        }
        if implementation not in supported:
            raise ValueError("Unsupported supervisor implementation version")
        expected_config_version, expected_config = supported[implementation]
        if (not isinstance(config, dict) or
                config.get("version") != expected_config_version or
                config != expected_config or
                run.get("configurationSha256") != sha256_bytes(runner.canonical_json(config))):
            raise ValueError("Supervisor configuration or implementation mismatch")
        supervision = document.get("supervision")
        if (not isinstance(supervision, dict) or supervision.get("version") != implementation or
                supervision.get("sourceInitializationSha256") != document["sourceInitializationSha256"] or
                supervision.get("primaryAlgorithm") != "TRACKER_MIL" or
                supervision.get("verifierAlgorithm") != "OPTICAL_FLOW_ROI" or
                not isinstance(supervision.get("decisions"), list) or
                len(supervision["decisions"]) != manifest["frameCount"] * 22):
            raise ValueError("Malformed supervisor diagnostics")
    elif (run["implementationVersion"] != runner.IMPLEMENTATION_VERSION or
          run["configuration"] != runner.FROZEN_CONFIG or
          run["configurationSha256"] != sha256_bytes(runner.canonical_json(runner.FROZEN_CONFIG))):
        raise ValueError("Prediction configuration is not the frozen benchmark configuration")
    if not isinstance(run["repetition"], int) or not 1 <= run["repetition"] <= 100:
        raise ValueError("Invalid prediction repetition")

    estimates = document.get("camera", {}).get("estimates")
    if (document.get("camera", {}).get("model") != "PARTIAL_AFFINE_RANSAC" or
            not isinstance(estimates, list) or len(estimates) != manifest["frameCount"]):
        raise ValueError("Malformed camera estimates")
    for index, estimate in enumerate(estimates):
        if (not isinstance(estimate, dict) or estimate.get("frameIndex") != index or
                estimate.get("frameSha256") != manifest["frames"][index]["sha256"] or
                estimate.get("status") not in {"IDENTITY", "ESTIMATED", "ABSTAINED"}):
            raise ValueError("Invalid camera estimate")
        matrices = [estimate.get(name) for name in
                    ("stepFromPrevious", "frame0ToFrame", "frameToFrame0")]
        if estimate["status"] == "ABSTAINED":
            if any(value is not None for value in matrices):
                raise ValueError("Abstained camera estimate cannot contain matrices")
        elif any(not isinstance(value, list) or len(value) != 6 or
                 any(not isinstance(number, (int, float)) or isinstance(number, bool) or
                     not math.isfinite(number) for number in value)
                 for value in matrices):
            raise ValueError("Usable camera estimate requires finite matrices")

    expected_ids = [item["athleteId"] for item in trajectory_gold["roster"]]
    tracks = document.get("tracks")
    if (not isinstance(tracks, list) or len(tracks) != 22 or
            [track.get("athleteId") for track in tracks] != expected_ids):
        raise ValueError("Prediction roster/order mismatch")
    for track in tracks:
        runner.validate_box(track.get("initializationBox"))
        diagonal = track.get("normalizationDiagonalPx")
        if (not isinstance(diagonal, (int, float)) or isinstance(diagonal, bool) or
                not math.isfinite(diagonal) or diagonal <= 0):
            raise ValueError("Invalid normalization diagonal")
        points = track.get("points")
        if not isinstance(points, list) or len(points) != manifest["frameCount"]:
            raise ValueError("Prediction track coverage mismatch")
        for index, point in enumerate(points):
            if (not isinstance(point, dict) or set(point) != {
                    "frameIndex", "frameSha256", "timestampSeconds", "state", "position",
                    "positionSemantics", "box", "confidenceDiagnostic", "reason"} or
                    point["frameIndex"] != index or
                    point["frameSha256"] != manifest["frames"][index]["sha256"] or
                    point["timestampSeconds"] != manifest["frames"][index]["timestampSeconds"] or
                    point["state"] not in {"TRACKED", "UNCERTAIN", "LOST", "OCCLUDED", "ABSTAINED"}):
                raise ValueError("Malformed prediction point")
            if point["state"] == "TRACKED":
                runner.validate_point(point["position"])
                runner.validate_box(point["box"])
                if point["positionSemantics"] not in {"BOX_GEOMETRIC_CENTER", "TORSO_CENTER_TRACKED"}:
                    raise ValueError("Unknown prediction point semantics")
            elif any(point[field] is not None for field in ("position", "positionSemantics", "box")):
                raise ValueError("Non-tracked prediction cannot contain coordinates")
    if is_supervisor:
        validate_supervisor_decisions(document, manifest, expected_ids)


def matrix3(values: list[float]) -> np.ndarray:
    return runner.affine3(np.asarray(values, dtype=np.float64).reshape(2, 3))


def apply_matrix(values: list[float], point: tuple[float, float]) -> tuple[float, float]:
    transformed = runner.transform_points(matrix3(values), np.asarray([point], dtype=np.float64))[0]
    return float(transformed[0]), float(transformed[1])


def human_point(record: dict, width: int, height: int):
    if record["presence"] != "PRESENT":
        return None, None
    if record["annotationType"] == "CENTER_POINT":
        return (record["center"]["x"] * width, record["center"]["y"] * height), "TORSO_CENTER"
    if record["annotationType"] == "BOUNDING_BOX":
        box = record["box"]
        return ((box["x"] + box["width"] / 2) * width,
                (box["y"] + box["height"] / 2) * height), "BOX_GEOMETRIC_CENTER"
    return None, None


def reference_stratum(record: dict) -> str:
    """Classify human evidence without upgrading copied centers to observations."""
    if (record["presence"] == "PRESENT" and
            record["annotationType"] in ("CENTER_POINT", "BOUNDING_BOX")):
        if (record["observationMethod"] == "MANUAL_OBSERVATION" and
                record["independentObservation"] is True and
                record["sourceFrameIndex"] is None):
            return "INDEPENDENT_MANUAL"
        if (record["observationMethod"] == "MANUAL_CONFIRMED_PREVIOUS_CENTER" and
                record["independentObservation"] is False):
            return "CONFIRMED_REPEAT"
    return "NON_MEASURABLE"


def prediction_point(point: dict, width: int, height: int):
    if point["state"] != "TRACKED":
        return None
    return point["position"]["x"] * width, point["position"]["y"] * height


def distance(left, right) -> float:
    return math.hypot(left[0] - right[0], left[1] - right[1])


def mean_or_none(values):
    finite = [float(value) for value in values if value is not None and math.isfinite(value)]
    return round(statistics.fmean(finite), 8) if finite else None


def median_or_none(values):
    finite = [float(value) for value in values if value is not None and math.isfinite(value)]
    return round(statistics.median(finite), 8) if finite else None


def aggregate(rows: list[dict], algorithm: str, repetition, performance=None,
              variability=None, stratum: str | None = None):
    selected = [row for row in rows if row["algorithm"] == algorithm and
                (repetition is None or row["repetition"] == repetition) and
                (stratum is None or row["referenceStratum"] == stratum)]
    states = {state: sum(row["predictionState"] == state for row in selected)
              for state in ("TRACKED", "UNCERTAIN", "LOST", "OCCLUDED", "ABSTAINED")}
    fragmentations = 0
    reacquisitions = 0
    for athlete_id in sorted({row["athleteId"] for row in selected}):
        athlete_rows = sorted([row for row in selected if row["athleteId"] == athlete_id],
                              key=lambda row: (row["repetition"], row["frameIndex"]))
        previous = None
        previous_repetition = None
        for row in athlete_rows:
            current = row["predictionState"] == "TRACKED"
            if previous is not None and previous_repetition == row["repetition"]:
                fragmentations += int(previous and not current)
                reacquisitions += int(not previous and current)
            previous = current
            previous_repetition = row["repetition"]
    opportunities = len(selected)
    if performance is None:
        perf_wall = perf_cpu = perf_peak = None
    else:
        perf_wall = mean_or_none(item["wallTimeSeconds"] for item in performance)
        perf_cpu = mean_or_none(item["processCpuSeconds"] for item in performance)
        peaks = [item["peakWorkingSetBytes"] for item in performance]
        perf_peak = max(peaks) if peaks else None
    return {
        "algorithm": algorithm, "repetition": repetition,
        "evaluatedOpportunities": opportunities,
        "tracked": states["TRACKED"], "uncertain": states["UNCERTAIN"],
        "lost": states["LOST"], "occluded": states["OCCLUDED"],
        "abstained": states["ABSTAINED"],
        "coverage": round(states["TRACKED"] / opportunities, 8) if opportunities else None,
        "meanCenterErrorPx": mean_or_none(row["centerErrorPx"] for row in selected),
        "medianCenterErrorPx": median_or_none(row["centerErrorPx"] for row in selected),
        "meanNormalizedCenterError": mean_or_none(row["normalizedCenterError"] for row in selected),
        "medianNormalizedCenterError": median_or_none(row["normalizedCenterError"] for row in selected),
        "meanCompensatedCenterErrorPx": mean_or_none(
            row["compensatedCenterErrorPx"] for row in selected),
        "meanCompensatedDisplacementErrorPx": mean_or_none(
            row["compensatedDisplacementErrorPx"] for row in selected),
        "meanCumulativeTrajectoryErrorPx": mean_or_none(
            row["cumulativeTrajectoryErrorPx"] for row in selected),
        "fragmentations": fragmentations, "reacquisitions": reacquisitions,
        "identitySwitchSuspicions": sum(row["identitySwitchSuspicion"] for row in selected),
        "wallTimeSeconds": perf_wall, "processCpuSeconds": perf_cpu,
        "peakWorkingSetBytes": perf_peak,
        "variabilityMeanNceStdDev": None if variability is None else round(variability, 8),
    }


def slice_aggregate(rows: list[dict], algorithm: str, athlete_id=None, frame_index=None,
                    visibility=None, stratum: str | None = None):
    selected = [row for row in rows if row["algorithm"] == algorithm and
                (athlete_id is None or row["athleteId"] == athlete_id) and
                (frame_index is None or row["frameIndex"] == frame_index) and
                (visibility is None or row["visibility"] == visibility) and
                (stratum is None or row["referenceStratum"] == stratum)]
    tracked = sum(row["predictionState"] == "TRACKED" for row in selected)
    return {
        "algorithm": algorithm, "athleteId": athlete_id, "frameIndex": frame_index,
        "evaluatedOpportunities": len(selected), "tracked": tracked,
        "coverage": round(tracked / len(selected), 8) if selected else None,
        "meanCenterErrorPx": mean_or_none(row["centerErrorPx"] for row in selected),
        "meanNormalizedCenterError": mean_or_none(row["normalizedCenterError"] for row in selected),
        "meanCompensatedCenterErrorPx": mean_or_none(
            row["compensatedCenterErrorPx"] for row in selected),
        "meanCompensatedDisplacementErrorPx": mean_or_none(
            row["compensatedDisplacementErrorPx"] for row in selected),
        "identitySwitchSuspicions": sum(row["identitySwitchSuspicion"] for row in selected),
    }


def visibility_aggregate(rows: list[dict], algorithm: str, visibility: str,
                         stratum: str):
    value = slice_aggregate(rows, algorithm, visibility=visibility, stratum=stratum)
    value.pop("athleteId")
    value.pop("frameIndex")
    value["visibility"] = visibility
    return value


def operational_coverage(rows: list[dict], algorithm: str, repetition=None,
                         performance=None):
    selected = [row for row in rows if row["algorithm"] == algorithm and
                (repetition is None or row["repetition"] == repetition)]
    states = {state: sum(row["predictionState"] == state for row in selected)
              for state in ("TRACKED", "UNCERTAIN", "LOST", "OCCLUDED", "ABSTAINED")}
    summary = aggregate(rows, algorithm, repetition, performance)
    return {
        "algorithm": algorithm,
        "repetition": repetition,
        "totalOpportunities": len(selected),
        "tracked": states["TRACKED"], "uncertain": states["UNCERTAIN"],
        "lost": states["LOST"], "occluded": states["OCCLUDED"],
        "abstained": states["ABSTAINED"],
        "coverage": round(states["TRACKED"] / len(selected), 8) if selected else None,
        "fragmentations": summary["fragmentations"],
        "reacquisitions": summary["reacquisitions"],
        "wallTimeSeconds": summary["wallTimeSeconds"],
        "processCpuSeconds": summary["processCpuSeconds"],
        "peakWorkingSetBytes": summary["peakWorkingSetBytes"],
    }


def common_opportunity_comparison(rows: list[dict], algorithms: list[str],
                                  stratum: str = "INDEPENDENT_MANUAL"):
    selected_algorithms = [algorithm for algorithm in (
        "FIXED_IMAGE", "FIXED_CAMERA_STABILIZED", "TRACKER_MIL",
        "OPTICAL_FLOW_ROI", "TEMPLATE_MULTISCALE", "SUPERVISOR_MIL_FLOW"
    ) if algorithm in algorithms]
    if len(selected_algorithms) < 2:
        return None
    by_algorithm = {}
    human_measurable = set()
    for algorithm in selected_algorithms:
        values = {}
        for row in rows:
            if (row["algorithm"] != algorithm or
                    row["referencePointSemantics"] is None or
                    row["referenceStratum"] != stratum):
                continue
            key = (row["repetition"], row["athleteId"], row["frameIndex"])
            human_measurable.add(key)
            if row["predictionState"] == "TRACKED" and row["centerErrorPx"] is not None:
                values[key] = row
        by_algorithm[algorithm] = values
    common = set.intersection(*(set(values) for values in by_algorithm.values()))
    metrics = []
    for algorithm in selected_algorithms:
        values = [by_algorithm[algorithm][key] for key in sorted(common)]
        metrics.append({
            "algorithm": algorithm,
            "observations": len(values),
            "meanCenterErrorPx": mean_or_none(row["centerErrorPx"] for row in values),
            "meanNormalizedCenterError": mean_or_none(
                row["normalizedCenterError"] for row in values),
            "meanCompensatedDisplacementErrorPx": mean_or_none(
                row["compensatedDisplacementErrorPx"] for row in values),
        })
    return {
        "referenceStratum": stratum,
        "algorithms": selected_algorithms,
        "comparableOpportunities": len(common),
        "totalHumanMeasurableOpportunities": len(human_measurable),
        "metrics": metrics,
    }


def summarize_supervisor(predictions: list[dict]):
    supervisor_runs = [document for document in predictions
                       if document["run"]["algorithm"] == SUPERVISOR_ALGORITHM]
    if not supervisor_runs:
        return None
    decisions = [decision for document in supervisor_runs
                 for decision in document["supervision"]["decisions"]
                 if decision["frameIndex"] > 0]
    def flagged(value: str):
        return sum(value in decision["flags"] for decision in decisions)
    return {
        "runs": len(supervisor_runs),
        "evaluatedDecisions": len(decisions),
        "tracked": sum(decision["outputState"] == "TRACKED" for decision in decisions),
        "uncertain": sum(decision["outputState"] == "UNCERTAIN" for decision in decisions),
        "lost": sum(decision["outputState"] == "LOST" for decision in decisions),
        "abstained": sum(decision["outputState"] == "ABSTAINED" for decision in decisions),
        "verifierUnavailablePrimaryAccepted": flagged(
            "VERIFIER_UNAVAILABLE_PRIMARY_NOT_AUTOMATICALLY_REJECTED"),
        "backendDisagreementsAboveLimit": flagged(
            "BACKEND_DISAGREEMENT_ABOVE_EXPERIMENTAL_LIMIT"),
        "excessiveOverlaps": flagged("EXCESSIVE_PRIMARY_BOX_OVERLAP"),
        "possibleCrossings": flagged("POSSIBLE_IDENTITY_CROSSING"),
        "recoveriesRequiringHumanReview": flagged("RECOVERY_REQUIRES_HUMAN_REVIEW"),
    }


def evaluate(manifest: dict, trajectory_gold: dict, predictions: list[dict],
             prediction_meta: list[dict], trajectory_sha: str, manifest_sha: str,
             initialization: dict | None = None,
             initialization_sha: str | None = None):
    width = predictions[0]["lineage"]["width"]
    height = predictions[0]["lineage"]["height"]
    gold_by_frame = {
        frame["frameIndex"]: {record["athleteId"]: record for record in frame["records"]}
        for frame in trajectory_gold["frames"]
    }
    observations = []
    performance_by_run = {}
    algorithms = []
    for prediction in predictions:
        algorithm = prediction["run"]["algorithm"]
        repetition = prediction["run"]["repetition"]
        if algorithm not in algorithms:
            algorithms.append(algorithm)
        performance_by_run[(algorithm, repetition)] = prediction["run"]["performance"]
        track_by_id = {track["athleteId"]: track for track in prediction["tracks"]}
        camera = prediction["camera"]["estimates"]

        # Stabilized origins use frame 1, not frame 0, because the human frame-0
        # reference is a box rather than an independently marked TORSO_CENTER.
        origins = {}
        if initialization is not None:
            initialization_by_id = {athlete["athleteId"]: athlete
                                    for athlete in initialization["athletes"]}
            for athlete_id, track in track_by_id.items():
                human_initial = initialization_by_id[athlete_id]["initialPoint"]
                predicted_initial = prediction_point(track["points"][0], width, height)
                if human_initial is not None and predicted_initial is not None:
                    origins[athlete_id] = (
                        predicted_initial,
                        (human_initial["x"] * width, human_initial["y"] * height))
        cumulative = {
            stratum: {athlete_id: 0.0 for athlete_id in track_by_id}
            for stratum in ("INDEPENDENT_MANUAL", "CONFIRMED_REPEAT")
        }
        previous_pair = {
            "INDEPENDENT_MANUAL": {}, "CONFIRMED_REPEAT": {}
        }
        for frame_index in range(1, manifest["frameCount"]):
            human_records = gold_by_frame[frame_index]
            human_positions = {}
            for athlete_id, human in human_records.items():
                value, semantics = human_point(human, width, height)
                if value is not None:
                    human_positions[athlete_id] = (value, semantics)
            for athlete_id, track in track_by_id.items():
                human = human_records[athlete_id]
                stratum = reference_stratum(human)
                reference, reference_semantics = human_point(human, width, height)
                predicted_record = track["points"][frame_index]
                predicted = prediction_point(predicted_record, width, height)
                center_error = nce = compensated_error = displacement_error = cumulative_error = None
                suspicion = False
                suspicion_reason = None
                prediction_semantics = predicted_record["positionSemantics"]
                semantics_comparable = prediction_semantics == "TORSO_CENTER_TRACKED" and \
                    reference_semantics == "TORSO_CENTER"
                stabilized_pair = None
                if reference is not None and predicted is not None:
                    center_error = distance(predicted, reference)
                    nce = center_error / track["normalizationDiagonalPx"]
                    estimate = camera[frame_index]
                    if estimate["status"] != "ABSTAINED":
                        predicted_stable = apply_matrix(estimate["frameToFrame0"], predicted)
                        reference_stable = apply_matrix(estimate["frameToFrame0"], reference)
                        compensated_error = distance(predicted_stable, reference_stable)
                        stabilized_pair = (predicted_stable, reference_stable)
                        if athlete_id not in origins:
                            origins[athlete_id] = stabilized_pair
                        else:
                            origin_predicted, origin_reference = origins[athlete_id]
                            predicted_displacement = (
                                predicted_stable[0] - origin_predicted[0],
                                predicted_stable[1] - origin_predicted[1])
                            human_displacement = (
                                reference_stable[0] - origin_reference[0],
                                reference_stable[1] - origin_reference[1])
                            displacement_error = distance(predicted_displacement, human_displacement)
                    own_error = center_error
                    other = [(other_id, distance(predicted, value[0]))
                             for other_id, value in human_positions.items() if other_id != athlete_id]
                    if other:
                        nearest_id, nearest_distance = min(other, key=lambda item: item[1])
                        if algorithm == SUPERVISOR_ALGORITHM:
                            config = runner.FROZEN_CONFIG["identitySuspicion"]
                        else:
                            config = prediction["run"]["configuration"]["identitySuspicion"]
                        if (own_error >= track["normalizationDiagonalPx"] *
                                config["minimumOwnErrorInitialDiagonals"] and
                                nearest_distance < own_error * config["otherToOwnDistanceRatio"]):
                            suspicion = True
                            suspicion_reason = (
                                f"NEAREST_HUMAN_REFERENCE_{nearest_id}_AT_{nearest_distance:.3f}px_"
                                f"VS_OWN_{own_error:.3f}px")
                stratum_previous = previous_pair.get(stratum, {})
                if stabilized_pair is not None and athlete_id in stratum_previous:
                    previous_predicted, previous_reference = stratum_previous[athlete_id]
                    step_predicted = (stabilized_pair[0][0] - previous_predicted[0],
                                      stabilized_pair[0][1] - previous_predicted[1])
                    step_reference = (stabilized_pair[1][0] - previous_reference[0],
                                      stabilized_pair[1][1] - previous_reference[1])
                    cumulative[stratum][athlete_id] += distance(step_predicted, step_reference)
                    cumulative_error = cumulative[stratum][athlete_id]
                if stratum in previous_pair:
                    if stabilized_pair is not None:
                        previous_pair[stratum][athlete_id] = stabilized_pair
                    elif athlete_id in previous_pair[stratum]:
                        del previous_pair[stratum][athlete_id]

                observations.append({
                    "algorithm": algorithm, "repetition": repetition,
                    "athleteId": athlete_id, "frameIndex": frame_index,
                    "visibility": human["visibility"], "humanState": human["presence"],
                    "predictionState": predicted_record["state"],
                    "referenceObservationMethod": human["observationMethod"],
                    "referenceIndependentObservation": human["independentObservation"],
                    "referenceSourceFrameIndex": human["sourceFrameIndex"],
                    "referenceStratum": stratum,
                    "referencePointSemantics": reference_semantics,
                    "predictionPointSemantics": prediction_semantics,
                    "centerSemanticsComparable": semantics_comparable,
                    "centerErrorPx": None if center_error is None else round(center_error, 8),
                    "normalizedCenterError": None if nce is None else round(nce, 8),
                    "compensatedCenterErrorPx": None if compensated_error is None else round(compensated_error, 8),
                    "compensatedDisplacementErrorPx": None if displacement_error is None else round(displacement_error, 8),
                    "cumulativeTrajectoryErrorPx": None if cumulative_error is None else round(cumulative_error, 8),
                    "iou": None,
                    "identitySwitchSuspicion": suspicion,
                    "suspicionReason": suspicion_reason,
                })

    primary_stratum = "INDEPENDENT_MANUAL"
    repeat_stratum = "CONFIRMED_REPEAT"
    run_summaries = []
    for prediction in predictions:
        algorithm = prediction["run"]["algorithm"]
        repetition = prediction["run"]["repetition"]
        run_summaries.append(aggregate(
            observations, algorithm, repetition,
            [performance_by_run[(algorithm, repetition)]], stratum=primary_stratum))
    algorithm_summaries = []
    for algorithm in algorithms:
        per_run_nce = [summary["meanNormalizedCenterError"] for summary in run_summaries
                       if summary["algorithm"] == algorithm and
                       summary["meanNormalizedCenterError"] is not None]
        variability = statistics.pstdev(per_run_nce) if len(per_run_nce) > 1 else 0.0
        performances = [value for (name, _), value in performance_by_run.items() if name == algorithm]
        algorithm_summaries.append(aggregate(
            observations, algorithm, None, performances, variability,
            stratum=primary_stratum))

    athlete_summaries = [
        slice_aggregate(observations, algorithm, athlete_id=athlete_id,
                        stratum=primary_stratum)
        for algorithm in algorithms
        for athlete_id in [track["athleteId"] for track in predictions[0]["tracks"]]
    ]
    frame_summaries = [
        slice_aggregate(observations, algorithm, frame_index=frame_index,
                        stratum=primary_stratum)
        for algorithm in algorithms for frame_index in range(1, manifest["frameCount"])
    ]
    visibility_summaries = [
        visibility_aggregate(observations, algorithm, visibility, primary_stratum)
        for algorithm in algorithms
        for visibility in ("CLEAR", "PARTIAL", "HEAVILY_OCCLUDED")
    ]
    repeat_runs = [
        aggregate(observations, prediction["run"]["algorithm"],
                  prediction["run"]["repetition"],
                  [performance_by_run[(prediction["run"]["algorithm"],
                                       prediction["run"]["repetition"])]],
                  stratum=repeat_stratum)
        for prediction in predictions
    ]
    repeat_algorithms = []
    for algorithm in algorithms:
        repeat_per_run = [summary["meanNormalizedCenterError"] for summary in repeat_runs
                          if summary["algorithm"] == algorithm and
                          summary["meanNormalizedCenterError"] is not None]
        repeat_variability = (statistics.pstdev(repeat_per_run)
                              if len(repeat_per_run) > 1 else 0.0)
        performances = [value for (name, _), value in performance_by_run.items()
                        if name == algorithm]
        repeat_algorithms.append(aggregate(
            observations, algorithm, None, performances, repeat_variability,
            stratum=repeat_stratum))
    repeat_athletes = [
        slice_aggregate(observations, algorithm, athlete_id=athlete_id,
                        stratum=repeat_stratum)
        for algorithm in algorithms
        for athlete_id in [track["athleteId"] for track in predictions[0]["tracks"]]
    ]
    repeat_frames = [
        slice_aggregate(observations, algorithm, frame_index=frame_index,
                        stratum=repeat_stratum)
        for algorithm in algorithms for frame_index in range(1, manifest["frameCount"])
    ]
    repeat_visibilities = [
        visibility_aggregate(observations, algorithm, visibility, repeat_stratum)
        for algorithm in algorithms
        for visibility in ("CLEAR", "PARTIAL", "HEAVILY_OCCLUDED")
    ]
    operational = []
    for prediction in predictions:
        algorithm = prediction["run"]["algorithm"]
        repetition = prediction["run"]["repetition"]
        operational.append(operational_coverage(
            observations, algorithm, repetition,
            [performance_by_run[(algorithm, repetition)]]))
    for algorithm in algorithms:
        performances = [value for (name, _), value in performance_by_run.items()
                        if name == algorithm]
        operational.append(operational_coverage(
            observations, algorithm, None, performances))

    gold_counts = {"INDEPENDENT_MANUAL": 0, "CONFIRMED_REPEAT": 0,
                   "NON_MEASURABLE": 0}
    for frame in trajectory_gold["frames"][1:]:
        for record in frame["records"]:
            gold_counts[reference_stratum(record)] += 1
    caveats = [
        "Frame 0 initializes every tracker and is excluded from accuracy metrics.",
        "Later human references are TORSO_CENTER points; IoU is unavailable.",
        "Primary accuracy uses only independent MANUAL_OBSERVATION references; confirmed repeated centers are reported separately and never blended into primary accuracy.",
        "Identity-switch signals are geometric suspicions requiring visual confirmation, not proven switches.",
        "Three repetitions of one clip measure execution variability, not independent sport samples.",
        "This single DEVELOPMENT snap cannot establish generalization or tactical motion at T=0.",
    ]
    if initialization is None:
        caveats.insert(2, "Without a human frame-0 TORSO_CENTER sidecar, predictions use explicitly labeled BOX_GEOMETRIC_CENTER anchors and center semantics are not directly equivalent.")
        caveats.insert(3, "Compensated displacement is measured relative to frame 1 because frame 0 has no independent human torso point.")
    else:
        caveats.insert(2, "All methods use the same 22 human-confirmed frame-0 TORSO_CENTER points; frame 0 remains excluded from accuracy.")
        caveats.insert(3, "Compensated displacement uses the human frame-0 TORSO_CENTER as its common origin.")
    report = {
        "version": (STRATIFIED_MULTICLIP_REPORT_VERSION if trajectory_gold.get("version") ==
                    annotator.MULTICLIP_FINAL_VERSION else
                    (SEMANTIC_REPORT_VERSION if initialization is not None else REPORT_VERSION)),
        "datasetSplit": "DEVELOPMENT",
        "purpose": "OFFLINE_TRACKING_BENCHMARK_MEASUREMENT_ONLY",
        "status": "MEASURED_WITH_HUMAN_TRAJECTORY_REFERENCE",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "footballMotion": "NOT_EVALUATED",
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "sourceTrajectoryGoldSha256": trajectory_sha,
        "sourceManifestSha256": manifest_sha,
        "predictionInputs": prediction_meta,
        "frame0ExcludedFromAccuracy": True,
        "iouAvailability": "UNAVAILABLE_NO_LATER_HUMAN_BOXES",
        "referencePolicy": {
            "version": "VQC-7.3.4-REFERENCE-STRATIFICATION-01",
            "primaryAccuracyStratum": primary_stratum,
            "secondaryDiagnosticStratum": repeat_stratum,
            "combinedAccuracyPublished": False,
            "operationalCoverageUsesAllLaterOpportunities": True,
        },
        "goldReferenceCounts": {
            "laterFrameOpportunities": sum(gold_counts.values()),
            "independentManual": gold_counts[primary_stratum],
            "confirmedRepeat": gold_counts[repeat_stratum],
            "nonMeasurable": gold_counts["NON_MEASURABLE"],
        },
        "observations": observations,
        "operationalCoverage": operational,
        "runs": run_summaries,
        "algorithms": algorithm_summaries,
        "athletes": athlete_summaries,
        "frames": frame_summaries,
        "visibilities": visibility_summaries,
        "commonOpportunityComparison": common_opportunity_comparison(
            observations, algorithms, primary_stratum),
        "confirmedRepeatDiagnostics": {
            "runs": repeat_runs,
            "algorithms": repeat_algorithms,
            "athletes": repeat_athletes,
            "frames": repeat_frames,
            "visibilities": repeat_visibilities,
            "commonOpportunityComparison": common_opportunity_comparison(
                observations, algorithms, repeat_stratum),
        },
        "supervisorSummary": summarize_supervisor(predictions),
        "caveats": caveats,
    }
    if initialization is not None:
        report["sourceInitializationSha256"] = initialization_sha
        report["initializationPointSemantics"] = "HUMAN_TORSO_CENTER_22_OF_22"
    if trajectory_gold.get("version") == annotator.MULTICLIP_FINAL_VERSION:
        report["datasetContext"] = trajectory_gold["datasetContext"]
    return report


def load_frame_images(manifest_path: pathlib.Path, manifest: dict):
    base = runner.contracts.absolute_local_path(manifest_path).parent
    images = []
    for frame in manifest["frames"]:
        raw = runner.contracts.secure_read_bytes(
            base / frame["file"], allowed_root=base,
            expected_sha256=frame["sha256"], max_bytes=runner.MAX_JPEG_BYTES)
        image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Unable to reload frame for visualization")
        images.append(image)
    return images


def safe_label(value: str) -> str:
    return "".join(char if char.isalnum() or char in "-_" else "_" for char in value)


def summary_chart_height(algorithm_count: int) -> int:
    if not isinstance(algorithm_count, int) or isinstance(algorithm_count, bool) or \
            algorithm_count < 1:
        raise ValueError("Summary chart requires at least one algorithm")
    return max(720, 145 + algorithm_count * 115)


def create_summary_chart(summaries: list[dict]) -> np.ndarray:
    chart = np.full((summary_chart_height(len(summaries)), 1400, 3), 255,
                    dtype=np.uint8)
    cv2.putText(chart, "VQC 7.3.4 - primary independent-reference NCE and coverage",
                (35, 50), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (0, 0, 0), 2, cv2.LINE_AA)
    max_nce = max([item["meanNormalizedCenterError"] or 0 for item in summaries] + [0.01])
    for index, item in enumerate(summaries):
        y = 105 + index * 115
        label = item["algorithm"]
        cv2.putText(chart, label, (35, y + 23), cv2.FONT_HERSHEY_SIMPLEX,
                    0.55, (0, 0, 0), 1, cv2.LINE_AA)
        nce = item["meanNormalizedCenterError"] or 0
        coverage = item["coverage"] or 0
        cv2.rectangle(chart, (360, y), (360 + int(700 * nce / max_nce), y + 28),
                      (180, 70, 20), -1)
        cv2.rectangle(chart, (360, y + 40), (360 + int(700 * coverage), y + 68),
                      (30, 160, 40), -1)
        cv2.putText(chart, f"NCE {nce:.4f}", (1080, y + 22),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.52, (0, 0, 0), 1, cv2.LINE_AA)
        cv2.putText(chart, f"coverage {coverage:.3f}", (1080, y + 62),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.52, (0, 0, 0), 1, cv2.LINE_AA)
    return chart


def create_visuals(assets_dir: pathlib.Path, manifest_path: pathlib.Path, manifest: dict,
                   trajectory_gold: dict, predictions: list[dict], report: dict):
    assets_dir = runner.contracts.absolute_local_path(assets_dir)
    runner.contracts._assert_no_reparse_components(assets_dir.parent)
    if assets_dir.exists() or not assets_dir.parent.is_dir():
        raise ValueError("Assets directory must be a new path inside an existing directory")
    try:
        assets_dir.resolve(strict=False).relative_to(REPOSITORY_ROOT)
        raise ValueError("Benchmark assets must remain outside the Git repository")
    except ValueError as error:
        if str(error).endswith("outside the Git repository"):
            raise
    assets_dir.mkdir()
    runner.contracts._assert_no_reparse_components(assets_dir)
    images = load_frame_images(manifest_path, manifest)
    gold_by_frame = {
        frame["frameIndex"]: {record["athleteId"]: record for record in frame["records"]}
        for frame in trajectory_gold["frames"]
    }
    first_by_algorithm = {}
    for prediction in predictions:
        name = prediction["run"]["algorithm"]
        if name not in first_by_algorithm or prediction["run"]["repetition"] < \
                first_by_algorithm[name]["run"]["repetition"]:
            first_by_algorithm[name] = prediction
    for algorithm, prediction in first_by_algorithm.items():
        algorithm_dir = assets_dir / safe_label(algorithm.lower())
        algorithm_dir.mkdir()
        track_by_id = {track["athleteId"]: track for track in prediction["tracks"]}
        height, width = images[0].shape[:2]
        for frame_index in range(1, manifest["frameCount"]):
            canvas = images[frame_index].copy()
            for athlete_id, human in gold_by_frame[frame_index].items():
                reference, _ = human_point(human, width, height)
                predicted_record = track_by_id[athlete_id]["points"][frame_index]
                predicted = prediction_point(predicted_record, width, height)
                if reference is not None:
                    hp = (int(round(reference[0])), int(round(reference[1])))
                    stratum = reference_stratum(human)
                    reference_color = ((0, 220, 0) if stratum == "INDEPENDENT_MANUAL"
                                       else (0, 165, 255))
                    cv2.circle(canvas, hp, 5, reference_color, 2, cv2.LINE_AA)
                    cv2.putText(canvas, athlete_id, (hp[0] + 5, hp[1] - 5),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.35, reference_color, 1,
                                cv2.LINE_AA)
                if predicted is not None:
                    pp = (int(round(predicted[0])), int(round(predicted[1])))
                    cv2.drawMarker(canvas, pp, (255, 0, 255), cv2.MARKER_CROSS, 12, 2)
                    if reference is not None:
                        cv2.line(canvas, hp, pp, (0, 200, 255), 1, cv2.LINE_AA)
                elif reference is not None:
                    cv2.putText(canvas, predicted_record["state"], (hp[0] + 5, hp[1] + 12),
                                cv2.FONT_HERSHEY_SIMPLEX, 0.32, (0, 0, 255), 1, cv2.LINE_AA)
            cv2.rectangle(canvas, (0, 0), (width, 42), (0, 0, 0), -1)
            cv2.putText(canvas,
                        f"{algorithm} rep {prediction['run']['repetition']} frame {frame_index} | manual=green, repeated=orange, prediction=magenta",
                        (12, 27), cv2.FONT_HERSHEY_SIMPLEX, 0.62, (255, 255, 255), 1, cv2.LINE_AA)
            write_png(algorithm_dir / f"frame_{frame_index:03d}.png", canvas)

        trajectory = np.full_like(images[0], 245)
        for athlete_id, track in track_by_id.items():
            human_points, predicted_points = [], []
            for frame_index in range(1, manifest["frameCount"]):
                reference, _ = human_point(gold_by_frame[frame_index][athlete_id], width, height)
                predicted = prediction_point(track["points"][frame_index], width, height)
                if (reference is not None and
                        reference_stratum(gold_by_frame[frame_index][athlete_id]) ==
                        "INDEPENDENT_MANUAL"):
                    human_points.append((int(reference[0]), int(reference[1])))
                if predicted is not None:
                    predicted_points.append((int(predicted[0]), int(predicted[1])))
            if len(human_points) >= 2:
                cv2.polylines(trajectory, [np.asarray(human_points)], False, (0, 150, 0), 2, cv2.LINE_AA)
            if len(predicted_points) >= 2:
                cv2.polylines(trajectory, [np.asarray(predicted_points)], False, (180, 0, 180), 1, cv2.LINE_AA)
            if human_points:
                cv2.putText(trajectory, athlete_id, human_points[-1], cv2.FONT_HERSHEY_SIMPLEX,
                            0.32, (30, 30, 30), 1, cv2.LINE_AA)
        cv2.putText(trajectory, f"{algorithm}: GOLD manual independente verde, predicao magenta",
                    (15, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 0), 2, cv2.LINE_AA)
        write_png(assets_dir / f"trajectories-{safe_label(algorithm.lower())}.png", trajectory)

    summaries = report["algorithms"]
    write_png(assets_dir / "summary-metrics.png", create_summary_chart(summaries))

    scatter = np.full((760, 1200, 3), 255, dtype=np.uint8)
    left, top, right, bottom = 100, 80, 1120, 660
    cv2.line(scatter, (left, bottom), (right, bottom), (0, 0, 0), 2)
    cv2.line(scatter, (left, bottom), (left, top), (0, 0, 0), 2)
    max_error = max([item["meanNormalizedCenterError"] or 0 for item in summaries] + [0.01]) * 1.1
    colors = [(200, 60, 30), (40, 140, 30), (160, 40, 180), (30, 130, 210), (100, 100, 100)]
    for index, item in enumerate(summaries):
        coverage = item["coverage"] or 0
        error = item["meanNormalizedCenterError"] or 0
        x = left + int(coverage * (right - left))
        y = bottom - int(error / max_error * (bottom - top))
        color = colors[index % len(colors)]
        cv2.circle(scatter, (x, y), 8, color, -1, cv2.LINE_AA)
        cv2.putText(scatter, item["algorithm"], (min(x + 10, right - 260), max(top + 15, y - 8)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.42, color, 1, cv2.LINE_AA)
    cv2.putText(scatter, "Coverage", (540, 720), cv2.FONT_HERSHEY_SIMPLEX,
                0.7, (0, 0, 0), 2, cv2.LINE_AA)
    cv2.putText(scatter, "Mean NCE (lower is better)", (110, 45), cv2.FONT_HERSHEY_SIMPLEX,
                0.7, (0, 0, 0), 2, cv2.LINE_AA)
    cv2.putText(scatter, "Do not reward abstention without reporting coverage",
                (680, 45), cv2.FONT_HERSHEY_SIMPLEX, 0.48, (0, 0, 0), 1, cv2.LINE_AA)
    write_png(assets_dir / "error-vs-coverage.png", scatter)


def write_png(path: pathlib.Path, image: np.ndarray) -> None:
    ok, encoded = cv2.imencode(".png", image)
    if not ok:
        raise ValueError("Unable to encode benchmark PNG")
    runner.contracts.secure_create_bytes(path, encoded.tobytes())


def validate_new_output(path: pathlib.Path, suffix: str):
    output = runner.contracts.absolute_local_path(path)
    runner.contracts._assert_no_reparse_components(output.parent)
    if output.suffix.lower() != suffix or not output.parent.is_dir() or output.exists():
        raise ValueError(f"Output must be a new {suffix} path in an existing directory")
    try:
        output.relative_to(REPOSITORY_ROOT)
    except ValueError:
        return output
    raise ValueError("Benchmark output must remain outside the Git repository")


def validate_new_assets_dir(path: pathlib.Path) -> pathlib.Path:
    output = runner.contracts.absolute_local_path(path)
    runner.contracts._assert_no_reparse_components(output.parent)
    if output.exists() or not output.parent.is_dir():
        raise ValueError("Assets directory must be a new path inside an existing directory")
    try:
        output.relative_to(REPOSITORY_ROOT)
    except ValueError:
        return output
    raise ValueError("Benchmark assets must remain outside the Git repository")


def write_json(path: pathlib.Path, value: dict):
    encoded = (json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")
    runner.contracts.secure_create_bytes(path, encoded)


def write_csv(path: pathlib.Path, observations: list[dict]):
    fields = list(observations[0]) if observations else []
    output = io.StringIO(newline="")
    writer = csv.DictWriter(output, fieldnames=fields)
    writer.writeheader()
    writer.writerows(observations)
    runner.contracts.secure_create_bytes(path, ("\ufeff" + output.getvalue()).encode("utf-8"))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--coach-gold")
    parser.add_argument("--clip-anchor")
    parser.add_argument("--dataset-registry")
    parser.add_argument("--clip-id")
    parser.add_argument("--access-ledger")
    parser.add_argument("--actor")
    parser.add_argument("--unseal-authorization")
    parser.add_argument("--trajectory-gold", required=True)
    parser.add_argument("--initialization",
                        help="Required for semantic TORSO_CENTER/supervisor benchmarks")
    parser.add_argument("--predictions", required=True, nargs="+")
    parser.add_argument("--out-json", required=True)
    parser.add_argument("--out-csv", required=True)
    parser.add_argument("--assets-dir", required=True)
    args = parser.parse_args(argv)
    if bool(args.coach_gold) == bool(args.clip_anchor):
        parser.error("provide exactly one of --coach-gold or --clip-anchor")
    multiclip_fields = [args.dataset_registry, args.clip_id, args.access_ledger, args.actor]
    if args.clip_anchor and not all(multiclip_fields):
        parser.error("multiclip evaluation requires registry, clip ID, access ledger and actor")
    if args.coach_gold and any(multiclip_fields + [args.unseal_authorization]):
        parser.error("multiclip access arguments are not valid with historical COACH GOLD")
    try:
        manifest_path = pathlib.Path(args.manifest)
        source_path = pathlib.Path(args.clip_anchor or args.coach_gold)
        trajectory_path = pathlib.Path(args.trajectory_gold)
        # Validate every destination before recording authorized dataset access.
        # An invalid local output path must not create a misleading evaluation event.
        json_output = validate_new_output(pathlib.Path(args.out_json), ".json")
        csv_output = validate_new_output(pathlib.Path(args.out_csv), ".csv")
        assets = validate_new_assets_dir(pathlib.Path(args.assets_dir))
        if args.clip_anchor:
            runner.contracts.authorize_clip_operation(
                pathlib.Path(args.dataset_registry), pathlib.Path(args.access_ledger),
                clip_id=args.clip_id, actor=args.actor, operation="FINAL_EVALUATION",
                authorization_path=(pathlib.Path(args.unseal_authorization)
                                    if args.unseal_authorization else None))
        manifest, manifest_raw = read_json(manifest_path)
        trajectory, trajectory_raw = read_json(trajectory_path)
        runner.validate_manifest(manifest)
        canonical_manifest = manifest
        manifest_sha = sha256_bytes(manifest_raw)
        if args.clip_anchor:
            source, source_sha, roster, anchors, dataset_context = annotator.read_source_anchor(
                source_path, canonical_manifest)
            registry, registry_raw = runner.contracts.read_json(pathlib.Path(args.dataset_registry))
            runner.contracts.validate_dataset(registry)
            runner.contracts.validate_anchor_against_dataset(
                source, registry, sha256_bytes(registry_raw))
            source_kind = "CLIP_ANCHOR"
            if source["lineage"]["sourceManifestSha256"] != manifest_sha:
                raise ValueError("Clip-anchor manifest SHA-256 mismatch")
        else:
            source, source_sha, roster, anchors = annotator.read_source_gold(
                source_path, canonical_manifest)
            dataset_context = None
            source_kind = "COACH_GOLD"
        annotator.validate_trajectory_gold(
            trajectory, canonical_manifest, source_sha, manifest_sha, roster, anchors,
            source_kind, dataset_context)

        initialization = None
        initialization_sha = None
        if args.initialization:
            initialization_path = pathlib.Path(args.initialization)
            checked_manifest, initialization, _frames, initialization_sha = runner.load_inputs(
                manifest_path, initialization_path)
            expected_initialization_version = (runner.MULTICLIP_INITIALIZATION_VERSION
                                               if args.clip_anchor else runner.SEMANTIC_INITIALIZATION_VERSION)
            if checked_manifest != manifest or \
                    initialization["version"] != expected_initialization_version or \
                    any(athlete["initialPoint"] is None for athlete in initialization["athletes"]):
                raise ValueError("Semantic benchmark requires 22 human frame-0 TORSO_CENTER points")

        documents = []
        metadata = []
        seen_runs = set()
        for value in args.predictions:
            path = pathlib.Path(value)
            document, raw = read_json(path)
            validate_prediction(document, manifest, manifest_sha, trajectory, initialization_sha)
            run_key = (document["run"]["algorithm"], document["run"]["repetition"])
            if run_key in seen_runs:
                raise ValueError("Duplicate algorithm/repetition prediction input")
            seen_runs.add(run_key)
            documents.append(document)
            metadata.append({
                "fileName": path.name, "sha256": sha256_bytes(raw),
                "algorithm": document["run"]["algorithm"],
                "repetition": document["run"]["repetition"],
                "runId": document["run"]["runId"],
            })
        if not documents:
            raise ValueError("At least one prediction input is required")
        supervisor_documents = [document for document in documents
                                if document["run"]["algorithm"] == SUPERVISOR_ALGORITHM]
        if supervisor_documents and initialization is None:
            raise ValueError("Supervisor benchmark requires --initialization with human TORSO_CENTER points")
        input_hashes = {item["sha256"] for item in metadata}
        for document in supervisor_documents:
            supervision = document["supervision"]
            if (supervision["primaryPredictionSha256"] not in input_hashes or
                    supervision["verifierPredictionSha256"] not in input_hashes):
                raise ValueError("Supervisor inputs must be included as separately auditable predictions")
        report = evaluate(manifest, trajectory, documents, metadata,
                          sha256_bytes(trajectory_raw), manifest_sha,
                          initialization, initialization_sha)
        create_visuals(assets, manifest_path, manifest, trajectory, documents, report)
        write_json(json_output, report)
        write_csv(csv_output, report["observations"])
        print(json.dumps({
            "status": "COMPLETE", "json": str(json_output), "csv": str(csv_output),
            "assets": str(assets), "runs": len(report["runs"]),
            "observations": len(report["observations"]),
        }))
    except (ValueError, OSError, KeyError, TypeError, cv2.error) as error:
        parser.exit(1, "Tracking benchmark unavailable: " + str(error) + "\n")


if __name__ == "__main__":
    main()
