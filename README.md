# VQC v7.4.0 — Virtual Quality Control & Advance Scout

Production-oriented American Football film analysis, Quality Control, Advance Scout and Game Planning platform.

## Development and collaboration

New collaborators: start with [CONTRIBUTING.md](CONTRIBUTING.md) (PR-only workflow, what must never enter Git). Before changing the repository, read [AGENTS.md](AGENTS.md), the [current project status](docs/VQC_STATUS.md), the [technical architecture and evidence boundaries](docs/VQC_ARCHITECTURE.md), and the [ChatGPT + Codex + Antigravity + GitHub collaboration protocol](docs/VQC_COLLABORATION.md).

## Versioning

There is **one product version**: the `version` in `package.json` (7.4.0). `APP_VERSION` (tab title, login, menu), `metadata.json`, `PRODUCT.md`, `docs/setup.md` and this title all read or repeat it, and `tests/vqc-version-reconciliation.test.ts` fails if they diverge. Change it in `package.json` first.

Other version strings are **not** the product version and must not be renamed to it, because they identify hashed formats, data contracts or milestone tools:
- contract and lineage versions such as `SCHEMA_VERSION` (7.1.0), `PROMPT_VERSION` (`VQC-7.2.1`), the payload `version` of the 7.3.0 tactical modules and `VQC-7.3.x-…` format names;
- milestone labels of offline tools and their documents: 7.3.2 dense pre-snap frames, 7.3.3 coach GOLD benchmark, 7.3.4 trajectory tracking, 7.3.5 formation census, 7.4.0-A/B paired visual grounding.

`RELEASE_MANIFEST.json` and `archiveName` describe the last **packaged** release (7.2.1, built 2026-10-08 from an untracked workspace). It is kept as a historical record; `npm run release:verify` fails against the current tree, because the packaged files changed since then. No release has been regenerated or published for 7.4.0: that needs `npm run package:release` and the owner's decision.

## Local storage mode (development)

To upload and watch your own film without a Google Cloud bucket, set `VQC_LOCAL_MEDIA_ROOT` to a folder on your computer and leave `GCS_BUCKET` unset. Uploads (chunked, authenticated, owner-scoped), finalization, `ffprobe`/`ffmpeg` sub-clip and 12-frame extraction, and playback then run on local disk; the upload screen shows "LOCAL DISK (development only)". It is refused in production, and a configured bucket always wins. Vertex analysis needs `gs://` objects, so the AI agents are not available in this mode (the paid-call meter refuses before any admission); film review, T=0 confirmation and manual tagging are.

## v7.1 focus: Agent Accuracy

VQC 7.1 rebuilds the film-analysis staff around a shared football curriculum and independent structural verification. The default film pipeline is:

`Media → Film Tagger → Formation Verifier → Tactical Analyst → QC Validator → Evidence-Verified Data`

Key accuracy safeguards include:

- mandatory at-snap formation geometry census before naming a formation;
- deterministic normalization of 3x1/1x3 to **TRIPS** and 2x2 to **DOUBLES / 2x2**;
- an independent Formation Verifier that does not receive the Film Tagger's label;
- a third independent formation recount by QC;
- evidence-frame indices on RawObservations;
- deep-model / temperature-0 defaults for film agents;
- strict current `evidenceVersion + analysisRunId` lineage;
- AI blocked until the snap moment is coach-confirmed by default;
- contradictions fail safe to `UNKNOWN`, `CONTESTED`, `LIMITED`, or `EXCLUDED` rather than a confident invented classification.

See `docs/VQC_V7_1_AGENT_ACCURACY.md` for the architecture and acceptance criteria.

## Local development

Prerequisites: Node.js 22+, npm, ffmpeg/ffprobe, and Google Cloud/Firebase configuration described in `.env.example`.

```bash
npm ci
npm run lint
npm test
npm run build
npm run dev
```

The production backend uses Google Cloud credentials/ADC and Vertex AI; do not store service-account private keys in the source tree.

## v7.1.1 Foundational Football Memory

The agent curriculum includes a compact, paraphrased foundational reference layer derived from *Football For Dummies, 7th Edition* (Howie Long with John Czarnecki, 2023). The PDF itself is not bundled. Visual evidence and VQC's advanced deterministic taxonomy remain authoritative.


## 7.2.1 — evidence-grounded external knowledge (offline-first)

`npm run curriculum:normalize -- --big-data-bowl-plays PATH/plays.csv --videonet-jsonl PATH/vn.jsonl --sportr-jsonl PATH/sr.jsonl --football-tracking-jsonl PATH/player_annotations.jsonl --muvy-jsonl PATH/muvy.jsonl --sports1m-jsonl PATH/labels.jsonl --out /authorized/local/normalized.jsonl` builds **metadata examples only**; see the rejection report next to the output. Data access and license approval remain your responsibility. Dataset-specific schemas/rights must be checked before use. No raw videos are included.

Production inference only: configure `VQC_EXTERNAL_CURRICULUM_AUTHORIZED=true` and `VQC_CURRICULUM_STORE_PATH=/absolute/private/normalized.jsonl` **after licensing review**. The selector admits only `PROMPT_DISTILLATION`-eligible entries in production; research-restricted SportR/VideoNet/MUVY/player-tracking examples stay out. The AI agents always prioritize current clip evidence. This is retrieval, NOT fine-tuning or demonstrated accuracy improvement.

Independent film path: `npm run film:offline -- --video /absolute/film.mp4 --snap-at 3.25,12.2 --out /private/evidence` (requires ffmpeg/ffprobe). Produces 12 phase-indexed JPEG frames per snap and a SHA-256 manifest that can be reviewed without uploading into VQC; no automatic tactical prediction without a connected vision model.

New authenticated read-only endpoints `/api/agents/advance-scout/brief` and `/api/agents/special-teams/brief` aggregate **audited VQC evidence only**. They do not synthesize opponent facts from external examples. Optional rate-limited `POST /api/agents/advance-scout/analyze` and `POST /api/agents/special-teams/analyze` use Vertex AI with evidence ID validation (requires working GCP credentials and a real deploy).

Run `npm run test:offline` for deterministic subset without npm dependencies; `npm test`, `npm run lint` and `npm run build` still require `npm ci`. `npm run package:release` regenerates a manifest; `npm run release:verify` verifies all SHA-256 values and canonical tree hash. See `docs/VQC_V7_2_1_VALIDATION_AND_LIMITS.md`.

Offline evaluation: `npm run benchmark:film -- --gold human-reviewed.jsonl --baseline old.jsonl --candidate new.jsonl --out scores.json` compares formation, coverage, run and play labels on identical VQC snap IDs. Synthetic fixtures validate mechanics but cannot establish model accuracy.


## v7.3.0 — Tactical Intelligence & Multimodal Evidence

New authenticated **Tactical Intelligence** screen and backend read-only reports:

- `GET /api/snaps/:id/multimodal-review` verifies current-run frame citations, timeline phases, the independent formation recount and QC decisions. An evidence verdict is **not** a guarantee that the tactical label is correct.
- `GET /api/agents/tactical-intelligence/scout?opponent=NAME` describes *audited-only* opponent patterns using explicit known/unknown denominators, Wilson 95% intervals and supporting snap IDs. A minimum of five known snaps is required for descriptive labels.
- `npm run film:validate -- --manifest /private/evidence/evidence-manifest.json` verifies hashes, paths and timestamps for locally extracted frames; no media leaves the device.
- `npm test` includes the new adversarial v7.3 validation suites.

See [the v7.3.0 validation and rollout guide](docs/VQC_V7_3_MULTIMODAL_TACTICAL_INTELLIGENCE.md).

## v7.3.4 — quarantined offline tracking infrastructure

The trajectory GOLD, tracking benchmark, multi-athlete supervisor and multiclip
dataset tools are local DEVELOPMENT-only infrastructure. They remain isolated
from tactical agents and do not establish player identity, motion/shift labels
or sports accuracy. See the [trajectory GOLD contract](docs/VQC_7_3_4_TRAJECTORY_GOLD_SPEC.md),
[tracking benchmark](docs/VQC_7_3_4_TRACKING_BENCHMARK.md),
[supervisor](docs/VQC_7_3_4_MULTIATHLETE_SUPERVISOR.md) and
[multiclip dataset](docs/VQC_7_3_4_MULTICLIP_DATASET.md) documentation.

**Review gate:** Do not merge/deploy until `npm ci && npm run lint && npm test && npm run build` pass in Antigravity, followed by Firebase/Vertex multimodal testing on rights-cleared, human-labeled footage. Synthetic integrity tests do not prove recognition accuracy.
