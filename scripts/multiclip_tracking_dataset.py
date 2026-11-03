#!/usr/bin/env python3
"""Fail-closed contracts and local sealed-access controls for VQC 7.3.4-E.

This module has no cloud, tactical-agent, model-download, or video execution side effects.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
import os
import pathlib
import stat
import tempfile
from typing import Any


DATASET_VERSION = "VQC-7.3.4-MULTICLIP-DATASET-01"
INTAKE_VERSION = "VQC-7.3.4-MULTICLIP-INTAKE-01"
INTAKE_LEDGER_VERSION = "VQC-7.3.4-MULTICLIP-INTAKE-LEDGER-01"
ANCHOR_VERSION = "VQC-7.3.4-TRACKING-CLIP-ANCHOR-01"
ANCHOR_DRAFT_VERSION = "VQC-7.3.4-TRACKING-CLIP-ANCHOR-DRAFT-01"
LEDGER_VERSION = "VQC-7.3.4-SEALED-ACCESS-LEDGER-01"
UNSEAL_VERSION = "VQC-7.3.4-SEALED-UNSEAL-AUTHORIZATION-01"
SPLITS = {
    "HISTORICAL_PILOT",
    "POLICY_DEVELOPMENT",
    "SEALED_DEVELOPMENT_EVALUATION",
}
LEDGER_OPERATIONS = {
    "ACCESS_ATTEMPT", "ANNOTATION", "RUNNER_INFERENCE", "FINAL_EVALUATION",
    "AGGREGATION", "RETUNING_CONTAMINATION",
}
LEDGER_DECISIONS = {"AUTHORIZED", "DENIED", "CONTAMINATED"}
SHA_FIELDS = set("0123456789abcdef")
MAX_LOCAL_JSON_BYTES = 16_000_000
MAX_LOCAL_ARTIFACT_BYTES = 512_000_000
MAX_LOCAL_VIDEO_BYTES = 100_000_000_000
WINDOWS_REPARSE_ATTRIBUTE = getattr(stat, "FILE_ATTRIBUTE_REPARSE_POINT", 0x400)
REPOSITORY_ROOT = pathlib.Path(__file__).resolve().parents[1]


class UnsafeLocalPathError(ValueError):
    """Raised when a local artifact path can alias or escape its approved location."""


def absolute_local_path(path: pathlib.Path) -> pathlib.Path:
    """Return an absolute normalized path without resolving links or junctions."""
    return pathlib.Path(os.path.abspath(os.fspath(path)))


def _is_reparse(info: os.stat_result) -> bool:
    return stat.S_ISLNK(info.st_mode) or bool(
        getattr(info, "st_file_attributes", 0) & WINDOWS_REPARSE_ATTRIBUTE)


def _assert_no_reparse_components(path: pathlib.Path, *, allow_missing_tail: bool = False) -> None:
    absolute = absolute_local_path(path)
    current = pathlib.Path(absolute.anchor)
    for component in absolute.parts[1:]:
        current /= component
        try:
            info = os.lstat(current)
        except FileNotFoundError:
            if allow_missing_tail:
                return
            raise
        if _is_reparse(info):
            raise UnsafeLocalPathError(f"Symlink/reparse path component is not allowed: {current}")


def _identity(info: os.stat_result) -> tuple[int, int, int]:
    return (int(info.st_dev), int(info.st_ino), stat.S_IFMT(info.st_mode))


def _assert_within_root(path: pathlib.Path, allowed_root: pathlib.Path) -> None:
    root = absolute_local_path(allowed_root)
    candidate = absolute_local_path(path)
    _assert_no_reparse_components(root)
    try:
        common = os.path.commonpath((os.path.normcase(str(root)), os.path.normcase(str(candidate))))
    except ValueError as error:
        raise UnsafeLocalPathError("Artifact and allowed root are on different filesystems") from error
    if common != os.path.normcase(str(root)):
        raise UnsafeLocalPathError(f"Artifact escapes its allowed root: {candidate}")


def private_output_path(path: pathlib.Path, *, label: str = "Private output") -> pathlib.Path:
    """Return a safe local output path that cannot be placed inside this Git repository."""
    candidate = absolute_local_path(path)
    repository = absolute_local_path(REPOSITORY_ROOT)
    _assert_no_reparse_components(candidate.parent, allow_missing_tail=True)
    try:
        common = os.path.commonpath((os.path.normcase(str(repository)),
                                     os.path.normcase(str(candidate))))
    except ValueError:
        return candidate
    if common == os.path.normcase(str(repository)):
        raise ValueError(f"{label} must remain outside the Git repository")
    return candidate


def secure_read_bytes(path: pathlib.Path, *, allowed_root: pathlib.Path | None = None,
                      expected_sha256: str | None = None,
                      max_bytes: int = MAX_LOCAL_ARTIFACT_BYTES,
                      reject_hardlinks: bool = True) -> bytes:
    """Read a regular local file through one checked descriptor.

    This rejects lexical escapes, symlink/junction/reparse components, hardlinks,
    and deterministic replacements between inspection and open. It narrows TOCTOU
    exposure but cannot defend against an operator with unrestricted filesystem
    or kernel access; that boundary is documented in the F1 threat model.
    """
    candidate = absolute_local_path(path)
    if allowed_root is not None:
        _assert_within_root(candidate, allowed_root)
    _assert_no_reparse_components(candidate)
    before = os.lstat(candidate)
    if not stat.S_ISREG(before.st_mode):
        raise UnsafeLocalPathError(f"Artifact must be a regular file: {candidate}")
    if reject_hardlinks and before.st_nlink != 1:
        raise UnsafeLocalPathError(f"Hardlinked artifacts are not allowed: {candidate}")
    if before.st_size < 0 or before.st_size > max_bytes:
        raise ValueError(f"Artifact exceeds size limit: {candidate}")
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(candidate, flags)
    try:
        opened = os.fstat(descriptor)
        if (_identity(opened) != _identity(before) or opened.st_size != before.st_size or
                (reject_hardlinks and opened.st_nlink != 1)):
            raise UnsafeLocalPathError(f"Artifact changed between inspection and open: {candidate}")
        chunks: list[bytes] = []
        total = 0
        while True:
            chunk = os.read(descriptor, min(1_048_576, max_bytes + 1 - total))
            if not chunk:
                break
            chunks.append(chunk)
            total += len(chunk)
            if total > max_bytes:
                raise ValueError(f"Artifact exceeds size limit: {candidate}")
        after = os.fstat(descriptor)
        if (_identity(after) != _identity(opened) or after.st_size != opened.st_size or
                after.st_mtime_ns != opened.st_mtime_ns):
            raise UnsafeLocalPathError(f"Artifact changed while being read: {candidate}")
    finally:
        os.close(descriptor)
    final = os.lstat(candidate)
    if _identity(final) != _identity(before) or _is_reparse(final):
        raise UnsafeLocalPathError(f"Artifact path changed while being read: {candidate}")
    raw = b"".join(chunks)
    if len(raw) != before.st_size:
        raise UnsafeLocalPathError(f"Artifact size changed while being read: {candidate}")
    if expected_sha256 is not None and sha256_bytes(raw) != expected_sha256.lower():
        raise ValueError(f"Artifact SHA-256 mismatch: {candidate}")
    return raw


def secure_hash_file(path: pathlib.Path, *, allowed_root: pathlib.Path,
                     max_bytes: int = MAX_LOCAL_VIDEO_BYTES,
                     reject_hardlinks: bool = True) -> dict:
    """Hash one regular local file through a checked descriptor without decoding it."""
    root = absolute_local_path(allowed_root)
    candidate = absolute_local_path(path)
    _assert_within_root(candidate, root)
    _assert_no_reparse_components(candidate)
    before = os.lstat(candidate)
    if not stat.S_ISREG(before.st_mode):
        raise UnsafeLocalPathError(f"Artifact must be a regular file: {candidate}")
    if reject_hardlinks and before.st_nlink != 1:
        raise UnsafeLocalPathError(f"Hardlinked artifacts are not allowed: {candidate}")
    if before.st_size <= 0 or before.st_size > max_bytes:
        raise ValueError(f"Artifact size is outside the allowed range: {candidate}")
    flags = os.O_RDONLY | getattr(os, "O_BINARY", 0) | getattr(os, "O_NOFOLLOW", 0)
    descriptor = os.open(candidate, flags)
    digest = hashlib.sha256()
    total = 0
    try:
        opened = os.fstat(descriptor)
        if (_identity(opened) != _identity(before) or opened.st_size != before.st_size or
                opened.st_mtime_ns != before.st_mtime_ns or
                (reject_hardlinks and opened.st_nlink != 1)):
            raise UnsafeLocalPathError(f"Artifact changed between inspection and open: {candidate}")
        while True:
            chunk = os.read(descriptor, 1_048_576)
            if not chunk:
                break
            total += len(chunk)
            if total > max_bytes:
                raise ValueError(f"Artifact exceeds size limit: {candidate}")
            digest.update(chunk)
        after = os.fstat(descriptor)
        if (_identity(after) != _identity(opened) or after.st_size != opened.st_size or
                after.st_mtime_ns != opened.st_mtime_ns or
                (reject_hardlinks and after.st_nlink != 1)):
            raise UnsafeLocalPathError(f"Artifact changed while being read: {candidate}")
    finally:
        os.close(descriptor)
    final = os.lstat(candidate)
    if (_identity(final) != _identity(before) or final.st_size != before.st_size or
            final.st_mtime_ns != before.st_mtime_ns or _is_reparse(final) or
            (reject_hardlinks and final.st_nlink != 1)):
        raise UnsafeLocalPathError(f"Artifact path changed while being read: {candidate}")
    if total != before.st_size:
        raise UnsafeLocalPathError(f"Artifact size changed while being read: {candidate}")
    relative = os.path.relpath(candidate, root).replace(os.sep, "/")
    return {
        "absolutePath": str(candidate),
        "authorizedRoot": str(root),
        "relativePath": relative,
        "sourceVideoBytes": total,
        "sourceVideoSha256": digest.hexdigest(),
        "filesystemIdentity": {
            "device": str(int(before.st_dev)),
            "fileId": str(int(before.st_ino)),
            "lastWriteTimeNs": str(int(before.st_mtime_ns)),
            "hardlinkCount": int(before.st_nlink),
        },
    }


def secure_create_bytes(path: pathlib.Path, data: bytes) -> pathlib.Path:
    """Create one new regular file without following alternate path objects."""
    candidate = absolute_local_path(path)
    _assert_no_reparse_components(candidate.parent)
    flags = (os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0) |
             getattr(os, "O_NOFOLLOW", 0))
    descriptor = os.open(candidate, flags, 0o600)
    created = True
    try:
        opened = os.fstat(descriptor)
        if not stat.S_ISREG(opened.st_mode) or opened.st_nlink != 1:
            raise UnsafeLocalPathError(f"Output is not a unique regular file: {candidate}")
        view = memoryview(data)
        written = 0
        while written < len(view):
            count = os.write(descriptor, view[written:])
            if count <= 0:
                raise OSError("Unable to complete local artifact write")
            written += count
        os.fsync(descriptor)
        final = os.fstat(descriptor)
        if _identity(final) != _identity(opened) or final.st_nlink != 1:
            raise UnsafeLocalPathError(f"Output changed while being written: {candidate}")
    except Exception:
        os.close(descriptor)
        descriptor = -1
        if created:
            try:
                os.unlink(candidate)
            except FileNotFoundError:
                pass
        raise
    finally:
        if descriptor >= 0:
            os.close(descriptor)
    return candidate


def canonical_json(value: Any) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":"),
                      ensure_ascii=False).encode("utf-8")


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def sha256_file(path: pathlib.Path) -> str:
    return sha256_bytes(secure_read_bytes(path))


def read_json(path: pathlib.Path) -> tuple[dict, bytes]:
    raw = secure_read_bytes(path, max_bytes=MAX_LOCAL_JSON_BYTES)
    try:
        value = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"Invalid UTF-8 JSON: {path}") from error
    if not isinstance(value, dict):
        raise ValueError(f"JSON root must be an object: {path}")
    return value, raw


def _exact(value: dict, fields: set[str], label: str) -> None:
    if not isinstance(value, dict) or set(value) != fields:
        raise ValueError(f"{label} must contain exact fields: {sorted(fields)}")


def _text(value: Any, label: str, minimum: int = 1, maximum: int = 240) -> str:
    if not isinstance(value, str) or value.strip() != value or not minimum <= len(value) <= maximum:
        raise ValueError(f"{label} must be trimmed text of length {minimum}-{maximum}")
    return value


def _sha(value: Any, label: str) -> str:
    if not isinstance(value, str) or len(value) != 64 or any(ch not in SHA_FIELDS for ch in value):
        raise ValueError(f"{label} must be lowercase SHA-256")
    return value


def _number(value: Any, label: str, minimum: float | None = None,
            maximum: float | None = None) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(f"{label} must be finite")
    result = float(value)
    if minimum is not None and result < minimum:
        raise ValueError(f"{label} is below minimum")
    if maximum is not None and result > maximum:
        raise ValueError(f"{label} is above maximum")
    return result


def _utc(value: Any, label: str) -> str:
    text = _text(value, label)
    try:
        parsed = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError(f"{label} must be ISO-8601 with timezone") from error
    if parsed.tzinfo is None:
        raise ValueError(f"{label} must contain timezone")
    return text


def _relative_path(value: Any, label: str) -> str:
    text = _text(value, label, maximum=1000)
    if "\\" in text:
        raise ValueError(f"{label} must use forward slashes")
    candidate = pathlib.PurePosixPath(text)
    if candidate.is_absolute() or any(part in {"", ".", ".."} for part in candidate.parts):
        raise ValueError(f"{label} must be a safe relative path")
    return text


def intake_payload(intake: dict) -> dict:
    return {key: value for key, value in intake.items()
            if key not in {"integrity", "ledgerReference"}}


def intake_payload_sha256(intake: dict) -> str:
    return sha256_bytes(canonical_json(intake_payload(intake)))


def _intake_ledger_event_hash(event: dict) -> str:
    return sha256_bytes(canonical_json({key: value for key, value in event.items()
                                        if key != "eventSha256"}))


def validate_intake_ledger(ledger: dict) -> dict:
    _exact(ledger, {"version", "ledgerId", "events"}, "intake ledger")
    if ledger["version"] != INTAKE_LEDGER_VERSION:
        raise ValueError("Invalid intake ledger version")
    _text(ledger["ledgerId"], "ledgerId", maximum=120)
    if not isinstance(ledger["events"], list) or not ledger["events"]:
        raise ValueError("Intake ledger requires at least one event")
    previous = None
    intake_ids: dict[str, str] = {}
    video_ids: dict[str, str] = {}
    clip_ids: dict[str, str] = {}
    source_hashes: dict[str, str] = {}
    for index, event in enumerate(ledger["events"]):
        _exact(event, {"sequence", "occurredAtUtc", "actor", "intakeId",
                       "provisionalVideoId", "provisionalClipId", "operation", "decision",
                       "intakePayloadSha256", "sourceVideoSha256", "previousEventSha256",
                       "eventSha256", "reason"}, "intake ledger event")
        if event["sequence"] != index + 1 or event["previousEventSha256"] != previous:
            raise ValueError("Intake ledger sequence or hash chain is invalid")
        _utc(event["occurredAtUtc"], "intake ledger occurredAtUtc")
        _text(event["actor"], "intake ledger actor", minimum=2, maximum=160)
        intake_id = _text(event["intakeId"], "intake ledger intakeId", maximum=120)
        video_id = _text(event["provisionalVideoId"], "intake ledger provisionalVideoId",
                         maximum=120)
        clip_id = _text(event["provisionalClipId"], "intake ledger provisionalClipId",
                        maximum=120)
        if event["operation"] != "REGISTER_INTAKE" or event["decision"] != "RECORDED":
            raise ValueError("Intake ledger cannot contain dataset or SEALED operations")
        payload_hash = _sha(event["intakePayloadSha256"], "intakePayloadSha256")
        source_hash = _sha(event["sourceVideoSha256"], "sourceVideoSha256")
        if event["previousEventSha256"] is not None:
            _sha(event["previousEventSha256"], "previousEventSha256")
        _sha(event["eventSha256"], "eventSha256")
        _text(event["reason"], "intake ledger reason", maximum=500)
        if event["eventSha256"] != _intake_ledger_event_hash(event):
            raise ValueError("Intake ledger event SHA-256 is invalid")
        for value, mapped, binding, label in (
                (intake_id, payload_hash, intake_ids, "intake ID"),
                (video_id, source_hash, video_ids, "provisional video ID"),
                (clip_id, source_hash, clip_ids, "provisional clip ID"),
                (source_hash, video_id, source_hashes, "source video SHA-256")):
            if value in binding:
                raise ValueError(f"Duplicate or conflicting {label} in intake ledger")
            binding[value] = mapped
        previous = event["eventSha256"]
    return ledger


def validate_intake(intake: dict) -> dict:
    _exact(intake, {"version", "intakeId", "purpose", "automaticTacticalApproval",
                    "canUseInTacticalAnalysis", "provisionalVideoId", "provisionalClipId",
                    "source", "origin", "authorization", "correlation", "intendedSplit",
                    "assignment", "lifecycle", "unknownContent", "registeredAtUtc",
                    "registeredBy", "integrity", "ledgerReference"}, "multiclip intake")
    if (intake["version"] != INTAKE_VERSION or
            intake["purpose"] != "ADMINISTRATIVE_PROVENANCE_AND_INTEGRITY_ONLY" or
            intake["automaticTacticalApproval"] is not False or
            intake["canUseInTacticalAnalysis"] is not False or
            intake["intendedSplit"] != "POLICY_DEVELOPMENT"):
        raise ValueError("Invalid intake contract or attempted tactical/SEALED promotion")
    for key in ("intakeId", "provisionalVideoId", "provisionalClipId"):
        _text(intake[key], key, maximum=120)
    source = intake["source"]
    _exact(source, {"authorizedRoot", "relativePath", "sourceVideoBytes",
                    "sourceVideoSha256", "filesystemIdentity"}, "intake source")
    root = _text(source["authorizedRoot"], "authorizedRoot", maximum=1000)
    if not pathlib.Path(root).is_absolute():
        raise ValueError("authorizedRoot must be absolute")
    _relative_path(source["relativePath"], "relativePath")
    if not isinstance(source["sourceVideoBytes"], int) or source["sourceVideoBytes"] <= 0:
        raise ValueError("sourceVideoBytes must be a positive integer")
    _sha(source["sourceVideoSha256"], "sourceVideoSha256")
    identity = source["filesystemIdentity"]
    _exact(identity, {"device", "fileId", "lastWriteTimeNs", "hardlinkCount"},
           "filesystemIdentity")
    for key in ("device", "fileId", "lastWriteTimeNs"):
        if (not isinstance(identity[key], str) or not identity[key].isdigit() or
                (len(identity[key]) > 1 and identity[key].startswith("0"))):
            raise ValueError(f"filesystemIdentity.{key} must be a canonical non-negative integer string")
    if identity["hardlinkCount"] != 1:
        raise ValueError("Intake source must have exactly one hardlink")
    origin = intake["origin"]
    _exact(origin, {"status", "confirmationReference", "statement", "confirmedBy",
                    "confirmedAtUtc"}, "intake origin")
    if origin["status"] != "HUMAN_OPERATOR_CONFIRMED":
        raise ValueError("Intake origin requires human operator confirmation")
    for key in ("confirmationReference", "statement", "confirmedBy"):
        _text(origin[key], f"origin.{key}", minimum=2, maximum=500)
    _utc(origin["confirmedAtUtc"], "origin.confirmedAtUtc")
    authorization = intake["authorization"]
    _exact(authorization, {"status", "authorizationId", "authorizedBy", "authorizedAtUtc",
                           "permittedUse", "expiresAtUtc", "restrictions"},
           "intake authorization")
    if (authorization["status"] != "HUMAN_OPERATOR_CONFIRMED" or
            authorization["permittedUse"] != "VQC_DEVELOPMENT_ONLY"):
        raise ValueError("Intake authorization must be human-confirmed DEVELOPMENT use")
    for key in ("authorizationId", "authorizedBy"):
        _text(authorization[key], f"authorization.{key}", minimum=2, maximum=160)
    _utc(authorization["authorizedAtUtc"], "authorization.authorizedAtUtc")
    if authorization["expiresAtUtc"] is not None:
        _utc(authorization["expiresAtUtc"], "authorization.expiresAtUtc")
    if not isinstance(authorization["restrictions"], list) or not authorization["restrictions"]:
        raise ValueError("Intake authorization requires explicit restrictions")
    for restriction in authorization["restrictions"]:
        _text(restriction, "authorization restriction")
    correlation = intake["correlation"]
    _exact(correlation, {"correlationGroupId", "basis", "declaredRelatedMedia"},
           "intake correlation")
    _text(correlation["correlationGroupId"], "correlationGroupId", maximum=160)
    if correlation["basis"] != "HUMAN_OPERATOR_CONFIRMED":
        raise ValueError("Intake correlation must retain its human confirmation basis")
    related = correlation["declaredRelatedMedia"]
    if (not isinstance(related, list) or not related or len(related) > 30 or
            len(set(related)) != len(related)):
        raise ValueError("declaredRelatedMedia must be a non-empty unique list")
    for reference in related:
        _text(reference, "declared related media", maximum=255)
    if intake["assignment"] != {"status": "PRELIMINARY_NOT_FROZEN"}:
        raise ValueError("Intake assignment must remain preliminary and not frozen")
    if intake["lifecycle"] != {"status": "PENDING_CONTENT_INSPECTION",
                                "contentInspectionAuthorized": False,
                                "canonicalPromotionAuthorized": False}:
        raise ValueError("Intake lifecycle cannot claim content inspection or promotion")
    unknown = intake["unknownContent"]
    required_unknown = {"clipStartSeconds", "clipEndSeconds", "snapMomentSeconds", "camera",
                        "resolution", "frameRate", "extraction", "policyHashes",
                        "trackingResults", "eligibleFor22Athletes"}
    _exact(unknown, required_unknown, "unknownContent")
    if any(value is not None for value in unknown.values()):
        raise ValueError("Uninspected intake content fields must remain null")
    _utc(intake["registeredAtUtc"], "registeredAtUtc")
    _text(intake["registeredBy"], "registeredBy", minimum=2, maximum=160)
    _exact(intake["integrity"], {"payloadSha256"}, "intake integrity")
    expected_payload = intake_payload_sha256(intake)
    if intake["integrity"]["payloadSha256"] != expected_payload:
        raise ValueError("Intake payload SHA-256 is invalid")
    reference = intake["ledgerReference"]
    _exact(reference, {"version", "ledgerId", "eventSequence", "eventSha256"},
           "intake ledgerReference")
    if (reference["version"] != INTAKE_LEDGER_VERSION or
            not isinstance(reference["eventSequence"], int) or
            isinstance(reference["eventSequence"], bool) or reference["eventSequence"] < 1):
        raise ValueError("Invalid intake ledger reference")
    _text(reference["ledgerId"], "ledgerReference.ledgerId", maximum=120)
    _sha(reference["eventSha256"], "ledgerReference.eventSha256")
    return intake


def validate_intake_with_ledger(intake: dict, ledger: dict) -> tuple[dict, dict]:
    validate_intake(intake)
    validate_intake_ledger(ledger)
    reference = intake["ledgerReference"]
    if reference["ledgerId"] != ledger["ledgerId"]:
        raise ValueError("Intake references another ledger")
    sequence = reference["eventSequence"]
    if sequence > len(ledger["events"]):
        raise ValueError("Intake references a missing ledger event")
    event = ledger["events"][sequence - 1]
    expected = {
        "eventSha256": reference["eventSha256"],
        "intakeId": intake["intakeId"],
        "provisionalVideoId": intake["provisionalVideoId"],
        "provisionalClipId": intake["provisionalClipId"],
        "intakePayloadSha256": intake["integrity"]["payloadSha256"],
        "sourceVideoSha256": intake["source"]["sourceVideoSha256"],
    }
    if any(event[key] != value for key, value in expected.items()):
        raise ValueError("Intake and ledger event binding is inconsistent")
    return intake, ledger


def verify_intake_source(intake: dict) -> dict:
    """Re-read the registered source securely and compare its physical snapshot."""
    validate_intake(intake)
    source = intake["source"]
    root = pathlib.Path(source["authorizedRoot"])
    snapshot = secure_hash_file(root / pathlib.PurePosixPath(source["relativePath"]),
                                allowed_root=root)
    snapshot.pop("absolutePath")
    if snapshot != source:
        raise ValueError("Intake source identity, metadata, or SHA-256 no longer matches")
    return snapshot


def _json_bytes(document: dict) -> bytes:
    return json.dumps(document, ensure_ascii=False, indent=2).encode("utf-8") + b"\n"


def register_intake(*, source_root: pathlib.Path, relative_path: str,
                    intake_path: pathlib.Path, ledger_path: pathlib.Path,
                    intake_id: str, provisional_video_id: str, provisional_clip_id: str,
                    correlation_group_id: str, actor: str, confirmation_reference: str,
                    origin_statement: str, authorization_id: str,
                    declared_related_media: list[str], registered_at: dt.datetime | None = None) -> dict:
    """Create one new pre-inspection intake and its separate ledger, failing closed."""
    intake_path = private_output_path(intake_path, label="Intake")
    ledger_path = private_output_path(ledger_path, label="Intake ledger")
    if intake_path == ledger_path:
        raise ValueError("Intake and ledger paths must differ")
    for output in (intake_path, ledger_path):
        absolute_output = absolute_local_path(output)
        _assert_no_reparse_components(absolute_output.parent, allow_missing_tail=True)
        if absolute_output.exists():
            raise FileExistsError(f"Refusing to overwrite existing output: {absolute_output}")
    now = registered_at or dt.datetime.now(dt.timezone.utc)
    occurred = now.isoformat()
    for value, label, maximum in (
            (intake_id, "intakeId", 120),
            (provisional_video_id, "provisionalVideoId", 120),
            (provisional_clip_id, "provisionalClipId", 120),
            (correlation_group_id, "correlationGroupId", 160),
            (actor, "actor", 160),
            (confirmation_reference, "confirmationReference", 500),
            (origin_statement, "originStatement", 500),
            (authorization_id, "authorizationId", 160)):
        _text(value, label, minimum=2, maximum=maximum)
    _relative_path(relative_path, "relativePath")
    if not declared_related_media or len(set(declared_related_media)) != len(declared_related_media):
        raise ValueError("Declared related media must be a non-empty unique list")
    for reference in declared_related_media:
        _text(reference, "declared related media", maximum=255)
    source = secure_hash_file(source_root / pathlib.PurePosixPath(relative_path),
                              allowed_root=source_root)
    source.pop("absolutePath")
    intake = {
        "version": INTAKE_VERSION,
        "intakeId": intake_id,
        "purpose": "ADMINISTRATIVE_PROVENANCE_AND_INTEGRITY_ONLY",
        "automaticTacticalApproval": False,
        "canUseInTacticalAnalysis": False,
        "provisionalVideoId": provisional_video_id,
        "provisionalClipId": provisional_clip_id,
        "source": source,
        "origin": {
            "status": "HUMAN_OPERATOR_CONFIRMED",
            "confirmationReference": confirmation_reference,
            "statement": origin_statement,
            "confirmedBy": actor,
            "confirmedAtUtc": occurred,
        },
        "authorization": {
            "status": "HUMAN_OPERATOR_CONFIRMED",
            "authorizationId": authorization_id,
            "authorizedBy": actor,
            "authorizedAtUtc": occurred,
            "permittedUse": "VQC_DEVELOPMENT_ONLY",
            "expiresAtUtc": None,
            "restrictions": [
                "No content inspection or decoding in F2-A",
                "No cloud upload, model execution, training, deployment, or tactical promotion",
                "F2-B requires separate explicit authorization",
            ],
        },
        "correlation": {
            "correlationGroupId": correlation_group_id,
            "basis": "HUMAN_OPERATOR_CONFIRMED",
            "declaredRelatedMedia": declared_related_media,
        },
        "intendedSplit": "POLICY_DEVELOPMENT",
        "assignment": {"status": "PRELIMINARY_NOT_FROZEN"},
        "lifecycle": {"status": "PENDING_CONTENT_INSPECTION",
                      "contentInspectionAuthorized": False,
                      "canonicalPromotionAuthorized": False},
        "unknownContent": {
            "clipStartSeconds": None, "clipEndSeconds": None, "snapMomentSeconds": None,
            "camera": None, "resolution": None, "frameRate": None, "extraction": None,
            "policyHashes": None, "trackingResults": None, "eligibleFor22Athletes": None,
        },
        "registeredAtUtc": occurred,
        "registeredBy": actor,
    }
    payload_hash = intake_payload_sha256(intake)
    ledger_id = intake_id + "-ledger"
    event = {
        "sequence": 1,
        "occurredAtUtc": occurred,
        "actor": actor,
        "intakeId": intake_id,
        "provisionalVideoId": provisional_video_id,
        "provisionalClipId": provisional_clip_id,
        "operation": "REGISTER_INTAKE",
        "decision": "RECORDED",
        "intakePayloadSha256": payload_hash,
        "sourceVideoSha256": source["sourceVideoSha256"],
        "previousEventSha256": None,
        "eventSha256": "",
        "reason": "Authorized pre-inspection DEVELOPMENT intake; no media decoding or content analysis.",
    }
    event["eventSha256"] = _intake_ledger_event_hash(event)
    ledger = {"version": INTAKE_LEDGER_VERSION, "ledgerId": ledger_id, "events": [event]}
    intake["integrity"] = {"payloadSha256": payload_hash}
    intake["ledgerReference"] = {"version": INTAKE_LEDGER_VERSION,
                                  "ledgerId": ledger_id, "eventSequence": 1,
                                  "eventSha256": event["eventSha256"]}
    validate_intake_with_ledger(intake, ledger)
    intake_path = absolute_local_path(intake_path)
    ledger_path = absolute_local_path(ledger_path)
    intake_path.parent.mkdir(parents=True, exist_ok=True)
    ledger_path.parent.mkdir(parents=True, exist_ok=True)
    _assert_no_reparse_components(intake_path.parent)
    _assert_no_reparse_components(ledger_path.parent)
    secure_create_bytes(intake_path, _json_bytes(intake))
    secure_create_bytes(ledger_path, _json_bytes(ledger))
    return {"intake": intake, "ledger": ledger,
            "intakeSha256": sha256_file(intake_path), "ledgerSha256": sha256_file(ledger_path)}


def split_assignment_payload(dataset: dict) -> dict:
    videos = {video["videoId"]: video for video in dataset["videos"]}
    assignments = [{
        "clipId": clip["clipId"],
        "videoId": clip["videoId"],
        "recordingSessionId": videos[clip["videoId"]]["recordingSessionId"],
        "correlationGroupId": clip["correlationGroupId"],
        "split": clip["split"],
    } for clip in dataset["clips"]]
    assignments.sort(key=lambda item: item["clipId"])
    return {
        "datasetId": dataset["datasetId"],
        "selectionProtocolVersion": dataset["selectionProtocolVersion"],
        "assignments": assignments,
    }


def split_assignment_sha256(dataset: dict) -> str:
    return sha256_bytes(canonical_json(split_assignment_payload(dataset)))


def validate_dataset(dataset: dict) -> dict:
    _exact(dataset, {
        "version", "datasetId", "datasetSplit", "purpose", "automaticTacticalApproval",
        "canUseInTacticalAnalysis", "createdAtUtc", "createdBy", "selectionProtocolVersion",
        "assignment", "sealedPolicy", "frozenEvaluation", "videos", "clips",
    }, "multiclip dataset")
    if (dataset["version"] != DATASET_VERSION or dataset["datasetSplit"] != "DEVELOPMENT" or
            dataset["purpose"] != "OFFLINE_MULTICLIP_TRACKING_VALIDATION_ONLY" or
            dataset["automaticTacticalApproval"] is not False or
            dataset["canUseInTacticalAnalysis"] is not False):
        raise ValueError("Invalid multiclip contract or attempted HOLDOUT/tactical promotion")
    _text(dataset["datasetId"], "datasetId", maximum=120)
    _utc(dataset["createdAtUtc"], "createdAtUtc")
    _text(dataset["createdBy"], "createdBy", minimum=2, maximum=160)
    _text(dataset["selectionProtocolVersion"], "selectionProtocolVersion", maximum=120)
    _exact(dataset["assignment"], {"status", "frozenAtUtc", "frozenBy", "sha256"}, "assignment")
    if dataset["assignment"]["status"] != "FROZEN":
        raise ValueError("Split assignment must be frozen")
    _utc(dataset["assignment"]["frozenAtUtc"], "assignment.frozenAtUtc")
    _text(dataset["assignment"]["frozenBy"], "assignment.frozenBy", minimum=2, maximum=160)
    _sha(dataset["assignment"]["sha256"], "assignment.sha256")
    _exact(dataset["sealedPolicy"], {
        "explicitUnsealRequired", "retuningContaminatesEvaluation", "accessLedgerRequired"
    }, "sealedPolicy")
    if any(dataset["sealedPolicy"].get(key) is not True for key in dataset["sealedPolicy"]):
        raise ValueError("All sealed-set protections must be enabled")
    frozen = dataset["frozenEvaluation"]
    _exact(frozen, {"policyVersion", "policySha256", "thresholdsVersion", "thresholdsSha256",
                    "trackingConfigurationVersion", "trackingConfigurationSha256",
                    "frozenAtUtc", "frozenBy"}, "frozenEvaluation")
    for key in ("policyVersion", "thresholdsVersion", "trackingConfigurationVersion"):
        _text(frozen[key], "frozenEvaluation." + key, maximum=160)
    for key in ("policySha256", "thresholdsSha256", "trackingConfigurationSha256"):
        _sha(frozen[key], "frozenEvaluation." + key)
    _utc(frozen["frozenAtUtc"], "frozenEvaluation.frozenAtUtc")
    _text(frozen["frozenBy"], "frozenEvaluation.frozenBy", minimum=2, maximum=160)
    videos = dataset["videos"]
    clips = dataset["clips"]
    if (not isinstance(videos, list) or not videos or not isinstance(clips, list) or
            not 1 <= len(clips) <= 100):
        raise ValueError("Dataset requires videos and clips")
    by_video: dict[str, dict] = {}
    hashes: set[str] = set()
    for index, video in enumerate(videos):
        _exact(video, {"videoId", "sourceVideoFile", "sourceVideoSha256", "sourceVideoBytes",
                       "recordingSessionId", "gameId", "cameraWhenKnown", "origin", "authorization"},
               f"video[{index}]")
        video_id = _text(video["videoId"], f"video[{index}].videoId", maximum=120)
        source_hash = _sha(video["sourceVideoSha256"], f"video[{index}].sourceVideoSha256")
        if video_id in by_video or source_hash in hashes:
            raise ValueError("Duplicate video ID or exact duplicate source hash")
        if not isinstance(video["sourceVideoBytes"], int) or video["sourceVideoBytes"] <= 0:
            raise ValueError("sourceVideoBytes must be positive integer")
        _text(video["sourceVideoFile"], "sourceVideoFile", maximum=255)
        _text(video["recordingSessionId"], "recordingSessionId", maximum=160)
        for optional in ("gameId", "cameraWhenKnown"):
            if video[optional] is not None:
                _text(video[optional], optional, maximum=160)
        _exact(video["origin"], {"sourceType", "provider", "acquisitionId", "description"}, "origin")
        if video["origin"]["sourceType"] not in {"TEAM_OWNED", "LICENSED", "EXPLICITLY_AUTHORIZED"}:
            raise ValueError("Invalid sourceType")
        _text(video["origin"]["provider"], "origin.provider", minimum=2, maximum=160)
        _text(video["origin"]["acquisitionId"], "origin.acquisitionId", maximum=160)
        _text(video["origin"]["description"], "origin.description", maximum=500)
        auth = video["authorization"]
        _exact(auth, {"status", "authorizationId", "authorizedAtUtc", "authorizedBy",
                      "permittedUse", "expiresAtUtc", "restrictions"}, "authorization")
        if auth["status"] != "VERIFIED" or auth["permittedUse"] != "DEVELOPMENT_OFFLINE_TRACKING":
            raise ValueError("Video origin authorization must be verified for DEVELOPMENT offline tracking")
        _text(auth["authorizationId"], "authorizationId", maximum=160)
        _utc(auth["authorizedAtUtc"], "authorizedAtUtc")
        _text(auth["authorizedBy"], "authorizedBy", minimum=2, maximum=160)
        if auth["expiresAtUtc"] is not None:
            _utc(auth["expiresAtUtc"], "expiresAtUtc")
        if not isinstance(auth["restrictions"], list) or len(auth["restrictions"]) > 30:
            raise ValueError("authorization.restrictions must be a bounded list")
        for restriction in auth["restrictions"]:
            _text(restriction, "authorization restriction")
        by_video[video_id] = video
        hashes.add(source_hash)
    clip_ids: set[str] = set()
    split_by_group: dict[str, str] = {}
    split_by_session: dict[str, str] = {}
    for index, clip in enumerate(clips):
        _exact(clip, {"clipId", "videoId", "correlationGroupId", "split", "clipStartSeconds",
                      "clipEndSeconds", "snapMomentSeconds", "timestampSemantics", "camera",
                      "selectionBasis", "extraction", "lineage", "eligibility", "completeness",
                      "ineligibilityReasons"}, f"clip[{index}]")
        clip_id = _text(clip["clipId"], "clipId", maximum=120)
        if clip_id in clip_ids:
            raise ValueError("Duplicate clip ID")
        clip_ids.add(clip_id)
        video = by_video.get(clip["videoId"])
        if video is None:
            raise ValueError("Clip references unknown video")
        if clip["split"] not in SPLITS:
            raise ValueError("Invalid clip split")
        _text(clip["correlationGroupId"], "correlationGroupId", maximum=160)
        start = _number(clip["clipStartSeconds"], "clipStartSeconds", 0)
        end = _number(clip["clipEndSeconds"], "clipEndSeconds", 0)
        snap = _number(clip["snapMomentSeconds"], "snapMomentSeconds", 0)
        if not start < snap <= end:
            raise ValueError("Snap timestamp is outside clip bounds")
        if clip["timestampSemantics"] != "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS":
            raise ValueError("Unsupported timestamp semantics")
        _exact(clip["camera"], {"view", "motionTags", "contentTags"}, "camera")
        if clip["camera"]["view"] not in {"SIDELINE_WIDE", "ENDZONE", "OTHER", "UNKNOWN"}:
            raise ValueError("Invalid camera view")
        if (not isinstance(clip["camera"]["motionTags"], list) or
                not 1 <= len(clip["camera"]["motionTags"]) <= 5 or
                any(tag not in {"STATIC", "PAN", "ZOOM", "CUT", "UNKNOWN"}
                    for tag in clip["camera"]["motionTags"])):
            raise ValueError("Invalid camera motion tags")
        if (not isinstance(clip["camera"]["contentTags"], list) or
                len(clip["camera"]["contentTags"]) > 10 or
                any(tag not in {"LOW_OCCLUSION", "LINE_CONGESTION", "CROSSING", "OCCLUSION",
                                "SCALE_CHANGE", "STATIC_AND_MOVING_ATHLETES", "OTHER"}
                    for tag in clip["camera"]["contentTags"])):
            raise ValueError("Invalid camera content tags")
        if clip["selectionBasis"] != "PRE_TRACKER_HUMAN_CONTENT_STRATIFICATION":
            raise ValueError("Clip selection must be independent of tracker error")
        extraction = clip["extraction"]
        _exact(extraction, {"sampledFps", "windowSeconds", "expectedFrameCount"}, "extraction")
        if (not isinstance(extraction["sampledFps"], int) or
                not 2 <= extraction["sampledFps"] <= 15 or
                not 0.5 <= _number(extraction["windowSeconds"], "windowSeconds") <= 3 or
                not 3 <= extraction["expectedFrameCount"] <= 45 or
                extraction["expectedFrameCount"] != round(extraction["sampledFps"] * extraction["windowSeconds"])):
            raise ValueError("Invalid extraction specification")
        lineage = clip["lineage"]
        _exact(lineage, {"sourceVideoSha256", "denseManifestSha256", "frameSetSha256"}, "lineage")
        if lineage["sourceVideoSha256"] != video["sourceVideoSha256"]:
            raise ValueError("Clip source hash does not match video")
        for key in ("denseManifestSha256", "frameSetSha256"):
            if lineage[key] is not None:
                _sha(lineage[key], f"lineage.{key}")
        if clip["eligibility"] not in {"PROVENANCE_VERIFIED", "FRAMES_VERIFIED",
                "ANNOTATION_COMPLETE", "EVALUATION_READY", "INELIGIBLE"} or \
                clip["completeness"] not in {"REGISTERED", "FRAMES_COMPLETE", "GOLD_COMPLETE",
                                             "BENCHMARK_COMPLETE"}:
            raise ValueError("Invalid clip eligibility or completeness")
        extracted = lineage["denseManifestSha256"] is not None and lineage["frameSetSha256"] is not None
        if ((clip["completeness"] != "REGISTERED" or
             clip["eligibility"] not in {"PROVENANCE_VERIFIED", "INELIGIBLE"}) and not extracted):
            raise ValueError("Extracted or annotated clips require manifest and frame-set hashes")
        reasons = clip["ineligibilityReasons"]
        if not isinstance(reasons, list) or ((clip["eligibility"] == "INELIGIBLE") != bool(reasons)):
            raise ValueError("Ineligible clips require reasons; eligible clips cannot contain them")
        for reason in reasons:
            _text(reason, "ineligibility reason")
        for value, mapping, label in (
                (clip["correlationGroupId"], split_by_group, "correlation group"),
                (video["recordingSessionId"], split_by_session, "recording session")):
            if value in mapping and mapping[value] != clip["split"]:
                raise ValueError(f"A {label} cannot cross dataset splits")
            mapping[value] = clip["split"]
    expected_assignment = split_assignment_sha256(dataset)
    if dataset["assignment"]["sha256"] != expected_assignment:
        raise ValueError("Frozen split-assignment SHA-256 mismatch")
    return dataset


def _validate_point(value: Any, label: str) -> None:
    _exact(value, {"x", "y"}, label)
    _number(value["x"], f"{label}.x", 0, 1)
    _number(value["y"], f"{label}.y", 0, 1)


def _validate_box(value: Any, label: str) -> None:
    _exact(value, {"x", "y", "width", "height"}, label)
    x = _number(value["x"], f"{label}.x", 0, 1)
    y = _number(value["y"], f"{label}.y", 0, 1)
    width = _number(value["width"], f"{label}.width", 0, 1)
    height = _number(value["height"], f"{label}.height", 0, 1)
    if width <= 0 or height <= 0 or x + width > 1.000001 or y + height > 1.000001:
        raise ValueError(f"{label} is outside frame bounds")


def validate_anchor(document: dict, *, final: bool = True) -> dict:
    _exact(document, {"version", "datasetSplit", "purpose", "automaticTacticalApproval",
                      "canUseInTacticalAnalysis", "lineage", "reviewerId", "createdAtUtc",
                      "annotatorSha256", "completionStatus", "athletes"}, "clip anchor")
    expected_version = ANCHOR_VERSION if final else ANCHOR_DRAFT_VERSION
    if (document["version"] != expected_version or document["datasetSplit"] != "DEVELOPMENT" or
            document["purpose"] != "HUMAN_FRAME_0_TRACKING_ANCHORS_ONLY" or
            document["automaticTacticalApproval"] is not False or
            document["canUseInTacticalAnalysis"] is not False):
        raise ValueError("Invalid clip-anchor contract or attempted HOLDOUT/tactical promotion")
    lineage = document["lineage"]
    _exact(lineage, {"datasetId", "videoId", "clipId", "correlationGroupId", "split",
                     "sourceDatasetRegistrySha256", "snapId", "evidenceVersion", "analysisRunId",
                     "sourceVideoSha256", "sourceManifestSha256", "sourceFrame0Sha256",
                     "frame0TimestampSeconds", "timestampSemantics", "width", "height"}, "anchor lineage")
    for key in ("datasetId", "videoId", "clipId", "correlationGroupId", "snapId", "analysisRunId"):
        _text(lineage[key], f"lineage.{key}", maximum=160)
    if lineage["split"] not in SPLITS:
        raise ValueError("Invalid anchor split")
    for key in ("sourceDatasetRegistrySha256", "sourceVideoSha256", "sourceManifestSha256",
                "sourceFrame0Sha256"):
        _sha(lineage[key], f"lineage.{key}")
    if lineage["timestampSemantics"] != "FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS":
        raise ValueError("Unsupported timestamp semantics")
    if not isinstance(lineage["evidenceVersion"], int) or lineage["evidenceVersion"] < 1:
        raise ValueError("Invalid evidence version")
    for key in ("width", "height"):
        if not isinstance(lineage[key], int) or not 1 <= lineage[key] <= 16384:
            raise ValueError("Invalid frame dimensions")
    _number(lineage["frame0TimestampSeconds"], "frame0TimestampSeconds", 0)
    reviewer_min = 2 if final else 0
    _text(document["reviewerId"], "reviewerId", reviewer_min, 120)
    _utc(document["createdAtUtc"], "createdAtUtc")
    _sha(document["annotatorSha256"], "annotatorSha256")
    athletes = document["athletes"]
    if not isinstance(athletes, list) or len(athletes) > 22 or (final and len(athletes) != 22):
        raise ValueError("Final anchor requires exactly 22 athletes")
    ids: set[str] = set()
    annotations: set[str] = set()
    for index, athlete in enumerate(athletes):
        _exact(athlete, {"athleteId", "annotationId", "observationStatus", "box", "torsoCenter",
                         "pointSemantics", "visibility", "annotationMethod", "reviewStatus", "uncertaintyReason"},
               f"athlete[{index}]")
        athlete_id = _text(athlete["athleteId"], "athleteId", maximum=80)
        annotation_id = _text(athlete["annotationId"], "annotationId", maximum=120)
        if athlete_id in ids or annotation_id in annotations:
            raise ValueError("Anchor athlete and annotation IDs must be unique")
        ids.add(athlete_id)
        annotations.add(annotation_id)
        observed = athlete["observationStatus"] == "OBSERVED"
        if athlete["observationStatus"] not in {"OBSERVED", "UNCERTAIN"}:
            raise ValueError("Invalid anchor observation status")
        if observed:
            _validate_box(athlete["box"], "anchor box")
            _validate_point(athlete["torsoCenter"], "torso center")
            if (athlete["pointSemantics"] != "TORSO_CENTER" or
                    athlete["visibility"] not in {"CLEAR", "PARTIAL", "HEAVILY_OCCLUDED"} or
                    athlete["uncertaintyReason"] is not None):
                raise ValueError("Observed anchor requires TORSO_CENTER and no uncertainty reason")
            box, point = athlete["box"], athlete["torsoCenter"]
            if not (box["x"] <= point["x"] <= box["x"] + box["width"] and
                    box["y"] <= point["y"] <= box["y"] + box["height"]):
                raise ValueError("TORSO_CENTER must remain inside anchor box")
        else:
            if any(athlete[key] is not None for key in ("box", "torsoCenter", "pointSemantics", "visibility")):
                raise ValueError("Uncertain anchor cannot contain invented coordinates")
            _text(athlete["uncertaintyReason"], "uncertaintyReason", maximum=240)
        if athlete["annotationMethod"] != "MANUAL_DRAW_AND_CLICK":
            raise ValueError("Anchor coordinates must be manually drawn and clicked")
        if final and (not observed or athlete["reviewStatus"] != "HUMAN_CONFIRMED"):
            raise ValueError("Complete export requires 22 observable, individually confirmed anchors")
        if athlete["reviewStatus"] not in {"DRAFT", "HUMAN_CONFIRMED"}:
            raise ValueError("Invalid anchor review status")
    expected_completion = "HUMAN_CONFIRMED_22_OF_22" if final else document["completionStatus"]
    if document["completionStatus"] != expected_completion or (not final and document["completionStatus"] not in {
            "INCOMPLETE", "READY_FOR_FINAL_REVIEW"}):
        raise ValueError("Invalid anchor completion status")
    return document


def validate_anchor_against_dataset(document: dict, dataset: dict,
                                    registry_sha256: str) -> None:
    validate_dataset(dataset)
    validate_anchor(document, final=document.get("version") == ANCHOR_VERSION)
    lineage = document["lineage"]
    if lineage["datasetId"] != dataset["datasetId"] or lineage["sourceDatasetRegistrySha256"] != registry_sha256:
        raise ValueError("Anchor dataset registry lineage mismatch")
    clip = next((item for item in dataset["clips"] if item["clipId"] == lineage["clipId"]), None)
    if clip is None:
        raise ValueError("Anchor clip is absent from dataset registry")
    video = next(item for item in dataset["videos"] if item["videoId"] == clip["videoId"])
    for actual, expected, label in (
        (lineage["videoId"], clip["videoId"], "videoId"),
        (lineage["correlationGroupId"], clip["correlationGroupId"], "correlationGroupId"),
        (lineage["split"], clip["split"], "split"),
        (lineage["sourceVideoSha256"], video["sourceVideoSha256"], "sourceVideoSha256"),
    ):
        if actual != expected:
            raise ValueError(f"Anchor {label} does not match dataset registry")


def validate_unseal_authorization(document: dict, dataset: dict, clip_id: str,
                                  now: dt.datetime | None = None) -> None:
    _exact(document, {"version", "datasetId", "splitAssignmentSha256", "purpose",
                      "authorizedClipIds", "authorizedBy", "authorizedAtUtc", "expiresAtUtc",
                      "policyVersion", "policySha256", "thresholdsSha256",
                      "trackingConfigurationSha256", "allowGoldEvaluation", "allowRetuning"},
           "unseal authorization")
    if (document["version"] != UNSEAL_VERSION or
            document["purpose"] != "ONE_TIME_SEALED_DEVELOPMENT_EVALUATION" or
            document["datasetId"] != dataset["datasetId"] or
            document["splitAssignmentSha256"] != dataset["assignment"]["sha256"] or
            document["allowGoldEvaluation"] is not True or document["allowRetuning"] is not False):
        raise ValueError("Invalid or unsafe sealed unseal authorization")
    if clip_id not in document["authorizedClipIds"] or len(set(document["authorizedClipIds"])) != len(document["authorizedClipIds"]):
        raise ValueError("Clip is not uniquely authorized for unsealing")
    _text(document["authorizedBy"], "authorizedBy", minimum=2, maximum=160)
    _text(document["policyVersion"], "policyVersion", maximum=160)
    for key in ("policySha256", "thresholdsSha256", "trackingConfigurationSha256"):
        _sha(document[key], key)
    frozen = dataset["frozenEvaluation"]
    for actual, expected, label in (
            (document["policyVersion"], frozen["policyVersion"], "policy version"),
            (document["policySha256"], frozen["policySha256"], "policy hash"),
            (document["thresholdsSha256"], frozen["thresholdsSha256"], "threshold hash"),
            (document["trackingConfigurationSha256"],
             frozen["trackingConfigurationSha256"], "tracking configuration hash")):
        if actual != expected:
            raise ValueError("Unseal authorization does not match frozen " + label)
    issued = dt.datetime.fromisoformat(_utc(document["authorizedAtUtc"], "authorizedAtUtc").replace("Z", "+00:00"))
    expires = dt.datetime.fromisoformat(_utc(document["expiresAtUtc"], "expiresAtUtc").replace("Z", "+00:00"))
    current = now or dt.datetime.now(dt.timezone.utc)
    if not issued <= current < expires:
        raise ValueError("Sealed unseal authorization is not currently valid")


def _ledger_event_hash(event: dict) -> str:
    return sha256_bytes(canonical_json({key: value for key, value in event.items()
                                        if key != "eventSha256"}))


def validate_ledger(ledger: dict) -> dict:
    _exact(ledger, {"version", "datasetId", "splitAssignmentSha256",
                    "independenceStatus", "events"}, "access ledger")
    if ledger["version"] != LEDGER_VERSION or ledger["independenceStatus"] not in {
            "SEALED", "OPENED_ONCE_FOR_EVALUATION", "CONTAMINATED_FOR_TUNING"}:
        raise ValueError("Invalid sealed access ledger")
    _sha(ledger["splitAssignmentSha256"], "ledger split assignment")
    previous = None
    contaminated = False
    for index, event in enumerate(ledger["events"]):
        _exact(event, {"sequence", "occurredAtUtc", "actor", "clipId", "split", "operation",
                       "decision", "artifactSha256", "authorizationSha256",
                       "previousEventSha256", "eventSha256", "reason"}, "ledger event")
        if event["sequence"] != index + 1 or event["previousEventSha256"] != previous:
            raise ValueError("Ledger sequence or hash chain is invalid")
        if event["operation"] not in LEDGER_OPERATIONS or event["decision"] not in LEDGER_DECISIONS:
            raise ValueError("Ledger event operation or decision is invalid")
        if event["eventSha256"] != _ledger_event_hash(event):
            raise ValueError("Ledger event hash is invalid")
        previous = event["eventSha256"]
        contaminated |= event["decision"] == "CONTAMINATED"
    if (ledger["independenceStatus"] == "CONTAMINATED_FOR_TUNING") != contaminated:
        raise ValueError("Ledger contamination status is inconsistent")
    return ledger


def atomic_write_json(path: pathlib.Path, document: dict) -> None:
    path = absolute_local_path(path)
    _assert_no_reparse_components(path.parent, allow_missing_tail=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    _assert_no_reparse_components(path.parent)
    if path.exists():
        current = os.lstat(path)
        if _is_reparse(current) or not stat.S_ISREG(current.st_mode) or current.st_nlink != 1:
            raise UnsafeLocalPathError(f"Unsafe existing JSON output: {path}")
    handle, temporary_name = tempfile.mkstemp(prefix=path.name + ".", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(handle, "wb") as output:
            output.write(json.dumps(document, ensure_ascii=False, indent=2).encode("utf-8") + b"\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary_name, path)
    except Exception:
        try:
            os.unlink(temporary_name)
        except FileNotFoundError:
            pass
        raise


def append_ledger_event(ledger_path: pathlib.Path, dataset: dict, *, actor: str,
                        clip_id: str, operation: str, decision: str, reason: str,
                        artifact_sha256: str | None = None,
                        authorization_sha256: str | None = None,
                        occurred_at: dt.datetime | None = None) -> dict:
    ledger_path = private_output_path(ledger_path, label="Access ledger")
    if ledger_path.exists():
        ledger, _ = read_json(ledger_path)
        validate_ledger(ledger)
        if (ledger["datasetId"] != dataset["datasetId"] or
                ledger["splitAssignmentSha256"] != dataset["assignment"]["sha256"]):
            raise ValueError("Ledger is bound to another dataset assignment")
    else:
        ledger = {
            "version": LEDGER_VERSION,
            "datasetId": dataset["datasetId"],
            "splitAssignmentSha256": dataset["assignment"]["sha256"],
            "independenceStatus": "SEALED",
            "events": [],
        }
    clip = next((item for item in dataset["clips"] if item["clipId"] == clip_id), None)
    if clip is None:
        raise ValueError("Unknown clip ID")
    for value, label in ((artifact_sha256, "artifactSha256"),
                         (authorization_sha256, "authorizationSha256")):
        if value is not None:
            _sha(value, label)
    previous = ledger["events"][-1]["eventSha256"] if ledger["events"] else None
    event = {
        "sequence": len(ledger["events"]) + 1,
        "occurredAtUtc": (occurred_at or dt.datetime.now(dt.timezone.utc)).isoformat(),
        "actor": _text(actor, "actor", minimum=2, maximum=160),
        "clipId": clip_id,
        "split": clip["split"],
        "operation": operation,
        "decision": decision,
        "artifactSha256": artifact_sha256,
        "authorizationSha256": authorization_sha256,
        "previousEventSha256": previous,
        "eventSha256": "",
        "reason": _text(reason, "ledger reason", maximum=500),
    }
    event["eventSha256"] = _ledger_event_hash(event)
    ledger["events"].append(event)
    if decision == "CONTAMINATED":
        ledger["independenceStatus"] = "CONTAMINATED_FOR_TUNING"
    elif (clip["split"] == "SEALED_DEVELOPMENT_EVALUATION" and
          operation in {"RUNNER_INFERENCE", "FINAL_EVALUATION", "AGGREGATION"} and
          decision == "AUTHORIZED" and
          ledger["independenceStatus"] == "SEALED"):
        ledger["independenceStatus"] = "OPENED_ONCE_FOR_EVALUATION"
    validate_ledger(ledger)
    atomic_write_json(ledger_path, ledger)
    return event


def authorize_clip_operation(dataset_path: pathlib.Path, ledger_path: pathlib.Path, *,
                             clip_id: str, actor: str, operation: str,
                             authorization_path: pathlib.Path | None = None,
                             artifact_sha256: str | None = None,
                             retuning: bool = False,
                             now: dt.datetime | None = None) -> dict:
    dataset, _ = read_json(dataset_path)
    validate_dataset(dataset)
    clip = next((item for item in dataset["clips"] if item["clipId"] == clip_id), None)
    if clip is None:
        raise ValueError("Unknown clip ID")
    if clip["split"] != "SEALED_DEVELOPMENT_EVALUATION":
        return append_ledger_event(ledger_path, dataset, actor=actor, clip_id=clip_id,
                                   operation=operation, decision="AUTHORIZED",
                                   reason="Non-sealed DEVELOPMENT operation authorized by frozen registry.",
                                   artifact_sha256=artifact_sha256, occurred_at=now)
    if operation == "ANNOTATION":
        return append_ledger_event(
            ledger_path, dataset, actor=actor, clip_id=clip_id,
            operation=operation, decision="AUTHORIZED",
            reason="Blind human annotation authorized before sealed-result unsealing; predictions remain inaccessible.",
            artifact_sha256=artifact_sha256, occurred_at=now)
    if retuning:
        event = append_ledger_event(ledger_path, dataset, actor=actor, clip_id=clip_id,
                                    operation="RETUNING_CONTAMINATION", decision="CONTAMINATED",
                                    reason="Sealed results were requested for retuning; independence is irreversibly lost.",
                                    artifact_sha256=artifact_sha256, occurred_at=now)
        return event
    authorization_sha = None
    try:
        if authorization_path is None:
            raise ValueError("Sealed clip requires explicit unseal authorization")
        authorization, raw = read_json(authorization_path)
        authorization_sha = sha256_bytes(raw)
        validate_unseal_authorization(authorization, dataset, clip_id, now=now)
    except (ValueError, OSError) as error:
        append_ledger_event(ledger_path, dataset, actor=actor, clip_id=clip_id,
                            operation="ACCESS_ATTEMPT", decision="DENIED", reason=str(error),
                            artifact_sha256=artifact_sha256,
                            authorization_sha256=authorization_sha, occurred_at=now)
        raise
    return append_ledger_event(ledger_path, dataset, actor=actor, clip_id=clip_id,
                               operation=operation, decision="AUTHORIZED",
                               reason="Explicit sealed-evaluation authorization validated.",
                               artifact_sha256=artifact_sha256,
                               authorization_sha256=authorization_sha, occurred_at=now)
