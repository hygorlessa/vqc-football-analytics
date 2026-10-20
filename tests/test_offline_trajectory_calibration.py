import copy
import importlib.util
import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]


def load_tool():
    spec = importlib.util.spec_from_file_location(
        "vqc_trajectory_calibration_test",
        ROOT / "scripts" / "annotate-trajectory-calibration-offline.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_benchmark_tool():
    spec = importlib.util.spec_from_file_location(
        "vqc_trajectory_calibration_benchmark_test",
        ROOT / "scripts" / "evaluate-trajectory-calibration-offline.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class TrajectoryCalibrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tool = load_tool()
        cls.benchmark = load_benchmark_tool()

    def setUp(self):
        self.sha = "a" * 64
        self.roster = [f"ATH-{index:02d}" for index in range(1, 23)]
        self.manifest = {
            "frames": [{
                "index": index,
                "file": f"pre_{index:03d}.jpg",
                "sha256": f"{index + 1:064x}",
                "timestampSeconds": 7.4 + index * 0.2,
                "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
            } for index in range(10)]
        }
        self.selected = [3, 6, 9]
        self.expected = {
            "snapId": "snap-d01",
            "evidenceVersion": 1,
            "analysisRunId": "run-d01",
            "sourceVideoSha256": "1" * 64,
            "sourceManifestSha256": "2" * 64,
            "sourceClipAnchorSha256": "3" * 64,
            "sourceInitializationSha256": "4" * 64,
            "sourceTrajectoryGoldSha256": "5" * 64,
            "datasetContext": {
                "datasetId": "dataset-dev",
                "videoId": "video-d01",
                "clipId": "D01",
                "correlationGroupId": "cg-d01",
                "split": "POLICY_DEVELOPMENT",
                "sourceDatasetRegistrySha256": "6" * 64,
            },
        }
        self.document = {
            "version": self.tool.VERSION,
            "datasetSplit": "DEVELOPMENT",
            "purpose": self.tool.PURPOSE,
            "automaticTacticalApproval": False,
            "canUseInTacticalAnalysis": False,
            "provenance": self.tool.PROVENANCE,
            "createdAtUtc": "2026-10-17T22:00:00+00:00",
            **copy.deepcopy(self.expected),
            "reviewerId": "Coach Test",
            "pointSemantics": "TORSO_CENTER",
            "targetFrameIndices": self.selected,
            "rosterIds": self.roster,
            "frames": [self.frame(index) for index in self.selected],
        }

    def record(self, athlete_id):
        return {
            "athleteId": athlete_id,
            "presence": "PRESENT",
            "center": {"x": 0.5, "y": 0.4},
            "visibility": "CLEAR",
            "observationMethod": "MANUAL_OBSERVATION",
            "independentObservation": True,
            "sourceFrameIndex": None,
            "sourceAnnotationId": None,
            "reviewStatus": "HUMAN_CONFIRMED",
        }

    def frame(self, index):
        source = self.manifest["frames"][index]
        return {
            "frameIndex": index,
            "frameSha256": source["sha256"],
            "timestampSeconds": source["timestampSeconds"],
            "timestampSemantics": source["timestampSemantics"],
            "reviewStatus": "COACH_REVIEWED",
            "records": [self.record(athlete_id) for athlete_id in self.roster],
        }

    def validate(self, document, final=True):
        return self.tool.validate_calibration(
            document, final=final, manifest=self.manifest,
            selected_frames=self.selected, roster_ids=self.roster,
            expected=self.expected)

    def test_accepts_complete_independent_calibration(self):
        self.assertIsNone(self.validate(self.document))
        self.assertEqual(sum(len(frame["records"]) for frame in self.document["frames"]), 66)

    def test_draft_allows_partial_but_final_does_not(self):
        draft = copy.deepcopy(self.document)
        draft["version"] = self.tool.DRAFT_VERSION
        draft["reviewerId"] = ""
        draft["frames"][0]["reviewStatus"] = "PENDING_REVIEW"
        draft["frames"][0]["records"] = draft["frames"][0]["records"][:1]
        draft["frames"][0]["records"][0]["reviewStatus"] = "DRAFT"
        self.assertIsNone(self.validate(draft, final=False))
        draft["version"] = self.tool.VERSION
        draft["reviewerId"] = "Coach Test"
        with self.assertRaisesRegex(ValueError, "22 confirmed"):
            self.validate(draft, final=True)

    def test_rejects_repeated_or_source_derived_point(self):
        document = copy.deepcopy(self.document)
        record = document["frames"][0]["records"][0]
        record["observationMethod"] = "MANUAL_CONFIRMED_PREVIOUS_CENTER"
        record["independentObservation"] = False
        record["sourceFrameIndex"] = 2
        with self.assertRaisesRegex(ValueError, "independent human decision"):
            self.validate(document)

    def test_rejects_unobservable_coordinates_and_holdout(self):
        document = copy.deepcopy(self.document)
        document["frames"][0]["records"][0]["presence"] = "OCCLUDED"
        document["frames"][0]["records"][0]["observationMethod"] = "MANUAL_VISIBILITY_STATE"
        with self.assertRaisesRegex(ValueError, "cannot contain coordinates"):
            self.validate(document)
        document = copy.deepcopy(self.document)
        document["datasetSplit"] = "HOLDOUT"
        with self.assertRaisesRegex(ValueError, "HOLDOUT"):
            self.validate(document)

    def test_rejects_lineage_or_extra_prediction_field(self):
        document = copy.deepcopy(self.document)
        document["sourceTrajectoryGoldSha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "lineage mismatch"):
            self.validate(document)
        document = copy.deepcopy(self.document)
        document["prediction"] = {"x": 0.5, "y": 0.5}
        with self.assertRaisesRegex(ValueError, "Malformed calibration document"):
            self.validate(document)

    def test_frame_parser_and_ui_have_no_copy_or_model_controls(self):
        self.assertEqual(self.tool.parse_frame_indices("3,6,9"), [3, 6, 9])
        for forbidden in ("RepeatPrevious", "ConfirmAllRepeated", "HOG", "TrackerMIL", "YOLOX"):
            self.assertNotIn(forbidden.upper(), self.tool.HTML.upper())
        self.assertIn("66", self.tool.HTML)
        for zoom_control in ("zoomFit", "zoom100", "zoom150", "zoom200", "zoomIn", "zoomOut"):
            self.assertIn(zoom_control, self.tool.HTML)
        self.assertIn("canvas-wrap.manual-zoom", self.tool.HTML)
        self.assertIn("function viewportFocus()", self.tool.HTML)

    def test_benchmark_scopes_accuracy_to_independent_calibration_frames(self):
        trajectory = {
            "frames": [{
                "frameIndex": frame_index,
                "records": [{
                    "athleteId": athlete_id,
                    "presence": "PRESENT",
                    "annotationType": "CENTER_POINT",
                    "pointSemantics": "TORSO_CENTER",
                    "center": {"x": 0.1, "y": 0.2},
                    "box": None,
                    "visibility": "CLEAR",
                    "observationMethod": "MANUAL_CONFIRMED_PREVIOUS_CENTER",
                    "independentObservation": False,
                    "sourceFrameIndex": max(frame_index - 1, 0),
                    "sourceAnnotationId": None,
                    "reviewStatus": "HUMAN_CONFIRMED",
                } for athlete_id in self.roster],
            } for frame_index in range(10)],
        }
        original = copy.deepcopy(trajectory)

        scoped = self.benchmark.build_scoped_reference(trajectory, self.document)

        self.assertEqual(trajectory, original)
        for frame in scoped["frames"]:
            if frame["frameIndex"] == 0:
                self.assertEqual(frame, original["frames"][0])
            elif frame["frameIndex"] in self.selected:
                self.assertTrue(all(
                    record["center"] == {"x": 0.5, "y": 0.4}
                    and record["independentObservation"] is True
                    and record["observationMethod"] == "MANUAL_OBSERVATION"
                    for record in frame["records"]))
            else:
                self.assertTrue(all(
                    record["presence"] == "UNCERTAIN"
                    and record["center"] is None
                    and record["annotationType"] == "UNOBSERVED"
                    for record in frame["records"]))


if __name__ == "__main__":
    unittest.main()
