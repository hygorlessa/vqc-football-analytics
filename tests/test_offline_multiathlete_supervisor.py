#!/usr/bin/env python3
"""Synthetic and adversarial tests for VQC 7.3.4-C supervision."""

from __future__ import annotations

import copy
import contextlib
import hashlib
import importlib.util
import io
import json
import pathlib
import tempfile
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"


def load(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def load_test_fixture():
    path = pathlib.Path(__file__).with_name("test_offline_trajectory_tracking_benchmark.py")
    spec = importlib.util.spec_from_file_location("vqc_tracking_fixture_for_supervisor", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


annotator = load("vqc_initial_points_annotator_test", "annotate-tracking-initial-points-offline.py")
prepare = load("vqc_prepare_semantic_tracking_test", "prepare-trajectory-tracking-initialization.py")
runner = load("vqc_runner_semantic_tracking_test", "run-trajectory-trackers-offline.py")
supervisor = load("vqc_multiathlete_supervisor_test", "supervise-multiathlete-tracking-offline.py")
evaluator = load("vqc_semantic_evaluator_test", "evaluate-trajectory-tracking-offline.py")
fixture_module = load_test_fixture()


def sha(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def semantic_fixture(root: pathlib.Path):
    manifest_path, source_path, _, trajectory_path, trajectory = fixture_module.fixture(root)
    context = annotator.load_context(manifest_path, source_path)
    payload = {
        "reviewerId": "Synthetic Human Reviewer",
        "points": [{
            "athleteId": athlete["athleteId"],
            "point": {
                "x": athlete["box"]["x"] + athlete["box"]["width"] * 0.45,
                "y": athlete["box"]["y"] + athlete["box"]["height"] * 0.4,
            },
            "reviewStatus": "HUMAN_CONFIRMED",
        } for athlete in context["athletes"]],
    }
    annotator_sha = sha((SCRIPTS / "annotate-tracking-initial-points-offline.py").read_bytes())
    sidecar = annotator.build_document(payload, context, annotator_sha, True)
    sidecar_path = root / "initial-points.json"
    sidecar_path.write_text(json.dumps(sidecar), encoding="utf-8")
    initialization = prepare.build_initialization(manifest_path, source_path, sidecar_path)
    initialization_path = root / "semantic-initialization.json"
    initialization_path.write_text(json.dumps(initialization), encoding="utf-8")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    return (manifest_path, source_path, sidecar_path, initialization_path,
            trajectory_path, trajectory, manifest, initialization)


def input_documents(root: pathlib.Path):
    values = semantic_fixture(root)
    manifest_path, _, _, initialization_path, _, _, manifest, initialization = values
    # Fixed-image gives stable, fully populated synthetic documents. The
    # supervisor unit tests replace only states/positions and call the pure
    # decision function; end-to-end validation uses actual MIL and Flow below.
    base = runner.build_predictions(manifest_path, initialization_path, "fixed_image", 1, 77)
    primary, verifier = copy.deepcopy(base), copy.deepcopy(base)
    primary["run"]["algorithm"] = "TRACKER_MIL"
    verifier["run"]["algorithm"] = "OPTICAL_FLOW_ROI"
    return values, primary, verifier


def set_absent(document: dict, athlete_id: str, frame_index: int, state: str):
    track = next(track for track in document["tracks"] if track["athleteId"] == athlete_id)
    point = track["points"][frame_index]
    point.update({"state": state, "position": None, "positionSemantics": None,
                  "box": None, "confidenceDiagnostic": None, "reason": "SYNTHETIC_FAILURE"})


def set_center(document: dict, athlete_id: str, frame_index: int, x: float, y: float):
    track = next(track for track in document["tracks"] if track["athleteId"] == athlete_id)
    point = track["points"][frame_index]
    box = dict(point["box"])
    box["x"] = max(0.0, min(1.0 - box["width"], x - box["width"] * 0.45))
    box["y"] = max(0.0, min(1.0 - box["height"], y - box["height"] * 0.4))
    point.update({"state": "TRACKED", "position": {"x": x, "y": y},
                  "positionSemantics": "TORSO_CENTER_TRACKED", "box": box,
                  "reason": "SYNTHETIC_TRACKED"})


def output_point(result: dict, athlete_id: str, frame_index: int):
    return next(track for track in result["tracks"]
                if track["athleteId"] == athlete_id)["points"][frame_index]


def decision(result: dict, athlete_id: str, frame_index: int):
    return next(value for value in result["supervision"]["decisions"]
                if value["athleteId"] == athlete_id and value["frameIndex"] == frame_index)


class MultiathleteSupervisorTests(unittest.TestCase):
    def supervise(self, root, primary, verifier, values,
                  config=supervisor.SUPERVISOR_CONFIG):
        manifest_path, _, _, initialization_path, _, _, manifest, initialization = values
        arguments = [
            manifest, initialization, sha(initialization_path.read_bytes()),
            primary, "1" * 64, verifier, "2" * 64]
        arguments.append(config)
        return supervisor.supervise(*arguments)

    def test_supervisor_policy_must_be_explicit_at_python_and_cli_boundaries(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            values, primary, verifier = input_documents(root)
            manifest_path, _, _, initialization_path, *_ = values
            primary_path = root / "mil.json"
            verifier_path = root / "flow.json"
            primary_path.write_text(json.dumps(primary), encoding="utf-8")
            verifier_path.write_text(json.dumps(verifier), encoding="utf-8")

            with self.assertRaises(TypeError):
                supervisor.supervise(
                    values[-2], values[-1], sha(initialization_path.read_bytes()),
                    primary, sha(primary_path.read_bytes()),
                    verifier, sha(verifier_path.read_bytes()))
            with self.assertRaisesRegex(ValueError, "Explicit supervisor policy"):
                supervisor.build_supervisor(
                    manifest_path, initialization_path, primary_path, verifier_path)
            with contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit):
                    supervisor.main([
                        "--manifest", str(manifest_path),
                        "--initialization", str(initialization_path),
                        "--primary", str(primary_path),
                        "--verifier", str(verifier_path),
                        "--out", str(root / "supervisor.json"),
                    ])

    def test_sidecar_requires_manual_points_confirmation_and_preserves_sources(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            manifest_path, source_path, sidecar_path, initialization_path, *_ = semantic_fixture(root)
            manifest_hash, source_hash = sha(manifest_path.read_bytes()), sha(source_path.read_bytes())
            sidecar = json.loads(sidecar_path.read_text(encoding="utf-8"))
            initialization = json.loads(initialization_path.read_text(encoding="utf-8"))
            self.assertEqual(len(sidecar["points"]), 22)
            self.assertTrue(all(point["annotationMethod"] == "MANUAL_CLICK" and
                                point["reviewStatus"] == "HUMAN_CONFIRMED"
                                for point in sidecar["points"]))
            self.assertEqual(initialization["version"], runner.SEMANTIC_INITIALIZATION_VERSION)
            self.assertTrue(all(athlete["initialPointSemantics"] == "TORSO_CENTER"
                                for athlete in initialization["athletes"]))
            self.assertEqual(sha(manifest_path.read_bytes()), manifest_hash)
            self.assertEqual(sha(source_path.read_bytes()), source_hash)

            context = annotator.load_context(manifest_path, source_path)
            incomplete = {
                "reviewerId": "Synthetic Human Reviewer",
                "points": [{"athleteId": athlete["athleteId"], "point": None,
                            "reviewStatus": "PENDING"} for athlete in context["athletes"]],
            }
            with self.assertRaisesRegex(ValueError, "22 individually confirmed"):
                annotator.build_document(incomplete, context, "a" * 64, True)
            annotator_sha = sha(
                (SCRIPTS / "annotate-tracking-initial-points-offline.py").read_bytes())
            draft = annotator.build_document(incomplete, context, annotator_sha, False)
            annotator.validate_draft(draft, context, annotator_sha)
            tampered = copy.deepcopy(draft)
            tampered["sourceFrame0Sha256"] = "f" * 64
            with self.assertRaisesRegex(ValueError, "lineage"):
                annotator.validate_draft(tampered, context, annotator_sha)
            self.assertNotIn("HOG", annotator.HTML)
            self.assertNotIn("YOLO", annotator.HTML)
            self.assertNotIn("TrackerMIL", annotator.HTML)

    def test_overlaps_and_crossings_become_uncertain_without_id_swap(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            values, primary, verifier = input_documents(root)
            first, second = primary["tracks"][0], primary["tracks"][1]
            for document in (primary, verifier):
                one = next(track for track in document["tracks"] if track["athleteId"] == first["athleteId"])
                two = next(track for track in document["tracks"] if track["athleteId"] == second["athleteId"])
                one["points"][1]["box"] = dict(two["points"][1]["box"])
                one["points"][1]["position"] = dict(two["points"][1]["position"])
            result = self.supervise(root, primary, verifier, values)
            self.assertEqual(output_point(result, first["athleteId"], 1)["state"], "UNCERTAIN")
            self.assertIn("EXCESSIVE_PRIMARY_BOX_OVERLAP",
                          decision(result, first["athleteId"], 1)["flags"])
            self.assertEqual([track["athleteId"] for track in result["tracks"]],
                             [track["athleteId"] for track in primary["tracks"]])

            values, primary, verifier = input_documents(root)
            # Mutual swap relative to frame 0 triggers a crossing suspicion.
            ids = [primary["tracks"][0]["athleteId"], primary["tracks"][1]["athleteId"]]
            left = primary["tracks"][0]["points"][0]["position"]
            right = primary["tracks"][1]["points"][0]["position"]
            for document in (primary, verifier):
                set_center(document, ids[0], 1, right["x"], right["y"])
                set_center(document, ids[1], 1, left["x"], left["y"])
            result = self.supervise(root, primary, verifier, values)
            self.assertIn("POSSIBLE_IDENTITY_CROSSING", decision(result, ids[0], 1)["flags"])
            self.assertEqual(output_point(result, ids[0], 1)["state"], "UNCERTAIN")

    def test_isolated_auxiliary_failure_drift_joint_loss_and_wrong_agreement(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            set_absent(verifier, athlete, 1, "LOST")
            result = self.supervise(root, primary, verifier, values)
            self.assertEqual(output_point(result, athlete, 1)["state"], "TRACKED")
            self.assertIn("VERIFIER_UNAVAILABLE_PRIMARY_NOT_AUTOMATICALLY_REJECTED",
                          decision(result, athlete, 1)["flags"])

            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            initial = primary["tracks"][0]["points"][0]["position"]
            set_center(primary, athlete, 1, min(0.98, initial["x"] + 0.2), initial["y"])
            result = self.supervise(root, primary, verifier, values)
            self.assertEqual(output_point(result, athlete, 1)["state"], "UNCERTAIN")
            self.assertIn("BACKEND_DISAGREEMENT_ABOVE_EXPERIMENTAL_LIMIT",
                          decision(result, athlete, 1)["flags"])

            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            set_absent(primary, athlete, 1, "LOST")
            set_absent(verifier, athlete, 1, "LOST")
            result = self.supervise(root, primary, verifier, values)
            self.assertEqual(output_point(result, athlete, 1)["state"], "LOST")

            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            initial = primary["tracks"][0]["points"][0]["position"]
            for document in (primary, verifier):
                set_center(document, athlete, 1, min(0.98, initial["x"] + 0.2), initial["y"])
            result = self.supervise(root, primary, verifier, values)
            record = decision(result, athlete, 1)
            self.assertFalse(record["identityCertified"])
            self.assertIn("AGREEMENT_NEVER_CERTIFIES_IDENTITY", record["flags"])
            self.assertEqual(output_point(result, athlete, 1)["state"], "UNCERTAIN")

    def test_camera_compensation_and_recovery_after_occlusion(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            previous = primary["tracks"][0]["points"][0]["position"]
            matrix = primary["camera"]["estimates"][1]["frame0ToFrame"]
            width, height = values[-1]["lineage"]["width"], values[-1]["lineage"]["height"]
            transformed = supervisor.apply(matrix, (previous["x"] * width, previous["y"] * height))
            for document in (primary, verifier):
                set_center(document, athlete, 1, transformed[0] / width, transformed[1] / height)
            result = self.supervise(root, primary, verifier, values)
            self.assertNotIn("PRIMARY_STABILIZED_STEP_ABOVE_EXPERIMENTAL_LIMIT",
                             decision(result, athlete, 1)["flags"])

            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            set_absent(primary, athlete, 1, "OCCLUDED")
            set_absent(verifier, athlete, 1, "OCCLUDED")
            result = self.supervise(root, primary, verifier, values)
            self.assertEqual(output_point(result, athlete, 1)["state"], "OCCLUDED")
            self.assertEqual(output_point(result, athlete, 2)["state"], "UNCERTAIN")
            self.assertIn("RECOVERY_REQUIRES_HUMAN_REVIEW",
                          decision(result, athlete, 2)["flags"])

    def test_v2_detects_common_mode_initial_anchor_ambiguity_without_gold(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            other = primary["tracks"][1]["athleteId"]
            other_initial = primary["tracks"][1]["points"][0]["position"]
            for document in (primary, verifier):
                set_absent(document, other, 1, "OCCLUDED")
                set_center(document, athlete, 1, other_initial["x"], other_initial["y"])
            result = self.supervise(
                root, primary, verifier, values, supervisor.RISK_POLICY_CONFIG)
            record = decision(result, athlete, 1)
            self.assertEqual(record["outputState"], "UNCERTAIN")
            self.assertEqual(record["policyDecision"], "WITHHOLD_PRIMARY")
            self.assertIn("COMMON_MODE_INITIAL_ANCHOR_AMBIGUITY",
                          record["triggeredGuardrails"])
            self.assertTrue(record["riskVector"]["commonModeAnchorAmbiguity"])
            self.assertEqual(record["riskVector"]["sharedNearestOtherAnchorId"], other)
            self.assertNotIn("normalizedCenterError", record["riskVector"])

    def test_v2_honors_verifier_unavailable_policy_and_explicit_recovery_state(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            set_absent(verifier, athlete, 1, "LOST")
            result = self.supervise(
                root, primary, verifier, values, supervisor.RISK_POLICY_CONFIG)
            record = decision(result, athlete, 1)
            self.assertEqual(record["outputState"], "UNCERTAIN")
            self.assertIn("VERIFIER_UNAVAILABLE", record["triggeredGuardrails"])
            self.assertIn("VERIFIER_UNAVAILABLE_REJECTED_BY_FROZEN_POLICY",
                          record["flags"])

            values, primary, verifier = input_documents(root)
            athlete = primary["tracks"][0]["athleteId"]
            values[-2]["frameCount"] = 4
            for document in (primary, verifier):
                extra_camera = copy.deepcopy(document["camera"]["estimates"][-1])
                extra_camera.update({"frameIndex": 3, "frameSha256": "4" * 64})
                document["camera"]["estimates"].append(extra_camera)
                for track in document["tracks"]:
                    extra_point = copy.deepcopy(track["points"][-1])
                    extra_point.update({
                        "frameIndex": 3,
                        "frameSha256": "4" * 64,
                        "timestampSeconds": extra_point["timestampSeconds"] + 0.2,
                    })
                    track["points"].append(extra_point)
            set_absent(primary, athlete, 1, "OCCLUDED")
            set_absent(verifier, athlete, 1, "OCCLUDED")
            result = self.supervise(
                root, primary, verifier, values, supervisor.RISK_POLICY_CONFIG)
            first_candidate = decision(result, athlete, 2)
            still_pending = decision(result, athlete, 3)
            self.assertEqual(
                first_candidate["riskVector"]["recoveryReviewStatus"],
                "PENDING_HUMAN_REVIEW")
            self.assertIn("RECOVERY_CANDIDATE_REQUIRES_HUMAN_REVIEW",
                          first_candidate["flags"])
            self.assertEqual(
                still_pending["riskVector"]["recoveryReviewStatus"],
                "PENDING_HUMAN_REVIEW")
            self.assertIn("RECOVERY_REVIEW_STILL_PENDING", still_pending["flags"])
            self.assertEqual(still_pending["outputState"], "UNCERTAIN")

    def test_end_to_end_supervisor_and_evaluator_remain_blind(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            values = semantic_fixture(root)
            manifest_path, _, _, initialization_path, trajectory_path, trajectory, manifest, _ = values
            primary = runner.build_predictions(manifest_path, initialization_path, "mil", 1, 19)
            verifier = runner.build_predictions(
                manifest_path, initialization_path, "optical_flow_roi", 1, 19)
            primary_path, verifier_path = root / "mil.json", root / "flow.json"
            primary_path.write_text(json.dumps(primary), encoding="utf-8")
            verifier_path.write_text(json.dumps(verifier), encoding="utf-8")
            for frame in manifest["frames"]:
                (manifest_path.parent / frame["file"]).unlink()
            result = supervisor.build_supervisor(
                manifest_path, initialization_path, primary_path, verifier_path,
                policy_version=supervisor.RISK_CONFIG_VERSION)
            self.assertEqual(result["run"]["implementationVersion"],
                             supervisor.RISK_POLICY_VERSION)
            self.assertEqual(result["run"]["configuration"],
                             supervisor.RISK_POLICY_CONFIG)
            initialization_sha = sha(initialization_path.read_bytes())
            evaluator.validate_prediction(
                result, manifest, sha(manifest_path.read_bytes()), trajectory, initialization_sha)
            contaminated = copy.deepcopy(result)
            contaminated["supervision"]["decisions"][1]["riskVector"][
                "normalizedCenterError"] = 0.1
            with self.assertRaisesRegex(ValueError, "risk vector|decision contract"):
                evaluator.validate_prediction(
                    contaminated, manifest, sha(manifest_path.read_bytes()), trajectory,
                    initialization_sha)
            legacy = supervisor.supervise(
                manifest, values[-1], initialization_sha,
                primary, sha(primary_path.read_bytes()),
                verifier, sha(verifier_path.read_bytes()),
                supervisor.SUPERVISOR_CONFIG)
            evaluator.validate_prediction(
                legacy, manifest, sha(manifest_path.read_bytes()), trajectory,
                initialization_sha)
            documents = [primary, verifier, result]
            metadata = [{
                "fileName": f"input-{index}.json", "sha256": str(index + 1) * 64,
                "algorithm": document["run"]["algorithm"],
                "repetition": document["run"]["repetition"], "runId": document["run"]["runId"],
            } for index, document in enumerate(documents)]
            report = evaluator.evaluate(
                manifest, trajectory, documents, metadata, sha(trajectory_path.read_bytes()),
                sha(manifest_path.read_bytes()), values[-1], initialization_sha)
            self.assertEqual(report["version"], evaluator.SEMANTIC_REPORT_VERSION)
            self.assertEqual(report["initializationPointSemantics"],
                             "HUMAN_TORSO_CENTER_22_OF_22")
            self.assertIsNotNone(report["supervisorSummary"])
            source = (SCRIPTS / "supervise-multiathlete-tracking-offline.py").read_text(
                encoding="utf-8")
            self.assertNotIn("--trajectory-gold", source)
            self.assertNotIn("HOLDOUT", source)
            self.assertNotIn("SNAP_MOTION", source)


if __name__ == "__main__":
    unittest.main()
