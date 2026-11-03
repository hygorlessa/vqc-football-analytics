import copy
import datetime as dt
import hashlib
import importlib.util
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest import mock

import cv2
import numpy as np


ROOT = pathlib.Path(__file__).resolve().parents[1]


def load(name, relative):
    spec = importlib.util.spec_from_file_location(name, ROOT / relative)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


contracts = load("vqc_multiclip_contracts_test", "scripts/multiclip_tracking_dataset.py")
anchor_tool = load("vqc_multiclip_anchor_test", "scripts/annotate-tracking-clip-anchor-offline.py")
preparer = load("vqc_multiclip_prepare_test", "scripts/prepare-trajectory-tracking-initialization.py")
runner = load("vqc_multiclip_runner_test", "scripts/run-trajectory-trackers-offline.py")
annotator = load("vqc_multiclip_trajectory_test", "scripts/annotate-trajectories-offline.py")
evaluator = load("vqc_multiclip_evaluator_test", "scripts/evaluate-trajectory-tracking-offline.py")
aggregator = load("vqc_multiclip_aggregate_test", "scripts/summarize-multiclip-tracking-benchmark-offline.py")
supervisor = load("vqc_multiclip_supervisor_test", "scripts/supervise-multiathlete-tracking-offline.py")


def encode(document):
    return (json.dumps(document, indent=2, ensure_ascii=False) + "\n").encode()


class MulticlipSyntheticIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.base = pathlib.Path(self.temporary.name)
        self.video_sha = "d" * 64
        frames = []
        rng = np.random.default_rng(734)
        image = rng.integers(0, 255, size=(360, 640, 3), dtype=np.uint8)
        cv2.rectangle(image, (20, 70), (620, 300), (240, 240, 240), 2)
        for index in range(3):
            path = self.base / f"pre_{index:03d}.jpg"
            self.assertTrue(cv2.imwrite(str(path), image))
            raw = path.read_bytes()
            frames.append({
                "index": index, "file": path.name,
                "timestampSeconds": 1.0 + index / 3,
                "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
                "sha256": hashlib.sha256(raw).hexdigest(), "phase": "PRE-SNAP"
            })
        self.manifest = {
            "version": "VQC-7.3.2-DENSE-PRESNAP-01",
            "purpose": "OFFLINE_REVIEW_ONLY", "automaticMotionApproval": False,
            "snapId": "synthetic-snap", "evidenceVersion": 1,
            "analysisRunId": "synthetic-run", "snapMomentSeconds": 1.8,
            "clipStartSeconds": 1.0, "clipEndSeconds": 2.0,
            "sourceVideoFile": "synthetic.mp4", "sourceVideoSha256": self.video_sha,
            "sourceFrameRate": 30.0, "sampledFps": 3, "windowSeconds": 1.0,
            "frameCount": 3, "frames": frames,
        }
        self.manifest_path = self.base / "dense-manifest.json"
        self.manifest_path.write_bytes(encode(self.manifest))
        manifest_sha = contracts.sha256_file(self.manifest_path)
        frame_set_sha = anchor_tool.frame_set_sha(self.manifest)
        self.dataset = {
            "version": contracts.DATASET_VERSION, "datasetId": "synthetic-multiclip",
            "datasetSplit": "DEVELOPMENT",
            "purpose": "OFFLINE_MULTICLIP_TRACKING_VALIDATION_ONLY",
            "automaticTacticalApproval": False, "canUseInTacticalAnalysis": False,
            "createdAtUtc": "2026-10-16T12:00:00+00:00", "createdBy": "synthetic-test",
            "selectionProtocolVersion": "selection-01",
            "assignment": {"status": "FROZEN", "frozenAtUtc": "2026-10-16T12:00:00+00:00",
                           "frozenBy": "synthetic-test", "sha256": "0" * 64},
            "sealedPolicy": {"explicitUnsealRequired": True,
                             "retuningContaminatesEvaluation": True,
                             "accessLedgerRequired": True},
            "frozenEvaluation": {
                "policyVersion": "policy-01", "policySha256": "a" * 64,
                "thresholdsVersion": "thresholds-01", "thresholdsSha256": "b" * 64,
                "trackingConfigurationVersion": runner.CONFIG_VERSION,
                "trackingConfigurationSha256": runner.sha256_bytes(
                    runner.canonical_json(runner.FROZEN_CONFIG)),
                "frozenAtUtc": "2026-10-16T12:00:00+00:00", "frozenBy": "synthetic-test",
            },
            "videos": [{
                "videoId": "video-01", "sourceVideoFile": "synthetic.mp4",
                "sourceVideoSha256": self.video_sha, "sourceVideoBytes": 1234,
                "recordingSessionId": "session-01", "gameId": None,
                "cameraWhenKnown": "synthetic-wide",
                "origin": {"sourceType": "EXPLICITLY_AUTHORIZED", "provider": "synthetic fixture",
                           "acquisitionId": "fixture-01", "description": "Generated test pixels."},
                "authorization": {"status": "VERIFIED", "authorizationId": "fixture-only",
                                  "authorizedAtUtc": "2026-10-16T12:00:00+00:00",
                                  "authorizedBy": "synthetic-test",
                                  "permittedUse": "DEVELOPMENT_OFFLINE_TRACKING",
                                  "expiresAtUtc": None, "restrictions": ["Synthetic tests only"]},
            }],
            "clips": [{
                "clipId": "clip-01", "videoId": "video-01", "correlationGroupId": "group-01",
                "split": "POLICY_DEVELOPMENT", "clipStartSeconds": 1.0,
                "clipEndSeconds": 2.0, "snapMomentSeconds": 1.8,
                "timestampSemantics": "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
                "camera": {"view": "SIDELINE_WIDE", "motionTags": ["PAN"],
                           "contentTags": ["STATIC_AND_MOVING_ATHLETES"]},
                "selectionBasis": "PRE_TRACKER_HUMAN_CONTENT_STRATIFICATION",
                "extraction": {"sampledFps": 3, "windowSeconds": 1.0, "expectedFrameCount": 3},
                "lineage": {"sourceVideoSha256": self.video_sha,
                            "denseManifestSha256": manifest_sha, "frameSetSha256": frame_set_sha},
                "eligibility": "EVALUATION_READY", "completeness": "GOLD_COMPLETE",
                "ineligibilityReasons": [],
            }],
        }
        self.dataset["assignment"]["sha256"] = contracts.split_assignment_sha256(self.dataset)
        self.dataset_path = self.base / "dataset.json"
        self.dataset_path.write_bytes(encode(self.dataset))
        self.ledger_path = self.base / "access-ledger.json"
        self.input_hashes = {path: contracts.sha256_file(path) for path in
                             [self.manifest_path, self.dataset_path] +
                             [self.base / frame["file"] for frame in frames]}

    def tearDown(self):
        self.temporary.cleanup()

    def payload(self, complete=True):
        athletes = []
        count = 22 if complete else 21
        for index in range(count):
            x = 0.01 + index * 0.04
            athletes.append({
                "athleteId": f"ATH-{index + 1:02d}", "annotationId": f"anchor-{index + 1}",
                "observationStatus": "OBSERVED", "box": {"x": x, "y": 0.2,
                                                            "width": 0.02, "height": 0.08},
                "torsoCenter": {"x": x + 0.01, "y": 0.24},
                "pointSemantics": "TORSO_CENTER", "visibility": "CLEAR",
                "annotationMethod": "MANUAL_DRAW_AND_CLICK",
                "reviewStatus": "HUMAN_CONFIRMED" if complete else "DRAFT",
                "uncertaintyReason": None,
            })
        return {"reviewerId": "human-reviewer" if complete else "", "athletes": athletes}

    def create_anchor(self):
        context = anchor_tool.load_context(self.dataset_path, "clip-01", self.manifest_path)
        draft = anchor_tool.build_document(self.payload(False), context,
                                            contracts.sha256_file(ROOT / "scripts/annotate-tracking-clip-anchor-offline.py"),
                                            False)
        draft_path = self.base / "anchor.draft.json"
        contracts.atomic_write_json(draft_path, draft)
        resumed, _ = contracts.read_json(draft_path)
        self.assertEqual(len(resumed["athletes"]), 21)
        with self.assertRaises(ValueError):
            anchor_tool.build_document(self.payload(False), context, "1" * 64, True)
        final = anchor_tool.build_document(self.payload(True), context,
                                            contracts.sha256_file(ROOT / "scripts/annotate-tracking-clip-anchor-offline.py"),
                                            True)
        anchor_path = self.base / "anchor.json"
        anchor_path.write_bytes(encode(final))
        return anchor_path, final

    def trajectory(self, anchor_path, anchor):
        source_sha = contracts.sha256_file(anchor_path)
        roster = [{"athleteId": item["athleteId"], "sourceFrameIndex": 0,
                   "sourceAnnotationId": item["annotationId"]} for item in anchor["athletes"]]
        frames = []
        for frame in self.manifest["frames"]:
            records = []
            for item in anchor["athletes"]:
                if frame["index"] == 0:
                    record = {"athleteId": item["athleteId"], "presence": "PRESENT",
                              "annotationType": "BOUNDING_BOX", "pointSemantics": None,
                              "center": None, "box": copy.deepcopy(item["box"]),
                              "visibility": item["visibility"],
                              "observationMethod": "ANCHORED_FRAME_0",
                              "independentObservation": False, "sourceFrameIndex": 0,
                              "sourceAnnotationId": item["annotationId"],
                              "reviewStatus": "HUMAN_CONFIRMED"}
                else:
                    record = {"athleteId": item["athleteId"], "presence": "PRESENT",
                              "annotationType": "CENTER_POINT", "pointSemantics": "TORSO_CENTER",
                              "center": {"x": item["torsoCenter"]["x"] + frame["index"] * 0.001,
                                         "y": item["torsoCenter"]["y"]},
                              "box": None, "visibility": "CLEAR",
                              "observationMethod": "MANUAL_OBSERVATION",
                              "independentObservation": True, "sourceFrameIndex": None,
                              "sourceAnnotationId": None, "reviewStatus": "HUMAN_CONFIRMED"}
                records.append(record)
            frames.append({"frameIndex": frame["index"], "frameSha256": frame["sha256"],
                           "timestampSeconds": frame["timestampSeconds"],
                           "timestampSemantics": frame["timestampSemantics"],
                           "cameraState": "UNKNOWN", "reviewStatus": "COACH_REVIEWED",
                           "records": records})
        return {
            "version": annotator.MULTICLIP_FINAL_VERSION, "datasetSplit": "DEVELOPMENT",
            "purpose": annotator.PURPOSE, "automaticTacticalApproval": False,
            "provenance": annotator.PROVENANCE,
            "datasetContext": {key: anchor["lineage"][key] for key in
                               ("datasetId", "videoId", "clipId", "correlationGroupId", "split",
                                "sourceDatasetRegistrySha256")},
            "snapId": self.manifest["snapId"], "evidenceVersion": self.manifest["evidenceVersion"],
            "analysisRunId": self.manifest["analysisRunId"],
            "sourceVideoSha256": self.video_sha,
            "sourceManifestSha256": contracts.sha256_file(self.manifest_path),
            "sourceClipAnchorSha256": source_sha, "reviewerId": "trajectory-reviewer",
            "frameCount": 3, "roster": roster, "frames": frames,
        }

    def test_synthetic_anchor_runner_evaluator_and_aggregation_flow(self):
        anchor_path, anchor = self.create_anchor()
        initialization = preparer.build_initialization_from_anchor(
            self.manifest_path, anchor_path, self.dataset_path,
            self.ledger_path, "synthetic-test", "clip-01")
        initialization_path = self.base / "initialization.json"
        initialization_path.write_bytes(encode(initialization))
        ledger_path = self.base / "access-ledger.json"
        prediction = runner.build_predictions(
            self.manifest_path, initialization_path, "fixed_camera", 1, 734,
            self.dataset_path, ledger_path, "synthetic-test")
        trajectory = self.trajectory(anchor_path, anchor)
        canonical = annotator.detector.read_manifest(self.manifest_path)
        source, source_sha, roster, initial, context = annotator.read_source_anchor(
            anchor_path, canonical)
        annotator.validate_trajectory_gold(
            trajectory, canonical, source_sha, contracts.sha256_file(self.manifest_path),
            roster, initial, "CLIP_ANCHOR", context)
        evaluator.validate_prediction(
            prediction, self.manifest, contracts.sha256_file(self.manifest_path), trajectory,
            contracts.sha256_file(initialization_path))
        report = evaluator.evaluate(
            self.manifest, trajectory, [prediction], [{
                "fileName": "prediction.json", "sha256": contracts.sha256_bytes(encode(prediction)),
                "algorithm": prediction["run"]["algorithm"],
                "repetition": 1, "runId": prediction["run"]["runId"]}],
            contracts.sha256_bytes(encode(trajectory)), contracts.sha256_file(self.manifest_path),
            initialization, contracts.sha256_file(initialization_path))
        report_path = self.base / "benchmark.json"
        report_path.write_bytes(encode(report))
        aggregate, csv_rows = aggregator.build_aggregate(
            self.dataset_path, [("clip-01", report_path)], ledger_path,
            "synthetic-test", None)
        self.assertEqual(aggregate["independence"]["analysisUnit"], "RECORDING_SESSION")
        self.assertEqual(aggregate["riskCoverage"]["status"],
                         "NOT_COMPUTED_NO_FROZEN_INFERENCE_RISK_SCORE")
        self.assertTrue(csv_rows)

        # A second synthetic source/session proves that aggregation uses sessions
        # rather than repeated seeds as its descriptive independent unit.
        two_session_dataset = copy.deepcopy(self.dataset)
        second_video = copy.deepcopy(two_session_dataset["videos"][0])
        second_video.update({"videoId": "video-02", "sourceVideoFile": "synthetic-02.mp4",
                             "sourceVideoSha256": "7" * 64,
                             "recordingSessionId": "session-02"})
        two_session_dataset["videos"].append(second_video)
        second_clip = copy.deepcopy(two_session_dataset["clips"][0])
        second_clip.update({"clipId": "clip-02", "videoId": "video-02",
                            "correlationGroupId": "group-02"})
        second_clip["lineage"]["sourceVideoSha256"] = "7" * 64
        second_clip["lineage"]["denseManifestSha256"] = "6" * 64
        two_session_dataset["clips"].append(second_clip)
        two_session_dataset["assignment"]["sha256"] = contracts.split_assignment_sha256(
            two_session_dataset)
        two_session_path = self.base / "dataset-two-sessions.json"
        two_session_path.write_bytes(encode(two_session_dataset))
        two_session_sha = contracts.sha256_file(two_session_path)
        report_one = copy.deepcopy(report)
        report_one["datasetContext"]["sourceDatasetRegistrySha256"] = two_session_sha
        report_two = copy.deepcopy(report_one)
        report_two["datasetContext"].update({"videoId": "video-02", "clipId": "clip-02",
                                             "correlationGroupId": "group-02"})
        report_two["sourceManifestSha256"] = "6" * 64
        report_one_path, report_two_path = self.base / "benchmark-01.json", self.base / "benchmark-02.json"
        report_one_path.write_bytes(encode(report_one))
        report_two_path.write_bytes(encode(report_two))
        multi, _ = aggregator.build_aggregate(
            two_session_path, [("clip-01", report_one_path), ("clip-02", report_two_path)],
            self.base / "two-session-ledger.json", "synthetic-test", None)
        self.assertEqual(len({row["scopeId"] for row in multi["sessionMetrics"]}), 2)
        self.assertTrue(all(row["contributingUnits"] == 2
                            for row in multi["overallSessionWeightedMetrics"]))
        self.assertTrue(all(path.read_bytes() and contracts.sha256_file(path) == digest
                            for path, digest in self.input_hashes.items()))

    def test_calibration_wrapper_uses_immutable_historical_registry_snapshot(self):
        historical_sha = contracts.sha256_file(self.dataset_path)
        context = {
            "datasetId": self.dataset["datasetId"], "videoId": "video-01",
            "clipId": "clip-01", "correlationGroupId": "group-01",
            "split": "POLICY_DEVELOPMENT",
            "sourceDatasetRegistrySha256": historical_sha,
        }
        observation = {
            "algorithm": "FIXED_CAMERA_STABILIZED", "repetition": 1,
            "athleteId": "ATH-01", "frameIndex": 1, "humanState": "PRESENT",
            "predictionState": "TRACKED", "referencePointSemantics": "TORSO_CENTER",
            "centerErrorPx": 2.0, "normalizedCenterError": 0.02,
            "compensatedCenterErrorPx": 2.1,
            "compensatedDisplacementErrorPx": 2.2,
            "identitySwitchSuspicion": False,
            "referenceObservationMethod": "MANUAL_OBSERVATION",
            "referenceIndependentObservation": True,
            "referenceSourceFrameIndex": None, "referenceStratum": "INDEPENDENT_MANUAL",
        }
        core = {
            "version": aggregator.STRATIFIED_REPORT_VERSION,
            "datasetSplit": "DEVELOPMENT", "frame0ExcludedFromAccuracy": True,
            "automaticTacticalApproval": False, "canUseInTacticalAnalysis": False,
            "datasetContext": context,
            "sourceManifestSha256": self.dataset["clips"][0]["lineage"]["denseManifestSha256"],
            "sourceTrajectoryGoldSha256": "1" * 64,
            "sourceInitializationSha256": "2" * 64,
            "referencePolicy": {"primaryAccuracyStratum": "INDEPENDENT_MANUAL",
                                "secondaryDiagnosticStratum": "CONFIRMED_REPEAT",
                                "combinedAccuracyPublished": False},
            "goldReferenceCounts": {"independentManual": 1},
            "operationalCoverage": [], "confirmedRepeatDiagnostics": {},
            "observations": [observation], "athletes": [], "frames": [],
            "runs": [{"algorithm": "FIXED_CAMERA_STABILIZED", "repetition": 1,
                      "wallTimeSeconds": 0.1, "processCpuSeconds": 0.1,
                      "peakWorkingSetBytes": 1024}],
        }
        wrapper = {
            "version": aggregator.CALIBRATION_REPORT_VERSION,
            "datasetSplit": "DEVELOPMENT",
            "purpose": "OFFLINE_TRACKING_CALIBRATION_BENCHMARK_ONLY",
            "status": "EXPERIMENTAL_NOT_TACTICAL", "automaticTacticalApproval": False,
            "canUseInTacticalAnalysis": False,
            "generatedAtUtc": "2026-10-18T12:00:00+00:00",
            "sourceTrajectoryCalibrationSha256": "3" * 64,
            "sourceTrajectoryGoldSha256": core["sourceTrajectoryGoldSha256"],
            "sourceManifestSha256": core["sourceManifestSha256"],
            "sourceClipAnchorSha256": "4" * 64,
            "sourceInitializationSha256": core["sourceInitializationSha256"],
            "datasetContext": context, "targetFrameIndices": [1],
            "referenceCounts": {"uniqueHumanOpportunities": 1,
                                "measurableCenterPoints": 1,
                                "nonMeasurableDecisions": 0,
                                "algorithmRepetitionsPerOpportunity": 1},
            "sourceReferenceComparison": {}, "coreBenchmark": core, "caveats": [],
        }
        wrapper_path = self.base / "calibration-wrapper.json"
        wrapper_path.write_bytes(encode(wrapper))

        current = copy.deepcopy(self.dataset)
        current["frozenEvaluation"]["frozenAtUtc"] = "2026-10-18T12:30:00+00:00"
        current["frozenEvaluation"]["frozenBy"] = "synthetic-second-freeze"
        second_video = copy.deepcopy(current["videos"][0])
        second_video.update({"videoId": "video-02", "sourceVideoFile": "synthetic-02.mp4",
                             "sourceVideoSha256": "7" * 64,
                             "recordingSessionId": "session-02"})
        current["videos"].append(second_video)
        second_clip = copy.deepcopy(current["clips"][0])
        second_clip.update({"clipId": "clip-02", "videoId": "video-02",
                            "correlationGroupId": "group-02"})
        second_clip["lineage"]["sourceVideoSha256"] = "7" * 64
        second_clip["lineage"]["denseManifestSha256"] = "6" * 64
        current["clips"].append(second_clip)
        current["assignment"]["sha256"] = contracts.split_assignment_sha256(current)
        current_path = self.base / "current-registry.json"
        current_path.write_bytes(encode(current))

        aggregate, rows = aggregator.build_aggregate(
            current_path, [("clip-01", wrapper_path)], self.base / "current-ledger.json",
            "synthetic-test", None, [("clip-01", self.dataset_path)])
        self.assertTrue(rows)
        report_input = aggregate["reportInputs"][0]
        self.assertEqual(report_input["containerVersion"],
                         aggregator.CALIBRATION_REPORT_VERSION)
        self.assertEqual(report_input["metricPayload"], "coreBenchmark")
        self.assertEqual(report_input["sourceRegistrySha256"], historical_sha)

        rewritten = copy.deepcopy(current)
        rewritten["clips"][0]["camera"]["view"] = "ENDZONE"
        rewritten["assignment"]["sha256"] = contracts.split_assignment_sha256(rewritten)
        with self.assertRaisesRegex(ValueError, "changed since"):
            aggregator.validate_append_only_registry_snapshot(
                self.dataset, rewritten, "clip-01")

        changed_policy = copy.deepcopy(current)
        changed_policy["frozenEvaluation"]["thresholdsSha256"] = "9" * 64
        with self.assertRaisesRegex(ValueError, "policy differs"):
            aggregator.validate_append_only_registry_snapshot(
                self.dataset, changed_policy, "clip-01")

        mismatched = copy.deepcopy(wrapper)
        mismatched["datasetContext"] = {**context, "clipId": "wrong-clip"}
        with self.assertRaisesRegex(ValueError, "wrapper and core"):
            aggregator.unwrap_benchmark_report(mismatched)

    def test_grouped_summary_counts_only_units_that_ran_each_algorithm(self):
        rows = [
            {"algorithm": "COMMON", "coverage": 1.0,
             "meanNormalizedCenterError": 0.1,
             "meanCompensatedDisplacementErrorPx": 2.0,
             "meanWallTimeSeconds": 1.0, "meanProcessCpuSeconds": 0.9},
            {"algorithm": "COMMON", "coverage": 0.8,
             "meanNormalizedCenterError": 0.2,
             "meanCompensatedDisplacementErrorPx": 3.0,
             "meanWallTimeSeconds": 1.2, "meanProcessCpuSeconds": 1.0},
            {"algorithm": "ONE_SESSION_ONLY", "coverage": 0.5,
             "meanNormalizedCenterError": 0.3,
             "meanCompensatedDisplacementErrorPx": 4.0,
             "meanWallTimeSeconds": 2.0, "meanProcessCpuSeconds": 1.8},
        ]
        summary = {row["algorithm"]: row for row in
                   aggregator.grouped_summary(rows, "ALL_SESSIONS", 2)}
        self.assertEqual(summary["COMMON"]["contributingUnits"], 2)
        self.assertEqual(summary["ONE_SESSION_ONLY"]["contributingUnits"], 1)

    def test_supervisor_comparison_uses_only_paired_clips_and_sessions(self):
        def metric(clip_id, session, algorithm, nce, coverage):
            return {"clipId": clip_id, "recordingSessionId": session,
                    "correlationGroupId": session, "algorithm": algorithm,
                    "meanNormalizedCenterError": nce, "coverage": coverage,
                    "meanCompensatedDisplacementErrorPx": nce * 100,
                    "meanWallTimeSeconds": 2.0 if algorithm == "SUPERVISOR_MIL_FLOW" else 1.0}
        rows = [
            metric("D01", "session-01", "TRACKER_MIL", 0.9, 1.0),
            metric("D02", "session-01", "TRACKER_MIL", 0.2, 1.0),
            metric("D02", "session-01", "SUPERVISOR_MIL_FLOW", 0.1, 0.8),
            metric("D03", "session-02", "TRACKER_MIL", 0.4, 1.0),
            metric("D03", "session-02", "SUPERVISOR_MIL_FLOW", 0.3, 0.9),
        ]
        comparison = aggregator.paired_supervisor_comparison(rows, "TRACKER_MIL")
        self.assertEqual(comparison["commonClipIds"], ["D02", "D03"])
        self.assertEqual(comparison["contributingRecordingSessions"], 2)
        weighted = comparison["sessionWeightedMetrics"]
        self.assertEqual(weighted["TRACKER_MIL"]["meanNormalizedCenterError"], 0.3)
        self.assertEqual(weighted["SUPERVISOR_MIL_FLOW"]["meanNormalizedCenterError"], 0.2)
        self.assertEqual(
            weighted["deltaSupervisorMinusBaseline"]["meanNormalizedCenterError"], -0.1)

    def test_sealed_access_denial_occurs_before_manifest_or_pixel_read(self):
        anchor_path, _ = self.create_anchor()
        initialization = preparer.build_initialization_from_anchor(
            self.manifest_path, anchor_path, self.dataset_path,
            self.ledger_path, "synthetic-test", "clip-01")
        sealed = copy.deepcopy(self.dataset)
        sealed["clips"][0]["split"] = "SEALED_DEVELOPMENT_EVALUATION"
        sealed["assignment"]["sha256"] = contracts.split_assignment_sha256(sealed)
        sealed_path = self.base / "sealed-dataset.json"
        sealed_path.write_bytes(encode(sealed))
        initialization["datasetContext"]["split"] = "SEALED_DEVELOPMENT_EVALUATION"
        initialization["datasetContext"]["sourceDatasetRegistrySha256"] = contracts.sha256_file(sealed_path)
        initialization_path = self.base / "sealed-initialization.json"
        initialization_path.write_bytes(encode(initialization))
        ledger = self.base / "sealed-ledger.json"
        with self.assertRaisesRegex(ValueError, "unseal authorization"):
            runner.build_predictions(self.base / "missing-manifest.json",
                                     self.base / "missing-initialization.json",
                                     "fixed_image", 1, 1, sealed_path, ledger, "synthetic-test")
        document, _ = contracts.read_json(ledger)
        self.assertEqual(document["events"][-1]["decision"], "DENIED")
        contracts.authorize_clip_operation(
            sealed_path, ledger, clip_id="clip-01", actor="synthetic-test",
            operation="FINAL_EVALUATION", retuning=True)
        contaminated, _ = contracts.read_json(ledger)
        self.assertEqual(contaminated["independenceStatus"], "CONTAMINATED_FOR_TUNING")

    def test_secure_reader_rejects_traversal_hardlinks_and_open_races(self):
        safe_root = self.base / "safe-root"
        safe_root.mkdir()
        outside = self.base / "outside.json"
        outside.write_bytes(b'{"outside":true}')
        traversal = safe_root / ".." / outside.name
        with self.assertRaisesRegex(ValueError, "escapes its allowed root"):
            contracts.secure_read_bytes(traversal, allowed_root=safe_root)
        with self.assertRaisesRegex(ValueError, "escapes its allowed root"):
            contracts.secure_hash_file(traversal, allowed_root=safe_root)

        original = safe_root / "original.json"
        alias = safe_root / "alias.json"
        original.write_bytes(b'{"safe":true}')
        os.link(original, alias)
        with self.assertRaisesRegex(ValueError, "Hardlinked artifacts"):
            contracts.secure_read_bytes(alias, allowed_root=safe_root)
        with self.assertRaisesRegex(ValueError, "Hardlinked artifacts"):
            contracts.secure_hash_file(alias, allowed_root=safe_root)

        victim = safe_root / "victim.json"
        replacement = safe_root / "replacement.json"
        victim.write_bytes(b'{"version":1}')
        replacement.write_bytes(b'{"version":2}')
        real_open = os.open
        swapped = False

        def swap_before_open(path, flags, *args):
            nonlocal swapped
            if not swapped and contracts.absolute_local_path(path) == victim:
                swapped = True
                os.replace(replacement, victim)
            return real_open(path, flags, *args)

        with mock.patch.object(contracts.os, "open", side_effect=swap_before_open):
            with self.assertRaisesRegex(ValueError, "changed between inspection and open"):
                contracts.secure_read_bytes(victim, allowed_root=safe_root)

        hash_victim = safe_root / "hash-victim.bin"
        hash_replacement = safe_root / "hash-replacement.bin"
        hash_victim.write_bytes(b"first")
        hash_replacement.write_bytes(b"second")
        hash_swapped = False

        def swap_before_hash_open(path, flags, *args):
            nonlocal hash_swapped
            if not hash_swapped and contracts.absolute_local_path(path) == hash_victim:
                hash_swapped = True
                os.replace(hash_replacement, hash_victim)
            return real_open(path, flags, *args)

        with mock.patch.object(contracts.os, "open", side_effect=swap_before_hash_open):
            with self.assertRaisesRegex(ValueError, "changed between inspection and open"):
                contracts.secure_hash_file(hash_victim, allowed_root=safe_root)

    def test_preinspection_intake_is_separate_verified_and_fail_closed(self):
        source_root = self.base / "authorized-media"
        source_root.mkdir()
        source_path = source_root / "synthetic-video.mp4"
        source_bytes = (b"synthetic-not-a-real-video\x00" * 4096) + b"end"
        source_path.write_bytes(source_bytes)
        intake_path = self.base / "intake.json"
        intake_ledger_path = self.base / "intake-ledger.json"
        result = contracts.register_intake(
            source_root=source_root, relative_path=source_path.name,
            intake_path=intake_path, ledger_path=intake_ledger_path,
            intake_id="intake-synthetic-01", provisional_video_id="video-synthetic-01",
            provisional_clip_id="clip-synthetic-01", correlation_group_id="group-synthetic",
            actor="synthetic-operator", confirmation_reference="synthetic-confirmation",
            origin_statement="Synthetic fixture explicitly authorized for local tests.",
            authorization_id="synthetic-authorization",
            declared_related_media=["historical-pilot.mp4", "related-candidate.mp4"],
            registered_at=dt.datetime(2026, 10, 16, 12, tzinfo=dt.timezone.utc))
        intake, _ = contracts.read_json(intake_path)
        ledger, _ = contracts.read_json(intake_ledger_path)
        contracts.validate_intake_with_ledger(intake, ledger)
        contracts.verify_intake_source(intake)
        self.assertEqual(intake["version"], contracts.INTAKE_VERSION)
        self.assertEqual(intake["lifecycle"]["status"], "PENDING_CONTENT_INSPECTION")
        self.assertEqual(intake["assignment"]["status"], "PRELIMINARY_NOT_FROZEN")
        self.assertTrue(all(value is None for value in intake["unknownContent"].values()))
        self.assertEqual(intake["source"]["sourceVideoSha256"],
                         hashlib.sha256(source_bytes).hexdigest())
        self.assertEqual(result["intakeSha256"], contracts.sha256_file(intake_path))
        self.assertEqual(result["ledgerSha256"], contracts.sha256_file(intake_ledger_path))
        with self.assertRaises(ValueError):
            contracts.validate_dataset(intake)
        with self.assertRaises(ValueError):
            contracts.validate_ledger(ledger)

        tampered = copy.deepcopy(intake)
        tampered["source"]["sourceVideoSha256"] = "9" * 64
        tampered["integrity"]["payloadSha256"] = contracts.intake_payload_sha256(tampered)
        with self.assertRaisesRegex(ValueError, "binding"):
            contracts.validate_intake_with_ledger(tampered, ledger)
        promoted = copy.deepcopy(intake)
        promoted["lifecycle"]["status"] = "EVALUATION_READY"
        promoted["integrity"]["payloadSha256"] = contracts.intake_payload_sha256(promoted)
        with self.assertRaisesRegex(ValueError, "lifecycle"):
            contracts.validate_intake(promoted)

        source_path.write_bytes(source_bytes + b"changed")
        with self.assertRaisesRegex(ValueError, "no longer matches"):
            contracts.verify_intake_source(intake)

        blocked_intake = self.base / "existing-intake.json"
        blocked_intake.write_text("preserve", encoding="utf-8")
        with mock.patch.object(contracts, "secure_hash_file") as secure_hash:
            with self.assertRaisesRegex(FileExistsError, "overwrite"):
                contracts.register_intake(
                    source_root=source_root, relative_path=source_path.name,
                    intake_path=blocked_intake, ledger_path=self.base / "unused-ledger.json",
                    intake_id="blocked-intake", provisional_video_id="blocked-video",
                    provisional_clip_id="blocked-clip", correlation_group_id="blocked-group",
                    actor="synthetic-operator", confirmation_reference="blocked-confirmation",
                    origin_statement="This operation must fail before media access.",
                    authorization_id="blocked-authorization",
                    declared_related_media=["related.mp4"])
            secure_hash.assert_not_called()

    def test_private_outputs_inside_repository_are_rejected_before_media_access(self):
        source_root = self.base / "authorized-media-for-output-boundary"
        source_root.mkdir()
        source_path = source_root / "synthetic-video.mp4"
        source_path.write_bytes(b"synthetic-private-output-boundary")

        with tempfile.TemporaryDirectory(dir=ROOT) as repository_output_dir:
            output_root = pathlib.Path(repository_output_dir)
            intake_path = output_root / "intake.json"
            ledger_path = output_root / "intake-ledger.json"
            with mock.patch.object(
                    contracts, "secure_hash_file",
                    wraps=contracts.secure_hash_file) as secure_hash:
                with self.assertRaisesRegex(ValueError, "outside the Git repository"):
                    contracts.register_intake(
                        source_root=source_root, relative_path=source_path.name,
                        intake_path=intake_path, ledger_path=ledger_path,
                        intake_id="blocked-repository-intake",
                        provisional_video_id="blocked-repository-video",
                        provisional_clip_id="blocked-repository-clip",
                        correlation_group_id="blocked-repository-group",
                        actor="synthetic-operator",
                        confirmation_reference="synthetic-confirmation",
                        origin_statement="Synthetic fixture for output-boundary testing.",
                        authorization_id="synthetic-authorization",
                        declared_related_media=["synthetic-related.mp4"])
                secure_hash.assert_not_called()
            self.assertFalse(intake_path.exists())
            self.assertFalse(ledger_path.exists())

            with self.assertRaisesRegex(ValueError, "outside the Git repository"):
                anchor_tool.validate_paths(
                    output_root / "anchor.json",
                    output_root / "anchor.draft.json",
                    [self.dataset_path, self.manifest_path])

            access_ledger_path = output_root / "access-ledger.json"
            with self.assertRaisesRegex(ValueError, "outside the Git repository"):
                contracts.append_ledger_event(
                    access_ledger_path, self.dataset,
                    actor="synthetic-operator", clip_id="clip-01",
                    operation="RUNNER_INFERENCE", decision="AUTHORIZED",
                    reason="Synthetic output-boundary test.")
            self.assertFalse(access_ledger_path.exists())

    def test_invalid_intake_metadata_is_rejected_before_media_access(self):
        source_root = self.base / "intake-invalid-metadata-source"
        source_root.mkdir()
        (source_root / "synthetic.mp4").write_bytes(b"synthetic-media-never-read")
        with mock.patch.object(
                contracts, "secure_hash_file",
                side_effect=AssertionError("media was accessed before metadata validation")) as reader:
            with self.assertRaisesRegex(ValueError, "declared related media"):
                contracts.register_intake(
                    source_root=source_root, relative_path="synthetic.mp4",
                    intake_path=self.base / "invalid-metadata-intake.json",
                    ledger_path=self.base / "invalid-metadata-ledger.json",
                    intake_id="invalid-metadata-intake", provisional_video_id="invalid-video",
                    provisional_clip_id="invalid-clip", correlation_group_id="invalid-group",
                    actor="synthetic-operator", confirmation_reference="synthetic-confirmation",
                    origin_statement="Synthetic fixture with invalid related-media metadata.",
                    authorization_id="synthetic-authorization",
                    declared_related_media=[""])
            reader.assert_not_called()

    def test_intake_cli_registers_and_validates_synthetic_media(self):
        source_root = self.base / "cli-authorized-media"
        source_root.mkdir()
        (source_root / "fixture.mp4").write_bytes(b"synthetic-cli-media" * 1024)
        intake_path = self.base / "cli-intake.json"
        ledger_path = self.base / "cli-ledger.json"
        validator = ROOT / "scripts/validate-multiclip-tracking-dataset-offline.py"
        register = subprocess.run([
            sys.executable, str(validator), "register-intake",
            "--source-root", str(source_root), "--relative-path", "fixture.mp4",
            "--intake", str(intake_path), "--ledger", str(ledger_path),
            "--intake-id", "intake-cli-01", "--video-id", "video-cli-01",
            "--clip-id", "clip-cli-01", "--correlation-group-id", "group-cli",
            "--actor", "synthetic-operator", "--confirmation-reference", "synthetic-cli",
            "--origin-statement", "Synthetic fixture authorized for CLI integration.",
            "--authorization-id", "synthetic-cli-auth",
            "--related-media", "historical-pilot.mp4",
        ], capture_output=True, text=True, check=False)
        self.assertEqual(register.returncode, 0, register.stderr or register.stdout)
        validation = subprocess.run([
            sys.executable, str(validator), "validate-intake", "--intake", str(intake_path),
            "--ledger", str(ledger_path), "--verify-source",
        ], capture_output=True, text=True, check=False)
        self.assertEqual(validation.returncode, 0, validation.stderr or validation.stdout)
        self.assertTrue(json.loads(validation.stdout)["sourceVerified"])

    @unittest.skipUnless(os.name == "nt", "Windows junction semantics")
    def test_secure_reader_rejects_windows_junction_components(self):
        target = self.base / "junction-target"
        target.mkdir()
        (target / "artifact.json").write_bytes(b'{"synthetic":true}')
        junction = self.base / "junction"
        created = subprocess.run(
            ["cmd", "/d", "/c", "mklink", "/J", str(junction), str(target)],
            capture_output=True, text=True, check=False)
        if created.returncode != 0:
            self.skipTest("Windows junction creation is unavailable in this environment")
        try:
            with self.assertRaisesRegex(ValueError, "reparse path component"):
                contracts.secure_read_bytes(junction / "artifact.json", allowed_root=self.base)
            with self.assertRaisesRegex(ValueError, "reparse path component"):
                contracts.secure_hash_file(junction / "artifact.json", allowed_root=self.base)
        finally:
            os.rmdir(junction)

    def test_sealed_aggregate_denies_before_indirect_result_read(self):
        sealed = copy.deepcopy(self.dataset)
        sealed["clips"][0]["split"] = "SEALED_DEVELOPMENT_EVALUATION"
        sealed["assignment"]["sha256"] = contracts.split_assignment_sha256(sealed)
        sealed_path = self.base / "sealed-aggregate-dataset.json"
        sealed_path.write_bytes(encode(sealed))
        with self.assertRaisesRegex(ValueError, "unseal authorization"):
            aggregator.build_aggregate(
                sealed_path, [("clip-01", self.base / "missing-sealed-report.json")],
                self.base / "sealed-aggregate-ledger.json", "synthetic-test", None)

    def test_sealed_preparer_and_supervisor_gate_before_artifact_reads(self):
        sealed = copy.deepcopy(self.dataset)
        sealed["clips"][0]["split"] = "SEALED_DEVELOPMENT_EVALUATION"
        sealed["assignment"]["sha256"] = contracts.split_assignment_sha256(sealed)
        sealed_path = self.base / "sealed-preflight-dataset.json"
        sealed_path.write_bytes(encode(sealed))
        ledger = self.base / "sealed-preflight-ledger.json"
        with self.assertRaisesRegex(ValueError, "unseal authorization"):
            preparer.build_initialization_from_anchor(
                self.base / "missing-manifest.json", self.base / "missing-anchor.json",
                sealed_path, ledger, "synthetic-test", "clip-01")
        with self.assertRaisesRegex(ValueError, "unseal authorization"):
            supervisor.build_supervisor(
                self.base / "missing-manifest.json", self.base / "missing-initialization.json",
                self.base / "missing-primary.json", self.base / "missing-verifier.json",
                sealed_path, ledger, "synthetic-test", None, "clip-01",
                supervisor.RISK_CONFIG_VERSION)

    def test_cross_split_correlation_and_hash_tampering_are_rejected(self):
        invalid = copy.deepcopy(self.dataset)
        second_video = copy.deepcopy(invalid["videos"][0])
        second_video.update({"videoId": "video-02", "sourceVideoSha256": "9" * 64,
                             "recordingSessionId": "session-02"})
        invalid["videos"].append(second_video)
        second_clip = copy.deepcopy(invalid["clips"][0])
        second_clip.update({"clipId": "clip-02", "videoId": "video-02",
                            "split": "SEALED_DEVELOPMENT_EVALUATION"})
        second_clip["lineage"]["sourceVideoSha256"] = "9" * 64
        invalid["clips"].append(second_clip)
        invalid["assignment"]["sha256"] = contracts.split_assignment_sha256(invalid)
        with self.assertRaisesRegex(ValueError, "correlation group"):
            contracts.validate_dataset(invalid)
        tampered = copy.deepcopy(self.dataset)
        tampered["assignment"]["sha256"] = "8" * 64
        with self.assertRaisesRegex(ValueError, "assignment"):
            contracts.validate_dataset(tampered)

    def test_runner_has_no_later_human_gold_input(self):
        source = (ROOT / "scripts/run-trajectory-trackers-offline.py").read_text(encoding="utf-8")
        self.assertNotIn("--trajectory-gold", source)
        self.assertNotIn("--coach-gold", source)


if __name__ == "__main__":
    unittest.main()
