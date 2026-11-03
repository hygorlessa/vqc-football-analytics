"""Offline OpenCV inference contract tests. No downloaded weights, cloud or holdout labels."""
import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "detect-players-offline.py"
spec = importlib.util.spec_from_file_location("vqc_offline_detector", SCRIPT)
detector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(detector)


class OfflinePersonDetectorTests(unittest.TestCase):
    def test_clamp_box_normalizes_and_discards_outside(self):
        self.assertIsNone(detector.clamp_box(-100, 20, 10, 20, 100, 100))
        self.assertEqual(detector.clamp_box(10, 20, 20, 40, 100, 100),
                         {"x": 0.1, "y": 0.2, "width": 0.2, "height": 0.4})
        self.assertEqual(detector.clamp_box(95, 80, 30, 40, 100, 100),
                         {"x": 0.95, "y": 0.8, "width": 0.05, "height": 0.2})

    def test_yolox_decoder_accepts_only_verified_head_shapes(self):
        import numpy as np
        n = sum((320 // stride) ** 2 for stride in (8, 16, 32))
        raw = np.zeros((1, n, 85), dtype=np.float32)
        raw[0, 0, :6] = (2, 3, 0, 0, 0.95, 0.95)
        candidates = detector.decode_yolox_head(np, raw, 320, 320, 320, "raw", 0.5)
        self.assertEqual(len(candidates), 1)
        score, box = candidates[0]
        self.assertAlmostEqual(score, 0.9025, places=4)
        self.assertTrue(0 <= box["x"] <= 1)
        self.assertTrue(0 <= box["y"] <= 1)
        with self.assertRaisesRegex(ValueError, "Nx85"):
            detector.decode_yolox_head(np, np.zeros((3, 6)), 320, 320, 320, "raw", 0.5)
        with self.assertRaisesRegex(ValueError, "Unsupported YOLOX N"):
            detector.decode_yolox_head(np, np.zeros((2, 85)), 320, 320, 320, "raw", 0.5)

    def test_opencv_hog_executes_real_inference_and_respects_frame_hashes(self):
        import cv2
        import numpy as np
        with tempfile.TemporaryDirectory(prefix="vqc-offline-detector-") as folder:
            base = Path(folder)
            frames = []
            for i in range(3):
                # Synthetic test image, intentionally NOT a known player/person.
                img = np.zeros((256, 128, 3), dtype=np.uint8)
                cv2.rectangle(img, (40 + i, 20), (85 + i, 230), (180, 180, 180), -1)
                name = f"pre_{i:03d}.jpg"
                ok = cv2.imwrite(str(base / name), img)
                self.assertTrue(ok)
                sha = hashlib.sha256((base / name).read_bytes()).hexdigest()
                frames.append({"index": i, "timestampSeconds": 7.0 + i * 0.1,
                               "offsetFromSnapSeconds": -0.3 + i * 0.1,
                               "phase": "PRE-SNAP", "file": name, "sha256": sha,
                               "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS"})
            manifest = {"version": detector.MANIFEST, "purpose": "OFFLINE_REVIEW_ONLY",
                        "automaticMotionApproval": False, "snapId": "SYNTHETIC",
                        "evidenceVersion": 2, "analysisRunId": "RUN-OFFLINE-TEST",
                        "frameCount": 3, "snapMomentSeconds": 7.5, "frames": frames}
            (base / "dense-manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
            destination = base / "detections.json"
            call = [sys.executable, str(SCRIPT), "--manifest", str(base / "dense-manifest.json"),
                    "--out", str(destination), "--backend", "hog"]
            completed = subprocess.run(call, capture_output=True, text=True, timeout=45)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            result = json.loads(destination.read_text(encoding="utf-8"))
            self.assertEqual(result["version"], detector.CONTRACT)
            self.assertEqual(result["detectorId"], "OPENCV_HOG_PEDESTRIAN_BASELINE")
            self.assertEqual(len(result["frames"]), 3)
            self.assertTrue(all(isinstance(f["candidates"], list) for f in result["frames"]))
            self.assertEqual([f["frameSha256"] for f in result["frames"]],
                             [f["sha256"] for f in frames])
            self.assertNotIn("motion", result)
            self.assertNotIn("playerIdentity", result)
            # Exclusive creation: do not overwrite a previous result.
            second = subprocess.run(call, capture_output=True, text=True, timeout=15)
            self.assertNotEqual(second.returncode, 0)
            self.assertIn("NEW file", second.stderr)
            # Recompute from fresh manifest with tampered media: fail CLOSED.
            (base / "pre_001.jpg").write_bytes((base / "pre_001.jpg").read_bytes() + b"modified")
            bad = subprocess.run([*call[:-4], "--out", str(base / "other.json"), "--backend", "hog"],
                                 capture_output=True, text=True, timeout=15)
            self.assertNotEqual(bad.returncode, 0)
            self.assertIn("JPEG_INTEGRITY_MISMATCH", bad.stderr)
            self.assertFalse((base / "other.json").exists())

    def test_external_weights_are_never_downloaded(self):
        with tempfile.TemporaryDirectory(prefix="vqc-weights-") as folder:
            result = subprocess.run([sys.executable, str(SCRIPT), "--manifest", "missing.json",
                "--out", str(Path(folder)/"detections.json"), "--backend", "yolox"],
                capture_output=True, text=True, timeout=10)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("requires an explicitly supplied --model", result.stderr)


if __name__ == "__main__":
    unittest.main()
