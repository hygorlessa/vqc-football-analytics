"""Synthetic-only tests for read-only VQC 7.4.5 added-candidate attribution."""
from __future__ import annotations

import importlib.util
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
def load(filename: str, name: str):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/filename)
    assert spec and spec.loader
    target=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(target)
    return target

diag=load("diagnose-dense-tiles-added-candidates-offline.py","vqc_added_diagnostic_test")
audit=load("audit-player-detection-errors-offline.py","vqc_added_audit_test")

def box(x,y,w=.1,h=.2):
    return {"x":x,"y":y,"width":w,"height":h}

def candidate(id,rect,score=.4):
    return {"detectionId":id,"box":rect,"modelScore":score,"className":"PERSON_CANDIDATE"}


class DiagnosticTests(unittest.TestCase):
    def setUp(self):
        self.gold=[
            {"annotationId":"a1","box":box(.1,.1)},
            {"annotationId":"a2","box":box(.65,.2)}
        ]
        self.old=[candidate("old-1",box(.1,.1),.42)]
        self.fused=[
            *self.old,
            candidate("tile-new-player",box(.65,.2),.6),
            candidate("tile-near-baseline",box(.15,.1),.36),
            candidate("tile-far",box(.05,.65),.68),
            candidate("tile-competing",box(.65,.2),.58)
        ]

    def test_only_one_duplicate_tile_can_match_same_gold(self):
        result=diag.describe_frame(self.gold,self.old,self.fused,
                                   audit.match_boxes,audit.iou,0)
        self.assertEqual(result["baselineCount"],1)
        self.assertEqual(result["addedCount"],4)
        self.assertEqual(result["matchedNewTiles"],1)
        self.assertEqual(result["unmatchedNewTiles"],3)
        self.assertEqual(result["matchedBaseline"],1)
        self.assertEqual(result["unmatchedBaseline"],0)
        self.assertEqual(result["matchedGold"],2)
        self.assertEqual(result["geometryBuckets"]["OVERLAPS_GOLD_BUT_MATCHED_ELSEWHERE"],1)
        self.assertEqual(result["geometryBuckets"]["NEAR_EXISTING_BASELINE_BOX"],1)
        self.assertEqual(result["geometryBuckets"]["LOW_OVERLAP_WITH_ALL_GOLD_BOXES"],1)

    def test_all_originals_are_preserved_no_box_changes(self):
        altered=[candidate("old-1",box(.1,.11),.42)]+self.fused[1:]
        with self.assertRaisesRegex(ValueError,"BASELINE_NOT_PRESERVED"):
            diag.describe_frame(self.gold,self.old,altered,
                                audit.match_boxes,audit.iou,0)

    def test_duplicate_ids_are_refused(self):
        bad=[self.old[0],self.old[0]]
        with self.assertRaisesRegex(ValueError,"DUPLICATE_FUSED_ID"):
            diag.describe_frame(self.gold,self.old,bad,
                                audit.match_boxes,audit.iou,0)

    def test_score_band_boundaries_are_descriptive_not_threshold_tuning(self):
        self.assertEqual(diag.score_band(.35),"0.35_to_lt_0.40")
        self.assertEqual(diag.score_band(.4),"0.40_to_lt_0.50")
        self.assertEqual(diag.score_band(.5),"0.50_to_lt_0.65")
        self.assertEqual(diag.score_band(.65),"0.65_to_1.00")

    def test_zero_gold_does_not_invent_field_role(self):
        result=diag.describe_frame([],[],[candidate("x",box(.2,.7),.4)],
                                   audit.match_boxes,audit.iou,2)
        self.assertEqual(result["matchedNewTiles"],0)
        self.assertEqual(result["unmatchedNewTiles"],1)
        self.assertEqual(result["geometryBuckets"]["LOW_OVERLAP_WITH_ALL_GOLD_BOXES"],1)

    def test_script_is_only_posthoc_and_does_not_filter_or_infer(self):
        source=(ROOT/"scripts"/"diagnose-dense-tiles-added-candidates-offline.py").read_text()
        self.assertIn("comparison.compare(*checked)",source)
        self.assertIn("canFilterCandidatesAutomatically",source)
        self.assertNotIn("RFDETRSmall(",source)
        self.assertNotIn("model.predict(",source)
        self.assertNotIn("parser.add_argument(\"--model\"",source)


if __name__=="__main__":
    unittest.main()
