#!/usr/bin/env python3
"""VQC 7.4.6: pure-stdlib field geometry and strict DEVELOPMENT polygon contract.

This is a *spatial review hypothesis*, not an athlete/referee classifier.
Polygon is manually drawn on one verified still-camera JPEG; zero GOLD input.
"""
from __future__ import annotations
import hashlib
import importlib.util
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
POLYGON_VERSION = "VQC-7.4.6-MANUAL-FIELD-POLYGON-01"
SELECTION_VERSION = "VQC-7.4.6-FIELD-ZONE-SIDECAR-01"
MIN_AREA_RATIO = 0.015
MAX_MARGIN_PX = 120

def helper(name: str, filename: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / filename)
    if not spec or not spec.loader:
        raise RuntimeError("LOCAL_HELPER_NOT_FOUND")
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result

def private_input(path: Path, exists=True) -> Path:
    native = helper("vqc_field_path", "experiment-rfdetr-native-pth-development-offline.py")
    target = native.private_path(path, exists=exists)
    if exists and (not target.is_file() or target.stat().st_size > 10_000_000):
        raise ValueError("MISSING_OR_TOO_LARGE_PRIVATE_FILE")
    return target

def json_source(path: Path) -> tuple[dict,str]:
    path = private_input(path)
    raw = path.read_bytes()
    if not 20 <= len(raw) <= 10_000_000:
        raise ValueError("BOUNDED_JSON_REQUIRED")
    result = json.loads(raw)
    if not isinstance(result, dict):
        raise ValueError("JSON_OBJECT_REQUIRED")
    return result, hashlib.sha256(raw).hexdigest()

def checked_manifest(path: Path) -> tuple[dict,str]:
    validator = helper("vqc_field_manifest_contract", "detect-players-offline.py")
    manifest, digest = json_source(path)
    validator.validate_manifest_document(manifest)
    if manifest.get("datasetSplit","DEVELOPMENT") != "DEVELOPMENT":
        raise ValueError("HOLDOUT_OR_NONDEVELOPMENT_REFUSED")
    for frame in manifest["frames"]:
        validator.verified_jpeg(path.parent, frame)
    return manifest, digest

def numeric(value) -> float:
    if isinstance(value, bool) or not isinstance(value, (float,int)) or not math.isfinite(value):
        raise ValueError("FINITE_NUMBER_REQUIRED")
    return float(value)

def cross(a,b,c):
    return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])

def on_segment(a,b,c):
    return (abs(cross(a,b,c))<1e-9 and
            min(a[0],b[0])-1e-9<=c[0]<=max(a[0],b[0])+1e-9 and
            min(a[1],b[1])-1e-9<=c[1]<=max(a[1],b[1])+1e-9)

def intersect(a,b,c,d):
    # Touching at a shared non-adjacent vertex is also invalid polygon topology.
    o1,o2,o3,o4 = cross(a,b,c),cross(a,b,d),cross(c,d,a),cross(c,d,b)
    if ((o1>1e-9 and o2<-1e-9 or o1<-1e-9 and o2>1e-9) and
        (o3>1e-9 and o4<-1e-9 or o3<-1e-9 and o4>1e-9)):
        return True
    return any([on_segment(a,b,c),on_segment(a,b,d),
                on_segment(c,d,a),on_segment(c,d,b)])

def validate_points(points: list) -> list[list[float]]:
    if not isinstance(points,list) or not 4<=len(points)<=16:
        raise ValueError("FIELD_POLYGON_REQUIRES_4_TO_16_VERTICES")
    result=[]
    for p in points:
        if (not isinstance(p,list) or len(p)!=2 or
            any(not 0<=numeric(v)<=1 for v in p)):
            raise ValueError("INVALID_NORMALIZED_FIELD_VERTEX")
        result.append([float(p[0]),float(p[1])])
    if len({tuple(x) for x in result})!=len(result):
        raise ValueError("DUPLICATE_FIELD_VERTICES")
    n=len(result)
    for i in range(n):
        for j in range(i+1,n):
            if j==i+1 or (i==0 and j==n-1):
                continue
            if intersect(result[i],result[(i+1)%n],
                         result[j],result[(j+1)%n]):
                raise ValueError("SELF_INTERSECTING_FIELD_POLYGON")
    area=abs(sum(result[i][0]*result[(i+1)%n][1]-
                 result[(i+1)%n][0]*result[i][1] for i in range(n)))/2
    if area<MIN_AREA_RATIO:
        raise ValueError("FIELD_POLYGON_TOO_SMALL_OR_DEGENERATE")
    return result

def validate_polygon(document: dict, manifest: dict, manifest_sha: str) -> dict:
    if (not isinstance(document,dict) or
        set(document)!={"contract","datasetSplit","cameraState","snapId",
                       "analysisRunId","evidenceVersion","sourceVideoSha256",
                       "referenceFrameIndex","referenceFrameSha256","manifestSha256",
                       "imageWidth","imageHeight","polygonNormalized","marginPx",
                       "boundaryAnchor","reviewerConfirmed","notes"}):
        raise ValueError("POLYGON_CONTRACT_KEYS_INVALID")
    if (document["contract"]!=POLYGON_VERSION or
        document["datasetSplit"]!="DEVELOPMENT" or
        document["cameraState"]!="STATIC_HUMAN_CONFIRMED" or
        document["reviewerConfirmed"] is not True or
        document["boundaryAnchor"]!="BOX_BOTTOM_CENTER"):
        raise ValueError("FIELD_POLYGON_NOT_COACH_CONFIRMED")
    for key in ("snapId","analysisRunId","evidenceVersion","sourceVideoSha256"):
        if document[key]!=manifest.get(key):
            raise ValueError("POLYGON_MANIFEST_LINEAGE_MISMATCH: "+key)
    if document["manifestSha256"]!=manifest_sha:
        raise ValueError("POLYGON_MANIFEST_SHA_MISMATCH")
    ref_index=document["referenceFrameIndex"]
    if isinstance(ref_index,bool) or not isinstance(ref_index,int) or ref_index!=0:
        raise ValueError("FIELD_POLYGON_REFERENCE_FRAME_MUST_BE_ZERO")
    if document["referenceFrameSha256"]!=manifest["frames"][0]["sha256"]:
        raise ValueError("FIELD_POLYGON_REFERENCE_FRAME_HASH_MISMATCH")
    width,height=document["imageWidth"],document["imageHeight"]
    if (isinstance(width,bool) or isinstance(height,bool) or
        not isinstance(width,int) or not isinstance(height,int) or
        not 64<=width<=4096 or not 64<=height<=4096):
        raise ValueError("UNSUPPORTED_FRAME_GEOMETRY")
    margin=numeric(document["marginPx"])
    if not 0<=margin<=MAX_MARGIN_PX:
        raise ValueError("FIELD_MARGIN_PX_OUT_OF_BOUNDS")
    if not isinstance(document["notes"],str) or len(document["notes"])>280:
        raise ValueError("INVALID_POLYGON_NOTES")
    validate_points(document["polygonNormalized"])
    return document

def signed_distance_px(point: tuple[float,float], polygon: list, width:int,height:int)->float:
    """Negative inside, positive outside; boundary exactly zero (image pixels)."""
    x,y=point
    if not 0<=x<=1 or not 0<=y<=1:
        raise ValueError("ANCHOR_OUT_OF_FRAME")
    a=[(p[0]*width,p[1]*height) for p in polygon]
    point_px=(x*width,y*height)
    min_dist=float("inf")
    inside=False
    for i,p in enumerate(a):
        q=a[(i+1)%len(a)]
        dx,dy=q[0]-p[0],q[1]-p[1]
        length2=dx*dx+dy*dy
        if length2<=0:raise ValueError("DEGENERATE_POLYGON_EDGE")
        t=max(0.,min(1.,((point_px[0]-p[0])*dx+(point_px[1]-p[1])*dy)/length2))
        distance=math.hypot(point_px[0]-(p[0]+t*dx),point_px[1]-(p[1]+t*dy))
        min_dist=min(min_dist,distance)
        # Standard even/odd ray casting; avoid division at horizontal edges.
        if ((p[1]>point_px[1])!=(q[1]>point_px[1]) and
            point_px[0]<(q[0]-p[0])*(point_px[1]-p[1])/(q[1]-p[1])+p[0]):
            inside=not inside
    if min_dist<=1e-7:
        return 0.
    return -min_dist if inside else min_dist

def candidate_zone(box: dict, polygon: list, width:int,height:int, margin_px:float)->dict:
    center=(numeric(box["x"])+numeric(box["width"])/2,
            numeric(box["y"])+numeric(box["height"]))
    distance=signed_distance_px(center,polygon,width,height)
    zone=("BOUNDARY_REVIEW" if abs(distance)<=margin_px else
          "INSIDE_FIELD" if distance<0 else
          "OUTSIDE_FIELD_CANDIDATE")
    return {"zone":zone,"anchorNormalized":{"x":round(center[0],6),"y":round(center[1],6)},
            "signedDistancePx":round(distance,3),
            "proposedRetainForReview":zone!="OUTSIDE_FIELD_CANDIDATE"}

def jpeg_size(raw: bytes) -> tuple[int,int]:
    """Extract standard JPEG SOF size without loading an imaging library."""
    if not raw.startswith(b"\xff\xd8"):raise ValueError("NOT_JPEG")
    i=2
    markers={0xC0,0xC1,0xC2,0xC3,0xC5,0xC6,0xC7,0xC9,0xCA,0xCB,0xCD,0xCE,0xCF}
    while i<len(raw):
        if raw[i]!=255:
            raise ValueError("INVALID_JPEG_MARKER")
        while i<len(raw) and raw[i]==255:i+=1
        if i>=len(raw):break
        marker=raw[i];i+=1
        if marker in (0xD8,0xD9) or 0xD0<=marker<=0xD7 or marker==0x01:
            continue
        if i+2>len(raw):break
        size=int.from_bytes(raw[i:i+2],"big")
        if size<2 or i+size>len(raw):break
        if marker in markers:
            if size<7:raise ValueError("JPEG_SOF_TOO_SHORT")
            height=int.from_bytes(raw[i+3:i+5],"big")
            width=int.from_bytes(raw[i+5:i+7],"big")
            if not 64<=width<=4096 or not 64<=height<=4096:
                raise ValueError("UNSUPPORTED_JPEG_SIZE")
            return width,height
        i+=size
    raise ValueError("JPEG_DIMENSIONS_NOT_FOUND")
