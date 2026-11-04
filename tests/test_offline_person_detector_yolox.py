import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import offline_person_detector_yolox as d  # noqa: E402


class PersonDetectorHelpersTests(unittest.TestCase):
    def test_letterbox_keeps_aspect_and_pads_with_114(self):
        img = np.zeros((360, 1280, 3), dtype=np.uint8)
        canvas, ratio = d.letterbox(img)
        self.assertEqual(canvas.shape, (640, 640, 3))
        self.assertAlmostEqual(ratio, 0.5)
        self.assertTrue((canvas[400:, :] == 114).all())

    def test_decode_and_person_boxes_recover_a_known_box(self):
        n = 80 * 80 + 40 * 40 + 20 * 20
        raw = np.zeros((n, 85), dtype=np.float32)
        raw[:, 2:4] = -10  # tiny boxes everywhere, zero scores
        # stride-8 cell (10, 20): centre = (10+0.5 offset 0)*8 ... use dx=dy=0.5 -> x=(10.5)*8, y=(20.5)*8
        cell = 20 * 80 + 10
        raw[cell, 0:2] = 0.5
        raw[cell, 2:4] = np.log(4.0)  # w = h = 4 * 8 = 32 px
        raw[cell, 4] = 0.9
        raw[cell, 5] = 0.9
        boxes = d.person_boxes(d.decode_outputs(raw), ratio=1.0)
        self.assertEqual(len(boxes), 1)
        x1, y1, x2, y2, s = boxes[0]
        self.assertAlmostEqual((x1 + x2) / 2, 84.0, places=3)
        self.assertAlmostEqual((y1 + y2) / 2, 164.0, places=3)
        self.assertAlmostEqual(x2 - x1, 32.0, places=3)
        self.assertAlmostEqual(s, 0.81, places=3)

    def test_low_scores_and_wrong_output_length_are_rejected(self):
        raw = np.zeros((8400, 85), dtype=np.float32)
        raw[:, 4] = 0.5
        raw[:, 5] = 0.5  # 0.25 < 0.30
        self.assertEqual(d.person_boxes(d.decode_outputs(raw), 1.0), [])
        with self.assertRaises(ValueError):
            d.decode_outputs(np.zeros((100, 85), dtype=np.float32))

    def test_tile_windows_cover_the_frame(self):
        wins = d.tile_windows(1920, 1080, 640, 480)
        covered = np.zeros((1080, 1920), dtype=bool)
        for x, y, w, h in wins:
            covered[y:y + h, x:x + w] = True
        self.assertTrue(covered.all())

    def test_configurations_are_the_preregistered_ones(self):
        self.assertEqual(set(d.CONFIGS), {"full", "tiles", "tiles2"})
        self.assertEqual((d.CONF, d.NMS_IOU), (0.30, 0.45))


if __name__ == "__main__":
    unittest.main()
