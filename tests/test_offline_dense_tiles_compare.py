"""VQC 7.4.5 synthetic only: pair benchmark + human-cause recovery validation."""
from __future__ import annotations
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

SCRIPT=Path(__file__).resolve().parents[1]/"scripts"/"compare-rfdetr-dense-tiles-development-offline.py"
SPEC=importlib.util.spec_from_file_location("vqc_dense_compare_synthetic",SCRIPT)
assert SPEC and SPEC.loader
compare=importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(compare)

def save(path:Path, value:dict):
    raw=(json.dumps(value,ensure_ascii=False)+"\n").encode("utf-8")
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()

class PairedDenseRecoveryTests(unittest.TestCase):
    def setUp(self):
        self.dir=tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        root=Path(self.dir.name)
        paths=["dense-manifest","gold","baseline","fused","baseline-report",
               "fused-report","review","tiles-metrics"]
        self.paths=[root/(p+".json") for p in paths]
        self.snap="DEV-TILE-TEST"
        self.a={"x":.15,"y":.15,"width":.08,"height":.18}
        self.b={"x":.60,"y":.60,"width":.08,"height":.18}
        frames=[]
        goldFrames=[]
        baseFrames=[]
        fusedFrames=[]
        for i in range(3):
            jpeg=b"\xff\xd8"+bytes([30+i])*128+b"\xff\xd9"
            (root/("pre_%03d.jpg"%i)).write_bytes(jpeg)
            digest=hashlib.sha256(jpeg).hexdigest()
            frames.append({"index":i,"phase":"PRE-SNAP","timestampSeconds":.1+i*.2,
                           "timestampSemantics":"FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
                           "sha256":digest,"file":"pre_%03d.jpg"%i})
            goldFrames.append({
                "frameIndex":i,"frameSha256":digest,"timestampSeconds":.1+i*.2,
                "cameraState":"STATIC","reviewStatus":"COACH_REVIEWED",
                "boxes":[
                    {"annotationId":"manual-%d-a"%i,"athleteId":"QB",
                     "identityConfidence":"COACH_CONFIRMED","visibility":"CLEAR",
                     "annotationMethod":"MANUAL","box":self.a},
                    {"annotationId":"manual-%d-b"%i,"athleteId":"OL2",
                     "identityConfidence":"COACH_CONFIRMED","visibility":"CLEAR",
                     "annotationMethod":"MANUAL","box":self.b}
                ]})
            first={"detectionId":f"frame-{i:03d}-det-000",
                   "className":"PERSON_CANDIDATE","modelScore":.8,"box":self.a}
            second={"detectionId":f"frame-{i:03d}-tile-000",
                    "className":"PERSON_CANDIDATE","modelScore":.7,"box":self.b}
            common={"frameIndex":i,"frameSha256":digest,"timestampSeconds":.1+i*.2}
            baseFrames.append({**common,"candidates":[first]})
            fusedFrames.append({**common,"candidates":[first,second]})
        m={"version":"VQC-7.3.2-DENSE-PRESNAP-01",
           "purpose":"OFFLINE_REVIEW_ONLY","snapId":self.snap,
           "analysisRunId":"RUN-TILE","evidenceVersion":1,
           "sourceVideoSha256":"ab"*32,"snapMomentSeconds":1.0,
           "frameCount":3,"frames":frames}
        g={"version":"VQC-7.3.3-COACH-GOLD-01","datasetSplit":"DEVELOPMENT",
           "provenance":"HUMAN_COACH_ANNOTATION","reviewerId":"Synthetic Coach",
           "snapId":self.snap,"analysisRunId":"RUN-TILE","evidenceVersion":1,
           "sourceVideoSha256":"ab"*32,"frames":goldFrames}
        base={"version":"VQC-7.3.2-PLAYER-DETECTIONS-01",
              "source":"EXTERNAL_OFFLINE_DETECTOR","snapId":self.snap,
              "analysisRunId":"RUN-TILE","evidenceVersion":1,
              "detectorId":"RFDETR_SMALL_NATIVE_PTH_LOCAL",
              "detectorVersion":"rfdetr-1.10.1-pth-"+"e"*40,
              "frames":baseFrames}
        tiled={**base,"detectorId":"RFDETR_DENSE_TILES_FUSION_PILOT",
               "detectorVersion":"rfdetr-1.10.1-dense-tiles-"+"e"*40,
               "frames":fusedFrames}
        mh,gh,bh,th=[save(p,v) for p,v in
                     zip(self.paths[:4],[m,g,base,tiled])]
        for n,(total_tp,total_fp,total_fn,detsha) in enumerate([
            (3,0,3,bh),(6,0,0,th)]):
            save(self.paths[4+n],{
                "status":"MEASURED_WITH_HUMAN_REFERENCE",
                "sourceHashes":{"denseManifest":mh,"coachGold":gh,"detectorOutput":detsha},
                "truePositive":total_tp,"falsePositive":total_fp,"falseNegative":total_fn,
                "f1":(2/3 if n==0 else 1.0),"recall":(.5 if n==0 else 1.0)
            })
        base_report_sha=hashlib.sha256(self.paths[4].read_bytes()).hexdigest()
        save(self.paths[6],{
            "contract":"VQC-7.4.4-MANUAL-DETECTION-ERROR-REVIEW-01",
            "split":"DEVELOPMENT","minimumIoU":.5,"sourceHashes":{
                "denseManifest":mh,"coachGold":gh,"detectorOutput":bh,
                "visualBenchmark":base_report_sha
            },
            "counts":{"FN":{"total":3,"reviewed":3}},
            "entries":[
                {"frameIndex":i,"type":"FN","annotationId":"manual-%d-b"%i,
                 "reason":"CROWDING"} for i in range(3)
            ]
        })
        save(self.paths[7],{
            "version":"VQC-7.4.5-DENSE-TILE-FUSION-01",
            "sourceHashes":{"denseManifest":mh,"baselineDetections":bh,
                            "modelPth":"e"*64},
            "goldUsedForInference":False
        })

    def test_recovers_only_human_reviewed_crowding_without_losing_original_tp(self):
        r=compare.compare(*self.paths)
        self.assertEqual(r["baselineFalseNegatives"],3)
        self.assertEqual(r["recoveredBaselineFN"],3)
        self.assertEqual(r["baselineTruePositivesLost"],0)
        self.assertEqual(r["baselineTruePositivesRetained"],3)
        self.assertEqual(r["humanReviewedCauses"]["CROWDING"]["recovered"],3)
        self.assertEqual(r["delta"]["tp"],3)
        self.assertEqual(r["delta"]["fn"],-3)
        self.assertEqual(r["delta"]["fp"],0)
        self.assertFalse(r["canSelectModelAutomatically"])

    def test_human_review_source_hash_change_blocks_recovery_claim(self):
        data=json.loads(self.paths[6].read_text())
        data["sourceHashes"]["coachGold"]="0"*64
        save(self.paths[6],data)
        with self.assertRaisesRegex(ValueError,"HUMAN_REVIEW_LINEAGE_INVALID"):
            compare.compare(*self.paths)

    def test_missing_human_reason_blocks_cause_attribution(self):
        data=json.loads(self.paths[6].read_text())
        data["entries"][0]["reason"]="UNREVIEWED"
        save(self.paths[6],data)
        with self.assertRaisesRegex(ValueError,"BASELINE_FN_MISSING_HUMAN_CATEGORY"):
            compare.compare(*self.paths)

    def test_invalid_tiled_benchmark_sha_blocks_comparison(self):
        data=json.loads(self.paths[5].read_text())
        data["sourceHashes"]["detectorOutput"]="0"*64
        save(self.paths[5],data)
        with self.assertRaisesRegex(ValueError,"BENCHMARK_HASH_OR_STATUS_MISMATCH"):
            compare.compare(*self.paths)

    def test_tiled_output_must_preserve_all_old_candidates(self):
        tiled=json.loads(self.paths[3].read_text())
        tiled["frames"][0]["candidates"][0]["modelScore"]=.77
        tile_hash=save(self.paths[3],tiled)
        report=json.loads(self.paths[5].read_text())
        report["sourceHashes"]["detectorOutput"]=tile_hash
        save(self.paths[5],report)
        with self.assertRaisesRegex(ValueError,"BASELINE_CANDIDATES_NOT_PRESERVED"):
            compare.compare(*self.paths)

if __name__=="__main__":
    unittest.main()
