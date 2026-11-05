"""Tests for scripts/offline_yard_number_guided.py with SYNTHETIC material only (rendered field, no real footage).

A synthetic render proves the geometry (rectification, location, reading, validation) works; it does NOT prove
accuracy on real video. Real-footage numbers are measured separately with development frames.
"""
import importlib.util
import sys
import unittest
from pathlib import Path

import cv2
import numpy as np

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "offline_yard_number_guided.py"
spec = importlib.util.spec_from_file_location("offline_yard_number_guided", SCRIPT)
guided = importlib.util.module_from_spec(spec)
sys.modules["offline_yard_number_guided"] = guided
spec.loader.exec_module(guided)

PX_PER_YD = 20
FIELD_W = 53.33
ALONG = 60.0   # yards of field rendered


def render_field(values_by_v):
    """Top-down plane texture (X lateral, Y along the field) with yard lines and numerals, then a perspective frame."""
    wpx, hpx = int(FIELD_W * PX_PER_YD), int(ALONG * PX_PER_YD)
    plane = np.full((hpx, wpx, 3), (60, 120, 50), np.uint8)
    for v, value in values_by_v.items():
        y = int(v * PX_PER_YD)
        cv2.line(plane, (0, y), (wpx, y), (235, 235, 235), 4)
        canvas = np.zeros((3 * PX_PER_YD, 4 * PX_PER_YD, 3), np.uint8)   # text canvas: 2 yd tall, 4 yd wide
        cv2.putText(canvas, str(value), (6, 2 * PX_PER_YD + 12), cv2.FONT_HERSHEY_DUPLEX, 2.0, (245, 245, 245), 6, cv2.LINE_AA)
        rot = cv2.rotate(canvas, cv2.ROTATE_90_CLOCKWISE)                # text now runs along the field, glyph height across
        for x_yd in (10.0, FIELD_W - 10.0):
            x0 = int(x_yd * PX_PER_YD) - rot.shape[1] // 2
            y0 = y - rot.shape[0] // 2
            roi = plane[y0:y0 + rot.shape[0], x0:x0 + rot.shape[1]]
            mask = rot.sum(axis=2) > 0
            roi[mask] = rot[mask]
    src = np.float32([[0, 0], [wpx, 0], [wpx, hpx], [0, hpx]])
    dst = np.float32([[500, 1000], [1500, 1000], [1250, 80], [750, 80]])
    h = cv2.getPerspectiveTransform(src, dst)
    frame = cv2.warpPerspective(plane, h, (1920, 1080), borderValue=(60, 120, 50))
    return frame, h


def calibration(h, v_a, v_b, spacing=None):
    pts = np.float32([[0, v_a * PX_PER_YD], [FIELD_W * PX_PER_YD, v_a * PX_PER_YD],
                      [FIELD_W * PX_PER_YD, v_b * PX_PER_YD], [0, v_b * PX_PER_YD]]).reshape(-1, 1, 2)
    img = cv2.perspectiveTransform(pts, h).reshape(-1, 2)
    return {"imagePoints": [{"x": float(x) / 1920, "y": float(y) / 1080} for x, y in img],
            "lineSpacingYards": spacing or (v_b - v_a), "fieldWidthYards": FIELD_W}


class PureFunctionTests(unittest.TestCase):
    def test_fold(self):
        self.assertEqual([guided.fold(y) for y in (0, 10, 50, 60, 100)], [0, 10, 50, 40, 0])

    def test_scale_from_numeral_spacing(self):
        self.assertAlmostEqual(guided.estimate_v_scale([0, 10, 20, 30]), 1.0)
        self.assertAlmostEqual(guided.estimate_v_scale([0, 5, 10, 15]), 2.0)
        self.assertIsNone(guided.estimate_v_scale([3.0]))

    def test_mountain_values(self):
        vals = [guided.mountain_value(50, 3, False, s) for s in range(0, 7)]
        self.assertEqual(vals, [20, 30, 40, 50, 40, 30, 20])
        plateau = [guided.mountain_value(40, 3, True, s) for s in range(0, 7)]
        self.assertEqual(plateau, [10, 20, 30, 40, 40, 30, 20])   # a field with no 50 paints 40 twice
        self.assertIsNone(guided.mountain_value(20, 0, False, 5))

    def test_fit_prefers_the_pattern_the_evidence_supports(self):
        ev = {s: {v: 1.0} for s, v in enumerate((10, 20, 30, 40, 40, 30, 20))}
        _, params, margin = guided.fit_sequence(ev)
        self.assertEqual((params["peak"], params["plateau"]), (40, True))
        self.assertGreater(margin, 1.0)

    def test_parse_value_weights_a_lone_tens_digit_less(self):
        self.assertEqual(guided.parse_value("30"), (30, 1.0))
        self.assertEqual(guided.parse_value("4"), (40, 0.5))
        self.assertEqual(guided.parse_value("9"), (None, 0.0))


@unittest.skipUnless(guided.find_tesseract(), "Tesseract OCR not installed")
class SyntheticReadingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ocr = staticmethod(guided.make_tesseract_ocr(guided.find_tesseract()))

    def test_reads_rendered_numerals_and_validates_the_sequence(self):
        frame, h = render_field({10: 30, 20: 40, 30: 50, 40: 40, 50: 30})
        res = guided.run(frame, calibration(h, 10, 30), self.ocr)
        truth = {10: 30, 20: 40, 30: 50, 40: 40, 50: 30}
        self.assertGreaterEqual(len(res["readings"]), 4, res)
        correct = wrong = 0
        for r in res["readings"]:   # vTrueYards is measured from line A, which sits at plane v = 10
            expected = truth.get(int(round((r["vTrueYards"] + 10) / 10.0)) * 10)
            correct += expected == r["value"]
            wrong += expected != r["value"]
        self.assertGreaterEqual(correct, 3, res["readings"])
        self.assertLessEqual(wrong, 1, res["readings"])
        self.assertIsNotNone(res["sequence"])
        self.assertIn("PROPOSALS ONLY", res["notice"])

    def test_reads_with_a_sideline_to_hash_rectangle(self):
        frame, h = render_field({10: 30, 20: 40, 30: 50, 40: 40, 50: 30})
        dist = (FIELD_W - 40 / 3) / 2          # NCAA: sideline to the nearer hash row
        pts = np.float32([[0, 10 * PX_PER_YD], [dist * PX_PER_YD, 10 * PX_PER_YD],
                          [dist * PX_PER_YD, 30 * PX_PER_YD], [0, 30 * PX_PER_YD]]).reshape(-1, 1, 2)
        img = cv2.perspectiveTransform(pts, h).reshape(-1, 2)
        cal = {"imagePoints": [{"x": float(x) / 1920, "y": float(y) / 1080} for x, y in img], "lineSpacingYards": 20.0,
               "fieldWidthYards": FIELD_W, "rectangleWidthYards": dist, "rectangleOffsetYards": 0.0}
        res = guided.run(frame, cal, self.ocr)
        truth = {10: 30, 20: 40, 30: 50, 40: 40, 50: 30}
        correct = sum(truth.get(int(round((r["vTrueYards"] + 10) / 10.0)) * 10) == r["value"] for r in res["readings"])
        self.assertGreaterEqual(correct, 3, res["readings"])
        self.assertGreaterEqual(len(res["readings"]), 4, res)

    def test_wrong_marked_spacing_is_reported_through_the_implied_spacing(self):
        frame, h = render_field({10: 30, 20: 40, 30: 50, 40: 40, 50: 30})
        # The coach typed 80 yd between lines that are really 20 apart: the search retries other distances.
        res = guided.run_with_spacing_search(frame, calibration(h, 10, 30, spacing=80), self.ocr)
        self.assertIsNotNone(res["sequence"], res)
        self.assertAlmostEqual(res["lineSpacingYardsImpliedByNumerals"], 20.0, delta=3.0)
        self.assertEqual(res["lineSpacingYardsAsMarked"], 80.0)
        self.assertGreater(len(res["spacingsTried"]), 1)

    def test_blank_field_yields_no_readings(self):
        frame, h = render_field({})
        res = guided.run(frame, calibration(h, 10, 30), self.ocr)
        self.assertEqual(res["readings"], [])
        self.assertIsNone(res["sequence"])


if __name__ == "__main__":
    unittest.main()
