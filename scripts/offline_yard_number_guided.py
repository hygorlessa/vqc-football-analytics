"""Calibration-GUIDED reading of the painted yard numbers (PROPOSALS ONLY).

The coach has already clicked the four calibration corners, so the field plane is known up to the along-field scale.
For each sideline this script rectifies ONE long strip (the band 4..18 yards from the sideline, where numerals are
painted), finds the numeral blobs in it, estimates the true along-field scale from the spacing between neighbouring
numerals (10 yards apart), reads each numeral with Tesseract (digits only) and validates the readings against the
pattern 10 20 30 40 50 40 30 ... of a football field. Nothing is stored; the output is a hypothesis for the coach.

Honest limits: which half of the field (own/opponent) is NOT read; the scale estimate needs two adjacent numerals;
tiny numerals (low-resolution drone footage) may be unreadable.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np

PPY = 30                         # rectified pixels per yard (both axes)
BAND_NEAR, BAND_FAR = 4.0, 18.0  # yards from the sideline where the numerals are searched
MAX_STRIP_YARDS = 160            # cap on the along-field length of one strip
PATTERN = re.compile(r"([1-5])\D{0,3}0")
LOOKALIKE = str.maketrans({"O": "0", "o": "0", "D": "0", "Q": "0", "I": "1", "l": "1", "|": "1", "S": "5", "s": "5", "Z": "2", "z": "2"})
NOTICE = ("PROPOSALS ONLY: OCR readings of the painted yard numbers located through the coach's calibration; "
          "hypotheses for the coach to confirm, never stored automatically.")


def find_tesseract() -> str | None:
    for cand in (os.environ.get("VQC_TESSERACT"), r"C:\Program Files\Tesseract-OCR\tesseract.exe", shutil.which("tesseract")):
        if cand and Path(cand).exists():
            return cand
    return None


def make_tesseract_ocr(exe: str):
    def ocr(binary: np.ndarray, psm: int = 7) -> tuple[str, float]:
        """(digits read, mean confidence 0..1) from Tesseract's TSV output."""
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "g.png"
            cv2.imwrite(str(p), binary)
            try:
                out = subprocess.run([exe, str(p), "stdout", "--psm", str(psm), "-c", "tessedit_char_whitelist=0123456789", "tsv"],
                                     capture_output=True, timeout=30).stdout
            except (subprocess.TimeoutExpired, OSError):
                return "", 0.0
        words, confs = [], []
        for line in (out or b"").decode("utf-8", errors="replace").splitlines()[1:]:
            parts = line.split("\t")
            if len(parts) >= 12 and parts[0] == "5" and parts[11].strip():
                words.append(parts[11].strip())
                try:
                    confs.append(max(0.0, float(parts[10])) / 100.0)
                except ValueError:
                    pass
        return " ".join(words), (sum(confs) / len(confs) if confs else 0.0)
    return ocr


def fold(yard: float) -> int:
    """Number painted at a yard-line position 0..100 along the field (goal line = 0)."""
    return int(min(yard, 100 - yard))


def field_homography(img_shape, cal: dict):
    h, w = img_shape[:2]
    pts = np.float32([[p["x"] * w, p["y"] * h] for p in cal["imagePoints"]])
    wr = float(cal.get("rectangleWidthYards") or cal["fieldWidthYards"])
    d = float(cal["lineSpacingYards"])
    hf = cv2.getPerspectiveTransform(pts, np.float32([[0, 0], [wr, 0], [wr, d], [0, d]]))  # image px -> (x lateral, v)
    return hf, wr, float(cal["fieldWidthYards"]), d


def visible_v_range(hf, img_shape):
    """Range of along-field coordinate v covered by the frame's ground region (frame corners through the plane)."""
    h, w = img_shape[:2]
    pts = np.float32([[0, 0], [w, 0], [w, h], [0, h]]).reshape(-1, 1, 2)
    vs = []
    for q in cv2.perspectiveTransform(pts, hf).reshape(-1, 2):
        if np.isfinite(q[1]):
            vs.append(q[1])
    return (max(min(vs), -MAX_STRIP_YARDS), min(max(vs), MAX_STRIP_YARDS)) if vs else (0.0, 0.0)


def build_strip(img, hf, x0: float, x1: float, v_lo: float, v_hi: float):
    """Long strip: X = (v - v_lo)*PPY along the field, Y = (x - x0)*PPY across it."""
    a = np.float64([[0, 1, -v_lo], [1, 0, -x0], [0, 0, 1]])
    m = np.diag([PPY, PPY, 1.0]) @ a @ hf
    size = (max(1, int((v_hi - v_lo) * PPY)), int((x1 - x0) * PPY))
    strip = cv2.warpPerspective(img, m, size, flags=cv2.INTER_CUBIC)
    valid = cv2.warpPerspective(np.full(img.shape[:2], 255, np.uint8), m, size, flags=cv2.INTER_NEAREST) > 0
    return strip, valid, m


def paint_binary(strip_bgr: np.ndarray, valid: np.ndarray):
    g = cv2.cvtColor(strip_bgr, cv2.COLOR_BGR2GRAY)
    bg = cv2.GaussianBlur(g, (0, 0), 20)
    contrast = cv2.subtract(g, bg)
    contrast[~valid] = 0
    _, b = cv2.threshold(contrast, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    # Painted yard lines cross the whole strip: erase columns that are bright over most of the rows.
    colfrac = (b > 0).mean(axis=0)
    wide = cv2.dilate((colfrac > 0.6).astype(np.uint8).reshape(1, -1), np.ones((1, 5), np.uint8)).ravel() > 0
    b[:, wide] = 0
    return b, colfrac > 0.5


def locate_groups(strip_bgr: np.ndarray, valid: np.ndarray):
    """Numeral groups along the strip: list of dicts with centre X (px) and bounding box. Position = group centre
    (the yard line passes between the two digits, so the group centre is the line position)."""
    b, line_cols = paint_binary(strip_bgr, valid)
    n, _, stats, _ = cv2.connectedComponentsWithStats(b, connectivity=8)
    blobs = []
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        if 0.3 * PPY <= h <= 4.5 * PPY and w <= 5.0 * PPY and area >= 0.05 * PPY * PPY:
            blobs.append([x, y, x + w, y + h, area])
    blobs.sort(key=lambda bx: bx[0])
    groups: list[list[list[int]]] = []
    for bx in blobs:
        placed = False
        for g in groups:
            gy0 = min(q[1] for q in g); gy1 = max(q[3] for q in g); gx1 = max(q[2] for q in g)
            ov = min(bx[3], gy1) - max(bx[1], gy0)
            if ov > 0.5 * min(bx[3] - bx[1], gy1 - gy0) and bx[0] - gx1 < 1.6 * PPY:
                g.append(bx); placed = True; break
        if not placed:
            groups.append([bx])
    # A numeral split in two groups (a digit apart from the other) would be read twice, possibly differently:
    # merge groups on the same rows whose centres are closer than the width of one numeral.
    merged = True
    while merged:
        merged = False
        for i in range(len(groups)):
            for j in range(i + 1, len(groups)):
                a, c = groups[i], groups[j]
                ay0, ay1 = min(q[1] for q in a), max(q[3] for q in a); cy0, cy1 = min(q[1] for q in c), max(q[3] for q in c)
                ax = (min(q[0] for q in a) + max(q[2] for q in a)) / 2.0; cx_ = (min(q[0] for q in c) + max(q[2] for q in c)) / 2.0
                width = max(max(q[2] for q in a + c) - min(q[0] for q in a + c), 0)
                height = max(ay1, cy1) - min(ay0, cy0)
                if (min(ay1, cy1) - max(ay0, cy0) > 0.5 * min(ay1 - ay0, cy1 - cy0) and abs(ax - cx_) < 3.5 * PPY
                        and width <= 5.0 * PPY and height <= 3.0 * PPY):
                    groups[i] = a + c
                    del groups[j]
                    merged = True
                    break
            if merged:
                break
    out = []
    for g in groups:
        if len(g) < 2:      # a two-digit numeral has at least two blobs
            continue
        x0 = min(q[0] for q in g); y0 = min(q[1] for q in g); x1 = max(q[2] for q in g); y1 = max(q[3] for q in g)
        # Across the field the scale is the known lateral one: a painted numeral is about 2 yards (6 ft) tall.
        if not (1.4 * PPY <= (y1 - y0) <= 3.0 * PPY) or (x1 - x0) < 0.8 * PPY or sum(q[4] for q in g) < 0.25 * PPY * PPY:
            continue
        # Paint is white-ish (all channels close); foliage, dirt and shadows are coloured. Drop the coloured groups.
        px = strip_bgr[y0:y1, x0:x1][b[y0:y1, x0:x1] > 0].astype(np.float32)
        if len(px) == 0 or float(np.mean(px.min(axis=1) / np.maximum(px.max(axis=1), 1.0))) < 0.62:
            continue
        # A painted numeral sits on a yard line, which in the strip is a bright column spanning the whole band.
        cx = (x0 + x1) / 2.0
        lo, hi = max(0, int(cx - 0.9 * PPY)), min(len(line_cols), int(cx + 0.9 * PPY) + 1)
        if not line_cols[lo:hi].any():
            continue
        out.append({"box": (x0, y0, x1, y1), "cx": cx, "area": sum(q[4] for q in g)})
    return out


VARIANTS = [(f, r) for f in (None, 0, 1, -1) for r in (0, 180)]   # mirror/rotation of the rectified crop
HEIGHTS = (70, 100, 130)                                           # glyph heights (px) tried for the OCR
BINARIZE = ("otsu", "adaptive")


def orient(g: np.ndarray, variant) -> np.ndarray:
    flip, rot = variant
    out = g if flip is None else cv2.flip(g, flip)
    return out if rot == 0 else cv2.rotate(out, cv2.ROTATE_180)


def numeral_gray(strip_bgr: np.ndarray, box, v_scale: float, height_px: int) -> np.ndarray:
    x0, y0, x1, y1 = box
    m = int(0.5 * PPY)
    crop = strip_bgr[max(0, y0 - m): y1 + m, max(0, x0 - m): x1 + m]
    g = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    f = max(1.0, height_px / max(1, g.shape[0]))
    return cv2.resize(g, None, fx=f * v_scale, fy=f, interpolation=cv2.INTER_CUBIC)


def binarize(gray: np.ndarray, mode: str) -> np.ndarray:
    if mode == "adaptive":
        k = (gray.shape[0] // 6) | 1
        thr = cv2.adaptiveThreshold(cv2.GaussianBlur(gray, (0, 0), 1.0), 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, k, -6)
    else:
        thr = cv2.threshold(cv2.GaussianBlur(gray, (0, 0), 1.0), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
    # The painted yard line crosses the numeral between its two digits and glues them together for the OCR: it is the
    # bright column that spans the whole crop height, near the middle. Erase it so the digits separate.
    cols = (thr > 0).mean(axis=0)
    mid = slice(int(len(cols) * 0.25), int(len(cols) * 0.75))
    if cols[mid].size and cols[mid].max() > 0.7:
        c = int(len(cols) * 0.25) + int(np.argmax(cols[mid]))
        half = max(2, int(len(cols) * 0.025))
        thr[:, max(0, c - half): c + half + 1] = 0
    return cv2.copyMakeBorder(255 - thr, 20, 20, 20, 20, cv2.BORDER_CONSTANT, value=255)


def parse_value(text: str):
    """(value, weight): a full 'tens + 0' reading weighs 1; a lone tens digit (the 0 was lost) weighs 0.5."""
    t = text.translate(LOOKALIKE)
    mt = PATTERN.search(t)
    if mt:
        return int(mt.group(1)) * 10, 1.0
    # The units digit is always 0 and the bold paint often closes its hole, so the OCR may return only the tens digit
    # (or the tens digit plus a wrong second character): the tens digit alone is still evidence, at half weight.
    lone = re.fullmatch(r"\s*([1-5])\s*\d?\s*", t)
    return (int(lone.group(1)) * 10, 0.5) if lone else (None, 0.0)


def choose_orientation(strip_bgr: np.ndarray, boxes: list, v_scale: float, ocr, max_boxes: int = 16):
    """One mirror/rotation per strip: all numerals of a strip are rectified the same way, so the variant that makes the
    most numerals parse (weighted by OCR confidence) is the right one for all of them. Stops early once one variant
    clearly leads (vegetation and players also form groups, so a few boxes are not enough)."""
    totals = {v: 0.0 for v in VARIANTS}
    hits = {v: 0 for v in VARIANTS}
    for i, box in enumerate(boxes[:max_boxes]):
        g = numeral_gray(strip_bgr, box, v_scale, HEIGHTS[1])
        for v in VARIANTS:
            text, conf = ocr(binarize(orient(g, v), "otsu"))
            val, w = parse_value(text)
            if val is not None:
                totals[v] += conf * w + 0.01
                hits[v] += 1
        ranked = sorted(hits.values(), reverse=True)
        if i >= 3 and ranked[0] >= 3 and ranked[0] - ranked[1] >= 2:
            break
    best = max(totals.items(), key=lambda kv: kv[1])
    return best[0] if best[1] > 0 else None

def read_group(strip_bgr: np.ndarray, box, v_scale: float, ocr, variant):
    """Per-value evidence for one numeral: OCR confidence summed over several sizes/binarisations in one orientation."""
    g_by_height = {h: orient(numeral_gray(strip_bgr, box, v_scale, h), variant) for h in HEIGHTS}
    scores: dict[int, float] = {}
    hits: dict[int, int] = {}
    tried = 0
    for h in HEIGHTS:
        for mode in BINARIZE:
            tried += 1
            b = binarize(g_by_height[h], mode)
            for psm in (7, 8):   # 8 = single word: reads the tens digit when the bold 0 defeats the line reader
                text, conf = ocr(b, psm)
                val, w = parse_value(text)
                if val is not None:
                    scores[val] = scores.get(val, 0.0) + max(conf, 0.05) * w
                    hits[val] = hits.get(val, 0) + 1
    if not scores:
        return None
    top = max(scores.items(), key=lambda kv: kv[1])[0]
    return {"value": top, "votes": hits[top], "otherVotes": sum(hits.values()) - hits[top], "tried": tried,
            "alternatives": sorted(v for v in scores if v != top), "scores": {str(k): round(v, 3) for k, v in sorted(scores.items())}}


def estimate_v_scale(positions_yards: list[float]) -> float | None:
    """True/assumed along-field scale from the spacing of neighbouring numerals, which are 10 true yards apart."""
    pos = sorted(positions_yards)
    gaps = [b - a for a, b in zip(pos, pos[1:]) if b - a > 0.3]
    if not gaps:
        return None
    g_min = min(gaps)
    near = [g for g in gaps if g <= 1.3 * g_min]
    return 10.0 / float(np.median(near))


def mountain_value(peak: int, peak_step: int, plateau: bool, step: int):
    """Painted number at a 10-yard step for a field whose numbers rise to `peak` and fall again. With `plateau` the
    peak value is painted on two neighbouring lines (fields with no 50 show 40 and 40)."""
    d = step - peak_step
    if plateau and d > 0:
        d -= 1
    v = peak - 10 * abs(d)
    return v if 10 <= v <= 50 else None


def fit_sequence(evidence: dict[int, dict[int, float]]):
    """Mountain pattern that best explains the OCR evidence (`evidence[step][value]` = summed OCR score of the numerals at
    that 10-yard step). Returns (log-likelihood, params, margin over the best DIFFERENT pattern)."""
    steps = sorted(evidence)
    cands: dict[tuple, tuple] = {}
    for peak in (20, 30, 40, 50):
        for peak_step in range(steps[0] - 2, steps[-1] + 3):
            for plateau in (False, True):
                vals, ll = [], 0.0
                for s in steps:
                    v = mountain_value(peak, peak_step, plateau, s)
                    if v is None:
                        ll -= 6.0
                    else:
                        ev = evidence[s]
                        ll += math.log((ev.get(v, 0.0) + 0.05) / (sum(ev.values()) + 0.25))
                    vals.append(v)
                key = tuple(vals)
                if key not in cands or ll > cands[key][0]:
                    cands[key] = (ll, {"peak": peak, "peakStep": peak_step, "plateau": plateau})
    ranked = sorted(cands.values(), key=lambda c: c[0], reverse=True)
    margin = ranked[0][0] - ranked[1][0] if len(ranked) > 1 else float("inf")
    return ranked[0][0], ranked[0][1], margin

def run(img: np.ndarray, cal: dict, ocr) -> dict:
    hf, wr, fw, d0 = field_homography(img.shape, cal)
    # Sidelines sit at x = -offset14 (side of points 1 and 4) and x = wr + offset23 (side of points 2 and 3): centred
    # unless the coach clicked from a sideline to a hash row (rectangleOffsetYards).
    offset14 = float(cal["rectangleOffsetYards"]) if cal.get("rectangleOffsetYards") is not None else (fw - wr) / 2
    offset23 = fw - wr - offset14
    v_lo, v_hi = visible_v_range(hf, img.shape)
    sides = (("LEFT", -offset14 + BAND_NEAR, -offset14 + BAND_FAR), ("RIGHT", wr + offset23 - BAND_FAR, wr + offset23 - BAND_NEAR))
    strips = {}
    found = []
    for side, x0, x1 in sides:
        strip, valid, m = build_strip(img, hf, x0, x1, v_lo, v_hi)
        strips[side] = strip
        inv = np.linalg.inv(m)
        for grp in locate_groups(strip, valid):
            bx = grp["box"]
            p = inv @ np.array([grp["cx"], (bx[1] + bx[3]) / 2.0, 1.0])
            found.append({"side": side, "vAssumedYards": v_lo + grp["cx"] / PPY, "box": bx, "area": grp["area"],
                          "imagePoint": {"x": round(float(p[0] / p[2]) / img.shape[1], 4), "y": round(float(p[1] / p[2]) / img.shape[0], 4)}})
    # One orientation per strip (chosen on its biggest numerals), then every numeral is read in that orientation.
    orientations = {}
    readings = []
    unread = []   # numerals located on a yard line that the OCR could not read
    for side in ("LEFT", "RIGHT"):
        mine = sorted((f for f in found if f["side"] == side), key=lambda f: -f["area"])
        orientations[side] = choose_orientation(strips[side], [f["box"] for f in mine[:6]], 1.0, ocr) if mine else None
        if orientations[side] is None:
            continue
        for f in mine:
            r = read_group(strips[side], f["box"], 1.0, ocr, orientations[side])
            if r:
                readings.append({"side": side, "vTrueYards": round(float(f["vAssumedYards"]), 2), "imagePoint": f["imagePoint"], **r})
            else:
                unread.append({"side": side, "vTrueYards": round(float(f["vAssumedYards"]), 2), "imagePoint": f["imagePoint"]})
    left = [r["vTrueYards"] for r in readings if r["side"] == "LEFT"] or [r["vTrueYards"] for r in readings]
    scale = estimate_v_scale(left) if len(left) >= 2 else None
    if scale is not None and not (0.2 <= scale <= 5.0):
        scale = None
    # Painted numerals sit on a 10-yard lattice: a reading far from the lattice phase shared by most readings is a false
    # positive (people, banners, shadows) and is dropped.
    rejected = 0
    if scale is not None and len(readings) >= 3:
        ang = [2 * math.pi * ((r["vTrueYards"] * scale) % 10.0) / 10.0 for r in readings]
        phase = (math.atan2(sum(math.sin(a) for a in ang), sum(math.cos(a) for a in ang)) % (2 * math.pi)) * 10.0 / (2 * math.pi)
        keep = [r for r in readings if abs(((r["vTrueYards"] * scale - phase) + 5.0) % 10.0 - 5.0) <= 2.0]
        rejected, readings = len(readings) - len(keep), keep
    result = {
        "notice": NOTICE, "numeralsLocated": len(found), "readings": readings, "unread": unread, "rejectedOffLattice": rejected,
        "alongFieldScale": scale and round(scale, 3),
        "lineSpacingYardsAsMarked": d0,
        "lineSpacingYardsImpliedByNumerals": scale and round(d0 * scale, 1),
        "sequence": None,
    }
    if readings:
        k = scale or 1.0
        base = min(r["vTrueYards"] for r in readings)
        evidence: dict[int, dict[int, float]] = {}
        for r in readings:
            r["step"] = int(round((r["vTrueYards"] - base) * k / 10.0))
        # Only one numeral can be painted per line and side: when two groups land on the same line (a numeral and a
        # player in white, say) keep the one the OCR is surer about.
        best_by_slot: dict[tuple, dict] = {}
        for r in readings:
            slot = (r["side"], r["step"])
            if slot not in best_by_slot or sum(r["scores"].values()) > sum(best_by_slot[slot]["scores"].values()):
                best_by_slot[slot] = r
        result["rejectedDuplicates"] = len(readings) - len(best_by_slot)
        readings[:] = [r for r in readings if best_by_slot[(r["side"], r["step"])] is r]
        for r in readings:   # numerals on both sides of the same line add up: they are the same painted value
            ev = evidence.setdefault(r["step"], {})
            for val, sc in r["scores"].items():
                ev[int(val)] = ev.get(int(val), 0.0) + sc
        _, params, margin = fit_sequence(evidence)
        expected = {s: mountain_value(params["peak"], params["peakStep"], params["plateau"], s) for s in evidence}
        agree = {s for s, ev in evidence.items() if max(ev.items(), key=lambda kv: kv[1])[0] == expected[s]}
        lines = len(evidence)
        status = ("VERIFIED" if lines >= 3 and len(agree) >= max(3, 0.6 * lines) and margin >= 2.0
                  else "TENTATIVE" if lines >= 2 and len(agree) >= 2 and margin >= 1.0 else "WEAK")
        # The OCR leads; the pattern only breaks a near tie: a reading is changed when the value the pattern wants was a
        # close runner-up (>= 60% of the winner's score) and the pattern itself is clearly better than the alternatives.
        if status != "WEAK":
            for r in readings:
                want = expected[r["step"]]
                if want is not None and want != r["value"] and r["scores"].get(str(want), 0.0) >= 0.6 * r["scores"][str(r["value"])]:
                    r["valueRead"], r["value"], r["correctedBySequence"] = r["value"], want, True
        result["sequence"] = {
            **params, "supportingLines": len(agree), "contradictions": lines - len(agree),
            "margin": round(margin, 2), "orientations": {s: (None if v is None else list(v)) for s, v in orientations.items()},
            "status": status,
            "note": "The numbers are expected to rise to a peak and fall again (a field with no 50 shows 40 and 40, so a repeated "
                    "peak is allowed). Which half of the field is NOT read. Values marked correctedBySequence were a close "
                    "runner-up in the OCR that the pattern preferred."}
    return result


SPACING_RETRIES = (20.0, 40.0, 10.0, 80.0)   # tried only when the marked distance gives no trustworthy sequence


def run_with_spacing_search(img: np.ndarray, cal: dict, ocr) -> dict:
    """`run` with the marked A-B distance; if the strips (built from that distance) miss the numerals because it is far
    off, retry with other distances and keep the best result. The implied distance is always relative to the distance
    used in the winning run, so it stays correct."""
    def rank(res):
        seq = res["sequence"]
        return ({"VERIFIED": 2, "TENTATIVE": 1}.get(seq["status"], 0) if seq else -1, len(res["readings"]))

    best = run(img, cal, ocr)
    tried = [float(cal["lineSpacingYards"])]
    for d in SPACING_RETRIES:
        if rank(best)[0] == 2 and rank(best)[1] >= 3:
            break
        if any(abs(d - t) / t < 0.3 for t in tried):
            continue
        tried.append(d)
        cand = run(img, dict(cal, lineSpacingYards=d), ocr)
        if rank(cand) > rank(best):
            best = cand
    best["lineSpacingYardsAsMarked"] = float(cal["lineSpacingYards"])
    best["spacingsTried"] = tried
    return best


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--image", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--calibration", required=True, type=Path, help="JSON with imagePoints, lineSpacingYards, fieldWidthYards[, rectangleWidthYards]")
    args = ap.parse_args(argv)
    exe = find_tesseract()
    if not exe:
        print("Tesseract OCR not found (set VQC_TESSERACT)", file=sys.stderr)
        return 2
    img = cv2.imread(str(args.image))
    if img is None:
        print("cannot read image", file=sys.stderr)
        return 2
    cal = json.loads(args.calibration.read_text(encoding="utf-8"))
    result = run_with_spacing_search(img, cal, make_tesseract_ocr(exe))
    args.out.write_text(json.dumps(result, indent=1), encoding="utf-8")
    seq = result["sequence"]
    print(f"{len(result['readings'])} readings from {result['numeralsLocated']} located numerals; sequence={seq and seq['status']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
