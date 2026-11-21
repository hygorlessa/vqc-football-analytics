"""VQC 7.4.7: synthetic-only human role review, freeze, and safety gates."""
from __future__ import annotations
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]

def module(file,name):
    spec=importlib.util.spec_from_file_location(name,ROOT/"scripts"/file)
    assert spec and spec.loader
    result=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result

def fixture_module():
    spec=importlib.util.spec_from_file_location(
        "vqc_role_fixture_746",ROOT/"tests"/"test_offline_field_aware_746.py")
    assert spec and spec.loader
    result=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result

rules=module("vqc-role-review-contract-offline.py","vqc_747_rules_test")
editor=module("review-field-aware-roles-offline.py","vqc_747_editor_test")
trial=module("evaluate-field-aware-roles-development-offline.py","vqc_747_trial_test")
field=module("field-aware-selection-development-offline.py","vqc_747_field_test")
fixture=fixture_module()

def store(path,data):
    raw=(json.dumps(data,ensure_ascii=False)+"\n").encode("utf-8")
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()

class Role747Synthetic(unittest.TestCase):
    def setUp(self):
        self.base=fixture.Field746Synthetic(
            methodName="test_proposal_keeps_all_ids_and_never_reads_gold")
        self.base.setUp()
        self.addCleanup(self.base.doCleanups)
        self.paths=self.base.paths
        # Add exactly one role-reviewable INSIDE_FIELD false positive per frame,
        # so manual OFFICIAL classification can improve precision in simulation.
        tiled=json.loads(self.paths["tiled"].read_text())
        for frame in tiled["frames"]:
            i=frame["frameIndex"]
            frame["candidates"].insert(2,{
                "detectionId":f"frame-{i:03d}-tile-002",
                "className":"PERSON_CANDIDATE","modelScore":.68,
                "box":{"x":.42,"y":.30,"width":.05,"height":.12}
            })
        tiled_sha=store(self.paths["tiled"],tiled)
        report=json.loads(self.paths["tile_bench"].read_text())
        report["sourceHashes"]["detectorOutput"]=tiled_sha
        report["falsePositive"]=6
        store(self.paths["tile_bench"],report)
        self.field_proposal=self.base.root/"field-747.json"
        store(self.field_proposal,field.propose(*self.base.base_args))
        self.context_args=[*self.base.base_args,self.field_proposal]
        self.ctx=rules.context(*self.context_args)
        self.review_path=self.base.root/"review-747.json"
        self.role_proposal_path=self.base.root/"role-proposal-747.json"
        self.field_evaluation_path=self.base.root/"field-evaluation-746.json"
        store(self.field_evaluation_path,field.evaluate(
            *self.base.base_args,self.field_proposal,
            self.paths["gold"],self.paths["base_bench"],self.paths["tile_bench"]))
        self.review={
            "contract":rules.REVIEW_CONTRACT,"datasetSplit":"DEVELOPMENT",
            "provenance":"PER_CANDIDATE_HUMAN_VISUAL_REVIEW",
            "humanConfirmed":True,"roleScope":"FIELD_AWARE_RETAINED_ONLY",
            "sourceHashes":dict(self.ctx[7]),
            "entries":[
                {"frameIndex":i,"detectionId":f"frame-{i:03d}-tile-002",
                 "role":"OFFICIAL","method":"MANUAL_EXPLICIT"} for i in range(3)
            ]
        }
        store(self.review_path,self.review)
        self.propose_args=[*self.context_args,self.review_path]

    def test_editor_is_gold_blind_and_only_displays_field_retained_boxes(self):
        output=self.base.root/"private-role-editor.html"
        result=editor.generate(*self.context_args,output)
        self.assertEqual(result["status"],"ROLE_EDITOR_READY_BLIND_TO_GOLD")
        self.assertEqual(result["retainedCandidates"],9)
        data=output.read_text()
        self.assertIn("data:image/jpeg;base64,",data)
        self.assertIn("MANUAL_EXPLICIT",data)
        self.assertNotIn("COACH-GOLD",data)
        self.assertNotIn('"truePositive"',data)
        self.assertNotIn("frame-000-tile-001",data) # Outside field
        self.assertIn("frame-000-tile-002",data) # Reviewable official

    def test_default_abstention_and_manual_referee_exclusion_are_source_bound(self):
        result=trial.propose(*self.propose_args)
        self.assertEqual(result["humanReviewedCount"],3)
        self.assertEqual(result["humanUnreviewedCount"],6)
        self.assertEqual(result["fieldRetained"],9)
        self.assertEqual(result["hypotheticallyExcludedByRole"],3)
        self.assertEqual(result["hypotheticallyRetained"],6)
        self.assertEqual(result["excludedByRole"],{"OFFICIAL":3})
        self.assertFalse(result["automaticRoleInference"])
        self.assertEqual(result["defaultForUnknownOrUnreviewed"],"RETAIN")
        self.assertEqual(sum(len(f["candidates"]) for f in result["frames"]),12)

    def test_role_simulation_reduces_fp_without_losing_any_gold(self):
        frozen=trial.propose(*self.propose_args)
        store(self.role_proposal_path,frozen)
        report=trial.evaluate(*self.propose_args,self.role_proposal_path,
                              self.paths["gold"],self.field_evaluation_path)
        self.assertEqual(report["metrics"]["fieldAware"]["tp"],6)
        self.assertEqual(report["metrics"]["fieldAware"]["fp"],3)
        self.assertEqual(report["metrics"]["fieldAndRole"]["tp"],6)
        self.assertEqual(report["metrics"]["fieldAndRole"]["fp"],0)
        self.assertEqual(report["deltaVsFieldAware"]["fp"],-3)
        self.assertEqual(report["lostGoldMatchesVsFieldAware"],[])
        self.assertFalse(report["canDeployOrUseInTracking"])

    def test_wrong_referee_label_on_true_athlete_is_reported_not_hidden(self):
        review=dict(self.review)
        review["entries"]=[{
            "frameIndex":0,"detectionId":"frame-000-det-000",
            "role":"OFFICIAL","method":"MANUAL_EXPLICIT"
        }]
        store(self.review_path,review)
        store(self.role_proposal_path,trial.propose(*self.propose_args))
        result=trial.evaluate(*self.propose_args,self.role_proposal_path,
                              self.paths["gold"],self.field_evaluation_path)
        self.assertEqual(result["metrics"]["fieldAndRole"]["tp"],5)
        self.assertEqual(result["metrics"]["fieldAndRole"]["fn"],1)
        self.assertEqual(len(result["lostGoldMatchesVsFieldAware"]),1)
        self.assertEqual(result["lostGoldMatchesVsFieldAware"][0]["athleteId"],"QB")

    def test_unknown_and_athlete_labels_are_never_excluded(self):
        review=dict(self.review)
        review["entries"]=[
            {"frameIndex":0,"detectionId":"frame-000-tile-002",
             "role":"UNKNOWN","method":"MANUAL_EXPLICIT"},
            {"frameIndex":0,"detectionId":"frame-000-det-000",
             "role":"ATHLETE","method":"MANUAL_EXPLICIT"}
        ]
        store(self.review_path,review)
        result=trial.propose(*self.propose_args)
        self.assertEqual(result["hypotheticallyExcludedByRole"],0)
        self.assertEqual(result["hypotheticallyRetained"],9)

    def test_invalid_gold_leak_and_outside_annotation_refused(self):
        self.review["entries"].append({
            "frameIndex":0,"detectionId":"frame-000-tile-001",
            "role":"OFFICIAL","method":"MANUAL_EXPLICIT"})
        store(self.review_path,self.review)
        with self.assertRaisesRegex(ValueError,"NOT_RETAINED"):
            trial.propose(*self.propose_args)

    def test_edited_review_sha_and_duplicate_annotation_fail_closed(self):
        self.review["sourceHashes"]["fieldProposal"]="0"*64
        store(self.review_path,self.review)
        with self.assertRaisesRegex(ValueError,"INPUT_HASH_MISMATCH"):
            trial.propose(*self.propose_args)
        self.review["sourceHashes"]=dict(self.ctx[7])
        self.review["entries"].append(dict(self.review["entries"][0]))
        store(self.review_path,self.review)
        with self.assertRaisesRegex(ValueError,"DUPLICATE_ROLE_ANNOTATION"):
            trial.propose(*self.propose_args)

    def test_frozen_role_proposal_tampering_blocks_evaluation(self):
        frozen=trial.propose(*self.propose_args)
        frozen["frames"][0]["candidates"][0]["hypotheticallyRetained"]=False
        store(self.role_proposal_path,frozen)
        with self.assertRaisesRegex(ValueError,"NOT_FROZEN"):
            trial.evaluate(*self.propose_args,self.role_proposal_path,
                           self.paths["gold"],self.field_evaluation_path)

    def test_real_inputs_not_modified_and_source_hashes_locked(self):
        before=[p.read_bytes() for p in (*self.base.base_args,self.field_proposal,
                                           self.review_path)]
        trial.propose(*self.propose_args)
        after=[p.read_bytes() for p in (*self.base.base_args,self.field_proposal,
                                          self.review_path)]
        self.assertEqual(before,after)

if __name__=="__main__":
    unittest.main()
