#!/usr/bin/env python3
"""Validate VQC 7.3.4-E/F registries, intakes and access ledgers locally."""

from __future__ import annotations

import argparse
import json
import pathlib
import sys

import multiclip_tracking_dataset as contracts


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="command", required=True)

    assignment = subparsers.add_parser("assignment-hash")
    assignment.add_argument("--dataset", required=True)

    validate = subparsers.add_parser("validate")
    validate.add_argument("--dataset", required=True)
    validate.add_argument("--anchor")
    validate.add_argument("--clip-id")
    validate.add_argument("--ledger")
    validate.add_argument("--actor")
    validate.add_argument("--unseal-authorization")

    access = subparsers.add_parser("access")
    access.add_argument("--dataset", required=True)
    access.add_argument("--ledger", required=True)
    access.add_argument("--clip-id", required=True)
    access.add_argument("--actor", required=True)
    access.add_argument("--operation", required=True, choices=[
        "ANNOTATION", "RUNNER_INFERENCE", "FINAL_EVALUATION", "AGGREGATION"
    ])
    access.add_argument("--unseal-authorization")
    access.add_argument("--artifact-sha256")
    access.add_argument("--retuning", action="store_true")

    register_intake = subparsers.add_parser("register-intake")
    register_intake.add_argument("--source-root", required=True)
    register_intake.add_argument("--relative-path", required=True)
    register_intake.add_argument("--intake", required=True)
    register_intake.add_argument("--ledger", required=True)
    register_intake.add_argument("--intake-id", required=True)
    register_intake.add_argument("--video-id", required=True)
    register_intake.add_argument("--clip-id", required=True)
    register_intake.add_argument("--correlation-group-id", required=True)
    register_intake.add_argument("--actor", required=True)
    register_intake.add_argument("--confirmation-reference", required=True)
    register_intake.add_argument("--origin-statement", required=True)
    register_intake.add_argument("--authorization-id", required=True)
    register_intake.add_argument("--related-media", action="append", required=True)

    validate_intake = subparsers.add_parser("validate-intake")
    validate_intake.add_argument("--intake", required=True)
    validate_intake.add_argument("--ledger", required=True)
    validate_intake.add_argument("--verify-source", action="store_true")

    args = parser.parse_args(argv)
    try:
        if args.command == "register-intake":
            result = contracts.register_intake(
                source_root=pathlib.Path(args.source_root), relative_path=args.relative_path,
                intake_path=pathlib.Path(args.intake), ledger_path=pathlib.Path(args.ledger),
                intake_id=args.intake_id, provisional_video_id=args.video_id,
                provisional_clip_id=args.clip_id,
                correlation_group_id=args.correlation_group_id, actor=args.actor,
                confirmation_reference=args.confirmation_reference,
                origin_statement=args.origin_statement, authorization_id=args.authorization_id,
                declared_related_media=args.related_media)
            print(json.dumps({
                "status": "VALID",
                "intakeId": result["intake"]["intakeId"],
                "provisionalVideoId": result["intake"]["provisionalVideoId"],
                "provisionalClipId": result["intake"]["provisionalClipId"],
                "correlationGroupId": result["intake"]["correlation"]["correlationGroupId"],
                "intendedSplit": result["intake"]["intendedSplit"],
                "lifecycleStatus": result["intake"]["lifecycle"]["status"],
                "sourceVideoBytes": result["intake"]["source"]["sourceVideoBytes"],
                "sourceVideoSha256": result["intake"]["source"]["sourceVideoSha256"],
                "intakeSha256": result["intakeSha256"],
                "ledgerSha256": result["ledgerSha256"],
            }, ensure_ascii=False))
            return 0
        if args.command == "validate-intake":
            intake_path = pathlib.Path(args.intake)
            ledger_path = pathlib.Path(args.ledger)
            intake, intake_raw = contracts.read_json(intake_path)
            ledger, ledger_raw = contracts.read_json(ledger_path)
            contracts.validate_intake_with_ledger(intake, ledger)
            if args.verify_source:
                contracts.verify_intake_source(intake)
            print(json.dumps({
                "status": "VALID",
                "intakeId": intake["intakeId"],
                "version": intake["version"],
                "ledgerVersion": ledger["version"],
                "sourceVerified": args.verify_source,
                "intakeSha256": contracts.sha256_bytes(intake_raw),
                "ledgerSha256": contracts.sha256_bytes(ledger_raw),
            }, ensure_ascii=False))
            return 0
        dataset_path = pathlib.Path(args.dataset)
        dataset, dataset_raw = contracts.read_json(dataset_path)
        if args.command == "assignment-hash":
            print(json.dumps({
                "datasetId": dataset.get("datasetId"),
                "assignmentSha256": contracts.split_assignment_sha256(dataset),
            }))
            return 0
        contracts.validate_dataset(dataset)
        if args.command == "validate":
            result = {
                "status": "VALID",
                "datasetId": dataset["datasetId"],
                "datasetSha256": contracts.sha256_bytes(dataset_raw),
                "videos": len(dataset["videos"]),
                "clips": len(dataset["clips"]),
                "splits": {split: sum(clip["split"] == split for clip in dataset["clips"])
                           for split in sorted(contracts.SPLITS)},
            }
            if args.anchor:
                if not args.ledger or not args.actor:
                    raise ValueError("Anchor validation requires access ledger and actor")
                clip_id = args.clip_id
                if clip_id is None:
                    if len(dataset["clips"]) != 1:
                        raise ValueError("Anchor validation requires an explicit clip ID")
                    clip_id = dataset["clips"][0]["clipId"]
                contracts.authorize_clip_operation(
                    dataset_path, pathlib.Path(args.ledger), clip_id=clip_id,
                    actor=args.actor, operation="ANNOTATION",
                    authorization_path=(pathlib.Path(args.unseal_authorization)
                                        if args.unseal_authorization else None))
                anchor_path = pathlib.Path(args.anchor)
                anchor, anchor_raw = contracts.read_json(anchor_path)
                contracts.validate_anchor_against_dataset(
                    anchor, dataset, contracts.sha256_bytes(dataset_raw))
                if anchor["lineage"]["clipId"] != clip_id:
                    raise ValueError("Anchor does not match the authorized clip")
                result["anchor"] = {
                    "clipId": anchor["lineage"]["clipId"],
                    "sha256": contracts.sha256_bytes(anchor_raw),
                    "athletes": len(anchor["athletes"]),
                    "completionStatus": anchor["completionStatus"],
                }
            print(json.dumps(result, ensure_ascii=False))
            return 0
        event = contracts.authorize_clip_operation(
            dataset_path, pathlib.Path(args.ledger), clip_id=args.clip_id,
            actor=args.actor, operation=args.operation,
            authorization_path=(pathlib.Path(args.unseal_authorization)
                                if args.unseal_authorization else None),
            artifact_sha256=args.artifact_sha256, retuning=args.retuning)
        print(json.dumps({"status": event["decision"], "event": event}, ensure_ascii=False))
        return 0
    except (ValueError, OSError, KeyError, TypeError) as error:
        print("Multiclip validation failed: " + str(error), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
