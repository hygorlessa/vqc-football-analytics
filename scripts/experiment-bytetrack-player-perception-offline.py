#!/usr/bin/env python3
"""Offline ByteTrack challenger for VQC player detections; NEVER a tactical classifier.

Replays an EXISTING, hash-verified VQC dense PRE-SNAP detection batch. This
module does not run a detector, fetch weights, read GOLD, call cloud services,
or write into any VQC product collection. It only produces unverified tracklets.
The separate coach-GOLD benchmark must remain blinded to this runner.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = "VQC-7.4.1-BYTETRACK-PERCEPTION-PILOT-01"
DETECTIONS_CONTRACT = "VQC-7.3.2-PLAYER-DETECTIONS-01"
# Pre-registered pilot settings; changing them requires a new experiment.
MIN_CONSECUTIVE_FRAMES = 1
MATCH_IOU = 0.5
MATCH_AMBIGUITY_MARGIN = 0.05
COORDINATE_SCALE = 10000.0
MAX_MANIFEST_BYTES = 500_000
MAX_DETECTIONS_BYTES = 2_000_000
# Fixed diagnostic variant; not calibrated against GOLD or chosen for production.
ORIGINAL_HIGH_CONF_THRESHOLD = 0.6
DIAGNOSTIC_HIGH_CONF_THRESHOLD = 0.4

def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()

def outside_repo(path: Path, *, must_exist: bool) -> Path:
    resolved = path.resolve(strict=must_exist)
    if resolved == ROOT or ROOT in resolved.parents:
        raise ValueError("PRIVATE_INPUT_OR_OUTPUT_INSIDE_GIT_REPOSITORY")
    return resolved

def bounded_json(path: Path, max_bytes: int) -> tuple[dict, str]:
    if not path.is_file() or not 2 <= path.stat().st_size <= max_bytes:
        raise ValueError("INPUT_MISSING_OR_SIZE_INVALID")
    raw = path.read_bytes()
    value = json.loads(raw)
    if not isinstance(value, dict):
        raise ValueError("EXPECTED_JSON_OBJECT")
    return value, sha256(raw)

def detector_module():
    spec = importlib.util.spec_from_file_location(
        "vqc_experiment_detector_validator", ROOT / "scripts" / "detect-players-offline.py"
    )
    if spec is None or spec.loader is None:
        raise RuntimeError("VQC_DETECTOR_VALIDATOR_UNAVAILABLE")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

def finite_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)

def validate_box(box: dict) -> None:
    if not isinstance(box, dict) or set(box) != {"x", "y", "width", "height"}:
        raise ValueError("MALFORMED_NORMALIZED_BOX")
    if not all(finite_number(value) for value in box.values()):
        raise ValueError("NONFINITE_NORMALIZED_BOX")
    if not (0 <= box["x"] <= 1 and 0 <= box["y"] <= 1 and
            0 < box["width"] <= 1 and 0 < box["height"] <= 1 and
            box["x"] + box["width"] <= 1.0000001 and
            box["y"] + box["height"] <= 1.0000001):
        raise ValueError("INVALID_NORMALIZED_BOX_BOUNDS")

def preflight(manifest_path: Path, detections_path: Path, *, development_confirmed: bool) -> dict:
    if not development_confirmed:
        raise ValueError("EXPLICIT_DEVELOPMENT_CONFIRMATION_REQUIRED")
    manifest_path = outside_repo(manifest_path, must_exist=True)
    detections_path = outside_repo(detections_path, must_exist=True)
    if manifest_path == detections_path:
        raise ValueError("INPUT_PATH_ALIAS")
    manifest, manifest_hash = bounded_json(manifest_path, MAX_MANIFEST_BYTES)
    detector = detector_module()
    detector.validate_manifest_document(manifest)
    if manifest.get("datasetSplit", "DEVELOPMENT") != "DEVELOPMENT":
        raise ValueError("NON_DEVELOPMENT_DATASET_REFUSED")
    if manifest.get("automaticMotionApproval", False) is not False:
        raise ValueError("MOTION_APPROVAL_FORBIDDEN")
    if not finite_number(manifest.get("sampledFps")) or not 1 <= manifest["sampledFps"] <= 15:
        raise ValueError("INVALID_SAMPLED_FPS")
    for item in manifest["frames"]:
        detector.verified_jpeg(manifest_path.parent, item)
    detection, detection_hash = bounded_json(detections_path, MAX_DETECTIONS_BYTES)
    if set(detection) != {"version", "source", "snapId", "evidenceVersion",
                           "analysisRunId", "detectorId", "detectorVersion", "frames"}:
        raise ValueError("DETECTION_ROOT_SCHEMA_MISMATCH")
    if detection["version"] != DETECTIONS_CONTRACT or detection["source"] != "EXTERNAL_OFFLINE_DETECTOR":
        raise ValueError("DETECTION_CONTRACT_MISMATCH")
    for name in ("snapId", "analysisRunId", "evidenceVersion"):
        if detection[name] != manifest[name]:
            raise ValueError("DETECTION_LINEAGE_MISMATCH: " + name)
    for name in ("detectorId", "detectorVersion"):
        if not isinstance(detection[name], str) or not 1 <= len(detection[name]) <= 120:
            raise ValueError("DETECTOR_PROVENANCE_INVALID")
    frames = detection["frames"]
    if not isinstance(frames, list) or len(frames) != manifest["frameCount"]:
        raise ValueError("INCOMPLETE_DETECTION_COVERAGE")
    manifest_frames = {f["index"]: f for f in manifest["frames"]}
    seen = set()
    for frame in frames:
        if not isinstance(frame, dict) or set(frame) != {
            "frameIndex", "frameSha256", "timestampSeconds", "candidates"
        }:
            raise ValueError("DETECTION_FRAME_SCHEMA_MISMATCH")
        index = frame["frameIndex"]
        if not isinstance(index, int) or isinstance(index, bool) or index in seen or index not in manifest_frames:
            raise ValueError("INVALID_OR_DUPLICATE_FRAME_INDEX")
        seen.add(index)
        expected = manifest_frames[index]
        if (not isinstance(frame["frameSha256"], str) or
            frame["frameSha256"].lower() != expected["sha256"].lower() or
            not finite_number(frame["timestampSeconds"]) or
            abs(frame["timestampSeconds"] - expected["timestampSeconds"]) > 0.0005):
            raise ValueError("FRAME_HASH_OR_TIMESTAMP_MISMATCH")
        candidates = frame["candidates"]
        if not isinstance(candidates, list) or len(candidates) > 80:
            raise ValueError("DETECTION_CANDIDATE_CAP_INVALID")
        ids = set()
        for candidate in candidates:
            if not isinstance(candidate, dict) or set(candidate) != {
                "detectionId", "className", "box", "modelScore"
            } or candidate["className"] != "PERSON_CANDIDATE":
                raise ValueError("DETECTION_CANDIDATE_SCHEMA_MISMATCH")
            cid = candidate["detectionId"]
            if not isinstance(cid, str) or not 1 <= len(cid) <= 120 or cid in ids:
                raise ValueError("INVALID_OR_DUPLICATE_DETECTION_ID")
            ids.add(cid)
            validate_box(candidate["box"])
            if not finite_number(candidate["modelScore"]) or not 0 <= candidate["modelScore"] <= 1:
                raise ValueError("INVALID_MODEL_SCORE")
    return {
        "manifest": manifest, "detections": detection,
        "manifestSha256": manifest_hash, "detectionsSha256": detection_hash,
        "frameCount": len(frames), "sampledFps": float(manifest["sampledFps"]),
        "candidateCount": sum(len(f["candidates"]) for f in frames)
    }

def iou_xyxy(a, b) -> float:
    if len(a) != 4 or len(b) != 4 or not all(finite_number(x) for x in (*a, *b)):
        raise ValueError("MALFORMED_TRACKER_BOX")
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[2], b[2]), min(a[3], b[3])
    intersection = max(0, x2 - x1) * max(0, y2 - y1)
    area_a = max(0, a[2] - a[0]) * max(0, a[3] - a[1])
    area_b = max(0, b[2] - b[0]) * max(0, b[3] - b[1])
    union = area_a + area_b - intersection
    return intersection / union if union > 0 else 0.0

def candidate_xyxy(item: dict) -> tuple[float, float, float, float]:
    box = item["box"]
    return (box["x"], box["y"], box["x"] + box["width"], box["y"] + box["height"])

def conservative_match(tracked_boxes: list, candidates: list) -> tuple[list[tuple[int, int]], int]:
    """One-to-one IoU matches, abstaining if either side has a close competitor."""
    candidate_boxes = [candidate_xyxy(c) for c in candidates]
    scored = [(iou_xyxy(t, c), ti, ci)
              for ti, t in enumerate(tracked_boxes)
              for ci, c in enumerate(candidate_boxes)]
    ranked = sorted((item for item in scored if item[0] >= MATCH_IOU),
                    key=lambda t: (-t[0], t[1], t[2]))
    accepted, blocked_tracks, blocked_candidates = [], set(), set()
    for value, ti, ci in ranked:
        tracker_ambiguous = any(tj == ti and cj != ci and other >= value - MATCH_AMBIGUITY_MARGIN
                                for other, tj, cj in scored)
        candidate_ambiguous = any(cj == ci and tj != ti and other >= value - MATCH_AMBIGUITY_MARGIN
                                  for other, tj, cj in scored)
        if tracker_ambiguous or candidate_ambiguous:
            blocked_tracks.add(ti)
            blocked_candidates.add(ci)
    matched_tracks, matched_candidates = set(), set()
    for _, ti, ci in ranked:
        if (ti not in blocked_tracks and ci not in blocked_candidates and
            ti not in matched_tracks and ci not in matched_candidates):
            accepted.append((ti, ci))
            matched_tracks.add(ti)
            matched_candidates.add(ci)
    return accepted, len(blocked_tracks)

def replay(prepared: dict, sv, np, trackers_module, *, high_conf_threshold: float = ORIGINAL_HIGH_CONF_THRESHOLD) -> dict:
    if high_conf_threshold not in (ORIGINAL_HIGH_CONF_THRESHOLD, DIAGNOSTIC_HIGH_CONF_THRESHOLD):
        raise ValueError("ONLY_PRE_REGISTERED_AND_DIAGNOSTIC_HIGH_SCORE_GATES_ALLOWED")
    manifest, source = prepared["manifest"], prepared["detections"]
    frame_rate = max(1, round(prepared["sampledFps"]))
    # Tracker lives in Roboflow 'trackers' >= 2.1, not supervision >= 0.31.
    # Explicit thresholds are frozen for this development pilot, not calibrated.
    tracker = trackers_module.ByteTrackTracker(
        track_activation_threshold=0.25,
        high_conf_det_threshold=high_conf_threshold,
        minimum_iou_threshold=0.1,
        lost_track_buffer=30,
        minimum_consecutive_frames=MIN_CONSECUTIVE_FRAMES,
        frame_rate=frame_rate,
    )
    segments, active_segment = [], {}
    unmatched_outputs = ambiguous_outputs = 0
    frames_with_tracks = frames_with_candidates = 0
    confidence_diagnostics = []
    used_frame_track_ids = set()
    for frame in sorted(source["frames"], key=lambda f: f["frameIndex"]):
        candidates = frame["candidates"]
        if candidates:
            frames_with_candidates += 1
        boxes = [candidate_xyxy(c) for c in candidates]
        xyxy = np.asarray(boxes, dtype=np.float32).reshape(-1, 4) * COORDINATE_SCALE
        confidence = np.asarray([c["modelScore"] for c in candidates], dtype=np.float32)
        # Count the ORIGINAL decimal scores, not rounded float32, so buckets
        # can be directly audited against the frozen detector JSON.
        high_count = sum(c["modelScore"] >= high_conf_threshold for c in candidates)
        inputs = sv.Detections(
            xyxy=xyxy, confidence=confidence,
            class_id=np.zeros(len(candidates), dtype=np.int32)
        )
        # Fixed-rate updates: FFmpeg SEEK timestamps are NOT verified video PTS.
        updated = tracker.update(inputs)
        if updated.tracker_id is None:
            raise ValueError("BYTETRACK_DID_NOT_RETURN_TRACK_IDS")
        tracked = (np.asarray(updated.xyxy, dtype=np.float64) / COORDINATE_SCALE).tolist()
        ids = [int(i) for i in updated.tracker_id]
        if len(ids) != len(tracked) or any(i < -1 for i in ids):
            raise ValueError("INVALID_BYTETRACK_FRAME_IDENTITIES")
        valid_positions = [i for i, value in enumerate(ids) if value >= 0]
        valid_ids = [ids[i] for i in valid_positions]
        if len(valid_ids) != len(set(valid_ids)):
            raise ValueError("DUPLICATE_CONFIRMED_TRACKER_ID")
        valid_boxes = [tracked[i] for i in valid_positions]
        matches, ambiguous = conservative_match(valid_boxes, candidates)
        confidence_diagnostics.append({
            "frameIndex": frame["frameIndex"],
            "inputCandidates": len(candidates),
            "highScoreCandidates": high_count,
            "lowScoreCandidates": len(candidates) - high_count,
            "rawTrackerOutputs": len(ids),
            "unconfirmedTrackerOutputs": len(ids) - len(valid_ids),
            "confirmedTrackerOutputs": len(valid_ids),
            "matchedTrackPoints": len(matches),
            "ambiguousConfirmedOutputs": ambiguous,
        })
        ambiguous_outputs += ambiguous
        unmatched_outputs += len(tracked) - len(matches)
        if matches:
            frames_with_tracks += 1
        for ti, ci in matches:
            raw_id = valid_ids[ti]
            key = (frame["frameIndex"], raw_id)
            if key in used_frame_track_ids:
                raise ValueError("DUPLICATE_TRACK_ID_IN_FRAME")
            used_frame_track_ids.add(key)
            point = {
                "frameIndex": frame["frameIndex"], "timestampSeconds": frame["timestampSeconds"],
                "detectionId": candidates[ci]["detectionId"], "box": candidates[ci]["box"],
                "modelScore": candidates[ci]["modelScore"],
                "associationStatus": "UNVERIFIED_TRACKER_MATCH"
            }
            prior = active_segment.get(raw_id)
            if prior is None or prior["points"][-1]["frameIndex"] != frame["frameIndex"] - 1:
                segment = {
                    "trackId": f"bytetrack-{raw_id:04d}-segment-{len(segments):04d}",
                    "status": "UNVERIFIED_ASSOCIATION", "playerIdentity": "UNKNOWN",
                    "points": []
                }
                segments.append(segment)
                active_segment[raw_id] = segment
            active_segment[raw_id]["points"].append(point)
    return {
        "version": CONTRACT, "status": "OFFLINE_CANDIDATE_NOT_CERTIFIED",
        "datasetSplit": "DEVELOPMENT",
        "lineage": {
            "snapId": manifest["snapId"], "evidenceVersion": manifest["evidenceVersion"],
            "analysisRunId": manifest["analysisRunId"],
            "sourceVideoSha256": manifest.get("sourceVideoSha256"),
            "manifestSha256": prepared["manifestSha256"],
            "detectionsSha256": prepared["detectionsSha256"]
        },
        "algorithm": {
            "name": "ROBOFLOW_TRACKERS_BYTETRACK",
            "trackerPackageVersion": str(getattr(trackers_module, "__version__", "UNKNOWN")),
            "supervisionVersion": str(getattr(sv, "__version__", "UNKNOWN")),
            "frameRate": frame_rate, "minimumConsecutiveFrames": MIN_CONSECUTIVE_FRAMES,
            "experimentArm": ("ORIGINAL_PRE_REGISTERED"
                              if high_conf_threshold == ORIGINAL_HIGH_CONF_THRESHOLD
                              else "EXPLORATORY_DIAGNOSTIC_GATE_0P40_NOT_FOR_SELECTION"),
            "trackActivationThreshold": 0.25, "highConfDetThreshold": high_conf_threshold,
            "minimumIoUThreshold": 0.1, "lostTrackBuffer": 30,
            "candidateMatchIoU": MATCH_IOU, "ambiguityMargin": MATCH_AMBIGUITY_MARGIN
        },
        "detectorId": source["detectorId"], "detectorVersion": source["detectorVersion"],
        "frameCount": prepared["frameCount"],
        "counts": {
            "inputCandidates": prepared["candidateCount"], "trackSegments": len(segments),
            "matchedTrackPoints": sum(len(s["points"]) for s in segments),
            "unmatchedTrackerOutputs": unmatched_outputs,
            "ambiguousTrackerOutputs": ambiguous_outputs,
            "framesWithCandidates": frames_with_candidates,
            "framesWithMatchedTracks": frames_with_tracks
        },
        "confidenceGateDiagnostics": {
            "perFrame": confidence_diagnostics,
            "totalHighScoreCandidates": sum(f["highScoreCandidates"] for f in confidence_diagnostics),
            "totalLowScoreCandidates": sum(f["lowScoreCandidates"] for f in confidence_diagnostics),
            "totalUnconfirmedTrackerOutputs": sum(f["unconfirmedTrackerOutputs"] for f in confidence_diagnostics),
            "totalConfirmedTrackerOutputs": sum(f["confirmedTrackerOutputs"] for f in confidence_diagnostics),
            "interpretation": ("High-score candidates may spawn tracks; lower-score candidates "
                               "can match existing tracks but cannot initiate new tracks. "
                               "These counts are not evidence of football player identities."),
        },
        "trackSegments": segments, "playerIdentity": "UNVERIFIED",
        "cameraStabilization": "NOT_VERIFIED", "motionStatus": "UNKNOWN",
        "automaticMotionApproval": False, "canUseInTacticalAnalysis": False,
        "canUseInProduction": False, "canTrainOrSelectModel": False,
        "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS"
    }

def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--detections", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--development-confirmed", action="store_true",
                        help="Operator confirms DEVELOPMENT (never HOLDOUT).")
    parser.add_argument("--preflight-only", action="store_true",
                        help="Validate local evidence without importing ByteTrack or creating a file.")
    parser.add_argument("--diagnostic-high-conf-040", action="store_true",
                        help="EXPLORATORY: use score gate 0.40 instead of frozen 0.60; no GOLD tuning.")
    args = parser.parse_args()
    try:
        prepared = preflight(Path(args.manifest), Path(args.detections),
                             development_confirmed=args.development_confirmed)
        output = Path(args.out)
        parent = outside_repo(output.parent, must_exist=True)
        output = parent / output.name
        if output.exists() or not parent.is_dir() or not output.name.endswith(".json"):
            raise ValueError("OUTPUT_MUST_BE_NEW_JSON_OUTSIDE_GIT")
        if output in {Path(args.manifest).resolve(), Path(args.detections).resolve()}:
            raise ValueError("OUTPUT_INPUT_ALIAS")
        if args.preflight_only:
            print(json.dumps({
                "status": "PREFLIGHT_READY_NOT_ACCURACY_CERTIFIED",
                "frameCount": prepared["frameCount"], "candidateCount": prepared["candidateCount"],
                "manifestSha256": prepared["manifestSha256"],
                "detectionsSha256": prepared["detectionsSha256"],
                "canUseInTacticalAnalysis": False
            }, indent=2))
            return 0
        try:
            import numpy as np
            import supervision as sv
            import trackers
        except ImportError as exc:
            raise RuntimeError("Use an isolated local venv with numpy, supervision and trackers; no auto-install.") from exc
        threshold = (DIAGNOSTIC_HIGH_CONF_THRESHOLD if args.diagnostic_high_conf_040
                     else ORIGINAL_HIGH_CONF_THRESHOLD)
        result = replay(prepared, sv, np, trackers, high_conf_threshold=threshold)
        # Source files and each JPEG are rechecked before the new result is published.
        rechecked = preflight(Path(args.manifest), Path(args.detections),
                              development_confirmed=args.development_confirmed)
        if (prepared["manifestSha256"] != rechecked["manifestSha256"] or
            prepared["detectionsSha256"] != rechecked["detectionsSha256"]):
            raise ValueError("INPUT_CHANGED_DURING_REPLAY")
        with output.open("x", encoding="utf-8") as handle:
            json.dump(result, handle, indent=2, ensure_ascii=False, allow_nan=False)
            handle.write("\n")
        print(json.dumps({
            "status": result["status"], "frameCount": result["frameCount"],
            "counts": result["counts"], "confidenceGateDiagnostics": result["confidenceGateDiagnostics"],
            "experimentArm": result["algorithm"]["experimentArm"], "output": str(output),
            "canUseInTacticalAnalysis": False
        }, indent=2))
        return 0
    except Exception as error:
        print("VQC BYTETRACK EXPERIMENT BLOCKED: " + str(error), file=sys.stderr)
        return 1

if __name__ == "__main__":
    raise SystemExit(main())
