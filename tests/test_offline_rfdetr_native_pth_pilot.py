"""Synthetic-only tests for the native RF-DETR Small checkpoint adapter."""
import importlib.util
from pathlib import Path
import tempfile
import types
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "experiment-rfdetr-native-pth-development-offline.py"
SPEC = importlib.util.spec_from_file_location("vqc_native_rfdetr", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
pilot = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(pilot)


class FakeValidator:
    @staticmethod
    def clamp_box(x, y, width, height, image_width, image_height):
        return {
            "x": round(x / image_width, 6),
            "y": round(y / image_height, 6),
            "width": round(width / image_width, 6),
            "height": round(height / image_height, 6)
        }


class TestNativeRFDETR(unittest.TestCase):
    @staticmethod
    def result(ids=None, scores=None, labels=None):
        ids = [1, 3] if ids is None else ids
        scores = [0.8, 0.7] if scores is None else scores
        return types.SimpleNamespace(
            xyxy=[[100.0, 100.0, 200.0, 200.0] for _ in ids],
            class_id=ids,
            confidence=scores,
            data={} if labels is None else {"class_name": labels}
        )

    def test_coco_person_only_and_normalized_box(self):
        result = pilot.candidates_from_result(
            self.result(), 1000, 1000, {1: "person", 3: "car"}, FakeValidator(), 9)
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["detectionId"], "frame-009-det-000")
        self.assertEqual(result[0]["className"], "PERSON_CANDIDATE")
        self.assertEqual(result[0]["box"]["x"], 0.1)
        self.assertEqual(result[0]["modelScore"], 0.8)

    def test_class_name_conflict_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "CLASS_NAME_CONFLICT"):
            pilot.candidates_from_result(
                self.result(labels=["car", "car"]), 1000, 1000,
                {1: "person", 3: "car"}, FakeValidator())

    def test_unknown_class_id_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "UNKNOWN_COCO_CLASS"):
            pilot.candidates_from_result(self.result([13], [0.4]), 1000, 1000,
                                         {1: "person"}, FakeValidator())

    def test_nonfinite_confidence_fails_closed(self):
        with self.assertRaisesRegex(ValueError, "INVALID_CONFIDENCE"):
            pilot.candidates_from_result(self.result(scores=[float("nan"), 0.7]),
                                         1000, 1000,
                                         {1: "person", 3: "car"}, FakeValidator())

    def test_over_80_not_truncated(self):
        with self.assertRaisesRegex(ValueError, "80_PERSON_CANDIDATES"):
            pilot.candidates_from_result(
                self.result(ids=[1] * 81, scores=[0.8] * 81),
                1000, 1000, {1: "person"}, FakeValidator())

    def test_package_class_mapping_is_not_assumed(self):
        def importer(name):
            if name == "rfdetr.util.coco_classes":
                return types.SimpleNamespace(COCO_CLASSES={1: "person", 2: "bicycle"})
            raise ImportError(name)
        with patch.object(pilot.importlib, "import_module", side_effect=importer):
            self.assertEqual(pilot.get_class_names()[1], "person")

    def test_holdout_path_refused(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaisesRegex(ValueError, "HOLDOUT_REFUSED"):
                pilot.private_path(Path(temp) / "HOLDOUT" / "frame.pth", exists=False)

    def test_explicit_development_flag_required(self):
        with self.assertRaisesRegex(ValueError, "DEVELOPMENT_CONFIRMATION_REQUIRED"):
            pilot.preflight(Path("manifest.json"), Path("weights.pth"), False)


if __name__ == "__main__":
    unittest.main()
