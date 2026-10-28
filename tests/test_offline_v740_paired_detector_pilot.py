"""VQC 7.4.0-B pilot preflight tests (no model weights or private video).

Exercises fail-closed local access and model/lineage gates. The random bytes
used as a fake .onnx cannot perform inference and are never sent to OpenCV.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "run-paired-detector-pilot-offline.py"
SPEC = importlib.util.spec_from_file_location("vqc_pilot_runner", SCRIPT)
runner = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(runner)


class PairedDetectorPilotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix="vqc-b-pilot-")
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.frames_dir = self.root / "frames"
        self.frames_dir.mkdir()
        self.manifest_file = self.frames_dir / "dense-manifest.json"
        self.gold_file = self.root / "development-gold.json"
        self.model_file = self.root / "licensed-yolox.onnx"
        self.model_file.write_bytes(b"synthetic-not-a-model" * 28000)
        self.model_sha = runner.sha256_path(self.model_file)
        self.output_dir = self.root / "new-pilot-results"
        source_sha = "4f" * 32
        self.manifest = {
            "version": "VQC-7.3.2-DENSE-PRESNAP-01",
            "purpose": "OFFLINE_REVIEW_ONLY",
            "automaticMotionApproval": False,
            "snapId": "SYNTHETIC-PILOT-1", "analysisRunId": "RUN-SYNTHETIC",
            "evidenceVersion": 3, "sourceVideoSha256": source_sha,
            "snapMomentSeconds": 9.5, "frameCount": 3, "frames": [],
        }
        self.gold = {
            "version": "VQC-7.3.3-COACH-GOLD-01", "datasetSplit": "DEVELOPMENT",
            "provenance": "HUMAN_COACH_ANNOTATION", "reviewerId": "test-reviewer",
            "snapId": self.manifest["snapId"], "analysisRunId": self.manifest["analysisRunId"],
            "evidenceVersion": 3, "sourceVideoSha256": source_sha,
            "frames": [],
        }
        for i in range(3):
            jpeg = b"FAKE-SYNTHETIC-JPEG-CONTENT:" + bytes([i])*128
            digest = hashlib.sha256(jpeg).hexdigest()
            (self.frames_dir / f"pre_{i:03d}.jpg").write_bytes(jpeg)
            frame = {
                "index": i, "timestampSeconds": 9.2 + i*0.1,
                "phase": "PRE-SNAP", "file": f"pre_{i:03d}.jpg",
                "sha256": digest,
                "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
            }
            self.manifest["frames"].append(frame)
            self.gold["frames"].append({
                "frameIndex": i, "frameSha256": digest,
                "timestampSeconds": frame["timestampSeconds"],
                "reviewStatus": "COACH_REVIEWED",
                "cameraState": "STATIC", "boxes": [],
            })
        self.save()

    def save(self):
        self.manifest_file.write_text(json.dumps(self.manifest), encoding="utf-8")
        self.gold_file.write_text(json.dumps(self.gold), encoding="utf-8")

    def check(self, *, licensed=True, sha=None, out=None):
        return runner.preflight(
            self.manifest_file, self.gold_file, self.model_file,
            sha if sha is not None else self.model_sha,
            out if out is not None else self.output_dir,
            licensed,
        )

    def test_static_windows_recipe_is_pinned_to_official_megvii_release(self):
        # Static inspection only: full PowerShell execution requires Windows.
        root = SCRIPT.parents[1]
        downloader = (root / "scripts" / "prepare-yolox-s-official.ps1").read_text(encoding="utf-8")
        launcher = (root / "scripts" / "vqc-7-4-pilot.ps1").read_text(encoding="utf-8")
        official_sha = "c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063"
        official_url = "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_s.onnx"
        self.assertIn(official_sha, downloader)
        self.assertIn(official_sha, launcher)
        self.assertIn(official_url, downloader)
        self.assertIn("$ExpectedBytes = [long]35858002", downloader)
        self.assertIn("Assert-OfficialModel $temp", downloader)
        self.assertIn("--source-video", launcher)
        self.assertIn("'--yolox-head', 'raw'", launcher)
        self.assertIn("--preflight-only", launcher)
        self.assertNotIn("Invoke-Expression", downloader)
        self.assertNotIn("Invoke-Expression", launcher)

    def test_preflight_verifies_all_image_hashes_and_does_not_produce_results(self):
        result = self.check()
        self.assertEqual(result["contract"], runner.PILOT_CONTRACT)
        self.assertEqual(result["status"], "PREFLIGHT_READY_NOT_ACCURACY_CERTIFIED")
        self.assertEqual(result["frameCount"], 3)
        self.assertEqual(result["inputHashes"]["modelONNX"], self.model_sha)
        self.assertEqual(result["inputHashes"]["coachGold"], runner.sha256_path(self.gold_file))
        self.assertIs(result["canTrainOrSelectModel"], False)
        self.assertIs(result["canUseInTacticalAnalysis"], False)
        self.assertFalse(self.output_dir.exists())

    def test_original_video_sha256_must_match_the_exact_manifest_bytes(self):
        video = self.root / "Wide - Clip 008.mp4"
        video.write_bytes(b"SYNTHETIC_NOT_A_REAL_VIDEO:" + bytes(range(128)) * 12)
        digest = runner.sha256_path(video)
        self.manifest["sourceVideoSha256"] = digest
        self.gold["sourceVideoSha256"] = digest
        self.save()
        verified = runner.preflight(self.manifest_file, self.gold_file,
                                    self.model_file, self.model_sha, self.output_dir,
                                    True, source_video=video)
        self.assertTrue(verified["sourceMediaVerifiedAgainstManifest"])
        self.assertEqual(verified["sourceVideoSha256"], digest)
        unverified = self.check()
        self.assertFalse(unverified["sourceMediaVerifiedAgainstManifest"])
        # Same name is NOT proof of same footage: any byte drift must block.
        video.write_bytes(video.read_bytes() + b"other-copy")
        with self.assertRaisesRegex(ValueError, "PILOT_SOURCE_VIDEO_SHA256_MISMATCH"):
            runner.preflight(self.manifest_file, self.gold_file, self.model_file,
                             self.model_sha, self.output_dir, True, source_video=video)
        self.assertFalse(self.output_dir.exists())

    def test_cli_preflight_only_is_read_only_and_reports_uncertified(self):
        command = [
            sys.executable, str(SCRIPT), "--manifest", str(self.manifest_file),
            "--coach-gold", str(self.gold_file), "--model", str(self.model_file),
            "--model-sha256", self.model_sha.upper(), "--model-license-reviewed",
            "--output-dir", str(self.output_dir), "--preflight-only",
        ]
        result = subprocess.run(command, capture_output=True, text=True, timeout=20)
        self.assertEqual(result.returncode, 0, result.stderr)
        data = json.loads(result.stdout)
        self.assertEqual(data["status"], "PREFLIGHT_READY_NOT_ACCURACY_CERTIFIED")
        self.assertFalse(data["canUseInTacticalAnalysis"])
        self.assertFalse(self.output_dir.exists())

    def test_rejects_reserved_gold_missing_reviews_and_corrupt_frame_references(self):
        self.gold["datasetSplit"] = "HOLDOUT"
        self.save()
        with self.assertRaisesRegex(ValueError, "PILOT_DEVELOPMENT_COACH_GOLD_REQUIRED"):
            self.check()
        self.gold["datasetSplit"] = "DEVELOPMENT"
        self.gold["frames"][1]["reviewStatus"] = "PENDING"
        self.save()
        with self.assertRaisesRegex(ValueError, "PILOT_GOLD_FRAME_NOT_REVIEWED"):
            self.check()
        self.gold["frames"][1]["reviewStatus"] = "COACH_REVIEWED"
        self.gold["frames"][0]["frameSha256"] = "ac" * 32
        self.save()
        with self.assertRaisesRegex(ValueError, "PILOT_GOLD_FRAME_NOT_REVIEWED"):
            self.check()

    def test_fails_on_changed_jpeg_wrong_model_hash_or_stale_run(self):
        with self.assertRaisesRegex(ValueError, "PILOT_ONNX_SHA256_MISMATCH"):
            self.check(sha="ff"*32)
        bad_frame = self.frames_dir / "pre_001.jpg"
        bad_frame.write_bytes(bad_frame.read_bytes() + b"tampered")
        with self.assertRaisesRegex(ValueError, "JPEG_INTEGRITY_MISMATCH"):
            self.check()
        # restore byte integrity without relaxing any expected SHA.
        bad_frame.write_bytes(b"FAKE-SYNTHETIC-JPEG-CONTENT:" + bytes([1])*128)
        self.gold["analysisRunId"] = "STALE-RUN"
        self.save()
        with self.assertRaisesRegex(ValueError, "PILOT_GOLD_LINEAGE_MISMATCH"):
            self.check()

    def test_requires_license_explicit_hash_and_new_output_outside_git(self):
        with self.assertRaisesRegex(ValueError, "PILOT_MODEL_LICENSE_AND_RIGHTS_REVIEW_REQUIRED"):
            self.check(licensed=False)
        with self.assertRaisesRegex(ValueError, "PILOT_MODEL_SHA256_REQUIRED"):
            self.check(sha="a"*20)
        self.output_dir.mkdir()
        with self.assertRaisesRegex(ValueError, "PILOT_OUTPUT_DIRECTORY_MUST_BE_NEW"):
            self.check()
        inside_repo = runner.ROOT / "tmp-should-not-create-pilot-v740"
        self.assertFalse(inside_repo.exists())
        with self.assertRaisesRegex(ValueError, "PILOT_OUTPUT_MUST_STAY_OUTSIDE_GIT_REPOSITORY"):
            self.check(out=inside_repo)
        self.assertFalse(inside_repo.exists())

    def test_rejects_model_that_does_not_match_onxx_extension_and_incomplete_gold(self):
        original = self.model_file
        renamed = self.root / "not-onnx.bin"
        original.rename(renamed)
        self.model_file = renamed
        with self.assertRaisesRegex(ValueError, "PILOT_ONNX_SIZE_OR_EXTENSION_INVALID"):
            self.check()
        renamed.rename(original)
        self.model_file = original
        self.gold["frames"].pop()
        self.save()
        with self.assertRaisesRegex(ValueError, "PILOT_GOLD_FRAME_COVERAGE_INCOMPLETE"):
            self.check()


if __name__ == "__main__":
    unittest.main()
