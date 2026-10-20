#!/usr/bin/env python3
"""Blind experimental supervisor for TrackerMIL plus ROI optical flow.

The supervisor reads two completed prediction documents and their shared
frame-0 semantic initialization. It never reads trajectory GOLD, never changes
an athlete ID, never freezes a failed observation, and emits no tactical label.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import importlib.util
import json
import math
import pathlib
import time

import numpy as np


REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[1]
VERSION = "VQC-7.3.4-MULTIATHLETE-SUPERVISOR-01"
CONFIG_VERSION = "VQC-7.3.4-SUPERVISOR-CONFIG-01"
RISK_POLICY_VERSION = "VQC-7.3.4-MULTIATHLETE-SUPERVISOR-02"
RISK_CONFIG_VERSION = "VQC-7.3.4-SUPERVISOR-CONFIG-02"
RISK_VECTOR_VERSION = "VQC-7.3.4-INFERENCE-RISK-VECTOR-01"
MAX_JSON_BYTES = 20_000_000

SUPERVISOR_CONFIG = {
    "version": CONFIG_VERSION,
    # Experimental safeguards, not sport-validated thresholds. They are fixed
    # before the real comparison and must be re-evaluated across DEVELOPMENT snaps.
    "maximumBackendDisagreementInitialDiagonals": 0.35,
    "maximumStabilizedStepInitialDiagonals": 0.75,
    "maximumPairwiseBoxIoU": 0.65,
    "crossingDistanceInitialDiagonals": 0.5,
    "acceptPrimaryWhenVerifierUnavailable": True,
    "requireHumanReviewAfterRecovery": True,
    "agreementProvesIdentity": False,
}

# Default for new supervisor runs. The historical V1 configuration above is
# retained verbatim so already-generated artifacts remain reproducible. These
# are conservative engineering guardrails, not sport-validated thresholds.
# The anchor ratios reuse values frozen in the tracker configuration before the
# post-GOLD risk audit; no human trajectory error is an input to this policy.
RISK_POLICY_CONFIG = {
    "version": RISK_CONFIG_VERSION,
    "policyMode": "ORDERED_BOOLEAN_GUARDS_NO_SCORE",
    "maximumBackendDisagreementInitialDiagonals": 0.35,
    "maximumStabilizedStepInitialDiagonals": 0.75,
    "maximumPairwiseBoxIoU": 0.65,
    "crossingDistanceInitialDiagonals": 0.5,
    "acceptPrimaryWhenVerifierUnavailable": False,
    "requireHumanReviewAfterRecovery": True,
    "recoveryMode": "PERSIST_UNCERTAIN_UNTIL_EXTERNAL_HUMAN_REVIEW",
    "agreementProvesIdentity": False,
    "commonModeAnchorGuard": {
        "enabled": True,
        "otherToOwnDistanceRatio": 0.75,
        "minimumOwnDistanceInitialDiagonals": 0.5,
        "requireBothBackendsSameNearestOtherAnchor": True,
    },
}


def load_module(name: str, path: pathlib.Path):
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load local tracking runner")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


runner = load_module(
    "vqc_tracking_runner_for_supervisor",
    REPOSITORY_ROOT / "scripts" / "run-trajectory-trackers-offline.py")

if (RISK_POLICY_CONFIG["commonModeAnchorGuard"]["otherToOwnDistanceRatio"] !=
        runner.FROZEN_CONFIG["identitySuspicion"]["otherToOwnDistanceRatio"] or
        RISK_POLICY_CONFIG["commonModeAnchorGuard"]["minimumOwnDistanceInitialDiagonals"] !=
        runner.FROZEN_CONFIG["identitySuspicion"]["minimumOwnErrorInitialDiagonals"]):
    raise RuntimeError("Risk policy anchor guard must reuse the pre-existing frozen ratios")


def canonical_json(value) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def read_json(path: pathlib.Path) -> tuple[dict, bytes]:
    document, raw = runner.contracts.read_json(path)
    if not 2 <= len(raw) <= MAX_JSON_BYTES:
        raise ValueError("JSON input size outside allowed range")
    return document, raw


def load_supervisor_inputs(manifest_path: pathlib.Path,
                           initialization_path: pathlib.Path):
    """Validate metadata required by supervision without reading media pixels."""
    manifest, manifest_raw = read_json(manifest_path)
    initialization, initialization_raw = read_json(initialization_path)
    runner.validate_manifest(manifest)
    runner.validate_initialization(initialization)
    lineage = initialization["lineage"]
    manifest_sha = sha256_bytes(manifest_raw)
    if manifest_sha != lineage["sourceManifestSha256"]:
        raise ValueError("Initialization references a different manifest")
    for key in ("snapId", "evidenceVersion", "analysisRunId",
                "sourceVideoSha256", "frameCount"):
        if manifest.get(key) != lineage.get(key):
            raise ValueError("Manifest/initialization lineage mismatch: " + key)
    if manifest["frames"][0]["sha256"] != lineage["sourceFrame0Sha256"]:
        raise ValueError("Initialization frame-0 hash mismatch")
    return manifest, initialization, sha256_bytes(initialization_raw)


def finite(value, label: str) -> float:
    if (not isinstance(value, (int, float)) or isinstance(value, bool) or
            not math.isfinite(value)):
        raise ValueError("Non-finite " + label)
    return float(value)


def validate_adapter_prediction(document: dict, manifest: dict, initialization: dict,
                                initialization_sha: str, expected_algorithm: str):
    required = {
        "version", "datasetSplit", "purpose", "automaticTacticalApproval",
        "canUseInTacticalAnalysis", "identityStatus", "inputPolicy",
        "sourceInitializationSha256", "lineage", "run", "camera", "tracks"
    }
    multiclip = initialization["version"] == runner.MULTICLIP_INITIALIZATION_VERSION
    if multiclip:
        required.add("datasetContext")
    if (set(document) != required or document.get("version") != runner.PREDICTIONS_VERSION or
            document.get("datasetSplit") != "DEVELOPMENT" or
            document.get("purpose") != "OFFLINE_TRACKING_BENCHMARK_PREDICTIONS_ONLY" or
            document.get("automaticTacticalApproval") is not False or
            document.get("canUseInTacticalAnalysis") is not False or
            document.get("identityStatus") != "INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0" or
            document.get("inputPolicy") != "MANIFEST_PIXELS_AND_FRAME_0_INITIALIZATION_ONLY" or
            document.get("sourceInitializationSha256") != initialization_sha):
        raise ValueError("Invalid or non-blind adapter prediction contract")
    if document.get("lineage") != initialization["lineage"]:
        raise ValueError("Adapter prediction lineage mismatch")
    if multiclip and document.get("datasetContext") != initialization["datasetContext"]:
        raise ValueError("Adapter multiclip dataset context mismatch")
    run = document.get("run")
    if (not isinstance(run, dict) or run.get("algorithm") != expected_algorithm or
            run.get("implementationVersion") != runner.IMPLEMENTATION_VERSION or
            run.get("configuration") != runner.FROZEN_CONFIG or
            run.get("configurationSha256") != sha256_bytes(canonical_json(runner.FROZEN_CONFIG))):
        raise ValueError("Adapter algorithm or frozen configuration mismatch")
    if not isinstance(run.get("repetition"), int) or not isinstance(run.get("seed"), int):
        raise ValueError("Adapter run metadata mismatch")
    camera = document.get("camera")
    if (not isinstance(camera, dict) or camera.get("model") != "PARTIAL_AFFINE_RANSAC" or
            not isinstance(camera.get("estimates"), list) or
            len(camera["estimates"]) != manifest["frameCount"]):
        raise ValueError("Adapter camera diagnostics missing")
    expected_ids = [athlete["athleteId"] for athlete in initialization["athletes"]]
    tracks = document.get("tracks")
    if (not isinstance(tracks, list) or len(tracks) != 22 or
            [track.get("athleteId") for track in tracks] != expected_ids):
        raise ValueError("Adapter roster/order mismatch")
    for track in tracks:
        if (not isinstance(track.get("points"), list) or
                len(track["points"]) != manifest["frameCount"] or
                track.get("sourceAnnotationId") != initialization["athletes"][expected_ids.index(track["athleteId"])]["sourceAnnotationId"]):
            raise ValueError("Adapter track coverage mismatch")
        runner.validate_box(track.get("initializationBox"))
        finite(track.get("normalizationDiagonalPx"), "normalization diagonal")
        for index, point in enumerate(track["points"]):
            required_point = {
                "frameIndex", "frameSha256", "timestampSeconds", "state", "position",
                "positionSemantics", "box", "confidenceDiagnostic", "reason"
            }
            if (not isinstance(point, dict) or set(point) != required_point or
                    point.get("frameIndex") != index or
                    point.get("frameSha256") != manifest["frames"][index]["sha256"] or
                    point.get("timestampSeconds") != manifest["frames"][index]["timestampSeconds"] or
                    point.get("state") not in {"TRACKED", "UNCERTAIN", "LOST", "OCCLUDED", "ABSTAINED"}):
                raise ValueError("Malformed adapter point")
            if point["state"] == "TRACKED":
                runner.validate_point(point.get("position"))
                runner.validate_box(point.get("box"))
                if point.get("positionSemantics") != "TORSO_CENTER_TRACKED":
                    raise ValueError("Supervisor requires the human TORSO_CENTER initialization")
            elif any(point.get(key) is not None for key in ("position", "positionSemantics", "box")):
                raise ValueError("Failed adapter state cannot contain a frozen observation")


def point_pixels(point: dict, width: int, height: int):
    if point["state"] != "TRACKED":
        return None
    return point["position"]["x"] * width, point["position"]["y"] * height


def affine(values: list[float]) -> np.ndarray:
    return np.vstack([np.asarray(values, dtype=np.float64).reshape(2, 3), [0.0, 0.0, 1.0]])


def apply(values: list[float], point: tuple[float, float]):
    result = affine(values) @ np.array([point[0], point[1], 1.0])
    return float(result[0]), float(result[1])


def distance(left, right) -> float:
    return math.hypot(left[0] - right[0], left[1] - right[1])


def box_iou(left: dict, right: dict) -> float:
    x0, y0 = max(left["x"], right["x"]), max(left["y"], right["y"])
    x1 = min(left["x"] + left["width"], right["x"] + right["width"])
    y1 = min(left["y"] + left["height"], right["y"] + right["height"])
    intersection = max(0.0, x1 - x0) * max(0.0, y1 - y0)
    union = left["width"] * left["height"] + right["width"] * right["height"] - intersection
    return intersection / union if union > 0 else 0.0


def absent(primary: dict, state: str, reason: str):
    return {
        "frameIndex": primary["frameIndex"], "frameSha256": primary["frameSha256"],
        "timestampSeconds": primary["timestampSeconds"], "state": state,
        "position": None, "positionSemantics": None, "box": None,
        "confidenceDiagnostic": None, "reason": reason,
    }


def accepted(primary: dict, reason: str):
    result = dict(primary)
    result["state"] = "TRACKED"
    result["reason"] = reason
    return result


def anchor_diagnostic(point: dict, camera: dict, athlete_id: str,
                      initial_points: dict[str, tuple[float, float]],
                      diagonal: float, width: int, height: int,
                      config: dict) -> dict:
    """Compute an inference-only geometric identity ambiguity diagnostic."""
    point_xy = point_pixels(point, width, height)
    if point_xy is None or camera["status"] == "ABSTAINED":
        return {
            "ownDistanceInitialDiagonals": None,
            "nearestOtherDistanceInitialDiagonals": None,
            "nearestOtherAthleteId": None,
            "otherToOwnDistanceRatio": None,
            "ambiguousWithInitialAnchor": False,
        }
    stable_xy = apply(camera["frameToFrame0"], point_xy)
    own_distance = distance(stable_xy, initial_points[athlete_id]) / diagonal
    nearest_other_id, nearest_other_distance = min(
        ((other_id, distance(stable_xy, other_xy) / diagonal)
         for other_id, other_xy in initial_points.items() if other_id != athlete_id),
        key=lambda value: value[1])
    ratio = nearest_other_distance / own_distance if own_distance > 1e-12 else None
    guard = config["commonModeAnchorGuard"]
    ambiguous = (own_distance >= guard["minimumOwnDistanceInitialDiagonals"] and
                 ratio is not None and ratio <= guard["otherToOwnDistanceRatio"])
    return {
        "ownDistanceInitialDiagonals": round(own_distance, 8),
        "nearestOtherDistanceInitialDiagonals": round(nearest_other_distance, 8),
        "nearestOtherAthleteId": nearest_other_id,
        "otherToOwnDistanceRatio": None if ratio is None else round(ratio, 8),
        "ambiguousWithInitialAnchor": ambiguous,
    }


def common_mode_anchor_ambiguity(primary_diagnostic: dict, verifier_diagnostic: dict,
                                 disagreement_nce: float | None,
                                 config: dict) -> tuple[bool, str | None]:
    guard = config["commonModeAnchorGuard"]
    shared_id = primary_diagnostic["nearestOtherAthleteId"]
    same_other = (shared_id is not None and
                  shared_id == verifier_diagnostic["nearestOtherAthleteId"])
    detected = (guard["enabled"] and
                primary_diagnostic["ambiguousWithInitialAnchor"] and
                verifier_diagnostic["ambiguousWithInitialAnchor"] and
                (same_other or not guard["requireBothBackendsSameNearestOtherAnchor"]) and
                disagreement_nce is not None and
                disagreement_nce <= config["maximumBackendDisagreementInitialDiagonals"])
    return detected, shared_id if detected else None


def detect_crossings(primary_tracks: dict[str, dict], frame_index: int,
                     width: int, height: int, diagonals: dict[str, float],
                     config: dict = SUPERVISOR_CONFIG) -> set[str]:
    if frame_index == 0:
        return set()
    ids = list(primary_tracks)
    previous = {athlete_id: point_pixels(primary_tracks[athlete_id]["points"][frame_index - 1], width, height)
                for athlete_id in ids}
    current = {athlete_id: point_pixels(primary_tracks[athlete_id]["points"][frame_index], width, height)
               for athlete_id in ids}
    suspects = set()
    for left_index, left_id in enumerate(ids):
        if previous[left_id] is None or current[left_id] is None:
            continue
        for right_id in ids[left_index + 1:]:
            if previous[right_id] is None or current[right_id] is None:
                continue
            own = distance(current[left_id], previous[left_id]) + distance(current[right_id], previous[right_id])
            swapped = distance(current[left_id], previous[right_id]) + distance(current[right_id], previous[left_id])
            limit = config["crossingDistanceInitialDiagonals"] * min(
                diagonals[left_id], diagonals[right_id])
            if swapped + 1e-9 < own and max(
                    distance(current[left_id], previous[right_id]),
                    distance(current[right_id], previous[left_id])) <= limit:
                suspects.update((left_id, right_id))
    return suspects


def supervise(manifest: dict, initialization: dict, initialization_sha: str,
              primary: dict, primary_sha: str, verifier: dict, verifier_sha: str,
              config: dict) -> dict:
    if config == SUPERVISOR_CONFIG:
        implementation_version = VERSION
        risk_policy_v2 = False
    elif config == RISK_POLICY_CONFIG:
        implementation_version = RISK_POLICY_VERSION
        risk_policy_v2 = True
    else:
        raise ValueError("Unsupported supervisor policy configuration")
    if initialization["version"] not in {
            runner.SEMANTIC_INITIALIZATION_VERSION, runner.MULTICLIP_INITIALIZATION_VERSION} or \
            any(athlete["initialPoint"] is None for athlete in initialization["athletes"]):
        raise ValueError("Supervisor requires 22 human-confirmed frame-0 TORSO_CENTER points")
    if primary["run"]["repetition"] != verifier["run"]["repetition"] or \
            primary["run"]["seed"] != verifier["run"]["seed"]:
        raise ValueError("Supervisor inputs must share repetition and seed")
    if primary["camera"] != verifier["camera"]:
        raise ValueError("Supervisor inputs must use identical camera diagnostics")

    wall_start, cpu_start = time.perf_counter(), time.process_time()
    width, height = initialization["lineage"]["width"], initialization["lineage"]["height"]
    primary_tracks = {track["athleteId"]: track for track in primary["tracks"]}
    verifier_tracks = {track["athleteId"]: track for track in verifier["tracks"]}
    diagonals = {athlete_id: track["normalizationDiagonalPx"]
                 for athlete_id, track in primary_tracks.items()}
    initial_points = {
        athlete["athleteId"]: (
            athlete["initialPoint"]["x"] * width,
            athlete["initialPoint"]["y"] * height)
        for athlete in initialization["athletes"]
    }
    output_tracks = []
    decisions = []
    last_output_state = {athlete_id: "TRACKED" for athlete_id in primary_tracks}
    recovery_pending = {athlete_id: False for athlete_id in primary_tracks}
    recovery_candidate_seen = {athlete_id: False for athlete_id in primary_tracks}

    for athlete_id, primary_track in primary_tracks.items():
        output_tracks.append({
            "athleteId": athlete_id,
            "sourceAnnotationId": primary_track["sourceAnnotationId"],
            "initializationBox": primary_track["initializationBox"],
            "normalizationDiagonalPx": primary_track["normalizationDiagonalPx"],
            "points": [],
        })
    output_by_id = {track["athleteId"]: track for track in output_tracks}

    for frame_index in range(manifest["frameCount"]):
        crossing = detect_crossings(
            primary_tracks, frame_index, width, height, diagonals, config)
        primary_points = {athlete_id: track["points"][frame_index]
                          for athlete_id, track in primary_tracks.items()}
        for athlete_id, primary_point in primary_points.items():
            verifier_point = verifier_tracks[athlete_id]["points"][frame_index]
            camera = primary["camera"]["estimates"][frame_index]
            diagonal = diagonals[athlete_id]
            primary_xy = point_pixels(primary_point, width, height)
            verifier_xy = point_pixels(verifier_point, width, height)
            disagreement_px = disagreement_nce = None
            if primary_xy is not None and verifier_xy is not None:
                disagreement_px = distance(primary_xy, verifier_xy)
                disagreement_nce = disagreement_px / diagonal
            step_nce = None
            if frame_index > 0 and primary_xy is not None and camera["status"] != "ABSTAINED":
                previous_point = primary_tracks[athlete_id]["points"][frame_index - 1]
                previous_xy = point_pixels(previous_point, width, height)
                previous_camera = primary["camera"]["estimates"][frame_index - 1]
                if previous_xy is not None and previous_camera["status"] != "ABSTAINED":
                    current_stable = apply(camera["frameToFrame0"], primary_xy)
                    previous_stable = apply(previous_camera["frameToFrame0"], previous_xy)
                    step_nce = distance(current_stable, previous_stable) / diagonal
            overlaps = [box_iou(primary_point["box"], other["box"])
                        for other_id, other in primary_points.items()
                        if other_id != athlete_id and primary_point["state"] == "TRACKED" and
                        other["state"] == "TRACKED"]
            max_overlap = max(overlaps) if overlaps else None
            flags = ["AGREEMENT_NEVER_CERTIFIES_IDENTITY"]
            triggered_guardrails = []
            primary_anchor = verifier_anchor = None
            common_anchor_risk = False
            shared_other_anchor_id = None
            recovery_status = "NOT_REQUIRED"
            if risk_policy_v2:
                primary_anchor = anchor_diagnostic(
                    primary_point, camera, athlete_id, initial_points,
                    diagonal, width, height, config)
                verifier_anchor = anchor_diagnostic(
                    verifier_point, camera, athlete_id, initial_points,
                    diagonal, width, height, config)
                common_anchor_risk, shared_other_anchor_id = common_mode_anchor_ambiguity(
                    primary_anchor, verifier_anchor, disagreement_nce, config)
                if recovery_pending[athlete_id]:
                    recovery_status = ("PENDING_HUMAN_REVIEW" if
                                       primary_point["state"] == "TRACKED" else
                                       "WAITING_FOR_TRACKED_CANDIDATE")

            if frame_index == 0:
                state = "TRACKED"
                flags.append("HUMAN_FRAME_0_INITIALIZATION")
            elif camera["status"] == "ABSTAINED":
                state = "ABSTAINED"
                flags.append("CAMERA_DIAGNOSTIC_UNAVAILABLE")
                triggered_guardrails.append("CAMERA_DIAGNOSTIC_UNAVAILABLE")
            elif primary_point["state"] == "OCCLUDED" and verifier_point["state"] == "OCCLUDED":
                state = "OCCLUDED"
                flags.append("BOTH_BACKENDS_OCCLUDED")
                triggered_guardrails.append("BOTH_BACKENDS_OCCLUDED")
            elif primary_point["state"] == "TRACKED":
                risky = False
                if risk_policy_v2:
                    if (recovery_pending[athlete_id] and
                            config["requireHumanReviewAfterRecovery"]):
                        if recovery_candidate_seen[athlete_id]:
                            flags.append("RECOVERY_REVIEW_STILL_PENDING")
                        else:
                            flags.append("RECOVERY_CANDIDATE_REQUIRES_HUMAN_REVIEW")
                            recovery_candidate_seen[athlete_id] = True
                        triggered_guardrails.append("RECOVERY_REVIEW_PENDING")
                        risky = True
                elif (last_output_state[athlete_id] != "TRACKED" and
                      config["requireHumanReviewAfterRecovery"]):
                    flags.append("RECOVERY_REQUIRES_HUMAN_REVIEW")
                    risky = True
                if (step_nce is not None and step_nce >
                        config["maximumStabilizedStepInitialDiagonals"]):
                    flags.append("PRIMARY_STABILIZED_STEP_ABOVE_EXPERIMENTAL_LIMIT")
                    triggered_guardrails.append("PRIMARY_STABILIZED_STEP_LIMIT")
                    risky = True
                if (max_overlap is not None and max_overlap >
                        config["maximumPairwiseBoxIoU"]):
                    flags.append("EXCESSIVE_PRIMARY_BOX_OVERLAP")
                    triggered_guardrails.append("PRIMARY_BOX_OVERLAP_LIMIT")
                    risky = True
                if athlete_id in crossing:
                    flags.append("POSSIBLE_IDENTITY_CROSSING")
                    triggered_guardrails.append("POSSIBLE_IDENTITY_CROSSING")
                    risky = True
                if common_anchor_risk:
                    flags.append("COMMON_MODE_INITIAL_ANCHOR_AMBIGUITY")
                    triggered_guardrails.append("COMMON_MODE_INITIAL_ANCHOR_AMBIGUITY")
                    risky = True
                if verifier_point["state"] == "TRACKED":
                    if (disagreement_nce is not None and disagreement_nce >
                            config["maximumBackendDisagreementInitialDiagonals"]):
                        flags.append("BACKEND_DISAGREEMENT_ABOVE_EXPERIMENTAL_LIMIT")
                        triggered_guardrails.append("BACKEND_DISAGREEMENT_LIMIT")
                        risky = True
                    else:
                        flags.append("BACKENDS_WITHIN_EXPERIMENTAL_DISAGREEMENT_LIMIT")
                elif config["acceptPrimaryWhenVerifierUnavailable"]:
                    flags.append("VERIFIER_UNAVAILABLE_PRIMARY_NOT_AUTOMATICALLY_REJECTED")
                else:
                    flags.append("VERIFIER_UNAVAILABLE_REJECTED_BY_FROZEN_POLICY")
                    triggered_guardrails.append("VERIFIER_UNAVAILABLE")
                    risky = True
                state = "UNCERTAIN" if risky else "TRACKED"
            elif verifier_point["state"] == "TRACKED":
                state = "UNCERTAIN"
                flags.append("PRIMARY_UNAVAILABLE_VERIFIER_CANNOT_ASSUME_IDENTITY")
                triggered_guardrails.append("PRIMARY_UNAVAILABLE")
            elif primary_point["state"] == "LOST" and verifier_point["state"] == "LOST":
                state = "LOST"
                flags.append("BOTH_BACKENDS_LOST")
                triggered_guardrails.append("BOTH_BACKENDS_LOST")
            else:
                state = "ABSTAINED"
                flags.append("NO_ACCEPTABLE_PRIMARY_OBSERVATION")
                triggered_guardrails.append("NO_ACCEPTABLE_PRIMARY_OBSERVATION")

            if state == "TRACKED":
                output_point = accepted(primary_point, "SUPERVISOR_PRIMARY_ACCEPTED_WITH_GUARDRAILS")
            else:
                output_point = absent(primary_point, state, "|".join(flags))
            output_by_id[athlete_id]["points"].append(output_point)
            decision = {
                "athleteId": athlete_id, "frameIndex": frame_index,
                "primaryState": primary_point["state"], "verifierState": verifier_point["state"],
                "outputState": state,
                "backendDisagreementPx": None if disagreement_px is None else round(disagreement_px, 8),
                "backendDisagreementInitialDiagonals": None if disagreement_nce is None else round(disagreement_nce, 8),
                "stabilizedStepInitialDiagonals": None if step_nce is None else round(step_nce, 8),
                "maximumOtherPrimaryBoxIoU": None if max_overlap is None else round(max_overlap, 8),
                "cameraStatus": camera["status"], "flags": flags, "identityCertified": False,
            }
            if risk_policy_v2:
                if frame_index == 0:
                    policy_decision = "HUMAN_INITIALIZATION"
                elif state == "TRACKED":
                    policy_decision = "ACCEPT_PRIMARY"
                elif primary_point["state"] == "TRACKED":
                    policy_decision = "WITHHOLD_PRIMARY"
                else:
                    policy_decision = "NO_PRIMARY_OBSERVATION"
                decision.update({
                    "policyDecision": policy_decision,
                    "triggeredGuardrails": triggered_guardrails,
                    "riskVector": {
                        "version": RISK_VECTOR_VERSION,
                        "eligibleAtInference": True,
                        "primaryInitialAnchor": primary_anchor,
                        "verifierInitialAnchor": verifier_anchor,
                        "sharedNearestOtherAnchorId": shared_other_anchor_id,
                        "commonModeAnchorAmbiguity": common_anchor_risk,
                        "recoveryReviewStatus": recovery_status,
                    },
                })
            decisions.append(decision)
            last_output_state[athlete_id] = state
            if risk_policy_v2 and frame_index > 0 and state != "TRACKED":
                recovery_pending[athlete_id] = True

    fusion_wall = time.perf_counter() - wall_start
    fusion_cpu = time.process_time() - cpu_start
    fusion_peak = runner.get_peak_working_set_bytes()
    primary_perf, verifier_perf = primary["run"]["performance"], verifier["run"]["performance"]
    combined_wall = primary_perf["wallTimeSeconds"] + verifier_perf["wallTimeSeconds"] + fusion_wall
    combined_cpu = primary_perf["processCpuSeconds"] + verifier_perf["processCpuSeconds"] + fusion_cpu
    combined_peak = max(primary_perf["peakWorkingSetBytes"], verifier_perf["peakWorkingSetBytes"], fusion_peak)
    config_sha = sha256_bytes(canonical_json(config))
    run_material = canonical_json({
        "primary": primary_sha, "verifier": verifier_sha,
        "initialization": initialization_sha, "configuration": config_sha,
        "implementationVersion": implementation_version,
    })
    result = {
        "version": runner.PREDICTIONS_VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": "OFFLINE_MULTIATHLETE_SUPERVISION_ONLY",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "identityStatus": "INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0",
        "inputPolicy": "PRIMARY_AND_VERIFIER_PREDICTIONS_ONLY",
        "sourceInitializationSha256": initialization_sha,
        "lineage": initialization["lineage"],
        "run": {
            "runId": "tracking-supervisor-" + sha256_bytes(run_material)[:24],
            "createdAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
            "algorithm": "SUPERVISOR_MIL_FLOW",
            "repetition": primary["run"]["repetition"],
            "seed": primary["run"]["seed"],
            "implementationVersion": implementation_version,
            "configurationSha256": config_sha,
            "configuration": config,
            "environment": primary["run"]["environment"],
            "performance": {
                "wallTimeSeconds": round(combined_wall, 8),
                "processCpuSeconds": round(combined_cpu, 8),
                "peakWorkingSetBytes": int(combined_peak),
                "cpuToWallRatio": round(combined_cpu / combined_wall, 8) if combined_wall else None,
            },
        },
        "camera": primary["camera"],
        "tracks": output_tracks,
        "supervision": {
            "version": implementation_version,
            "primaryAlgorithm": "TRACKER_MIL",
            "verifierAlgorithm": "OPTICAL_FLOW_ROI",
            "primaryPredictionSha256": primary_sha,
            "verifierPredictionSha256": verifier_sha,
            "sourceInitializationSha256": initialization_sha,
            "performanceAccounting": "SERIAL_COMPONENT_SUM_NO_CONCURRENCY_ASSUMPTION",
            "fusionPerformance": {
                "wallTimeSeconds": round(fusion_wall, 8),
                "processCpuSeconds": round(fusion_cpu, 8),
                "peakWorkingSetBytes": int(fusion_peak),
            },
            "decisions": decisions,
        },
    }
    if initialization["version"] == runner.MULTICLIP_INITIALIZATION_VERSION:
        result["datasetContext"] = initialization["datasetContext"]
    return result


def build_supervisor(manifest_path: pathlib.Path, initialization_path: pathlib.Path,
                     primary_path: pathlib.Path, verifier_path: pathlib.Path,
                     dataset_registry_path: pathlib.Path | None = None,
                     access_ledger_path: pathlib.Path | None = None,
                     actor: str | None = None,
                     unseal_authorization_path: pathlib.Path | None = None,
                     clip_id: str | None = None,
                     policy_version: str | None = None) -> dict:
    if policy_version is None:
        raise ValueError("Explicit supervisor policy version is required")
    configs = {
        CONFIG_VERSION: SUPERVISOR_CONFIG,
        RISK_CONFIG_VERSION: RISK_POLICY_CONFIG,
    }
    if policy_version not in configs:
        raise ValueError("Unsupported supervisor policy version")
    dataset = None
    registry_sha = None
    selected_clip = None
    if dataset_registry_path is not None:
        if access_ledger_path is None or actor is None:
            raise ValueError("Multiclip supervisor requires dataset registry, access ledger and actor")
        dataset, registry_raw = runner.contracts.read_json(dataset_registry_path)
        runner.contracts.validate_dataset(dataset)
        registry_sha = runner.contracts.sha256_bytes(registry_raw)
        if clip_id is None:
            if len(dataset["clips"]) != 1:
                raise ValueError("Multiclip supervisor requires an explicit clip ID")
            clip_id = dataset["clips"][0]["clipId"]
        selected_clip = next((item for item in dataset["clips"] if item["clipId"] == clip_id), None)
        if selected_clip is None:
            raise ValueError("Unknown multiclip supervisor clip ID")
        runner.contracts.authorize_clip_operation(
            dataset_registry_path, access_ledger_path, clip_id=clip_id,
            actor=actor, operation="RUNNER_INFERENCE",
            authorization_path=unseal_authorization_path)
    initialization_preflight, initialization_raw = read_json(initialization_path)
    runner.validate_initialization(initialization_preflight)
    initialization_sha = sha256_bytes(initialization_raw)
    if initialization_preflight["version"] == runner.MULTICLIP_INITIALIZATION_VERSION:
        if dataset is None or registry_sha is None or selected_clip is None:
            raise ValueError("Multiclip initialization requires gated dataset access")
        checked_clip = runner.validate_dataset_context(
            initialization_preflight, dataset, registry_sha)
        if checked_clip["clipId"] != selected_clip["clipId"]:
            raise ValueError("Initialization clip does not match the authorized clip")
    elif dataset_registry_path is not None:
        raise ValueError("Dataset access arguments require multiclip initialization")
    manifest, initialization, initialization_sha = load_supervisor_inputs(
        manifest_path, initialization_path)
    if initialization_sha != sha256_bytes(initialization_raw):
        raise ValueError("Initialization changed after access authorization")
    primary, primary_raw = read_json(primary_path)
    verifier, verifier_raw = read_json(verifier_path)
    validate_adapter_prediction(primary, manifest, initialization, initialization_sha, "TRACKER_MIL")
    validate_adapter_prediction(verifier, manifest, initialization, initialization_sha, "OPTICAL_FLOW_ROI")
    return supervise(manifest, initialization, initialization_sha,
                     primary, sha256_bytes(primary_raw), verifier, sha256_bytes(verifier_raw),
                     configs[policy_version])


def validate_output_path(path: pathlib.Path):
    output = runner.contracts.absolute_local_path(path)
    runner.contracts._assert_no_reparse_components(output.parent)
    if output.suffix.lower() != ".json" or not output.parent.is_dir() or output.exists():
        raise ValueError("Supervisor output must be a new JSON path in an existing directory")
    try:
        output.relative_to(REPOSITORY_ROOT)
    except ValueError:
        return output
    raise ValueError("Supervisor output must remain outside the Git repository")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--initialization", required=True)
    parser.add_argument("--primary", required=True, help="TrackerMIL prediction JSON")
    parser.add_argument("--verifier", required=True, help="Optical Flow ROI prediction JSON")
    parser.add_argument("--out", required=True)
    parser.add_argument("--dataset-registry")
    parser.add_argument("--access-ledger")
    parser.add_argument("--actor")
    parser.add_argument("--unseal-authorization")
    parser.add_argument("--clip-id")
    parser.add_argument(
        "--policy-version", choices=[CONFIG_VERSION, RISK_CONFIG_VERSION],
        required=True,
        help="Frozen policy; V1 is available only for exact historical replay")
    args = parser.parse_args(argv)
    try:
        output = validate_output_path(pathlib.Path(args.out))
        document = build_supervisor(
            pathlib.Path(args.manifest), pathlib.Path(args.initialization),
            pathlib.Path(args.primary), pathlib.Path(args.verifier),
            pathlib.Path(args.dataset_registry) if args.dataset_registry else None,
            pathlib.Path(args.access_ledger) if args.access_ledger else None,
            args.actor,
            pathlib.Path(args.unseal_authorization) if args.unseal_authorization else None,
            args.clip_id,
            args.policy_version)
        runner.contracts.secure_create_bytes(
            output, (json.dumps(document, indent=2, ensure_ascii=False,
                                allow_nan=False) + "\n").encode("utf-8"))
        print(json.dumps({"status": "COMPLETE", "file": str(output),
                          "runId": document["run"]["runId"],
                          "tracked": sum(point["state"] == "TRACKED"
                                         for track in document["tracks"]
                                         for point in track["points"])}))
    except (ValueError, OSError, KeyError, TypeError, json.JSONDecodeError) as error:
        parser.exit(1, "Multiathlete supervisor unavailable: " + str(error) + "\n")


if __name__ == "__main__":
    main()
