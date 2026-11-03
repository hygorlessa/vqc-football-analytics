#!/usr/bin/env python3
"""Audit frozen supervisor decisions against DEVELOPMENT references.

This tool joins already-generated prediction and benchmark JSON files. It does
not read images or video, run a tracker, fit a score, or select a threshold.
Human-reference errors are retained only as post-hoc diagnostic outcomes.
Authorized reads are appended to the existing local access ledger.
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import importlib.util
import io
import json
import math
import pathlib
import statistics
import sys
from collections import Counter, defaultdict


REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[1]
VERSION = "VQC-7.3.4-SUPERVISOR-RISK-DIAGNOSTIC-02"
REQUIRED_ALGORITHMS = ("TRACKER_MIL", "OPTICAL_FLOW_ROI", "SUPERVISOR_MIL_FLOW")
SUPERVISOR_ALGORITHM = "SUPERVISOR_MIL_FLOW"
PRIMARY_ALGORITHM = "TRACKER_MIL"
VERIFIER_ALGORITHM = "OPTICAL_FLOW_ROI"
MAX_JSON_BYTES = 20_000_000


def load_module(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load local VQC module: " + str(path))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


aggregator = load_module(
    "vqc_supervisor_risk_aggregate",
    REPOSITORY_ROOT / "scripts" / "summarize-multiclip-tracking-benchmark-offline.py")
supervisor = load_module(
    "vqc_supervisor_risk_runtime_contract",
    REPOSITORY_ROOT / "scripts" / "supervise-multiathlete-tracking-offline.py")
contracts = aggregator.contracts
runner = supervisor.runner


def selected_supervisor_policy(policy_version: str) -> dict:
    policies = {
        supervisor.CONFIG_VERSION: {
            "configurationVersion": supervisor.CONFIG_VERSION,
            "implementationVersion": supervisor.VERSION,
            "configuration": supervisor.SUPERVISOR_CONFIG,
            "hasInferenceRiskVector": False,
        },
        supervisor.RISK_CONFIG_VERSION: {
            "configurationVersion": supervisor.RISK_CONFIG_VERSION,
            "implementationVersion": supervisor.RISK_POLICY_VERSION,
            "configuration": supervisor.RISK_POLICY_CONFIG,
            "hasInferenceRiskVector": True,
        },
    }
    try:
        return policies[policy_version]
    except KeyError as error:
        raise ValueError("Unsupported frozen supervisor policy version") from error


def parse_clip_path(value: str) -> tuple[str, pathlib.Path]:
    clip_id, separator, path = value.partition("=")
    if not separator or not clip_id.strip() or not path.strip():
        raise argparse.ArgumentTypeError("value must use CLIP_ID=PATH")
    return clip_id.strip(), pathlib.Path(path.strip())


def new_output(path: pathlib.Path, suffix: str, *, directory: bool = False) -> pathlib.Path:
    resolved = contracts.absolute_local_path(path)
    parent = resolved.parent
    contracts._assert_no_reparse_components(parent)
    if not parent.is_dir() or resolved.exists():
        raise ValueError("Output must be new and its parent must already exist: " + str(resolved))
    try:
        resolved.relative_to(REPOSITORY_ROOT)
    except ValueError:
        pass
    else:
        raise ValueError("Diagnostic outputs must remain outside the Git repository")
    if directory:
        return resolved
    if resolved.suffix.lower() != suffix:
        raise ValueError("Output must use " + suffix + ": " + str(resolved))
    return resolved


def sha256_path(path: pathlib.Path) -> str:
    return contracts.sha256_bytes(contracts.secure_read_bytes(path, max_bytes=MAX_JSON_BYTES))


def read_json(path: pathlib.Path, *, allowed_root: pathlib.Path | None = None,
              expected_sha256: str | None = None) -> tuple[dict, bytes]:
    raw = contracts.secure_read_bytes(
        path, allowed_root=allowed_root, expected_sha256=expected_sha256,
        max_bytes=MAX_JSON_BYTES)
    try:
        value = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError("Invalid UTF-8 JSON: " + str(path)) from error
    if not isinstance(value, dict):
        raise ValueError("JSON root must be an object: " + str(path))
    return value, raw


def finite_number(value, label: str, *, minimum: float | None = None,
                  maximum: float | None = None) -> float:
    if (isinstance(value, bool) or not isinstance(value, (int, float)) or
            not math.isfinite(float(value))):
        raise ValueError(label + " must be finite")
    result = float(value)
    if minimum is not None and result < minimum:
        raise ValueError(label + " is below minimum")
    if maximum is not None and result > maximum:
        raise ValueError(label + " is above maximum")
    return result


def percentile(values: list[float], fraction: float) -> float | None:
    ordered = sorted(float(value) for value in values if value is not None and math.isfinite(value))
    if not ordered:
        return None
    if len(ordered) == 1:
        return round(ordered[0], 8)
    position = (len(ordered) - 1) * fraction
    low = math.floor(position)
    high = math.ceil(position)
    result = ordered[low] + (ordered[high] - ordered[low]) * (position - low)
    return round(result, 8)


def distribution(values) -> dict:
    finite = [float(value) for value in values
              if value is not None and math.isfinite(float(value))]
    return {
        "n": len(finite),
        "mean": round(statistics.fmean(finite), 8) if finite else None,
        "median": round(statistics.median(finite), 8) if finite else None,
        "p90": percentile(finite, 0.90),
        "max": round(max(finite), 8) if finite else None,
    }


def mean_or_none(values):
    finite = [float(value) for value in values
              if value is not None and math.isfinite(float(value))]
    return round(statistics.fmean(finite), 8) if finite else None


def validate_point_record(point: dict, frame_index: int, label: str) -> None:
    fields = {"frameIndex", "frameSha256", "timestampSeconds", "state", "position",
              "positionSemantics", "box", "confidenceDiagnostic", "reason"}
    states = {"TRACKED", "UNCERTAIN", "LOST", "OCCLUDED", "ABSTAINED"}
    if not isinstance(point, dict) or set(point) != fields or point.get("frameIndex") != frame_index:
        raise ValueError("Malformed " + label + " point")
    if point.get("state") not in states:
        raise ValueError("Unknown " + label + " state")
    if not isinstance(point.get("frameSha256"), str) or len(point["frameSha256"]) != 64:
        raise ValueError("Malformed " + label + " frame hash")
    finite_number(point.get("timestampSeconds"), label + " timestamp", minimum=0)
    confidence = point.get("confidenceDiagnostic")
    if confidence is not None:
        finite_number(confidence, label + " confidence", minimum=0, maximum=1)
    if not isinstance(point.get("reason"), str) or not point["reason"]:
        raise ValueError("Missing " + label + " reason")
    if point["state"] == "TRACKED":
        runner.validate_point(point.get("position"))
        runner.validate_box(point.get("box"))
        if point.get("positionSemantics") != "TORSO_CENTER_TRACKED":
            raise ValueError(label + " must use TORSO_CENTER_TRACKED")
    elif any(point.get(field) is not None for field in ("position", "positionSemantics", "box")):
        raise ValueError("Non-tracked " + label + " point contains coordinates")


def validate_observation(row: dict, key: tuple, expected_state: str) -> None:
    fields = {
        "algorithm", "repetition", "athleteId", "frameIndex", "visibility", "humanState",
        "predictionState", "referenceObservationMethod", "referenceIndependentObservation",
        "referenceSourceFrameIndex", "referenceStratum", "referencePointSemantics",
        "predictionPointSemantics", "centerSemanticsComparable", "centerErrorPx",
        "normalizedCenterError", "compensatedCenterErrorPx",
        "compensatedDisplacementErrorPx", "cumulativeTrajectoryErrorPx", "iou",
        "identitySwitchSuspicion", "suspicionReason",
    }
    if not isinstance(row, dict) or set(row) != fields:
        raise ValueError("Benchmark observation has an unexpected contract")
    if tuple(row[name] for name in ("algorithm", "repetition", "athleteId", "frameIndex")) != key:
        raise ValueError("Benchmark observation key mismatch")
    if row["frameIndex"] <= 0 or row["predictionState"] != expected_state:
        raise ValueError("Benchmark prediction state differs from frozen prediction")
    if row["humanState"] not in {"PRESENT", "OCCLUDED", "OUT_OF_FRAME", "UNCERTAIN"}:
        raise ValueError("Unknown human reference state")
    if row["referenceStratum"] not in {
            "INDEPENDENT_MANUAL", "CONFIRMED_REPEAT", "NON_MEASURABLE"}:
        raise ValueError("Unknown human reference stratum")
    if not isinstance(row["referenceIndependentObservation"], bool) or \
            not isinstance(row["centerSemanticsComparable"], bool) or \
            not isinstance(row["identitySwitchSuspicion"], bool):
        raise ValueError("Benchmark observation boolean fields are malformed")
    if row["referenceSourceFrameIndex"] is not None and (
            not isinstance(row["referenceSourceFrameIndex"], int) or
            row["referenceSourceFrameIndex"] < 0):
        raise ValueError("Benchmark source frame index is malformed")
    for field in ("centerErrorPx", "normalizedCenterError", "compensatedCenterErrorPx",
                  "compensatedDisplacementErrorPx", "cumulativeTrajectoryErrorPx"):
        if row[field] is not None:
            finite_number(row[field], "benchmark " + field, minimum=0)
    if row["iou"] is not None:
        finite_number(row["iou"], "benchmark iou", minimum=0, maximum=1)
    if row["referenceStratum"] == "INDEPENDENT_MANUAL" and (
            row["referenceObservationMethod"] != "MANUAL_OBSERVATION" or
            row["referenceIndependentObservation"] is not True or
            row["referenceSourceFrameIndex"] is not None or
            row["referencePointSemantics"] != "TORSO_CENTER"):
        raise ValueError("Independent reference provenance is inconsistent")
    if expected_state != "TRACKED" and any(row[field] is not None for field in (
            "centerErrorPx", "normalizedCenterError", "compensatedCenterErrorPx",
            "compensatedDisplacementErrorPx", "cumulativeTrajectoryErrorPx", "iou")):
        raise ValueError("Non-tracked benchmark observation contains error metrics")


def validate_prediction(document: dict, expected: dict, report: dict,
                        expected_algorithm: str,
                        expected_clip_anchor_sha256: str | None,
                        expected_supervisor_policy: dict) -> dict:
    is_supervisor = expected_algorithm == SUPERVISOR_ALGORITHM
    fields = {"version", "datasetSplit", "purpose", "automaticTacticalApproval",
              "canUseInTacticalAnalysis", "identityStatus", "inputPolicy",
              "sourceInitializationSha256", "lineage", "run", "camera", "tracks",
              "datasetContext"}
    if is_supervisor:
        fields.add("supervision")
    if not isinstance(document, dict) or set(document) != fields:
        raise ValueError("Prediction has an unexpected root contract")
    expected_purpose = ("OFFLINE_MULTIATHLETE_SUPERVISION_ONLY" if is_supervisor else
                        "OFFLINE_TRACKING_BENCHMARK_PREDICTIONS_ONLY")
    expected_policy = ("PRIMARY_AND_VERIFIER_PREDICTIONS_ONLY" if is_supervisor else
                       "MANIFEST_PIXELS_AND_FRAME_0_INITIALIZATION_ONLY")
    if (document.get("version") != runner.PREDICTIONS_VERSION or
            document.get("datasetSplit") != "DEVELOPMENT" or
            document.get("purpose") != expected_purpose or
            document.get("inputPolicy") != expected_policy or
            document.get("automaticTacticalApproval") is not False or
            document.get("canUseInTacticalAnalysis") is not False or
            document.get("identityStatus") != "INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0" or
            document.get("datasetContext") != report.get("datasetContext") or
            document.get("sourceInitializationSha256") != report.get("sourceInitializationSha256")):
        raise ValueError("Prediction contract, split or lineage does not match benchmark")
    lineage = document.get("lineage")
    if (not isinstance(lineage, dict) or
            lineage.get("sourceManifestSha256") != report.get("sourceManifestSha256") or
            (expected_clip_anchor_sha256 is not None and
             lineage.get("sourceClipAnchorSha256") != expected_clip_anchor_sha256)):
        raise ValueError("Prediction manifest/clip lineage mismatch")
    frame_count = lineage.get("frameCount")
    if not isinstance(frame_count, int) or not 3 <= frame_count <= 45:
        raise ValueError("Invalid prediction frame count")
    run = document.get("run")
    if (not isinstance(run, dict) or run.get("algorithm") != expected_algorithm or
            run.get("repetition") != expected.get("repetition") or
            run.get("runId") != expected.get("runId")):
        raise ValueError("Prediction run metadata does not match benchmark input")
    config = run.get("configuration")
    config_sha = run.get("configurationSha256")
    if config_sha != contracts.sha256_bytes(runner.canonical_json(config)):
        raise ValueError("Prediction configuration hash mismatch")
    if is_supervisor:
        if (run.get("implementationVersion") !=
                expected_supervisor_policy["implementationVersion"] or
                config != expected_supervisor_policy["configuration"]):
            raise ValueError(
                "Supervisor does not use the selected frozen policy implementation/configuration")
    elif (run.get("implementationVersion") != runner.IMPLEMENTATION_VERSION or
          config != runner.FROZEN_CONFIG):
        raise ValueError("Adapter does not use the frozen implementation/configuration")

    camera = document.get("camera")
    estimates = camera.get("estimates") if isinstance(camera, dict) else None
    if camera.get("model") != "PARTIAL_AFFINE_RANSAC" or not isinstance(estimates, list) or \
            len(estimates) != frame_count:
        raise ValueError("Malformed camera diagnostics")
    for index, estimate in enumerate(estimates):
        if (not isinstance(estimate, dict) or estimate.get("frameIndex") != index or
                estimate.get("status") not in {"IDENTITY", "ESTIMATED", "ABSTAINED"}):
            raise ValueError("Malformed camera estimate")

    tracks = document.get("tracks")
    if not isinstance(tracks, list) or len(tracks) != 22:
        raise ValueError("Prediction must contain 22 tracks")
    athlete_ids = [track.get("athleteId") for track in tracks]
    if len(set(athlete_ids)) != 22 or any(not isinstance(value, str) or not value for value in athlete_ids):
        raise ValueError("Prediction athlete IDs must be unique")
    point_map = {}
    for track in tracks:
        if not isinstance(track.get("sourceAnnotationId"), str) or not track["sourceAnnotationId"]:
            raise ValueError("Track source annotation ID is missing")
        runner.validate_box(track.get("initializationBox"))
        finite_number(track.get("normalizationDiagonalPx"), "normalization diagonal", minimum=0)
        points = track.get("points")
        if not isinstance(points, list) or len(points) != frame_count:
            raise ValueError("Track does not cover every frame")
        for frame_index, point in enumerate(points):
            validate_point_record(point, frame_index, expected_algorithm)
            point_map[(track["athleteId"], frame_index)] = point
    document["_diagnosticPointMap"] = point_map
    document["_diagnosticAthleteIds"] = athlete_ids
    return document


def recompute_frozen_supervisor(primary: dict, primary_sha: str, verifier: dict,
                                verifier_sha: str, fused: dict,
                                expected_supervisor_policy: dict,
                                initialization: dict | None = None) -> None:
    """Re-run only the pure fusion logic; this never reads pixels or later GOLD."""
    frame_count = primary["lineage"]["frameCount"]
    if initialization is None:
        initialization = {
            "version": runner.MULTICLIP_INITIALIZATION_VERSION,
            "lineage": primary["lineage"],
            "datasetContext": primary["datasetContext"],
            "athletes": [{
                "athleteId": track["athleteId"],
                "initialPoint": track["points"][0]["position"],
            } for track in primary["tracks"]],
        }
    if any(athlete["initialPoint"] is None for athlete in initialization["athletes"]):
        raise ValueError("Frame-0 semantic initialization is missing")
    recomputed = supervisor.supervise(
        {"frameCount": frame_count}, initialization,
        primary["sourceInitializationSha256"], primary, primary_sha, verifier, verifier_sha,
        expected_supervisor_policy["configuration"])
    if (recomputed["run"]["runId"] != fused["run"]["runId"] or
            recomputed["run"]["configurationSha256"] != fused["run"]["configurationSha256"] or
            recomputed["supervision"]["decisions"] != fused["supervision"]["decisions"] or
            recomputed["tracks"] != fused["tracks"]):
        raise ValueError("Frozen supervisor output cannot be reproduced from MIL/Flow inputs")


def validate_bundle(primary: dict, verifier: dict, fused: dict, report: dict,
                    observation_map: dict, repetition: int,
                    expected_supervisor_policy: dict) -> list[dict]:
    if (primary["_diagnosticAthleteIds"] != verifier["_diagnosticAthleteIds"] or
            primary["_diagnosticAthleteIds"] != fused["_diagnosticAthleteIds"] or
            primary["lineage"] != verifier["lineage"] or primary["lineage"] != fused["lineage"] or
            primary["camera"] != verifier["camera"] or primary["camera"] != fused["camera"]):
        raise ValueError("Supervisor bundle roster, lineage or camera diagnostics differ")
    supervision = fused.get("supervision")
    if (not isinstance(supervision, dict) or
            supervision.get("version") !=
            expected_supervisor_policy["implementationVersion"] or
            supervision.get("primaryAlgorithm") != PRIMARY_ALGORITHM or
            supervision.get("verifierAlgorithm") != VERIFIER_ALGORITHM or
            supervision.get("sourceInitializationSha256") != fused["sourceInitializationSha256"]):
        raise ValueError("Malformed supervisor diagnostics")
    decisions = supervision.get("decisions")
    frame_count = fused["lineage"]["frameCount"]
    athlete_ids = fused["_diagnosticAthleteIds"]
    if not isinstance(decisions, list) or len(decisions) != frame_count * 22:
        raise ValueError("Supervisor decision coverage is incomplete")
    decision_map = {}
    rows = []
    numeric_fields = ("backendDisagreementPx", "backendDisagreementInitialDiagonals",
                      "stabilizedStepInitialDiagonals", "maximumOtherPrimaryBoxIoU")
    for decision in decisions:
        expected_fields = {"athleteId", "frameIndex", "primaryState", "verifierState",
                           "outputState", *numeric_fields, "cameraStatus", "flags",
                           "identityCertified"}
        if expected_supervisor_policy["hasInferenceRiskVector"]:
            expected_fields.update({"policyDecision", "triggeredGuardrails", "riskVector"})
        if not isinstance(decision, dict) or set(decision) != expected_fields:
            raise ValueError("Malformed supervisor decision")
        key = (decision.get("athleteId"), decision.get("frameIndex"))
        if key in decision_map or key[0] not in athlete_ids or not isinstance(key[1], int) or \
                not 0 <= key[1] < frame_count:
            raise ValueError("Duplicate or invalid supervisor decision key")
        for field in numeric_fields:
            if decision[field] is not None:
                finite_number(decision[field], field, minimum=0,
                              maximum=1 if field == "maximumOtherPrimaryBoxIoU" else None)
        if (decision.get("identityCertified") is not False or
                not isinstance(decision.get("flags"), list) or not decision["flags"] or
                len(set(decision["flags"])) != len(decision["flags"])):
            raise ValueError("Supervisor decision flags/identity status are invalid")
        if expected_supervisor_policy["hasInferenceRiskVector"]:
            risk_vector = decision.get("riskVector")
            anchor_fields = {
                "ownDistanceInitialDiagonals", "nearestOtherDistanceInitialDiagonals",
                "nearestOtherAthleteId", "otherToOwnDistanceRatio",
                "ambiguousWithInitialAnchor",
            }
            if (decision.get("policyDecision") not in {
                    "HUMAN_INITIALIZATION", "ACCEPT_PRIMARY", "WITHHOLD_PRIMARY",
                    "NO_PRIMARY_OBSERVATION"} or
                    not isinstance(decision.get("triggeredGuardrails"), list) or
                    len(set(decision["triggeredGuardrails"])) !=
                    len(decision["triggeredGuardrails"]) or
                    not isinstance(risk_vector, dict) or
                    set(risk_vector) != {
                        "version", "eligibleAtInference", "primaryInitialAnchor",
                        "verifierInitialAnchor", "sharedNearestOtherAnchorId",
                        "commonModeAnchorAmbiguity", "recoveryReviewStatus"} or
                    risk_vector.get("version") != supervisor.RISK_VECTOR_VERSION or
                    risk_vector.get("eligibleAtInference") is not True or
                    not isinstance(risk_vector.get("primaryInitialAnchor"), dict) or
                    set(risk_vector["primaryInitialAnchor"]) != anchor_fields or
                    not isinstance(risk_vector.get("verifierInitialAnchor"), dict) or
                    set(risk_vector["verifierInitialAnchor"]) != anchor_fields or
                    not isinstance(risk_vector.get("commonModeAnchorAmbiguity"), bool)):
                raise ValueError("Malformed V2 inference risk decision")
        primary_point = primary["_diagnosticPointMap"][key]
        verifier_point = verifier["_diagnosticPointMap"][key]
        output_point = fused["_diagnosticPointMap"][key]
        if (decision["primaryState"] != primary_point["state"] or
                decision["verifierState"] != verifier_point["state"] or
                decision["outputState"] != output_point["state"] or
                decision["cameraStatus"] != fused["camera"]["estimates"][key[1]]["status"]):
            raise ValueError("Supervisor decision is inconsistent with its prediction bundle")
        if output_point["state"] == "TRACKED" and (
                output_point["position"] != primary_point["position"] or
                output_point["box"] != primary_point["box"]):
            raise ValueError("Accepted supervisor output must copy the primary candidate exactly")
        decision_map[key] = decision

        if key[1] == 0:
            continue
        observations = {}
        for algorithm in REQUIRED_ALGORITHMS:
            observation_key = (algorithm, repetition, key[0], key[1])
            observation = observation_map.get(observation_key)
            if observation is None:
                raise ValueError("Benchmark observation missing for supervisor decision")
            expected_state = {
                PRIMARY_ALGORITHM: primary_point["state"],
                VERIFIER_ALGORITHM: verifier_point["state"],
                SUPERVISOR_ALGORITHM: output_point["state"],
            }[algorithm]
            validate_observation(observation, observation_key, expected_state)
            observations[algorithm] = observation
        shared_reference_fields = (
            "visibility", "humanState", "referenceObservationMethod",
            "referenceIndependentObservation", "referenceSourceFrameIndex", "referenceStratum",
            "referencePointSemantics")
        if any(observations[algorithm][field] != observations[PRIMARY_ALGORITHM][field]
               for algorithm in (VERIFIER_ALGORITHM, SUPERVISOR_ALGORITHM)
               for field in shared_reference_fields):
            raise ValueError("Algorithms do not share the same human reference provenance")
        primary_error = observations[PRIMARY_ALGORITHM].get("normalizedCenterError")
        fused_error = observations[SUPERVISOR_ALGORITHM].get("normalizedCenterError")
        if output_point["state"] == "TRACKED" and primary_error != fused_error:
            raise ValueError("Supervisor changed primary coordinates on an accepted opportunity")
        estimate = fused["camera"]["estimates"][key[1]]
        reference = observations[PRIMARY_ALGORITHM]
        row = {
            "clipId": report["datasetContext"]["clipId"],
            "repetition": repetition,
            "athleteId": key[0],
            "frameIndex": key[1],
            "primaryState": decision["primaryState"],
            "verifierState": decision["verifierState"],
            "outputState": decision["outputState"],
            "functionalWithhold": decision["outputState"] != "TRACKED",
            "primaryConfidenceDiagnostic": primary_point["confidenceDiagnostic"],
            "verifierConfidenceDiagnostic": verifier_point["confidenceDiagnostic"],
            "primaryReason": primary_point["reason"],
            "verifierReason": verifier_point["reason"],
            "backendDisagreementPx": decision["backendDisagreementPx"],
            "backendDisagreementInitialDiagonals": decision[
                "backendDisagreementInitialDiagonals"],
            "stabilizedStepInitialDiagonals": decision["stabilizedStepInitialDiagonals"],
            "maximumOtherPrimaryBoxIoU": decision["maximumOtherPrimaryBoxIoU"],
            "cameraStatus": decision["cameraStatus"],
            "cameraFeatureCount": estimate.get("featureCount"),
            "cameraInlierCount": estimate.get("inlierCount"),
            "cameraInlierRatio": estimate.get("inlierRatio"),
            "cameraSpatialCoverage": estimate.get("spatialCoverage"),
            "cameraMedianResidualPx": estimate.get("medianResidualPx"),
            "cameraReason": estimate.get("reason"),
            "flags": list(decision["flags"]),
            "referenceStratum": reference.get("referenceStratum"),
            "referenceObservationMethod": reference.get("referenceObservationMethod"),
            "referenceIndependentObservation": reference.get("referenceIndependentObservation"),
            "referenceSourceFrameIndex": reference.get("referenceSourceFrameIndex"),
            "referencePointSemantics": reference.get("referencePointSemantics"),
            "humanState": reference.get("humanState"),
            "visibility": reference.get("visibility"),
            "primaryCenterErrorPx": reference.get("centerErrorPx"),
            "primaryNormalizedCenterError": primary_error,
            "primaryCompensatedDisplacementErrorPx": reference.get(
                "compensatedDisplacementErrorPx"),
            "verifierNormalizedCenterError": observations[VERIFIER_ALGORITHM].get(
                "normalizedCenterError"),
            "supervisorNormalizedCenterError": fused_error,
            "primaryIdentitySwitchSuspicion": reference.get("identitySwitchSuspicion"),
            "supervisorIdentitySwitchSuspicion": observations[SUPERVISOR_ALGORITHM].get(
                "identitySwitchSuspicion"),
        }
        rows.append(row)
    if set(decision_map) != {(athlete_id, frame_index) for athlete_id in athlete_ids
                             for frame_index in range(frame_count)}:
        raise ValueError("Supervisor decisions are not a complete athlete/frame bijection")
    return rows


def group_summary(rows: list[dict], key_name: str, key_value) -> dict:
    state_counts = Counter(row["outputState"] for row in rows)
    primary_candidates = [row for row in rows
                          if row["referenceStratum"] == "INDEPENDENT_MANUAL" and
                          row["primaryNormalizedCenterError"] is not None]
    return {
        key_name: key_value,
        "trialCount": len(rows),
        "uniqueOpportunities": len({(row["clipId"], row["athleteId"], row["frameIndex"])
                                    for row in rows}),
        "recordingSessions": len({row["recordingSessionId"] for row in rows}),
        "tracked": state_counts["TRACKED"],
        "uncertain": state_counts["UNCERTAIN"],
        "lost": state_counts["LOST"],
        "occluded": state_counts["OCCLUDED"],
        "abstained": state_counts["ABSTAINED"],
        "functionalWithholds": sum(row["functionalWithhold"] for row in rows),
        "independentReferenceTrials": sum(
            row["referenceStratum"] == "INDEPENDENT_MANUAL" for row in rows),
        "primaryCandidateNce": distribution(
            row["primaryNormalizedCenterError"] for row in primary_candidates),
        "backendDisagreementInitialDiagonals": distribution(
            row["backendDisagreementInitialDiagonals"] for row in rows),
        "stabilizedStepInitialDiagonals": distribution(
            row["stabilizedStepInitialDiagonals"] for row in rows),
    }


def grouped(rows: list[dict], field: str) -> list[dict]:
    buckets = defaultdict(list)
    for row in rows:
        buckets[row[field]].append(row)
    return [group_summary(buckets[value], field, value)
            for value in sorted(buckets, key=lambda value: str(value))]


def grouped_composite(rows: list[dict], fields: tuple[str, ...], label: str) -> list[dict]:
    buckets = defaultdict(list)
    for row in rows:
        buckets[tuple(row[field] for field in fields)].append(row)
    result = []
    for key in sorted(buckets, key=lambda value: tuple(str(item) for item in value)):
        summary = group_summary(buckets[key], label, "|".join(str(value) for value in key))
        summary.update(dict(zip(fields, key)))
        result.append(summary)
    return result


def flag_summaries(rows: list[dict]) -> list[dict]:
    flags = sorted({flag for row in rows for flag in row["flags"]})
    return [group_summary([row for row in rows if flag in row["flags"]], "flag", flag)
            for flag in flags]


def fixed_policy_diagnostic(rows: list[dict]) -> dict:
    eligible = [row for row in rows
                if row["referenceStratum"] == "INDEPENDENT_MANUAL" and
                row["primaryNormalizedCenterError"] is not None]
    retained = [row for row in eligible if row["outputState"] == "TRACKED"]
    withheld = [row for row in eligible if row["outputState"] != "TRACKED"]
    common_error_equal = all(row["primaryNormalizedCenterError"] ==
                             row["supervisorNormalizedCenterError"] for row in retained)
    return {
        "policy": "EXISTING_FROZEN_BOOLEAN_GUARDRAILS_ONLY",
        "evaluatedPrimaryCandidateTrials": len(eligible),
        "uniqueHumanOpportunities": len({(row["clipId"], row["athleteId"], row["frameIndex"])
                                         for row in eligible}),
        "retainedTrials": len(retained),
        "functionalWithholdTrials": len(withheld),
        "retainedCoverage": round(len(retained) / len(eligible), 8) if eligible else None,
        "retainedPrimaryCandidateNce": distribution(
            row["primaryNormalizedCenterError"] for row in retained),
        "withheldPrimaryCandidateNce": distribution(
            row["primaryNormalizedCenterError"] for row in withheld),
        "meanNceDifferenceWithheldMinusRetained": (
            round(statistics.fmean(row["primaryNormalizedCenterError"] for row in withheld) -
                  statistics.fmean(row["primaryNormalizedCenterError"] for row in retained), 8)
            if retained and withheld else None),
        "acceptedSupervisorAndPrimaryErrorsExactlyEqual": common_error_equal,
        "coordinateCorrectionPerformed": False,
        "interpretation": (
            "POST_GOLD_ASSOCIATION_ONLY: lower reported supervisor error is selection by "
            "withholding primary candidates, never coordinate correction."),
    }


def collapse_opportunities(rows: list[dict]) -> list[dict]:
    buckets = defaultdict(list)
    for row in rows:
        if row["referenceStratum"] != "INDEPENDENT_MANUAL":
            continue
        buckets[(row["clipId"], row["athleteId"], row["frameIndex"])].append(row)
    result = []
    for (clip_id, athlete_id, frame_index), values in sorted(buckets.items()):
        states = Counter(row["outputState"] for row in values)
        retained = [row["primaryNormalizedCenterError"] for row in values
                    if row["outputState"] == "TRACKED" and
                    row["primaryNormalizedCenterError"] is not None]
        withheld = [row["primaryNormalizedCenterError"] for row in values
                    if row["outputState"] != "TRACKED" and
                    row["primaryNormalizedCenterError"] is not None]
        if states["TRACKED"] == len(values):
            pattern = "ALWAYS_RETAINED"
        elif states["TRACKED"] == 0:
            pattern = "ALWAYS_WITHHELD"
        else:
            pattern = "MIXED_ACROSS_REPETITIONS"
        result.append({
            "clipId": clip_id, "athleteId": athlete_id, "frameIndex": frame_index,
            "recordingSessionId": values[0]["recordingSessionId"],
            "correlationGroupId": values[0]["correlationGroupId"],
            "repetitions": len(values), "outputStateCounts": dict(sorted(states.items())),
            "retentionPattern": pattern,
            "retentionRate": round(states["TRACKED"] / len(values), 8),
            "meanPrimaryCandidateNce": mean_or_none(
                row["primaryNormalizedCenterError"] for row in values),
            "maxPrimaryCandidateNce": max(
                (row["primaryNormalizedCenterError"] for row in values
                 if row["primaryNormalizedCenterError"] is not None), default=None),
            "meanRetainedPrimaryCandidateNce": mean_or_none(retained),
            "meanWithheldPrimaryCandidateNce": mean_or_none(withheld),
            "meanBackendDisagreementInitialDiagonals": mean_or_none(
                row["backendDisagreementInitialDiagonals"] for row in values),
            "primaryIdentitySwitchSuspicionInAnyRepetition": any(
                row["primaryIdentitySwitchSuspicion"] is True for row in values),
            "flagUnion": sorted({flag for row in values for flag in row["flags"]}),
        })
    return result


def validate_cross_repetition_references(rows: list[dict]) -> None:
    fields = (
        "visibility", "humanState", "referenceObservationMethod",
        "referenceIndependentObservation", "referenceSourceFrameIndex", "referenceStratum",
        "referencePointSemantics")
    buckets = defaultdict(list)
    for row in rows:
        buckets[(row["clipId"], row["athleteId"], row["frameIndex"])].append(row)
    for key, values in buckets.items():
        baseline = values[0]
        if any(row[field] != baseline[field] for row in values[1:] for field in fields):
            raise ValueError(
                "Human reference provenance differs across repetitions: " + repr(key))


def opportunity_summary(rows: list[dict], key_name: str, key_value) -> dict:
    patterns = Counter(row["retentionPattern"] for row in rows)
    return {
        key_name: key_value,
        "opportunities": len(rows),
        "recordingSessions": len({row["recordingSessionId"] for row in rows}),
        "alwaysRetained": patterns["ALWAYS_RETAINED"],
        "mixedAcrossRepetitions": patterns["MIXED_ACROSS_REPETITIONS"],
        "alwaysWithheld": patterns["ALWAYS_WITHHELD"],
        "meanRetentionRate": mean_or_none(row["retentionRate"] for row in rows),
        "meanCandidateNcePerOpportunity": distribution(
            row["meanPrimaryCandidateNce"] for row in rows),
        "opportunitiesWithPostGoldIdentitySuspicion": sum(
            row["primaryIdentitySwitchSuspicionInAnyRepetition"] for row in rows),
    }


def grouped_opportunities(rows: list[dict], fields: tuple[str, ...], label: str) -> list[dict]:
    buckets = defaultdict(list)
    for row in rows:
        buckets[tuple(row[field] for field in fields)].append(row)
    result = []
    for key in sorted(buckets, key=lambda value: tuple(str(item) for item in value)):
        summary = opportunity_summary(
            buckets[key], label, "|".join(str(value) for value in key))
        summary.update(dict(zip(fields, key)))
        result.append(summary)
    return result


def recovery_chains(rows: list[dict]) -> dict:
    buckets = defaultdict(list)
    for row in rows:
        buckets[(row["clipId"], row["repetition"], row["athleteId"])].append(row)
    episodes = 0
    recovery_flagged = 0
    longest = 0
    for values in buckets.values():
        consecutive = 0
        inside = False
        for row in sorted(values, key=lambda item: item["frameIndex"]):
            has_recovery = "RECOVERY_REQUIRES_HUMAN_REVIEW" in row["flags"]
            if has_recovery:
                recovery_flagged += 1
                consecutive += 1
                if not inside:
                    episodes += 1
                    inside = True
                longest = max(longest, consecutive)
            else:
                consecutive = 0
                inside = False
    return {
        "episodes": episodes,
        "recoveryFlaggedDecisions": recovery_flagged,
        "longestConsecutiveRecoveryFlagChain": longest,
        "humanReviewInputExistsInCurrentSupervisor": False,
        "interpretation": (
            "A prior non-TRACKED output can keep triggering recovery review; this diagnostic "
            "does not alter that production-experimental behavior."),
    }


def compact_error_row(row: dict) -> dict:
    return {key: row[key] for key in (
        "clipId", "recordingSessionId", "repetition", "athleteId", "frameIndex",
        "outputState", "primaryNormalizedCenterError", "verifierNormalizedCenterError",
        "backendDisagreementInitialDiagonals", "stabilizedStepInitialDiagonals",
        "maximumOtherPrimaryBoxIoU", "primaryIdentitySwitchSuspicion", "flags")}


def risk_feature_specification() -> dict:
    return {
        "status": "FEATURE_VECTOR_SPECIFICATION_ONLY_NO_SCORE_OR_THRESHOLD",
        "availability": "INFERENCE_TIME_BEFORE_ANY_LATER_FRAME_GOLD",
        "candidateFeatures": [
            {"name": "primaryState", "source": "supervision.decisions"},
            {"name": "verifierState", "source": "supervision.decisions"},
            {"name": "backendDisagreementInitialDiagonals", "source": "supervision.decisions"},
            {"name": "stabilizedStepInitialDiagonals", "source": "supervision.decisions"},
            {"name": "maximumOtherPrimaryBoxIoU", "source": "supervision.decisions"},
            {"name": "possibleIdentityCrossing", "source": "supervision.decisions.flags"},
            {"name": "recoveryAfterNonTrackedState", "source": "supervision.decisions.flags"},
            {"name": "cameraStatus", "source": "supervision.decisions"},
            {"name": "cameraInlierRatio", "source": "prediction.camera.estimates"},
            {"name": "cameraSpatialCoverage", "source": "prediction.camera.estimates"},
            {"name": "cameraMedianResidualPx", "source": "prediction.camera.estimates"},
            {"name": "verifierConfidenceDiagnostic", "source": "OPTICAL_FLOW_ROI point",
             "missingness": "NULL_WHEN_VERIFIER_NOT_TRACKED"},
        ],
        "knownUnavailableSignal": (
            "TRACKER_MIL confidenceDiagnostic is null; the supervisor has no appearance/ReID "
            "evidence and does not read pixels."),
        "compositeFormula": None,
        "weights": None,
        "thresholds": None,
        "selectionRule": None,
        "nextGate": (
            "Freeze any future formula and missingness policy on DEVELOPMENT, then evaluate it "
            "on a separate untouched protocol; do not reuse this post-GOLD audit as validation."),
    }


def evaluation_only_fields() -> list[str]:
    return [
        "visibility", "humanState", "referenceObservationMethod",
        "referenceIndependentObservation", "referenceSourceFrameIndex", "referenceStratum",
        "referencePointSemantics", "centerErrorPx", "normalizedCenterError",
        "compensatedCenterErrorPx", "compensatedDisplacementErrorPx",
        "cumulativeTrajectoryErrorPx", "identitySwitchSuspicion", "suspicionReason",
    ]


def build_diagnostic(dataset_path: pathlib.Path,
                     report_specs: list[tuple[str, pathlib.Path]],
                     prediction_specs: list[tuple[str, pathlib.Path]],
                     source_registry_specs: list[tuple[str, pathlib.Path]],
                     ledger_path: pathlib.Path, actor: str,
                     authorization_path: pathlib.Path | None = None,
                     policy_version: str | None = None,
                     initialization_specs: list[tuple[str, pathlib.Path]] | None = None
                     ) -> tuple[dict, list[dict]]:
    if policy_version is None:
        raise ValueError("Explicit supervisor policy version is required")
    expected_supervisor_policy = selected_supervisor_policy(policy_version)
    dataset, registry_raw = contracts.read_json(dataset_path)
    contracts.validate_dataset(dataset)
    registry_sha = contracts.sha256_bytes(registry_raw)
    clips = {clip["clipId"]: clip for clip in dataset["clips"]}
    videos = {video["videoId"]: video for video in dataset["videos"]}
    reports = dict(report_specs)
    prediction_dirs = dict(prediction_specs)
    source_registries = dict(source_registry_specs)
    initialization_specs = [] if initialization_specs is None else initialization_specs
    initializations = dict(initialization_specs)
    if (len(reports) != len(report_specs) or len(prediction_dirs) != len(prediction_specs) or
            len(source_registries) != len(source_registry_specs) or
            len(initializations) != len(initialization_specs)):
        raise ValueError("Duplicate clip specification")
    if set(reports) != set(prediction_dirs):
        raise ValueError("Each report requires exactly one prediction directory")
    if not set(source_registries).issubset(reports):
        raise ValueError("Source registry provided without a matching report")
    if not set(initializations).issubset(reports):
        raise ValueError("Initialization provided without a matching report")
    if (expected_supervisor_policy["hasInferenceRiskVector"] and
            set(initializations) != set(reports)):
        raise ValueError(
            "V2 reproduction requires the exact initialization for every clip")
    if not reports:
        raise ValueError("At least one DEVELOPMENT clip is required")
    for clip_id in reports:
        clip = clips.get(clip_id)
        if clip is None:
            raise ValueError("Unknown clip: " + clip_id)
        if clip["split"] != "POLICY_DEVELOPMENT":
            raise ValueError("Risk diagnosis is restricted to POLICY_DEVELOPMENT clips")

    loaded_rows = []
    report_inputs = []
    frozen_supervisor_configs = set()
    frame_counts = {}
    for clip_id in sorted(reports):
        # This authorization is intentionally performed before any indirect result read.
        contracts.authorize_clip_operation(
            dataset_path, ledger_path, clip_id=clip_id, actor=actor,
            operation="AGGREGATION", authorization_path=authorization_path)
        report_document, report_raw = contracts.read_json(reports[clip_id])
        report, container_version, metric_payload = aggregator.unwrap_benchmark_report(
            report_document)
        initialization = None
        initialization_raw = None
        if clip_id in initializations:
            initialization, initialization_raw = read_json(
                initializations[clip_id],
                expected_sha256=report.get("sourceInitializationSha256"))
            runner.validate_initialization(initialization)
            if (initialization.get("version") != runner.MULTICLIP_INITIALIZATION_VERSION or
                    initialization.get("datasetContext") != report.get("datasetContext")):
                raise ValueError("Initialization contract/context does not match benchmark")
        expected_clip_anchor_sha = report_document.get("sourceClipAnchorSha256")
        if (not isinstance(expected_clip_anchor_sha, str) or
                len(expected_clip_anchor_sha) != 64 or
                any(character not in "0123456789abcdef"
                    for character in expected_clip_anchor_sha)):
            raise ValueError("Risk diagnosis requires explicit clip-anchor SHA-256 lineage")
        if report.get("version") != aggregator.STRATIFIED_REPORT_VERSION:
            raise ValueError("Risk diagnosis requires stratified -02 benchmark evidence")
        source_registry_path = source_registries.get(clip_id, dataset_path)
        if source_registry_path == dataset_path:
            source_dataset, source_registry_sha = dataset, registry_sha
        else:
            source_dataset, source_raw = contracts.read_json(source_registry_path)
            contracts.validate_dataset(source_dataset)
            source_registry_sha = contracts.sha256_bytes(source_raw)
            aggregator.validate_append_only_registry_snapshot(source_dataset, dataset, clip_id)
        source_clip = next((item for item in source_dataset["clips"]
                            if item["clipId"] == clip_id), None)
        if source_clip is None:
            raise ValueError("Source registry does not contain clip: " + clip_id)
        aggregator.validate_report(report, source_clip, source_dataset, source_registry_sha)
        policy = report.get("referencePolicy")
        if (policy.get("primaryAccuracyStratum") != "INDEPENDENT_MANUAL" or
                policy.get("combinedAccuracyPublished") is not False or
                report.get("frame0ExcludedFromAccuracy") is not True):
            raise ValueError("Benchmark reference policy is unsafe for risk diagnosis")

        observation_map = {}
        for row in report["observations"]:
            key = (row["algorithm"], row["repetition"], row["athleteId"], row["frameIndex"])
            if key in observation_map:
                raise ValueError("Duplicate benchmark observation")
            observation_map[key] = row
        raw_inputs = report.get("predictionInputs", [])
        input_keys = [(item.get("algorithm"), item.get("repetition"))
                      for item in raw_inputs if isinstance(item, dict)]
        if len(input_keys) != len(raw_inputs) or len(set(input_keys)) != len(input_keys):
            raise ValueError("Benchmark prediction inputs contain malformed or duplicate keys")
        inputs = {key: item for key, item in zip(input_keys, raw_inputs)}
        repetitions_by_algorithm = {
            algorithm: {repetition for input_algorithm, repetition in inputs
                        if input_algorithm == algorithm}
            for algorithm in REQUIRED_ALGORITHMS
        }
        if (not repetitions_by_algorithm[SUPERVISOR_ALGORITHM] or
                len({frozenset(values) for values in repetitions_by_algorithm.values()}) != 1):
            raise ValueError("Benchmark lacks a complete MIL/Flow/Supervisor bundle")
        repetitions = sorted(repetitions_by_algorithm[SUPERVISOR_ALGORITHM])
        observed_repetitions = {
            algorithm: {row["repetition"] for row in report["observations"]
                        if row["algorithm"] == algorithm}
            for algorithm in REQUIRED_ALGORITHMS
        }
        if any(observed_repetitions[algorithm] != set(repetitions)
               for algorithm in REQUIRED_ALGORITHMS):
            raise ValueError("Prediction inputs and observation repetitions are not bijective")
        prediction_dir = contracts.absolute_local_path(prediction_dirs[clip_id])
        contracts._assert_no_reparse_components(prediction_dir)
        if not prediction_dir.is_dir():
            raise ValueError("Prediction directory does not exist: " + str(prediction_dir))

        clip_prediction_inputs = []
        for repetition in repetitions:
            documents = {}
            raw_hashes = {}
            for algorithm in REQUIRED_ALGORITHMS:
                expected = inputs[(algorithm, repetition)]
                file_name = expected.get("fileName")
                if (not isinstance(file_name, str) or pathlib.PurePath(file_name).name != file_name or
                        pathlib.Path(file_name).suffix.lower() != ".json"):
                    raise ValueError("Unsafe benchmark prediction filename")
                path = prediction_dir / file_name
                document, raw = read_json(
                    path, allowed_root=prediction_dir, expected_sha256=expected.get("sha256"))
                documents[algorithm] = validate_prediction(
                    document, expected, report, algorithm, expected_clip_anchor_sha,
                    expected_supervisor_policy)
                raw_hashes[algorithm] = contracts.sha256_bytes(raw)
                clip_prediction_inputs.append({
                    "algorithm": algorithm, "repetition": repetition,
                    "fileName": file_name, "sha256": raw_hashes[algorithm],
                    "runId": expected["runId"],
                })
            fused = documents[SUPERVISOR_ALGORITHM]
            if (fused["supervision"].get("primaryPredictionSha256") != raw_hashes[PRIMARY_ALGORITHM] or
                    fused["supervision"].get("verifierPredictionSha256") != raw_hashes[VERIFIER_ALGORITHM]):
                raise ValueError("Supervisor input hashes do not bind the MIL/Flow files")
            if initialization is not None:
                expected_athletes = [{
                    "athleteId": athlete["athleteId"],
                    "sourceAnnotationId": athlete["sourceAnnotationId"],
                    "initializationBox": athlete["box"],
                } for athlete in initialization["athletes"]]
                actual_athletes = [{
                    "athleteId": track["athleteId"],
                    "sourceAnnotationId": track["sourceAnnotationId"],
                    "initializationBox": track["initializationBox"],
                } for track in documents[PRIMARY_ALGORITHM]["tracks"]]
                if (initialization["lineage"] != documents[PRIMARY_ALGORITHM]["lineage"] or
                        expected_athletes != actual_athletes):
                    raise ValueError("Initialization lineage/roster does not bind prediction")
            recompute_frozen_supervisor(
                documents[PRIMARY_ALGORITHM], raw_hashes[PRIMARY_ALGORITHM],
                documents[VERIFIER_ALGORITHM], raw_hashes[VERIFIER_ALGORITHM], fused,
                expected_supervisor_policy, initialization)
            frozen_supervisor_configs.add(fused["run"]["configurationSha256"])
            frame_counts[clip_id] = fused["lineage"]["frameCount"]
            rows = validate_bundle(documents[PRIMARY_ALGORITHM], documents[VERIFIER_ALGORITHM],
                                   fused, report, observation_map, repetition,
                                   expected_supervisor_policy)
            video = videos[clips[clip_id]["videoId"]]
            for row in rows:
                row.update({
                    "recordingSessionId": video["recordingSessionId"],
                    "correlationGroupId": clips[clip_id]["correlationGroupId"],
                    "cameraView": clips[clip_id]["camera"]["view"],
                })
            loaded_rows.extend(rows)
        report_inputs.append({
            "clipId": clip_id,
            "reportFileName": reports[clip_id].name,
            "reportSha256": contracts.sha256_bytes(report_raw),
            "containerVersion": container_version,
            "metricPayload": metric_payload,
            "metricPayloadCanonicalSha256": contracts.sha256_bytes(
                contracts.canonical_json(report)),
            "initializationInput": None if initialization_raw is None else {
                "fileName": initializations[clip_id].name,
                "sha256": contracts.sha256_bytes(initialization_raw),
            },
            "lineage": {
                "sourceTrajectoryCalibrationSha256": report_document.get(
                    "sourceTrajectoryCalibrationSha256"),
                "sourceTrajectoryGoldSha256": report.get("sourceTrajectoryGoldSha256"),
                "sourceManifestSha256": report.get("sourceManifestSha256"),
                "sourceClipAnchorSha256": expected_clip_anchor_sha,
                "sourceInitializationSha256": report.get("sourceInitializationSha256"),
            },
            "sourceRegistryFileName": source_registry_path.name,
            "sourceRegistrySha256": source_registry_sha,
            "predictionDirectoryName": prediction_dir.name,
            "predictionInputs": sorted(clip_prediction_inputs,
                                       key=lambda row: (row["repetition"], row["algorithm"])),
        })
    if len(frozen_supervisor_configs) != 1:
        raise ValueError("Mixed supervisor configurations are not comparable")
    validate_cross_repetition_references(loaded_rows)

    independent_rows = [row for row in loaded_rows
                        if row["referenceStratum"] == "INDEPENDENT_MANUAL"]
    accepted = [row for row in independent_rows if row["outputState"] == "TRACKED" and
                row["primaryNormalizedCenterError"] is not None]
    withheld = [row for row in independent_rows if row["outputState"] != "TRACKED" and
                 row["primaryNormalizedCenterError"] is not None]
    top_accepted = sorted(accepted, key=lambda row: row["primaryNormalizedCenterError"],
                          reverse=True)[:25]
    top_withheld = sorted(withheld, key=lambda row: row["primaryNormalizedCenterError"],
                          reverse=True)
    wrong_agreement = [row for row in accepted
                       if "BACKENDS_WITHIN_EXPERIMENTAL_DISAGREEMENT_LIMIT" in row["flags"]]
    verifier_unavailable = [row for row in accepted
                            if "VERIFIER_UNAVAILABLE_PRIMARY_NOT_AUTOMATICALLY_REJECTED"
                            in row["flags"]]
    identity_suspicions = [row for row in independent_rows
                           if row["primaryIdentitySwitchSuspicion"] is True]
    collapsed = collapse_opportunities(loaded_rows)
    largest_opportunity_errors = sorted(
        (row for row in collapsed if row["meanPrimaryCandidateNce"] is not None),
        key=lambda row: row["meanPrimaryCandidateNce"], reverse=True)[:25]

    ledger, ledger_raw = contracts.read_json(ledger_path)
    contracts.validate_ledger(ledger)
    if (ledger["datasetId"] != dataset["datasetId"] or
            ledger["splitAssignmentSha256"] != dataset["assignment"]["sha256"]):
        raise ValueError("Access ledger does not match the frozen dataset")
    document = {
        "version": VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": "OFFLINE_POST_GOLD_SUPERVISOR_RISK_DIAGNOSTIC_ONLY",
        "status": "DESCRIPTIVE_ONLY_NO_SCORE_OR_THRESHOLD_SELECTED",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "footballMotion": "NOT_EVALUATED",
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "datasetId": dataset["datasetId"],
        "sourceDatasetRegistrySha256": registry_sha,
        "splitAssignmentSha256": dataset["assignment"]["sha256"],
        "sourceAccessLedgerSha256AfterAuthorization": contracts.sha256_bytes(ledger_raw),
        "accessLedgerStatus": ledger["independenceStatus"],
        "accessControl": {
            "operation": "AGGREGATION",
            "authorizedReadEventsAppended": len(report_inputs),
            "ledgerMutationExpected": True,
            "reason": "Append-only audit trail for indirect DEVELOPMENT-result access.",
        },
        "sourceCode": {
            "diagnosticSha256": sha256_path(pathlib.Path(__file__)),
            "supervisorSha256": sha256_path(
                REPOSITORY_ROOT / "scripts" / "supervise-multiathlete-tracking-offline.py"),
            "evaluatorSha256": sha256_path(
                REPOSITORY_ROOT / "scripts" / "evaluate-trajectory-tracking-offline.py"),
            "aggregatorSha256": sha256_path(
                REPOSITORY_ROOT / "scripts" /
                "summarize-multiclip-tracking-benchmark-offline.py"),
        },
        "reportInputs": report_inputs,
        "reconciliation": {
            "clips": len(report_inputs),
            "recordingSessions": len({row["recordingSessionId"] for row in loaded_rows}),
            "laterFrameDecisionTrials": len(loaded_rows),
            "expectedLaterFrameDecisionTrials": sum(
                (frame_counts[clip_id] - 1) * 22 *
                len({row["repetition"] for row in loaded_rows if row["clipId"] == clip_id})
                for clip_id in frame_counts),
            "independentReferenceTrials": len(independent_rows),
            "uniqueIndependentReferenceOpportunities": len({
                (row["clipId"], row["athleteId"], row["frameIndex"])
                for row in independent_rows}),
            "stateMismatches": 0,
            "acceptedCoordinateMismatches": 0,
            "frame0IncludedInAccuracy": False,
        },
        "operational": {
            "overall": group_summary(loaded_rows, "scope", "ALL_POLICY_DEVELOPMENT"),
            "byClip": grouped(loaded_rows, "clipId"),
            "byRecordingSession": grouped(loaded_rows, "recordingSessionId"),
            "byClipAthlete": grouped_composite(
                loaded_rows, ("clipId", "athleteId"), "clipAthleteId"),
            "byClipFrame": grouped_composite(
                loaded_rows, ("clipId", "frameIndex"), "clipFrameId"),
            "recoveryPersistence": recovery_chains(loaded_rows),
        },
        "postGoldDiagnostic": {
            "referencePolicy": "INDEPENDENT_MANUAL_ONLY",
            "opportunityLevelPrimary": {
                "overall": opportunity_summary(
                    collapsed, "scope", "ALL_UNIQUE_HUMAN_OPPORTUNITIES"),
                "byClip": grouped_opportunities(collapsed, ("clipId",), "clipId"),
                "byRecordingSession": grouped_opportunities(
                    collapsed, ("recordingSessionId",), "recordingSessionId"),
                "byClipAthlete": grouped_opportunities(
                    collapsed, ("clipId", "athleteId"), "clipAthleteId"),
                "byClipFrame": grouped_opportunities(
                    collapsed, ("clipId", "frameIndex"), "clipFrameId"),
                "largestMeanErrors": largest_opportunity_errors,
                "opportunities": collapsed,
            },
            "repeatabilityTrialLevel": {
                "fixedPolicyOperatingPoint": fixed_policy_diagnostic(loaded_rows),
                "byClip": grouped(independent_rows, "clipId"),
                "byRecordingSession": grouped(independent_rows, "recordingSessionId"),
                "byClipAthlete": grouped_composite(
                    independent_rows, ("clipId", "athleteId"), "clipAthleteId"),
                "byClipFrame": grouped_composite(
                    independent_rows, ("clipId", "frameIndex"), "clipFrameId"),
                "byOutputState": grouped(independent_rows, "outputState"),
                "byFlag": flag_summaries(independent_rows),
                "largestRetainedPrimaryErrors": [
                    compact_error_row(row) for row in top_accepted],
                "functionalWithholds": [compact_error_row(row) for row in top_withheld],
                "acceptedWithinDisagreementGuardrail": {
                    "trials": len(wrong_agreement),
                    "primaryCandidateNce": distribution(
                        row["primaryNormalizedCenterError"] for row in wrong_agreement),
                    "interpretation": (
                        "Agreement is not identity evidence; common-mode failures remain possible."),
                },
                "acceptedWithVerifierUnavailable": {
                    "trials": len(verifier_unavailable),
                    "primaryCandidateNce": distribution(
                        row["primaryNormalizedCenterError"] for row in verifier_unavailable),
                },
                "identitySwitchSuspicionAudit": {
                    "primarySuspicionTrials": len(identity_suspicions),
                    "withheldBySupervisor": sum(row["outputState"] != "TRACKED"
                                                 for row in identity_suspicions),
                    "retainedBySupervisor": sum(row["outputState"] == "TRACKED"
                                                 for row in identity_suspicions),
                    "source": "POST_GOLD_EVALUATOR_ONLY_NOT_AN_INFERENCE_FEATURE",
                },
            },
        },
        "riskCoverage": {
            "status": "NOT_COMPUTED_NO_FROZEN_INFERENCE_RISK_SCORE",
            "fixedPolicyOperatingPointOnly": True,
            "rocCurveComputed": False,
            "thresholdSearchPerformed": False,
        },
        "riskFeatureVectorSpecification": risk_feature_specification(),
        "evaluationOnlyFields": evaluation_only_fields(),
        "existingSupervisorConfiguration": {
            "version": expected_supervisor_policy["configurationVersion"],
            "implementationVersion": expected_supervisor_policy["implementationVersion"],
            "sha256": next(iter(frozen_supervisor_configs)),
            "configuration": expected_supervisor_policy["configuration"],
            "modifiedByThisDiagnostic": False,
        },
        "independence": {
            "analysisUnitForGeneralization": "RECORDING_SESSION",
            "repetitionsAreIndependentSamples": False,
            "clipsInSameCorrelationGroupAreIndependentSamples": False,
            "confidenceIntervals": "NOT_COMPUTED_DESCRIPTIVE_DEVELOPMENT_DIAGNOSTIC_ONLY",
        },
        "limitations": [
            "All outcomes are DEVELOPMENT-only and cannot establish independent validation.",
            "Post-GOLD error is an audit target and must never become an inference input.",
            "The supervisor accepts MIL coordinates unchanged; error gains arise from selection.",
            "MIL confidenceDiagnostic is null and agreement can preserve common-mode failures.",
            "The current supervisor has no appearance/ReID evidence and never certifies identity.",
            "No tactical label, motion/shift classification, deployment decision or model tuning is produced.",
        ],
    }
    return document, loaded_rows


CSV_FIELDS = [
    "clipId", "recordingSessionId", "correlationGroupId", "cameraView", "repetition",
    "athleteId", "frameIndex", "primaryState", "verifierState", "outputState",
    "functionalWithhold", "primaryConfidenceDiagnostic", "verifierConfidenceDiagnostic",
    "primaryReason", "verifierReason", "backendDisagreementPx",
    "backendDisagreementInitialDiagonals", "stabilizedStepInitialDiagonals",
    "maximumOtherPrimaryBoxIoU", "cameraStatus", "cameraFeatureCount", "cameraInlierCount",
    "cameraInlierRatio", "cameraSpatialCoverage", "cameraMedianResidualPx", "cameraReason",
    "flags", "referenceStratum", "referenceObservationMethod",
    "referenceIndependentObservation", "referenceSourceFrameIndex", "referencePointSemantics",
    "humanState", "visibility", "primaryCenterErrorPx", "primaryNormalizedCenterError",
    "primaryCompensatedDisplacementErrorPx", "verifierNormalizedCenterError",
    "supervisorNormalizedCenterError", "primaryIdentitySwitchSuspicion",
    "supervisorIdentitySwitchSuspicion",
]


def markdown_report(document: dict) -> str:
    opportunity = document["postGoldDiagnostic"]["opportunityLevelPrimary"]
    overall_opportunity = opportunity["overall"]
    repeatability = document["postGoldDiagnostic"]["repeatabilityTrialLevel"]
    fixed = repeatability["fixedPolicyOperatingPoint"]
    clip_label = ", ".join(item["clipId"] for item in document["reportInputs"])
    lines = [
        f"# VQC 7.3.4 — Diagnóstico de risco do supervisor ({clip_label})",
        "",
        "Status: **descritivo, DEVELOPMENT, sem score ou threshold selecionado**.",
        "",
        "Este relatório cruza decisões já congeladas com referências humanas independentes. "
        "Nenhum vídeo ou frame foi relido e nenhum rastreador foi executado.",
        "",
        "## Reconciliação",
        "",
        f"- Clipes: {document['reconciliation']['clips']}",
        f"- Sessões independentes: {document['reconciliation']['recordingSessions']}",
        f"- Decisões posteriores ao frame 0: {document['reconciliation']['laterFrameDecisionTrials']}",
        f"- Trials com referência humana independente: {fixed['evaluatedPrimaryCandidateTrials']}",
        f"- Oportunidades humanas únicas: {fixed['uniqueHumanOpportunities']}",
        "",
        "## Unidade primária: oportunidade humana única",
        "",
        f"- Sempre aceitas pelo supervisor: {overall_opportunity['alwaysRetained']}",
        f"- Mistas entre repetições: {overall_opportunity['mixedAcrossRepetitions']}",
        f"- Sempre bloqueadas funcionalmente pelo supervisor: {overall_opportunity['alwaysWithheld']}",
        f"- Taxa média de aceitação: {overall_opportunity['meanRetentionRate']}",
        "",
        "As três execuções são medições de repetibilidade do algoritmo e não novas observações "
        "humanas independentes.",
        "",
        "## Ponto operacional por execução repetida",
        "",
        "| Grupo | Trials | NCE média | Mediana | P90 | Máximo |",
        "|---|---:|---:|---:|---:|---:|",
    ]
    for label, key in (("MIL aceito", "retainedPrimaryCandidateNce"),
                       ("MIL retido funcionalmente", "withheldPrimaryCandidateNce")):
        values = fixed[key]
        lines.append(
            f"| {label} | {values['n']} | {values['mean']} | {values['median']} | "
            f"{values['p90']} | {values['max']} |")
    lines += [
        "",
        f"Cobertura retida: **{fixed['retainedCoverage']}**. As coordenadas aceitas do supervisor "
        "são idênticas às do MIL; a diferença agregada decorre apenas de seleção/abstenção.",
        "",
        "## Por clipe — trials repetidos com referência independente",
        "",
        "| Clipe | TRACKED | UNCERTAIN | Retenções funcionais | NCE média do candidato MIL |",
        "|---|---:|---:|---:|---:|",
    ]
    for row in repeatability["byClip"]:
        lines.append(
            f"| {row['clipId']} | {row['tracked']} | {row['uncertain']} | "
            f"{row['functionalWithholds']} | {row['primaryCandidateNce']['mean']} |")
    lines += [
        "",
        "## Oportunidades de maior erro médio",
        "",
        "| Clipe | Atleta | Frame | Padrão | NCE média | NCE máxima |",
        "|---|---|---:|---|---:|---:|",
    ]
    for row in opportunity["largestMeanErrors"][:15]:
        lines.append(
            f"| {row['clipId']} | {row['athleteId']} | {row['frameIndex']} | "
            f"{row['retentionPattern']} | {row['meanPrimaryCandidateNce']} | "
            f"{row['maxPrimaryCandidateNce']} |")
    lines += [
        "",
        "## Interpretação controlada",
        "",
        "- A comparação aceito versus retido é pós-GOLD: mede associação, não causalidade.",
        "- Não foi produzida curva ROC, score composto, peso ou busca de threshold.",
        "- Concordância entre MIL e Flow não prova identidade; erros comuns podem permanecer.",
        "- `identitySwitchSuspicion` depende do GOLD e não é elegível como feature de inferência.",
        "- O próximo gate é especificar e congelar uma política de risco usando somente sinais "
        "de inferência, antes de qualquer avaliação separada.",
        "",
    ]
    return "\n".join(lines)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--report", action="append", required=True, type=parse_clip_path)
    parser.add_argument("--predictions", action="append", required=True, type=parse_clip_path,
                        help="CLIP_ID=directory containing frozen prediction JSON files")
    parser.add_argument("--source-registry", action="append", default=[], type=parse_clip_path)
    parser.add_argument(
        "--initialization", action="append", default=[], type=parse_clip_path,
        help="CLIP_ID=exact frozen frame-0 initialization; required for V2 reproduction")
    parser.add_argument(
        "--access-ledger", required=True,
        help="Append-only ledger; one authorized AGGREGATION read is recorded per clip")
    parser.add_argument("--actor", required=True)
    parser.add_argument("--unseal-authorization")
    parser.add_argument(
        "--policy-version",
        choices=[supervisor.CONFIG_VERSION, supervisor.RISK_CONFIG_VERSION],
        required=True,
        help="Explicit frozen supervisor policy expected in every input")
    parser.add_argument("--out-json", required=True)
    parser.add_argument("--out-csv", required=True)
    parser.add_argument("--out-md", required=True)
    args = parser.parse_args(argv)
    try:
        json_path = new_output(pathlib.Path(args.out_json), ".json")
        csv_path = new_output(pathlib.Path(args.out_csv), ".csv")
        md_path = new_output(pathlib.Path(args.out_md), ".md")
        document, rows = build_diagnostic(
            pathlib.Path(args.dataset), args.report, args.predictions,
            args.source_registry, pathlib.Path(args.access_ledger), args.actor,
            pathlib.Path(args.unseal_authorization) if args.unseal_authorization else None,
            args.policy_version, args.initialization)
        json_bytes = (json.dumps(document, indent=2, ensure_ascii=False,
                                 allow_nan=False) + "\n").encode("utf-8")
        output = io.StringIO(newline="")
        writer = csv.DictWriter(output, fieldnames=CSV_FIELDS, extrasaction="ignore")
        writer.writeheader()
        for row in sorted(rows, key=lambda item: (
                item["clipId"], item["repetition"], item["athleteId"], item["frameIndex"])):
            csv_row = dict(row)
            csv_row["flags"] = "|".join(row["flags"])
            writer.writerow(csv_row)
        csv_bytes = output.getvalue().encode("utf-8")
        md_bytes = markdown_report(document).encode("utf-8")
        created = []
        try:
            for path, payload in ((json_path, json_bytes), (csv_path, csv_bytes),
                                  (md_path, md_bytes)):
                contracts.secure_create_bytes(path, payload)
                created.append(path)
        except (OSError, ValueError):
            for path in reversed(created):
                try:
                    path.unlink()
                except OSError:
                    pass
            raise
        print(json.dumps({
            "status": "COMPLETE", "json": str(json_path), "csv": str(csv_path),
            "markdown": str(md_path), "clips": document["reconciliation"]["clips"],
            "laterFrameDecisions": len(rows),
        }))
        return 0
    except (ValueError, OSError, KeyError, TypeError, json.JSONDecodeError) as error:
        print("Supervisor risk diagnostic failed: " + str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
