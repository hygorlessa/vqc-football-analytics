"""VQC 7.4.6 synthetic field polygon and coach benchmark, no private footage."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]

def mod(fname,alias):
    spec=importlib.util.spec_from_file_location(alias,ROOT/"scripts"/fname)
    assert spec and spec.loader
    obj=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(obj)
    return obj

geom=mod("vqc-field-aware-geometry-offline.py","vqc_746_geometry_test")
editor=mod("annotate-field-polygon-offline.py","vqc_746_editor_test")
experiment=mod("field-aware-selection-development-offline.py","vqc_746_selection_test")

def saved(path,data):
    raw=(json.dumps(data,ensure_ascii=False)+"\n").encode("utf-8")
    path.write_bytes(raw)
    return hashlib.sha256(raw).hexdigest()

def box(x,y,w=.06,h=.12):
    return {"x":x,"y":y,"width":w,"height":h}

def detection(id,x,y):
    return {"detectionId":id,"className":"PERSON_CANDIDATE",
            "modelScore":.62,"box":box(x,y)}

class Field746Synthetic(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        self.root=root
        self.paths={name:root/(name+".json") for name in
                    ("manifest","polygon","base","tiled","gold","base_bench",
                     "tile_bench","proposal")}
        frames=[];baseframes=[];tileframes=[];goldframes=[]
        for i in range(3):
            # Synthetic SOF0 header with 640x480 geometry; no photograph included.
            jpg=(b"\xff\xd8\xff\xc0\x00\x11\x08\x01\xe0\x02\x80\x03"+
                 b"\x01\x11\x00\x02\x11\x00\x03\x11\x00"+
                 b"\xff\xd9"+bytes([20+i])*150)
            (root/f"pre_{i:03d}.jpg").write_bytes(jpg)
            sha=hashlib.sha256(jpg).hexdigest()
            frames.append({"index":i,"phase":"PRE-SNAP",
                "timestampSeconds":.1+i*.2,
                "timestampSemantics":"FFMPEG_SEEK_REQUEST_NOT_VERIFIED_PTS",
                "sha256":sha,"file":f"pre_{i:03d}.jpg"})
            common={"frameIndex":i,"frameSha256":sha,"timestampSeconds":.1+i*.2}
            old=detection(f"frame-{i:03d}-det-000",.30,.30)
            added=detection(f"frame-{i:03d}-tile-000",.62,.55)
            far=detection(f"frame-{i:03d}-tile-001",.91,.25)
            baseframes.append({**common,"candidates":[old]})
            tileframes.append({**common,"candidates":[old,added,far]})
            goldframes.append({**common,"reviewStatus":"COACH_REVIEWED",
                "cameraState":"STATIC",
                "boxes":[
                    {"annotationId":f"human-{i}-qb","athleteId":"QB",
                     "identityConfidence":"COACH_CONFIRMED","visibility":"CLEAR",
                     "annotationMethod":"MANUAL","box":box(.30,.30)},
                    {"annotationId":f"human-{i}-ol","athleteId":"OL",
                     "identityConfidence":"COACH_CONFIRMED","visibility":"CLEAR",
                     "annotationMethod":"MANUAL","box":box(.62,.55)}]})
        m={"version":"VQC-7.3.2-DENSE-PRESNAP-01",
           "purpose":"OFFLINE_REVIEW_ONLY","snapId":"SYNTH-746",
           "analysisRunId":"DEV-SYNTH-746","evidenceVersion":1,
           "sourceVideoSha256":"ab"*32,"snapMomentSeconds":1.0,
           "frameCount":3,"frames":frames}
        mh=saved(self.paths["manifest"],m)
        polygon={"contract":geom.POLYGON_VERSION,"datasetSplit":"DEVELOPMENT",
           "cameraState":"STATIC_HUMAN_CONFIRMED","snapId":m["snapId"],
           "analysisRunId":m["analysisRunId"],"evidenceVersion":1,
           "sourceVideoSha256":m["sourceVideoSha256"],
           "referenceFrameIndex":0,"referenceFrameSha256":frames[0]["sha256"],
           "manifestSha256":mh,"imageWidth":640,"imageHeight":480,
           "polygonNormalized":[[.2,.2],[.8,.2],[.8,.82],[.2,.82]],
           "marginPx":24,"boundaryAnchor":"BOX_BOTTOM_CENTER",
           "reviewerConfirmed":True,"notes":"Synthetic static camera"}
        self.manifest=m;self.polygon=polygon
        saved(self.paths["polygon"],polygon)
        def det(name,frames,id):
            return {"version":"VQC-7.3.2-PLAYER-DETECTIONS-01",
                "source":"EXTERNAL_OFFLINE_DETECTOR",
                "snapId":m["snapId"],"analysisRunId":m["analysisRunId"],
                "evidenceVersion":1,"detectorId":id,
                "detectorVersion":"synthetic-746","frames":frames}
        base=det("base",baseframes,"RFDETR_SMALL_NATIVE_PTH_LOCAL")
        tile=det("tile",tileframes,"RFDETR_DENSE_TILES_FUSION_PILOT")
        bh=saved(self.paths["base"],base)
        th=saved(self.paths["tiled"],tile)
        g={"version":"VQC-7.3.3-COACH-GOLD-01",
           "datasetSplit":"DEVELOPMENT","provenance":"HUMAN_COACH_ANNOTATION",
           "reviewerId":"Synthetic Coach",
           "snapId":m["snapId"],"analysisRunId":m["analysisRunId"],
           "evidenceVersion":1,"sourceVideoSha256":m["sourceVideoSha256"],
           "frames":goldframes}
        gh=saved(self.paths["gold"],g)
        for key,tp,fp,fn,dsha in (("base_bench",3,0,3,bh),
                                  ("tile_bench",6,3,0,th)):
            saved(self.paths[key],{
                "status":"MEASURED_WITH_HUMAN_REFERENCE",
                "sourceHashes":{"denseManifest":mh,"coachGold":gh,
                                "detectorOutput":dsha},
                "truePositive":tp,"falsePositive":fp,"falseNegative":fn})
        self.base_args=[self.paths[k] for k in ("manifest","polygon","base","tiled")]

    def test_polygon_validity_self_crossing_and_lineage(self):
        self.assertEqual(len(geom.validate_points(self.polygon["polygonNormalized"])),4)
        with self.assertRaisesRegex(ValueError,"SELF_INTERSECTING"):
            geom.validate_points([[.2,.2],[.8,.8],[.8,.2],[.2,.8]])
        with self.assertRaisesRegex(ValueError,"DUPLICATE_FIELD_VERTICES"):
            geom.validate_points([[.2,.2],[.8,.2],[.8,.2],[.2,.8]])
        wrong=dict(self.polygon,manifestSha256="0"*64)
        with self.assertRaisesRegex(ValueError,"SHA_MISMATCH"):
            geom.validate_polygon(wrong,self.manifest,
                                  self.polygon["manifestSha256"])
        wrong=dict(self.polygon,datasetSplit="HOLDOUT")
        with self.assertRaisesRegex(ValueError,"COACH_CONFIRMED"):
            geom.validate_polygon(wrong,self.manifest,
                                  self.polygon["manifestSha256"])

    def test_pixel_distance_and_safety_band(self):
        p=self.polygon["polygonNormalized"]
        inside=geom.candidate_zone(box(.3,.3),p,640,480,24)
        outside=geom.candidate_zone(box(.91,.25),p,640,480,24)
        boundary=geom.candidate_zone(box(.78,.4),p,640,480,24)
        near_inside=geom.candidate_zone(box(.20,.4,.02,.08),p,640,480,24)
        self.assertEqual(inside["zone"],"INSIDE_FIELD")
        self.assertEqual(outside["zone"],"OUTSIDE_FIELD_CANDIDATE")
        self.assertEqual(boundary["zone"],"BOUNDARY_REVIEW")
        self.assertEqual(near_inside["zone"],"BOUNDARY_REVIEW")
        self.assertTrue(boundary["proposedRetainForReview"])
        self.assertFalse(outside["proposedRetainForReview"])

    def test_synthetic_jpeg_dimensions_without_image_decoding(self):
        raw=(self.root/"pre_000.jpg").read_bytes()
        self.assertEqual(geom.jpeg_size(raw),(640,480))
        self.assertIn("Clique",editor.HTML)
        self.assertIn("DOMPoint",editor.HTML)
        self.assertIn("stage.onwheel",editor.HTML)
        self.assertIn("Desenhar / mover vértices",editor.HTML)
        self.assertIn("connect-src 'none'",editor.HTML)
        self.assertIn("polygonDocument",editor.HTML)
        self.assertNotIn("const document={",editor.HTML)

    def test_annotation_generation_is_private_without_gold(self):
        html=self.root/"field-editor.html"
        out=editor.generate(self.paths["manifest"],html)
        self.assertTrue(html.is_file())
        self.assertIn("FIELD_POLYGON_EDITOR_READY",out["status"])
        self.assertIn("viewBox=\"0 0 640 480\"",html.read_text())
        self.assertIn("data:image/jpeg;base64,",html.read_text())
        self.assertNotIn("COACH-GOLD",html.read_text())

    def test_proposal_keeps_all_ids_and_never_reads_gold(self):
        p=experiment.propose(*self.base_args)
        self.assertEqual(p["status"],"DEVELOPMENT_FIELD_ZONE_PROPOSAL_ONLY")
        self.assertEqual(p["counts"]["OUTSIDE_FIELD_CANDIDATE"],3)
        self.assertEqual(p["counts"]["INSIDE_FIELD"],6)
        self.assertEqual(len(p["frames"]),3)
        self.assertEqual(len(p["frames"][0]["candidates"]),3)
        self.assertEqual([x["proposedRetainForReview"] for x in p["frames"][0]["candidates"]],
                         [True,True,False])
        self.assertFalse(p["autoDeleteDetections"])
        self.assertFalse(p["canUseInTrackingProduction"])
        saved(self.paths["proposal"],p)

    def test_benchmark_finds_fp_reduction_without_losing_gold_matches(self):
        proposal=experiment.propose(*self.base_args)
        saved(self.paths["proposal"],proposal)
        r=experiment.evaluate(
            *self.base_args,self.paths["proposal"],self.paths["gold"],
            self.paths["base_bench"],self.paths["tile_bench"])
        self.assertEqual(r["metrics"]["baseline"]["tp"],3)
        self.assertEqual(r["metrics"]["tiled"]["tp"],6)
        self.assertEqual(r["metrics"]["tiled"]["fp"],3)
        self.assertEqual(r["metrics"]["hypothetical"]["tp"],6)
        self.assertEqual(r["metrics"]["hypothetical"]["fp"],0)
        self.assertEqual(r["deltaVsTiled"]["fp"],-3)
        self.assertEqual(len(r["goldMatchesLostVsTiled"]),0)
        self.assertFalse(r["appliesChangesToDetector"])

    def test_geometry_that_loses_true_tiles_is_explicitly_flagged(self):
        edited=dict(self.polygon)
        edited["polygonNormalized"]=[[.20,.2],[.49,.2],[.49,.82],[.20,.82]]
        saved(self.paths["polygon"],edited)
        frozen=experiment.propose(*self.base_args)
        saved(self.paths["proposal"],frozen)
        result=experiment.evaluate(*self.base_args,self.paths["proposal"],
                                   self.paths["gold"],self.paths["base_bench"],
                                   self.paths["tile_bench"])
        self.assertEqual(result["metrics"]["hypothetical"]["tp"],3)
        self.assertEqual(result["metrics"]["hypothetical"]["fn"],3)
        self.assertEqual(len(result["goldMatchesLostVsTiled"]),3)
        self.assertEqual(len(result["goldMatchesLostVsBaseline"]),0)
        self.assertEqual({x["athleteId"] for x in result["goldMatchesLostVsTiled"]},{"OL"})

    def test_polygon_tampering_and_proposal_tampering_block_evaluation(self):
        proposal=experiment.propose(*self.base_args)
        proposal["frames"][0]["candidates"][2]["proposedRetainForReview"]=True
        saved(self.paths["proposal"],proposal)
        with self.assertRaisesRegex(ValueError,"FROZEN_PROPOSAL_MISMATCH"):
            experiment.evaluate(
                *self.base_args,self.paths["proposal"],self.paths["gold"],
                self.paths["base_bench"],self.paths["tile_bench"])
        wrong=dict(self.polygon,referenceFrameSha256="0"*64)
        saved(self.paths["polygon"],wrong)
        with self.assertRaisesRegex(ValueError,"HASH_MISMATCH"):
            experiment.propose(*self.base_args)

    def test_real_original_boxes_unchanged_after_selection(self):
        before=self.paths["tiled"].read_bytes()
        experiment.propose(*self.base_args)
        self.assertEqual(self.paths["tiled"].read_bytes(),before)

if __name__=="__main__":
    unittest.main()
