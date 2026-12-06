"""Pure-stdlib tests: synthetic DEVELOPMENT frames, strict lineage and matching parity."""
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "audit-player-detection-errors-offline.py"
SPEC = importlib.util.spec_from_file_location("vqc_private_frame_error_audit", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)

def digest(obj):
    raw = (json.dumps(obj, ensure_ascii=False) + "\n").encode()
    return raw, hashlib.sha256(raw).hexdigest()

class AuditSyntheticTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.manifest_file = self.root / "dense-manifest.json"
        self.gold_file = self.root / "coach-gold.json"
        self.det_file = self.root / "det.json"
        self.benchmark_file = self.root / "benchmark.json"
        self.html_file = self.root / "audit.html"
        self.summary_file = self.root / "audit.json"
        self.frame_bytes = [b"\xff\xd8" + bytes([i + 30]) * 125 + b"\xff\xd9" for i in range(3)]
        frames = []
        for i, raw in enumerate(self.frame_bytes):
            (self.root / ("pre_%03d.jpg" % i)).write_bytes(raw)
            frames.append({
                "index": i, "phase": "PRE-SNAP", "timestampSeconds": i * .2,
                "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
                "sha256": hashlib.sha256(raw).hexdigest(),
                "file": "pre_%03d.jpg" % i
            })
        self.manifest = {
            "snapId": "DEV-TEST-SNAP", "analysisRunId": "RUN-TEST",
            "evidenceVersion": 1, "sourceVideoSha256": "ab" * 32,
            "frameCount": 3, "frames": frames,
            "snapMomentSeconds": 1.0, "purpose": "OFFLINE_REVIEW_ONLY",
            "version": "VQC-7.3.2-DENSE-PRESNAP-01",
        }
        self.gold = {
            "version": "VQC-7.3.3-COACH-GOLD-01", "datasetSplit": "DEVELOPMENT",
            "provenance": "HUMAN_COACH_ANNOTATION", "snapId": self.manifest["snapId"],
            "analysisRunId": self.manifest["analysisRunId"],
            "sourceVideoSha256": self.manifest["sourceVideoSha256"],
            "evidenceVersion": 1, "reviewerId": "Synthetic Reviewer",
            "frames": []
        }
        self.detections = {
            "version": "VQC-7.3.2-PLAYER-DETECTIONS-01",
            "source": "EXTERNAL_OFFLINE_DETECTOR",
            "snapId": self.manifest["snapId"],
            "analysisRunId": self.manifest["analysisRunId"], "evidenceVersion": 1,
            "detectorId": "SYNTHETIC_LOCAL", "detectorVersion": "1",
            "frames": []
        }
        self.a = {"x": .1, "y": .1, "width": .2, "height": .2}
        self.b = {"x": .6, "y": .1, "width": .2, "height": .2}
        self.fp = {"x": .2, "y": .7, "width": .15, "height": .2}
        for i, ref in enumerate(frames):
            gold_boxes = [
                {"annotationId": "a-%d" % i, "athleteId": "OL1",
                 "identityConfidence": "COACH_CONFIRMED", "visibility": "CLEAR",
                 "annotationMethod": "MANUAL", "box": copy.deepcopy(self.a)},
                {"annotationId": "b-%d" % i, "athleteId": "OL2",
                 "identityConfidence": "COACH_CONFIRMED", "visibility": "CLEAR",
                 "annotationMethod": "MANUAL", "box": copy.deepcopy(self.b)},
            ]
            self.gold["frames"].append({
                "frameIndex": i, "frameSha256": ref["sha256"],
                "timestampSeconds": ref["timestampSeconds"],
                "reviewStatus": "COACH_REVIEWED", "cameraState": "STATIC",
                "boxes": gold_boxes
            })
            self.detections["frames"].append({
                "frameIndex": i, "frameSha256": ref["sha256"],
                "timestampSeconds": ref["timestampSeconds"],
                "candidates": [
                    {"detectionId": "tp-%d" % i, "modelScore": .91,
                     "className": "PERSON_CANDIDATE", "box": copy.deepcopy(self.a)},
                    {"detectionId": "fp-%d" % i, "modelScore": .55,
                     "className": "PERSON_CANDIDATE", "box": copy.deepcopy(self.fp)}
                ]
            })
        self.save_fixture()

    def save_fixture(self):
        raw_m, hash_m = digest(self.manifest)
        raw_g, hash_g = digest(self.gold)
        raw_d, hash_d = digest(self.detections)
        self.manifest_file.write_bytes(raw_m)
        self.gold_file.write_bytes(raw_g)
        self.det_file.write_bytes(raw_d)
        self.benchmark = {
            "status": "MEASURED_WITH_HUMAN_REFERENCE",
            "sourceHashes": {
                "denseManifest": hash_m, "coachGold": hash_g,
                "detectorOutput": hash_d
            },
            "truePositive": 3, "falsePositive": 3, "falseNegative": 3
        }
        self.benchmark_file.write_bytes(digest(self.benchmark)[0])

    def go(self):
        return audit.analyze(self.manifest_file, self.gold_file,
                             self.det_file, self.benchmark_file)

    def test_exact_tp_fp_fn_and_recurrent_athlete(self):
        payload, summary = self.go()
        self.assertEqual(payload["totals"], {"tp": 3, "fp": 3, "fn": 3})
        self.assertEqual(payload["missesByAthlete"], [["OL2", 3]] if isinstance(payload["missesByAthlete"][0],list) else [("OL2",3)])
        self.assertEqual(len(payload["frames"]), 3)
        self.assertTrue(payload["frames"][0]["jpeg"].startswith("data:image/jpeg;base64,"))
        self.assertFalse(summary["canUseInTacticalAnalysis"])
        self.assertNotIn("jpeg", json.dumps(summary))

    def test_matching_parity_refuses_changed_benchmark_numbers(self):
        self.benchmark["truePositive"] = 4
        self.benchmark_file.write_bytes(digest(self.benchmark)[0])
        with self.assertRaisesRegex(ValueError, "MATCHING_PARITY_FAILED"):
            self.go()

    def test_changed_gold_refused_even_with_valid_schema(self):
        self.gold["frames"][1]["boxes"][0]["annotationMethod"] = "COPIED_VERIFIED"
        self.gold["frames"][1]["boxes"][0]["copiedFromFrameIndex"] = 0
        self.save_fixture()
        with self.assertRaisesRegex(ValueError, "INDEPENDENT_MANUAL_GOLD_REQUIRED"):
            self.go()

    def test_changed_physical_jpeg_refused(self):
        (self.root / "pre_001.jpg").write_bytes(b"\xff\xd8" + b"x" * 180 + b"\xff\xd9")
        with self.assertRaisesRegex(ValueError, "JPEG_INTEGRITY_MISMATCH"):
            self.go()

    def test_fabricated_detection_refused_even_if_benchmark_hash_updated(self):
        self.detections["frames"][0]["candidates"][0]["detectionId"] = ""
        self.save_fixture()
        with self.assertRaisesRegex(ValueError, "DETECTION_ID_OR_CLASS_INVALID"):
            self.go()

    def test_holdout_path_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "HOLDOUT_REFUSED"):
            audit.secure_file(self.root / "holdout" / "data.json", must_exist=False)

    def test_deterministic_maximum_cardinality_not_greedy(self):
        gold = [self.a, self.b]
        pred = [self.a, self.b]
        matches = audit.match_boxes(gold, pred)
        self.assertEqual([(a,b) for a,b,_ in matches], [(0,0),(1,1)])

    def test_script_contains_offline_zoom_html(self):
        self.assertIn("connect-src 'none'", audit.HTML)
        self.assertIn("id=\"viewport\"", audit.HTML)
        self.assertIn("function zoomAt(", audit.HTML)
        self.assertIn("data:image/jpeg;base64,", self.go()[0]["frames"][0]["jpeg"])

if __name__ == "__main__":
    unittest.main()
