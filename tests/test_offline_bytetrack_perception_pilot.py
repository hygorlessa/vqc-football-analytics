#!/usr/bin/env python3
"""Synthetic, offline-only regression tests for the ByteTrack candidate adapter."""
from __future__ import annotations

import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

MODULE = Path(__file__).resolve().parents[1] / "scripts" / "experiment-bytetrack-player-perception-offline.py"
spec = importlib.util.spec_from_file_location("vqc_bytetrack_experiment", MODULE)
assert spec and spec.loader
pilot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pilot)

def dump(path: Path, obj: dict):
    path.write_text(json.dumps(obj, separators=(",", ":")), encoding="utf-8")

class ByteTrackExperimentTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="vqc-bytetrack-synthetic-")
        self.addCleanup(self.tmp.cleanup)
        self.folder = Path(self.tmp.name)
        self.manifest_file = self.folder / "dense-manifest.json"
        self.detections_file = self.folder / "detections.json"
        self.manifest = {
            "version": "VQC-7.3.2-DENSE-PRESNAP-01",
            "purpose": "OFFLINE_REVIEW_ONLY",
            "automaticMotionApproval": False,
            "snapId": "synthetic-snap", "analysisRunId": "synthetic-run",
            "evidenceVersion": 1, "sampledFps": 5,
            "snapMomentSeconds": 1.0, "frameCount": 3, "frames": []
        }
        self.detections = {
            "version": "VQC-7.3.2-PLAYER-DETECTIONS-01",
            "source": "EXTERNAL_OFFLINE_DETECTOR",
            "snapId": "synthetic-snap", "evidenceVersion": 1,
            "analysisRunId": "synthetic-run",
            "detectorId": "SYNTHETIC_DETECTOR",
            "detectorVersion": "1.0.0",
            "frames": []
        }
        for i in range(3):
            # These bytes are NOT real frames and are never decoded. Hash checks only.
            payload = bytes([i + 1]) * 72
            image_path = self.folder / f"pre_{i:03d}.jpg"
            image_path.write_bytes(payload)
            sha = hashlib.sha256(payload).hexdigest()
            timestamp = round((i + 1) * 0.1, 2)
            self.manifest["frames"].append({
                "index": i, "phase": "PRE-SNAP", "file": image_path.name,
                "sha256": sha, "timestampSeconds": timestamp,
                "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS"
            })
            self.detections["frames"].append({
                "frameIndex": i, "frameSha256": sha, "timestampSeconds": timestamp,
                "candidates": [{
                    "detectionId": f"frame-{i:03d}-det-000",
                    "className": "PERSON_CANDIDATE",
                    "box": {"x": 0.1 + i * 0.01, "y": 0.2, "width": 0.1, "height": 0.2},
                    "modelScore": 0.9
                }]
            })
        self.persist()

    def persist(self):
        dump(self.manifest_file, self.manifest)
        dump(self.detections_file, self.detections)

    def prepare(self):
        return pilot.preflight(self.manifest_file, self.detections_file, development_confirmed=True)

    def test_valid_synthetic_evidence_is_preflight_ready(self):
        result = self.prepare()
        self.assertEqual(result["frameCount"], 3)
        self.assertEqual(result["candidateCount"], 3)

    def test_requires_explicit_development_confirmation(self):
        with self.assertRaisesRegex(ValueError, "EXPLICIT_DEVELOPMENT_CONFIRMATION"):
            pilot.preflight(self.manifest_file, self.detections_file, development_confirmed=False)

    def test_rejects_holdout_or_other_non_development_split(self):
        self.manifest["datasetSplit"] = "HOLDOUT"
        self.persist()
        with self.assertRaisesRegex(ValueError, "NON_DEVELOPMENT"):
            self.prepare()

    def test_rejects_frame_byte_tampering(self):
        (self.folder / "pre_001.jpg").write_bytes(b"changed content" * 7)
        with self.assertRaisesRegex(ValueError, "JPEG_INTEGRITY_MISMATCH"):
            self.prepare()

    def test_rejects_detection_lineage_mismatch(self):
        self.detections["analysisRunId"] = "wrong-run"
        self.persist()
        with self.assertRaisesRegex(ValueError, "DETECTION_LINEAGE_MISMATCH"):
            self.prepare()

    def test_rejects_missing_frame(self):
        self.detections["frames"].pop()
        self.persist()
        with self.assertRaisesRegex(ValueError, "INCOMPLETE_DETECTION_COVERAGE"):
            self.prepare()

    def test_rejects_duplicate_detection_id(self):
        frame = self.detections["frames"][0]
        frame["candidates"].append(copy.deepcopy(frame["candidates"][0]))
        self.persist()
        with self.assertRaisesRegex(ValueError, "INVALID_OR_DUPLICATE_DETECTION_ID"):
            self.prepare()

    def test_rejects_invalid_normalized_box(self):
        box = self.detections["frames"][0]["candidates"][0]["box"]
        box["x"], box["width"] = 0.99, 0.2
        self.persist()
        with self.assertRaisesRegex(ValueError, "INVALID_NORMALIZED_BOX_BOUNDS"):
            self.prepare()

    def test_rejects_extra_candidate_fields(self):
        self.detections["frames"][0]["candidates"][0]["athleteIdentity"] = "QB"
        self.persist()
        with self.assertRaisesRegex(ValueError, "DETECTION_CANDIDATE_SCHEMA_MISMATCH"):
            self.prepare()

    def test_rejects_output_or_input_inside_git(self):
        with self.assertRaisesRegex(ValueError, "PRIVATE_INPUT_OR_OUTPUT_INSIDE_GIT"):
            pilot.outside_repo(MODULE.parent, must_exist=True)

    def test_match_requires_iou_and_unique_association(self):
        candidates = [
            {"box": {"x": 0, "y": 0, "width": .2, "height": .2}},
            {"box": {"x": .7, "y": .7, "width": .2, "height": .2}}
        ]
        matches, ambiguous = pilot.conservative_match(
            [(0, 0, .2, .2), (.7, .7, .9, .9)], candidates
        )
        self.assertEqual(matches, [(0, 0), (1, 1)])
        self.assertEqual(ambiguous, 0)
        matches, _ = pilot.conservative_match([(.3, .3, .4, .4)], candidates)
        self.assertEqual(matches, [])

    def test_abstains_when_two_trackers_compete_for_same_box(self):
        candidates = [{"box": {"x": .1, "y": .1, "width": .2, "height": .2}}]
        matches, ambiguous = pilot.conservative_match(
            [(.1, .1, .3, .3), (.1, .1, .3, .3)], candidates
        )
        self.assertEqual(matches, [])
        self.assertEqual(ambiguous, 2)

    def test_bytetrack_output_remains_non_tactical(self):
        try:
            import numpy as np
        except ImportError:
            self.skipTest("numpy not installed in current test environment")

        class FakeDetections:
            def __init__(self, xyxy, confidence=None, class_id=None, tracker_id=None):
                self.xyxy, self.confidence, self.class_id = xyxy, confidence, class_id
                self.tracker_id = tracker_id

        class FakeByteTrackTracker:
            def __init__(self, **kwargs):
                self.kwargs = kwargs
            def update(self, items):
                return FakeDetections(
                    xyxy=items.xyxy, tracker_id=np.arange(len(items.xyxy), dtype=np.int32) + 1
                )

        class FakeSupervision:
            __version__ = "synthetic-only"
            Detections = FakeDetections

        class FakeTrackers:
            __version__ = "synthetic-only"
            ByteTrackTracker = FakeByteTrackTracker

        output = pilot.replay(self.prepare(), FakeSupervision(), np, FakeTrackers())
        self.assertFalse(output["canUseInTacticalAnalysis"])
        self.assertFalse(output["automaticMotionApproval"])
        self.assertFalse(output["canUseInProduction"])
        self.assertEqual(output["algorithm"]["name"], "ROBOFLOW_TRACKERS_BYTETRACK")
        self.assertFalse(output["canTrainOrSelectModel"])
        self.assertEqual(output["motionStatus"], "UNKNOWN")
        self.assertEqual(output["playerIdentity"], "UNVERIFIED")
        self.assertEqual(output["counts"]["matchedTrackPoints"], 3)
        self.assertTrue(all(s["playerIdentity"] == "UNKNOWN" for s in output["trackSegments"]))

    def test_diagnostic_score_gate_is_explicit_and_accountable(self):
        try:
            import numpy as np
        except ImportError:
            self.skipTest("numpy is required for this synthetic score test")
        for i, score in enumerate((0.39, 0.55, 0.90)):
            self.detections["frames"][i]["candidates"][0]["modelScore"] = score
        self.persist()

        calls = []

        class FakeDetections:
            def __init__(self, xyxy, confidence=None, class_id=None, tracker_id=None):
                self.xyxy, self.confidence = xyxy, confidence
                self.class_id, self.tracker_id = class_id, tracker_id

        class FakeByteTrack:
            def __init__(self, **kwargs):
                calls.append(kwargs)
            def update(self, item):
                return FakeDetections(
                    item.xyxy, tracker_id=np.arange(len(item.xyxy), dtype=np.int32) + 1)

        class FakeSupervision:
            Detections = FakeDetections

        class FakeTrackers:
            ByteTrackTracker = FakeByteTrack

        prepared = self.prepare()
        original = pilot.replay(prepared, FakeSupervision(), np, FakeTrackers())
        diagnostic = pilot.replay(
            prepared, FakeSupervision(), np, FakeTrackers(), high_conf_threshold=0.4)
        self.assertEqual(calls[0]["high_conf_det_threshold"], 0.6)
        self.assertEqual(calls[1]["high_conf_det_threshold"], 0.4)
        self.assertEqual(original["algorithm"]["experimentArm"], "ORIGINAL_PRE_REGISTERED")
        self.assertIn("EXPLORATORY", diagnostic["algorithm"]["experimentArm"])
        self.assertEqual(original["confidenceGateDiagnostics"]["totalHighScoreCandidates"], 1)
        self.assertEqual(diagnostic["confidenceGateDiagnostics"]["totalHighScoreCandidates"], 2)
        self.assertEqual(diagnostic["confidenceGateDiagnostics"]["totalLowScoreCandidates"], 1)
        self.assertEqual(len(diagnostic["confidenceGateDiagnostics"]["perFrame"]), 3)
        self.assertEqual(diagnostic["counts"]["matchedTrackPoints"], 3)
        self.assertFalse(diagnostic["canUseInProduction"])
        self.assertFalse(diagnostic["canTrainOrSelectModel"])

    def test_arbitrary_score_gate_is_refused(self):
        with self.assertRaisesRegex(ValueError, "ONLY_PRE_REGISTERED"):
            pilot.replay({}, None, None, None, high_conf_threshold=0.5)

    def test_real_roboflow_trackers_api_if_installed(self):
        try:
            import trackers
            import supervision as sv
            import numpy as np
        except ImportError:
            self.skipTest("Optional real trackers/supervision packages not installed")
        report = pilot.replay(self.prepare(), sv, np, trackers)
        self.assertEqual(report["algorithm"]["name"], "ROBOFLOW_TRACKERS_BYTETRACK")
        self.assertEqual(report["frameCount"], 3)
        self.assertLessEqual(report["counts"]["matchedTrackPoints"], 3)
        self.assertFalse(report["canUseInTacticalAnalysis"])
        self.assertTrue(all(
            all(point["associationStatus"] == "UNVERIFIED_TRACKER_MATCH" for point in segment["points"])
            for segment in report["trackSegments"]
        ))

if __name__ == "__main__":
    unittest.main()
