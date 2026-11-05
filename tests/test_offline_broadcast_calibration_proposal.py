"""Broadcast-view calibration proposal on a SYNTHETIC rendered field (no real footage): painted yard lines plus rows of ticks
seen in perspective. Proves the geometry (lines x rows -> corners in the panel's click order); not accuracy on real video."""
import importlib.util
import sys
import unittest
from pathlib import Path

import cv2
import numpy as np

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
spec = importlib.util.spec_from_file_location("offline_broadcast_calibration_proposal", SCRIPTS / "offline_broadcast_calibration_proposal.py")
bc = importlib.util.module_from_spec(spec)
sys.modules["offline_broadcast_calibration_proposal"] = bc
spec.loader.exec_module(bc)

PPY = 20
FIELD_W, ALONG = 53.33, 40.0     # yards across / along


def render(with_ticks=True, with_lines=True, sideline=False):
    wpx, hpx = int(ALONG * PPY), int(FIELD_W * PPY)      # plane: X along the field (yard lines are vertical), Y across
    plane = np.full((hpx, wpx, 3), (60, 120, 50), np.uint8)
    if with_lines:
        for x_yd in range(0, int(ALONG) + 1, 5):
            cv2.line(plane, (x_yd * PPY, 0), (x_yd * PPY, hpx), (235, 235, 235), 5)
    if with_ticks:
        for row_yd in (FIELD_W / 2 - 3.1, FIELD_W / 2 + 3.1, FIELD_W / 2 - 9.0):    # two hash rows and one more row
            y = int(row_yd * PPY)
            for x_yd in np.arange(0.5, ALONG, 1.0):
                if int(x_yd) % 5 == 0 and abs(x_yd - round(x_yd)) < 1e-6:
                    continue
                cv2.line(plane, (int(x_yd * PPY) - 5, y), (int(x_yd * PPY) + 5, y), (235, 235, 235), 4)
    if sideline:   # a solid white sideline along the field, 0.2 yd from the edge
        cv2.line(plane, (0, 4), (wpx, 4), (235, 235, 235), 7)
    src = np.float32([[0, 0], [wpx, 0], [wpx, hpx], [0, hpx]])
    dst = np.float32([[220, 330], [1700, 300], [1850, 1000], [60, 1020]])
    h = cv2.getPerspectiveTransform(src, dst)
    return cv2.warpPerspective(plane, h, (1920, 1080), borderValue=(60, 120, 50)), h


class BroadcastProposalTests(unittest.TestCase):
    def test_proposes_corners_on_adjacent_lines_and_two_rows(self):
        frame, h = render()
        res = bc.propose_broadcast(frame)
        self.assertTrue(res["ok"], res)
        pts = np.array([[p["x"] * 1920, p["y"] * 1080] for p in res["proposal"]["imagePoints"]], np.float32)
        # map the corners back to the plane: they must sit on a multiple-of-5 yard line and on one of the tick rows
        plane = cv2.perspectiveTransform(pts.reshape(-1, 1, 2), np.linalg.inv(h)).reshape(-1, 2)
        for x, y in plane:
            self.assertLess(abs(x / PPY - 5 * round(x / PPY / 5)), 0.5, plane)
            rows = [FIELD_W / 2 - 3.1, FIELD_W / 2 + 3.1, FIELD_W / 2 - 9.0]
            self.assertLess(min(abs(y / PPY - r) for r in rows), 0.7, plane)
        # A longer rectangle (outermost consistent lines), not just two neighbours: the spacing is 5 yd per interval
        intervals = res["proposal"]["intervalsBetweenLines"]
        self.assertGreaterEqual(intervals, 2)
        self.assertEqual(res["proposal"]["lineSpacingYardsSuggestion"], 5 * intervals)
        xs = sorted(x / PPY for x, _ in plane)
        self.assertAlmostEqual(xs[-1] - xs[0], 5.0 * intervals, delta=1.0)
        self.assertEqual(res["view"], "BROADCAST")
        self.assertIn("PROPOSAL ONLY", res["notice"])

    def test_corner_order_is_a_proper_rectangle_a_a_b_b(self):
        frame, _ = render()
        res = bc.propose_broadcast(frame)
        p = res["proposal"]["imagePoints"]
        # P1,P2 share line A and P3,P4 share line B: P1 and P4 share a row, P2 and P3 share the other
        self.assertLess(abs(p[0]["y"] - p[3]["y"]), 0.08)
        self.assertLess(abs(p[1]["y"] - p[2]["y"]), 0.08)

    def test_main_script_falls_back_to_the_broadcast_proposal_when_there_are_no_sidelines(self):
        import json
        import tempfile
        frame, _ = render()
        with tempfile.TemporaryDirectory() as d:
            img, out = Path(d) / "f.jpg", Path(d) / "o.json"
            cv2.imwrite(str(img), frame)
            main_spec = importlib.util.spec_from_file_location("offline_field_calibration_proposal_main", SCRIPTS / "offline_field_calibration_proposal.py")
            main_mod = importlib.util.module_from_spec(main_spec)
            main_spec.loader.exec_module(main_mod)
            code = main_mod.main(["--image", str(img), "--out", str(out)])
            res = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(code, 0, res)
        self.assertTrue(res["ok"])
        self.assertEqual(res["view"], "BROADCAST")
        self.assertTrue(res["fallbackFrom"])
        self.assertEqual(len(res["proposal"]["imagePoints"]), 4)

    def test_sideline_to_hash_follows_what_the_coach_chose(self):
        frame, h = render(sideline=True)
        res = bc.propose_broadcast(frame, {"kind": "SIDE_HASH", "sidelineAt": "P14"})
        self.assertTrue(res["ok"], res)
        pts = np.array([[p["x"] * 1920, p["y"] * 1080] for p in res["proposal"]["imagePoints"]], np.float32)
        plane = cv2.perspectiveTransform(pts.reshape(-1, 1, 2), np.linalg.inv(h)).reshape(-1, 2)
        lateral = [y / PPY for _, y in plane]          # yards across the field (0 = the sideline edge)
        # points 1 and 4 on the sideline, points 2 and 3 on a tick row at least 10% of the frame away from it
        self.assertLess(abs(lateral[0]), 1.0, lateral)
        self.assertLess(abs(lateral[3]), 1.0, lateral)
        rows = [FIELD_W / 2 - 3.1, FIELD_W / 2 + 3.1, FIELD_W / 2 - 9.0]
        for y in (lateral[1], lateral[2]):
            self.assertLess(min(abs(y - r) for r in rows), 0.8, lateral)
        self.assertEqual(res["lateralAsked"], {"kind": "SIDE_HASH", "sidelineAt": "P14"})

    def test_sideline_to_hash_refuses_when_there_is_no_sideline(self):
        res = bc.propose_broadcast(render(sideline=False)[0], {"kind": "SIDE_HASH", "sidelineAt": "P14"})
        self.assertFalse(res["ok"])
        self.assertEqual(res["reason"], "broadcast_sideline_or_hash_row_not_found")

    def test_hash_kind_uses_two_tick_rows_without_needing_a_sideline(self):
        res = bc.propose_broadcast(render()[0], {"kind": "HASH"})
        self.assertTrue(res["ok"], res)

    def test_refuses_without_tick_rows_or_without_lines(self):
        self.assertFalse(bc.propose_broadcast(render(with_ticks=False)[0])["ok"])
        self.assertFalse(bc.propose_broadcast(render(with_lines=False)[0])["ok"])


if __name__ == "__main__":
    unittest.main()
