# VQC P7-G10.38 — Exact snap-only multimodal inputs and prompt-safe captions

**DRAFT DEVELOPMENT ONLY. NO BILLABLE MODEL CALLS.**

Before this change, `GeminiAIService.buildMediaParts` was able to
substitute an uploaded full-game `clip.gcsUri` when the verified
per-snap `snap.snapClipGcsUri` was missing. The P7-G10.32 spending gate
rejected that mismatch, but this defensive change removes the fallback at
the **physical selection point** rather than relying solely on a later
guard.

- When video is requested and the per-snap subclip reference is absent,
  throw `VQC_P7G1038_VERIFIED_SNAP_SUBCLIP_REQUIRED` **before any
  provider invocation**.
- Always use `video/mp4` for the bounded snap subclip, not a MIME
  guessed or copied from the potentially full-game upload.
- Film Tagger and Formation Verifier frame captions are now made only
  from validated numeric frame index, signed offset, timestamp, and
  enumerated phase. Free-text file labels are omitted entirely:
  no coach-generated or filename-derived prompt injection can enter
  those captions.
- The original P7-G10.31/32 boundary remains responsible for bounding
  exact media count, duration, GCS bucket and declared resolution.
  Metadata is **not proof** of actual bytes or independently signed
  DEVELOPMENT custody.

Unit tests instantiate only the pure media-building helpers, with
synthetic snaps and an intentionally malicious frame label. They
exercise the missing-subclip error, original video MIME substitution,
caption isolation and metadata rejection. No footage is loaded,
GOLD/HOLDOUT accessed, GCS connected, or paid Vertex requested.

**Limitations:** prompt text elsewhere in the system still requires
source classification and safe handling. Actual GCS object generation
and physical video duration need a separate authenticated media
attestation. No deployment, IAM change, billing settlement or merging;
issue #11 remains open.
