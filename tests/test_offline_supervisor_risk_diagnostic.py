#!/usr/bin/env python3
"""Synthetic-JSON tests for the offline supervisor risk diagnostic."""

from __future__ import annotations

import contextlib
import copy
import hashlib
import importlib.util
import io
import json
import pathlib
import tempfile
import unittest
import uuid


ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "diagnose-multiclip-supervisor-risk-offline.py"


def load_diagnostic():
    spec = importlib.util.spec_from_file_location(
        "vqc_supervisor_risk_diagnostic_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


diagnostic = load_diagnostic()


def encode(document: dict) -> bytes:
    return (json.dumps(document, indent=2, ensure_ascii=False,
                       allow_nan=False) + "\n").encode("utf-8")


def write_json(path: pathlib.Path, document: dict) -> str:
    raw = encode(document)
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()


def read_json(path: pathlib.Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


class SyntheticRiskFixture:
    """A complete three-frame benchmark made only from JSON artifacts."""

    clip_id = "clip-json-01"
    repetition = 1
    source_manifest_sha = "a" * 64
    source_initialization_sha = "b" * 64

    def __init__(self, root: pathlib.Path, *, supervisor_policy_version: str | None = None):
        self.root = root
        self.supervisor_policy_version = (
            diagnostic.supervisor.CONFIG_VERSION if supervisor_policy_version is None else
            supervisor_policy_version)
        self.prediction_dir = root / "predictions"
        self.prediction_dir.mkdir()
        self.dataset_path = root / "dataset.json"
        self.report_path = root / "report.json"
        self.ledger_path = root / "ledger.json"
        self.initialization_path = root / "initialization.json"
        self.dataset = self._dataset()
        write_json(self.dataset_path, self.dataset)
        registry_sha = hashlib.sha256(self.dataset_path.read_bytes()).hexdigest()
        self.context = {
            "datasetId": self.dataset["datasetId"],
            "videoId": "video-json-01",
            "clipId": self.clip_id,
            "correlationGroupId": "group-json-01",
            "split": "POLICY_DEVELOPMENT",
            "sourceDatasetRegistrySha256": registry_sha,
        }
        self.initialization = self._initialization()
        self.source_initialization_sha = write_json(
            self.initialization_path, self.initialization)
        self.paths, prediction_inputs = self._predictions()
        self.report = self._report(prediction_inputs)
        write_json(self.report_path, self.report)

    def _dataset(self) -> dict:
        dataset = {
            "version": diagnostic.contracts.DATASET_VERSION,
            "datasetId": "synthetic-json-risk-dataset",
            "datasetSplit": "DEVELOPMENT",
            "purpose": "OFFLINE_MULTICLIP_TRACKING_VALIDATION_ONLY",
            "automaticTacticalApproval": False,
            "canUseInTacticalAnalysis": False,
            "createdAtUtc": "2026-10-19T12:00:00+00:00",
            "createdBy": "synthetic-json-test",
            "selectionProtocolVersion": "synthetic-selection-01",
            "assignment": {
                "status": "FROZEN",
                "frozenAtUtc": "2026-10-19T12:00:00+00:00",
                "frozenBy": "synthetic-json-test",
                "sha256": "0" * 64,
            },
            "sealedPolicy": {
                "explicitUnsealRequired": True,
                "retuningContaminatesEvaluation": True,
                "accessLedgerRequired": True,
            },
            "frozenEvaluation": {
                "policyVersion": "synthetic-policy-01",
                "policySha256": "c" * 64,
                "thresholdsVersion": "synthetic-thresholds-01",
                "thresholdsSha256": "d" * 64,
                "trackingConfigurationVersion": diagnostic.runner.CONFIG_VERSION,
                "trackingConfigurationSha256": diagnostic.contracts.sha256_bytes(
                    diagnostic.runner.canonical_json(diagnostic.runner.FROZEN_CONFIG)),
                "frozenAtUtc": "2026-10-19T12:00:00+00:00",
                "frozenBy": "synthetic-json-test",
            },
            "videos": [{
                "videoId": "video-json-01",
                "sourceVideoFile": "not-created-synthetic.mp4",
                "sourceVideoSha256": "e" * 64,
                "sourceVideoBytes": 1234,
                "recordingSessionId": "session-json-01",
                "gameId": None,
                "cameraWhenKnown": "synthetic",
                "origin": {
                    "sourceType": "EXPLICITLY_AUTHORIZED",
                    "provider": "synthetic fixture",
                    "acquisitionId": "json-only-01",
                    "description": "No image or video artifact exists for this fixture.",
                },
                "authorization": {
                    "status": "VERIFIED",
                    "authorizationId": "synthetic-json-only",
                    "authorizedAtUtc": "2026-10-19T12:00:00+00:00",
                    "authorizedBy": "synthetic-json-test",
                    "permittedUse": "DEVELOPMENT_OFFLINE_TRACKING",
                    "expiresAtUtc": None,
                    "restrictions": ["Synthetic JSON only"],
                },
            }],
            "clips": [{
                "clipId": self.clip_id,
                "videoId": "video-json-01",
                "correlationGroupId": "group-json-01",
                "split": "POLICY_DEVELOPMENT",
                "clipStartSeconds": 1.0,
                "clipEndSeconds": 2.0,
                "snapMomentSeconds": 1.8,
                "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
                "camera": {
                    "view": "SIDELINE_WIDE",
                    "motionTags": ["STATIC"],
                    "contentTags": ["STATIC_AND_MOVING_ATHLETES"],
                },
                "selectionBasis": "PRE_TRACKER_HUMAN_CONTENT_STRATIFICATION",
                "extraction": {
                    "sampledFps": 3,
                    "windowSeconds": 1.0,
                    "expectedFrameCount": 3,
                },
                "lineage": {
                    "sourceVideoSha256": "e" * 64,
                    "denseManifestSha256": self.source_manifest_sha,
                    "frameSetSha256": "f" * 64,
                },
                "eligibility": "EVALUATION_READY",
                "completeness": "BENCHMARK_COMPLETE",
                "ineligibilityReasons": [],
            }],
        }
        dataset["assignment"]["sha256"] = (
            diagnostic.contracts.split_assignment_sha256(dataset))
        return dataset

    @staticmethod
    def _athlete_id(index: int) -> str:
        return f"ATH-{index + 1:02d}"

    @staticmethod
    def _box(index: int, frame_index: int) -> dict:
        return {
            "x": round(0.01 + index * 0.04 + frame_index * 0.001, 6),
            "y": 0.2,
            "width": 0.02,
            "height": 0.08,
        }

    def _initialization(self) -> dict:
        return {
            "version": diagnostic.runner.MULTICLIP_INITIALIZATION_VERSION,
            "datasetSplit": "DEVELOPMENT",
            "purpose": "OFFLINE_TRACKING_FRAME_0_INITIALIZATION_ONLY",
            "automaticTacticalApproval": False,
            "datasetContext": copy.deepcopy(self.context),
            "lineage": {
                "snapId": "synthetic-snap-01",
                "evidenceVersion": "synthetic-evidence-01",
                "analysisRunId": "synthetic-run-01",
                "sourceVideoSha256": "e" * 64,
                "sourceManifestSha256": self.source_manifest_sha,
                "sourceClipAnchorSha256": "9" * 64,
                "sourceFrame0Sha256": "1" * 64,
                "frameCount": 3,
                "width": 1000,
                "height": 500,
                "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
            },
            "clipAnchorSource": {
                "version": diagnostic.contracts.ANCHOR_VERSION,
                "sha256": "9" * 64,
                "reviewerId": "synthetic-json-test",
                "reviewStatus": "HUMAN_CONFIRMED_22_OF_22",
            },
            "athletes": [{
                "athleteId": self._athlete_id(index),
                "sourceAnnotationId": f"annotation-{index + 1:02d}",
                "box": self._box(index, 0),
                "initialPoint": self._point(
                    diagnostic.PRIMARY_ALGORITHM, index, 0)["position"],
                "initialPointSemantics": "TORSO_CENTER",
            } for index in range(22)],
        }

    def _point(self, algorithm: str, index: int, frame_index: int) -> dict:
        box = self._box(index, frame_index)
        position_x = round(box["x"] + 0.01, 6)
        if (algorithm == diagnostic.VERIFIER_ALGORITHM and
                index == 1 and frame_index == 2):
            position_x = round(position_x + 0.04, 6)
            box = {**box, "x": round(box["x"] + 0.04, 6)}
        return {
            "frameIndex": frame_index,
            "frameSha256": str(frame_index + 1) * 64,
            "timestampSeconds": 1.0 + frame_index / 3,
            "state": "TRACKED",
            "position": {"x": position_x, "y": 0.24},
            "positionSemantics": "TORSO_CENTER_TRACKED",
            "box": box,
            "confidenceDiagnostic": (
                0.8 if algorithm == diagnostic.VERIFIER_ALGORITHM else None),
            "reason": "SYNTHETIC_TRACKED",
        }

    def _prediction(self, algorithm: str) -> dict:
        is_supervisor = algorithm == diagnostic.SUPERVISOR_ALGORITHM
        configuration = (diagnostic.supervisor.SUPERVISOR_CONFIG if is_supervisor
                         else diagnostic.runner.FROZEN_CONFIG)
        implementation = (diagnostic.supervisor.VERSION if is_supervisor
                          else diagnostic.runner.IMPLEMENTATION_VERSION)
        document = {
            "version": diagnostic.runner.PREDICTIONS_VERSION,
            "datasetSplit": "DEVELOPMENT",
            "purpose": ("OFFLINE_MULTIATHLETE_SUPERVISION_ONLY" if is_supervisor else
                        "OFFLINE_TRACKING_BENCHMARK_PREDICTIONS_ONLY"),
            "automaticTacticalApproval": False,
            "canUseInTacticalAnalysis": False,
            "identityStatus": "INITIALIZED_ID_UNVERIFIED_AFTER_FRAME_0",
            "inputPolicy": ("PRIMARY_AND_VERIFIER_PREDICTIONS_ONLY" if is_supervisor else
                            "MANIFEST_PIXELS_AND_FRAME_0_INITIALIZATION_ONLY"),
            "sourceInitializationSha256": self.source_initialization_sha,
            "lineage": copy.deepcopy(self.initialization["lineage"]),
            "run": {
                "algorithm": algorithm,
                "repetition": self.repetition,
                "seed": 734,
                "runId": "run-" + algorithm.lower(),
                "implementationVersion": implementation,
                "configuration": copy.deepcopy(configuration),
                "configurationSha256": diagnostic.contracts.sha256_bytes(
                    diagnostic.runner.canonical_json(configuration)),
                "environment": {"fixture": "JSON_ONLY"},
                "performance": {
                    "wallTimeSeconds": 0.01,
                    "processCpuSeconds": 0.01,
                    "peakWorkingSetBytes": 1024,
                    "cpuToWallRatio": 1.0,
                },
            },
            "camera": {
                "model": "PARTIAL_AFFINE_RANSAC",
                "estimates": [{
                    "frameIndex": frame_index,
                    "status": "IDENTITY",
                    "featureCount": 20,
                    "inlierCount": 20,
                    "inlierRatio": 1.0,
                    "spatialCoverage": 0.8,
                    "medianResidualPx": 0.0,
                    "reason": "SYNTHETIC_IDENTITY",
                    "stepFromPrevious": [1, 0, 0, 0, 1, 0],
                    "frame0ToFrame": [1, 0, 0, 0, 1, 0],
                    "frameToFrame0": [1, 0, 0, 0, 1, 0],
                } for frame_index in range(3)],
            },
            "tracks": [{
                "athleteId": self._athlete_id(index),
                "sourceAnnotationId": f"annotation-{index + 1:02d}",
                "initializationBox": self._box(index, 0),
                "normalizationDiagonalPx": 100.0,
                "points": [self._point(algorithm, index, frame_index)
                           for frame_index in range(3)],
            } for index in range(22)],
            "datasetContext": copy.deepcopy(self.context),
        }
        return document

    def _predictions(self) -> tuple[dict[str, pathlib.Path], list[dict]]:
        documents = {algorithm: self._prediction(algorithm) for algorithm in (
            diagnostic.PRIMARY_ALGORITHM, diagnostic.VERIFIER_ALGORITHM)}
        paths = {
            algorithm: self.prediction_dir / f"{algorithm.lower()}.json"
            for algorithm in diagnostic.REQUIRED_ALGORITHMS
        }
        hashes = {}
        for algorithm in (diagnostic.PRIMARY_ALGORITHM,
                          diagnostic.VERIFIER_ALGORITHM):
            hashes[algorithm] = write_json(paths[algorithm], documents[algorithm])
        primary = documents[diagnostic.PRIMARY_ALGORITHM]
        verifier = documents[diagnostic.VERIFIER_ALGORITHM]
        initialization = {
            "version": diagnostic.runner.MULTICLIP_INITIALIZATION_VERSION,
            "lineage": primary["lineage"],
            "datasetContext": copy.deepcopy(self.context),
            "athletes": [{
                "athleteId": track["athleteId"],
                "initialPoint": track["points"][0]["position"],
            } for track in primary["tracks"]],
        }
        supervisor_configs = {
            diagnostic.supervisor.CONFIG_VERSION: diagnostic.supervisor.SUPERVISOR_CONFIG,
            diagnostic.supervisor.RISK_CONFIG_VERSION: diagnostic.supervisor.RISK_POLICY_CONFIG,
        }
        fused = diagnostic.supervisor.supervise(
            {"frameCount": 3}, initialization, self.source_initialization_sha,
            primary, hashes[diagnostic.PRIMARY_ALGORITHM],
            verifier, hashes[diagnostic.VERIFIER_ALGORITHM],
            supervisor_configs[self.supervisor_policy_version])
        documents[diagnostic.SUPERVISOR_ALGORITHM] = fused
        hashes[diagnostic.SUPERVISOR_ALGORITHM] = write_json(
            paths[diagnostic.SUPERVISOR_ALGORITHM], fused)
        inputs = [{
            "algorithm": algorithm,
            "repetition": self.repetition,
            "fileName": paths[algorithm].name,
            "sha256": hashes[algorithm],
            "runId": documents[algorithm]["run"]["runId"],
        } for algorithm in diagnostic.REQUIRED_ALGORITHMS]
        return paths, inputs

    def _reference(self, index: int, frame_index: int) -> tuple[str, bool, int | None]:
        if (index, frame_index) == (2, 1):
            return "NON_MEASURABLE", True, None
        if (index, frame_index) in {(0, 1), (1, 2)}:
            return "INDEPENDENT_MANUAL", True, None
        return "CONFIRMED_REPEAT", False, 0

    def _primary_error(self, index: int, frame_index: int) -> float | None:
        if index == 2 and frame_index == 1:
            return None
        if index == 0 and frame_index == 1:
            return 0.1
        if index == 1 and frame_index == 2:
            return 0.4
        return 0.2

    def _report(self, prediction_inputs: list[dict]) -> dict:
        observations = []
        for algorithm in diagnostic.REQUIRED_ALGORITHMS:
            prediction = read_json(self.paths[algorithm])
            for index in range(22):
                for frame_index in (1, 2):
                    reference_stratum, independent, source_frame = self._reference(
                        index, frame_index)
                    primary_error = self._primary_error(index, frame_index)
                    point = prediction["tracks"][index]["points"][frame_index]
                    if primary_error is None or point["state"] != "TRACKED":
                        error = None
                    elif algorithm == diagnostic.VERIFIER_ALGORITHM:
                        error = primary_error + 0.02
                    else:
                        error = primary_error
                    observations.append({
                        "algorithm": algorithm,
                        "repetition": self.repetition,
                        "athleteId": self._athlete_id(index),
                        "frameIndex": frame_index,
                        "humanState": "OCCLUDED" if primary_error is None else "PRESENT",
                        "predictionState": point["state"],
                        "referencePointSemantics": (
                            None if primary_error is None else "TORSO_CENTER"),
                        "predictionPointSemantics": point["positionSemantics"],
                        "centerSemanticsComparable": (
                            primary_error is not None and point["state"] == "TRACKED"),
                        "centerErrorPx": None if error is None else error * 100,
                        "normalizedCenterError": error,
                        "compensatedCenterErrorPx": None if error is None else error * 90,
                        "compensatedDisplacementErrorPx": (
                            None if error is None else error * 80),
                        "cumulativeTrajectoryErrorPx": (
                            None if error is None else error * 70),
                        "iou": None,
                        "identitySwitchSuspicion": False,
                        "suspicionReason": None,
                        "referenceObservationMethod": (
                            "MANUAL_OBSERVATION" if independent else
                            "MANUAL_CONFIRMED_PREVIOUS_CENTER"),
                        "referenceIndependentObservation": independent,
                        "referenceSourceFrameIndex": source_frame,
                        "referenceStratum": reference_stratum,
                        "visibility": "OCCLUDED" if primary_error is None else "CLEAR",
                    })
        return {
            "version": diagnostic.aggregator.STRATIFIED_REPORT_VERSION,
            "datasetSplit": "DEVELOPMENT",
            "automaticTacticalApproval": False,
            "canUseInTacticalAnalysis": False,
            "frame0ExcludedFromAccuracy": True,
            "datasetContext": copy.deepcopy(self.context),
            "sourceManifestSha256": self.source_manifest_sha,
            "sourceClipAnchorSha256": "9" * 64,
            "sourceInitializationSha256": self.source_initialization_sha,
            "referencePolicy": {
                "primaryAccuracyStratum": "INDEPENDENT_MANUAL",
                "secondaryDiagnosticStratum": "CONFIRMED_REPEAT",
                "combinedAccuracyPublished": False,
            },
            "goldReferenceCounts": {},
            "operationalCoverage": [],
            "confirmedRepeatDiagnostics": {},
            "predictionInputs": prediction_inputs,
            "observations": observations,
            "athletes": [],
            "frames": [],
        }

    def build(self, *, policy_version: str | None = None) -> tuple[dict, list[dict]]:
        return diagnostic.build_diagnostic(
            self.dataset_path, [(self.clip_id, self.report_path)],
            [(self.clip_id, self.prediction_dir)], [], self.ledger_path,
            "synthetic-json-test", policy_version=(
                self.supervisor_policy_version if policy_version is None else policy_version),
            initialization_specs=[(self.clip_id, self.initialization_path)])

    def rewrite_report(self, report: dict) -> None:
        self.report = report
        write_json(self.report_path, report)


class OfflineSupervisorRiskDiagnosticTests(unittest.TestCase):
    def test_diagnostic_policy_must_be_explicit_at_python_and_cli_boundaries(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            fixture = SyntheticRiskFixture(root)
            with self.assertRaisesRegex(ValueError, "Explicit supervisor policy"):
                diagnostic.build_diagnostic(
                    fixture.dataset_path, [(fixture.clip_id, fixture.report_path)],
                    [(fixture.clip_id, fixture.prediction_dir)], [], fixture.ledger_path,
                    "synthetic-json-test")

            with contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit):
                    diagnostic.main([
                        "--dataset", str(fixture.dataset_path),
                        "--report", f"{fixture.clip_id}={fixture.report_path}",
                        "--predictions", f"{fixture.clip_id}={fixture.prediction_dir}",
                        "--access-ledger", str(fixture.ledger_path),
                        "--actor", "synthetic-json-test",
                        "--out-json", str(root / "risk.json"),
                        "--out-csv", str(root / "risk.csv"),
                        "--out-md", str(root / "risk.md"),
                    ])

    def test_v2_policy_is_selected_explicitly_and_reported(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(
                pathlib.Path(directory),
                supervisor_policy_version=diagnostic.supervisor.RISK_CONFIG_VERSION)
            document, rows = fixture.build()

        self.assertEqual(len(rows), 44)
        configuration = document["existingSupervisorConfiguration"]
        self.assertEqual(configuration["version"],
                         diagnostic.supervisor.RISK_CONFIG_VERSION)
        self.assertEqual(configuration["implementationVersion"],
                         diagnostic.supervisor.RISK_POLICY_VERSION)
        self.assertEqual(configuration["configuration"],
                         diagnostic.supervisor.RISK_POLICY_CONFIG)

    def test_policy_selection_rejects_a_different_frozen_supervisor_version(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(pathlib.Path(directory))
            with self.assertRaisesRegex(ValueError, "selected frozen policy"):
                fixture.build(policy_version=diagnostic.supervisor.RISK_CONFIG_VERSION)

    def test_v2_reproduction_requires_the_exact_hashed_initialization(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(
                pathlib.Path(directory),
                supervisor_policy_version=diagnostic.supervisor.RISK_CONFIG_VERSION)
            with self.assertRaisesRegex(ValueError, "exact initialization"):
                diagnostic.build_diagnostic(
                    fixture.dataset_path, [(fixture.clip_id, fixture.report_path)],
                    [(fixture.clip_id, fixture.prediction_dir)], [], fixture.ledger_path,
                    "synthetic-json-test",
                    policy_version=diagnostic.supervisor.RISK_CONFIG_VERSION,
                    initialization_specs=[])

    def test_fixed_policy_join_excludes_frame0_repeats_and_nonmeasurable_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(pathlib.Path(directory))
            document, rows = fixture.build()

        self.assertEqual(len(rows), 44)
        self.assertFalse(any(row["frameIndex"] == 0 for row in rows))
        self.assertEqual(sum(row["referenceStratum"] == "CONFIRMED_REPEAT"
                             for row in rows), 41)
        nonmeasurable = next(row for row in rows
                             if row["athleteId"] == "ATH-03" and
                             row["frameIndex"] == 1)
        self.assertEqual(nonmeasurable["referenceStratum"], "NON_MEASURABLE")
        self.assertIsNone(nonmeasurable["primaryNormalizedCenterError"])

        post_gold = document["postGoldDiagnostic"]
        fixed = post_gold["repeatabilityTrialLevel"]["fixedPolicyOperatingPoint"]
        self.assertEqual(fixed["evaluatedPrimaryCandidateTrials"], 2)
        self.assertEqual(fixed["uniqueHumanOpportunities"], 2)
        self.assertEqual(fixed["retainedTrials"], 1)
        self.assertEqual(fixed["functionalWithholdTrials"], 1)
        self.assertEqual(fixed["retainedCoverage"], 0.5)
        self.assertEqual(fixed["retainedPrimaryCandidateNce"]["mean"], 0.1)
        self.assertEqual(fixed["withheldPrimaryCandidateNce"]["mean"], 0.4)
        self.assertTrue(fixed["acceptedSupervisorAndPrimaryErrorsExactlyEqual"])
        self.assertFalse(fixed["coordinateCorrectionPerformed"])
        opportunity = post_gold["opportunityLevelPrimary"]["overall"]
        self.assertEqual(opportunity["opportunities"], 2)
        self.assertEqual(opportunity["alwaysRetained"], 1)
        self.assertEqual(opportunity["alwaysWithheld"], 1)
        self.assertEqual(document["reconciliation"]["independentReferenceTrials"], 2)
        self.assertFalse(document["reconciliation"]["frame0IncludedInAccuracy"])

    def test_rejects_prediction_file_hash_and_supervisor_input_binding_tampering(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(pathlib.Path(directory))
            primary_path = fixture.paths[diagnostic.PRIMARY_ALGORITHM]
            primary = read_json(primary_path)
            primary["tracks"][0]["points"][1]["reason"] = "TAMPERED_BYTES"
            write_json(primary_path, primary)
            with self.assertRaisesRegex(ValueError, "Artifact SHA-256 mismatch"):
                fixture.build()

        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(pathlib.Path(directory))
            fused_path = fixture.paths[diagnostic.SUPERVISOR_ALGORITHM]
            fused = read_json(fused_path)
            fused["supervision"]["primaryPredictionSha256"] = "0" * 64
            fused_sha = write_json(fused_path, fused)
            report = read_json(fixture.report_path)
            next(item for item in report["predictionInputs"]
                 if item["algorithm"] == diagnostic.SUPERVISOR_ALGORITHM)["sha256"] = fused_sha
            fixture.rewrite_report(report)
            with self.assertRaisesRegex(ValueError, "input hashes do not bind"):
                fixture.build()

        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(pathlib.Path(directory))
            fused_path = fixture.paths[diagnostic.SUPERVISOR_ALGORITHM]
            fused = read_json(fused_path)
            fused["supervision"]["decisions"][1]["flags"].append("TAMPERED_FLAG")
            fused_sha = write_json(fused_path, fused)
            report = read_json(fixture.report_path)
            next(item for item in report["predictionInputs"]
                 if item["algorithm"] == diagnostic.SUPERVISOR_ALGORITHM)["sha256"] = fused_sha
            fixture.rewrite_report(report)
            with self.assertRaisesRegex(ValueError, "cannot be reproduced"):
                fixture.build()

    def test_rejects_benchmark_state_mismatch(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(pathlib.Path(directory))
            report = read_json(fixture.report_path)
            row = next(item for item in report["observations"]
                       if item["algorithm"] == diagnostic.PRIMARY_ALGORITHM and
                       item["athleteId"] == "ATH-01" and item["frameIndex"] == 1)
            row["predictionState"] = "LOST"
            fixture.rewrite_report(report)
            with self.assertRaisesRegex(ValueError, "state differs from frozen prediction"):
                fixture.build()

    def test_no_risk_score_weights_or_thresholds_are_selected(self):
        with tempfile.TemporaryDirectory() as directory:
            fixture = SyntheticRiskFixture(pathlib.Path(directory))
            document, _ = fixture.build()

        coverage = document["riskCoverage"]
        self.assertEqual(coverage["status"],
                         "NOT_COMPUTED_NO_FROZEN_INFERENCE_RISK_SCORE")
        self.assertFalse(coverage["rocCurveComputed"])
        self.assertFalse(coverage["thresholdSearchPerformed"])
        specification = document["riskFeatureVectorSpecification"]
        self.assertEqual(specification["status"],
                         "FEATURE_VECTOR_SPECIFICATION_ONLY_NO_SCORE_OR_THRESHOLD")
        for key in ("compositeFormula", "weights", "thresholds", "selectionRule"):
            self.assertIsNone(specification[key])
        self.assertFalse(
            document["existingSupervisorConfiguration"]["modifiedByThisDiagnostic"])
        self.assertNotIn("riskScore", document)
        self.assertNotIn("selectedThreshold", document)

    def test_cli_outputs_must_be_new_and_outside_repository(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            fixture = SyntheticRiskFixture(root)
            outputs = {
                "json": root / "risk.json",
                "csv": root / "risk.csv",
                "md": root / "risk.md",
            }
            arguments = [
                "--dataset", str(fixture.dataset_path),
                "--report", f"{fixture.clip_id}={fixture.report_path}",
                "--predictions", f"{fixture.clip_id}={fixture.prediction_dir}",
                "--access-ledger", str(fixture.ledger_path),
                "--actor", "synthetic-json-test",
                "--policy-version", diagnostic.supervisor.CONFIG_VERSION,
                "--out-json", str(outputs["json"]),
                "--out-csv", str(outputs["csv"]),
                "--out-md", str(outputs["md"]),
            ]
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(diagnostic.main(arguments), 0)
            original = {name: path.read_bytes() for name, path in outputs.items()}
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(diagnostic.main(arguments), 1)
            self.assertEqual(original,
                             {name: path.read_bytes() for name, path in outputs.items()})

        inside_repo = ROOT / "tests" / (
            ".synthetic-risk-output-" + uuid.uuid4().hex + ".json")
        self.assertFalse(inside_repo.exists())
        with self.assertRaisesRegex(ValueError, "outside the Git repository"):
            diagnostic.new_output(inside_repo, ".json")
        self.assertFalse(inside_repo.exists())


if __name__ == "__main__":
    unittest.main()
