import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import offline_player_proposals as p  # noqa: E402

W, H = 400, 300


def scene(colors):
    """Green field with one 20x40 'player' per colour (BGR)."""
    img = np.zeros((H, W, 3), dtype=np.uint8)
    img[:] = (50, 120, 50)
    boxes = []
    for i, bgr in enumerate(colors):
        x, y = 30 + i * 45, 100
        img[y:y + 40, x:x + 20] = bgr
        boxes.append({"x1": x / W, "y1": y / H, "x2": (x + 20) / W, "y2": (y + 40) / H, "score": 0.9})
    return img, boxes


class PlayerProposalTests(unittest.TestCase):
    WHITE, RED = (235, 235, 235), (40, 40, 200)

    def test_two_uniform_colours_split_into_light_and_dark_groups(self):
        img, boxes = scene([self.WHITE, self.RED, self.WHITE, self.RED, self.WHITE])
        out, groups = p.group_boxes(img, boxes)
        self.assertEqual([b["group"] for b in out], [0, 1, 0, 1, 0])  # 0 = lighter
        self.assertEqual({g["id"]: g["count"] for g in groups}, {0: 3, 1: 2})
        self.assertGreater(groups[0]["meanRgb"][1], groups[1]["meanRgb"][1])  # light group has the higher green

    def test_grass_only_box_is_unknown_not_forced_into_a_group(self):
        img, boxes = scene([self.WHITE, self.RED])
        boxes.append({"x1": 0.8, "y1": 0.1, "x2": 0.85, "y2": 0.25, "score": 0.9})  # only grass
        out, _ = p.group_boxes(img, boxes)
        self.assertEqual(out[2]["group"], -1)
        self.assertEqual(sorted(b["group"] for b in out[:2]), [0, 1])

    def test_single_or_no_box_does_not_invent_a_second_group(self):
        img, boxes = scene([self.WHITE])
        out, groups = p.group_boxes(img, boxes)
        self.assertEqual([b["group"] for b in out], [0])
        self.assertEqual(len(groups), 1)
        self.assertEqual(p.group_boxes(img, []), ([], []))

    def test_foot_point_is_bottom_centre_and_notice_says_proposals_only(self):
        _, boxes = scene([self.WHITE])
        feet = p.add_feet(boxes)[0]["foot"]
        self.assertAlmostEqual(feet["x"], (boxes[0]["x1"] + boxes[0]["x2"]) / 2)
        self.assertAlmostEqual(feet["y"], boxes[0]["y2"])
        self.assertIn("PROPOSALS ONLY", p.NOTICE)
        self.assertEqual(p.CONFIG, "tiles")


if __name__ == "__main__":
    unittest.main()
