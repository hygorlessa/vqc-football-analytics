"""Calibration PROPOSAL for BROADCAST-style frames (PROPOSALS ONLY).

Broadcast and all-22 frames rarely show both sidelines, so the sideline-based proposal refuses them. What they do show
are the long painted yard lines (steep in the image) and the ROWS OF SHORT TICKS (hash marks and sideline ticks) that run
across them. This module finds both, intersects two adjacent yard lines with two tick rows and returns the four corners
in the click order the panel uses (P1 = A x row 1, P2 = A x row 2, P3 = B x row 2, P4 = B x row 1).

Which pair of rows was used (two hash rows, a sideline and a hash row...) is NOT known from the image: the coach chooses
the matching "lateral reference" in the panel and confirms or drags the points. Nothing is stored.
"""
from __future__ import annotations

import math
import random

import cv2
import numpy as np

import offline_field_calibration_proposal as base

STEEP_MIN_DEG, STEEP_MAX_DEG = 35.0, 145.0
MIN_YARD_LEN_FRAC = 0.30        # of image height: a painted yard line is long
MIN_YARD_COVER = 0.75           # fraction of the fitted line that lies on the white-line mask
MAX_LINES = 5                   # most yard lines spanned by the proposal (4 intervals = 20 yd)
MIN_ROW_TICKS = 10
MIN_ROW_SPREAD_FRAC = 0.25      # of image width: ticks of a row must span this much
MIN_GREEN_FRAC = 0.6            # fraction of a row's ticks that sit on grass (crowd rows fail)
NOTICE_BROADCAST = ("PROPOSAL ONLY (broadcast view): two painted yard lines crossed with two rows of ticks. Which pair of rows "
                    "(two hash rows or sideline + hash) is not known: pick the matching reference in the panel and check the points.")


def _steep_lines(mask: np.ndarray, h: int, w: int):
    segs = [s for s in base.hough_segments(mask)
            if STEEP_MIN_DEG <= base._angle_deg(*s) <= STEEP_MAX_DEG and math.hypot(s[2] - s[0], s[3] - s[1]) >= 0.12 * h]
    lines = [l for l in base.cluster_lines(segs, True, h, w) if (l["hi"] - l["lo"]) >= MIN_YARD_LEN_FRAC * h]
    dmask = cv2.dilate(mask, np.ones((5, 5), np.uint8))
    out = []
    for l in lines:
        p0 = (l["a"] * l["lo"] + l["b"], l["lo"]); p1 = (l["a"] * l["hi"] + l["b"], l["hi"])
        if base._mask_coverage(dmask, p0, p1) >= MIN_YARD_COVER:
            out.append(l)
    return out


def _x_at(line, y: float) -> float:
    return line["a"] * y + line["b"]


def _consistent_yard_lines(lines, h: int, w: int):
    """Painted yard lines are parallel on the field: they meet at ONE vanishing point. Keep the largest consensus and drop
    duplicates of the same painted line."""
    if len(lines) < 3:
        return lines
    ymid = h / 2.0
    best: list = []
    for i in range(len(lines)):
        for j in range(i + 1, len(lines)):
            a1, b1, a2, b2 = lines[i]["a"], lines[i]["b"], lines[j]["a"], lines[j]["b"]
            if abs(a1 - a2) < 1e-6:
                continue
            vy = (b2 - b1) / (a1 - a2)
            vx = a1 * vy + b1
            inl = []
            for l in lines:
                # distance (in px at mid-height) between the line and the line from its mid point to the vanishing point
                x_mid = _x_at(l, ymid)
                if abs(vy - ymid) < 1.0:
                    continue
                pred_slope = (vx - x_mid) / (vy - ymid)
                if abs(pred_slope - l["a"]) < 0.04:
                    inl.append(l)
            if len(inl) > len(best):
                best = inl
    best = sorted(best or lines, key=lambda l: _x_at(l, ymid))
    dedup = []
    for l in best:
        if not dedup or abs(_x_at(l, ymid) - _x_at(dedup[-1], ymid)) > 0.015 * w:
            dedup.append(l)
    return dedup


def _ticks(mask: np.ndarray, img: np.ndarray, w: int):
    rest = mask.copy()
    dmask = cv2.dilate(mask, np.ones((3, 3), np.uint8))
    for s in base.hough_segments(mask):
        if math.hypot(s[2] - s[0], s[3] - s[1]) < 0.12 * w:
            continue
        # Erase painted lines so that only short blobs remain. A row of ticks is also found by Hough as one long
        # segment, but it is mostly gaps: only erase a not-steep segment when it is solid (a sideline or border).
        steep = STEEP_MIN_DEG <= base._angle_deg(*s) <= STEEP_MAX_DEG
        if steep or base._mask_coverage(dmask, (s[0], s[1]), (s[2], s[3])) >= 0.85:
            cv2.line(rest, (int(s[0]), int(s[1])), (int(s[2]), int(s[3])), 0, 7)
    n, lab, st, _ = cv2.connectedComponentsWithStats(rest, connectivity=8)
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    out = []
    for i in range(1, n):
        x, y, bw, bh, area = st[i]
        if area < 25:
            continue
        ys, xs = np.nonzero(lab[y:y + bh, x:x + bw] == i)
        pts = np.column_stack([xs + x, ys + y]).astype(np.float32)
        _mean, axes = cv2.PCACompute(pts, mean=None)[:2]
        c = pts.mean(axis=0)
        length = float(((pts - c) @ axes[0]).max() - ((pts - c) @ axes[0]).min())
        across = (pts - c) @ np.array([-axes[0][1], axes[0][0]])
        thick = float(across.max() - across.min()) + 1
        if not (6 <= length <= 0.05 * w and length / thick >= 1.35 and thick <= 14):
            continue
        cx, cy = int(c[0]), int(c[1])
        patch = hsv[max(0, cy - 14): cy + 15, max(0, cx - 14): cx + 15].reshape(-1, 3)
        green = float(((patch[:, 0] >= 30) & (patch[:, 0] <= 95) & (patch[:, 1] >= 40)).mean()) if len(patch) else 0.0
        out.append((float(c[0]), float(c[1]), green))
    return out


def _rows(ticks, w: int, seed: int = 1):
    pts = np.array([(t[0], t[1]) for t in ticks], np.float32)
    green = np.array([t[2] for t in ticks], np.float32)
    rng = random.Random(seed)
    remaining = list(range(len(pts)))
    rows = []
    for _ in range(8):
        best = None
        for _ in range(1500):
            if len(remaining) < 2:
                break
            i, j = rng.sample(remaining, 2)
            d = pts[j] - pts[i]
            if np.hypot(*d) < 0.03 * w:
                continue
            ang = math.degrees(math.atan2(d[1], d[0])) % 180
            if not (ang < 35 or ang > 145):   # rows run roughly across the frame
                continue
            nrm = np.array([-d[1], d[0]]) / np.hypot(*d)
            dist = np.abs((pts[remaining] - pts[i]) @ nrm)
            inl = [remaining[k] for k in np.nonzero(dist < 0.004 * w + 2)[0]]
            if best is None or len(inl) > len(best):
                best = inl
        if best is None or len(best) < MIN_ROW_TICKS:
            break
        remaining = [r for r in remaining if r not in best]
        p = pts[best]
        spread = float(p[:, 0].max() - p[:, 0].min())
        if spread < MIN_ROW_SPREAD_FRAC * w or float(green[best].mean()) < MIN_GREEN_FRAC:
            continue
        vx, vy, x0, y0 = cv2.fitLine(p, cv2.DIST_L2, 0, 0.01, 0.01).ravel()
        if abs(vx) < 1e-6:
            continue
        slope = float(vy / vx)
        rows.append({"a": slope, "b": float(y0 - slope * x0), "ticks": len(best), "spread": spread})
    return rows


def _solid_rows(mask: np.ndarray, h: int, w: int):
    """Long SOLID near-horizontal white lines (a sideline): unlike a row of ticks they are almost all mask."""
    dmask = cv2.dilate(mask, np.ones((3, 3), np.uint8))
    segs = [s for s in base.hough_segments(mask)
            if not (STEEP_MIN_DEG <= base._angle_deg(*s) <= STEEP_MAX_DEG) and math.hypot(s[2] - s[0], s[3] - s[1]) >= 0.2 * w
            and base._mask_coverage(dmask, (s[0], s[1]), (s[2], s[3])) >= 0.85]
    return [{"a": l["a"], "b": l["b"], "solid": True} for l in base.cluster_lines(segs, False, h, w) if (l["hi"] - l["lo"]) >= 0.3 * w]


def _row_y(row, w: int) -> float:
    return row["a"] * (w / 2) + row["b"]


def _sideline_and_hash(rows, solids, sideline_at: str, w: int, h: int):
    """Sideline = the solid white line on the chosen side of the field (the band's edge facing the field); hash row = the
    tick row nearest to it that is not the row of sideline ticks hugging it. None when either is missing."""
    ys_t = sorted(_row_y(r, w) for r in rows)
    if not ys_t or not solids:
        return None
    upper = sideline_at == "P14"          # points 1 and 4 are on the upper row of the proposal
    edge = ys_t[0] if upper else ys_t[-1]
    pool = [s for s in solids if (_row_y(s, w) < edge if upper else _row_y(s, w) > edge) and abs(_row_y(s, w) - edge) <= 0.6 * h]
    if not pool:
        return None
    # a painted sideline appears as a band of near-duplicate solid lines: keep the edge that faces the field
    pool.sort(key=lambda s: _row_y(s, w))
    band = [pool[-1]] if upper else [pool[0]]
    sideline = band[0]
    sy = _row_y(sideline, w)
    candidates = [r for r in rows if abs(_row_y(r, w) - sy) >= 0.10 * h and (_row_y(r, w) > sy if upper else _row_y(r, w) < sy)]
    if not candidates:
        return None
    hash_row = min(candidates, key=lambda r: abs(_row_y(r, w) - sy))
    return sideline, hash_row

def _intersect(yard, row):
    """yard: x = m y + d ; row: y = s x + c."""
    m, d, s, c = yard["a"], yard["b"], row["a"], row["b"]
    den = 1.0 - m * s
    if abs(den) < 1e-9:
        return None
    y = (s * d + c) / den
    return (m * y + d, y)


def propose_broadcast(img: np.ndarray, lateral: dict | None = None) -> dict:
    """`lateral` = what the coach said the corners sit on: {"kind": "HASH"} (two hash rows) or
    {"kind": "SIDE_HASH", "sidelineAt": "P14" | "P23"} (a sideline and the nearest hash row). None = the two most prominent
    tick rows (the coach then has to say which reference they are)."""
    h, w = img.shape[:2]
    mask = base.line_mask(img)
    yards = _consistent_yard_lines(_steep_lines(mask, h, w), h, w)
    if len(yards) < 2:
        return {"ok": False, "reason": "broadcast_fewer_than_2_yard_lines", "notice": NOTICE_BROADCAST}
    rows = _rows(_ticks(mask, img, w), w)
    kind = (lateral or {}).get("kind")
    ymid = h / 2.0
    if kind == "SIDE_HASH":
        sideline_at = (lateral or {}).get("sidelineAt", "P14")
        found = _sideline_and_hash(rows, _solid_rows(mask, h, w), sideline_at, w, h)
        if found is None:
            return {"ok": False, "reason": "broadcast_sideline_or_hash_row_not_found", "notice": NOTICE_BROADCAST}
        pair = found
    else:
        if len(rows) < 2:
            return {"ok": False, "reason": "broadcast_fewer_than_2_tick_rows", "notice": NOTICE_BROADCAST}
        # The two most prominent rows (most ticks) that are clearly apart.
        rows = sorted(rows, key=lambda r: -r["ticks"])
        pair = None
        for i in range(len(rows)):
            for j in range(i + 1, len(rows)):
                if abs(_row_y(rows[i], w) - _row_y(rows[j], w)) >= 0.12 * h:
                    pair = (rows[i], rows[j]); break
            if pair:
                break
        if pair is None:
            return {"ok": False, "reason": "broadcast_tick_rows_too_close", "notice": NOTICE_BROADCAST}
    r1, r2 = sorted(pair, key=lambda r: _row_y(r, w))   # r1 = the row higher in the image
    inside = lambda p: p is not None and -0.02 * w <= p[0] <= 1.02 * w and -0.02 * h <= p[1] <= 1.02 * h  # noqa: E731
    visible = [(k, _intersect(l, r1), _intersect(l, r2)) for k, l in enumerate(yards)]
    visible = [(k, p1, p2) for k, p1, p2 in visible if inside(p1) and inside(p2)]
    if len(visible) < 2:
        return {"ok": False, "reason": "broadcast_corners_outside_frame", "notice": NOTICE_BROADCAST}
    # A longer rectangle makes the field homography far steadier than a 5-yard one: use the OUTERMOST consistent yard lines.
    # Consecutive painted lines are 5 yd apart, so along a row their spacing changes smoothly with perspective; a jump
    # (a missing or spurious line) ends a run. Take the longest run, at most MAX_LINES lines, centred in the frame.
    runs, cur = [], [visible[0]]
    for prev, nxt in zip(visible, visible[1:]):
        sp_prev = cur[-1][1][0] - cur[-2][1][0] if len(cur) >= 2 else None
        sp = nxt[1][0] - prev[1][0]
        consecutive = nxt[0] == prev[0] + 1
        smooth = sp_prev is None or (sp_prev != 0 and 0.65 <= sp / sp_prev <= 1.5)
        if consecutive and smooth:
            cur.append(nxt)
        else:
            runs.append(cur)
            cur = [prev, nxt] if consecutive else [nxt]
    runs.append(cur)
    run = max(runs, key=len)
    if len(run) < 2:
        return {"ok": False, "reason": "broadcast_corners_outside_frame", "notice": NOTICE_BROADCAST}
    if len(run) > MAX_LINES:
        start = (len(run) - MAX_LINES) // 2
        run = run[start:start + MAX_LINES]
    (ka, a1, a2), (kb, b1, b2) = run[0], run[-1]
    k = ka
    intervals = kb - ka
    pts = [a1, a2, b2, b1]
    corners = [{"x": float(min(1.0, max(0.0, p[0] / w))), "y": float(min(1.0, max(0.0, p[1] / h)))} for p in pts]
    return {
        "ok": True, "notice": NOTICE_BROADCAST, "view": "BROADCAST", "lateralAsked": lateral,
        "proposal": {
            "imagePoints": corners,
            "pointOrder": "P1 = line A x upper tick row, P2 = line A x lower tick row, P3 = line B x lower row, P4 = line B x upper row",
            "intervalsBetweenLines": intervals, "lineSpacingYardsSuggestion": 5 * intervals,
            "spacingNote": f"A and B are {intervals} painted yard-line intervals apart (5 yards each) if no line is missing between them; "
                           "use the scale click or the number reader to confirm."
        },
        "yardLines": [{"index": i, "xAtMidHeight": round(_x_at(l, ymid), 1)} for i, l in enumerate(yards)],
        "tickRows": [{"ticks": r["ticks"], "yAtCentre": round(r["a"] * (w / 2) + r["b"], 1)} for r in rows],
        "chosenYardLines": [ka, kb],
    }
