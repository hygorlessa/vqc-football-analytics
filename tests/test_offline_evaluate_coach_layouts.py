import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import offline_evaluate_coach_layouts as e  # noqa: E402


def play(coach, matched, ok=True, err=0.01, purity=None):
    return {
        "calibration": {"proposalOk": ok, "reason": None, "maxErrorNormalised": err if ok else None,
                        "suggestedSpacingYards": 35, "coachSpacingYards": 35},
        "players": {"coachPlayers": coach, "matched": matched, "recall": matched / coach, "medianErrorYards": 1.0,
                    "detectionsInCalibratedField": 20, "missedCoachPlayers": [], "colourPurity": purity},
    }


class EvaluateTests(unittest.TestCase):
    def test_purity_uses_the_best_group_to_side_mapping(self):
        pairs = [{"side": "OFFENSE", "group": 1}] * 4 + [{"side": "DEFENSE", "group": 0}] * 3 + [{"side": "DEFENSE", "group": 1}]
        self.assertEqual(e.colour_purity(pairs), 0.875)  # reversed mapping agrees with 7 of 8
        self.assertEqual(e.colour_purity([{"side": "OFFENSE", "group": 0}, {"side": "DEFENSE", "group": 1}]), 1.0)

    def test_purity_is_unknown_with_too_few_known_groups(self):
        self.assertIsNone(e.colour_purity([]))
        self.assertIsNone(e.colour_purity([{"side": "OFFENSE", "group": 0}, {"side": "DEFENSE", "group": None}]))
        self.assertIsNone(e.colour_purity([{"side": "OFFENSE", "group": -1}, {"side": "DEFENSE", "group": -1}]))

    def test_aggregate_is_micro_recall_and_ignores_failed_calibrations_for_error(self):
        agg = e.aggregate([play(22, 12, err=0.004), play(20, 5, ok=False), play(22, 18, err=0.02, purity=0.9)])
        self.assertEqual(agg["plays"], 3)
        self.assertEqual(agg["calibrationProposedOk"], 2)
        self.assertEqual(agg["playersCoachMarked"], 64)
        self.assertEqual(agg["playersMatched"], 35)
        self.assertAlmostEqual(agg["recallMicro"], round(35 / 64, 3))
        self.assertEqual(agg["calibrationMaxErrorNormalisedWorst"], 0.02)
        self.assertEqual(agg["colourPurityMedian"], 0.9)
        self.assertNotIn("precision", agg)
        self.assertIn("not a validation", agg["note"])

    def test_empty_input_does_not_invent_numbers(self):
        agg = e.aggregate([])
        self.assertEqual(agg["plays"], 0)
        self.assertIsNone(agg["recallMicro"])
        self.assertIsNone(agg["calibrationMaxErrorNormalisedMedian"])


if __name__ == "__main__":
    unittest.main()
