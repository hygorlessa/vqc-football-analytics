"""VQC 7.3.3: blinded coach annotation validation without real films, network or HOLDOUT."""
import importlib.util
import unittest
from pathlib import Path

SCRIPT=Path(__file__).resolve().parents[1]/"scripts"/"annotate-players-offline.py"
spec=importlib.util.spec_from_file_location("vqc_coach_annotation",SCRIPT)
tool=importlib.util.module_from_spec(spec)
spec.loader.exec_module(tool)


def sample():
    sha="ad"*32
    manifest={"snapId":"SYNTHETIC","analysisRunId":"RUN-DEV",
      "evidenceVersion":2,"sourceVideoSha256":sha,"frameCount":3,
      "frames":[{"index":i,"sha256":sha,"timestampSeconds":7.0+i*0.1}
                for i in range(3)]}
    gold={"version":"VQC-7.3.3-COACH-GOLD-01",
      "datasetSplit":"DEVELOPMENT","provenance":"HUMAN_COACH_ANNOTATION",
      "snapId":"SYNTHETIC","analysisRunId":"RUN-DEV",
      "evidenceVersion":2,"sourceVideoSha256":sha,"reviewerId":"coach-01",
      "frames":[{"frameIndex":i,"frameSha256":sha,"timestampSeconds":7.0+i*0.1,
        "reviewStatus":"COACH_REVIEWED","cameraState":"UNKNOWN",
        "boxes":[]} for i in range(3)]}
    return manifest,gold


class AnnotationSecurityTests(unittest.TestCase):
    def test_accepts_explicitly_reviewed_empty_frames(self):
        manifest,gold=sample()
        self.assertIsNone(tool.validate_gold(gold,manifest))

    def test_rejects_holdout_spoofing_and_missing_frame(self):
        manifest,gold=sample()
        gold["datasetSplit"]="HOLDOUT"
        with self.assertRaisesRegex(ValueError,"HOLDOUT"):
            tool.validate_gold(gold,manifest)
        gold["datasetSplit"]="DEVELOPMENT"
        gold["frames"]=gold["frames"][:-1]
        with self.assertRaisesRegex(ValueError,"All frames"):
            tool.validate_gold(gold,manifest)

    def test_rejects_wrong_run_and_forged_jpeg_hash(self):
        manifest,gold=sample()
        gold["analysisRunId"]="RUN-DIFFERENT"
        with self.assertRaisesRegex(ValueError,"provenance"):
            tool.validate_gold(gold,manifest)
        gold["analysisRunId"]="RUN-DEV"
        gold["frames"][0]["frameSha256"]="00"*32
        with self.assertRaisesRegex(ValueError,"Frame reference"):
            tool.validate_gold(gold,manifest)

    def test_rejects_duplicate_confirmed_athlete_and_off_image_box(self):
        manifest,gold=sample()
        label={"annotationId":"label1","athleteId":"PLAYER-1",
               "identityConfidence":"COACH_CONFIRMED","visibility":"CLEAR",
               "box":{"x":0.3,"y":0.2,"width":0.1,"height":0.3}}
        gold["frames"][0]["boxes"]=[label,{**label,"annotationId":"label2"}]
        with self.assertRaisesRegex(ValueError,"Duplicate/invalid athlete"):
            tool.validate_gold(gold,manifest)
        gold["frames"][0]["boxes"]=[{**label,
          "box":{"x":0.9,"y":0.2,"width":0.3,"height":0.3}}]
        with self.assertRaisesRegex(ValueError,"exceeds frame"):
            tool.validate_gold(gold,manifest)

    def test_copied_verified_position_is_allowed_only_for_static_source_and_target(self):
        manifest,gold=sample()
        original={"annotationId":"box-0","athleteId":"WR1",
                  "identityConfidence":"COACH_CONFIRMED","visibility":"CLEAR",
                  "annotationMethod":"MANUAL",
                  "box":{"x":0.25,"y":0.2,"width":0.12,"height":0.35}}
        gold["frames"][0]["boxes"]=[original]
        gold["frames"][0]["cameraState"]="STATIC"
        copied={"annotationId":"copy-1","athleteId":None,
                "identityConfidence":"UNKNOWN","visibility":"CLEAR",
                "annotationMethod":"COPIED_VERIFIED","copiedFromFrameIndex":0,
                "box":{"x":0.25,"y":0.2,"width":0.12,"height":0.35}}
        gold["frames"][1]["boxes"]=[copied]
        gold["frames"][1]["cameraState"]="STATIC"
        self.assertIsNone(tool.validate_gold(gold,manifest))
        gold["frames"][1]["cameraState"]="PAN"
        with self.assertRaisesRegex(ValueError,"requires STATIC"):
            tool.validate_gold(gold,manifest)
        gold["frames"][1]["cameraState"]="STATIC"
        gold["frames"][0]["cameraState"]="UNKNOWN"
        with self.assertRaisesRegex(ValueError,"requires STATIC"):
            tool.validate_gold(gold,manifest)

    def test_accepts_individually_verified_copied_athlete_id_and_rejects_unconfirmed_identity(self):
        manifest,gold=sample()
        gold["frames"][0]["cameraState"]="STATIC"
        gold["frames"][1]["cameraState"]="STATIC"
        gold["frames"][0]["boxes"]=[{
            "annotationId":"source-1","athleteId":"WR-A",
            "identityConfidence":"COACH_CONFIRMED","visibility":"CLEAR",
            "annotationMethod":"MANUAL",
            "box":{"x":0.2,"y":0.2,"width":0.1,"height":0.3}}]
        copied={
            "annotationId":"copy-1","athleteId":"WR-A",
            "identityConfidence":"COACH_CONFIRMED","visibility":"CLEAR",
            "annotationMethod":"COPIED_VERIFIED","copiedFromFrameIndex":0,
            "box":{"x":0.2,"y":0.2,"width":0.1,"height":0.3}}
        gold["frames"][1]["boxes"]=[copied]
        self.assertIsNone(tool.validate_gold(gold,manifest))
        copied["identityConfidence"]="UNKNOWN"
        with self.assertRaisesRegex(ValueError,"Identity confirmation mismatch"):
            tool.validate_gold(gold,manifest)
        copied["identityConfidence"]="COACH_CONFIRMED"
        copied["annotationMethod"]="COPIED_PENDING_REVIEW"
        with self.assertRaisesRegex(ValueError,"Unverified"):
            tool.validate_gold(gold,manifest)

    def test_rejects_unverified_or_source_less_copies_and_never_confirms_motion(self):
        manifest,gold=sample()
        gold["frames"][0]["cameraState"]="STATIC"
        gold["frames"][1]["cameraState"]="STATIC"
        copied={"annotationId":"copy-1","athleteId":None,
                "identityConfidence":"UNKNOWN","visibility":"CLEAR",
                "annotationMethod":"COPIED_PENDING_REVIEW","copiedFromFrameIndex":0,
                "box":{"x":0.25,"y":0.2,"width":0.12,"height":0.35}}
        gold["frames"][1]["boxes"]=[copied]
        with self.assertRaisesRegex(ValueError,"Unverified"):
            tool.validate_gold(gold,manifest)
        copied["annotationMethod"]="COPIED_VERIFIED"
        copied.pop("copiedFromFrameIndex")
        with self.assertRaisesRegex(ValueError,"needs a different source"):
            tool.validate_gold(gold,manifest)
        copied["copiedFromFrameIndex"]=1
        with self.assertRaisesRegex(ValueError,"needs a different source"):
            tool.validate_gold(gold,manifest)
        copied["copiedFromFrameIndex"]=0
        self.assertIsNone(tool.validate_gold(gold,manifest))
        self.assertNotIn("motion",gold)
        self.assertNotIn("motion",gold["frames"][1])

    def test_requires_unknown_identity_when_no_athlete_id(self):
        manifest,gold=sample()
        gold["frames"][0]["boxes"]=[{"annotationId":"a","athleteId":None,
          "identityConfidence":"COACH_CONFIRMED","visibility":"PARTIAL",
          "box":{"x":0.3,"y":0.2,"width":0.1,"height":0.3}}]
        with self.assertRaisesRegex(ValueError,"Identity confirmation mismatch"):
            tool.validate_gold(gold,manifest)


if __name__=="__main__":
    unittest.main()
