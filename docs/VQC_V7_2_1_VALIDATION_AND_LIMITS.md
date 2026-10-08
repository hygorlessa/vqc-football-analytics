# VQC 7.2.1 — Data provenance, operational gates, and test plan

## Status and meaning
External datasets are NOT shipped in the source ZIP. This version implements strict metadata normalization, runtime validation, provenance, duplicate detection, rights-aware retrieval, evidence-only scout reporting, and an offline video preparation path. No model was trained or fine-tuned and no accuracy improvement has been measured on real gameplay.

## Sources and licensing boundaries
- NFL Big Data Bowl: authorized competition CSV only; plays adapter is METADATA, not inferred tracking. Full tracking, games, player and player_play joins are not implemented.
- Football Player Tracking: research annotations JSONL; detect/count/track only, no tactic labels. Images are not supplied in its source repository.
- MUVY: metadata JSONL prefilter American Football and retrieve viewpoint/occlusion annotations. No automatic video acquisition or multi-view model training.
- VideoNet: gated research video metadata; keep binary QA as raw offline annotations and NEVER turn negative questions into action tags. No production prompt export of examples.
- SportR: research-only annotations, no commercial production retrieval; filter by explicit sport/path, no arbitrary text injection.
- Sports-1M: metadata only; broad class prior, NEVER tactical ground truth.

Each source requires a locally authorized copy and a schema-compatible export. Rows that fail validation are counted in the ingestion report. Source access restrictions override code functionality.

## Operational data isolation
No curriculum entry enters `SnapMaster`, the tendency denominator, or vulnerability metrics. The retrieval store is opt-in and local, with source/capability verification and a size bound. Only approved source/use classes enter production model prompts; third-party free-text payloads are omitted. Model-generated labels still require actual visual evidence.

## Offline video path
`prepare-offline-film.ts` accepts an authorized **local file**, runs ffprobe and ffmpeg, and creates a timestamped frame manifest (SHA256 of media and extracted frames) with 12 phases around each snap. It does **not** upload media to Google Cloud or claim tactical analysis by itself. Staff may review frame packs, or may use them in a separately authorized multimodal workflow. Control access to output directories because frames remain copyrighted/private.

## Staged acceptance gates
1. `npm ci`; run `npm run lint`, `npm test`, `npm run build` in a full dependency environment.
2. Run importers on **licensed real metadata**, compare accepted/rejected counts, investigate every unknown schema and missing key.
3. Run regression films from multiple angles: 3x1/2x2/Empty/Bunch/Stack, motion to snap, occlusion/crop/end-zone, Cover 2 vs Tampa 2, run hard negatives, multiple ST phases. Compare against human-reviewed snap labels.
4. Repeat with retrieval OFF vs ON, quantify agreement/coverage/false positives per capability and per angle, verify no provenance leakage into opponent stats.
5. Audit rights and source updates, then stage deploy / Cloud Run smoke / Firestore rules / latency and cost.

No synthetic clip test certifies sports comprehension or deployment.

## Live scout reasoning routes
- `GET /api/agents/advance-scout/brief` and `GET /api/agents/special-teams/brief`: deterministic evidence-backed summaries, no extra model cost.
- `POST /api/agents/advance-scout/analyze` and `POST /api/agents/special-teams/analyze`: optional Vertex model reasoning using existing audited records only. Responses are parsed and claims with fabricated IDs or fewer than five distinct snapshots for a tendency are rejected. They are not written to Firestore.
- All endpoints are behind Firebase authentication. Model calls use per-user concurrency/rate controls.

## No imaginary model improvements
Use `scripts/evaluate-curriculum-benchmark.ts` with human-reviewed VQC snapId labels and old/new model predictions. It reports field-level coverage, accuracy on predicted values, abstention and confusions. Do not call code or synthetic labels an improvement in real game vision performance.
