"""Offline evaluation of the automatic proposals against several coach-marked plays (DEVELOPMENT only).

Reads a folder of exported coach layouts (*.layout.json, each {"snapId", "framePath", "layout": {...}}), runs
the calibration proposal and the player proposals on each frame and compares them with what the coach marked.
Read-only and offline: it writes one report JSON and never touches Film Tagger, RawObservations, SnapMaster,
Firestore, GCS, QC, Tendency or Game Plan, never uploads and never downloads weights.

ONLY development plays may be given. If the partition of a clip is uncertain, do not include it (HOLDOUT
clips must never be used here). Nothing in this report is a validation: it is an estimate on the plays
provided. Precision is not reported (referees, coaches and sideline people are detected too).

Fixed before any run: matching tolerance 2.0 yards (offline_compare_detector_to_coach_layout), detector
config "tiles" and the colour grouping of offline_player_proposals, calibration proposal constants.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import offline_compare_detector_to_coach_layout as cmp  # noqa: E402
import offline_field_calibration_proposal as calib  # noqa: E402


DUPLICATE_TOLERANCE_SECONDS = 0.5  # same as server/football/duplicateSnap.ts


def dedupe_plays(items: list[dict], tolerance: float = DUPLICATE_TOLERANCE_SECONDS):
    """One play, one count: items on the same clip with T=0 within `tolerance` seconds are the same play. The most
    recently edited layout is kept. Items without clipId/moment are kept (never guessed to be duplicates).
    Returns (kept, skipped) where skipped lists {snapId, duplicateOf}."""
    kept: list[dict] = []
    skipped: list[dict] = []
    for item in sorted(items, key=lambda i: i["layout"].get("editedAt", ""), reverse=True):
        clip, moment = item.get("clipId"), item.get("snapMomentSeconds")
        twin = None
        if clip is not None and isinstance(moment, (int, float)):
            for k in kept:
                if k.get("clipId") == clip and isinstance(k.get("snapMomentSeconds"), (int, float)) \
                        and abs(k["snapMomentSeconds"] - moment) <= tolerance:
                    twin = k
                    break
        if twin is None:
            kept.append(item)
        else:
            skipped.append({"snapId": item["snapId"], "duplicateOf": twin["snapId"]})
    return sorted(kept, key=lambda i: i["snapId"]), skipped


def colour_purity(matched_sides: list[dict]):
    """Share of matched pairs whose colour group agrees with the BEST group->side mapping (the coach picks it
    in the panel). None when fewer than 2 matched pairs have a known colour group."""
    known = [m for m in matched_sides if m.get("group") in (0, 1)]
    if len(known) < 2:
        return None
    agree = sum(1 for m in known if (m["group"] == 0) == (m["side"] == "OFFENSE"))
    return round(max(agree, len(known) - agree) / len(known), 3)


def evaluate_play(image: np.ndarray, layout: dict, boxes: list[dict]) -> dict:
    """boxes: detector boxes (normalised x1,y1,x2,y2,score[,group])."""
    proposal = calib.propose(image)
    calibration = calib.compare_to_coach(proposal, layout)
    players = cmp.compare(layout, {"boxes": boxes})
    return {
        "calibration": {
            "proposalOk": bool(proposal.get("ok")),
            "reason": proposal.get("reason"),
            "maxErrorNormalised": calibration.get("maxErrorNormalised"),
            # The suggested spacing is NOT compared with the coach's: it spans the first to the last detected
            # yard line, while the coach marks an arbitrary pair of lines, so the two are not comparable.
        },
        "players": {
            "coachPlayers": players["coachPlayers"],
            "matched": players["matched"],
            "recall": players["recall"],
            "medianErrorYards": players["medianErrorYards"],
            "detectionsInCalibratedField": players["detectionsInCalibratedField"],
            "missedCoachPlayers": players["missedCoachPlayers"],
            "colourPurity": colour_purity(players["matchedSides"]),
        },
    }


def aggregate(plays: list[dict]) -> dict:
    total = sum(p["players"]["coachPlayers"] for p in plays)
    matched = sum(p["players"]["matched"] for p in plays)
    cal_err = [p["calibration"]["maxErrorNormalised"] for p in plays
               if p["calibration"]["proposalOk"] and p["calibration"]["maxErrorNormalised"] is not None]
    purities = [p["players"]["colourPurity"] for p in plays if p["players"]["colourPurity"] is not None]
    return {
        "plays": len(plays),
        "calibrationProposedOk": sum(1 for p in plays if p["calibration"]["proposalOk"]),
        "calibrationMaxErrorNormalisedMedian": round(float(np.median(cal_err)), 4) if cal_err else None,
        "calibrationMaxErrorNormalisedWorst": round(max(cal_err), 4) if cal_err else None,
        "playersCoachMarked": total,
        "playersMatched": matched,
        "recallMicro": round(matched / total, 3) if total else None,
        "colourPurityMedian": round(float(np.median(purities)), 3) if purities else None,
        "note": "Estimate on the development plays provided; not a validation. Precision is not reported.",
    }


def main(argv=None) -> int:
    import cv2
    import offline_person_detector_yolox as det
    import offline_player_proposals as pp

    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--layouts-dir", required=True, type=Path)
    ap.add_argument("--model", required=True, type=Path)
    ap.add_argument("--expected-model-sha256", required=True)
    ap.add_argument("--out", required=True, type=Path)
    a = ap.parse_args(argv)
    if det.sha256_file(a.model).lower() != a.expected_model_sha256.lower():
        print("model SHA-256 mismatch; refusing to run", file=sys.stderr)
        return 2
    net = cv2.dnn.readNetFromONNX(str(a.model))
    results = []
    items, duplicates = dedupe_plays([json.loads(f.read_text("utf-8")) for f in sorted(a.layouts_dir.glob("*.layout.json"))])
    for item in items:
        image = cv2.imread(item["framePath"])
        if image is None:
            print(f"cannot read frame for {item.get('snapId')}", file=sys.stderr)
            return 2
        boxes, _ = pp.group_boxes(image, det.detect(net, image, pp.CONFIG))
        res = evaluate_play(image, item["layout"], boxes)
        res["snapId"] = item["snapId"]
        results.append(res)
        print(f"{item['snapId']}: recall={res['players']['recall']} cal_ok={res['calibration']['proposalOk']}")
    report = {"kind": "OFFLINE_PROPOSAL_EVALUATION", "aggregate": aggregate(results),
              "duplicatesSkipped": duplicates, "plays": results}
    a.out.write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(json.dumps(report["aggregate"], indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
