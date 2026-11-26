"""Synthetic-only 7.4.5 crop geometry, fusion and checkpoint-lineage tests."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "experiment-rfdetr-dense-tiles-development-offline.py"
SPEC = importlib.util.spec_from_file_location("vqc_dense_crop_pilot", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
pilot = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pilot)

def box(x, y, w, h):
    return {"x": x, "y": y, "width": w, "height": h}

class FakeValidator:
    @staticmethod
    def clamp_box(x, y, w, h, fw, fh):
        x0, y0 = max(0., min(fw, x)), max(0., min(fh, y))
        x1, y1 = max(0., min(fw, x + w)), max(0., min(fh, y + h))
        if x1-x0 < 2 or y1-y0 < 2:
            return None
        return {"x": round(x0/fw, 6), "y": round(y0/fh, 6),
                "width": round((x1-x0)/fw, 6),
                "height": round((y1-y0)/fh, 6)}

def baseline_candidate(index=0, b=None, score=.4):
    return {
        "detectionId": f"frame-000-det-{index:03d}",
        "className": "PERSON_CANDIDATE",
        "box": b or box(.10,.10,.05,.1), "modelScore": score
    }

def tile_candidate(index=0, b=None, score=.5):
    return {"tileIndex": index, "box": b or box(.51,.51,.05,.1),
            "modelScore": score}

class DenseTilePilotSynthetic(unittest.TestCase):
    def test_exact_full_image_coverage_without_duplicate_edge_tile(self):
        grid = pilot.tile_grid(1920, 1080)
        self.assertEqual(len(grid), 8)
        self.assertEqual(grid[0], (0,0,640,640))
        self.assertIn((1280,440,640,640), grid)
        for iy in (0, 100, 400, 720, 1079):
            for ix in (0, 300, 600, 900, 1500, 1919):
                self.assertTrue(any(x<=ix<x+w and y<=iy<y+h for x,y,w,h in grid))
        self.assertEqual(pilot.tile_grid(640,640),[(0,0,640,640)])
        self.assertEqual(pilot.tile_grid(500,350),[(0,0,500,350)])
        self.assertEqual(len(set(grid)),len(grid))

    def test_tile_geometry_rejects_pathological_input(self):
        for dims in [(0,1080),(1920,0),(5000,1000),(4096,4096)]:
            with self.subTest(dims=dims):
                with self.assertRaisesRegex(ValueError, "FRAME_RESOLUTION|TOO_MANY_TILES"):
                    pilot.tile_grid(*dims)
        with self.assertRaisesRegex(ValueError,"INVALID_TILE_GEOMETRY"):
            pilot.steps(1920,640,720)

    def test_tile_to_frame_mapping_preserves_true_pixel_geometry(self):
        target = pilot.to_global_box(box(.25,.25,.125,.125),
                                     (480,0,640,640),(1920,1080),FakeValidator())
        self.assertEqual(target,box(.333333,.148148,.041667,.074074))

    def test_internal_seams_drop_partial_crops_but_not_true_image_edge(self):
        validator=FakeValidator()
        # The left x=480 crop begins inside the full image; a bounding box
        # touching its artificial left edge is likely truncated.
        self.assertIsNone(pilot.to_global_box(box(0,.4,.1,.2),(480,0,640,640),
                                                (1920,1080),validator))
        # Real image left boundary (x=0) may contain a valid person.
        self.assertIsNotNone(pilot.to_global_box(box(0,.4,.1,.2),(0,0,640,640),
                                                   (1920,1080),validator))
        self.assertIsNone(pilot.to_global_box(box(.96,.4,.04,.2),(480,0,640,640),
                                                (1920,1080),validator))

    def test_original_candidates_are_never_removed_or_renumbered(self):
        base=[baseline_candidate(0,box(.1,.1,.1,.1),.39),
              baseline_candidate(1,box(.4,.1,.08,.12),.55)]
        proposals=[tile_candidate(1,box(.11,.11,.1,.1),.99),
                   tile_candidate(2,box(.7,.5,.06,.1),.71)]
        chosen,stats=pilot.fuse(base,proposals,0)
        self.assertEqual(chosen[:2],base)
        self.assertEqual(len(chosen),3)
        self.assertEqual(chosen[2]["detectionId"],"frame-000-tile-000")
        self.assertEqual(stats["suppressedByBaseline"],1)
        self.assertEqual(stats["addedTileCandidates"],1)

    def test_overlapping_tile_detections_are_deduplicated(self):
        base=[baseline_candidate()]
        proposed=[
            tile_candidate(0,box(.5,.5,.08,.08),.9),
            tile_candidate(1,box(.501,.502,.08,.08),.85),
            tile_candidate(3,box(.7,.7,.08,.08),.6)]
        selected,summary=pilot.fuse(base,proposed,0)
        self.assertEqual(summary["addedTileCandidates"],2)
        self.assertEqual(summary["suppressedByOtherTiles"],1)
        self.assertEqual(len({c["detectionId"] for c in selected}),3)

    def test_more_than_80_is_hard_error_without_silent_truncation(self):
        baseline=[baseline_candidate(i,box((i%5)*.18,(i//5)*.15,.05,.05))
                  for i in range(80)]
        with self.assertRaisesRegex(ValueError,"MAX_80_EXCEEDED"):
            pilot.fuse(baseline,[tile_candidate(0,box(.95,.95,.02,.02))],0)

    def test_duplicate_baseline_ids_rejected(self):
        with self.assertRaisesRegex(ValueError,"DUPLICATE_BASELINE"):
            pilot.fuse([baseline_candidate(),baseline_candidate()],[],0)

    def test_preflight_rejects_mixed_weights_and_wrong_baseline(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            manifest_path=root/"manifest.json"
            baseline_path=root/"baseline.json"
            model_path=root/"weights.pth"
            manifest_path.write_text("{}")
            model_path.write_bytes(b"x"*1000)
            manifest={
                "snapId":"DEV-TEST", "analysisRunId":"R-001",
                "evidenceVersion":1, "frameCount":3, "frames":[{}, {}, {}]}
            data={
                "version":"VQC-7.3.2-PLAYER-DETECTIONS-01",
                "source":"EXTERNAL_OFFLINE_DETECTOR",
                "snapId":"DEV-TEST", "analysisRunId":"R-001",
                "evidenceVersion":1, "frames":[],
                "detectorId":"RFDETR_SMALL_NATIVE_PTH_LOCAL",
                "detectorVersion":"rfdetr-1.10.1-pth-"+"a"*40}
            baseline_path.write_text(json.dumps(data))
            class Native:
                @staticmethod
                def preflight(*_args):
                    return {"manifest":manifest,"manifestSha256":"b"*64,
                            "modelSha256":"c"*64,"frameCount":3}
            class Audit:
                @staticmethod
                def validate_detection_document(*_args):
                    return None
            def modules(name,_fn):
                return Audit if name=="vqc_dense_contract_validator" else Native
            with patch.object(pilot,"module",side_effect=modules):
                with self.assertRaisesRegex(ValueError,"EXACT_SAME_LOCAL_CHECKPOINT"):
                    pilot.preflight(manifest_path,baseline_path,model_path,confirmed=True)
                data["detectorVersion"]="rfdetr-1.10.1-pth-"+"c"*40
                data["detectorId"]="ANOTHER_DETECTOR"
                baseline_path.write_text(json.dumps(data))
                with self.assertRaisesRegex(ValueError,"EXACT_SAME_LOCAL_CHECKPOINT"):
                    pilot.preflight(manifest_path,baseline_path,model_path,confirmed=True)

    def test_network_download_and_gold_are_not_part_of_inference_producer(self):
        source=SCRIPT.read_text(encoding="utf-8")
        self.assertIn("block_outbound_network()",source)
        self.assertIn("goldUsedForInference",source)
        self.assertNotIn('parser.add_argument("--gold"',source)
        self.assertNotIn("GOLD_FILENAME",source)
        self.assertIn("trusted-checkpoint-confirmed",source)
        self.assertIn("expected-baseline-sha256",source)

if __name__=="__main__":
    unittest.main()
