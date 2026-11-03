# VQC 7.3.2 — Independent Pixel Tracking (OFFLINE REVIEW PREVIEW)

## Current scope and security boundary

This milestone introduces a **CPU-only visual texture tracker** independent of Gemini
and Vertex AI. It operates exclusively on explicitly provided **local JPEG frames**.
It does **not** request GCS objects, access Firestore, change any existing snap,
re-run an audit, label a motion type or cause, or approve an AI motion narrative.
No new npm dependency is required; the existing FFmpeg executable is reused.

This is an intentionally constrained *player-track candidate* generator, **not**
a player detector/recognizer. A local texture patch anchored at a supplied
coordinate may belong to a jersey, a field marking, the ball, or an unrelated
object. Even a good patch match does **not** establish persistent player identity.

### Outputs and interpretation

- `DISPLACEMENT_CANDIDATE`: a distinctive pixel patch appears displaced relative
  to robust background camera translation. This **does not** certify football motion.
- `NO_DISPLACEMENT_DETECTED`: no significant camera-corrected patch translation
  across the sampled frames; **never** interpret as `motion: NONE`.
- `INCONCLUSIVE`: texture, match uniqueness, global camera registration, image
  quality or temporal coverage is insufficient.
- `REJECTED_INPUT`: malformed, out-of-window, non-chronological or post-snap frames.

Every result contains `identityStatus: UNVERIFIED`, `mayPromoteToMotion: false`,
`algorithmVersion`, image-derived grayscale SHA-256 fingerprints, frame indices,
timestamps, camera-translation estimates and a normalized candidate trajectory.
The command also returns raw **JPEG SHA-256** hashes (separate from the fingerprints
of decoded/resized grayscale pixels), `snapId`, `evidenceVersion`, and
`analysisRunId` for audit traceability.

**Critical:** these records are never automatically injected into
`RawObservations`, `SnapMaster.motion`, `TacticalAnalyst`, `QC`,
`TendencyEngine` or `GamePlan`. Existing 7.3.1 safeguards remain in effect.

## Offline usage (PowerShell / Antigravity)

Copy three or more **real, chronological PRE-SNAP JPEGs** for one snap into a local
directory. Select a visible, distinctive texture near one player in the FIRST
frame, with normalized coordinates (0..1). Do not use two different players,
mismatched camera cuts, post-snap frames, or sampled images lacking adequate
temporal separation.

Save a `manifest.json` alongside the JPEGs:

```json
{
  "snapId": "SNAP-EXAMPLE",
  "evidenceVersion": 1,
  "analysisRunId": "RUN-EXAMPLE",
  "snapMomentSeconds": 9.17,
  "seed": { "x": 0.34, "y": 0.53, "source": "COACH_SELECTED" },
  "frames": [
    { "index": 0, "timestampSeconds": 7.67, "phase": "PRE-SNAP", "file": "pre0.jpg" },
    { "index": 1, "timestampSeconds": 8.42, "phase": "PRE-SNAP", "file": "pre1.jpg" },
    { "index": 2, "timestampSeconds": 8.92, "phase": "PRE-SNAP", "file": "pre2.jpg" }
  ]
}
```

These are **schema examples**, not observed truth or an instruction to any AI.
Always replace IDs, timestamps, pixel coordinate seed, and filenames with actual
local media metadata. Manifest filenames must be local JPEG basenames; symlinks
that escape the manifest directory are rejected.

Run:

```powershell
npm ci
npm run track:offline -- "C:\\path\\to\\snap-frames\\manifest.json"
```

To save the emitted JSON locally for staff review (do not commit private media or
output with team-sensitive IDs to a public repository):

```powershell
npm run track:offline -- "C:\\path\\to\\snap-frames\\manifest.json" |
  Out-File -Encoding utf8 "C:\\path\\to\\snap-frames\\tracking-review.json"
```

No file is written by the tracker itself. The script processes a maximum of 16
JPEGs, validates local paths, enforces a 15MB limit per image and uses 160x90
grayscale FFmpeg decoding with a bounded timeout per frame.

## How candidate tracking works

1. Enforce `PRE-SNAP` chronology strictly before an explicitly supplied T=0.
2. Decode the actual local JPEG pixel content without a vision language model.
3. Estimate global camera translation from textured background patches using
   discrete patch matching and a majority-consensus threshold; reject unstable
   camera registration.
4. Track the selected appearance patch between frames, rejecting weak or
   non-unique matches. Subtract the accumulated camera translation.
5. Measure camera-corrected displacement; distinguish clear candidate,
   limited/stationary sampled evidence, and ambiguous return patterns.
6. Record all consumed frame hashes and algorithm version without creating any
   automatic tactical fact.

**Limitations**: sparse 3-frame sampling, zoom, rotation, shear, changing camera
angles, compression, player crossings, occlusions, changing poses and low-texture
uniforms can yield `INCONCLUSIVE` or misleading candidates. The current camera
model compensates only 2D translation, not full homography. The derived
`pixelTrackQuality` is a heuristic diagnostic, **not** a calibrated probability
of true motion. Pixel trajectory alone cannot establish formation transitions,
football rules (motion vs shift) or player jersey identity.

## Acceptance and release criteria

- Synthetic tests for static frames, true displacement, camera pan alone, occlusion,
  duplicate appearance, malformed timestamps, return trajectories and source flags.
- Offline FFmpeg/JPEG ingestion checks with real encoded images.
- Existing VQC 7.3.1 regression tests, tenant boundaries, financial metering, QC
  and Game Plan behavior must continue to pass.
- `npm run lint`, `npm test`, `npm run build` all succeed.
- This is a **review-only preview**, not a real-video accuracy qualification.
  Do not benchmark or tune on a reserved holdout or leak its coach label into
  prompts, fixtures or thresholds.
- A future production-capable tracker requires independently validated player
  detection, confidence calibration, multi-frame association, richer camera
  registration and coach-reviewed film with separate development/test datasets.

No paid Vertex inference was used to implement this stage.
