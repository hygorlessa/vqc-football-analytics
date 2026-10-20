#!/usr/bin/env python3
"""Aggregate frozen VQC multiclip tracking reports without pseudo-replication."""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import io
import importlib.util
import json
import math
import pathlib
import statistics
import sys

REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[1]
VERSION = "VQC-7.3.4-MULTICLIP-TRACKING-AGGREGATE-01"
REPORT_VERSION = "VQC-7.3.4-MULTICLIP-TRACKING-BENCHMARK-01"
STRATIFIED_REPORT_VERSION = "VQC-7.3.4-MULTICLIP-TRACKING-BENCHMARK-02"
CALIBRATION_REPORT_VERSION = "VQC-7.3.4-TRAJECTORY-CALIBRATION-BENCHMARK-01"


def load_contracts():
    path = pathlib.Path(__file__).with_name("multiclip_tracking_dataset.py")
    spec = importlib.util.spec_from_file_location("vqc_multiclip_aggregate_contracts", path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load local multiclip contracts")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


contracts = load_contracts()


def mean(values):
    finite = [float(value) for value in values
              if value is not None and math.isfinite(float(value))]
    return round(statistics.fmean(finite), 8) if finite else None


def validate_output(path: pathlib.Path, suffix: str) -> pathlib.Path:
    resolved = contracts.absolute_local_path(path)
    contracts._assert_no_reparse_components(resolved.parent)
    if resolved.suffix.lower() != suffix or not resolved.parent.is_dir() or resolved.exists():
        raise ValueError(f"Output must be a new {suffix} path in an existing directory")
    try:
        resolved.relative_to(REPOSITORY_ROOT)
    except ValueError:
        return resolved
    raise ValueError("Aggregate reports must remain outside the Git repository")


def parse_report_argument(value: str) -> tuple[str, pathlib.Path]:
    clip_id, separator, path = value.partition("=")
    if not separator or not clip_id or not path:
        raise argparse.ArgumentTypeError("--report must use CLIP_ID=PATH")
    return clip_id, pathlib.Path(path)


def unwrap_benchmark_report(document: dict) -> tuple[dict, str, str]:
    """Return the metric payload while preserving its immutable container lineage."""
    version = document.get("version") if isinstance(document, dict) else None
    if version in (REPORT_VERSION, STRATIFIED_REPORT_VERSION):
        return document, version, "DOCUMENT_ROOT"
    if version != CALIBRATION_REPORT_VERSION:
        raise ValueError("Unsupported multiclip benchmark report container")

    calibration_module = pathlib.Path(__file__).with_name(
        "evaluate-trajectory-calibration-offline.py")
    spec = importlib.util.spec_from_file_location(
        "vqc_multiclip_calibration_report_validator", calibration_module)
    if spec is None or spec.loader is None:
        raise RuntimeError("Unable to load calibration benchmark validator")
    validator = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(validator)
    validator.validate_report(document)
    core = document["coreBenchmark"]
    if (document["datasetContext"] != core.get("datasetContext") or
            document["sourceManifestSha256"] != core.get("sourceManifestSha256") or
            document["sourceTrajectoryGoldSha256"] !=
            core.get("sourceTrajectoryGoldSha256") or
            document["sourceInitializationSha256"] !=
            core.get("sourceInitializationSha256")):
        raise ValueError("Calibration wrapper and core benchmark lineage mismatch")
    return core, version, "coreBenchmark"


def validate_append_only_registry_snapshot(source: dict, current: dict, clip_id: str) -> None:
    """Prove that a historical registry entry was only carried forward, not rewritten."""
    frozen_semantics = (
        "policyVersion", "policySha256", "thresholdsVersion", "thresholdsSha256",
        "trackingConfigurationVersion", "trackingConfigurationSha256",
    )
    if (source["datasetId"] != current["datasetId"] or
            source["datasetSplit"] != current["datasetSplit"] or
            source["purpose"] != current["purpose"] or
            source["selectionProtocolVersion"] != current["selectionProtocolVersion"] or
            source["sealedPolicy"] != current["sealedPolicy"] or
            any(source["frozenEvaluation"][key] != current["frozenEvaluation"][key]
                for key in frozen_semantics)):
        raise ValueError("Historical registry policy differs from the current registry")
    current_videos = {item["videoId"]: item for item in current["videos"]}
    current_clips = {item["clipId"]: item for item in current["clips"]}
    source_clip = next((item for item in source["clips"] if item["clipId"] == clip_id), None)
    if source_clip is None:
        raise ValueError("Historical registry does not contain report clip: " + clip_id)
    source_video = next((item for item in source["videos"]
                         if item["videoId"] == source_clip["videoId"]), None)
    if (source_video is None or current_clips.get(clip_id) != source_clip or
            current_videos.get(source_video["videoId"]) != source_video):
        raise ValueError("Clip or video changed since its source registry snapshot")


def validate_report(report: dict, clip: dict, dataset: dict, registry_sha: str) -> None:
    if (report.get("version") not in (REPORT_VERSION, STRATIFIED_REPORT_VERSION) or
            report.get("datasetSplit") != "DEVELOPMENT" or
            report.get("frame0ExcludedFromAccuracy") is not True or
            report.get("automaticTacticalApproval") is not False or
            report.get("canUseInTacticalAnalysis") is not False):
        raise ValueError("Report is not an eligible multiclip benchmark result")
    if report.get("version") == STRATIFIED_REPORT_VERSION:
        policy = report.get("referencePolicy")
        counts = report.get("goldReferenceCounts")
        if (not isinstance(policy, dict) or
                policy.get("primaryAccuracyStratum") != "INDEPENDENT_MANUAL" or
                policy.get("secondaryDiagnosticStratum") != "CONFIRMED_REPEAT" or
                policy.get("combinedAccuracyPublished") is not False or
                not isinstance(counts, dict) or
                not isinstance(report.get("operationalCoverage"), list) or
                not isinstance(report.get("confirmedRepeatDiagnostics"), dict)):
            raise ValueError("Stratified report is missing reference-separation guarantees")
    context = report.get("datasetContext")
    expected_context = {
        "datasetId": dataset["datasetId"],
        "videoId": clip["videoId"],
        "clipId": clip["clipId"],
        "correlationGroupId": clip["correlationGroupId"],
        "split": clip["split"],
        "sourceDatasetRegistrySha256": registry_sha,
    }
    if context != expected_context:
        raise ValueError("Report dataset context does not match frozen registry")
    if report.get("sourceManifestSha256") != clip["lineage"]["denseManifestSha256"]:
        raise ValueError("Report manifest hash does not match frozen clip lineage")
    observations = report.get("observations")
    if not isinstance(observations, list) or not observations:
        raise ValueError("Report has no observation metrics")
    if not isinstance(report.get("athletes"), list) or not isinstance(report.get("frames"), list):
        raise ValueError("Report is missing athlete/frame metric slices")
    seen = set()
    for row in observations:
        required = {"algorithm", "repetition", "athleteId", "frameIndex", "humanState",
                    "predictionState", "referencePointSemantics", "centerErrorPx",
                    "normalizedCenterError", "compensatedCenterErrorPx",
                    "compensatedDisplacementErrorPx", "identitySwitchSuspicion"}
        if not isinstance(row, dict) or not required.issubset(row):
            raise ValueError("Malformed observation metric")
        if report.get("version") == STRATIFIED_REPORT_VERSION:
            provenance = {"referenceObservationMethod", "referenceIndependentObservation",
                          "referenceSourceFrameIndex", "referenceStratum"}
            if not provenance.issubset(row):
                raise ValueError("Stratified observation is missing reference provenance")
        key = (row["algorithm"], row["repetition"], row["athleteId"], row["frameIndex"])
        if key in seen or row["frameIndex"] == 0:
            raise ValueError("Duplicate opportunity or frame 0 found in accuracy observations")
        seen.add(key)


def opportunity_rows(report: dict, algorithm: str) -> dict[tuple[str, int], list[dict]]:
    grouped: dict[tuple[str, int], list[dict]] = {}
    for row in report["observations"]:
        if row["algorithm"] != algorithm or row["referencePointSemantics"] != "TORSO_CENTER":
            continue
        if (report.get("version") == STRATIFIED_REPORT_VERSION and
                row.get("referenceStratum") != "INDEPENDENT_MANUAL"):
            continue
        grouped.setdefault((row["athleteId"], row["frameIndex"]), []).append(row)
    return grouped


def summarize_algorithm(report: dict, algorithm: str) -> dict:
    grouped = opportunity_rows(report, algorithm)
    repetitions = sorted({row["repetition"] for rows in grouped.values() for row in rows})
    total_trials = len(grouped) * len(repetitions)
    covered_rows = [row for rows in grouped.values() for row in rows
                    if row["predictionState"] == "TRACKED" and
                    row["normalizedCenterError"] is not None]
    state_count = lambda state: sum(row["predictionState"] == state
                                    for rows in grouped.values() for row in rows)
    perf = [row for row in report.get("runs", []) if row.get("algorithm") == algorithm]
    return {
        "algorithm": algorithm,
        "humanMeasurableOpportunities": len(grouped),
        "repetitions": len(repetitions),
        "trialCount": total_trials,
        "trackedTrials": len(covered_rows),
        "coverage": round(len(covered_rows) / total_trials, 8) if total_trials else None,
        "abstainedTrials": state_count("ABSTAINED"),
        "lostTrials": state_count("LOST"),
        "uncertainTrials": state_count("UNCERTAIN"),
        "meanCenterErrorPx": mean(row["centerErrorPx"] for row in covered_rows),
        "meanNormalizedCenterError": mean(row["normalizedCenterError"] for row in covered_rows),
        "meanCompensatedCenterErrorPx": mean(
            row["compensatedCenterErrorPx"] for row in covered_rows),
        "meanCompensatedDisplacementErrorPx": mean(
            row["compensatedDisplacementErrorPx"] for row in covered_rows),
        "identitySwitchSuspicions": sum(bool(row["identitySwitchSuspicion"])
                                         for rows in grouped.values() for row in rows),
        "meanWallTimeSeconds": mean(row.get("wallTimeSeconds") for row in perf),
        "meanProcessCpuSeconds": mean(row.get("processCpuSeconds") for row in perf),
        "peakWorkingSetBytes": max((row.get("peakWorkingSetBytes") or 0 for row in perf),
                                    default=None),
    }


def common_opportunities(report: dict, algorithms: list[str]) -> list[dict]:
    grouped = {algorithm: opportunity_rows(report, algorithm) for algorithm in algorithms}
    if not grouped:
        return []
    common = set.intersection(*(set(rows) for rows in grouped.values()))
    comparable = [key for key in common if all(
        any(row["normalizedCenterError"] is not None for row in grouped[algorithm][key])
        for algorithm in algorithms)]
    return [{
        "algorithm": algorithm,
        "opportunities": len(comparable),
        "meanNormalizedCenterError": mean(
            row["normalizedCenterError"]
            for key in comparable for row in grouped[algorithm][key]),
        "meanCompensatedDisplacementErrorPx": mean(
            row["compensatedDisplacementErrorPx"]
            for key in comparable for row in grouped[algorithm][key]),
    } for algorithm in algorithms]


def grouped_summary(rows: list[dict], scope_id: str, group_count: int) -> list[dict]:
    algorithms = sorted({row["algorithm"] for row in rows})
    result = []
    for algorithm in algorithms:
        selected = [row for row in rows if row["algorithm"] == algorithm]
        result.append({
            "scopeId": scope_id,
            "algorithm": algorithm,
            # Inputs are already collapsed to one row per upstream unit and
            # algorithm. An algorithm absent from a clip/group/session cannot
            # be credited as a contributing unit merely because another
            # algorithm was evaluated there.
            "contributingUnits": len(selected),
            "meanCoverage": mean(row["coverage"] for row in selected),
            "meanNormalizedCenterError": mean(row["meanNormalizedCenterError"] for row in selected),
            "meanCompensatedDisplacementErrorPx": mean(
                row["meanCompensatedDisplacementErrorPx"] for row in selected),
            "meanWallTimeSeconds": mean(row["meanWallTimeSeconds"] for row in selected),
            "meanProcessCpuSeconds": mean(row["meanProcessCpuSeconds"] for row in selected),
        })
    return result


def paired_supervisor_comparison(clip_metrics: list[dict], baseline: str) -> dict | None:
    supervisor = "SUPERVISOR_MIL_FLOW"
    by_algorithm = {
        algorithm: {row["clipId"]: row for row in clip_metrics
                    if row["algorithm"] == algorithm}
        for algorithm in (supervisor, baseline)
    }
    common_clips = sorted(set(by_algorithm[supervisor]) & set(by_algorithm[baseline]))
    if not common_clips:
        return None
    fields = ("coverage", "meanNormalizedCenterError",
              "meanCompensatedDisplacementErrorPx", "meanWallTimeSeconds")
    grouped: dict[tuple[str, str], list[str]] = {}
    for clip_id in common_clips:
        row = by_algorithm[supervisor][clip_id]
        grouped.setdefault((row["recordingSessionId"], row["correlationGroupId"]), []).append(
            clip_id)
    group_rows = []
    for (session_id, group_id), clip_ids in sorted(grouped.items()):
        item = {"recordingSessionId": session_id, "correlationGroupId": group_id}
        for algorithm in (supervisor, baseline):
            selected = [by_algorithm[algorithm][clip_id] for clip_id in clip_ids]
            item[algorithm] = {field: mean(row[field] for row in selected) for field in fields}
        group_rows.append(item)
    session_rows = []
    for session_id in sorted({row["recordingSessionId"] for row in group_rows}):
        groups = [row for row in group_rows if row["recordingSessionId"] == session_id]
        item = {"recordingSessionId": session_id,
                "contributingCorrelationGroups": len(groups)}
        for algorithm in (supervisor, baseline):
            item[algorithm] = {field: mean(row[algorithm][field] for row in groups)
                               for field in fields}
        item["deltaSupervisorMinusBaseline"] = {
            field: (round(item[supervisor][field] - item[baseline][field], 8)
                    if item[supervisor][field] is not None and
                    item[baseline][field] is not None else None)
            for field in fields
        }
        session_rows.append(item)
    overall = {}
    for algorithm in (supervisor, baseline):
        overall[algorithm] = {
            field: mean(row[algorithm][field] for row in session_rows) for field in fields
        }
    overall["deltaSupervisorMinusBaseline"] = {
        field: (round(overall[supervisor][field] - overall[baseline][field], 8)
                if overall[supervisor][field] is not None and
                overall[baseline][field] is not None else None)
        for field in fields
    }
    return {
        "supervisorAlgorithm": supervisor, "baselineAlgorithm": baseline,
        "commonClipIds": common_clips,
        "contributingCorrelationGroups": len(group_rows),
        "contributingRecordingSessions": len(session_rows),
        "sessionMetrics": session_rows, "sessionWeightedMetrics": overall,
    }


def build_aggregate(dataset_path: pathlib.Path, report_specs: list[tuple[str, pathlib.Path]],
                    ledger_path: pathlib.Path, actor: str,
                    authorization_path: pathlib.Path | None,
                    source_registry_specs: list[tuple[str, pathlib.Path]] | None = None
                    ) -> tuple[dict, list[dict]]:
    dataset, registry_raw = contracts.read_json(dataset_path)
    contracts.validate_dataset(dataset)
    registry_sha = contracts.sha256_bytes(registry_raw)
    clips = {clip["clipId"]: clip for clip in dataset["clips"]}
    videos = {video["videoId"]: video for video in dataset["videos"]}
    if len({clip_id for clip_id, _ in report_specs}) != len(report_specs):
        raise ValueError("Each clip may have only one benchmark report")
    source_registry_specs = source_registry_specs or []
    if len({clip_id for clip_id, _ in source_registry_specs}) != len(source_registry_specs):
        raise ValueError("Each clip may have only one source registry snapshot")
    source_registries = dict(source_registry_specs)
    report_ids = {clip_id for clip_id, _ in report_specs}
    if not set(source_registries).issubset(report_ids):
        raise ValueError("Source registry provided for a clip without a report")
    selected_clips = []
    for clip_id, _ in report_specs:
        clip = clips.get(clip_id)
        if clip is None:
            raise ValueError("Unknown report clip ID: " + clip_id)
        selected_clips.append(clip)
    splits = {clip["split"] for clip in selected_clips}
    if len(splits) != 1:
        raise ValueError("One aggregate may not mix dataset splits")

    loaded = []
    for clip_id, path in report_specs:
        # Fail closed before opening a sealed benchmark result.
        contracts.authorize_clip_operation(
            dataset_path, ledger_path, clip_id=clip_id, actor=actor,
            operation="AGGREGATION", authorization_path=authorization_path)
        document, raw = contracts.read_json(path)
        report, container_version, metric_payload = unwrap_benchmark_report(document)
        source_registry_path = source_registries.get(clip_id, dataset_path)
        if source_registry_path == dataset_path:
            source_dataset, source_registry_sha = dataset, registry_sha
        else:
            source_dataset, source_registry_raw = contracts.read_json(source_registry_path)
            contracts.validate_dataset(source_dataset)
            source_registry_sha = contracts.sha256_bytes(source_registry_raw)
            validate_append_only_registry_snapshot(source_dataset, dataset, clip_id)
        source_clip = next((item for item in source_dataset["clips"]
                            if item["clipId"] == clip_id), None)
        if source_clip is None:
            raise ValueError("Unknown report clip ID in source registry: " + clip_id)
        validate_report(report, source_clip, source_dataset, source_registry_sha)
        loaded.append((clips[clip_id], report, contracts.sha256_bytes(raw), path.name,
                       container_version, metric_payload, source_registry_path.name,
                       source_registry_sha))

    algorithm_sets = [
        {row["algorithm"] for row in report["observations"]}
        for _, report, *_ in loaded
    ]
    common_algorithms = sorted(set.intersection(*algorithm_sets)) if algorithm_sets else []
    clip_metrics = []
    athlete_metrics = []
    frame_metrics = []
    common = []
    report_inputs = []
    for (clip, report, report_sha, name, container_version, metric_payload,
         source_registry_name, source_registry_sha) in loaded:
        algorithms = sorted({row["algorithm"] for row in report["observations"]})
        summaries = [summarize_algorithm(report, algorithm) for algorithm in algorithms]
        video = videos[clip["videoId"]]
        for row in summaries:
            row.update({
                "clipId": clip["clipId"],
                "recordingSessionId": video["recordingSessionId"],
                "correlationGroupId": clip["correlationGroupId"],
                "cameraView": clip["camera"]["view"],
                "cameraMotionTags": clip["camera"]["motionTags"],
            })
        clip_metrics.extend(summaries)
        athlete_metrics.extend({**row, "clipId": clip["clipId"],
                                "recordingSessionId": video["recordingSessionId"],
                                "cameraView": clip["camera"]["view"]}
                               for row in report.get("athletes", []))
        frame_metrics.extend({**row, "clipId": clip["clipId"],
                              "recordingSessionId": video["recordingSessionId"],
                              "cameraView": clip["camera"]["view"]}
                             for row in report.get("frames", []))
        common.append({"clipId": clip["clipId"],
                       "metrics": common_opportunities(report, common_algorithms)})
        report_inputs.append({
            "clipId": clip["clipId"], "fileName": name, "sha256": report_sha,
            "containerVersion": container_version, "metricPayload": metric_payload,
            "sourceRegistryFileName": source_registry_name,
            "sourceRegistrySha256": source_registry_sha,
        })

    # First collapse correlated clips, then sessions. Neither repetitions nor
    # clips from the same correlation group become independent sample units.
    correlation_metrics = []
    correlation_keys = sorted({(row["recordingSessionId"], row["correlationGroupId"])
                               for row in clip_metrics})
    for session_id, group_id in correlation_keys:
        rows = [row for row in clip_metrics if row["recordingSessionId"] == session_id and
                row["correlationGroupId"] == group_id]
        correlation_metrics.extend(grouped_summary(rows, group_id, 1))
    session_metrics = []
    for session_id in sorted({video["recordingSessionId"] for video in videos.values()} &
                             {row["recordingSessionId"] for row in clip_metrics}):
        group_ids = {row["correlationGroupId"] for row in clip_metrics
                     if row["recordingSessionId"] == session_id}
        rows = []
        for row in correlation_metrics:
            if row["scopeId"] in group_ids:
                rows.append({
                    "algorithm": row["algorithm"], "coverage": row["meanCoverage"],
                    "meanNormalizedCenterError": row["meanNormalizedCenterError"],
                    "meanCompensatedDisplacementErrorPx": row["meanCompensatedDisplacementErrorPx"],
                    "meanWallTimeSeconds": row["meanWallTimeSeconds"],
                    "meanProcessCpuSeconds": row["meanProcessCpuSeconds"],
                })
        session_metrics.extend(grouped_summary(rows, session_id, len(group_ids)))
    overall_metrics = grouped_summary([
        {"algorithm": row["algorithm"], "coverage": row["meanCoverage"],
         "meanNormalizedCenterError": row["meanNormalizedCenterError"],
         "meanCompensatedDisplacementErrorPx": row["meanCompensatedDisplacementErrorPx"],
         "meanWallTimeSeconds": row["meanWallTimeSeconds"],
         "meanProcessCpuSeconds": row["meanProcessCpuSeconds"]}
        for row in session_metrics
    ], "ALL_SESSIONS", len({row["scopeId"] for row in session_metrics}))

    camera_metrics = []
    for view in sorted({row["cameraView"] for row in clip_metrics}):
        camera_metrics.extend(grouped_summary(
            [row for row in clip_metrics if row["cameraView"] == view], view,
            len({row["clipId"] for row in clip_metrics if row["cameraView"] == view})))
    session_count = len({row["scopeId"] for row in session_metrics})
    supervisor_comparisons = [comparison for comparison in (
        paired_supervisor_comparison(clip_metrics, baseline)
        for baseline in ("FIXED_CAMERA_STABILIZED", "OPTICAL_FLOW_ROI", "TRACKER_MIL")
    ) if comparison is not None]
    ledger, _ = contracts.read_json(ledger_path)
    contracts.validate_ledger(ledger)
    if (ledger["datasetId"] != dataset["datasetId"] or
            ledger["splitAssignmentSha256"] != dataset["assignment"]["sha256"]):
        raise ValueError("Access ledger does not match frozen dataset assignment")
    ledger_status = ledger["independenceStatus"]
    aggregate = {
        "version": VERSION,
        "datasetSplit": "DEVELOPMENT",
        "purpose": "OFFLINE_MULTICLIP_TRACKING_AGGREGATION_ONLY",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "datasetId": dataset["datasetId"],
        "sourceDatasetRegistrySha256": registry_sha,
        "splitAssignmentSha256": dataset["assignment"]["sha256"],
        "evaluatedSplit": next(iter(splits)),
        "reportInputs": report_inputs,
        "clipMetrics": clip_metrics,
        "athleteMetricsByClip": athlete_metrics,
        "frameMetricsByClip": frame_metrics,
        "correlationGroupMetrics": correlation_metrics,
        "sessionMetrics": session_metrics,
        "overallSessionWeightedMetrics": overall_metrics,
        "commonAlgorithmsAcrossAllClips": common_algorithms,
        "commonOpportunityByClip": common,
        "pairedSupervisorComparisons": supervisor_comparisons,
        "cameraMetrics": camera_metrics,
        "riskCoverage": {
            "status": "NOT_COMPUTED_NO_FROZEN_INFERENCE_RISK_SCORE",
            "requirement": "Future reports must expose a pre-frozen inference-time risk score; evaluation error cannot select abstention thresholds."
        },
        "independence": {
            "repetitionsAreIndependentSamples": False,
            "correlatedClipsAreIndependentSamples": False,
            "analysisUnit": "RECORDING_SESSION",
            "accessLedgerStatus": ledger_status,
            "eligibleAsIndependentSealedEvaluation": (
                next(iter(splits)) == "SEALED_DEVELOPMENT_EVALUATION" and
                ledger_status == "OPENED_ONCE_FOR_EVALUATION"),
            "confidenceIntervals": ("NOT_REPORTED_TOO_FEW_INDEPENDENT_SESSIONS"
                                    if session_count <= 3 else
                                    "NOT_COMPUTED_DESCRIPTIVE_AGGREGATION_ONLY")
        },
        "caveats": [
            "Metrics are descriptive DEVELOPMENT measurements, not tactical validation.",
            "Repeated seeds quantify execution variability and are collapsed within each clip.",
            "Correlated clips are collapsed before session-level aggregation.",
            "No confidence interval is reported for three or fewer independent sessions."
            if session_count <= 3 else
            "This descriptive aggregator does not compute confidence intervals."
        ]
    }
    csv_rows = []
    for scope, rows in (("CLIP", clip_metrics), ("SESSION", session_metrics),
                        ("OVERALL_SESSION_WEIGHTED", overall_metrics), ("CAMERA", camera_metrics)):
        for row in rows:
            csv_rows.append({
                "scope": scope, "scopeId": row.get("clipId", row.get("scopeId")),
                "algorithm": row["algorithm"],
                "coverage": row.get("coverage", row.get("meanCoverage")),
                "meanNormalizedCenterError": row["meanNormalizedCenterError"],
                "meanCompensatedDisplacementErrorPx": row["meanCompensatedDisplacementErrorPx"],
                "meanWallTimeSeconds": row.get("meanWallTimeSeconds"),
                "meanProcessCpuSeconds": row.get("meanProcessCpuSeconds"),
            })
    return aggregate, csv_rows


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", required=True)
    parser.add_argument("--report", action="append", required=True, type=parse_report_argument)
    parser.add_argument("--source-registry", action="append", default=[],
                        type=parse_report_argument,
                        help="Optional CLIP_ID=PATH registry snapshot that originally bound a report")
    parser.add_argument("--access-ledger", required=True)
    parser.add_argument("--actor", required=True)
    parser.add_argument("--unseal-authorization")
    parser.add_argument("--out-json", required=True)
    parser.add_argument("--out-csv", required=True)
    args = parser.parse_args(argv)
    try:
        json_path = validate_output(pathlib.Path(args.out_json), ".json")
        csv_path = validate_output(pathlib.Path(args.out_csv), ".csv")
        document, rows = build_aggregate(
            pathlib.Path(args.dataset), args.report, pathlib.Path(args.access_ledger),
            args.actor, pathlib.Path(args.unseal_authorization)
            if args.unseal_authorization else None, args.source_registry)
        contracts.secure_create_bytes(
            json_path, (json.dumps(document, indent=2, ensure_ascii=False,
                                   allow_nan=False) + "\n").encode("utf-8"))
        csv_output = io.StringIO(newline="")
        writer = csv.DictWriter(csv_output, fieldnames=list(rows[0]) if rows else ["scope"])
        writer.writeheader()
        writer.writerows(rows)
        contracts.secure_create_bytes(csv_path, csv_output.getvalue().encode("utf-8"))
        print(json.dumps({"status": "COMPLETE", "json": str(json_path),
                          "csv": str(csv_path), "clips": len(args.report)}))
        return 0
    except (ValueError, OSError, KeyError, TypeError, json.JSONDecodeError) as error:
        print("Multiclip aggregation failed: " + str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
