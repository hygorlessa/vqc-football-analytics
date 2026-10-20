#!/usr/bin/env python3
"""Create a frame-0-only initialization package for the blind tracking runner.

This extractor is the only benchmark component allowed to read the COACH GOLD.
It emits only the 22 reviewed frame-0 boxes/IDs and cryptographic lineage. The
tracking runner accepts this package, not either human GOLD document.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import pathlib
import sys
from importlib.util import module_from_spec, spec_from_file_location

import cv2
import numpy as np


VERSION = "VQC-7.3.4-TRACKING-INITIALIZATION-01"
SEMANTIC_VERSION = "VQC-7.3.4-TRACKING-INITIALIZATION-02"
MULTICLIP_VERSION = "VQC-7.3.4-TRACKING-INITIALIZATION-03"
POINTS_VERSION = "VQC-7.3.4-TRACKING-INITIAL-POINTS-01"
MANIFEST_VERSION = "VQC-7.3.2-DENSE-PRESNAP-01"
COACH_GOLD_VERSION = "VQC-7.3.3-COACH-GOLD-01"
REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[1]
MAX_JSON_BYTES = 2_000_000
MAX_JPEG_BYTES = 15_000_000
contracts_spec = spec_from_file_location(
    "vqc_multiclip_contracts_for_initialization",
    pathlib.Path(__file__).resolve().parent / "multiclip_tracking_dataset.py")
contracts = module_from_spec(contracts_spec)
contracts_spec.loader.exec_module(contracts)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_json(path: pathlib.Path) -> tuple[dict, bytes]:
    value, raw = contracts.read_json(path)
    if not 2 <= len(raw) <= MAX_JSON_BYTES:
        raise ValueError("JSON input size outside allowed range")
    return value, raw


def validate_sha(value, label: str) -> str:
    if (not isinstance(value, str) or len(value) != 64 or
            any(char not in "0123456789abcdefABCDEF" for char in value)):
        raise ValueError(f"Invalid {label} SHA-256")
    return value.lower()


def validate_box(box) -> dict:
    if not isinstance(box, dict) or set(box) != {"x", "y", "width", "height"}:
        raise ValueError("Malformed frame-0 box")
    values = [box[key] for key in ("x", "y", "width", "height")]
    if any(not isinstance(value, (int, float)) or isinstance(value, bool) or
           not math.isfinite(value) for value in values):
        raise ValueError("Non-finite frame-0 box")
    x, y, width, height = map(float, values)
    if (x < 0 or y < 0 or width <= 0 or height <= 0 or
            x + width > 1.000001 or y + height > 1.000001):
        raise ValueError("Frame-0 box outside normalized image")
    return {"x": x, "y": y, "width": width, "height": height}


def validate_manifest(manifest: dict):
    if (manifest.get("version") != MANIFEST_VERSION or
            manifest.get("purpose") != "OFFLINE_REVIEW_ONLY"):
        raise ValueError("Incompatible dense manifest")
    if manifest.get("frameCount") != len(manifest.get("frames", [])):
        raise ValueError("Manifest frame count mismatch")
    if not 3 <= manifest["frameCount"] <= 45:
        raise ValueError("Manifest requires 3-45 frames")
    for index, frame in enumerate(manifest["frames"]):
        if (not isinstance(frame, dict) or frame.get("index") != index or
                frame.get("phase") != "PRE-SNAP" or
                frame.get("timestampSemantics") != "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS"):
            raise ValueError("Invalid manifest frame chronology or semantics")
        validate_sha(frame.get("sha256"), "frame")
        if frame.get("file") != f"pre_{index:03d}.jpg":
            raise ValueError("Unexpected manifest JPEG name")


def decode_verified_frame0(manifest_path: pathlib.Path, manifest: dict) -> tuple[int, int]:
    frame = manifest["frames"][0]
    base = contracts.absolute_local_path(manifest_path).parent
    image_path = base / frame["file"]
    raw = contracts.secure_read_bytes(
        image_path, allowed_root=base, expected_sha256=frame["sha256"],
        max_bytes=MAX_JPEG_BYTES)
    if len(raw) < 50:
        raise ValueError("Frame-0 JPEG size outside allowed range")
    image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError("Frame-0 JPEG cannot be decoded")
    height, width = image.shape[:2]
    return width, height


def read_optional_points(path: pathlib.Path | None, manifest_sha: str,
                         source_gold_sha: str, frame0_sha: str,
                         expected_athletes: list[dict],
                         expected_metadata: dict) -> tuple[dict[str, dict], dict | None]:
    if path is None:
        return {}, None
    document, raw = read_json(path)
    required = {
        "version", "datasetSplit", "purpose", "automaticTacticalApproval",
        "canUseInTacticalAnalysis", "snapId", "evidenceVersion", "analysisRunId",
        "sourceManifestSha256", "sourceCoachGoldSha256", "sourceFrame0Sha256",
        "frame0TimestampSeconds", "timestampSemantics", "width", "height",
        "reviewerId", "createdAtUtc", "annotatorSha256", "points"
    }
    if set(document) != required or document["version"] != POINTS_VERSION or \
            document["datasetSplit"] != "DEVELOPMENT" or \
            document["purpose"] != "HUMAN_FRAME_0_TORSO_CENTER_INITIALIZATION_ONLY" or \
            document["automaticTacticalApproval"] is not False or \
            document["canUseInTacticalAnalysis"] is not False or \
            document["timestampSemantics"] != "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS":
        raise ValueError("Invalid initial-points sidecar contract")
    if (document["sourceManifestSha256"] != manifest_sha or
            document["sourceCoachGoldSha256"] != source_gold_sha or
            document["sourceFrame0Sha256"] != frame0_sha):
        raise ValueError("Initial-points sidecar lineage mismatch")
    for key, value in expected_metadata.items():
        if document.get(key) != value:
            raise ValueError("Initial-points sidecar metadata mismatch: " + key)
    validate_sha(document.get("annotatorSha256"), "annotator")
    if not isinstance(document.get("createdAtUtc"), str) or not document["createdAtUtc"]:
        raise ValueError("Initial-points sidecar requires a creation timestamp")
    if not isinstance(document["reviewerId"], str) or len(document["reviewerId"].strip()) < 2:
        raise ValueError("Initial-points sidecar requires a human reviewer")
    points = document["points"]
    if not isinstance(points, list) or len(points) != 22:
        raise ValueError("Initial-points sidecar requires 22 points")
    expected = {athlete["athleteId"]: athlete for athlete in expected_athletes}
    result = {}
    for point in points:
        if (not isinstance(point, dict) or set(point) != {
                "athleteId", "sourceAnnotationId", "sourceBox", "point", "pointSemantics",
                "annotationMethod", "reviewStatus"} or
                point["athleteId"] in result or point["athleteId"] not in expected or
                point["pointSemantics"] != "TORSO_CENTER" or
                point["annotationMethod"] != "MANUAL_CLICK" or
                point["reviewStatus"] != "HUMAN_CONFIRMED"):
            raise ValueError("Malformed or unconfirmed initial human point")
        source = expected[point["athleteId"]]
        if (point["sourceAnnotationId"] != source["sourceAnnotationId"] or
                validate_box(point["sourceBox"]) != source["box"]):
            raise ValueError("Initial human point source annotation mismatch")
        value = point["point"]
        if (not isinstance(value, dict) or set(value) != {"x", "y"} or
                any(not isinstance(value[key], (int, float)) or isinstance(value[key], bool) or
                    not math.isfinite(value[key]) or not 0 <= value[key] <= 1
                    for key in ("x", "y"))):
            raise ValueError("Invalid initial human point coordinates")
        normalized = {"x": float(value["x"]), "y": float(value["y"])}
        box = source["box"]
        if not (box["x"] <= normalized["x"] <= box["x"] + box["width"] and
                box["y"] <= normalized["y"] <= box["y"] + box["height"]):
            raise ValueError("Initial human point must remain inside its source box")
        result[point["athleteId"]] = normalized
    if set(result) != set(expected):
        raise ValueError("Initial-points sidecar roster mismatch")
    return result, {
        "version": POINTS_VERSION,
        "sha256": sha256_bytes(raw),
        "reviewerId": document["reviewerId"].strip(),
        "reviewStatus": "HUMAN_CONFIRMED_22_OF_22",
    }


def build_initialization(manifest_path: pathlib.Path, coach_gold_path: pathlib.Path,
                         initial_points_path: pathlib.Path | None = None) -> dict:
    manifest, manifest_raw = read_json(manifest_path)
    coach_gold, coach_raw = read_json(coach_gold_path)
    validate_manifest(manifest)
    manifest_sha = sha256_bytes(manifest_raw)
    coach_sha = sha256_bytes(coach_raw)
    width, height = decode_verified_frame0(manifest_path, manifest)

    if (coach_gold.get("version") != COACH_GOLD_VERSION or
            coach_gold.get("datasetSplit") != "DEVELOPMENT" or
            coach_gold.get("provenance") != "HUMAN_COACH_ANNOTATION"):
        raise ValueError("Source must be a DEVELOPMENT human COACH GOLD")
    for key in ("snapId", "evidenceVersion", "analysisRunId", "sourceVideoSha256"):
        if coach_gold.get(key) != manifest.get(key):
            raise ValueError("COACH GOLD lineage mismatch: " + key)
    frames = coach_gold.get("frames")
    if not isinstance(frames, list) or not frames:
        raise ValueError("COACH GOLD has no frame 0")
    frame0 = frames[0]
    reference = manifest["frames"][0]
    if (not isinstance(frame0, dict) or frame0.get("frameIndex") != 0 or
            frame0.get("frameSha256") != reference["sha256"] or
            frame0.get("timestampSeconds") != reference["timestampSeconds"] or
            frame0.get("reviewStatus") != "COACH_REVIEWED"):
        raise ValueError("COACH GOLD frame-0 lineage mismatch")
    boxes = frame0.get("boxes")
    if not isinstance(boxes, list) or len(boxes) != 22:
        raise ValueError("COACH GOLD frame 0 must contain 22 boxes")

    seen_ids = set()
    seen_annotations = set()
    prepared = []
    for annotation in boxes:
        if not isinstance(annotation, dict):
            raise ValueError("Malformed frame-0 annotation")
        athlete_id = annotation.get("athleteId")
        annotation_id = annotation.get("annotationId")
        if (not isinstance(athlete_id, str) or not 1 <= len(athlete_id) <= 80 or
                athlete_id in seen_ids or
                not isinstance(annotation_id, str) or not 1 <= len(annotation_id) <= 120 or
                annotation_id in seen_annotations or
                annotation.get("identityConfidence") != "COACH_CONFIRMED"):
            raise ValueError("Frame 0 requires 22 unique human-confirmed identities")
        seen_ids.add(athlete_id)
        seen_annotations.add(annotation_id)
        prepared.append({
            "athleteId": athlete_id,
            "sourceAnnotationId": annotation_id,
            "box": validate_box(annotation.get("box")),
            "initialPoint": None,
            "initialPointSemantics": None,
        })

    optional_points, points_source = read_optional_points(
        initial_points_path, manifest_sha, coach_sha, reference["sha256"],
        prepared, {
            "snapId": manifest["snapId"],
            "evidenceVersion": manifest["evidenceVersion"],
            "analysisRunId": manifest["analysisRunId"],
            "frame0TimestampSeconds": reference["timestampSeconds"],
            "width": width,
            "height": height,
        })
    for athlete in prepared:
        if athlete["athleteId"] in optional_points:
            athlete["initialPoint"] = optional_points[athlete["athleteId"]]
            athlete["initialPointSemantics"] = "TORSO_CENTER"

    document = {
        "version": SEMANTIC_VERSION if points_source else VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": "OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY",
        "automaticTacticalApproval": False,
        "lineage": {
            "snapId": manifest["snapId"],
            "evidenceVersion": manifest["evidenceVersion"],
            "analysisRunId": manifest["analysisRunId"],
            "sourceVideoSha256": validate_sha(manifest["sourceVideoSha256"], "video"),
            "sourceManifestSha256": manifest_sha,
            "sourceCoachGoldSha256": coach_sha,
            "sourceFrame0Sha256": reference["sha256"].lower(),
            "frameCount": manifest["frameCount"],
            "width": width,
            "height": height,
            "timestampSemantics": reference["timestampSemantics"],
        },
        "athletes": prepared,
    }
    if points_source:
        document["initialPointsSource"] = points_source
    return document


def build_initialization_from_anchor(manifest_path: pathlib.Path, anchor_path: pathlib.Path,
                                     dataset_registry_path: pathlib.Path,
                                     access_ledger_path: pathlib.Path | None = None,
                                     actor: str | None = None,
                                     clip_id: str | None = None,
                                     unseal_authorization_path: pathlib.Path | None = None) -> dict:
    dataset, registry_raw = read_json(dataset_registry_path)
    contracts.validate_dataset(dataset)
    if access_ledger_path is None or actor is None:
        raise ValueError("Multiclip initialization requires access ledger and actor")
    if clip_id is None:
        if len(dataset["clips"]) != 1:
            raise ValueError("Multiclip initialization requires an explicit clip ID")
        clip_id = dataset["clips"][0]["clipId"]
    selected_clip = next((item for item in dataset["clips"] if item["clipId"] == clip_id), None)
    if selected_clip is None:
        raise ValueError("Unknown multiclip initialization clip ID")
    contracts.authorize_clip_operation(
        dataset_registry_path, access_ledger_path, clip_id=clip_id, actor=actor,
        operation="RUNNER_INFERENCE", authorization_path=unseal_authorization_path)
    manifest, manifest_raw = read_json(manifest_path)
    anchor, anchor_raw = read_json(anchor_path)
    validate_manifest(manifest)
    contracts.validate_anchor(anchor, final=True)
    manifest_sha = sha256_bytes(manifest_raw)
    anchor_sha = sha256_bytes(anchor_raw)
    registry_sha = sha256_bytes(registry_raw)
    contracts.validate_anchor_against_dataset(anchor, dataset, registry_sha)
    lineage = anchor["lineage"]
    if lineage["clipId"] != selected_clip["clipId"]:
        raise ValueError("Clip anchor does not match the authorized clip")
    width, height = decode_verified_frame0(manifest_path, manifest)
    reference = manifest["frames"][0]
    for actual, expected, label in (
        (lineage["sourceManifestSha256"], manifest_sha, "manifest SHA-256"),
        (lineage["sourceVideoSha256"], manifest["sourceVideoSha256"], "video SHA-256"),
        (lineage["sourceFrame0Sha256"], reference["sha256"], "frame-0 SHA-256"),
        (lineage["snapId"], manifest["snapId"], "snapId"),
        (lineage["evidenceVersion"], manifest["evidenceVersion"], "evidenceVersion"),
        (lineage["analysisRunId"], manifest["analysisRunId"], "analysisRunId"),
        (lineage["width"], width, "width"),
        (lineage["height"], height, "height"),
    ):
        if actual != expected:
            raise ValueError("Clip-anchor initialization lineage mismatch: " + label)
    athletes = [{
        "athleteId": item["athleteId"],
        "sourceAnnotationId": item["annotationId"],
        "box": validate_box(item["box"]),
        "initialPoint": dict(item["torsoCenter"]),
        "initialPointSemantics": "TORSO_CENTER",
    } for item in anchor["athletes"]]
    return {
        "version": MULTICLIP_VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": "OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY",
        "automaticTacticalApproval": False,
        "datasetContext": {
            "datasetId": lineage["datasetId"],
            "videoId": lineage["videoId"],
            "clipId": lineage["clipId"],
            "correlationGroupId": lineage["correlationGroupId"],
            "split": lineage["split"],
            "sourceDatasetRegistrySha256": registry_sha,
        },
        "lineage": {
            "snapId": manifest["snapId"],
            "evidenceVersion": manifest["evidenceVersion"],
            "analysisRunId": manifest["analysisRunId"],
            "sourceVideoSha256": validate_sha(manifest["sourceVideoSha256"], "video"),
            "sourceManifestSha256": manifest_sha,
            "sourceClipAnchorSha256": anchor_sha,
            "sourceFrame0Sha256": reference["sha256"].lower(),
            "frameCount": manifest["frameCount"],
            "width": width,
            "height": height,
            "timestampSemantics": reference["timestampSemantics"],
        },
        "clipAnchorSource": {
            "version": contracts.ANCHOR_VERSION,
            "sha256": anchor_sha,
            "reviewerId": anchor["reviewerId"],
            "reviewStatus": "HUMAN_CONFIRMED_22_OF_22",
        },
        "athletes": athletes,
    }


def validate_output_path(path: pathlib.Path):
    output = contracts.absolute_local_path(path)
    contracts._assert_no_reparse_components(output.parent)
    if output.suffix.lower() != ".json" or not output.parent.is_dir() or output.exists():
        raise ValueError("Initialization output must be a new JSON path in an existing directory")
    try:
        output.relative_to(REPOSITORY_ROOT)
    except ValueError:
        return output
    raise ValueError("Initialization output must remain outside the Git repository")


def write_new_json(path: pathlib.Path, document: dict):
    encoded = (json.dumps(document, indent=2, ensure_ascii=False, allow_nan=False) + "\n").encode("utf-8")
    contracts.secure_create_bytes(path, encoded)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--coach-gold")
    parser.add_argument("--initial-points", help="Optional human-confirmed frame-0 TORSO_CENTER sidecar")
    parser.add_argument("--clip-anchor", help="VQC 7.3.4-E unified human frame-0 anchor")
    parser.add_argument("--dataset-registry", help="Frozen multiclip registry; required with --clip-anchor")
    parser.add_argument("--clip-id", help="Frozen multiclip clip ID; required for multi-clip registries")
    parser.add_argument("--access-ledger", help="Local append-only access ledger")
    parser.add_argument("--actor", help="Human/operator identifier for the access ledger")
    parser.add_argument("--unseal-authorization", help="Explicit authorization for a sealed clip")
    parser.add_argument("--out", required=True)
    args = parser.parse_args(argv)
    if bool(args.coach_gold) == bool(args.clip_anchor):
        parser.error("provide exactly one of --coach-gold or --clip-anchor")
    if args.clip_anchor and (not args.dataset_registry or not args.access_ledger or
                             not args.actor or args.initial_points):
        parser.error("--clip-anchor requires --dataset-registry, --access-ledger and --actor; it cannot use --initial-points")
    if args.coach_gold and any((args.dataset_registry, args.clip_id, args.access_ledger,
                                args.actor, args.unseal_authorization)):
        parser.error("multiclip access arguments are only valid with --clip-anchor")
    try:
        output = validate_output_path(pathlib.Path(args.out))
        if args.clip_anchor:
            document = build_initialization_from_anchor(
                pathlib.Path(args.manifest), pathlib.Path(args.clip_anchor),
                pathlib.Path(args.dataset_registry), pathlib.Path(args.access_ledger),
                args.actor, args.clip_id,
                pathlib.Path(args.unseal_authorization) if args.unseal_authorization else None)
        else:
            document = build_initialization(
                pathlib.Path(args.manifest), pathlib.Path(args.coach_gold),
                pathlib.Path(args.initial_points) if args.initial_points else None)
        write_new_json(output, document)
        print(json.dumps({"status": "READY", "file": str(output),
                          "version": document["version"],
                          "athletes": len(document["athletes"]),
                          "sourceManifestSha256": document["lineage"]["sourceManifestSha256"]}))
    except (ValueError, OSError, KeyError, TypeError) as error:
        parser.exit(1, "Tracking initialization unavailable: " + str(error) + "\n")


if __name__ == "__main__":
    main()
