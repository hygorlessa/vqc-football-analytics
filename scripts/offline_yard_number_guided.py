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
    def ocr(binary: np.ndarray) -> str:
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "g.png"
            cv2.imwrite(str(p), binary)
            try:
                out = subprocess.run([exe, str(p), "stdout", "--psm", "7", "-c", "tessedit_char_whitelist=0123456789"],
                                     capture_output=True, timeout=30).stdout
                return (out or b"").decode("utf-8", errors="replace").strip()
            except (subprocess.TimeoutExpired, OSError):
                return ""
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


def paint_binary(strip_bgr: np.ndarray, valid: np.ndarray) -> np.ndarray:
    g = cv2.cvtColor(strip_bgr, cv2.COLOR_BGR2GRAY)
    bg = cv2.GaussianBlur(g, (0, 0), 20)
    contrast = cv2.subtract(g, bg)
    contrast[~valid] = 0
    _, b = cv2.threshold(contrast, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    # Painted yard lines cross the whole strip: erase columns that are bright over most of the rows.
    colfrac = (b > 0).mean(axis=0)
    wide = cv2.dilate((colfrac > 0.6).astype(np.uint8).reshape(1, -1), np.ones((1, 5), np.uint8)).ravel() > 0
    b[:, wide] = 0
    return b


def locate_groups(strip_bgr: np.ndarray, valid: np.ndarray):
    """Numeral groups along the strip: list of dicts with centre X (px) and bounding box. Position = group centre
    (the yard line passes between the two digits, so the group centre is the line position)."""
    b = paint_binary(strip_bgr, valid)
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
    out = []
    for g in groups:
        if len(g) < 2:      # a two-digit numeral has at least two blobs
            continue
        x0 = min(q[0] for q in g); y0 = min(q[1] for q in g); x1 = max(q[2] for q in g); y1 = max(q[3] for q in g)
        # Across the field the scale is the known lateral one: a painted numeral is about 2 yards (6 ft) tall.
        if not (1.4 * PPY <= (y1 - y0) <= 3.0 * PPY) or (x1 - x0) < 0.8 * PPY or sum(q[4] for q in g) < 0.25 * PPY * PPY:
            continue
        out.append({"box": (x0, y0, x1, y1), "cx": (x0 + x1) / 2.0, "area": sum(q[4] for q in g)})
    return out


def read_group(strip_bgr: np.ndarray, box, v_scale: float, ocr):
    """Tesseract votes for one numeral; `v_scale` stretches the along-field axis (true yards / assumed yards)."""
    x0, y0, x1, y1 = box
    m = int(0.5 * PPY)
    crop = strip_bgr[max(0, y0 - m): y1 + m, max(0, x0 - m): x1 + m]
    g = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    f = max(1.0, 90.0 / max(1, g.shape[0]))
    g = cv2.resize(g, None, fx=f * v_scale, fy=f, interpolation=cv2.INTER_CUBIC)
    votes: dict[int, int] = {}
    tried = 0
    for flip in (None, 0, 1, -1):               # rectified strips may come out mirrored depending on the click order
        gg = g if flip is None else cv2.flip(g, flip)
        for rot in (0, 180):
            gr = gg if rot == 0 else cv2.rotate(gg, cv2.ROTATE_180)
            thr = cv2.threshold(cv2.GaussianBlur(gr, (0, 0), 1.0), 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
            tried += 1
            raw = ocr(cv2.copyMakeBorder(255 - thr, 20, 20, 20, 20, cv2.BORDER_CONSTANT, value=255))
            mt = PATTERN.search(raw.translate(LOOKALIKE))
            if mt:
                val = int(mt.group(1)) * 10
                votes[val] = votes.get(val, 0) + 1
    if not votes:
        return None
    value, n = max(votes.items(), key=lambda kv: kv[1])
    return {"value": value, "votes": n, "otherVotes": sum(votes.values()) - n, "tried": tried,
            "alternatives": sorted(v for v in votes if v != value)}


def estimate_v_scale(positions_yards: list[float]) -> float | None:
    """True/assumed along-field scale from the spacing of neighbouring numerals, which are 10 true yards apart."""
    pos = sorted(positions_yards)
    gaps = [b - a for a, b in zip(pos, pos[1:]) if b - a > 0.3]
    if not gaps:
        return None
    g_min = min(gaps)
    near = [g for g in gaps if g <= 1.3 * g_min]
    return 10.0 / float(np.median(near))


def solve_sequence(readings: list[dict]):
    """Best (yard of the first numeral's line, direction) so that fold(yard + dir*10*k) matches the readings."""
    best = None
    for yard0 in range(0, 101, 10):
        for direction in (1, -1):
            hits, bad = [], []
            score = 0.0
            for r in readings:
                y = yard0 + direction * 10 * r["step"]
                if 0 <= y <= 100 and fold(y) == r["value"]:
                    hits.append(r); score += 1.0
                elif 0 <= y <= 100 and fold(y) in r.get("alternatives", []):
                    hits.append(r); score += 0.5        # a minority vote agrees with the pattern (e.g. 5 read as 4)
                else:
                    bad.append(r)
            key = (score, -len(bad))
            if best is None or key > best[0]:
                best = (key, yard0, direction, hits, bad)
    return best


def run(img: np.ndarray, cal: dict, ocr) -> dict:
    hf, wr, fw, d0 = field_homography(img.shape, cal)
    offset = (fw - wr) / 2
    v_lo, v_hi = visible_v_range(hf, img.shape)
    sides = (("LEFT", -offset + BAND_NEAR, -offset + BAND_FAR), ("RIGHT", wr + offset - BAND_FAR, wr + offset - BAND_NEAR))
    strips = {}
    found = []
    for side, x0, x1 in sides:
        strip, valid, m = build_strip(img, hf, x0, x1, v_lo, v_hi)
        strips[side] = strip
        inv = np.linalg.inv(m)
        for grp in locate_groups(strip, valid):
            bx = grp["box"]
            p = inv @ np.array([grp["cx"], (bx[1] + bx[3]) / 2.0, 1.0])
            found.append({"side": side, "vAssumedYards": v_lo + grp["cx"] / PPY, "box": bx,
                          "imagePoint": {"x": round(float(p[0] / p[2]) / img.shape[1], 4), "y": round(float(p[1] / p[2]) / img.shape[0], 4)}})
    # Read at the marked scale first; the scale is then estimated only from numerals that were actually read.
    readings = []
    for f in found:
        r = read_group(strips[f["side"]], f["box"], 1.0, ocr)
        if r:
            readings.append({"side": f["side"], "vTrueYards": round(float(f["vAssumedYards"]), 2), "imagePoint": f["imagePoint"], **r})
    left = [r["vTrueYards"] for r in readings if r["side"] == "LEFT"] or [r["vTrueYards"] for r in readings]
    scale = estimate_v_scale(left) if len(left) >= 2 else None
    if scale is not None and not (0.2 <= scale <= 5.0):
        scale = None
    result = {
        "notice": NOTICE, "numeralsLocated": len(found), "readings": readings,
        "alongFieldScale": scale and round(scale, 3),
        "lineSpacingYardsAsMarked": d0,
        "lineSpacingYardsImpliedByNumerals": scale and round(d0 * scale, 1),
        "sequence": None,
    }
    if readings:
        k = scale or 1.0
        base = min(r["vTrueYards"] for r in readings)
        for r in readings:
            r["step"] = int(round((r["vTrueYards"] - base) * k / 10.0))
        key, yard0, direction, hits, bad = solve_sequence(readings)
        # A reading that lost the vote but whose runner-up value is what the field pattern requires is corrected,
        # and flagged, so the coach can see it was settled by the pattern rather than by the OCR alone.
        for r in readings:
            expected = yard0 + direction * 10 * r["step"]
            if 0 <= expected <= 100 and fold(expected) != r["value"] and fold(expected) in r.get("alternatives", []):
                r["valueRead"], r["value"], r["correctedBySequence"] = r["value"], fold(expected), True
        bad = [r for r in bad if not r.get("correctedBySequence")]
        steps = len({r["step"] for r in readings if r not in bad})
        result["sequence"] = {
            "firstNumeralYard": yard0, "direction": direction, "supportingLines": steps, "contradictions": len(bad),
            "status": "VERIFIED" if steps >= 3 and not bad else ("TENTATIVE" if steps >= 2 and len(bad) <= len(hits) // 2 else "WEAK"),
            "note": "Yard-line positions are 0..100 from one goal line; the half of the field is not read, so a position and "
                    "100 minus it are equivalent. direction=+1: positions grow with increasing along-field coordinate."}
    return result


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
    result = run(img, cal, make_tesseract_ocr(exe))
    args.out.write_text(json.dumps(result, indent=1), encoding="utf-8")
    seq = result["sequence"]
    print(f"{len(result['readings'])} readings from {result['numeralsLocated']} located numerals; sequence={seq and seq['status']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
