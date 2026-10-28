#!/usr/bin/env python3
"""VQC 7.4.0-B: one strictly offline, DEVELOPMENT-only HOG vs YOLOX pilot.

Uses existing detector & paired-benchmark commands, no model downloads,
cloud access, production data, training, or tactical publication.
"""
from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
DETECTOR_SCRIPT = ROOT / "scripts" / "detect-players-offline.py"
PAIRED_SCRIPT = ROOT / "scripts" / "benchmark-detectors-paired-offline.ts"
TSX_CLI = ROOT / "node_modules" / "tsx" / "dist" / "cli.mjs"
PILOT_CONTRACT = "VQC-7.4.0-B-LOCAL-PAIRED-PILOT-01"
SHA_PATTERN = re.compile(r"^[a-f0-9]{64}$")
MAX_JSON = 750_000
MAX_ONNX_BYTES = 500_000_000
MIN_ONNX_BYTES = 500_000


def sha256_path(file: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with file.open("rb") as handle:
        while chunk := handle.read(1 << 20):
            digest.update(chunk)
    return digest.hexdigest()


def read_bounded_json(file: pathlib.Path) -> dict:
    if not file.is_file() or not 20 <= file.stat().st_size <= MAX_JSON:
        raise ValueError("PILOT_INPUT_JSON_SIZE_INVALID")
    parsed = json.loads(file.read_text(encoding="utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("PILOT_INPUT_JSON_OBJECT_REQUIRED")
    return parsed


def load_detector():
    spec = importlib.util.spec_from_file_location("vqc_pilot_detector", DETECTOR_SCRIPT)
    if not spec or not spec.loader:
        raise ValueError("PILOT_DETECTOR_MODULE_UNAVAILABLE")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def preflight(
    manifest_file: pathlib.Path, gold_file: pathlib.Path, model_file: pathlib.Path,
    expected_sha: str, out_dir: pathlib.Path, license_reviewed: bool,
    source_video: pathlib.Path | None = None,
) -> dict:
    """Fail closed before either detector runs and before creating output."""
    if not license_reviewed:
        raise ValueError("PILOT_MODEL_LICENSE_AND_RIGHTS_REVIEW_REQUIRED")
    expected_sha = expected_sha.strip().lower()
    if not SHA_PATTERN.fullmatch(expected_sha):
        raise ValueError("PILOT_MODEL_SHA256_REQUIRED")
    manifest_file = manifest_file.resolve(strict=True)
    gold_file = gold_file.resolve(strict=True)
    model_file = model_file.resolve(strict=True)
    if len({manifest_file, gold_file, model_file}) != 3:
        raise ValueError("PILOT_INPUT_FILE_ALIAS")
    for item in (manifest_file, gold_file, model_file):
        if item == ROOT or ROOT in item.parents:
            raise ValueError("PILOT_PRIVATE_INPUT_MUST_STAY_OUTSIDE_GIT_REPOSITORY")
    if not model_file.is_file() or model_file.suffix.lower() != ".onnx" or not (
        MIN_ONNX_BYTES <= model_file.stat().st_size <= MAX_ONNX_BYTES
    ):
        raise ValueError("PILOT_ONNX_SIZE_OR_EXTENSION_INVALID")
    model_sha = sha256_path(model_file)
    if model_sha != expected_sha:
        raise ValueError("PILOT_ONNX_SHA256_MISMATCH")

    detector = load_detector()
    manifest = detector.read_manifest(manifest_file)
    # The sourceVideo hash is a declared lineage value, not proof that original
    # private MP4 bytes were independently hashed by this program.
    source_sha = manifest.get("sourceVideoSha256")
    if not isinstance(source_sha, str) or not SHA_PATTERN.fullmatch(source_sha.lower()):
        raise ValueError("PILOT_SOURCE_VIDEO_SHA256_MISSING")
    original_media_verified = False
    if source_video is not None:
        source_video = source_video.resolve(strict=True)
        if (
            source_video == ROOT or ROOT in source_video.parents
            or source_video in {manifest_file, gold_file, model_file}
        ):
            raise ValueError("PILOT_SOURCE_VIDEO_MUST_BE_PRIVATE_AND_SEPARATE")
        if not source_video.is_file() or source_video.suffix.lower() not in {".mp4", ".mov", ".mkv"}:
            raise ValueError("PILOT_SOURCE_VIDEO_NOT_A_SUPPORTED_FILE")
        if not 100 <= source_video.stat().st_size <= 20_000_000_000:
            raise ValueError("PILOT_SOURCE_VIDEO_SIZE_OUT_OF_BOUNDS")
        if sha256_path(source_video) != source_sha.lower():
            raise ValueError("PILOT_SOURCE_VIDEO_SHA256_MISMATCH")
        original_media_verified = True
    if manifest.get("automaticMotionApproval") is not False:
        raise ValueError("PILOT_MOTION_GATE_INVALID")
    for frame in manifest["frames"]:
        detector.verified_jpeg(manifest_file.parent, frame)
    gold = read_bounded_json(gold_file)
    if (
        gold.get("version") != "VQC-7.3.3-COACH-GOLD-01"
        or gold.get("datasetSplit") != "DEVELOPMENT"
        or gold.get("provenance") != "HUMAN_COACH_ANNOTATION"
    ):
        raise ValueError("PILOT_DEVELOPMENT_COACH_GOLD_REQUIRED")
    for key in ("snapId", "analysisRunId", "evidenceVersion", "sourceVideoSha256"):
        if gold.get(key) != manifest.get(key):
            raise ValueError("PILOT_GOLD_LINEAGE_MISMATCH")
    if not isinstance(gold.get("reviewerId"), str) or len(gold["reviewerId"]) < 2:
        raise ValueError("PILOT_REVIEWER_ID_MISSING")
    gold_frames = gold.get("frames")
    if not isinstance(gold_frames, list) or len(gold_frames) != len(manifest["frames"]):
        raise ValueError("PILOT_GOLD_FRAME_COVERAGE_INCOMPLETE")
    seen = set()
    for frame in gold_frames:
        if not isinstance(frame, dict):
            raise ValueError("PILOT_GOLD_FRAME_INVALID")
        index = frame.get("frameIndex")
        if not isinstance(index, int) or isinstance(index, bool) or index in seen:
            raise ValueError("PILOT_DUPLICATE_GOLD_FRAME")
        seen.add(index)
        if not 0 <= index < len(manifest["frames"]):
            raise ValueError("PILOT_GOLD_FRAME_INDEX_INVALID")
        original = manifest["frames"][index]
        if (
            frame.get("reviewStatus") != "COACH_REVIEWED"
            or str(frame.get("frameSha256", "")).lower() != original["sha256"].lower()
            or not isinstance(frame.get("timestampSeconds"), (int, float))
            or abs(frame["timestampSeconds"] - original["timestampSeconds"]) > 0.0005
        ):
            raise ValueError("PILOT_GOLD_FRAME_NOT_REVIEWED_OR_MISMATCHED")
    # The TypeScript/Zod benchmark performs the *full* Gold schema validation
    # (individual boxes, copied annotations, IDs) before publishing metrics.
    out_dir = out_dir.expanduser().absolute()
    if out_dir.exists() or out_dir.is_symlink():
        raise ValueError("PILOT_OUTPUT_DIRECTORY_MUST_BE_NEW")
    parent = out_dir.parent.resolve(strict=True)
    if not parent.is_dir():
        raise ValueError("PILOT_OUTPUT_PARENT_NOT_DIRECTORY")
    if parent == ROOT or ROOT in parent.parents:
        raise ValueError("PILOT_OUTPUT_MUST_STAY_OUTSIDE_GIT_REPOSITORY")
    if shutil.which("node") is None or not TSX_CLI.is_file() or not PAIRED_SCRIPT.is_file():
        raise ValueError("PILOT_LOCAL_NODE_DEPENDENCIES_MISSING")
    return {
        "contract": PILOT_CONTRACT,
        "status": "PREFLIGHT_READY_NOT_ACCURACY_CERTIFIED",
        "split": "DEVELOPMENT",
        "snapId": manifest["snapId"],
        "analysisRunId": manifest["analysisRunId"],
        "sourceVideoSha256": source_sha,
        "sourceMediaVerifiedAgainstManifest": original_media_verified,
        "inputHashes": {
            "manifest": sha256_path(manifest_file),
            "coachGold": sha256_path(gold_file),
            "modelONNX": model_sha,
        },
        "frameCount": len(manifest["frames"]),
        "annotationCount": sum(len(frame.get("boxes", [])) for frame in gold_frames
                               if isinstance(frame.get("boxes"), list)),
        "modelBytes": model_file.stat().st_size,
        "canUseInTacticalAnalysis": False,
        "canTrainOrSelectModel": False,
        "canUseInProduction": False,
    }


def execute_pilot(args: argparse.Namespace) -> dict:
    manifest = pathlib.Path(args.manifest).resolve(strict=True)
    gold = pathlib.Path(args.coach_gold).resolve(strict=True)
    model = pathlib.Path(args.model).resolve(strict=True)
    out_dir = pathlib.Path(args.output_dir).expanduser().absolute()
    source_video = pathlib.Path(args.source_video).resolve(strict=True) if args.source_video else None
    ready = preflight(manifest, gold, model, args.model_sha256, out_dir,
                      args.model_license_reviewed, source_video=source_video)
    if args.preflight_only:
        return ready

    out_dir.mkdir(mode=0o700, exist_ok=False)
    hog = out_dir / "baseline-hog.json"
    yolox = out_dir / "challenger-yolox.json"
    report = out_dir / "paired-report.json"
    csv = out_dir / "paired-frames.csv"
    calls = [
        [sys.executable, str(DETECTOR_SCRIPT), "--manifest", str(manifest),
         "--out", str(hog), "--backend", "hog",
         "--min-score", str(args.hog_min_score)],
        [sys.executable, str(DETECTOR_SCRIPT), "--manifest", str(manifest),
         "--out", str(yolox), "--backend", "yolox", "--model", str(model),
         "--input-size", str(args.input_size), "--yolox-head", args.yolox_head,
         "--min-score", str(args.yolox_min_score)],
        ["node", str(TSX_CLI), str(PAIRED_SCRIPT), str(manifest), str(gold),
         str(hog), str(yolox), str(report), "--csv", str(csv)],
    ]
    for i, command in enumerate(calls, start=1):
        try:
            process = subprocess.run(
                command, cwd=ROOT, capture_output=True, text=True,
                timeout=args.timeout_seconds, check=False
            )
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError(f"PILOT_STAGE_{i}_TIMEOUT; partial artifacts remain quarantined") from exc
        if process.returncode != 0:
            raise RuntimeError(
                f"PILOT_STAGE_{i}_FAILED (exit {process.returncode}); "
                "partial artifacts remain quarantined: " + process.stderr[-600:]
            )
    # Prevent a changed local model or Gold/manifest from being certified under
    # the preflight hashes. Both detector arms and final TS benchmark separately
    # revalidate the physical JPEGs, including any late frame-byte changes.
    if source_video is not None and sha256_path(source_video) != ready["sourceVideoSha256"].lower():
        raise ValueError("PILOT_SOURCE_VIDEO_CHANGED_DURING_RUN")
    if sha256_path(model) != ready["inputHashes"]["modelONNX"]:
        raise ValueError("PILOT_MODEL_CHANGED_DURING_RUN")
    if sha256_path(manifest) != ready["inputHashes"]["manifest"] or \
       sha256_path(gold) != ready["inputHashes"]["coachGold"]:
        raise ValueError("PILOT_REFERENCE_CHANGED_DURING_RUN")
    pair = read_bounded_json(report)
    if (
        pair.get("contract") != "VQC-7.4.0-PAIRED-DETECTORS-DEV-01"
        or pair.get("split") != "DEVELOPMENT"
        or pair.get("canUseInTacticalAnalysis") is not False
        or pair.get("canSelectModelAutomatically") is not False
        or pair.get("status") != "DESCRIPTIVE_OFFLINE_NOT_CERTIFIED"
    ):
        raise ValueError("PILOT_COMPARISON_REPORT_UNEXPECTED")
    receipt = {
        **ready,
        "status": "COMPLETED_DEVELOPMENT_PILOT_NOT_CERTIFIED",
        "detectorSettings": {
            "hogMinScore": args.hog_min_score,
            "yoloxMinScore": args.yolox_min_score,
            "yoloxHead": args.yolox_head,
            "yoloxInputSize": args.input_size,
            "iouMatchThreshold": 0.5,
        },
        "outputs": {name: {"file": filename.name, "sha256": sha256_path(filename)}
                    for name, filename in (("hog", hog), ("yolox", yolox),
                                           ("pairedReport", report), ("pairedCsv", csv))},
        "pairedTotals": pair.get("total"),
    }
    # A completion receipt is created ONLY after both detectors and the
    # validated paired comparison fully succeed. Never overwrite old work.
    with (out_dir / "pilot-receipt.json").open("x", encoding="utf-8") as output:
        json.dump(receipt, output, indent=2, allow_nan=False)
        output.write("\n")
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", required=True)
    parser.add_argument("--coach-gold", required=True)
    parser.add_argument("--model", required=True, help="Local licensed YOLOX ONNX; never downloaded")
    parser.add_argument("--source-video", help="Optional local original MP4/MOV/MKV: verify actual file SHA-256 against manifesto")
    parser.add_argument("--model-sha256", required=True, help="Expected model SHA-256 independently obtained")
    parser.add_argument("--model-license-reviewed", action="store_true",
                        help="Affirm manual review of this model's license and rights")
    parser.add_argument("--output-dir", required=True, help="NEW directory outside Git")
    parser.add_argument("--hog-min-score", type=float, default=0.5)
    parser.add_argument("--yolox-min-score", type=float, default=0.5)
    parser.add_argument("--input-size", type=int, choices=(320, 416, 640), default=640)
    parser.add_argument("--yolox-head", choices=("raw", "decoded"), default="decoded")
    parser.add_argument("--timeout-seconds", type=int, default=900)
    parser.add_argument("--preflight-only", action="store_true")
    args = parser.parse_args()
    import math
    if not all(math.isfinite(score) and 0 < score < 1
               for score in (args.hog_min_score, args.yolox_min_score)):
        parser.error("Both scores must be finite and strictly inside (0,1).")
    if not 60 <= args.timeout_seconds <= 1800:
        parser.error("timeout-seconds must be between 60 and 1800.")
    if not args.model_license_reviewed:
        parser.error("An explicit --model-license-reviewed confirmation is mandatory.")
    try:
        result = execute_pilot(args)
    except (OSError, ValueError, RuntimeError, json.JSONDecodeError) as exc:
        print("VQC 7.4.0-B PILOT BLOCKED: " + str(exc), file=sys.stderr)
        return 1
    print(json.dumps(result, indent=2, allow_nan=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
