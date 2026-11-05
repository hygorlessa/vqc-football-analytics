"""Offline field-calibration PROPOSAL from line geometry (single frame, no learned weights).

PROPOSALS ONLY. The four points are hypotheses from white-line detection. They are not confirmed
calibration: the coach must still confirm the points, the line spacing in yards, the field width and
the attack direction. This script never writes to Film Tagger, RawObservations, SnapMaster,
Firestore, GCS, QC, Tendency or Game Plan, never uploads, never calls Vertex and never downloads
anything. It reads one image and writes one JSON file.

Supported view (fixed, declared BEFORE evaluation): a high, roughly top-down or elevated view in which
the yard lines run within 20 degrees of horizontal and the two sidelines are steep (55 to 125 degrees).
Sideline / end-zone / behind-the-QB broadcast views are NOT supported and return ok=false.

Method (classical, no training):
  1. white-line mask: gray top-hat (kernel ~1.2% of the short side) >= TOPHAT_MIN and low saturation;
  2. probabilistic Hough segments, split into near-horizontal (yard lines) and steep (sideline candidates);
  3. collinear segments are merged and refitted by least squares;
  4. a sideline is the steep candidate that most yard-line ENDPOINTS lie on (this rejects team-area lines,
     hash-mark columns and the stadium wall, which are steep but are not where yard lines end);
  5. yard lines are kept only if they span most of the width between the two sidelines;
  6. corners = yard line x sideline intersections; the spacing in yards is only a SUGGESTION, estimated from
     gaps (a gap about twice the expected one is counted as a missing line).

Thresholds are fixed constants below and must not be tuned on evaluation clips.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np

TOPHAT_MIN = 45
SAT_MAX = 110
YARD_ANGLE_MAX_DEG = 20.0
SIDE_ANGLE_MIN_DEG, SIDE_ANGLE_MAX_DEG = 55.0, 125.0
CLUSTER_TOL_FRAC = 0.006      # of image height (yard) / width (side), position tolerance
YARD_SLOPE_TOL = 0.03
SIDE_SLOPE_TOL = 0.04
MIN_YARD_SPAN_FRAC = 0.35     # of image width, for a yard-line candidate
MIN_SIDE_SPAN_FRAC = 0.25     # of image height, for a sideline candidate
MIN_ENDPOINT_SUPPORT = 4      # yard lines that must terminate at a sideline for it to count as verified
MIN_COVER_FRAC = 0.60         # fraction of sample points ON the white-line mask along the sideline-to-sideline segment
MIN_FIELD_WIDTH_FRAC = 0.40       # of image width: minimum sideline-to-sideline distance (at 25%, 50%, 75% of height)
MIN_YARD_SEPARATION_FRAC = 0.015  # of image height: closer fitted lines are the same painted line
NOTICE = ("PROPOSAL ONLY: line-geometry hypothesis, not confirmed calibration. The coach must confirm "
          "the four points, the line spacing, the field width and the attack direction.")


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def line_mask(img: np.ndarray) -> np.ndarray:
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    sat = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)[:, :, 1]
    k = max(9, int(round(min(img.shape[:2]) * 0.012)))
    k += 1 - k % 2
    top = cv2.morphologyEx(gray, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (k, k)))
    return (((top >= TOPHAT_MIN) & (sat <= SAT_MAX)).astype(np.uint8)) * 255


def hough_segments(mask: np.ndarray):
    h, w = mask.shape
    raw = cv2.HoughLinesP(mask, 1, np.pi / 360, threshold=50, minLineLength=int(0.04 * w),
                          maxLineGap=int(0.02 * w))
    return [] if raw is None else [tuple(map(float, s[0])) for s in raw]


def _angle_deg(x1, y1, x2, y2) -> float:
    return math.degrees(math.atan2(y2 - y1, x2 - x1)) % 180.0


def split_segments(segments):
    yard, side = [], []
    for s in segments:
        a = _angle_deg(*s)
        if a <= YARD_ANGLE_MAX_DEG or a >= 180 - YARD_ANGLE_MAX_DEG:
            yard.append(s)
        elif SIDE_ANGLE_MIN_DEG <= a <= SIDE_ANGLE_MAX_DEG:
            side.append(s)
    return yard, side


def _fit(points: np.ndarray, vertical: bool):
    """Least-squares line. horizontal-ish: y = a*x + b ; steep: x = a*y + b. Returns (a, b)."""
    u, v = (points[:, 1], points[:, 0]) if vertical else (points[:, 0], points[:, 1])
    a, b = np.polyfit(u, v, 1)
    return float(a), float(b)


def cluster_lines(segments, vertical: bool, size_h: int, size_w: int):
    """Group collinear segments and refit. Each result: {a, b, pts, lo, hi} with lo/hi = extent along u."""
    if not segments:
        return []
    ref = size_h / 2.0 if vertical else size_w / 2.0
    tol = CLUSTER_TOL_FRAC * (size_w if vertical else size_h)
    slope_tol = SIDE_SLOPE_TOL if vertical else YARD_SLOPE_TOL
    items = []
    for x1, y1, x2, y2 in segments:
        pts = np.array([[x1, y1], [x2, y2]])
        a, b = _fit(pts, vertical)  # np.polyfit on 2 points is the exact line
        items.append({"a": a, "b": b, "pos": a * ref + b, "pts": pts})
    items.sort(key=lambda i: i["pos"])
    groups, cur = [], [items[0]]
    for it in items[1:]:
        if abs(it["pos"] - cur[-1]["pos"]) <= tol and abs(it["a"] - cur[-1]["a"]) <= slope_tol:
            cur.append(it)
        else:
            groups.append(cur)
            cur = [it]
    groups.append(cur)
    out = []
    for g in groups:
        pts = np.vstack([i["pts"] for i in g])
        a, b = _fit(pts, vertical)
        u = pts[:, 1] if vertical else pts[:, 0]
        out.append({"a": a, "b": b, "pts": pts, "lo": float(u.min()), "hi": float(u.max())})
    return out


def _yard_y(line, x):  # y = a x + b
    return line["a"] * x + line["b"]


def _intersect(yard, side):
    """yard: y = s x + c ; side: x = m y + d."""
    s, c, m, d = yard["a"], yard["b"], side["a"], side["b"]
    den = 1.0 - s * m
    if abs(den) < 1e-9:
        return None
    y = (s * d + c) / den
    return float(m * y + d), float(y)


def _mask_coverage(dmask, p0, p1, n=200):
    h, w = dmask.shape
    xs = np.linspace(p0[0], p1[0], n)
    ys = np.linspace(p0[1], p1[1], n)
    ok = (xs >= 0) & (xs < w) & (ys >= 0) & (ys < h)
    if not ok.any():
        return 0.0
    return float((dmask[ys[ok].astype(int), xs[ok].astype(int)] > 0).sum() / n)


def _side_x(side, y):
    return side["a"] * y + side["b"]


def _terminates(dmask, yard, side, w, reach=60, inner=8, n=20):
    """True when `yard` is white just INSIDE `side` (toward the image centre) and not white just OUTSIDE it:
    the yard line stops at that sideline. Hash-mark columns, walls and team-area lines do not stop yard lines."""
    p = _intersect(yard, side)
    if p is None:
        return False
    sign = 1.0 if p[0] < w / 2 else -1.0
    norm = (1.0 + yard["a"] ** 2) ** 0.5
    ux, uy = sign / norm, sign * yard["a"] / norm
    steps = np.linspace(inner, reach, n)
    inside = _points_coverage(dmask, [(p[0] + s * ux, p[1] + s * uy) for s in steps])
    outside = _points_coverage(dmask, [(p[0] - s * ux, p[1] - s * uy) for s in steps])
    return inside is not None and outside is not None and inside >= 0.6 and outside <= 0.3


def _points_coverage(dmask, pts):
    h, w = dmask.shape
    inside = [(int(y), int(x)) for x, y in pts if 0 <= x < w and 0 <= y < h]
    if len(inside) < 0.6 * len(pts):
        return None
    return float(np.mean([dmask[y, x] > 0 for y, x in inside]))


def pick_sidelines(yard_lines, side_lines, w, h, dmask):
    """Sideline = the steep line where the most yard lines TERMINATE (verified). If only one sideline can be
    verified (the other side is in shadow or worn), the other is the strongest plausible steep line on its half
    of the image and is reported as GEOMETRY_ONLY so the coach knows it was not verified by the yard lines."""
    quality = []
    for y in yard_lines:  # only clean, long yard lines vote
        if (y["hi"] - y["lo"]) < 0.45 * w:
            continue
        if _mask_coverage(dmask, (y["lo"], _yard_y(y, y["lo"])), (y["hi"], _yard_y(y, y["hi"]))) >= MIN_COVER_FRAC:
            quality.append(y)
    cands = {"left": [], "right": []}
    for s in side_lines:
        if (s["hi"] - s["lo"]) < MIN_SIDE_SPAN_FRAC * h:
            continue
        cov = _mask_coverage(dmask, (_side_x(s, s["lo"]), s["lo"]), (_side_x(s, s["hi"]), s["hi"]))
        if cov < 0.45:
            continue
        votes = sum(1 for y in quality if _terminates(dmask, y, s, w))
        cands["left" if _side_x(s, h / 2) < w / 2 else "right"].append((votes, cov * (s["hi"] - s["lo"]), s))
    pick: dict = {}
    for name in ("left", "right"):
        verified = [c for c in cands[name] if c[0] >= MIN_ENDPOINT_SUPPORT]
        if verified:
            best = max(verified, key=lambda c: (c[0], c[1]))
            pick[name] = (best[2], {"kind": "VERIFIED", "yardLinesTerminating": best[0]})
    for name, other in (("left", "right"), ("right", "left")):
        if name in pick or other not in pick:
            continue
        ref = pick[other][0]
        ok = [c for c in cands[name]
              if (c[2]["a"] >= ref["a"] - 0.05 if name == "right" else c[2]["a"] <= ref["a"] + 0.05)]
        if ok:
            best = max(ok, key=lambda c: c[1])
            pick[name] = (best[2], {"kind": "GEOMETRY_ONLY", "yardLinesTerminating": best[0]})
    for name in ("left", "right"):
        if name not in pick:
            return None, f"sideline_{name}_not_found"
    if _side_x(pick["left"][0], h / 2) >= _side_x(pick["right"][0], h / 2):
        return None, "sidelines_not_ordered_left_right"
    return pick, None


def _row_y(r):
    return (r["left"][1] + r["right"][1]) / 2


def estimate_intervals(ys):
    """ys sorted ascending (image y of consecutive detected yard lines). Returns interval counts between them."""
    gaps = [b - a for a, b in zip(ys, ys[1:])]
    counts, per_prev = [], None
    for g in gaps:
        if per_prev is None:
            n = 1
        else:
            n = max(1, int(round(g / per_prev)))
            n = min(n, 4)
        counts.append(n)
        per_prev = g / n
    return counts


def _convex(pts):
    sgn = 0
    for i in range(4):
        ax, ay = pts[i]
        bx, by = pts[(i + 1) % 4]
        cx, cy = pts[(i + 2) % 4]
        cross = (bx - ax) * (cy - by) - (by - ay) * (cx - bx)
        if cross == 0:
            return False
        if sgn == 0:
            sgn = 1 if cross > 0 else -1
        elif (cross > 0) != (sgn > 0):
            return False
    return True


def propose(img: np.ndarray) -> dict:
    h, w = img.shape[:2]
    mask = line_mask(img)
    segs = hough_segments(mask)
    yard_s, side_s = split_segments(segs)
    yard_c = [c for c in cluster_lines(yard_s, False, h, w) if (c["hi"] - c["lo"]) >= MIN_YARD_SPAN_FRAC * w]
    side_c = cluster_lines(side_s, True, h, w)
    diag = {"segments": len(segs), "yardSegments": len(yard_s), "sideSegments": len(side_s),
            "yardCandidates": len(yard_c), "sideCandidates": len(side_c)}
    fail = lambda reason: {"ok": False, "reason": reason, "diagnostics": diag, "notice": NOTICE}  # noqa: E731
    if len(yard_c) < 2:
        return fail("fewer_than_2_yard_lines")
    dmask = cv2.dilate(mask, np.ones((5, 5), np.uint8))
    sides, why = pick_sidelines(yard_c, side_c, w, h, dmask)
    if sides is None:
        return fail(why)
    left, right = sides["left"][0], sides["right"][0]
    diag["sidelineSupport"] = {"left": sides["left"][1], "right": sides["right"][1]}
    # Plausibility: in the supported (high) view the field spans most of the width. Two "sidelines" that are
    # close together are a wrong pair (e.g. a team-area line and the real sideline), so refuse instead of guessing.
    separation = min((right["a"] * y + right["b"]) - (left["a"] * y + left["b"]) for y in (0.25 * h, 0.5 * h, 0.75 * h))
    diag["sidelineSeparationFraction"] = round(separation / w, 3)
    if separation < MIN_FIELD_WIDTH_FRAC * w:
        return fail("field_too_narrow_in_view")

    rows = []
    for y in yard_c:
        pl, pr = _intersect(y, left), _intersect(y, right)
        if pl is None or pr is None:
            continue
        span = pr[0] - pl[0]
        if span <= 0:
            continue
        cover = _mask_coverage(dmask, pl, pr)
        if cover < MIN_COVER_FRAC:
            continue
        if not (-0.02 * h <= pl[1] <= 1.02 * h and -0.02 * h <= pr[1] <= 1.02 * h):
            continue
        # A corner that falls outside the image (the sideline leaves the frame there) cannot be proposed.
        if not (-0.01 * w <= pl[0] <= 1.01 * w and -0.01 * w <= pr[0] <= 1.01 * w):
            continue
        rows.append({"left": pl, "right": pr, "cover": float(cover)})
    rows.sort(key=lambda r: (r["left"][1] + r["right"][1]) / 2)
    merged = []  # the same painted line can yield two fitted clusters: keep the better-covered one
    for r in rows:
        if merged and abs(_row_y(r) - _row_y(merged[-1])) < MIN_YARD_SEPARATION_FRAC * h:
            if r["cover"] > merged[-1]["cover"]:
                merged[-1] = r
        else:
            merged.append(r)
    rows = merged
    diag["yardLinesKept"] = len(rows)
    if len(rows) < 2:
        return fail("fewer_than_2_yard_lines_between_sidelines")

    ys = [(r["left"][1] + r["right"][1]) / 2 for r in rows]
    counts = estimate_intervals(ys)
    yard_out = []
    for i, r in enumerate(rows):
        yard_out.append({
            "index": i,
            "left": {"x": r["left"][0] / w, "y": r["left"][1] / h},
            "right": {"x": r["right"][0] / w, "y": r["right"][1] / h},
            "coverFraction": round(r["cover"], 3),
            "intervalsFromPrevious": None if i == 0 else counts[i - 1],
        })
    a, b = rows[0], rows[-1]
    quad = [a["left"], a["right"], b["right"], b["left"]]  # P1..P4 in the panel's click order
    # Corners within 1% of the frame edge are snapped onto it (the sideline meets the yard line right at the border).
    quad = [(min(max(x, 0.0), float(w)), min(max(y, 0.0), float(h))) for x, y in quad]
    if not _convex(quad):
        diag["rejectedQuad"] = [[round(x / w, 3), round(y / h, 3)] for x, y in quad]
        diag["rowsY"] = [round(_row_y(r) / h, 3) for r in rows]
        return fail("proposed_quad_not_convex_or_outside_image")
    intervals = int(sum(counts))
    return {
        "ok": True,
        "notice": NOTICE,
        "sidelines": {n: {"slopeDxDy": round(l["a"], 5), "interceptX": round(l["b"], 2)} for n, l in (("left", left), ("right", right))},
        "yardLines": yard_out,
        "proposal": {
            "imagePoints": [{"x": x / w, "y": y / h} for x, y in quad],
            "pointOrder": "P1=lineA x left sideline, P2=lineA x right sideline, P3=lineB x right sideline, P4=lineB x left sideline",
            "lineAIndex": 0, "lineBIndex": len(rows) - 1,
            "intervalsBetweenLines": intervals,
            "lineSpacingYardsSuggestion": 5 * intervals,
            "spacingNote": "Suggestion only (5-yard lines assumed, missing lines inferred from gaps). Coach must confirm.",
        },
        "diagnostics": diag,
    }


def compare_to_coach(result: dict, coach_layout: dict) -> dict:
    """Pixel-free comparison: distance (normalized by image diagonal=1, multiplied by 100 = percent)
    from each coach-marked calibration point to the nearest proposed yard-line x sideline intersection."""
    if not result.get("ok"):
        return {"ok": False, "reason": result.get("reason")}
    cands = []
    for y in result["yardLines"]:
        cands += [y["left"], y["right"]]
    errs = []
    for p in coach_layout["calibration"]["imagePoints"]:
        errs.append(min(math.hypot(p["x"] - c["x"], p["y"] - c["y"]) for c in cands))
    return {"ok": True, "nearestIntersectionErrorNormalised": [round(e, 4) for e in errs],
            "maxErrorNormalised": round(max(errs), 4)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--image", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--compare-coach-layout", type=Path, help="DEVELOPMENT evaluation only")
    ap.add_argument("--lateral-kind", choices=("HASH", "SIDE_HASH"), help="broadcast fallback: what the corners sit on")
    ap.add_argument("--sideline-at", choices=("P14", "P23"), default="P14", help="with SIDE_HASH: which corners are on the sideline")
    args = ap.parse_args(argv)
    img = cv2.imread(str(args.image))
    if img is None:
        print(f"cannot read image: {args.image}", file=sys.stderr)
        return 2
    result = propose(img)
    if not result["ok"]:
        # No sidelines to work with (broadcast / all-22 views): try the yard-lines x tick-rows proposal. `python -I` does not put
        # this folder on sys.path, so add the repository's own scripts folder explicitly.
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import offline_broadcast_calibration_proposal as broadcast
        lateral = {"kind": args.lateral_kind, **({"sidelineAt": args.sideline_at} if args.lateral_kind == "SIDE_HASH" else {})} if args.lateral_kind else None
        alt = broadcast.propose_broadcast(img, lateral)
        if alt["ok"]:
            result = alt | {"fallbackFrom": result.get("reason"), "diagnostics": result.get("diagnostics", {})}
        else:
            result["broadcastAttempt"] = alt["reason"]
    result["image"] = {"sha256": sha256_file(args.image), "width": img.shape[1], "height": img.shape[0]}
    if args.compare_coach_layout:
        result["comparisonToCoach"] = compare_to_coach(result, json.loads(args.compare_coach_layout.read_text(encoding="utf-8")))
    args.out.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps({k: result[k] for k in ("ok", "diagnostics") if k in result} | ({"reason": result["reason"]} if not result["ok"] else {}), indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
