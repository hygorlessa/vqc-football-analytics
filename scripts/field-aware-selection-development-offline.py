#!/usr/bin/env python3
"""VQC 7.4.6: separate spatial proposal (no GOLD) and paired evaluation.

All detections remain intact. Proposed outside-field exclusions are purely
hypothetical for offline A/B after the human-drawn polygon is frozen.
"""
from __future__ import annotations
import argparse
from collections import Counter
import importlib.util
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[1]

def load(name, filename):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/filename)
    if not spec or not spec.loader:raise ValueError("REQUIRED_HELPER_MISSING")
    m=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m

def validated(manifest_path,polygon_path,baseline_path,tiled_path):
    geom=load("vqc_field_geometry","vqc-field-aware-geometry-offline.py")
    audit=load("vqc_field_audit","audit-player-detection-errors-offline.py")
    detector=load("vqc_field_detector","detect-players-offline.py")
    manifest,mh=geom.checked_manifest(manifest_path)
    polygon,ph=geom.json_source(polygon_path)
    geom.validate_polygon(polygon,manifest,mh)
    for frame in manifest["frames"]:
        jpeg=detector.verified_jpeg(manifest_path.parent,frame)
        if geom.jpeg_size(jpeg)!=(polygon["imageWidth"],polygon["imageHeight"]):
            raise ValueError("STATIC_CAMERA_FRAME_RESOLUTION_CHANGED")
    baseline,bh=geom.json_source(baseline_path)
    tiled,th=geom.json_source(tiled_path)
    audit.validate_detection_document(baseline,manifest)
    audit.validate_detection_document(tiled,manifest)
    if (baseline["detectorId"]!="RFDETR_SMALL_NATIVE_PTH_LOCAL" or
        tiled["detectorId"]!="RFDETR_DENSE_TILES_FUSION_PILOT"):
        raise ValueError("UNEXPECTED_DETECTOR")
    old={f["frameIndex"]:f["candidates"] for f in baseline["frames"]}
    new={f["frameIndex"]:f["candidates"] for f in tiled["frames"]}
    if len(old)!=manifest["frameCount"] or len(new)!=manifest["frameCount"]:
        raise ValueError("DUPLICATE_OR_MISSING_FRAME")
    for key in old:
        fused=new[key];lookup={d["detectionId"]:d for d in fused}
        if len(lookup)!=len(fused) or any(lookup.get(c["detectionId"])!=c for c in old[key]):
            raise ValueError("BASELINE_NOT_PRESERVED")
    return geom,audit,manifest,polygon,baseline,tiled,{
        "manifest":mh,"polygon":ph,"baseline":bh,"tiled":th}

def propose(manifest_path,polygon_path,baseline_path,tiled_path):
    geom,_,manifest,polygon,base,tiled,hashes=validated(
        manifest_path,polygon_path,baseline_path,tiled_path)
    original={f["frameIndex"]:{d["detectionId"] for d in f["candidates"]}
              for f in base["frames"]}
    rows=[];counts=Counter()
    for frame in tiled["frames"]:
        index=frame["frameIndex"];items=[];zone_counts=Counter()
        for c in frame["candidates"]:
            zone=geom.candidate_zone(c["box"],polygon["polygonNormalized"],
                   polygon["imageWidth"],polygon["imageHeight"],polygon["marginPx"])
            source="BASELINE" if c["detectionId"] in original[index] else "NEW_TILE"
            items.append({"detectionId":c["detectionId"],"sourceGroup":source,**zone})
            counts[zone["zone"]]+=1
            counts[source+"_"+zone["zone"]]+=1
            zone_counts[zone["zone"]]+=1
        rows.append({"frameIndex":index,"candidateCount":len(items),
                     "zoneCounts":dict(sorted(zone_counts.items())),
                     "candidates":items})
    return {
        "contract":geom.SELECTION_VERSION,
        "status":"DEVELOPMENT_FIELD_ZONE_PROPOSAL_ONLY",
        "sourceHashes":hashes,
        "snapId":manifest["snapId"],"analysisRunId":manifest["analysisRunId"],
        "evidenceVersion":manifest["evidenceVersion"],
        "sourceVideoSha256":manifest["sourceVideoSha256"],
        "cameraState":"STATIC_HUMAN_CONFIRMED",
        "anchorPolicy":"BOX_BOTTOM_CENTER","marginPx":polygon["marginPx"],
        "classificationIsSpatialNotRole":True,
        "retainsAllOriginalCandidates":True,"autoDeleteDetections":False,
        "canUseInTrackingProduction":False,
        "frames":rows,"counts":dict(sorted(counts.items())),
        "policy":{
            "inside":"RETAIN_FOR_REVIEW",
            "boundary":"REVIEW_WITH_SAFETY_MARGIN",
            "outside":"HYPOTHETICALLY_EXCLUDE_ONLY_IN_OFFLINE_EVALUATION"
        },
        "caveats":[
            "Outside-field does not prove referee or nonparticipant role.",
            "Footpoint bottom-center is approximate under drone camera.",
            "Polygons require static camera; every frame must use the same dimensions.",
            "No actual detector or tracker filtering is performed."
        ]
    }

def count_matches(audit,gold,candidates):
    matches=audit.match_boxes([g["box"] for g in gold],
                              [p["box"] for p in candidates])
    return {g for g,_,_ in matches}

def evaluate(manifest_path,polygon_path,baseline_path,tiled_path,
             proposal_path,gold_path,base_bench_path,tiled_bench_path):
    geom,audit,manifest,polygon,base,tiled,hashes=validated(
        manifest_path,polygon_path,baseline_path,tiled_path)
    frozen,_=geom.json_source(proposal_path)
    if frozen!=propose(manifest_path,polygon_path,baseline_path,tiled_path):
        raise ValueError("FROZEN_PROPOSAL_MISMATCH")
    gold,gh=geom.json_source(gold_path)
    annotator=load("vqc_field_gold","annotate-players-offline.py")
    annotator.validate_gold(gold,manifest)
    if (gold.get("datasetSplit")!="DEVELOPMENT" or
        any(b.get("annotationMethod")!="MANUAL"
            for f in gold["frames"] for b in f["boxes"])):
        raise ValueError("INDEPENDENT_MANUAL_GOLD_REQUIRED")
    reports=[]
    for p,det_sha in ((base_bench_path,hashes["baseline"]),
                      (tiled_bench_path,hashes["tiled"])):
        report,_=geom.json_source(p)
        if (report.get("status")!="MEASURED_WITH_HUMAN_REFERENCE" or
            report.get("sourceHashes")!={
                "denseManifest":hashes["manifest"],"coachGold":gh,
                "detectorOutput":det_sha}):
            raise ValueError("BENCHMARK_HASH_MISMATCH")
        reports.append(report)
    by_gold={f["frameIndex"]:f["boxes"] for f in gold["frames"]}
    by_base={f["frameIndex"]:f["candidates"] for f in base["frames"]}
    by_tile={f["frameIndex"]:f["candidates"] for f in tiled["frames"]}
    by_proposal={f["frameIndex"]:f["candidates"] for f in frozen["frames"]}
    aggregate={key:Counter() for key in ("baseline","tiled","hypothetical")}
    lost_tiled=[];lost_base=[];frames=[]
    for f in manifest["frames"]:
        i=f["index"];gold_frame=by_gold[i]
        old=by_base[i];dense=by_tile[i];zones=by_proposal[i]
        if [c["detectionId"] for c in dense]!=[c["detectionId"] for c in zones]:
            raise ValueError("FROZEN_PROPOSAL_DETECTION_ORDER_MISMATCH")
        subset=[c for c,info in zip(dense,zones) if info["proposedRetainForReview"]]
        sets={
            "baseline":count_matches(audit,gold_frame,old),
            "tiled":count_matches(audit,gold_frame,dense),
            "hypothetical":count_matches(audit,gold_frame,subset)
        }
        for k,values in (("baseline",old),("tiled",dense),("hypothetical",subset)):
            tp=len(sets[k]);aggregate[k]["tp"]+=tp
            aggregate[k]["fp"]+=len(values)-tp
            aggregate[k]["fn"]+=len(gold_frame)-tp
        def lost_items(key):
            return [{"frameIndex":i,"annotationId":gold_frame[g]["annotationId"],
                     "athleteId":gold_frame[g].get("athleteId")}
                    for g in sorted(sets[key]-sets["hypothetical"])]
        old_lost=lost_items("baseline");new_lost=lost_items("tiled")
        lost_base.extend(old_lost);lost_tiled.extend(new_lost)
        frames.append({"frameIndex":i,
            "baseline":{"tp":len(sets["baseline"]),
                        "fp":len(old)-len(sets["baseline"])},
            "tiled":{"tp":len(sets["tiled"]),
                     "fp":len(dense)-len(sets["tiled"])},
            "hypothetical":{"tp":len(sets["hypothetical"]),
                            "fp":len(subset)-len(sets["hypothetical"])},
            "totalCandidates":len(dense),"retainedCandidates":len(subset),
            "outsideCandidates":len(dense)-len(subset),
            "lostTiledGoldMatches":len(new_lost)})
    for mode,report in zip(("baseline","tiled"),reports):
        if any(aggregate[mode][metric]!=report[report_key] for metric,report_key in
               (("tp","truePositive"),("fp","falsePositive"),("fn","falseNegative"))):
            raise ValueError("VERIFIED_BENCHMARK_COUNTS_MISMATCH")
    def fmt(c):
        tp,fp,fn=c["tp"],c["fp"],c["fn"]
        prec=tp/(tp+fp) if tp+fp else 0
        recall=tp/(tp+fn) if tp+fn else 0
        f1=2*prec*recall/(prec+recall) if prec+recall else 0
        return {"tp":tp,"fp":fp,"fn":fn,
                "precision":round(prec,6),"recall":round(recall,6),"f1":round(f1,6)}
    results={k:fmt(v) for k,v in aggregate.items()}
    return {
        "contract":"VQC-7.4.6-FIELD-ZONE-PAIRED-EVALUATION-01",
        "status":"DEVELOPMENT_DESCRIPTIVE_ONLY_NOT_CERTIFIED",
        "sourceHashes":{**hashes,"coachGold":gh},
        "metrics":results,
        "deltaVsTiled":{k:results["hypothetical"][k]-results["tiled"][k]
                        for k in ("tp","fp","fn","f1")},
        "goldMatchesLostVsTiled":lost_tiled,
        "goldMatchesLostVsBaseline":lost_base,
        "frames":frames,
        "appliesChangesToDetector":False,
        "canUseInTrackingProduction":False,
        "caveats":[
            "Only an offline hypothetical subset is evaluated; no boxes removed from input.",
            "Referees inside polygon remain unmatched; separate role classifier required.",
            "A single correlated clip cannot validate a universal field-aware selection policy.",
            "All gold matches lost by selection must receive a coach review."
        ]
    }

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=("propose","evaluate"))
    for name in ("manifest","polygon","baseline","tiled","out"):
        p.add_argument("--"+name,required=True)
    for name in ("proposal","gold","baseline-benchmark","tiled-benchmark"):
        p.add_argument("--"+name)
    p.add_argument("--development-confirmed",action="store_true")
    args=p.parse_args()
    try:
        if not args.development_confirmed:raise ValueError("DEVELOPMENT_CONFIRMATION_REQUIRED")
        geom=load("vqc_field_cli","vqc-field-aware-geometry-offline.py")
        base_names=("manifest","polygon","baseline","tiled")
        paths=[geom.private_input(Path(getattr(args,n))) for n in base_names]
        output=geom.private_input(Path(args.out),exists=False)
        if (output.exists() or not output.parent.is_dir() or
            output.suffix.lower()!=".json" or output in paths):
            raise ValueError("NEW_PRIVATE_OUTPUT_JSON_REQUIRED")
        if args.mode=="propose":
            if any(getattr(args,n) for n in
                   ("proposal","gold","baseline_benchmark","tiled_benchmark")):
                raise ValueError("PROPOSAL_MUST_NOT_READ_GOLD")
            result=propose(*paths)
            # Detect modification of verified inputs before writing.
            if propose(*paths)!=result:raise ValueError("INPUT_CHANGED_DURING_PROPOSAL")
        else:
            names=("proposal","gold","baseline_benchmark","tiled_benchmark")
            if any(getattr(args,n) is None for n in names):
                raise ValueError("FROZEN_PROPOSAL_AND_GOLD_REQUIRED")
            other=[geom.private_input(Path(getattr(args,n))) for n in names]
            if len(set(paths+other+[output]))!=len(paths)+len(other)+1:
                raise ValueError("INPUT_PATHS_MUST_BE_DISTINCT")
            result=evaluate(*paths,*other)
        with output.open("x",encoding="utf-8") as f:
            json.dump(result,f,ensure_ascii=False,indent=2,allow_nan=False)
            f.write("\n")
        if args.mode=="propose":
            print(json.dumps({"status":result["status"],"output":str(output),
                              "counts":result["counts"],"usedGold":False},indent=2))
        else:
            print(json.dumps({"status":result["status"],"output":str(output),
                              "metrics":result["metrics"],"deltaVsTiled":result["deltaVsTiled"],
                              "lostGoldMatches":len(result["goldMatchesLostVsTiled"]),
                              "productionPromotion":False},indent=2))
        return 0
    except Exception as e:
        print("VQC_FIELD_AWARE_BLOCKED: "+str(e),file=sys.stderr)
        return 1

if __name__=="__main__":
    raise SystemExit(main())
