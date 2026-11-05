"""Compare offline person-detection proposals with a coach-marked field layout (same frame).

Offline, read-only: reads two JSON files, prints/writes a report. Never persists anywhere else.
This is an estimate on the clips it is given, NOT a validation of the detector: extra boxes include
sideline people and referees, so precision is deliberately not reported, only counts for review.

Geometry mirrors shared/fieldCalibration.ts (4 coach-clicked field corners -> homography ->
attacker-view diagram frame, yards). Matching tolerance is fixed at 2.0 yards before any run.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

TOLERANCE_YARDS = 2.0


def _signed_area(p):
    return sum(p[i][0] * p[(i + 1) % 4][1] - p[(i + 1) % 4][0] * p[i][1] for i in range(4)) / 2


def _convex(p):
    sign = 0
    for i in range(4):
        a, b, c = p[i], p[(i + 1) % 4], p[(i + 2) % 4]
        cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
        if abs(cross) < 1e-9:
            return False
        s = 1 if cross > 0 else -1
        if sign == 0:
            sign = s
        elif s != sign:
            return False
    return True


def _homography(src, dst):
    a, b = [], []
    for (x, y), (X, Y) in zip(src, dst):
        a.append([x, y, 1, 0, 0, 0, -x * X, -y * X]); b.append(X)
        a.append([0, 0, 0, x, y, 1, -x * Y, -y * Y]); b.append(Y)
    return np.append(np.linalg.solve(np.array(a, float), np.array(b, float)), 1.0).reshape(3, 3)


def _apply(h, p):
    v = h @ np.array([p[0], p[1], 1.0])
    return v[0] / v[2], v[1] / v[2]


def build_mapper(cal):
    pts = [(q["x"], q["y"]) for q in cal["imagePoints"]]
    d, w = float(cal["lineSpacingYards"]), float(cal["fieldWidthYards"])
    # Lateral reference lines (e.g. the two rows of hash marks) are centred on the field; default = sidelines.
    wr = float(cal.get("rectangleWidthYards") or w)
    if not (5.0 <= wr <= w):
        raise ValueError("lateral reference width outside the valid range")
    offset14 = float(cal["rectangleOffsetYards"]) if cal.get("rectangleOffsetYards") is not None else (w - wr) / 2
    if not (0.0 <= offset14 <= w - wr + 1e-9):
        raise ValueError("rectangle offset outside the field")
    offset23 = w - wr - offset14
    if not _convex(pts):
        raise ValueError("calibration points do not form a visible rectangle")
    mirrored = _signed_area(pts) < 0
    target = ([(wr, 0), (0, 0), (0, d), (wr, d)] if mirrored else [(0, 0), (wr, 0), (wr, d), (0, d)])
    h = _homography(pts, target)
    ball = _apply(h, (cal["ball"]["x"], cal["ball"]["y"]))
    direction = 1 if cal["attackToward"] == "B" else -1

    side_at_x0 = offset23 if mirrored else offset14   # after mirroring, x = 0 is the edge of points 2 and 3

    def to_diagram(p):
        x, y = _apply(h, p)
        return (w - side_at_x0 - x if direction == 1 else side_at_x0 + x), direction * (y - ball[1])

    return to_diagram, w, (direction * (0 - ball[1]), direction * (d - ball[1]))


def compare(layout: dict, detections: dict, tolerance: float = TOLERANCE_YARDS) -> dict:
    to_diagram, width, (da, db) = build_mapper(layout["calibration"])
    coach = [(p["id"], p["side"], to_diagram((p["image"]["x"], p["image"]["y"]))) for p in layout["players"]]
    dets = []
    for b in detections["boxes"]:
        u, d = to_diagram(((b["x1"] + b["x2"]) / 2, b["y2"]))  # feet = bottom centre of the box
        dets.append({"u": u, "d": d, "score": b["score"], "group": b.get("group")})
    lo, hi = min(da, db), max(da, db)
    in_field = [x for x in dets if -2 <= x["u"] <= width + 2 and lo <= x["d"] <= hi]
    pairs = sorted(
        ((np.hypot(c[2][0] - x["u"], c[2][1] - x["d"]), ci, di)
         for ci, c in enumerate(coach) for di, x in enumerate(in_field)),
        key=lambda t: t[0],
    )
    used_c, used_d, matched, matched_sides = set(), set(), [], []
    for dist, ci, di in pairs:
        if dist > tolerance:
            break
        if ci in used_c or di in used_d:
            continue
        used_c.add(ci); used_d.add(di); matched.append(dist)
        matched_sides.append({"side": coach[ci][1], "group": in_field[di]["group"]})
    missed = [{"id": coach[i][0], "side": coach[i][1]} for i in range(len(coach)) if i not in used_c]
    extras = [{"u": round(x["u"], 1), "d": round(x["d"], 1), "score": round(x["score"], 2)}
              for i, x in enumerate(in_field) if i not in used_d]
    return {
        "toleranceYards": tolerance,
        "coachPlayers": len(coach),
        "detectionsTotal": len(dets),
        "detectionsInCalibratedField": len(in_field),
        "matched": len(matched),
        "recall": round(len(matched) / len(coach), 3) if coach else None,
        "medianErrorYards": round(float(np.median(matched)), 2) if matched else None,
        "matchedSides": matched_sides,  # coach side + detector colour group of each matched pair (group may be None)
        "missedCoachPlayers": missed,
        "unmatchedDetectionsInField": extras,
        "note": "Unmatched detections may be referees, coaches or true players the coach did not mark; review by a human.",
    }


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--layout", required=True, type=Path)
    p.add_argument("--detections", required=True, type=Path)
    p.add_argument("--out", type=Path)
    a = p.parse_args(argv)
    report = compare(json.loads(a.layout.read_text("utf-8")), json.loads(a.detections.read_text("utf-8")))
    text = json.dumps(report, indent=1)
    if a.out:
        a.out.write_text(text, encoding="utf-8")
    print(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
