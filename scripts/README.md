# Scripts & Automation Utilities

## Overview
The `scripts/` package provides automation, deployment provisioning, environment verification, release packaging, and offline dataset annotation tooling for the VQC Football Intelligence platform. It encompasses end-to-end production smoke tests against Google Cloud Platform (GCS, Firestore, Vertex AI), browser-level Playwright integration tests, fail-closed multi-clip tracking dataset contracts, and offline frame-0 anchor annotation utilities.

## Interface
- Public modules and entry points:
  - `[annotate-tracking-clip-anchor-offline.py:run]`: Launches local web server for blind frame-0 athlete bounding box and TORSO_CENTER point annotation.
  - `[annotate-tracking-clip-anchor-offline.py:load_context]`: Loads and cryptographically validates dataset registry, dense manifest, and frame-0 JPEG.
  - `[annotate-tracking-clip-anchor-offline.py:build_document]`: Compiles draft or finalized 22-athlete tracking anchor documents.
  - `[annotate-tracking-clip-anchor-offline.py:validate_paths]`: Validates private output destinations against repository escaping and symlink attacks.
  - `[multiclip_tracking_dataset.py:secure_read_bytes]`: Descriptor-level secure file reading with hardlink, reparse, and size checks.
  - `[multiclip_tracking_dataset.py:secure_hash_file]`: Descriptor-level streaming SHA-256 calculation for large video files.
  - `[multiclip_tracking_dataset.py:secure_create_bytes]`: Atomic file creation preventing reparse and symlink substitution.
  - `[multiclip_tracking_dataset.py:canonical_json]`: Deterministic JSON serialization for cryptographic integrity digests.
  - `[multiclip_tracking_dataset.py:register_intake]`: Creates administrative intake provenance and audit ledger records.
  - `[multiclip_tracking_dataset.py:validate_intake]`: Validates intake provenance metadata and authorization scopes.
  - `[multiclip_tracking_dataset.py:validate_dataset]`: Validates dataset structure, frozen split assignments, and camera/lineage metadata.
  - `[multiclip_tracking_dataset.py:validate_anchor]`: Validates 22-athlete tracking anchors against format requirements and boundaries.
  - `[multiclip_tracking_dataset.py:authorize_clip_operation]`: Evaluates and records access permissions in sealed dataset access ledgers.
  - `[multiclip_tracking_dataset.py:atomic_write_json]`: Safe atomic JSON writing via temporary file replacement.
  - `[smoke-test-milestone1.ts:runMilestone1SmokeTest]`: End-to-end GCP verification script testing GCS resumable upload, Firestore persistence, and Vertex AI analysis.
  - `[package-release.ts:main]`: Scans allowlisted repository files for secrets and builds immutable release archives and manifests.
  - `[e2e-browser-milestone1.ts:runBrowserE2E]`: Headless Chromium Playwright E2E suite validating browser resumable uploads, pause/resume, and UI workflows.
  - `[provision-gcp.ps1:param]` / `[provision-gcp.sh:PROJECT_ID]`: Idempotent infrastructure provisioning scripts for GCP APIs, buckets, IAM, and service accounts.
  - `[run-migration.ts:main]`: Database migration and audit reconciliation utility for Firestore game and snap documents.
  - `[verify-cors-and-infra.ts:main]`: Audits active Cloud Storage CORS configuration and regenerates canonical `cors.json`.

## Invariants
- `[smoke-test-milestone1.ts:runMilestone1SmokeTest]` & `[e2e-browser-milestone1.ts:runBrowserE2E]`: Zero-Fabrication Invariant — all unanalyzed snaps must initialize strictly with `UNKNOWN` personnel, front, coverage, and `null` box counts; no hardcoded football defaults.
- `[smoke-test-milestone1.ts:runMilestone1SmokeTest]` & `[e2e-browser-milestone1.ts:prepareE2EFixture35MbMp4]`: Direct GCS upload requirement — test video files must exceed 32 MB to ensure testing bypasses Cloud Run request body limits.
- `[multiclip_tracking_dataset.py:secure_read_bytes]` & `[multiclip_tracking_dataset.py:secure_create_bytes]`: Reparse and symlink immunity — prevents directory escapes and TOCTOU vulnerabilities by rejecting symlinks, Windows junctions, and hardlinks (`nlink != 1`).
- `[multiclip_tracking_dataset.py:append_ledger_event]`: Irreversible contamination guarantee — unsealing or inspecting sealed evaluation data for retuning marks the ledger as `CONTAMINATED_FOR_TUNING`.
- `[multiclip_tracking_dataset.py:validate_dataset]`: Split isolation — video clips and recording sessions must not cross dataset split boundaries (`HISTORICAL_PILOT`, `POLICY_DEVELOPMENT`, `SEALED_DEVELOPMENT_EVALUATION`).
- `[annotate-tracking-clip-anchor-offline.py:build_document]`: Complete anchor verification — final exports require exactly 22 confirmed, observable athletes with valid `TORSO_CENTER` coordinates within bounding boxes.
- `[package-release.ts:main]`: Release security scanning — release archives must contain only allowlisted paths and must fail on detected secrets, keys, or prohibited path segments.
- `[provision-gcp.ps1:line 45]` & `[provision-gcp.sh:line 22]`: Cloud provisioning safety — requires explicit `VQC_AUTHORIZE_CLOUD_PROVISIONING=YES` environment variable and aborts on unapproved staging projects.
- `[run-migration.ts:main]`: Non-destructive migration — default mode is dry-run (`--apply` required for persistent writes).
- `[verify-cors-and-infra.ts:main]`: Restrictive CORS configuration — origin must be explicitly allowlisted; wildcards (`*`) and `OPTIONS` HTTP method are prohibited.

## Side Effects
- `[smoke-test-milestone1.ts:execFileAsync]` & `[e2e-browser-milestone1.ts:prepareE2EFixture35MbMp4]`: Spawns local child processes executing `ffmpeg` / `ffprobe` to synthesize, transcode, and slice video clips.
- `[smoke-test-milestone1.ts:CloudStorageService]` & `[e2e-browser-milestone1.ts:runBrowserE2E]`: Issues external HTTP/HTTPS requests to Google Cloud Storage (direct resumable PUTs), Firebase Authentication, Firestore, and Vertex AI Gemini API.
- `[e2e-browser-milestone1.ts:chromium.launch]`: Launches and manages headless Chromium browser instances on the local machine.
- `[annotate-tracking-clip-anchor-offline.py:run]`: Binds and listens on a local HTTP port to serve the interactive canvas annotation web interface.
- `[annotate-tracking-clip-anchor-offline.py:Handler]` & `[multiclip_tracking_dataset.py:atomic_write_json]`: Creates and overwrites JSON files on disk (draft anchors, final anchors, intake records, and access ledgers).
- `[package-release.ts:main]`: Writes staging files, unlinks legacy archives, and outputs `RELEASE_MANIFEST.json` and release ZIP files.
- `[provision-gcp.ps1:gcloud]` & `[provision-gcp.sh:gcloud]`: Executes `gcloud` CLI commands modifying GCP cloud project configuration, enabling APIs, and updating IAM bindings.
- `[run-migration.ts:MigrationService]`: Mutates documents in Google Cloud Firestore when `--apply` is specified.
- `[verify-cors-and-infra.ts:fs.writeFileSync]`: Writes updated `cors.json` to the project root directory.

## Verification
- Run: `npm test`

