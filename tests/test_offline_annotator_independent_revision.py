#!/usr/bin/env python3
"""No-private-media contract tests for seeded manual temporal GOLD review."""
import copy
import importlib.util
from pathlib import Path
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "annotate-players-offline.py"
SPEC = importlib.util.spec_from_file_location("vqc_offline_annotator", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
annotator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(annotator)


class IndependentTemporalRevisionTests(unittest.TestCase):
    def setUp(self):
        self.manual = {
            "annotationId": "m1", "athleteId": "WR1",
            "identityConfidence": "COACH_CONFIRMED", "visibility": "CLEAR",
            "annotationMethod": "MANUAL",
            "box": {"x": 0.1, "y": 0.2, "width": 0.1, "height": 0.2},
        }
        self.copied = {
            "annotationId": "copy-2", "athleteId": "WR1",
            "identityConfidence": "COACH_CONFIRMED", "visibility": "CLEAR",
            "annotationMethod": "COPIED_VERIFIED", "copiedFromFrameIndex": 0,
            "box": {"x": 0.1, "y": 0.2, "width": 0.1, "height": 0.2},
        }
        self.seed = {"frames": [
            {"frameIndex": 0, "boxes": [copy.deepcopy(self.manual)]},
            {"frameIndex": 1, "boxes": [copy.deepcopy(self.copied)]},
        ]}

    def test_rejects_unredrawn_copy(self):
        with self.assertRaisesRegex(ValueError, "every box MANUAL"):
            annotator.validate_independent_revision(copy.deepcopy(self.seed), self.seed)

    def test_independent_redraw_passes_only_with_old_manual_unchanged(self):
        replacement = copy.deepcopy(self.manual)
        replacement["annotationId"] = "new-manual-1"
        replacement["box"]["x"] = 0.12
        output = {"frames": [
            {"frameIndex": 0, "boxes": [copy.deepcopy(self.manual)]},
            {"frameIndex": 1, "boxes": [replacement]},
        ]}
        annotator.validate_independent_revision(output, self.seed)

    def test_fails_if_original_manual_frame_changes(self):
        output = {"frames": [
            {"frameIndex": 0, "boxes": [copy.deepcopy(self.manual)]},
            {"frameIndex": 1, "boxes": [copy.deepcopy(self.manual)]},
        ]}
        output["frames"][0]["boxes"][0]["box"]["x"] = 0.13
        with self.assertRaisesRegex(ValueError, "seed frame changed"):
            annotator.validate_independent_revision(output, self.seed)

    def test_fails_if_original_manual_frame_removed(self):
        output = {"frames": [
            {"frameIndex": 0, "boxes": []},
            {"frameIndex": 1, "boxes": [copy.deepcopy(self.manual)]},
        ]}
        with self.assertRaisesRegex(ValueError, "seed frame changed"):
            annotator.validate_independent_revision(output, self.seed)


if __name__ == "__main__":
    unittest.main()
