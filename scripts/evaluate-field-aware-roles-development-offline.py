#!/usr/bin/env python3
"""VQC 7.4.7: freeze manual role selection without GOLD; evaluate only afterward.

No role model is trained or implied. Labels apply to detection IDs on one
frame, not cross-frame tracked identities. Only OFFICIAL, TEAM_STAFF and
OTHER_PERSON manually marked by coach in the field-retained subset become
hypothetical exclusions. UNKNOWN, ATHLETE and unreviewed candidates stay.
"""
from __future__ import annotations
import argparse
from collections import Counter
import importlib.util
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[1]

def contract_module():
    spec=importlib.util.spec_from_file_location(
        "vqc_role_trial_contract",ROOT/"scripts"/"vqc-role-review-contract-offline.py")
    if not spec or not spec.loader:raise ValueError("ROLE_CONTRACT_NOT_FOUND")
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def inputs(manifest_path,polygon_path,baseline_path,tiled_path,
           field_proposal_path,role_review_path):
    rules=contract_module()
    field,geom,manifest,polygon,baseline,tiled,field_proposal,hashes,eligible=rules.context(
        manifest_path,polygon_path,baseline_path,tiled_path,field_proposal_path)
    review,review_sha=geom.json_source(role_review_path)
    review_stats=rules.validate_review(review,hashes,eligible)
    return rules,field,geom,manifest,polygon,baseline,tiled,field_proposal,\
        {**hashes,"roleReview":review_sha},eligible,review,review_stats

def propose(manifest_path,polygon_path,baseline_path,tiled_path,
            field_proposal_path,role_review_path):
    (rules,field,geom,manifest,polygon,baseline,tiled,field_proposal,hashes,
     eligible,review,review_stats)=inputs(
        manifest_path,polygon_path,baseline_path,tiled_path,
        field_proposal_path,role_review_path)
    labels={(e["frameIndex"],e["detectionId"]):e["role"] for e in review["entries"]}
    retained=0;excluded=0
    by_role=Counter();by_source=Counter();by_zone=Counter()
    frames=[]
    for f in field_proposal["frames"]:
        fi=f["frameIndex"];row=[]
        for c in f["candidates"]:
            id=c["detectionId"]
            base_retained=c["proposedRetainForReview"]
            role=labels.get((fi,id)) if base_retained else None
            role_excluded=base_retained and role in rules.EXCLUDABLE
            would_keep=base_retained and not role_excluded
            if would_keep:retained+=1
            if role_excluded:
                excluded+=1
                by_role[role]+=1
                by_source[c["sourceGroup"]]+=1
                by_zone[c["zone"]]+=1
            row.append({"detectionId":id,"sourceGroup":c["sourceGroup"],
                        "zone":c["zone"],"manualRole":role,
                        "fieldRetained":base_retained,
                        "roleReviewEligible":base_retained,
                        "hypotheticallyExcludedByRole":bool(role_excluded),
                        "hypotheticallyRetained":bool(would_keep)})
        frames.append({"frameIndex":fi,"candidates":row,
                       "retainedAfterRole":sum(r["hypotheticallyRetained"] for r in row),
                       "excludedByRole":sum(r["hypotheticallyExcludedByRole"] for r in row)})
    if retained+excluded!=len(eligible):
        raise ValueError("ROLE_SELECTION_MUST_PARTITION_ALL_FIELD_CANDIDATES")
    return {"contract":rules.PROPOSAL_CONTRACT,
            "status":"GOLD_BLIND_MANUAL_ROLE_PROPOSAL_ONLY",
            "sourceHashes":hashes,
            "sourceVideoSha256":manifest["sourceVideoSha256"],
            "snapId":manifest["snapId"],"analysisRunId":manifest["analysisRunId"],
            "humanReviewedCount":review_stats["reviewed"],
            "humanUnreviewedCount":review_stats["unreviewed"],
            "humanRoleCounts":review_stats["byRole"],
            "fieldRetained":len(eligible),
            "hypotheticallyRetained":retained,
            "hypotheticallyExcludedByRole":excluded,
            "excludedByRole":dict(sorted(by_role.items())),
            "excludedBySource":dict(sorted(by_source.items())),
            "excludedByZone":dict(sorted(by_zone.items())),
            "retainsAllDetectorAndTrackerInputs":True,
            "automaticRoleInference":False,
            "defaultForUnknownOrUnreviewed":"RETAIN",
            "canUseInTacticalOrProductionAnalysis":False,
            "frames":frames,
            "caveats":[
                "Manual visual candidate role is not a learned or automatic classifier.",
                "No cross-frame identity or role propagation is performed.",
                "Only a hypothetical downstream review subset changes; no real detection is deleted.",
                "Evaluate losses with coach GOLD strictly after this proposal is frozen."
            ]}

def report_metrics(audit,gold,candidates):
    matches=audit.match_boxes([b["box"] for b in gold],[c["box"] for c in candidates])
    tp=len(matches);fp=len(candidates)-tp;fn=len(gold)-tp
    precision=tp/(tp+fp) if tp+fp else 0.
    recall=tp/(tp+fn) if tp+fn else 0.
    f1=2*precision*recall/(precision+recall) if precision+recall else 0.
    return {"tp":tp,"fp":fp,"fn":fn,"precision":round(precision,6),
            "recall":round(recall,6),"f1":round(f1,6),
            "matchedGold":{g for g,_,_ in matches}}

def evaluate(manifest_path,polygon_path,baseline_path,tiled_path,
             field_proposal_path,role_review_path,role_proposal_path,
             gold_path,field_evaluation_path):
    (rules,field,geom,manifest,polygon,baseline,tiled,field_proposal,hashes,
     eligible,review,review_stats)=inputs(
        manifest_path,polygon_path,baseline_path,tiled_path,
        field_proposal_path,role_review_path)
    saved,_=geom.json_source(role_proposal_path)
    actual=propose(manifest_path,polygon_path,baseline_path,tiled_path,
                   field_proposal_path,role_review_path)
    if saved!=actual:raise ValueError("ROLE_PROPOSAL_NOT_FROZEN_OR_HASH_MISMATCH")
    gold,gh=geom.json_source(gold_path)
    annotator=rules.load("vqc_role_gold","annotate-players-offline.py")
    annotator.validate_gold(gold,manifest)
    if (gold.get("datasetSplit")!="DEVELOPMENT" or
        any(b.get("annotationMethod")!="MANUAL"
            for f in gold["frames"] for b in f["boxes"])):
        raise ValueError("INDEPENDENT_MANUAL_DEVELOPMENT_GOLD_REQUIRED")
    field_report,_=geom.json_source(field_evaluation_path)
    if (field_report.get("contract")!="VQC-7.4.6-FIELD-ZONE-PAIRED-EVALUATION-01" or
        field_report.get("status")!="DEVELOPMENT_DESCRIPTIVE_ONLY_NOT_CERTIFIED" or
        field_report.get("sourceHashes")!={**{k:hashes[k] for k in
             ("manifest","polygon","baseline","tiled")},"coachGold":gh}):
        raise ValueError("FIELD_BENCHMARK_GOLD_HASH_MISMATCH")
    by_gold={f["frameIndex"]:f["boxes"] for f in gold["frames"]}
    by_tiles={f["frameIndex"]:f["candidates"] for f in tiled["frames"]}
    by_role={f["frameIndex"]:f["candidates"] for f in saved["frames"]}
    counter={k:Counter() for k in ("fieldAware","fieldAndRole")}
    lost=[];frame_rows=[];excluded_candidates=0
    for mf in manifest["frames"]:
        i=mf["index"];g=by_gold[i];all_items=by_tiles[i];rules_frame=by_role[i]
        if [c["detectionId"] for c in all_items]!=[x["detectionId"] for x in rules_frame]:
            raise ValueError("ROLE_PROPOSAL_ORDER_MISMATCH")
        current_field=[c for c,state in zip(all_items,rules_frame) if state["fieldRetained"]]
        current_role=[c for c,state in zip(all_items,rules_frame)
                      if state["hypotheticallyRetained"]]
        field_match=report_metrics(field.audit if hasattr(field,"audit") else
              rules.load("vqc_role_audit","audit-player-detection-errors-offline.py"),g,current_field)
        # Match using the same maximum-cardinality IoU algorithm as VQC 7.3.3.
        audit=rules.load("vqc_role_audit_metrics","audit-player-detection-errors-offline.py")
        role_match=report_metrics(audit,g,current_role)
        for name,item in (("fieldAware",field_match),("fieldAndRole",role_match)):
            for metric in ("tp","fp","fn"):counter[name][metric]+=item[metric]
        for gi in sorted(field_match["matchedGold"]-role_match["matchedGold"]):
            box=g[gi]
            lost.append({"frameIndex":i,"annotationId":box["annotationId"],
                         "athleteId":box.get("athleteId")})
        exclusions=sum(state["hypotheticallyExcludedByRole"] for state in rules_frame)
        excluded_candidates+=exclusions
        frame_rows.append({"frameIndex":i,"fieldTP":field_match["tp"],
            "fieldFP":field_match["fp"],"fieldAndRoleTP":role_match["tp"],
            "fieldAndRoleFP":role_match["fp"],
            "excludedByManualRole":exclusions})
    def summarize(c):
        tp,fp,fn=c["tp"],c["fp"],c["fn"]
        precision=tp/(tp+fp) if tp+fp else 0.
        recall=tp/(tp+fn) if tp+fn else 0.
        f1=2*precision*recall/(precision+recall) if precision+recall else 0.
        return {"tp":tp,"fp":fp,"fn":fn,
                "precision":round(precision,6),
                "recall":round(recall,6),"f1":round(f1,6)}
    metrics={k:summarize(value) for k,value in counter.items()}
    if any(metrics["fieldAware"][key]!=field_report["metrics"]["hypothetical"][key]
           for key in ("tp","fp","fn")):
        raise ValueError("FIELD_AWARE_BENCHMARK_PARITY_MISMATCH")
    if excluded_candidates!=saved["hypotheticallyExcludedByRole"]:
        raise ValueError("ROLE_EXCLUSION_COUNT_MISMATCH")
    return {"contract":"VQC-7.4.7-ROLE-PAIRED-EVALUATION-01",
            "status":"DEVELOPMENT_MANUAL_REVIEW_DESCRIPTIVE_NOT_CERTIFIED",
            "sourceHashes":{**hashes,"coachGold":gh},
            "metrics":metrics,
            "deltaVsFieldAware":{k:metrics["fieldAndRole"][k]-metrics["fieldAware"][k]
                                 for k in ("tp","fp","fn","f1")},
            "reviewStats":{"reviewed":review_stats["reviewed"],
                           "unreviewed":review_stats["unreviewed"],
                           "byRole":review_stats["byRole"]},
            "excludedByRole":saved["excludedByRole"],
            "lostGoldMatchesVsFieldAware":lost,
            "perFrame":frame_rows,
            "automaticRoleClassification":False,
            "canDeployOrUseInTracking":False,
            "caveats":[
                "This is a human-selected per-detection role pilot, not AI role accuracy.",
                "No cross-frame identity supervision, training, or tracker improvement is asserted.",
                "An unreviewed detection is always retained.",
                "Evaluate independent DEVELOPMENT clips before considering automated role filtering."
            ]}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("propose","evaluate"))
    for name in ("manifest","polygon","baseline","tiled","field-proposal",
                 "role-review","out"):
        p.add_argument("--"+name,required=True)
    for name in ("role-proposal","gold","field-evaluation"):
        p.add_argument("--"+name)
    p.add_argument("--development-confirmed",action="store_true")
    args=p.parse_args()
    try:
        if not args.development_confirmed:raise ValueError("DEVELOPMENT_CONFIRMATION_REQUIRED")
        rules=contract_module()
        names=("manifest","polygon","baseline","tiled","field_proposal","role_review")
        source=[rules.load("vqc_role_paths","vqc-field-aware-geometry-offline.py").private_input(
            Path(getattr(args,name))) for name in names]
        out_path=Path(args.out)
        if args.mode=="propose":
            if any(getattr(args,n) for n in ("role_proposal","gold","field_evaluation")):
                raise ValueError("PROPOSAL_MUST_NOT_READ_GOLD")
            result=propose(*source)
            if result!=propose(*source):raise ValueError("INPUT_CHANGED_DURING_ROLE_PROPOSAL")
        else:
            if not all((args.role_proposal,args.gold,args.field_evaluation)):
                raise ValueError("FROZEN_ROLE_PROPOSAL_AND_GOLD_REQUIRED")
            geom=rules.load("vqc_role_extra_paths","vqc-field-aware-geometry-offline.py")
            others=[geom.private_input(Path(getattr(args,name))) for name in
                    ("role_proposal","gold","field_evaluation")]
            if len(set(source+others))!=len(source)+len(others):
                raise ValueError("INPUT_PATHS_NOT_DISTINCT")
            result=evaluate(*source,*others)
        if out_path.resolve(strict=False) in source:
            raise ValueError("OUTPUT_OVERWRITES_SOURCE")
        output=rules.write_exclusive_json(out_path,result)
        print(json.dumps({
            "status":result["status"],"output":str(output),
            "manualReviewOnly":True,
            "reviewed":result.get("humanReviewedCount",result.get("reviewStats",{}).get("reviewed")),
            "hypotheticallyExcluded":result.get("hypotheticallyExcludedByRole"),
            "metrics":result.get("metrics"),"lostGoldMatches":len(result.get("lostGoldMatchesVsFieldAware",[])),
            "productionPromotion":False
        },ensure_ascii=False,indent=2))
        return 0
    except Exception as exc:
        print("VQC_ROLE_EVALUATION_BLOCKED: "+str(exc),file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())
