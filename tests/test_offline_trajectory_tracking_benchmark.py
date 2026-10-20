#!/usr/bin/env python3
"""Synthetic integration tests for the blind VQC 7.3.4 tracking benchmark."""

from __future__ import annotations

import copy
import hashlib
import importlib.util
import json
import pathlib
import tempfile
import unittest

import cv2
import numpy as np


ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"


def load(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


prepare = load("vqc_prepare_tracking", "prepare-trajectory-tracking-initialization.py")
runner = load("vqc_run_tracking", "run-trajectory-trackers-offline.py")
evaluator = load("vqc_evaluate_tracking", "evaluate-trajectory-tracking-offline.py")


def sha(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def fixture(root: pathlib.Path, frame_count=3):
    width, height = 640, 360
    identities = [f"ATH-{index + 1:02d}" for index in range(22)]
    boxes = []
    for index, athlete_id in enumerate(identities):
        column, row = index % 6, index // 6
        x, y, box_width, box_height = 45 + column * 92, 55 + row * 72, 22, 34
        boxes.append({
            "annotationId": f"source-{index + 1}", "athleteId": athlete_id,
            "identityConfidence": "COACH_CONFIRMED", "visibility": "CLEAR",
            "annotationMethod": "MANUAL",
            "box": {"x": x / width, "y": y / height,
                    "width": box_width / width, "height": box_height / height},
        })
    frames = []
    human_centers = []
    for frame_index in range(frame_count):
        image = np.full((height, width, 3), 35, np.uint8)
        camera_dx = frame_index * 2
        for x in range(10 + camera_dx, width, 40):
            cv2.line(image, (x, 0), (x, height - 1), (65, 65, 65), 1)
        for y in range(12, height, 40):
            cv2.line(image, (0, y), (width - 1, y), (65, 65, 65), 1)
        centers = {}
        for index, (athlete_id, source) in enumerate(zip(identities, boxes)):
            initial = source["box"]
            x = initial["x"] * width + camera_dx + (frame_index * 2 if index == 0 else 0)
            y = initial["y"] * height
            box_width = initial["width"] * width
            box_height = initial["height"] * height
            color = ((40 + index * 17) % 220, (80 + index * 29) % 220,
                     (120 + index * 37) % 220)
            cv2.rectangle(image, (int(x), int(y)),
                          (int(x + box_width), int(y + box_height)), color, -1)
            cv2.line(image, (int(x), int(y)),
                     (int(x + box_width), int(y + box_height)), (255, 255, 255), 2)
            cv2.putText(image, str(index % 10), (int(x + 3), int(y + 20)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 0, 0), 1)
            centers[athlete_id] = {
                "x": (x + box_width / 2) / width,
                "y": (y + box_height / 2) / height,
            }
        filename = root / f"pre_{frame_index:03d}.jpg"
        self_ok, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 96])
        if not self_ok:
            raise RuntimeError("Synthetic JPEG encoding failed")
        raw = encoded.tobytes()
        filename.write_bytes(raw)
        frames.append({
            "index": frame_index, "timestampSeconds": 2.0 + frame_index * 0.2,
            "offsetFromSnapSeconds": -1.0 + frame_index * 0.2,
            "phase": "PRE-SNAP", "file": filename.name, "sha256": sha(raw),
            "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
        })
        human_centers.append(centers)
    manifest = {
        "version": "VQC-7.3.2-DENSE-PRESNAP-01", "purpose": "OFFLINE_REVIEW_ONLY",
        "automaticMotionApproval": False, "snapId": "synthetic-development-snap",
        "evidenceVersion": 1, "analysisRunId": "synthetic-development-run",
        "snapMomentSeconds": 3.0, "clipStartSeconds": 0, "clipEndSeconds": 3,
        "sourceVideoFile": "synthetic.mp4", "sourceVideoSha256": "a" * 64,
        "sourceFrameRate": 30, "sampledFps": 5, "windowSeconds": 1,
        "frameCount": frame_count, "frames": frames,
    }
    source_gold = {
        "version": "VQC-7.3.3-COACH-GOLD-01", "datasetSplit": "DEVELOPMENT",
        "provenance": "HUMAN_COACH_ANNOTATION", "snapId": manifest["snapId"],
        "evidenceVersion": 1, "analysisRunId": manifest["analysisRunId"],
        "sourceVideoSha256": manifest["sourceVideoSha256"], "reviewerId": "Synthetic Coach",
        "frames": [{
            "frameIndex": frame["index"], "frameSha256": frame["sha256"],
            "timestampSeconds": frame["timestampSeconds"], "reviewStatus": "COACH_REVIEWED",
            "cameraState": "PAN" if frame["index"] else "STATIC",
            "boxes": boxes if frame["index"] == 0 else [],
        } for frame in frames],
    }
    manifest_path = root / "dense-manifest.json"
    source_path = root / "coach-gold.json"
    manifest_path.write_text(json.dumps(manifest), encoding="utf-8")
    source_path.write_text(json.dumps(source_gold), encoding="utf-8")
    initialization = prepare.build_initialization(manifest_path, source_path)
    initialization_path = root / "initialization.json"
    initialization_path.write_text(json.dumps(initialization), encoding="utf-8")
    trajectory = {
        "version": "VQC-7.3.4-TRAJECTORY-GOLD-01", "datasetSplit": "DEVELOPMENT",
        "purpose": "OFFLINE_TRACKING_BENCHMARK_REFERENCE_ONLY",
        "automaticTacticalApproval": False,
        "provenance": "HUMAN_COACH_TRAJECTORY_ANNOTATION",
        "snapId": manifest["snapId"], "evidenceVersion": 1,
        "analysisRunId": manifest["analysisRunId"],
        "sourceVideoSha256": manifest["sourceVideoSha256"],
        "sourceManifestSha256": sha(manifest_path.read_bytes()),
        "sourceCoachGoldSha256": sha(source_path.read_bytes()),
        "reviewerId": "Synthetic Coach", "frameCount": frame_count,
        "roster": [{"athleteId": box["athleteId"], "sourceFrameIndex": 0,
                    "sourceAnnotationId": box["annotationId"]} for box in boxes],
        "frames": [],
    }
    for frame in frames:
        records = []
        for box in boxes:
            athlete_id = box["athleteId"]
            if frame["index"] == 0:
                records.append({
                    "athleteId": athlete_id, "presence": "PRESENT",
                    "annotationType": "BOUNDING_BOX", "pointSemantics": None,
                    "center": None, "box": box["box"], "visibility": "CLEAR",
                    "observationMethod": "ANCHORED_FRAME_0", "independentObservation": False,
                    "sourceFrameIndex": 0, "sourceAnnotationId": box["annotationId"],
                    "reviewStatus": "HUMAN_CONFIRMED",
                })
            else:
                repeated = frame["index"] == 2 and athlete_id == "ATH-01"
                records.append({
                    "athleteId": athlete_id, "presence": "PRESENT",
                    "annotationType": "CENTER_POINT", "pointSemantics": "TORSO_CENTER",
                    "center": (human_centers[1][athlete_id] if repeated else
                               human_centers[frame["index"]][athlete_id]), "box": None,
                    "visibility": "CLEAR",
                    "observationMethod": ("MANUAL_CONFIRMED_PREVIOUS_CENTER" if repeated
                                          else "MANUAL_OBSERVATION"),
                    "independentObservation": not repeated,
                    "sourceFrameIndex": 1 if repeated else None,
                    "sourceAnnotationId": None, "reviewStatus": "HUMAN_CONFIRMED",
                })
        trajectory["frames"].append({
            "frameIndex": frame["index"], "frameSha256": frame["sha256"],
            "timestampSeconds": frame["timestampSeconds"],
            "timestampSemantics": frame["timestampSemantics"], "cameraState": "PAN",
            "reviewStatus": "COACH_REVIEWED", "records": records,
        })
    trajectory_path = root / "trajectory.json"
    trajectory_path.write_text(json.dumps(trajectory), encoding="utf-8")
    return manifest_path, source_path, initialization_path, trajectory_path, trajectory


class TrajectoryTrackingBenchmarkTests(unittest.TestCase):
    def test_summary_chart_expands_for_supervisor_without_clipping(self):
        self.assertEqual(evaluator.summary_chart_height(5), 720)
        self.assertEqual(evaluator.summary_chart_height(6), 835)

    def test_frame_zero_extractor_emits_no_later_human_annotations(self):
        with tempfile.TemporaryDirectory() as directory:
            manifest_path, _, initialization_path, _, _ = fixture(pathlib.Path(directory))
            initialization = json.loads(initialization_path.read_text(encoding="utf-8"))
            self.assertEqual(initialization["version"], runner.INITIALIZATION_VERSION)
            self.assertEqual(len(initialization["athletes"]), 22)
            self.assertNotIn("frames", initialization)
            self.assertNotIn("trajectory", json.dumps(initialization).lower())
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            self.assertEqual(initialization["lineage"]["sourceFrame0Sha256"],
                             manifest["frames"][0]["sha256"])

    def test_all_adapters_emit_same_contract_and_explicit_failures(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            manifest_path, _, initialization_path, trajectory_path, trajectory = fixture(root)
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            manifest_sha = sha(manifest_path.read_bytes())
            documents = []
            keys = ["fixed_image", "fixed_camera", "optical_flow_roi", "template_multiscale"]
            if hasattr(cv2, "TrackerMIL_create"):
                keys.append("mil")
            for repetition, key in enumerate(keys, start=1):
                prediction = runner.build_predictions(
                    manifest_path, initialization_path, key, repetition, 100 + repetition)
                evaluator.validate_prediction(prediction, manifest, manifest_sha, trajectory)
                self.assertEqual(len(prediction["tracks"]), 22)
                self.assertTrue(all(len(track["points"]) == 3 for track in prediction["tracks"]))
                self.assertTrue(all(point["state"] != "TRACKED" or
                                    point["positionSemantics"] == "BOX_GEOMETRIC_CENTER"
                                    for track in prediction["tracks"] for point in track["points"]))
                self.assertNotIn("footballMotion", prediction)
                documents.append(prediction)
            metadata = [{
                "fileName": f"synthetic-{index}.json", "sha256": str(index + 1) * 64,
                "algorithm": document["run"]["algorithm"],
                "repetition": document["run"]["repetition"],
                "runId": document["run"]["runId"],
            } for index, document in enumerate(documents)]
            report = evaluator.evaluate(
                manifest, trajectory, documents, metadata,
                sha(trajectory_path.read_bytes()), manifest_sha)
            self.assertTrue(report["frame0ExcludedFromAccuracy"])
            self.assertEqual(report["footballMotion"], "NOT_EVALUATED")
            self.assertEqual(len(report["observations"]), 22 * 2 * len(documents))
            self.assertTrue(all(row["iou"] is None for row in report["observations"]))
            self.assertEqual(report["goldReferenceCounts"], {
                "laterFrameOpportunities": 44,
                "independentManual": 43,
                "confirmedRepeat": 1,
                "nonMeasurable": 0,
            })
            self.assertTrue(all(item["evaluatedOpportunities"] == 43
                                for item in report["runs"]))
            self.assertTrue(all(item["totalOpportunities"] == 44
                                for item in report["operationalCoverage"]
                                if item["repetition"] is not None))
            self.assertTrue(all(item["evaluatedOpportunities"] == 1
                                for item in report["confirmedRepeatDiagnostics"]["runs"]))
            self.assertEqual(set(report["commonOpportunityComparison"]["algorithms"]),
                             {document["run"]["algorithm"] for document in documents})
            repeated = [row for row in report["observations"]
                        if row["referenceStratum"] == "CONFIRMED_REPEAT"]
            self.assertEqual(len(repeated), len(documents))
            self.assertTrue(all(row["referenceSourceFrameIndex"] == 1 for row in repeated))

    def test_tampering_holdout_and_silent_frozen_failure_are_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            manifest_path, _, initialization_path, _, trajectory = fixture(root)
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
            prediction = runner.build_predictions(
                manifest_path, initialization_path, "fixed_image", 1, 7)
            manifest_sha = sha(manifest_path.read_bytes())

            tampered = copy.deepcopy(prediction)
            tampered["lineage"]["sourceManifestSha256"] = "f" * 64
            with self.assertRaisesRegex(ValueError, "manifest hash mismatch"):
                evaluator.validate_prediction(tampered, manifest, manifest_sha, trajectory)

            holdout = copy.deepcopy(prediction)
            holdout["datasetSplit"] = "HOLDOUT"
            with self.assertRaisesRegex(ValueError, "HOLDOUT"):
                evaluator.validate_prediction(holdout, manifest, manifest_sha, trajectory)

            silent = copy.deepcopy(prediction)
            point = silent["tracks"][0]["points"][1]
            point["state"] = "LOST"
            with self.assertRaisesRegex(ValueError, "cannot contain coordinates"):
                evaluator.validate_prediction(silent, manifest, manifest_sha, trajectory)

    def test_runner_source_has_no_trajectory_gold_input(self):
        source = (SCRIPTS / "run-trajectory-trackers-offline.py").read_text(encoding="utf-8")
        self.assertNotIn("--trajectory-gold", source)
        self.assertNotIn("--coach-gold", source)
        self.assertNotIn("STATIC_SET", source)
        self.assertNotIn("PRE_SNAP_SHIFT", source)
        self.assertNotIn("SNAP_MOTION", source)


if __name__ == "__main__":
    unittest.main()
