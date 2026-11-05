"""The comparer's mapper must agree with shared/fieldCalibration.ts when the corners are clicked from a sideline to a hash row
(rectangleOffsetYards). Synthetic camera only."""
import importlib.util
import sys
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "offline_compare_detector_to_coach_layout.py"
spec = importlib.util.spec_from_file_location("offline_compare_detector_to_coach_layout", SCRIPT)
comparer = importlib.util.module_from_spec(spec)
sys.modules["offline_compare_detector_to_coach_layout"] = comparer
spec.loader.exec_module(comparer)

H = [0.0105, 0.0042, 0.1, 0.0004, 0.0215, 0.12, 0.0006, 0.0021]
W, D = 53.33, 20.0


def img(x, y):
    w = H[6] * x + H[7] * y + 1
    return {"x": (H[0] * x + H[1] * y + H[2]) / w, "y": (H[3] * x + H[4] * y + H[5]) / w}


def cal(x1, x2, **extra):
    return {"imagePoints": [img(x1, 0), img(x2, 0), img(x2, D), img(x1, D)], "lineSpacingYards": D, "fieldWidthYards": W,
            "attackToward": "B", "ball": img(26, 9), **extra}


class LateralOffsetTests(unittest.TestCase):
    def test_sideline_to_hash_matches_sideline_to_sideline(self):
        ref, *_ = comparer.build_mapper(cal(0, W))
        dist = (W - 40 / 3) / 2   # NCAA: sideline to the nearer hash row
        a, *_ = comparer.build_mapper(cal(0, dist, rectangleWidthYards=dist, rectangleOffsetYards=0))
        b, *_ = comparer.build_mapper(cal(W - dist, W, rectangleWidthYards=dist, rectangleOffsetYards=W - dist))
        for x, y in ((3, 2), (26, 9), (50, 15), (10, 25)):
            p = (img(x, y)["x"], img(x, y)["y"])
            r, ua, ub = ref(p), a(p), b(p)
            self.assertAlmostEqual(r[0], ua[0], places=6)
            self.assertAlmostEqual(r[1], ua[1], places=6)
            self.assertAlmostEqual(r[0], ub[0], places=6)
            self.assertAlmostEqual(r[1], ub[1], places=6)

    def test_offset_outside_the_field_is_refused(self):
        with self.assertRaises(ValueError):
            comparer.build_mapper(cal(0, 20, rectangleWidthYards=20, rectangleOffsetYards=40))


if __name__ == "__main__":
    unittest.main()
