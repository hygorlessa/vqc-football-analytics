# P7-G10.31 — Offline bounded multimodal media envelope

**Status:** preparation only. DRAFT stacked development branch.
No paid Vertex, no real GCS reads, no footage/GOLD/HOLDOUT, no database writes,
no merge, no deployment. This module is **NOT YET WIRED** to GeminiAIService.

## Purpose

A financial reservation alone cannot bound physical video inputs. P7-G10.31
adds a pure `validateVertexMediaEnvelopeP7G1031` that inspects
*declared* per-snap media metadata, without fetching, decoding, copying
or analyzing any frame.

Current conservative limits for candidate short-play media:
- maximum 12 JPEG frames with unique nonnegative indices, required positive
  width/height and at most 3840×2160 pixels per frame;
- an optional video clip with a finite, positive **maximum 20-second** window;
- snap moment inside that same window; each frame timestamp inside it;
- bucket and object-path consistency, an exact trusted operator-supplied
  GCS bucket (never coach-selected), unique frame/video objects and rejection
  of path traversal or URL-query ambiguity;
- verified owner/game/snap IDs for provenance.

Image-only mode is allowed. The coach's camera-angle hint and manual
down/distance **remain optional** and never gate this envelope.

The result is always `DECLARED_ENVELOPE_ONLY` with
`authorizedForPaidInference=false`. Metadata width, height and clip duration
must eventually be cross-checked against independently trusted GCS
object metadata and FFprobe results. Merely declaring a safe window is not
proof of video length or token liability.

## What is still required

1. Integrate at the *exact* outgoing multimodal payload boundary for all
   relevant Gemini roles (including single-frame benchmark) so the media
   actually sent equals the validated selection. No bypass on fallback.
2. Use a separately pinned server-side bucket and confirm actual GCS
   object ownership, generation and signed DEVELOPMENT custody. The
   existing P7-G10.9 signed review is preparation, not a trusted
   Firestore admission credential.
3. Bound total prompt bytes, media decoding cost, native video token
   counting, audio, frames, temporal sampling and paid output/thinking
   behavior before considering budget reservation correct.
4. Require the real operator policy/billing proof and release review
   under issue #11. Until then central P7-G10.26 remains fail-closed.

All tests are synthetic. This step is NOT a benchmark of tactical AI.
