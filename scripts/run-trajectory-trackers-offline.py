#!/usr/bin/env python3
"""Blind, local-only runner for comparable VQC 7.3.4 tracking adapters.

Inputs are restricted to the dense manifest/JPEG pixels and a sanitized frame-0
initialization package. This process has no argument for trajectory GOLD and does
not calculate benchmark metrics or tactical labels.
"""

from __future__ import annotations

import argparse
import ctypes
import datetime as dt
import hashlib
import json
import math
import os
import pathlib
import platform
import sys
import time
from importlib.util import module_from_spec, spec_from_file_location
from typing import Callable

import cv2
import numpy as np


PREDICTIONS_VERSION = "VQC-7.3.4-TRACKING-PREDICTIONS-01"
INITIALIZATION_VERSION = "VQC-7.3.4-TRACKING-INITIALIZATION-01"
SEMANTIC_INITIALIZATION_VERSION = "VQC-7.3.4-TRACKING-INITIALIZATION-02"
MULTICLIP_INITIALIZATION_VERSION = "VQC-7.3.4-TRACKING-INITIALIZATION-03"
CONFIG_VERSION = "VQC-7.3.4-TRACKING-CONFIG-01"
IMPLEMENTATION_VERSION = "VQC-7.3.4-TRACKER-ADAPTERS-03"
MANIFEST_VERSION = "VQC-7.3.2-DENSE-PRESNAP-01"
REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[1]
MAX_JSON_BYTES = 2_000_000
MAX_JPEG_BYTES = 15_000_000
contracts_spec = spec_from_file_location(
    "vqc_multiclip_contracts_for_runner",
    pathlib.Path(__file__).resolve().parent / "multiclip_tracking_dataset.py")
contracts = module_from_spec(contracts_spec)
contracts_spec.loader.exec_module(contracts)

ALGORITHMS = {
    "fixed_image": "FIXED_IMAGE",
    "fixed_camera": "FIXED_CAMERA_STABILIZED",
    "mil": "TRACKER_MIL",
    "optical_flow_roi": "OPTICAL_FLOW_ROI",
    "template_multiscale": "TEMPLATE_MULTISCALE",
}

FROZEN_CONFIG = {
    "version": CONFIG_VERSION,
    "opencvThreads": 1,
    "camera": {
        "maxCorners": 800,
        "qualityLevel": 0.01,
        "minDistancePx": 12.0,
        "forwardBackwardMaxPx": 1.5,
        "ransacResidualPx": 2.5,
        "minimumInliers": 12,
        "minimumInlierRatio": 0.45,
        "minimumSpatialCoverage": 0.06,
        "maximumMedianResidualPx": 2.5,
        "maximumScaleChange": 0.04,
        "maximumRotationDegrees": 4.0,
    },
    "opticalFlow": {
        "maxCorners": 48,
        "qualityLevel": 0.01,
        "minDistancePx": 3.0,
        "minimumTrackedFeatures": 4,
        "forwardBackwardMaxPx": 1.5,
        "minimumInlierRatio": 0.5,
        "maximumStepScaleChange": 0.35,
    },
    "template": {
        "scales": [0.85, 0.925, 1.0, 1.075, 1.15],
        "searchRadiusBoxMultiples": 2.25,
        "minimumScore": 0.42,
        "minimumPeakMargin": 0.015,
        "updateTemplate": False,
    },
    "identitySuspicion": {
        "otherToOwnDistanceRatio": 0.75,
        "minimumOwnErrorInitialDiagonals": 0.5,
    },
}


def canonical_json(value) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False, allow_nan=False).encode("utf-8")


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def read_json(path: pathlib.Path) -> tuple[dict, bytes]:
    document, raw = contracts.read_json(path)
    if not 2 <= len(raw) <= MAX_JSON_BYTES:
        raise ValueError("JSON input size outside allowed range")
    return document, raw


def validate_sha(value, label: str) -> str:
    if (not isinstance(value, str) or len(value) != 64 or
            any(char not in "0123456789abcdefABCDEF" for char in value)):
        raise ValueError(f"Invalid {label} SHA-256")
    return value.lower()


def finite_number(value, label: str) -> float:
    if (not isinstance(value, (int, float)) or isinstance(value, bool) or
            not math.isfinite(value)):
        raise ValueError("Invalid numeric value: " + label)
    return float(value)


def validate_box(box: dict) -> dict:
    if not isinstance(box, dict) or set(box) != {"x", "y", "width", "height"}:
        raise ValueError("Malformed initialization box")
    result = {key: finite_number(box[key], key) for key in box}
    if (result["x"] < 0 or result["y"] < 0 or result["width"] <= 0 or
            result["height"] <= 0 or result["x"] + result["width"] > 1.000001 or
            result["y"] + result["height"] > 1.000001):
        raise ValueError("Initialization box outside normalized image")
    return result


def validate_point(point: dict) -> dict:
    if not isinstance(point, dict) or set(point) != {"x", "y"}:
        raise ValueError("Malformed initialization point")
    result = {key: finite_number(point[key], key) for key in point}
    if any(not 0 <= value <= 1 for value in result.values()):
        raise ValueError("Initialization point outside normalized image")
    return result


def validate_manifest(manifest: dict):
    required = {
        "version", "purpose", "automaticMotionApproval", "snapId", "evidenceVersion",
        "analysisRunId", "snapMomentSeconds", "clipStartSeconds", "clipEndSeconds",
        "sourceVideoFile", "sourceVideoSha256", "sourceFrameRate", "sampledFps",
        "windowSeconds", "frameCount", "frames"
    }
    if not required.issubset(manifest) or manifest["version"] != MANIFEST_VERSION or \
            manifest["purpose"] != "OFFLINE_REVIEW_ONLY" or \
            manifest["automaticMotionApproval"] is not False:
        raise ValueError("Incompatible dense manifest")
    frames = manifest["frames"]
    if (not isinstance(frames, list) or not 3 <= len(frames) <= 45 or
            manifest["frameCount"] != len(frames)):
        raise ValueError("Manifest frame count mismatch")
    previous = -math.inf
    for index, frame in enumerate(frames):
        if (not isinstance(frame, dict) or frame.get("index") != index or
                frame.get("file") != f"pre_{index:03d}.jpg" or
                frame.get("phase") != "PRE-SNAP" or
                frame.get("timestampSemantics") != "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS"):
            raise ValueError("Invalid manifest frame")
        timestamp = finite_number(frame.get("timestampSeconds"), "timestampSeconds")
        if timestamp <= previous or timestamp >= finite_number(manifest["snapMomentSeconds"], "snap"):
            raise ValueError("Invalid pre-snap chronology")
        previous = timestamp
        validate_sha(frame.get("sha256"), "frame")


def validate_initialization(document: dict):
    expected_root = {
        "version", "datasetSplit", "purpose", "automaticTacticalApproval",
        "lineage", "athletes"
    }
    version = document.get("version")
    semantic = version in {SEMANTIC_INITIALIZATION_VERSION, MULTICLIP_INITIALIZATION_VERSION}
    multiclip = version == MULTICLIP_INITIALIZATION_VERSION
    if version == SEMANTIC_INITIALIZATION_VERSION:
        expected_root.add("initialPointsSource")
    if multiclip:
        expected_root.update({"datasetContext", "clipAnchorSource"})
    if (set(document) != expected_root or
            version not in {INITIALIZATION_VERSION, SEMANTIC_INITIALIZATION_VERSION,
                            MULTICLIP_INITIALIZATION_VERSION} or
            document["datasetSplit"] != "DEVELOPMENT" or
            document["purpose"] != "OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY" or
            document["automaticTacticalApproval"] is not False):
        raise ValueError("Invalid tracking initialization contract or attempted HOLDOUT")
    if version == SEMANTIC_INITIALIZATION_VERSION:
        source = document.get("initialPointsSource")
        if (not isinstance(source, dict) or set(source) != {
                "version", "sha256", "reviewerId", "reviewStatus"} or
                source["version"] != "VQC-7.3.4-TRACKING-INITIAL-POINTS-01" or
                source["reviewStatus"] != "HUMAN_CONFIRMED_22_OF_22" or
                not isinstance(source["reviewerId"], str) or len(source["reviewerId"].strip()) < 2):
            raise ValueError("Semantic initialization requires a confirmed human sidecar")
        validate_sha(source["sha256"], "initial points")
    if multiclip:
        context = document.get("datasetContext")
        if (not isinstance(context, dict) or set(context) != {
                "datasetId", "videoId", "clipId", "correlationGroupId", "split",
                "sourceDatasetRegistrySha256"} or context["split"] not in contracts.SPLITS):
            raise ValueError("Malformed multiclip dataset context")
        validate_sha(context["sourceDatasetRegistrySha256"], "dataset registry")
        source = document.get("clipAnchorSource")
        if (not isinstance(source, dict) or set(source) != {
                "version", "sha256", "reviewerId", "reviewStatus"} or
                source["version"] != contracts.ANCHOR_VERSION or
                source["reviewStatus"] != "HUMAN_CONFIRMED_22_OF_22" or
                not isinstance(source["reviewerId"], str) or len(source["reviewerId"].strip()) < 2):
            raise ValueError("Multiclip initialization requires a confirmed human clip anchor")
        validate_sha(source["sha256"], "clip anchor")
    lineage_fields = {
        "snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256",
        "sourceManifestSha256", "sourceFrame0Sha256",
        "frameCount", "width", "height", "timestampSemantics"
    }
    lineage_fields.add("sourceClipAnchorSha256" if multiclip else "sourceCoachGoldSha256")
    lineage = document["lineage"]
    if not isinstance(lineage, dict) or set(lineage) != lineage_fields:
        raise ValueError("Malformed initialization lineage")
    for key in ("sourceVideoSha256", "sourceManifestSha256",
                "sourceClipAnchorSha256" if multiclip else "sourceCoachGoldSha256",
                "sourceFrame0Sha256"):
        validate_sha(lineage[key], key)
    if multiclip and lineage["sourceClipAnchorSha256"] != document["clipAnchorSource"]["sha256"]:
        raise ValueError("Clip-anchor source hash mismatch")
    if (lineage["timestampSemantics"] != "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS" or
            not isinstance(lineage["frameCount"], int) or not 3 <= lineage["frameCount"] <= 45 or
            not isinstance(lineage["width"], int) or lineage["width"] <= 0 or
            not isinstance(lineage["height"], int) or lineage["height"] <= 0):
        raise ValueError("Invalid initialization dimensions or timing semantics")
    athletes = document["athletes"]
    if not isinstance(athletes, list) or len(athletes) != 22:
        raise ValueError("Initialization requires exactly 22 athletes")
    ids, annotations = set(), set()
    for athlete in athletes:
        if (not isinstance(athlete, dict) or set(athlete) != {
                "athleteId", "sourceAnnotationId", "box", "initialPoint",
                "initialPointSemantics"}):
            raise ValueError("Malformed initialization athlete")
        athlete_id = athlete["athleteId"]
        annotation_id = athlete["sourceAnnotationId"]
        if (not isinstance(athlete_id, str) or not athlete_id or athlete_id in ids or
                not isinstance(annotation_id, str) or not annotation_id or annotation_id in annotations):
            raise ValueError("Duplicate or invalid initialization identity")
        ids.add(athlete_id)
        annotations.add(annotation_id)
        validate_box(athlete["box"])
        if athlete["initialPoint"] is None:
            if athlete["initialPointSemantics"] is not None:
                raise ValueError("Initial point semantics without a point")
            if semantic:
                raise ValueError("Semantic initialization cannot omit a human TORSO_CENTER")
        elif athlete["initialPointSemantics"] != "TORSO_CENTER":
            raise ValueError("Human initial point must have TORSO_CENTER semantics")
        else:
            validate_point(athlete["initialPoint"])


def load_inputs(manifest_path: pathlib.Path, initialization_path: pathlib.Path):
    manifest, manifest_raw = read_json(manifest_path)
    initialization, initialization_raw = read_json(initialization_path)
    validate_manifest(manifest)
    validate_initialization(initialization)
    lineage = initialization["lineage"]
    manifest_sha = sha256_bytes(manifest_raw)
    if manifest_sha != lineage["sourceManifestSha256"]:
        raise ValueError("Initialization references a different manifest")
    for key in ("snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256", "frameCount"):
        if manifest.get(key) != lineage.get(key):
            raise ValueError("Manifest/initialization lineage mismatch: " + key)
    if manifest["frames"][0]["sha256"] != lineage["sourceFrame0Sha256"]:
        raise ValueError("Initialization frame-0 hash mismatch")

    base = contracts.absolute_local_path(manifest_path).parent
    frames = []
    dimensions = None
    for frame in manifest["frames"]:
        image_path = base / frame["file"]
        raw = contracts.secure_read_bytes(
            image_path, allowed_root=base, expected_sha256=frame["sha256"],
            max_bytes=MAX_JPEG_BYTES)
        if len(raw) < 50:
            raise ValueError("JPEG size outside allowed range at frame " + str(frame["index"]))
        image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("JPEG decode failure at frame " + str(frame["index"]))
        shape = (int(image.shape[1]), int(image.shape[0]))
        if dimensions is None:
            dimensions = shape
        elif shape != dimensions:
            raise ValueError("All tracking frames must have the same resolution")
        frames.append(image)
    if dimensions != (lineage["width"], lineage["height"]):
        raise ValueError("Initialization dimensions do not match JPEGs")
    return manifest, initialization, frames, sha256_bytes(initialization_raw)


def validate_dataset_context(initialization: dict, dataset: dict, registry_sha: str) -> dict:
    context = initialization["datasetContext"]
    clip = next((item for item in dataset["clips"] if item["clipId"] == context["clipId"]), None)
    if clip is None:
        raise ValueError("Initialization references an unknown dataset clip")
    video = next((item for item in dataset["videos"] if item["videoId"] == clip["videoId"]), None)
    expected = {
        "datasetId": dataset["datasetId"], "videoId": clip["videoId"],
        "clipId": clip["clipId"], "correlationGroupId": clip["correlationGroupId"],
        "split": clip["split"], "sourceDatasetRegistrySha256": registry_sha,
    }
    if context != expected or video is None or \
            initialization["lineage"]["sourceVideoSha256"] != video["sourceVideoSha256"] or \
            initialization["lineage"]["sourceManifestSha256"] != clip["lineage"]["denseManifestSha256"]:
        raise ValueError("Initialization dataset context does not match frozen registry")
    frozen = dataset["frozenEvaluation"]
    if (frozen["trackingConfigurationVersion"] != CONFIG_VERSION or
            frozen["trackingConfigurationSha256"] != sha256_bytes(canonical_json(FROZEN_CONFIG))):
        raise ValueError("Runner configuration does not match frozen multiclip registry")
    return clip


def matrix_to_list(matrix: np.ndarray) -> list[float]:
    return [round(float(value), 8) for value in matrix[:2, :].reshape(-1)]


def affine3(matrix2: np.ndarray) -> np.ndarray:
    return np.vstack([np.asarray(matrix2, dtype=np.float64).reshape(2, 3), [0.0, 0.0, 1.0]])


def transform_points(matrix3: np.ndarray, points: np.ndarray) -> np.ndarray:
    reshaped = np.asarray(points, dtype=np.float64).reshape(-1, 2)
    homogeneous = np.column_stack([reshaped, np.ones(len(reshaped))])
    return (matrix3 @ homogeneous.T).T[:, :2]


def box_pixels(box: dict, width: int, height: int) -> tuple[float, float, float, float]:
    return (box["x"] * width, box["y"] * height,
            box["width"] * width, box["height"] * height)


def clamp_pixel_box(box, width: int, height: int):
    x, y, box_width, box_height = map(float, box)
    x0, y0 = max(0.0, x), max(0.0, y)
    x1, y1 = min(float(width), x + box_width), min(float(height), y + box_height)
    if not all(math.isfinite(value) for value in (x0, y0, x1, y1)) or x1 - x0 < 4 or y1 - y0 < 4:
        return None
    return (x0, y0, x1 - x0, y1 - y0)


def transform_box(box, matrix3: np.ndarray, width: int, height: int):
    x, y, box_width, box_height = box
    corners = np.array([[x, y], [x + box_width, y], [x + box_width, y + box_height],
                        [x, y + box_height]], dtype=np.float64)
    moved = transform_points(matrix3, corners)
    x0, y0 = moved.min(axis=0)
    x1, y1 = moved.max(axis=0)
    return clamp_pixel_box((x0, y0, x1 - x0, y1 - y0), width, height)


def exclusion_mask(shape, athletes: list[dict], frame0_to_previous: np.ndarray):
    height, width = shape[:2]
    mask = np.full((height, width), 255, dtype=np.uint8)
    for athlete in athletes:
        transformed = transform_box(box_pixels(athlete["box"], width, height),
                                    frame0_to_previous, width, height)
        if transformed is None:
            continue
        x, y, box_width, box_height = transformed
        margin = max(5, int(round(max(box_width, box_height) * 0.4)))
        x0, y0 = max(0, int(x) - margin), max(0, int(y) - margin)
        x1 = min(width - 1, int(math.ceil(x + box_width)) + margin)
        y1 = min(height - 1, int(math.ceil(y + box_height)) + margin)
        cv2.rectangle(mask, (x0, y0), (x1, y1), 0, thickness=-1)
    return mask


def estimate_camera(frames: list[np.ndarray], manifest: dict, athletes: list[dict]):
    config = FROZEN_CONFIG["camera"]
    identity = np.eye(3, dtype=np.float64)
    estimates = [{
        "frameIndex": 0,
        "frameSha256": manifest["frames"][0]["sha256"],
        "status": "IDENTITY",
        "stepFromPrevious": matrix_to_list(identity),
        "frame0ToFrame": matrix_to_list(identity),
        "frameToFrame0": matrix_to_list(identity),
        "featureCount": 0,
        "inlierCount": 0,
        "inlierRatio": None,
        "spatialCoverage": None,
        "medianResidualPx": None,
        "reason": "FRAME_0_IDENTITY",
    }]
    cumulative = identity
    grays = [cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) for frame in frames]
    camera_available = True
    height, width = grays[0].shape
    for index in range(1, len(grays)):
        if not camera_available:
            estimates.append({
                "frameIndex": index, "frameSha256": manifest["frames"][index]["sha256"],
                "status": "ABSTAINED", "stepFromPrevious": None,
                "frame0ToFrame": None, "frameToFrame0": None,
                "featureCount": 0, "inlierCount": 0, "inlierRatio": None,
                "spatialCoverage": None, "medianResidualPx": None,
                "reason": "PRIOR_CAMERA_ESTIMATE_UNAVAILABLE",
            })
            continue
        mask = exclusion_mask(grays[index - 1].shape, athletes, cumulative)
        previous_points = cv2.goodFeaturesToTrack(
            grays[index - 1], maxCorners=config["maxCorners"],
            qualityLevel=config["qualityLevel"], minDistance=config["minDistancePx"],
            mask=mask, blockSize=7)
        feature_count = 0 if previous_points is None else len(previous_points)
        reason = None
        step = None
        inlier_count = 0
        inlier_ratio = None
        coverage = None
        residual = None
        if previous_points is None or len(previous_points) < config["minimumInliers"]:
            reason = "INSUFFICIENT_BACKGROUND_FEATURES"
        else:
            next_points, forward_status, _ = cv2.calcOpticalFlowPyrLK(
                grays[index - 1], grays[index], previous_points, None,
                winSize=(21, 21), maxLevel=3,
                criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))
            if next_points is None:
                reason = "FORWARD_OPTICAL_FLOW_FAILED"
            else:
                back_points, backward_status, _ = cv2.calcOpticalFlowPyrLK(
                    grays[index], grays[index - 1], next_points, None,
                    winSize=(21, 21), maxLevel=3,
                    criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))
                if back_points is None:
                    reason = "BACKWARD_OPTICAL_FLOW_FAILED"
                else:
                    forward = forward_status.reshape(-1).astype(bool)
                    backward = backward_status.reshape(-1).astype(bool)
                    fb = np.linalg.norm(previous_points.reshape(-1, 2) - back_points.reshape(-1, 2), axis=1)
                    good = forward & backward & np.isfinite(fb) & (fb <= config["forwardBackwardMaxPx"])
                    source = previous_points.reshape(-1, 2)[good]
                    target = next_points.reshape(-1, 2)[good]
                    feature_count = int(len(source))
                    if len(source) < config["minimumInliers"]:
                        reason = "INSUFFICIENT_FORWARD_BACKWARD_FEATURES"
                    else:
                        matrix2, inlier_mask = cv2.estimateAffinePartial2D(
                            source, target, method=cv2.RANSAC,
                            ransacReprojThreshold=config["ransacResidualPx"],
                            maxIters=2000, confidence=0.99, refineIters=10)
                        if matrix2 is None or inlier_mask is None:
                            reason = "RANSAC_CAMERA_MODEL_FAILED"
                        else:
                            inliers = inlier_mask.reshape(-1).astype(bool)
                            inlier_count = int(inliers.sum())
                            inlier_ratio = inlier_count / len(source)
                            inlier_source = source[inliers]
                            if len(inlier_source):
                                extent = np.ptp(inlier_source, axis=0)
                                coverage = float((extent[0] * extent[1]) / (width * height))
                                predicted = cv2.transform(inlier_source.reshape(-1, 1, 2), matrix2).reshape(-1, 2)
                                residual = float(np.median(np.linalg.norm(predicted - target[inliers], axis=1)))
                            a, b = float(matrix2[0, 0]), float(matrix2[0, 1])
                            scale = math.hypot(a, b)
                            rotation = abs(math.degrees(math.atan2(b, a)))
                            if inlier_count < config["minimumInliers"]:
                                reason = "CAMERA_INLIERS_BELOW_MINIMUM"
                            elif inlier_ratio < config["minimumInlierRatio"]:
                                reason = "CAMERA_INLIER_RATIO_BELOW_MINIMUM"
                            elif coverage is None or coverage < config["minimumSpatialCoverage"]:
                                reason = "CAMERA_SPATIAL_COVERAGE_BELOW_MINIMUM"
                            elif residual is None or residual > config["maximumMedianResidualPx"]:
                                reason = "CAMERA_RESIDUAL_ABOVE_MAXIMUM"
                            elif abs(scale - 1.0) > config["maximumScaleChange"]:
                                reason = "CAMERA_SCALE_CHANGE_ABOVE_MAXIMUM"
                            elif rotation > config["maximumRotationDegrees"]:
                                reason = "CAMERA_ROTATION_ABOVE_MAXIMUM"
                            else:
                                step = affine3(matrix2)
        if step is None:
            camera_available = False
            estimates.append({
                "frameIndex": index, "frameSha256": manifest["frames"][index]["sha256"],
                "status": "ABSTAINED", "stepFromPrevious": None,
                "frame0ToFrame": None, "frameToFrame0": None,
                "featureCount": feature_count, "inlierCount": inlier_count,
                "inlierRatio": None if inlier_ratio is None else round(inlier_ratio, 6),
                "spatialCoverage": None if coverage is None else round(coverage, 6),
                "medianResidualPx": None if residual is None else round(residual, 6),
                "reason": reason or "CAMERA_ESTIMATE_REJECTED",
            })
            continue
        cumulative = step @ cumulative
        inverse = np.linalg.inv(cumulative)
        estimates.append({
            "frameIndex": index, "frameSha256": manifest["frames"][index]["sha256"],
            "status": "ESTIMATED", "stepFromPrevious": matrix_to_list(step),
            "frame0ToFrame": matrix_to_list(cumulative),
            "frameToFrame0": matrix_to_list(inverse),
            "featureCount": feature_count, "inlierCount": inlier_count,
            "inlierRatio": round(float(inlier_ratio), 6),
            "spatialCoverage": round(float(coverage), 6),
            "medianResidualPx": round(float(residual), 6),
            "reason": "ROBUST_PARTIAL_AFFINE_ACCEPTED",
        })
    return estimates


def list_to_affine3(values: list[float]) -> np.ndarray:
    return affine3(np.asarray(values, dtype=np.float64).reshape(2, 3))


def normalized_box(box, width: int, height: int):
    x, y, box_width, box_height = box
    result = {
        "x": round(x / width, 8), "y": round(y / height, 8),
        "width": round(box_width / width, 8), "height": round(box_height / height, 8),
    }
    validate_box(result)
    return result


def anchor_for_athlete(athlete: dict, pixel_box, width: int, height: int):
    x, y, box_width, box_height = pixel_box
    if athlete["initialPoint"] is None:
        return (x + box_width / 2.0, y + box_height / 2.0), "BOX_GEOMETRIC_CENTER"
    point = athlete["initialPoint"]
    return (point["x"] * width, point["y"] * height), "TORSO_CENTER_TRACKED"


def anchor_ratios(athlete: dict, pixel_box, width: int, height: int):
    x, y, box_width, box_height = pixel_box
    anchor, semantics = anchor_for_athlete(athlete, pixel_box, width, height)
    return ((anchor[0] - x) / box_width, (anchor[1] - y) / box_height), semantics


def tracked_point(frame: dict, box, athlete: dict, width: int, height: int,
                  confidence, reason: str):
    ratios, semantics = anchor_ratios(athlete, box_pixels(athlete["box"], width, height), width, height)
    x, y, box_width, box_height = box
    position = {"x": round((x + ratios[0] * box_width) / width, 8),
                "y": round((y + ratios[1] * box_height) / height, 8)}
    validate_point(position)
    return {
        "frameIndex": frame["index"], "frameSha256": frame["sha256"],
        "timestampSeconds": frame["timestampSeconds"], "state": "TRACKED",
        "position": position, "positionSemantics": semantics,
        "box": normalized_box(box, width, height),
        "confidenceDiagnostic": None if confidence is None else round(float(confidence), 6),
        "reason": reason,
    }


def absent_point(frame: dict, state: str, reason: str):
    return {
        "frameIndex": frame["index"], "frameSha256": frame["sha256"],
        "timestampSeconds": frame["timestampSeconds"], "state": state,
        "position": None, "positionSemantics": None, "box": None,
        "confidenceDiagnostic": None, "reason": reason,
    }


def fixed_track(athlete: dict, manifest: dict, width: int, height: int,
                camera: list[dict], stabilized: bool):
    initial = box_pixels(athlete["box"], width, height)
    points = []
    for frame in manifest["frames"]:
        if frame["index"] == 0 or not stabilized:
            box = initial
        else:
            estimate = camera[frame["index"]]
            if estimate["status"] == "ABSTAINED":
                points.append(absent_point(frame, "ABSTAINED", "CAMERA_TRANSFORM_UNAVAILABLE"))
                continue
            box = transform_box(initial, list_to_affine3(estimate["frame0ToFrame"]), width, height)
            if box is None:
                points.append(absent_point(frame, "ABSTAINED", "CAMERA_TRANSFORMED_BOX_INVALID"))
                continue
        points.append(tracked_point(
            frame, box, athlete, width, height, 1.0,
            "FIXED_IN_IMAGE_BASELINE" if not stabilized else "FIXED_IN_STABILIZED_FIELD_BASELINE"))
    return points


def mil_track(athlete: dict, frames: list[np.ndarray], manifest: dict,
              width: int, height: int, seed: int):
    initial = box_pixels(athlete["box"], width, height)
    tracker_box = tuple(int(round(value)) for value in initial)
    cv2.setRNGSeed(seed)
    tracker = cv2.TrackerMIL_create()
    tracker.init(frames[0], tracker_box)
    points = [tracked_point(manifest["frames"][0], initial, athlete, width, height, None,
                            "FRAME_0_INITIALIZATION")]
    for index in range(1, len(frames)):
        ok, candidate = tracker.update(frames[index])
        box = clamp_pixel_box(candidate, width, height) if ok else None
        if box is None:
            points.append(absent_point(manifest["frames"][index], "LOST",
                                       "TRACKER_MIL_UPDATE_FAILED"))
        else:
            points.append(tracked_point(manifest["frames"][index], box, athlete, width, height,
                                        None, "TRACKER_MIL_UPDATE_ACCEPTED"))
    return points


def roi_flow_track(athlete: dict, frames: list[np.ndarray], manifest: dict,
                   width: int, height: int):
    config = FROZEN_CONFIG["opticalFlow"]
    grays = [cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) for frame in frames]
    current = box_pixels(athlete["box"], width, height)
    points = [tracked_point(manifest["frames"][0], current, athlete, width, height, 1.0,
                            "FRAME_0_INITIALIZATION")]
    available = True
    for index in range(1, len(frames)):
        frame = manifest["frames"][index]
        if not available:
            points.append(absent_point(frame, "ABSTAINED", "PRIOR_ROI_TRACK_LOST"))
            continue
        x, y, box_width, box_height = current
        mask = np.zeros_like(grays[index - 1])
        x0, y0 = max(0, int(math.floor(x))), max(0, int(math.floor(y)))
        x1, y1 = min(width, int(math.ceil(x + box_width))), min(height, int(math.ceil(y + box_height)))
        mask[y0:y1, x0:x1] = 255
        previous = cv2.goodFeaturesToTrack(
            grays[index - 1], maxCorners=config["maxCorners"],
            qualityLevel=config["qualityLevel"], minDistance=config["minDistancePx"],
            mask=mask, blockSize=3)
        reason = None
        next_box = None
        quality = None
        if previous is None or len(previous) < config["minimumTrackedFeatures"]:
            reason = "ROI_FEATURES_BELOW_MINIMUM"
        else:
            target, forward_status, _ = cv2.calcOpticalFlowPyrLK(
                grays[index - 1], grays[index], previous, None,
                winSize=(15, 15), maxLevel=3,
                criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))
            if target is None:
                reason = "ROI_FORWARD_FLOW_FAILED"
            else:
                backward, backward_status, _ = cv2.calcOpticalFlowPyrLK(
                    grays[index], grays[index - 1], target, None,
                    winSize=(15, 15), maxLevel=3,
                    criteria=(cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 30, 0.01))
                if backward is None:
                    reason = "ROI_BACKWARD_FLOW_FAILED"
                else:
                    fb = np.linalg.norm(previous.reshape(-1, 2) - backward.reshape(-1, 2), axis=1)
                    good = (forward_status.reshape(-1).astype(bool) &
                            backward_status.reshape(-1).astype(bool) &
                            np.isfinite(fb) & (fb <= config["forwardBackwardMaxPx"]))
                    source = previous.reshape(-1, 2)[good]
                    destination = target.reshape(-1, 2)[good]
                    if len(source) < config["minimumTrackedFeatures"]:
                        reason = "ROI_FORWARD_BACKWARD_FEATURES_BELOW_MINIMUM"
                    else:
                        matrix2, inliers_raw = cv2.estimateAffinePartial2D(
                            source, destination, method=cv2.RANSAC,
                            ransacReprojThreshold=2.0, maxIters=1000,
                            confidence=0.99, refineIters=10)
                        if matrix2 is None or inliers_raw is None:
                            reason = "ROI_RANSAC_FAILED"
                        else:
                            inlier_ratio = float(inliers_raw.reshape(-1).mean())
                            scale = math.hypot(float(matrix2[0, 0]), float(matrix2[0, 1]))
                            if inlier_ratio < config["minimumInlierRatio"]:
                                reason = "ROI_INLIER_RATIO_BELOW_MINIMUM"
                            elif abs(scale - 1.0) > config["maximumStepScaleChange"]:
                                reason = "ROI_SCALE_CHANGE_ABOVE_MAXIMUM"
                            else:
                                next_box = transform_box(current, affine3(matrix2), width, height)
                                quality = inlier_ratio
                                if next_box is None:
                                    reason = "ROI_TRANSFORMED_BOX_INVALID"
        if next_box is None:
            available = False
            points.append(absent_point(frame, "LOST", reason or "ROI_TRACK_LOST"))
        else:
            current = next_box
            points.append(tracked_point(frame, current, athlete, width, height, quality,
                                        "ROI_OPTICAL_FLOW_ACCEPTED"))
    return points


def template_candidates(search: np.ndarray, template: np.ndarray, scales: list[float]):
    candidates = []
    for scale in scales:
        target_width = max(4, int(round(template.shape[1] * scale)))
        target_height = max(4, int(round(template.shape[0] * scale)))
        if target_width > search.shape[1] or target_height > search.shape[0]:
            continue
        resized = cv2.resize(template, (target_width, target_height), interpolation=cv2.INTER_LINEAR)
        if float(np.std(resized)) < 1e-6:
            continue
        scores = cv2.matchTemplate(search, resized, cv2.TM_CCOEFF_NORMED)
        if not np.all(np.isfinite(scores)):
            continue
        _, best, _, location = cv2.minMaxLoc(scores)
        suppressed = scores.copy()
        radius_x = max(2, target_width // 3)
        radius_y = max(2, target_height // 3)
        lx, ly = location
        suppressed[max(0, ly - radius_y):min(scores.shape[0], ly + radius_y + 1),
                   max(0, lx - radius_x):min(scores.shape[1], lx + radius_x + 1)] = -1.0
        second = float(np.max(suppressed)) if suppressed.size else -1.0
        candidates.append((float(best), second, location, target_width, target_height, scale))
    return candidates


def template_track(athlete: dict, frames: list[np.ndarray], manifest: dict,
                   width: int, height: int, camera: list[dict]):
    config = FROZEN_CONFIG["template"]
    grays = [cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY) for frame in frames]
    initial = box_pixels(athlete["box"], width, height)
    x, y, box_width, box_height = initial
    crop = grays[0][int(math.floor(y)):int(math.ceil(y + box_height)),
                    int(math.floor(x)):int(math.ceil(x + box_width))]
    points = [tracked_point(manifest["frames"][0], initial, athlete, width, height, 1.0,
                            "FRAME_0_INITIALIZATION")]
    if crop.size == 0 or min(crop.shape) < 4 or float(np.std(crop)) < 1e-6:
        return points + [absent_point(frame, "ABSTAINED", "INITIAL_TEMPLATE_INVALID")
                         for frame in manifest["frames"][1:]]
    current = initial
    for index in range(1, len(frames)):
        frame = manifest["frames"][index]
        cx = current[0] + current[2] / 2
        cy = current[1] + current[3] / 2
        estimate = camera[index]
        if estimate["status"] != "ABSTAINED":
            moved = transform_points(list_to_affine3(estimate["stepFromPrevious"]),
                                     np.array([[cx, cy]], dtype=np.float64))[0]
            cx, cy = float(moved[0]), float(moved[1])
        radius = config["searchRadiusBoxMultiples"] * max(current[2], current[3])
        sx0, sy0 = max(0, int(math.floor(cx - radius))), max(0, int(math.floor(cy - radius)))
        sx1, sy1 = min(width, int(math.ceil(cx + radius))), min(height, int(math.ceil(cy + radius)))
        search = grays[index][sy0:sy1, sx0:sx1]
        candidates = template_candidates(search, crop, config["scales"]) if search.size else []
        if not candidates:
            points.append(absent_point(frame, "UNCERTAIN", "NO_VALID_TEMPLATE_SCALE"))
            continue
        candidates.sort(key=lambda item: item[0], reverse=True)
        best = candidates[0]
        competing = max([best[1]] + [item[0] for item in candidates[1:]])
        margin = best[0] - competing
        if best[0] < config["minimumScore"] or margin < config["minimumPeakMargin"]:
            points.append(absent_point(
                frame, "UNCERTAIN",
                f"TEMPLATE_AMBIGUOUS_SCORE_{best[0]:.4f}_MARGIN_{margin:.4f}"))
            continue
        location, target_width, target_height = best[2], best[3], best[4]
        candidate_box = clamp_pixel_box(
            (sx0 + location[0], sy0 + location[1], target_width, target_height), width, height)
        if candidate_box is None:
            points.append(absent_point(frame, "LOST", "TEMPLATE_BOX_INVALID"))
            continue
        current = candidate_box
        points.append(tracked_point(frame, current, athlete, width, height,
                                    max(0.0, min(1.0, best[0])),
                                    f"TEMPLATE_ACCEPTED_MARGIN_{margin:.4f}"))
    return points


def get_peak_working_set_bytes() -> int:
    if os.name == "nt":
        from ctypes import wintypes

        class ProcessMemoryCounters(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD), ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t), ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t), ("PeakPagefileUsage", ctypes.c_size_t),
            ]
        counters = ProcessMemoryCounters()
        counters.cb = ctypes.sizeof(counters)
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        psapi = ctypes.WinDLL("psapi", use_last_error=True)
        kernel32.GetCurrentProcess.restype = wintypes.HANDLE
        psapi.GetProcessMemoryInfo.argtypes = (
            wintypes.HANDLE, ctypes.POINTER(ProcessMemoryCounters), wintypes.DWORD)
        psapi.GetProcessMemoryInfo.restype = wintypes.BOOL
        success = psapi.GetProcessMemoryInfo(
            kernel32.GetCurrentProcess(), ctypes.byref(counters), counters.cb)
        return int(counters.PeakWorkingSetSize) if success else 0
    try:
        import resource
        usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return int(usage * (1024 if sys.platform != "darwin" else 1))
    except (ImportError, AttributeError):
        return 0


def build_predictions(manifest_path: pathlib.Path, initialization_path: pathlib.Path,
                      algorithm_key: str, repetition: int, seed: int,
                      dataset_registry_path: pathlib.Path | None = None,
                      access_ledger_path: pathlib.Path | None = None,
                      actor: str | None = None,
                      unseal_authorization_path: pathlib.Path | None = None,
                      clip_id: str | None = None) -> dict:
    # The frozen registry is the only input read before the split gate. For a
    # sealed clip, even sanitized initialization coordinates remain inaccessible
    # until authorization succeeds.
    dataset = None
    registry_sha = None
    selected_clip = None
    if dataset_registry_path is not None:
        if access_ledger_path is None or actor is None:
            raise ValueError("Multiclip runner requires dataset registry, access ledger and actor")
        dataset, registry_raw = contracts.read_json(dataset_registry_path)
        contracts.validate_dataset(dataset)
        registry_sha = contracts.sha256_bytes(registry_raw)
        if clip_id is None:
            if len(dataset["clips"]) != 1:
                raise ValueError("Multiclip runner requires an explicit clip ID")
            clip_id = dataset["clips"][0]["clipId"]
        selected_clip = next((item for item in dataset["clips"] if item["clipId"] == clip_id), None)
        if selected_clip is None:
            raise ValueError("Unknown multiclip runner clip ID")
        contracts.authorize_clip_operation(
            dataset_registry_path, access_ledger_path, clip_id=clip_id,
            actor=actor, operation="RUNNER_INFERENCE",
            authorization_path=unseal_authorization_path)
    initialization_preflight, initialization_raw = read_json(initialization_path)
    validate_initialization(initialization_preflight)
    initialization_sha = sha256_bytes(initialization_raw)
    if initialization_preflight["version"] == MULTICLIP_INITIALIZATION_VERSION:
        if dataset is None or registry_sha is None or selected_clip is None:
            raise ValueError("Multiclip initialization requires gated dataset access")
        context = validate_dataset_context(initialization_preflight, dataset, registry_sha)
        if context["clipId"] != selected_clip["clipId"]:
            raise ValueError("Initialization clip does not match the authorized clip")
    elif dataset_registry_path is not None:
        raise ValueError("Dataset access arguments require multiclip initialization")
    manifest, initialization, frames, checked_initialization_sha = load_inputs(
        manifest_path, initialization_path)
    if checked_initialization_sha != initialization_sha:
        raise ValueError("Initialization changed after access authorization")
    algorithm = ALGORITHMS[algorithm_key]
    cv2.setNumThreads(FROZEN_CONFIG["opencvThreads"])
    cv2.ocl.setUseOpenCL(False)
    cv2.setRNGSeed(seed)
    wall_start = time.perf_counter()
    cpu_start = time.process_time()

    camera = estimate_camera(frames, manifest, initialization["athletes"])
    width, height = initialization["lineage"]["width"], initialization["lineage"]["height"]
    tracks = []
    for athlete_index, athlete in enumerate(initialization["athletes"]):
        if algorithm == "FIXED_IMAGE":
            points = fixed_track(athlete, manifest, width, height, camera, False)
        elif algorithm == "FIXED_CAMERA_STABILIZED":
            points = fixed_track(athlete, manifest, width, height, camera, True)
        elif algorithm == "TRACKER_MIL":
            points = mil_track(athlete, frames, manifest, width, height,
                               min(2_147_483_647, seed + athlete_index * 1009))
        elif algorithm == "OPTICAL_FLOW_ROI":
            points = roi_flow_track(athlete, frames, manifest, width, height)
        elif algorithm == "TEMPLATE_MULTISCALE":
            points = template_track(athlete, frames, manifest, width, height, camera)
        else:
            raise ValueError("Unsupported algorithm")
        initial = box_pixels(athlete["box"], width, height)
        tracks.append({
            "athleteId": athlete["athleteId"],
            "sourceAnnotationId": athlete["sourceAnnotationId"],
            "initializationBox": athlete["box"],
            "normalizationDiagonalPx": round(math.hypot(initial[2], initial[3]), 8),
            "points": points,
        })

    wall = time.perf_counter() - wall_start
    cpu = time.process_time() - cpu_start
    configuration_sha = sha256_bytes(canonical_json(FROZEN_CONFIG))
    run_material = canonical_json({
        "manifest": initialization["lineage"]["sourceManifestSha256"],
        "initialization": initialization_sha, "algorithm": algorithm,
        "repetition": repetition, "seed": seed, "configuration": configuration_sha,
        "implementationVersion": IMPLEMENTATION_VERSION,
    })
    result = {
        "version": PREDICTIONS_VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": "OFFLINE_TRACKING_BENCHMARK_PREDICTIONS_ONLY",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "identityStatus": "INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0",
        "inputPolicy": "MANIFEST_PIXELS_AND_FRAME_0_INITIALIZATION_ONLY",
        "sourceInitializationSha256": initialization_sha,
        "lineage": initialization["lineage"],
        "run": {
            "runId": "tracking-" + sha256_bytes(run_material)[:24],
            "createdAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
            "algorithm": algorithm,
            "repetition": repetition,
            "seed": seed,
            "implementationVersion": IMPLEMENTATION_VERSION,
            "configurationSha256": configuration_sha,
            "configuration": FROZEN_CONFIG,
            "environment": {
                "python": platform.python_version(), "opencv": cv2.__version__,
                "numpy": np.__version__, "platform": platform.platform(),
            },
            "performance": {
                "wallTimeSeconds": round(wall, 8),
                "processCpuSeconds": round(cpu, 8),
                "peakWorkingSetBytes": get_peak_working_set_bytes(),
                "cpuToWallRatio": round(cpu / wall, 8) if wall > 0 else None,
            },
        },
        "camera": {"model": "PARTIAL_AFFINE_RANSAC", "estimates": camera},
        "tracks": tracks,
    }
    if initialization["version"] == MULTICLIP_INITIALIZATION_VERSION:
        result["datasetContext"] = initialization["datasetContext"]
    return result


def validate_output_path(path: pathlib.Path):
    output = contracts.absolute_local_path(path)
    contracts._assert_no_reparse_components(output.parent)
    if output.suffix.lower() != ".json" or not output.parent.is_dir() or output.exists():
        raise ValueError("Prediction output must be a new JSON path in an existing directory")
    try:
        output.relative_to(REPOSITORY_ROOT)
    except ValueError:
        return output
    raise ValueError("Prediction output must remain outside the Git repository")


def write_new_json(path: pathlib.Path, document: dict):
    encoded = (json.dumps(document, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")
    contracts.secure_create_bytes(path, encoded)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--initialization", required=True)
    parser.add_argument("--algorithm", required=True, choices=sorted(ALGORITHMS))
    parser.add_argument("--repetition", type=int, required=True)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--dataset-registry")
    parser.add_argument("--access-ledger")
    parser.add_argument("--actor")
    parser.add_argument("--unseal-authorization")
    parser.add_argument("--clip-id")
    args = parser.parse_args(argv)
    if not 1 <= args.repetition <= 100:
        parser.error("--repetition must be in 1..100")
    if not 0 <= args.seed <= 2_147_483_647:
        parser.error("--seed must be in 0..2147483647")
    try:
        output = validate_output_path(pathlib.Path(args.out))
        predictions = build_predictions(
            pathlib.Path(args.manifest), pathlib.Path(args.initialization),
            args.algorithm, args.repetition, args.seed,
            pathlib.Path(args.dataset_registry) if args.dataset_registry else None,
            pathlib.Path(args.access_ledger) if args.access_ledger else None,
            args.actor,
            pathlib.Path(args.unseal_authorization) if args.unseal_authorization else None,
            args.clip_id)
        write_new_json(output, predictions)
        print(json.dumps({
            "status": "COMPLETE", "file": str(output),
            "algorithm": predictions["run"]["algorithm"],
            "runId": predictions["run"]["runId"],
            "wallTimeSeconds": predictions["run"]["performance"]["wallTimeSeconds"],
        }))
    except (ValueError, OSError, KeyError, TypeError, cv2.error) as error:
        parser.exit(1, "Tracking runner unavailable: " + str(error) + "\n")


if __name__ == "__main__":
    main()
