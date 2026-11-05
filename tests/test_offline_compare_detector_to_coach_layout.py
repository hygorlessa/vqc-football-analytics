import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import offline_compare_detector_to_coach_layout as c  # noqa: E402

W, D = 53.33, 20.0


def ground_to_image(x, y):
    w = 1 + 0.004 * x + 0.006 * y
    return (0.08 + 0.015 * x + 0.002 * y) / w, (0.05 + 0.004 * x + 0.018 * y) / w


def pt(g):
    x, y = ground_to_image(*g)
    return {"x": x, "y": y}


def calibration(order="cw"):
    g = ([(0, 0), (W, 0), (W, D), (0, D)] if order == "cw" else [(W, 0), (0, 0), (0, D), (W, D)])
    return {"imagePoints": [pt(p) for p in g], "lineSpacingYards": D, "fieldWidthYards": W,
            "attackToward": "B", "ball": pt((26, 8))}


class CompareTests(unittest.TestCase):
    def test_mapper_matches_the_typescript_geometry(self):
        to_d, width, (da, db) = c.build_mapper(calibration())
        u, d = to_d(ground_to_image(36, 3))
        self.assertAlmostEqual(d, -5, places=6)
        self.assertAlmostEqual(u, W - 36, places=6)
        self.assertAlmostEqual(da, -8, places=6)
        self.assertAlmostEqual(db, 12, places=6)

    def test_hash_mark_rectangle_matches_the_sideline_rectangle(self):
        span = 40 / 3  # NCAA hash rows, centred on the field
        left = (W - span) / 2
        g = [(left, 0), (left + span, 0), (left + span, D), (left, D)]
        cal = {"imagePoints": [pt(p) for p in g], "lineSpacingYards": D, "fieldWidthYards": W,
               "rectangleWidthYards": span, "attackToward": "B", "ball": pt((26, 8))}
        side = c.build_mapper(calibration())[0]
        hashed = c.build_mapper(cal)[0]
        for gp in [(36, 3), (10, 14), (26, 8), (50, 18)]:
            a, b = side(ground_to_image(*gp)), hashed(ground_to_image(*gp))
            self.assertAlmostEqual(a[0], b[0], places=5)
            self.assertAlmostEqual(a[1], b[1], places=5)

    def test_invalid_lateral_reference_width_is_rejected(self):
        for bad in (W + 1, 3.0):
            cal = calibration()
            cal["rectangleWidthYards"] = bad
            with self.assertRaises(ValueError):
                c.build_mapper(cal)

    def test_counter_clockwise_click_order_is_not_mirrored(self):
        a = c.build_mapper(calibration("cw"))[0](ground_to_image(12, 4))
        b = c.build_mapper(calibration("ccw"))[0](ground_to_image(12, 4))
        self.assertAlmostEqual(a[0], b[0], places=5)
        self.assertAlmostEqual(a[1], b[1], places=5)

    def test_matching_counts_hits_misses_and_extras(self):
        grounds = {"O1": (20, 8), "O2": (30, 8), "D1": (25, 12)}
        layout = {"calibration": calibration(), "players": [
            {"id": k, "side": "OFFENSE" if k[0] == "O" else "DEFENSE", "image": pt(v)} for k, v in grounds.items()]}
        # Detections: O1 exact, O2 off by 5 yd (miss), one extra inside the field, one outside the field.
        def box(g):
            x, y = ground_to_image(*g)
            return {"x1": x - 0.005, "y1": y - 0.02, "x2": x + 0.005, "y2": y, "score": 0.9}
        dets = {"boxes": [box((20, 8)), box((30, 13)), box((10, 15)), box((80, 5))]}
        r = c.compare(layout, dets)
        self.assertEqual(r["coachPlayers"], 3)
        self.assertEqual(r["matched"], 1)
        self.assertEqual(sorted(m["id"] for m in r["missedCoachPlayers"]), ["D1", "O2"])
        self.assertEqual(r["detectionsInCalibratedField"], 3)
        self.assertEqual(len(r["unmatchedDetectionsInField"]), 2)
        self.assertNotIn("precision", r)

    def test_degenerate_calibration_is_rejected(self):
        cal = calibration()
        cal["imagePoints"] = [cal["imagePoints"][0], cal["imagePoints"][2], cal["imagePoints"][1], cal["imagePoints"][3]]
        with self.assertRaises(ValueError):
            c.build_mapper(cal)


if __name__ == "__main__":
    unittest.main()
