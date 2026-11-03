# VQC 7.4.0 — Visual Grounding: paired detector baseline (phase A)

**Scope:** offline DEVELOPMENT measurements only. Owner of this change: ChatGPT GitHub on isolated branch `feature/vqc-7-4-0-visual-grounding-paired-detectors`, based on the already CI-tested P8.6 snapshot `a162e26f4aabee5b213dc5981d253bccd1e36748`. Separate from existing branch writers. No production, main, GOLD/HOLDOUT mutation, cloud, deployment, training or Vertex calls.

## Motivation

The 7.3.3 HOG detector is a functionality baseline, not a demonstrated All-22 detector. The existing `evaluateDevelopmentVisualBenchmark` reports individual detector precision/recall/F1 and identity diagnostics, while the P7G1017 scorer groups reports by game and camera. **Neither provides paired per-player comparison on the same reviewed frames across two competing detectors.** Comparing unrelated rates can be misleading when one detector sees easier plays.

This phase introduces:

- `comparePairedDevelopmentDetectors(manifest, gold, baseline, challenger)`: pure strict A/B comparison on the exact same canonical snap, frame hashes and human annotations.
- Per-GOLD-object outcomes: **both detected, baseline-only, challenger-only, neither**. These four classes always sum to the number of reviewed gold boxes; no hidden denominator. Uses existing `matchBoxes` IoU ≥0.5 and full existing two-arm benchmark validation.
- Stratifications by human-coded visibility (`CLEAR`, `PARTIAL`, `HEAVILY_OCCLUDED`), relative normalized box *area*, frame camera state (`STATIC`, `PAN`, `ZOOM`, `CUT`, `UNKNOWN`), and manually drawn vs individually confirmed copied boxes.
- Full original detector precision/recall/F1, per-frame FP/FN and relative recall difference in percentage points. **No p-value, false independence, auto-winner or claim of improved model accuracy.**
- `scripts/benchmark-detectors-paired-offline.ts` checks actual local JPEG hashes with the existing `reviewLocalDetectionFiles` for **both** prediction inputs before comparing; output JSON/CSV are written only with `wx` (refuse overwrite). Bounded input JSON and input SHA-256 are recorded.
- Standalone tests include positive/negative/zero-denominator cases; no real video or model weights are loaded in CI.

### Run it locally on independently authorized DEVELOPMENT assets

All paths below are placeholders; inputs must be real, licensed, separately coach-reviewed and explicitly DEVELOPMENT. New output filenames must not exist.

~~~powershell
npm run benchmark:detectors:paired -- `
  "C:\VQC-private\development\clipA\dense-manifest.json" `
  "C:\VQC-private\development\clipA\coach-gold.json" `
  "C:\VQC-private\development\clipA\hog-detector.json" `
  "C:\VQC-private\development\clipA\challenger-detector.json" `
  "C:\VQC-private\reports\clipA-paired-new.json" `
  --csv "C:\VQC-private\reports\clipA-paired-frames-new.csv"
~~~

Requires an actual **second detector prediction JSON** complying with the unchanged `VQC-7.3.2-PLAYER-DETECTIONS-01` schema. This work does not download/train/run YOLOX or any other weights; licensing and hardware validation precede those runs. The new report cannot be consumed by Film Tagger, QC, Firestore or scout.

## Diagnostic interpretation

Let (n) be the number of independently reviewed GOLD boxes across the frames, including difficult cases.

- `baselineRecall = (both + baselineOnly) / n`
- `challengerRecall = (both + challengerOnly) / n`
- `deltaPP = 100 × (challengerOnly - baselineOnly) / n`

When `n=0`, these rates are **null**, not 0 or 100%. Empty frames still contribute any false positives to precision. Negative change in recall can coexist with better precision; no conclusion from recall alone. Normalized box area is **not** physical player size and uses transparent exploratory cutoffs (<0.002, 0.002–<0.01, ≥0.01). These thresholds are not sporting acceptance rules, and no frame timestamps have verified decoded PTS. `cameraState` is *camera movement*, not **angle**: All-22/Drone/Endzone/Broadcast require separate independently confirmed metadata and later per-game study.

Adjacent frames, duplicate annotations, multiple runs and same-session clips must not be treated as independent snaps. Any submitted DEVELOPMENT coach annotation needs independently proved review/custody; schema validity and SHA-256 strings alone do not provide that proof. Golds with copied boxes have separate count, not a new human observation per frame.

## Explicit non-goals and next phase

- No automatic integration of detections into `SnapMaster`, `motion`, `Tendency`, `Game Plan`, `QC` or training.
- No inference on HOLDOUT or reusing its labels to choose detector/prompts.
- No claim that HOG is equivalent to YOLOX or that this synthetic CI proves sports accuracy.
- No automatic promotion of detected person to offensive role, jersey identity or motion event.
- **Next:** register several independent DEVELOPMENT games/angles with verified clip provenance and two reviewed detector outputs per snap, then construct an across-game *paired* report with correlation grouping and per-angle counts. Select study policy before looking at reserved evaluations. Visualize error frames for human adjudication without altering original annotations. Only then consider gated experimental, read-only detector evidence for formation counting.

### Verification gates

```powershell
npm run lint
npm test
npm run build
```

The CI tests cover synthetic fixtures only. Record the exact SHA and CI run after publication. Do not run cost-bearing Vertex or deployment to validate this phase.
