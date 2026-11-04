import sys
import unittest
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import offline_field_calibration_proposal as c  # noqa: E402

W, H = 1280, 720
FIELD_W, FIELD_L = 53.33, 60.0
GROUND = np.float32([[0, 0], [FIELD_W, 0], [FIELD_W, FIELD_L], [0, FIELD_L]])
IMAGE = np.float32([[340, 70], [985, 50], [1195, 680], [95, 700]])
HOMOGRAPHY = cv2.getPerspectiveTransform(GROUND, IMAGE)


def project(points):
    pts = np.float32(points).reshape(-1, 1, 2)
    return cv2.perspectiveTransform(pts, HOMOGRAPHY).reshape(-1, 2)


def render(skip_yards=(), team_area_line=True, seed=7, image_quad=None, yard_right_end=None):
    homography = HOMOGRAPHY if image_quad is None else cv2.getPerspectiveTransform(GROUND, np.float32(image_quad))
    rng = np.random.default_rng(seed)
    img = np.full((H, W, 3), (50, 105, 55), dtype=np.float32)
    img += rng.normal(0, 7, img.shape).astype(np.float32)
    img = np.clip(img, 0, 255).astype(np.uint8)
    white = (235, 235, 235)

    def seg(a, b, t=5):
        p = cv2.perspectiveTransform(np.float32([a, b]).reshape(-1, 1, 2), homography).reshape(-1, 2)
        cv2.line(img, tuple(int(v) for v in p[0]), tuple(int(v) for v in p[1]), white, t, cv2.LINE_AA)

    for y in range(0, int(FIELD_L) + 1, 5):
        if y not in skip_yards:
            seg((0, y), (FIELD_W if yard_right_end is None else yard_right_end, y))
    seg((0, 0), (0, FIELD_L), 6)
    seg((FIELD_W, 0), (FIELD_W, FIELD_L), 6)
    for y in np.arange(1, FIELD_L, 2.0):  # dashed hash column (steep, inside the field)
        seg((23.0, y), (23.0, y + 0.5), 4)
    if team_area_line:  # steep line outside the left sideline, not where yard lines end
        seg((-5.0, 10), (-5.0, 50), 5)
    for px, py in ((300, 300), (700, 400), (900, 250)):  # white "players"
        cv2.circle(img, (px, py), 6, white, -1)
    return img


class CalibrationProposalTests(unittest.TestCase):
    def test_recovers_the_four_corners_and_spacing(self):
        r = c.propose(render())
        self.assertTrue(r["ok"], r)
        truth = project(GROUND) / np.float32([W, H])
        got = np.array([[p["x"], p["y"]] for p in r["proposal"]["imagePoints"]])
        self.assertLess(np.abs(got - truth).max(), 0.012)
        self.assertEqual(r["proposal"]["lineSpacingYardsSuggestion"], 60)
        self.assertIn("PROPOSAL ONLY", r["notice"])

    def test_missing_yard_line_is_counted_as_two_intervals(self):
        r = c.propose(render(skip_yards=(30,)))
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["proposal"]["lineSpacingYardsSuggestion"], 60)
        self.assertIn(2, [y["intervalsFromPrevious"] for y in r["yardLines"]])

    def test_hash_column_and_team_area_line_are_not_taken_as_sidelines(self):
        r = c.propose(render())
        self.assertTrue(r["ok"], r)
        def true_x_at(ground_x, image_y):
            (x0, y0), (x1, y1) = project([[ground_x, 0], [ground_x, FIELD_L]])
            return x0 + (x1 - x0) * (image_y - y0) / (y1 - y0)

        for name, gx in (("left", 0.0), ("right", FIELD_W)):
            s = r["sidelines"][name]
            for yy in (200, 500):  # the true sidelines, not the hash column (x=23) or the team-area line (x=-5)
                self.assertAlmostEqual(s["slopeDxDy"] * yy + s["interceptX"], true_x_at(gx, yy), delta=8)

    def test_a_sideline_in_shadow_is_used_but_flagged_as_geometry_only(self):
        # Yard lines fade out before the right sideline (shadow / worn paint): the right sideline cannot be
        # verified by lines ending on it, but it is still the strongest plausible steep line on that side.
        r = c.propose(render(yard_right_end=FIELD_W * 0.82))
        self.assertTrue(r["ok"], r)
        support = r["diagnostics"]["sidelineSupport"]
        self.assertEqual(support["left"]["kind"], "VERIFIED")
        self.assertEqual(support["right"]["kind"], "GEOMETRY_ONLY")
        truth = project(GROUND) / np.float32([W, H])
        got = np.array([[p["x"], p["y"]] for p in r["proposal"]["imagePoints"]])
        self.assertLess(np.abs(got[[0, 3]] - truth[[0, 3]]).max(), 0.012)  # the verified (left) side is exact

    def test_a_sideline_with_no_candidate_on_its_side_is_refused(self):
        img = render(yard_right_end=FIELD_W * 0.82)
        img[:, int(W * 0.72):] = (50, 105, 55)  # wipe the right sideline: nothing to fall back on
        r = c.propose(img)
        self.assertFalse(r["ok"])
        self.assertIn(r["reason"], ("sideline_right_not_found", "field_too_narrow_in_view", "sidelines_not_ordered_left_right"))

    def test_proposed_corners_stay_inside_the_frame(self):
        r = c.propose(render())
        self.assertTrue(r["ok"], r)
        for p in r["proposal"]["imagePoints"]:
            self.assertTrue(0.0 <= p["x"] <= 1.0 and 0.0 <= p["y"] <= 1.0)

    def test_two_sidelines_that_are_too_close_are_refused_not_guessed(self):
        # A genuine but very narrow field (about 15% of the image width): not the supported view.
        narrow = [[560, 70], [720, 70], [760, 680], [520, 680]]
        r = c.propose(render(image_quad=narrow, team_area_line=False))
        self.assertFalse(r["ok"], r)
        self.assertNotIn("proposal", r)
        self.assertIn(r["reason"], ("field_too_narrow_in_view", "sideline_left_not_found", "sideline_right_not_found",
                                    "fewer_than_2_yard_lines", "sidelines_not_ordered_left_right"))

    def test_a_normal_field_reports_a_sideline_separation_above_the_limit(self):
        r = c.propose(render())
        self.assertTrue(r["ok"], r)
        self.assertGreaterEqual(r["diagnostics"]["sidelineSeparationFraction"], c.MIN_FIELD_WIDTH_FRAC)

    def test_blank_or_noise_images_return_no_proposal(self):
        rng = np.random.default_rng(1)
        flat = np.full((H, W, 3), (50, 105, 55), dtype=np.uint8)
        noise = rng.integers(0, 255, (H, W, 3), dtype=np.uint8)
        for img in (flat, noise):
            r = c.propose(img)
            self.assertFalse(r["ok"])
            self.assertNotIn("proposal", r)
            self.assertIn("reason", r)

    def test_compare_reports_nearest_intersection_error(self):
        r = c.propose(render())
        truth = project(GROUND) / np.float32([W, H])
        layout = {"calibration": {"imagePoints": [{"x": float(x), "y": float(y)} for x, y in truth]}}
        cmp = c.compare_to_coach(r, layout)
        self.assertTrue(cmp["ok"])
        self.assertLess(cmp["maxErrorNormalised"], 0.012)
        self.assertEqual(c.compare_to_coach({"ok": False, "reason": "x"}, layout)["ok"], False)


if __name__ == "__main__":
    unittest.main()
