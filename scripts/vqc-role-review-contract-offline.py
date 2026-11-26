#!/usr/bin/env python3
"""VQC 7.4.7 — offline, GOLD-blind human role review contract and provenance.

The user reviews *detections*, not people/track IDs. No model is trained,
no identities are inferred, and NO role is propagated between frames.
Only explicitly human-confirmed nonparticipant roles are eligible for
hypothetical exclusion; UNKNOWN and unreviewed ALWAYS retain.
"""
from __future__ import annotations
import hashlib
import importlib.util
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
REVIEW_CONTRACT="VQC-7.4.7-HUMAN-ROLE-REVIEW-01"
PROPOSAL_CONTRACT="VQC-7.4.7-ROLE-SELECTION-PROPOSAL-01"
ROLE_VALUES=frozenset({"ATHLETE","OFFICIAL","TEAM_STAFF","OTHER_PERSON","UNKNOWN"})
EXCLUDABLE=frozenset({"OFFICIAL","TEAM_STAFF","OTHER_PERSON"})

def load(name:str,filename:str):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/filename)
    if spec is None or spec.loader is None:
        raise ValueError("LOCAL_VALIDATOR_MISSING")
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def context(manifest_path:Path,polygon_path:Path,baseline_path:Path,
            tiled_path:Path,field_proposal_path:Path):
    field=load("vqc_role_field","field-aware-selection-development-offline.py")
    geometry,audit,manifest,polygon,baseline,tiled,hashes=field.validated(
        manifest_path,polygon_path,baseline_path,tiled_path)
    field_proposal,proposal_sha=geometry.json_source(field_proposal_path)
    if field_proposal!=field.propose(manifest_path,polygon_path,baseline_path,tiled_path):
        raise ValueError("FIELD_PROPOSAL_HASH_OR_CONTENT_MISMATCH")
    expected={**hashes,"fieldProposal":proposal_sha}
    by_tile={frame["frameIndex"]:frame["candidates"] for frame in tiled["frames"]}
    by_zone={frame["frameIndex"]:frame["candidates"] for frame in field_proposal["frames"]}
    eligible={}
    for reference in manifest["frames"]:
        i=reference["index"]
        zones=by_zone[i]
        candidates=by_tile[i]
        if [c["detectionId"] for c in candidates]!=[z["detectionId"] for z in zones]:
            raise ValueError("FRAME_PROPOSAL_DETECTIONS_OUT_OF_ORDER")
        for candidate,zone in zip(candidates,zones):
            if zone["proposedRetainForReview"] is True:
                eligible[(i,candidate["detectionId"])]={
                    "box":candidate["box"],
                    "modelScore":candidate["modelScore"],
                    "sourceGroup":zone["sourceGroup"],
                    "zone":zone["zone"]
                }
    return field,geometry,manifest,polygon,baseline,tiled,field_proposal,expected,eligible

def validate_review(document:dict, expected_hashes:dict, eligible:dict)->dict:
    keys={"contract","datasetSplit","provenance","humanConfirmed",
          "roleScope","sourceHashes","entries"}
    if not isinstance(document,dict) or set(document)!=keys:
        raise ValueError("ROLE_REVIEW_CONTRACT_KEYS_INVALID")
    if (document["contract"]!=REVIEW_CONTRACT or
        document["datasetSplit"]!="DEVELOPMENT" or
        document["provenance"]!="PER_CANDIDATE_HUMAN_VISUAL_REVIEW" or
        document["humanConfirmed"] is not True or
        document["roleScope"]!="FIELD_AWARE_RETAINED_ONLY"):
        raise ValueError("HUMAN_ROLE_REVIEW_NOT_CONFIRMED")
    if document["sourceHashes"]!=expected_hashes:
        raise ValueError("ROLE_REVIEW_INPUT_HASH_MISMATCH")
    entries=document["entries"]
    if not isinstance(entries,list) or len(entries)>len(eligible):
        raise ValueError("INVALID_ROLE_REVIEW_ENTRY_COUNT")
    seen=set()
    counts={}
    for item in entries:
        if not isinstance(item,dict) or set(item)!={"frameIndex","detectionId","role","method"}:
            raise ValueError("ROLE_ENTRY_SCHEMA_INVALID")
        i=item["frameIndex"];identifier=item["detectionId"]
        if (type(i) is not int or not isinstance(identifier,str) or
            (i,identifier) not in eligible):
            raise ValueError("REVIEW_ENTRY_NOT_RETAINED_IN_FIELD_PROPOSAL")
        if item["role"] not in ROLE_VALUES or item["method"]!="MANUAL_EXPLICIT":
            raise ValueError("UNSUPPORTED_OR_INFERRED_ROLE")
        key=(i,identifier)
        if key in seen:raise ValueError("DUPLICATE_ROLE_ANNOTATION")
        seen.add(key)
        counts[item["role"]]=counts.get(item["role"],0)+1
    return {"reviewed":len(entries),"unreviewed":len(eligible)-len(entries),
            "byRole":dict(sorted(counts.items()))}

def source_paths(args):
    geometry=load("vqc_role_paths","vqc-field-aware-geometry-offline.py")
    names=("manifest","polygon","baseline","tiled","field_proposal")
    paths=[geometry.private_input(Path(getattr(args,n))) for n in names]
    if len(set(paths))!=len(paths):
        raise ValueError("DUPLICATE_INPUT_PATH")
    return geometry,paths

def write_exclusive_json(path:Path,data:dict):
    path=load("vqc_role_output_paths","vqc-field-aware-geometry-offline.py").private_input(path,exists=False)
    if not path.parent.is_dir() or path.exists() or path.suffix.lower()!=".json":
        raise ValueError("EXCLUSIVE_PRIVATE_OUTPUT_JSON_REQUIRED")
    with path.open("x",encoding="utf-8") as out:
        json.dump(data,out,ensure_ascii=False,indent=2,allow_nan=False)
        out.write("\n")
    return path
