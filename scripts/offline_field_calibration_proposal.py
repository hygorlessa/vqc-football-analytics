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
ENDPOINT_TOL_FRAC = 0.006     # of image width, endpoint-on-sideline tolerance
MIN_ENDPOINT_SUPPORT = 4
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


def _run_ends(dmask, line, max_gap=12):
    """Left/right end of the longest on-mask run along a fitted yard line (gaps up to max_gap px bridged)."""
    h, w = dmask.shape
    xs = np.arange(max(0, int(line["lo"])), min(w - 1, int(line["hi"])) + 1)
    if xs.size < 2:
        return None
    ys = np.clip(np.round(line["a"] * xs + line["b"]).astype(int), 0, h - 1)
    on = dmask[ys, xs] > 0
    best, start, last = (0, None, None), None, None
    for i, v in enumerate(on):
        if v:
            if start is None:
                start = i
            elif i - last > max_gap:
                if last - start > best[0]:
                    best = (last - start, start, last)
                start = i
            last = i
    if start is not None and last - start > best[0]:
        best = (last - start, start, last)
    if best[1] is None:
        return None
    x0, x1 = int(xs[best[1]]), int(xs[best[2]])
    return (x0, float(line["a"] * x0 + line["b"])), (x1, float(line["a"] * x1 + line["b"]))


def _ransac_side(points, tol):
    """Best steep line x = m*y + d through the points (exhaustive over pairs; |m| <= 1). Returns (m, d, inliers)."""
    pts = np.asarray(points, dtype=float)
    best = None
    for i in range(len(pts)):
        for j in range(i + 1, len(pts)):
            dy = pts[j][1] - pts[i][1]
            if abs(dy) < 1e-6:
                continue
            m = (pts[j][0] - pts[i][0]) / dy
            if abs(m) > 1.0:
                continue
            d = pts[i][0] - m * pts[i][1]
            res = np.abs(m * pts[:, 1] + d - pts[:, 0])
            inl = res <= tol
            key = (int(inl.sum()), -float(res[inl].sum()))
            if best is None or key > best[0]:
                best = (key, inl)
    if best is None:
        return None
    inl = best[1]
    m, d = np.polyfit(pts[inl][:, 1], pts[inl][:, 0], 1)
    return float(m), float(d), int(inl.sum())


def pick_sidelines(yard_lines, w, h, dmask):
    """Sideline = steep line through the ends of the white runs of the yard lines (RANSAC): yard lines stop
    there, whereas team-area lines, hash-mark columns and the stadium wall do not carry the run ends."""
    tol = ENDPOINT_TOL_FRAC * w
    ends_left, ends_right = [], []
    for y in yard_lines:
        r = _run_ends(dmask, y)
        if r is None:
            continue
        ends_left.append(r[0])
        ends_right.append(r[1])
    out = {}
    for name, ends in (("left", ends_left), ("right", ends_right)):
        fit = _ransac_side(ends, tol) if len(ends) >= MIN_ENDPOINT_SUPPORT else None
        if fit is None or fit[2] < MIN_ENDPOINT_SUPPORT:
            return None, f"sideline_{name}_not_found"
        out[name] = ({"a": fit[0], "b": fit[1]}, fit[2])
    if out["left"][0]["a"] * (h / 2) + out["left"][0]["b"] >= out["right"][0]["a"] * (h / 2) + out["right"][0]["b"]:
        return None, "sidelines_not_ordered_left_right"
    return out, None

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
    sides, why = pick_sidelines(yard_c, w, h, dmask)
    if sides is None:
        return fail(why)
    left, right = sides["left"][0], sides["right"][0]
    diag["endpointSupport"] = {"left": sides["left"][1], "right": sides["right"][1]}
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
    if not all(0 <= x <= w and 0 <= y <= h for x, y in quad) or not _convex(quad):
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
    args = ap.parse_args(argv)
    img = cv2.imread(str(args.image))
    if img is None:
        print(f"cannot read image: {args.image}", file=sys.stderr)
        return 2
    result = propose(img)
    result["image"] = {"sha256": sha256_file(args.image), "width": img.shape[1], "height": img.shape[0]}
    if args.compare_coach_layout:
        result["comparisonToCoach"] = compare_to_coach(result, json.loads(args.compare_coach_layout.read_text(encoding="utf-8")))
    args.out.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps({k: result[k] for k in ("ok", "diagnostics") if k in result} | ({"reason": result["reason"]} if not result["ok"] else {}), indent=2))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
