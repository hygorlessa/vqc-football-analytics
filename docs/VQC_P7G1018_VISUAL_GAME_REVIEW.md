# VQC P7-G10.18 — Game-aware visual diagnostics and coach review triage

**Status: DEVELOPMENT-only, offline, synthetic fixtures; NOT a production release.**

## Motivation

A model can display impressive pooled precision/recall while repeatedly missing players in one game, a difficult camera, or a partially obstructed line of scrimmage. The existing P7-G10.17 cohort layer reports pooled metrics and camera strata, but it does not isolate the **worst game** or propose an accountable, bounded coach error-review queue.

This module builds on the same source-independent evaluator:
`buildDevelopmentVisualGameReview(inputs)`, in `server/football/developmentVisualReviewP7G1018.ts`, calls the P7-G10.17 strict DEVELOPMENT report validator **first**. It never loads videos, assigns an athlete identity, detects football actions, writes Firebase, runs Vertex, or verifies the authenticity of submitted human annotations. Underlying human-development review, source hashes, authorized inventory and split custody are independent prerequisites.

## How to interpret results

- **Macro-game recall:** unweighted average of each scored game's recall. This prevents a long, easy game with many frames from fully masking a harder game. It is descriptive, not a clustered bootstrap confidence interval.
- **Worst-game recall:** minimum scored game recall, with owner/game ID, snap count, camera variety and gold-object denominator.
- **Worst-camera recall:** minimum camera angle recall from the validated P7-G10.17 strata; inspect angle sample size as well.
- **Identity:** distinct opportunities, comparable consecutive matched pairs, coverage, switches and conditional switch rate **within each game**. Zero switches with low coverage is flagged as a problem.
- **Coach review findings:** concrete missing players by visibility (CLEAR, PARTIAL, HEAVILY_OCCLUDED), false positive candidates, IoU matches under 0.60, camera CUT contexts and clip-level identity coverage/switch warnings.
- **No invented frame identity:** detection errors carry their source frame index; the existing benchmark does **not** localize identity switches to precise frames, so identity findings set `frameIndex:null` and their evidence fields to null.
- **Fair queue:** deterministic round-robin across games with the worst-recall games first, prioritizing more serious errors within each game. The queue is capped but always reports the count of omitted findings, and counts all reasons in the full dataset. No automatic reannotation, reprocessing, or paid inference.
- **No videos or screenshots in queue:** issue references are metadata only; a future coach UI may resolve clips only through authorized ownership checks and scoped media access.

The initial, prospective *development pilot* gate additionally expects each game to have at least 66 annotated box instances and recall >=70%, and each measured camera angle recall >=70%. Thresholds are illustrative study-design limits, not validated operational thresholds; they should be frozen *before* evaluation. Passing these gates **never** yields HOLDOUT/production certification or permission to issue tactical conclusions.

## Expected workflow

1. Independently authorize DEVELOPMENT source media and obtain review-backed manifest/HUMAN GOLD with immutable hashes; keep HOLDOUT/GOLD frozen and out of training/pilot tuning.
2. Generate visual benchmark results using the original evaluator. Avoid importing fabricated reports as trusted records.
3. Compute P7-G10.17 cohort validation, then this P7-G10.18 per-game/error review. Validate both pooled and worst-game performance.
4. Have authorized coaches inspect the highlighted snapshots/frames using a **separate** authenticated player—not a direct link embedded in this report—and record adjudications and camera/occlusion notes.
5. Fix detector/tracker failures on DEVELOPMENT only. Run a frozen, independent evaluation once split-leakage controls have been separately reviewed.

## Limitations and safety

- The presence of a camera CUT is a **review caution**, not proof of a bad prediction.
- IoU >=0.5 says nothing about jersey ID, alignment role, front, coverage shell or motion assignment.
- A clip-wide switch finding cannot point to a frame or player from aggregated data alone. Better evidence requires a new, explicitly reviewed signed original-run observation contract.
- Correlated snaps within a match or camera mean neither the game-level macro average nor a passing pilot is a scientific generalization guarantee.
- The queue is generated from synthetic fixtures in CI; no new actual model accuracy was measured.
- The new module does not bypass outstanding finance/snap concurrency release blockers (issues #11/#12), the existing P7-G10.16 optional Down/Distance editor, nor any protected split. It has no privileged application endpoint, cloud deployment, or access to private footage.
