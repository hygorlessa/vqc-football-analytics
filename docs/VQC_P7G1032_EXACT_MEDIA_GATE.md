# VQC P7-G10.32 — Outgoing multimodal payload bound to money gate

**DRAFT ONLY.** No production/staging deploy, no real Vertex AI call,
no billing, no real footage/GOLD/HOLDOUT and no direct Firestore writes.

P7-G10.31 checked a declared clip/frame envelope without knowing exactly
which fileData parts an agent would send. P7-G10.32 closes that gap:

- `meteredVertexCall`, the single shared paid provider boundary, now
  **requires** a source snap and the identical `mediaParts` objects used
  by the Film Tagger, Formation Verifier, Tactical Analyst and QC Validator.
- `verifyExactPaidMediaSelectionP7G1032` checks every outgoing GCS file URI,
  native MIME, selected known frame identity/order, length/geometry and exact
  server-controlled bucket. It calls P7-G10.31 on the selected subset.
- An original-clip fallback in place of a trusted per-snap subclip is
  rejected. Unknown inline/payload representations, file URI replay,
  oversized captions and unmeasured frame geometry fail closed.
- The checks execute before the existing P7-G10.25 Firestore money
  reservation and therefore before the paid Vertex provider closure.
  No new environment flags or billed routes have been activated.

**Not yet proved:** metadata itself may be forged or stale; this is NOT
proof of actual GCS object generation, frame bytes, decoded resolution,
real video duration, privacy consent, signed DEVELOPMENT provenance or
native Gemini token usage. The source part count and caption cap do not
bound all remaining prompt text. Other existing textual paid routes
(smoke/specialist) remain disallowed by the P7-G10.26 identity gate;
single-frame vision likewise lacks stable paid lifecycle authorization.

A real paid release still requires an independently authenticated stage
job, immutable source-generation GCS metadata and actual FFprobe output,
signed custody against GOLD/HOLDOUT inventory, bounded complete model
inputs, Google Cloud Billing reconciliation, role separation and explicit
staging go/no-go under issue #11.

Synthetic unit tests validate the true outgoing media selection and
the four known generateContent callsites. No real videos are opened.
