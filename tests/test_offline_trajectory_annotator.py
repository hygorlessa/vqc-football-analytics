#!/usr/bin/env python3
"""Security and contract tests for the VQC 7.3.4 trajectory annotator."""

import copy
import contextlib
import hashlib
import io
import json
import pathlib
import tempfile
import unittest
from importlib.util import module_from_spec, spec_from_file_location

HERE = pathlib.Path(__file__).resolve().parent
SCRIPTS = HERE.parent / "scripts"


def load_tool():
    spec = spec_from_file_location("vqc_trajectory_annotator", SCRIPTS / "annotate-trajectories-offline.py")
    tool = module_from_spec(spec)
    spec.loader.exec_module(tool)
    return tool


def ids():
    return [f"ATH-{index:02d}" for index in range(1, 23)]


def sample_manifest(frame_count=3):
    frames = []
    for index in range(frame_count):
        frames.append({
            "index": index,
            "file": f"pre_{index:03d}.jpg",
            "sha256": str(index + 1) * 64,
            "timestampSeconds": 2.39 + index * 0.2,
            "offsetFromSnapSeconds": -2 + index * 0.2,
            "phase": "PRE-SNAP",
            "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
        })
    return {
        "version": "VQC-7.3.2-DENSE-PRESNAP-01",
        "purpose": "OFFLINE_REVIEW_ONLY",
        "snapId": "snap-synthetic-development",
        "evidenceVersion": 1,
        "analysisRunId": "run-synthetic-development",
        "sourceVideoSha256": "a" * 64,
        "snapMomentSeconds": 4.39,
        "frameCount": frame_count,
        "frames": frames,
    }


def source_boxes():
    return [{
        "annotationId": f"source-{index + 1}",
        "athleteId": athlete_id,
        "identityConfidence": "COACH_CONFIRMED",
        "visibility": "CLEAR",
        "annotationMethod": "MANUAL",
        "box": {"x": 0.01 + index * 0.04, "y": 0.2, "width": 0.02, "height": 0.08},
    } for index, athlete_id in enumerate(ids())]


def source_gold(manifest):
    return {
        "version": "VQC-7.3.3-COACH-GOLD-01",
        "datasetSplit": "DEVELOPMENT",
        "provenance": "HUMAN_COACH_ANNOTATION",
        "snapId": manifest["snapId"],
        "evidenceVersion": manifest["evidenceVersion"],
        "analysisRunId": manifest["analysisRunId"],
        "sourceVideoSha256": manifest["sourceVideoSha256"],
        "reviewerId": "source-reviewer",
        "frames": [{
            "frameIndex": frame["index"],
            "frameSha256": frame["sha256"],
            "timestampSeconds": frame["timestampSeconds"],
            "reviewStatus": "COACH_REVIEWED",
            "cameraState": "UNKNOWN",
            "boxes": source_boxes() if frame["index"] == 0 else [],
        } for frame in manifest["frames"]],
    }


def legacy_trajectory(manifest, source_sha):
    athlete_ids = ids()
    return {
        "version": "VQC-7.3.4-TRAJECTORY-GOLD-01",
        "datasetSplit": "DEVELOPMENT",
        "provenance": "HUMAN_COACH_TRAJECTORY_ANNOTATION",
        "snapId": manifest["snapId"],
        "evidenceVersion": manifest["evidenceVersion"],
        "analysisRunId": manifest["analysisRunId"],
        "sourceVideoSha256": manifest["sourceVideoSha256"],
        "sourceGoldDetectionSha256": source_sha,
        "reviewerId": "legacy-reviewer",
        "frameCount": manifest["frameCount"],
        "roster": [{"athleteId": athlete_id, "side": "OFFENSE"}
                   for athlete_id in athlete_ids],
        "frames": [{
            "frameIndex": frame["index"],
            "frameSha256": frame["sha256"],
            "timestampSeconds": frame["timestampSeconds"],
            "cameraState": "STATIC",
            "reviewStatus": "COACH_REVIEWED",
            "records": [{
                "athleteId": athlete_id,
                "presence": "PRESENT",
                "annotationType": "POINT",
                "center": {"x": 0.02 + index * 0.04,
                           "y": 0.3 + frame["index"] * 0.01},
                "box": None,
                "visibility": "CLEAR",
                "observationMethod": "ANCHORED_FRAME_0" if frame["index"] == 0
                else "MANUAL_OBSERVATION",
            } for index, athlete_id in enumerate(athlete_ids)],
        } for frame in manifest["frames"]],
    }


def roster_and_anchors():
    roster = []
    anchors = []
    for index, athlete_id in enumerate(ids()):
        roster.append({"athleteId": athlete_id, "sourceFrameIndex": 0,
                       "sourceAnnotationId": f"source-{index + 1}"})
        anchors.append({
            "athleteId": athlete_id,
            "presence": "PRESENT",
            "annotationType": "BOUNDING_BOX",
            "pointSemantics": None,
            "center": None,
            "box": {"x": 0.01 + index * 0.04, "y": 0.2, "width": 0.02, "height": 0.08},
            "visibility": "CLEAR",
            "observationMethod": "ANCHORED_FRAME_0",
            "independentObservation": False,
            "sourceFrameIndex": 0,
            "sourceAnnotationId": f"source-{index + 1}",
            "reviewStatus": "HUMAN_CONFIRMED",
        })
    return roster, anchors


def later_record(index, presence="PRESENT", annotation_type="CENTER_POINT"):
    athlete_id = ids()[index]
    base = {
        "athleteId": athlete_id,
        "independentObservation": True,
        "sourceFrameIndex": None,
        "sourceAnnotationId": None,
        "reviewStatus": "HUMAN_CONFIRMED",
    }
    if presence != "PRESENT":
        return {**base, "presence": presence, "annotationType": "UNOBSERVED",
                "pointSemantics": None, "center": None, "box": None, "visibility": None,
                "observationMethod": "MANUAL_VISIBILITY_STATE"}
    if annotation_type == "BOUNDING_BOX":
        return {**base, "presence": "PRESENT", "annotationType": "BOUNDING_BOX",
                "pointSemantics": None, "center": None,
                "box": {"x": 0.01 + index * 0.04, "y": 0.21, "width": 0.02, "height": 0.08},
                "visibility": "CLEAR", "observationMethod": "MANUAL_OBSERVATION"}
    return {**base, "presence": "PRESENT", "annotationType": "CENTER_POINT",
            "pointSemantics": "TORSO_CENTER", "center": {"x": 0.02 + index * 0.04, "y": 0.4},
            "box": None, "visibility": "PARTIAL", "observationMethod": "MANUAL_OBSERVATION"}


def final_document(tool, manifest, roster, anchors, source_sha="c" * 64, manifest_sha="b" * 64):
    frames = []
    for frame in manifest["frames"]:
        if frame["index"] == 0:
            records = copy.deepcopy(anchors)
        else:
            records = [later_record(index, "OCCLUDED" if index == 1 and frame["index"] == 1 else "PRESENT",
                                    "BOUNDING_BOX" if index % 2 else "CENTER_POINT")
                       for index in range(22)]
        frames.append({
            "frameIndex": frame["index"], "frameSha256": frame["sha256"],
            "timestampSeconds": frame["timestampSeconds"],
            "timestampSemantics": frame["timestampSemantics"], "cameraState": "UNKNOWN",
            "reviewStatus": "COACH_REVIEWED", "records": records,
        })
    return {
        "version": tool.FINAL_VERSION, "datasetSplit": "DEVELOPMENT", "purpose": tool.PURPOSE,
        "automaticTacticalApproval": False, "provenance": tool.PROVENANCE,
        "snapId": manifest["snapId"], "evidenceVersion": manifest["evidenceVersion"],
        "analysisRunId": manifest["analysisRunId"], "sourceVideoSha256": manifest["sourceVideoSha256"],
        "sourceManifestSha256": manifest_sha, "sourceCoachGoldSha256": source_sha,
        "reviewerId": "trajectory-reviewer", "frameCount": manifest["frameCount"],
        "roster": copy.deepcopy(roster), "frames": frames,
    }


class TrajectoryAnnotatorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tool = load_tool()

    def setUp(self):
        self.manifest = sample_manifest()
        self.roster, self.anchors = roster_and_anchors()
        self.source_sha = "c" * 64
        self.manifest_sha = "b" * 64
        self.document = final_document(self.tool, self.manifest, self.roster, self.anchors,
                                       self.source_sha, self.manifest_sha)

    def validate_final(self, document=None):
        return self.tool.validate_trajectory_gold(
            document or self.document, self.manifest, self.source_sha, self.manifest_sha,
            self.roster, self.anchors)

    def test_valid_complete_gold_passes(self):
        self.assertIsNone(self.validate_final())

    def test_imports_exactly_22_ids_without_side_or_role_and_preserves_source_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory) / "gold.json"
            path.write_text(json.dumps(source_gold(self.manifest)), encoding="utf-8")
            before = hashlib.sha256(path.read_bytes()).hexdigest()
            _, source_sha, roster, anchors = self.tool.read_source_gold(path, self.manifest)
            after = hashlib.sha256(path.read_bytes()).hexdigest()
        self.assertEqual(before, after)
        self.assertEqual(source_sha, before)
        self.assertEqual(len(roster), 22)
        self.assertEqual(set(roster[0]), {"athleteId", "sourceFrameIndex", "sourceAnnotationId"})
        self.assertFalse(anchors[0]["independentObservation"])
        self.assertIsNone(anchors[0]["center"])

    def test_rejects_holdout_and_inferred_roster_fields(self):
        self.document["datasetSplit"] = "HOLDOUT"
        with self.assertRaisesRegex(ValueError, "attempted HOLDOUT"):
            self.validate_final()
        self.document = final_document(self.tool, self.manifest, self.roster, self.anchors,
                                       self.source_sha, self.manifest_sha)
        self.document["roster"][0]["side"] = "OFFENSE"
        with self.assertRaisesRegex(ValueError, "exactly preserve"):
            self.validate_final()

    def test_rejects_center_box_mixing_and_nonobservable_coordinates(self):
        point = self.document["frames"][1]["records"][0]
        point["box"] = {"x": 0.1, "y": 0.1, "width": 0.1, "height": 0.1}
        with self.assertRaisesRegex(ValueError, "CENTER_POINT"):
            self.validate_final()
        self.document = final_document(self.tool, self.manifest, self.roster, self.anchors,
                                       self.source_sha, self.manifest_sha)
        occluded = self.document["frames"][1]["records"][1]
        occluded["center"] = {"x": 0.5, "y": 0.5}
        with self.assertRaisesRegex(ValueError, "cannot have spatial coordinates"):
            self.validate_final()

    def test_rejects_unconfirmed_athlete_and_incomplete_final_export(self):
        self.document["frames"][2]["records"][0]["reviewStatus"] = "DRAFT"
        with self.assertRaisesRegex(ValueError, "explicit human confirmation"):
            self.validate_final()
        self.document = final_document(self.tool, self.manifest, self.roster, self.anchors,
                                       self.source_sha, self.manifest_sha)
        self.document["frames"][2]["records"].pop()
        with self.assertRaisesRegex(ValueError, "incomplete"):
            self.validate_final()

    def test_accepts_only_confirmed_previous_frame_torso_center_with_explicit_provenance(self):
        repeated = self.document["frames"][2]["records"][0]
        repeated["observationMethod"] = "MANUAL_CONFIRMED_PREVIOUS_CENTER"
        repeated["independentObservation"] = False
        repeated["sourceFrameIndex"] = 1
        repeated["sourceAnnotationId"] = None
        self.assertIsNone(self.validate_final())

        repeated["sourceFrameIndex"] = 0
        with self.assertRaisesRegex(ValueError, "previous-frame provenance"):
            self.validate_final()

    def test_independent_review_mode_rejects_every_repeated_later_position(self):
        self.assertIsNone(self.tool.validate_independent_later_points(self.document))
        repeated = self.document["frames"][2]["records"][0]
        repeated["observationMethod"] = "MANUAL_CONFIRMED_PREVIOUS_CENTER"
        repeated["independentObservation"] = False
        repeated["sourceFrameIndex"] = 1
        repeated["sourceAnnotationId"] = None
        with self.assertRaisesRegex(ValueError, "Independent review forbids"):
            self.tool.validate_independent_later_points(self.document)

        args = self.tool.parse_args([
            "--manifest", "manifest.json", "--source-anchor", "anchor.json",
            "--dataset-registry", "registry.json", "--access-ledger", "ledger.json",
            "--actor", "human-reviewer", "--clip-id", "D01",
            "--out", "trajectory-new.json", "--require-independent-later-points",
        ])
        self.assertTrue(args.require_independent_later_points)

    def test_rejects_modified_frame_zero_anchor(self):
        self.document["frames"][0]["records"][0]["box"]["x"] += 0.01
        with self.assertRaisesRegex(ValueError, "anchor provenance or geometry changed"):
            self.validate_final()

    def test_partial_draft_saves_atomically_and_validates_lineage_on_resume(self):
        draft = copy.deepcopy(self.document)
        draft["version"] = self.tool.DRAFT_VERSION
        draft["reviewerId"] = ""
        draft["frames"][1]["reviewStatus"] = "PENDING_REVIEW"
        draft["frames"][1]["records"] = draft["frames"][1]["records"][:2]
        draft["frames"][1]["records"][0]["reviewStatus"] = "DRAFT"
        draft["frames"][2]["reviewStatus"] = "PENDING_REVIEW"
        draft["frames"][2]["records"] = []
        self.assertIsNone(self.tool.validate_trajectory_draft(
            draft, self.manifest, self.source_sha, self.manifest_sha, self.roster, self.anchors))
        with tempfile.TemporaryDirectory() as directory:
            draft_path = pathlib.Path(directory) / "trajectory.draft.json"
            self.tool.atomic_write_json(draft_path, draft)
            saved = json.loads(draft_path.read_text(encoding="utf-8"))
            self.assertEqual(saved["sourceCoachGoldSha256"], self.source_sha)
        draft["sourceManifestSha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "Manifest SHA-256 mismatch"):
            self.tool.validate_trajectory_draft(
                draft, self.manifest, self.source_sha, self.manifest_sha, self.roster, self.anchors)

    def test_rejects_legacy_fields_in_final_output(self):
        self.document["sourceGoldDetectionSha256"] = self.source_sha
        with self.assertRaisesRegex(ValueError, "Malformed Trajectory GOLD structure"):
            self.validate_final()

    def test_recovers_198_coordinates_only_as_pending_candidates(self):
        manifest = sample_manifest(10)
        roster, anchors = roster_and_anchors()
        source_sha = "c" * 64
        manifest_sha = "b" * 64
        legacy = legacy_trajectory(manifest, source_sha)
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            legacy_path = root / "trajectory-legacy.json"
            draft_path = root / "trajectory-recovered.draft.json"
            legacy_path.write_text(json.dumps(legacy, indent=2), encoding="utf-8")
            legacy_sha = hashlib.sha256(legacy_path.read_bytes()).hexdigest()
            before = legacy_path.read_bytes()

            recovered = self.tool.read_legacy_recovery(
                legacy_path, legacy_sha, manifest, manifest_sha, source_sha, roster)
            self.assertEqual(recovered["candidateCount"], 198)
            self.assertEqual(recovered["coordinateCandidateCount"], 198)
            self.assertEqual(recovered["candidates"][0]["center"],
                             legacy["frames"][1]["records"][0]["center"])
            self.assertTrue(all(item["recoveryStatus"] == "PENDING_HUMAN_REVIEW"
                                for item in recovered["candidates"]))

            metadata, metadata_path = self.tool.prepare_legacy_recovery(
                legacy_path, legacy_sha, draft_path, manifest, manifest_sha,
                source_sha, roster, anchors)
            draft = json.loads(draft_path.read_text(encoding="utf-8"))
            self.assertEqual(metadata["sourceLegacyTrajectorySha256"], legacy_sha)
            self.assertTrue(metadata_path.exists())
            self.assertEqual(len(draft["frames"][0]["records"]), 22)
            self.assertTrue(all(record["annotationType"] == "BOUNDING_BOX"
                                for record in draft["frames"][0]["records"]))
            self.assertTrue(all(record["reviewStatus"] == "DRAFT"
                                for record in draft["frames"][0]["records"]))
            self.assertTrue(all(frame["records"] == [] for frame in draft["frames"][1:]))
            self.assertTrue(all(frame["reviewStatus"] == "PENDING_REVIEW"
                                for frame in draft["frames"]))
            self.assertIsNone(self.tool.validate_trajectory_draft(
                draft, manifest, source_sha, manifest_sha, roster, anchors))
            self.assertEqual(legacy_path.read_bytes(), before)

    def test_recovery_rejects_auto_confirmation_and_hash_mismatch(self):
        manifest = sample_manifest(10)
        roster, _ = roster_and_anchors()
        source_sha = "c" * 64
        manifest_sha = "b" * 64
        legacy = legacy_trajectory(manifest, source_sha)
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory) / "legacy.json"
            path.write_text(json.dumps(legacy), encoding="utf-8")
            actual_sha = hashlib.sha256(path.read_bytes()).hexdigest()
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch"):
                self.tool.read_legacy_recovery(
                    path, "0" * 64, manifest, manifest_sha, source_sha, roster)

            legacy["frames"][1]["records"][0]["reviewStatus"] = "HUMAN_CONFIRMED"
            path.write_text(json.dumps(legacy), encoding="utf-8")
            altered_sha = hashlib.sha256(path.read_bytes()).hexdigest()
            with self.assertRaisesRegex(ValueError, "Malformed legacy athlete record"):
                self.tool.read_legacy_recovery(
                    path, altered_sha, manifest, manifest_sha, source_sha, roster)

    def test_cli_rejects_detection_gold_and_documents_source_gold(self):
        help_text = self.tool.build_parser().format_help()
        self.assertIn("--source-gold", help_text)
        self.assertIn("--recover-legacy", help_text)
        self.assertNotIn("--detection-gold", help_text)
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                self.tool.parse_args([
                    "--manifest", "manifest.json", "--detection-gold", "gold.json",
                    "--out", "trajectory.json",
                ])

    def test_ui_defaults_ghosting_off_and_contains_no_model_overlays(self):
        self.assertIn('id="chkGhost"', self.tool.HTML)
        self.assertNotIn('id="chkGhost" checked', self.tool.HTML)
        for forbidden in ("HOG", "TrackerMIL", "YOLOX"):
            self.assertNotIn(forbidden.upper(), self.tool.HTML.upper())


if __name__ == "__main__":
    unittest.main()
