"""Offline OpenCV inference contract tests. No downloaded weights, cloud or holdout labels."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "detect-players-offline.py"
spec = importlib.util.spec_from_file_location("vqc_offline_detector", SCRIPT)
detector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(detector)


RFDETR_DIR = os.environ.get("VQC_RFDETR_MODEL_DIR")  # optional local folder; never downloaded


def write_synthetic_manifest(base: Path) -> list:
    import cv2
    import numpy as np
    frames = []
    for i in range(3):
        # Synthetic test image, intentionally NOT a known player/person.
        img = np.zeros((256, 128, 3), dtype=np.uint8)
        cv2.rectangle(img, (40 + i, 20), (85 + i, 230), (180, 180, 180), -1)
        name = f"pre_{i:03d}.jpg"
        assert cv2.imwrite(str(base / name), img)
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
    return frames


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
        with tempfile.TemporaryDirectory(prefix="vqc-offline-detector-") as folder:
            base = Path(folder)
            frames = write_synthetic_manifest(base)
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
            rfdetr = subprocess.run([sys.executable, str(SCRIPT), "--manifest", "missing.json",
                "--out", str(Path(folder)/"detections.json"), "--backend", "rfdetr"],
                capture_output=True, text=True, timeout=10)
            self.assertNotEqual(rfdetr.returncode, 0)
            self.assertIn("requires an explicitly supplied --model", rfdetr.stderr)

    def test_tile_origins_cover_the_image_and_stay_inside(self):
        self.assertEqual(detector.tile_origins(500, 300), [(0, 0)])
        origins = detector.tile_origins(1300, 700)
        self.assertEqual(origins, [(0, 0), (480, 0), (660, 0), (0, 60), (480, 60), (660, 60)])
        for width, height in ((640, 640), (1300, 700), (3840, 2160)):
            covered = set()
            for x, y in detector.tile_origins(width, height):
                self.assertTrue(0 <= x <= width - 640 and 0 <= y <= height - 640)
                covered |= {(cx, cy) for cx in range(x, x + 640, 20) for cy in range(y, y + 640, 20)}
            self.assertEqual(covered, {(cx, cy) for cx in range(0, width, 20) for cy in range(0, height, 20)})

    def test_drop_repeated_removes_only_the_lower_score_box_of_a_contained_pair(self):
        box = lambda x, y, w, h: {"x": x, "y": y, "width": w, "height": h}
        person, inner, far = box(0.10, 0.10, 0.05, 0.10), box(0.105, 0.11, 0.04, 0.085), box(0.50, 0.50, 0.05, 0.10)
        # the same person boxed twice: the higher score stays, whichever of the two is the smaller box
        self.assertEqual(detector.drop_repeated([(0.9, person), (0.4, inner), (0.3, far)]), [(0.9, person), (0.3, far)])
        self.assertEqual(detector.drop_repeated([(0.9, inner), (0.4, person), (0.3, far)]), [(0.9, inner), (0.3, far)])
        # neighbouring linemen overlapping 65%: both are real players and both stay
        neighbour = box(0.1175, 0.10, 0.05, 0.10)
        self.assertEqual(len(detector.drop_repeated([(0.9, person), (0.4, neighbour)])), 2)
        # either side of the fixed 90% bound: same-size box shifted by 11% of its width is kept, by 9% is dropped
        self.assertEqual(len(detector.drop_repeated([(0.9, person), (0.4, box(0.1055, 0.10, 0.05, 0.10))])), 2)
        self.assertEqual(len(detector.drop_repeated([(0.9, person), (0.4, box(0.1045, 0.10, 0.05, 0.10))])), 1)
        # a group box containing two boxed players is NOT resolved: nothing is dropped, in any score order
        group, left, right = box(0.10, 0.10, 0.12, 0.11), box(0.105, 0.105, 0.05, 0.10), box(0.165, 0.105, 0.05, 0.10)
        for order in ([group, left, right], [left, right, group], [left, group, right]):
            self.assertEqual(len(detector.drop_repeated([(0.9 - 0.1 * i, b) for i, b in enumerate(order)])), 3)
        self.assertEqual(detector.drop_repeated([]), [])

    def test_drop_repeated_is_refused_outside_the_measured_backend(self):
        with tempfile.TemporaryDirectory(prefix="vqc-drop-repeated-") as folder:
            result = subprocess.run([sys.executable, str(SCRIPT), "--manifest", "missing.json",
                "--out", str(Path(folder) / "detections.json"), "--drop-repeated"],
                capture_output=True, text=True, timeout=10)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("only measured with --backend rfdetr", result.stderr)
            self.assertFalse((Path(folder) / "detections.json").exists())

    def test_rfdetr_rejects_incomplete_or_foreign_model_folder(self):
        with tempfile.TemporaryDirectory(prefix="vqc-rfdetr-") as folder:
            base = Path(folder)
            write_synthetic_manifest(base)
            model = base / "model"
            model.mkdir()

            def run(name):
                return subprocess.run([sys.executable, str(SCRIPT), "--manifest", str(base / "dense-manifest.json"),
                    "--out", str(base / name), "--backend", "rfdetr", "--model", str(model)],
                    capture_output=True, text=True, timeout=30)
            missing = run("a.json")
            self.assertNotEqual(missing.returncode, 0)
            self.assertIn("must contain", missing.stderr)
            (model / "preprocessor_config.json").write_text("{}", encoding="utf-8")
            (model / "model.safetensors").write_bytes(b"\0" * 600_000)
            (model / "config.json").write_text(json.dumps({"model_type": "detr"}), encoding="utf-8")
            foreign = run("b.json")
            self.assertNotEqual(foreign.returncode, 0)
            self.assertIn("model_type must be rf_detr", foreign.stderr)
            self.assertFalse((base / "a.json").exists() or (base / "b.json").exists())

    @unittest.skipUnless(RFDETR_DIR, "set VQC_RFDETR_MODEL_DIR to a local RF-DETR folder to run real inference")
    def test_rfdetr_executes_real_inference_on_synthetic_frames(self):
        with tempfile.TemporaryDirectory(prefix="vqc-rfdetr-e2e-") as folder:
            base = Path(folder)
            frames = write_synthetic_manifest(base)
            for mode in ("full", "tiles"):
                destination = base / f"{mode}.json"
                completed = subprocess.run([sys.executable, str(SCRIPT), "--manifest", str(base / "dense-manifest.json"),
                    "--out", str(destination), "--backend", "rfdetr", "--model", RFDETR_DIR,
                    "--rfdetr-mode", mode, "--min-score", "0.25"], capture_output=True, text=True,
                    encoding="utf-8", errors="replace", timeout=300)  # library warnings are not cp1252-safe
                self.assertEqual(completed.returncode, 0, completed.stderr)
                result = json.loads(destination.read_text(encoding="utf-8"))
                self.assertEqual(result["detectorId"], "RFDETR_HF_LOCAL_CANDIDATE")
                self.assertLessEqual(len(result["detectorVersion"]), 120)
                self.assertTrue(result["detectorVersion"].endswith("-" + mode))
                self.assertEqual([f["frameSha256"] for f in result["frames"]], [f["sha256"] for f in frames])
                for candidate in (c for f in result["frames"] for c in f["candidates"]):
                    self.assertEqual(candidate["className"], "PERSON_CANDIDATE")
                    self.assertTrue(0 < candidate["modelScore"] <= 1)


if __name__ == "__main__":
    unittest.main()
