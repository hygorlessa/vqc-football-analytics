"""Synthetic-only provenance and matching parity tests for dense-tile visual filtering."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "audit-player-detection-errors-offline.py"
SPEC = importlib.util.spec_from_file_location("vqc_tile_visual_test", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)


def save(path: Path, value: dict) -> str:
    raw = json.dumps(value, ensure_ascii=False).encode("utf-8")
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()


def candidate(id: str, x: float) -> dict:
    return {
        "detectionId": id, "className": "PERSON_CANDIDATE",
        "modelScore": .5,
        "box": {"x": x, "y": .15, "width": .05, "height": .14}
    }


class DenseTilesVisualSourceTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        root = Path(self.temp.name)
        self.paths = [root / x for x in ("m.json", "gold.json", "tiled.json",
                                         "baseline.json", "diagnostic.json")]
        sha = "a" * 64
        self.manifest = {
            "snapId": "DEV-SYNTH", "analysisRunId": "R-SYNTH", "evidenceVersion": 1,
            "frameCount": 1,
            "frames": [{"index": 0, "sha256": sha, "timestampSeconds": .1}]
        }
        base = [candidate("base-1", .1)]
        fused = base + [candidate("tile-tp", .6), candidate("tile-fp", .8)]
        def output(detector_id, candidates):
            return {
                "version": "VQC-7.3.2-PLAYER-DETECTIONS-01",
                "source": "EXTERNAL_OFFLINE_DETECTOR",
                "snapId": "DEV-SYNTH", "analysisRunId": "R-SYNTH",
                "evidenceVersion": 1,
                "detectorId": detector_id, "detectorVersion": "synthetic",
                "frames": [{"frameIndex": 0, "frameSha256": sha,
                            "timestampSeconds": .1, "candidates": candidates}]
            }
        self.baseline = output("RFDETR_SMALL_NATIVE_PTH_LOCAL", base)
        self.tiled = output("RFDETR_DENSE_TILES_FUSION_PILOT", fused)
        self.gold = {"test": "synthetic-only"}
        mh = save(self.paths[0], self.manifest)
        gh = save(self.paths[1], self.gold)
        th = save(self.paths[2], self.tiled)
        bh = save(self.paths[3], self.baseline)
        self.diagnostic = {
            "contract": "VQC-7.4.5-ADDED-CANDIDATE-ERROR-ATTRIBUTION-01",
            "status": "READ_ONLY_DEVELOPMENT_DIAGNOSTIC_NOT_CERTIFIED",
            "sourceHashes": {
                "manifest": mh, "coachGold": gh,
                "baselineDetections": bh, "tiledDetections": th
            },
            "canFilterCandidatesAutomatically": False,
            "newCandidates": 2, "matchedNewCandidates": 1,
            "unmatchedNewCandidates": 1,
            "perFrame": [{
                "frameIndex": 0, "addedCount": 2,
                "matchedNewTiles": 1, "unmatchedNewTiles": 1,
                "addedUnmatchedDetections": [{
                    "detectionId": "tile-fp",
                    "geometryCategory": "LOW_OVERLAP_WITH_ALL_GOLD_BOXES"
                }]
            }]
        }
        save(self.paths[4], self.diagnostic)
        self.payload = {
            "frames": [{
                "index": 0,
                "fp": [candidate("base-1", .1), candidate("tile-fp", .8)],
                "tp": [{"pred": candidate("tile-tp", .6), "gold": {}}],
                "fn": []
            }]
        }
        self.summary = {"status": "OFFLINE_DEVELOPMENT_DESCRIPTIVE_ONLY"}

    def apply(self):
        audit.add_dense_tile_origin(self.payload, self.summary, *self.paths)

    def test_exact_provenance_renders_origin_without_mutating_detector(self):
        before = self.paths[2].read_bytes()
        self.apply()
        f = self.payload["frames"][0]
        self.assertEqual(f["fp"][0]["sourceGroup"], "BASELINE")
        self.assertEqual(f["fp"][0]["geometryCategory"], None)
        self.assertEqual(f["fp"][1]["sourceGroup"], "NEW_TILE")
        self.assertEqual(f["fp"][1]["geometryCategory"], "LOW_OVERLAP_WITH_ALL_GOLD_BOXES")
        self.assertIn("proximityOverlapCount", f["fp"][1])
        self.assertIsInstance(f["fp"][1]["proximityOverlaps"], list)
        self.assertEqual(f["tp"][0]["pred"]["sourceGroup"], "NEW_TILE")
        self.assertEqual(self.payload["tilingAnalysis"]["newCandidates"], 2)
        self.assertEqual(self.payload["tilingAnalysis"]["newUnmatched"], 1)
        self.assertFalse(self.payload["tilingAnalysis"]["automaticFiltering"])
        self.assertEqual(before, self.paths[2].read_bytes())

    def test_mismatched_diagnostic_sha_blocks_visual_report(self):
        self.diagnostic["sourceHashes"]["tiledDetections"] = "0" * 64
        save(self.paths[4], self.diagnostic)
        with self.assertRaisesRegex(ValueError, "PROVENANCE_INVALID"):
            self.apply()

    def test_unverified_new_fp_id_blocks_visual_report(self):
        self.diagnostic["perFrame"][0]["addedUnmatchedDetections"][0]["detectionId"] = "fabricated"
        save(self.paths[4], self.diagnostic)
        with self.assertRaisesRegex(ValueError, "MATCHING_PARITY_FAILED"):
            self.apply()

    def test_baseline_mutation_blocks_visual_report(self):
        self.tiled["frames"][0]["candidates"][0]["modelScore"] = .9
        th = save(self.paths[2], self.tiled)
        self.diagnostic["sourceHashes"]["tiledDetections"] = th
        save(self.paths[4], self.diagnostic)
        with self.assertRaisesRegex(ValueError, "BASELINE_CANDIDATES_NOT_PRESERVED"):
            self.apply()

    def test_possible_overlap_diagnostics_are_descriptive_not_box_suppression(self):
        large = candidate("large", .10)
        large["box"] = {"x": .10, "y": .15, "width": .10, "height": .25}
        same = candidate("same-person-possible", .11)
        same["box"] = {"x": .11, "y": .16, "width": .08, "height": .20}
        other = candidate("other-person", .70)
        result = audit.candidate_box_overlap_suspicions(
            large, [large, same, other])
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["detectionId"], "same-person-possible")
        self.assertGreaterEqual(result[0]["iou"], .2)
        self.assertEqual(len([large,same,other]),3)

    def test_small_contained_box_triggers_review_even_if_iou_is_low(self):
        large = candidate("large", .10)
        large["box"] = {"x": .10, "y": .1, "width": .2, "height": .3}
        small = candidate("small", .13)
        small["box"] = {"x": .13, "y": .15, "width": .02, "height": .04}
        result = audit.candidate_box_overlap_suspicions(large, [small])
        self.assertEqual(len(result), 1)
        self.assertLess(result[0]["iou"], .2)
        self.assertGreaterEqual(result[0]["smallerBoxCovered"], .65)

    def test_report_does_not_infer_role_or_apply_candidate_suppression(self):
        self.assertIn("if(!D.tilingAnalysis)return true;", audit.HTML)
        self.assertIn("function fpVisible(item)", audit.HTML)
        self.assertIn("tileOriginFilter", audit.HTML)
        self.assertIn("tileBucketFilter", audit.HTML)
        self.assertIn("Exportar revisão JSON", audit.HTML)
        self.assertNotIn("model.predict(", audit.HTML)


if __name__ == "__main__":
    unittest.main()
