# VQC v7.2.0 — Production Hardening, Evidence Integrity & External Football Curriculum Report

**Generated:** 2026-10-08
**Application Version:** `7.2.0` (`/api/health` & site title verified)
**Application Service:** `vqc-app` (Revision `vqc-app-00010-nlz`)
**Container Image Digest:** `us-central1-docker.pkg.dev/analise-de-videos-vqc/cloud-run-source-deploy/vqc-app@sha256:a50df4cccfd836b53fd7e2c3da051501208ab922b54b60248275ddcfcbd8a27c`
**Cloud Build ID:** `86b346f0-66db-49e2-b87b-2ba012301f04`
**Production Origin:** `https://vqc-app-706973594445.us-central1.run.app`
**Google Cloud Project:** `analise-de-videos-vqc` (Project Number `706973594445`, Region `us-central1`)
**Private Storage Bucket:** `gs://analise-de-videos-vqc`

---

## 1. Defect Matrix (Audit Findings → Fixes → Verification)

| # | Audit Item | Status Before | Fix Implemented | Files Changed | Test Added | Status After |
|---|---|---|---|---|---|---|
| 3 | **CORS — Production Origin Not Reliably Included** | Static `cors.json` contained older AI Studio origin; risk of browser PUT failure | Centralized `DeploymentConfig` (`server/config/deploymentConfig.ts`), generated canonical `cors.json` with `https://vqc-app-706973594445.us-central1.run.app` + localhost dev origins (no `*`, no `OPTIONS`), applied to live `gs://analise-de-videos-vqc`, and added `scripts/verify-cors-and-infra.ts` | `server/config/deploymentConfig.ts`, `cors.json`, `scripts/verify-cors-and-infra.ts`, `infra/main.tf` | `scripts/verify-cors-and-infra.ts` + Browser E2E (`scripts/e2e-browser-milestone1.ts`) | **FIXED & VERIFIED** |
| 4 | **Critical Media Status Bug — Failed Processing Marked READY** | `ffmpeg` failure caught in `server/routes/api.ts` still set `analysisStatus: 'READY'` with a warning | Replaced with explicit state machine (`UPLOADED` → `PROCESSING_MEDIA` → `MEDIA_READY` \| `MEDIA_PROCESSING_FAILED` \| `PROCESSING_REQUIRES_ASYNC_WORKER`), structured `MediaErrorMetadata` (`errorCode`, `errorMessage`, `failedStage`, `retryable`, `failedAt`), and UI retry banner (`POST /api/snaps/:id/retry-media`) | `server/types/football.ts`, `server/routes/api.ts`, `server/services/videoProcessingService.ts`, `src/pages/FilmRoom.tsx` | `Test 2 (Section 38)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 5 | **Duplicate Snap Creation on Finalize** | `finalize-upload` could create duplicate `SnapMaster` records on retry | Added `FirestoreRepository.ensureInitialSnapForClip` using a cross-instance Firestore transaction (`db.runTransaction`) on deterministic ID `SNAP-${clipId}` (while remaining backward-compatible with existing mapped snaps) plus in-flight lock (`inFlightSnapCreations`); added deduplication pass to `MigrationService` | `server/db/firestoreRepository.ts`, `server/routes/api.ts`, `server/db/migrationService.ts` | `Test 3 (Section 39)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 6 | **Counter Ownership Drift (`totalClips`, `totalSnaps`, `validatedSnaps`, `pendingQCSnaps`)** | Mixed route-level increments and repository updates caused counter drift | Centralized counter calculation in `FirestoreRepository.calculateGameCountsFromRecords` and `recomputeGameCounts` enforcing exact partition `auditedSnaps + failedSnaps + pendingQCSnaps === totalSnaps`; removed manual route counter increments; reconciled live Firestore games via `MigrationService` | `server/db/firestoreRepository.ts`, `server/routes/api.ts`, `server/db/migrationService.ts` | `Test 4 (Section 40)` & `Test 19 (P1-1 & P1-2)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 7 | **Cloud Run Concurrency Left at Default (160)** | Cloud Run service had `containerConcurrency: 160`, risking CPU/RAM contention during `ffmpeg` work | Explicitly set `--concurrency=1 --cpu=2 --memory=2Gi --timeout=900 --min-instances=0 --max-instances=5` in `cloudbuild.yaml`, `infra/main.tf`, `DeploymentConfig`, and deployed to Cloud Run | `cloudbuild.yaml`, `infra/main.tf`, `server/config/deploymentConfig.ts` | `scripts/verify-cors-and-infra.ts` + `gcloud run services describe` | **FIXED & VERIFIED** |
| 8 | **Large Video OOM Protection** | Arbitrary multi-GB files could be downloaded to `/tmp` synchronously | Added `MAX_SYNC_PROCESSING_BYTES` (250 MiB) and `MAX_SYNC_DURATION_SECONDS` (600s) envelope check (`VideoProcessingService.checkSyncProcessingEnvelope`); oversized files transition to `PROCESSING_REQUIRES_ASYNC_WORKER` with actionable UI | `server/services/videoProcessingService.ts`, `server/routes/api.ts`, `src/pages/FilmRoom.tsx` | `Test 2 (Section 38)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 9 | **Request Timeout & Upload Finalization Boundary** | Upload verification and media processing were tightly coupled | Separated `CloudStorageService.finalizeUpload` from `executeSnapMediaProcessing` and added dedicated `POST /api/snaps/:id/retry-media` endpoint; configured explicit 900s Cloud Run timeout | `server/routes/api.ts`, `server/services/videoProcessingService.ts` | `tests/vqc-v62-hardening.test.ts` + Browser E2E | **FIXED & VERIFIED** |
| 10 & 11 | **Single-PUT Upload & Session Loss on Retry** | `resumableUploader.ts` sent entire `File` in one `xhr.send(this.file)` and discarded `uploadUrl` on `retry()` | Implemented 8 MiB (`8,388,608` bytes = `32 * 256 KiB`) chunked `File.slice` PUT loop with `308 Resume Incomplete` `Range` parsing, `localStorage` persistence (`vqc_resumable_...`), and `queryAndResume()` offset recovery on `retry()` / `resume()` | `src/services/resumableUploader.ts`, `src/components/VideoUploadZone.tsx` | Browser E2E (`scripts/e2e-browser-milestone1.ts` — 6 PUT requests across 34.89 MiB file with Pause/Resume) | **FIXED & VERIFIED** |
| 12 | **Firebase ID Token in Media Query Strings (`?token=`)** | `client.ts` and `authMiddleware.ts` allowed `?token=<JWT>` in video/frame URLs | Removed `req.query.token` support completely; implemented V4 Signed GCS Read URLs (`GET /api/snaps/:id/media-urls`, 15-min TTL) with authenticated `fetch` → `Blob` → `URL.createObjectURL` fallback in `FilmPlayer.tsx` | `server/middleware/authMiddleware.ts`, `server/services/cloudStorageService.ts`, `server/routes/api.ts`, `src/api/client.ts`, `src/components/FilmPlayer.tsx` | Browser E2E zero-`?token=` network audit + `tests/milestone1.test.ts` | **FIXED & VERIFIED** |
| 13 | **Frame Extraction Timestamps Outside Clip Window** | Frame offsets `[-1.5s .. +3.0s]` were clamped only to `[0, videoDuration]`, not `[clipStartSeconds, clipEndSeconds]` | Added `VideoProcessingService.computeClampedFrameSpecs` clamping strictly to `[clipStartSeconds, clipEndSeconds]`, deduplicating collapsed boundary timestamps, and persisting `requestedRelativeOffset`, `actualTimestamp`, `clamped`, and `phaseLabel` | `server/services/videoProcessingService.ts`, `server/types/football.ts` | `Test 5 (Section 41)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 14 | **Sub-Clip Encoding Quality (`ultrafast` / `crf 23`)** | `-preset ultrafast -crf 23` degraded jersey numbers and hash marks | Upgraded `sliceSnapClip` to `-preset fast -crf 18 -an` for crisp coaching-grade H.264 sub-clips | `server/services/videoProcessingService.ts` | `tests/vqc-v62-hardening.test.ts` + Browser E2E | **FIXED & VERIFIED** |
| 15 | **Orphaned GCS Artifacts on Delete** | Deleting a Clip or Snap in Firestore left MP4 and 12 JPEG frames in GCS | Created `StorageCleanupService` (`deleteSnapArtifacts`, `deleteClipArtifacts`, `detectOrphanedSnapPrefixes`) and wired into `DELETE /api/clips/:id` and `DELETE /api/snaps/:id` | `server/services/storageCleanupService.ts`, `server/routes/api.ts` | Browser E2E cleanup verification | **FIXED & VERIFIED** |
| 16–18 | **Film Tagger `UNKNOWN` Prompt Bias, Semantic Contradictions, Native `responseSchema` & Missing AI Lineage** | Prompt example JSON had literal `"UNKNOWN"` values; no semantic contradiction validator; missing native `responseSchema` and visual/AI lineage | Replaced literal `"UNKNOWN"` in `FILM_TAGGER_SYSTEM_PROMPT` example JSON with realistic conditional values; passed native `@google/genai` `responseSchema` (`FilmTaggerVertexResponseSchema`, `TacticalAnalystVertexResponseSchema`, `QCValidatorVertexResponseSchema`) alongside `responseMimeType: 'application/json'` and Zod validation; created `SemanticValidator` (`server/ai/semanticValidator.ts`); persisted `AIExecutionLineage` and `VisualEvidenceLineage` | `server/prompts/filmTagger.ts`, `server/schemas/footballSchemas.ts`, `server/ai/semanticValidator.ts`, `server/ai/geminiClient.ts`, `server/routes/api.ts` | `Test 6 (Section 42)` & `Test 10 (Section 46)` in `tests/vqc-v62-hardening.test.ts` + Browser E2E | **FIXED & VERIFIED** |
| 19–22 | **Missing Field-Level Evidence Model & Global Snap Exclusion** | Single global confidence excluded entire ENDZONE snaps even when `Front` was `HIGH` | Added 15-dimension `classificationEvidence` (`FieldClassificationEvidence`: `value`, `confidence`, `sourceObservationIds`, `provenance`, `uncertaintyReason`) and field-aware eligibility (`TendencyEngine.getFieldEligibilityWeight`) | `server/types/football.ts`, `server/analytics/tendencyEngine.ts`, `src/pages/FilmRoom.tsx` | `Test 1 (Section 37)` & `Test 6 (Section 42)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 23–26 | **Analytics Weighting, Baseline Filter Mismatch & Static Metadata** | `analyticsWeight = 0.5` was stored but ignored (`snaps.length` counted `1.0`); baseline used unfiltered snap pool; `evidenceConfidence='HIGH'` and `contextStable=true` were hardcoded | Implemented true weighted sums (`weightedNumerator`, `weightedDenominator`, `rawNumeratorN`, `rawDenominatorN`), identical eligibility filter for conditional and baseline rates, and dynamic `computeEvidenceConfidence` & `computeContextStability` | `server/analytics/tendencyEngine.ts`, `server/types/football.ts` | `Test 7 (Section 43)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 27–28 | **Rule-Library Inflation in Vulnerability Engine** | Rule-library defaults (`4, 4`) could inflate VPS to `PRIMARY GAME PLAN TARGET` with 0 observed breakdowns | Separated `opponentEvidence` from `ruleLibrarySuggestion`, separated `observedInducibility1to5`/`observedExploitability1to5` from theoretical ratings, and capped rule-library-only items (`evidenceBacked = false`) at `priority = 'PROVISIONAL VPS'` | `server/analytics/vulnerabilityEngine.ts`, `src/pages/VulnerabilitiesView.tsx` | `Test 8 (Section 44)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 29 & 31 | **Hardcoded False Efficiency Claims in Game Plan Engine** | `gamePlanEngine.ts` emitted hardcoded `"under 2.0 ypc"` and `"0% Success Rate observed on film"` | Removed all hardcoded efficiency strings; computed real YPC and success rate from matching snaps with `metricLineage`; added `ClaimValidator` (`server/ai/claimValidator.ts`) and 5-layer separation on every Game Plan card | `server/analytics/gamePlanEngine.ts`, `server/ai/claimValidator.ts`, `src/pages/GamePlanBoard.tsx` | `Test 9 (Section 45)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 30 | **Player Denominator Distortion** | Player coverage/pass-rush rates could be divided by total team snaps | Added `TendencyEngine.computePlayerDenominators` tracking `snapsPresent`, `identifiableCoverageSnaps`, `passRushSnaps`, `runFitSnaps`, and `targetSnaps` per player | `server/analytics/tendencyEngine.ts`, `server/types/football.ts` | `Test 11 (Section 30)` in `tests/vqc-v62-hardening.test.ts` | **FIXED & VERIFIED** |
| 33 | **V4 / V5 Export Nested Object Serialization** | Nested `extractedFrames` / `classificationEvidence` could serialize as `[object Object]` in `SNAPS_MASTER` | Flattened `SNAPS_MASTER` columns to primitive values and added the 18th sheet `FIELD_CONFIDENCE` to the V5 workbook | `server/exports/excelService.ts` | `Test 12 (Section 33)` in `tests/vqc-v62-hardening.test.ts` + Browser E2E | **FIXED & VERIFIED** |

---

## 2. Milestone 1 Real Browser E2E Verification Report

Executed via `npx tsx scripts/e2e-browser-milestone1.ts` using real Microsoft Edge Chromium (`msedge.exe`) against live production Cloud Run (`https://vqc-app-706973594445.us-central1.run.app`) and private GCS (`gs://analise-de-videos-vqc`):

1. **Real American Football Video (> 32 MiB):**
   - File: `Wide_All22_Locomotiva_35MB_cached.mp4` (`34.89 MiB`, `36,586,228` bytes), prepared from the coach's real `Locomotiva` All-22 film clip (`Wide_-_Clip_001.mp4`).
2. **Real Browser Firebase Authentication:**
   - Navigated Chromium to `https://vqc-app-706973594445.us-central1.run.app`, authenticated via `LoginView` using an ephemeral E2E coach account (`e2e-ephemeral-<uuid>@vqc-football.app`, deleted in `finally`), and retrieved the live Firebase ID token from browser `IndexedDB`.
3. **Multi-Chunk Browser-to-GCS Resumable PUT Upload + Pause/Resume Verification:**
   - Initiated resumable upload session (`CLIP-1791384369890-hxp0w`) and streamed 8 MiB chunks directly from Chromium to `https://storage.googleapis.com/upload/storage/v1/b/analise-de-videos-vqc/o?uploadType=resumable...`:
     - Request 1: `PUT bytes 0-8388607/36586228` → `HTTP 308 Resume Incomplete` (`Range: bytes=0-8388607`)
     - **Pause & Resume Action:** Clicked **Pause Upload** in the browser UI after Chunk 1, verified `sessionStorage` persisted session (`vqc_resumable_...`), and clicked **Resume Upload**.
     - Request 2 (Offset Query on same `uploadUrl`): `PUT bytes */36586228` → `HTTP 308 Resume Incomplete` (`Range: bytes=0-8388607`)
     - Request 3: `PUT bytes 8388608-16777215/36586228` → `HTTP 308 Resume Incomplete` (`Range: bytes=0-16777215`)
     - Request 4: `PUT bytes 16777216-25165823/36586228` → `HTTP 308 Resume Incomplete` (`Range: bytes=0-25165823`)
     - Request 5: `PUT bytes 25165824-33554431/36586228` → `HTTP 308 Resume Incomplete` (`Range: bytes=0-33554431`)
     - Request 6 (Final Chunk): `PUT bytes 33554432-36586227/36586228` → `HTTP 200 OK`
   - **CORS Errors:** `0`
   - **Session URLs Used:** `1` (reused across all chunks and pause/resume)
4. **Media Processing & Browser Refresh Persistence:**
   - Cloud Run executed `ffprobe`, sliced the coaching sub-clip (`-preset fast -crf 18 -an`), and extracted 12 JPEG frames to `gs://analise-de-videos-vqc/...`, transitioning `mediaProcessingStatus` to `MEDIA_READY`.
   - Reloaded browser (`page.reload()`); verified exactly 1 idempotent snap (`GAME-1791384366010-S001`), 12 signed frame URLs from `GET /api/snaps/:id/media-urls`, `0` `?token=` query string leaks, and 100% `UNKNOWN` tactical fields before AI execution.
5. **Real 3-Agent Vertex AI Multimodal Execution (`gs://` Video + 12 `gs://` Frames):**
   - Executed `POST /api/snaps/:id/full-pipeline`:
     - **Film Tagger (`gemini-2.5-flash`):** Classified `filmAngle = ALL-22 / SIDELINE`, `offensivePersonnel = 10P`, `front = EVEN`, `playType = PASS`, and generated `11` structured `RawObservation` records.
     - **Tactical Analyst (`gemini-2.5-pro`):** Produced primary hypothesis `COVER 2` (`HIGH`) with supporting observation IDs and populated the 15-dimension `classificationEvidence` map.
     - **QC Validator (`gemini-2.5-pro`):** Audited the snap and recorded `recommendedAction = RECLASSIFY` (`qcStatus = CONTESTED`, `aiAnalysisStatus = AI_READY`).
6. **Production V4 & V5 Workbook Exports:**
   - Verified `GET /api/export/v4` (`12` sheets) and `GET /api/export/v5` (`18` sheets including `FIELD_CONFIDENCE`) with zero `[object Object]` cells.

---

## 3. Infrastructure & Live Firestore Migration Report

### Cloud Run & Storage Configuration (`scripts/verify-cors-and-infra.ts`)
- `APP_SERVICE_NAME`: `vqc-app`
- `GCP_PROJECT_ID`: `analise-de-videos-vqc`
- `GCP_REGION`: `us-central1`
- `GCS_BUCKET`: `gs://analise-de-videos-vqc`
- `PUBLIC_APP_ORIGIN`: `https://vqc-app-706973594445.us-central1.run.app`
- **Cloud Run Resource Spec:**
  - `CPU`: `2`
  - `Memory`: `2Gi`
  - `Concurrency`: `1` (`containerConcurrency: 1`)
  - `Request Timeout`: `900s`
  - `Min Instances`: `0` | `Max Instances`: `5`
  - `Runtime Service Account`: `vqc-runtime-sa@analise-de-videos-vqc.iam.gserviceaccount.com`
  - `Vertex AI Service Agent`: `service-706973594445@gcp-sa-aiplatform.iam.gserviceaccount.com`
- **Active GCS Bucket CORS (`gs://analise-de-videos-vqc`):**
  - Origins: `["https://vqc-app-706973594445.us-central1.run.app", "http://localhost:3000", "http://127.0.0.1:3000", "http://localhost:5173"]`
  - Methods: `["GET", "HEAD", "POST", "PUT", "DELETE"]` (no `*`, no `OPTIONS`)
  - Headers: `["Content-Type", "Content-Length", "Content-Range", "Content-Disposition", "Range", "Origin", "Authorization", "Location", "ETag", "x-goog-resumable", "x-goog-meta-*"]`

### Live Firestore Backfill (`scripts/run-migration.ts`)
- **Games Inspected:** `3` (`GAME-1791247036794` reconciled to `26` clips, `26` snaps, `26` audited, `11` validated, `14` limited, `1` contested, `0` pending QC, `0` failed, `fullyVerified=true`)
- **Clips Inspected & Upgraded:** `28`
- **Snaps Inspected & Upgraded to 15-Dimension `classificationEvidence` + `evidenceVersion` + `currentAnalysisRunId`:** `26`

---

## 4. Final 25-Item Verification Table

| # | Item | Status | Evidence / Verification Reference |
|---|---|---|---|
| 1 | Firebase Auth in real browser | **PASS** | Verified via Chromium E2E (`scripts/e2e-browser-milestone1.ts` Step 3) |
| 2 | Firestore multi-tenant isolation | **PASS** | All repository reads (`getGameById`, `getClipById`, `getSnapById`, `getGameAuditJob`) and writes (`assertCanWriteDoc`) enforce `ownerId === req.user.uid` (`server/db/firestoreRepository.ts`) |
| 3 | Private GCS bucket | **PASS** | `gs://analise-de-videos-vqc` with uniform bucket-level access (`infra/main.tf`) |
| 4 | Production CORS configuration | **PASS** | Verified via `scripts/verify-cors-and-infra.ts` & real browser PUTs |
| 5 | Multi-chunk resumable upload > 32 MB | **PASS** | `34.89 MiB` MP4 uploaded in 8 MiB chunks (`HTTP 308` → `HTTP 200`) in Chromium |
| 6 | Pause / resume / retry using same session | **PASS** | Verified `Pause` → `PUT bytes */36586228` (`308`) → `Resume` on 1 session URL |
| 7 | Upload finalization separated from media processing | **PASS** | `CloudStorageService.finalizeUpload` separated from `executeSnapMediaProcessing` + `/api/snaps/:id/retry-media` |
| 8 | Media failure never marked READY | **PASS** | Explicit `MEDIA_PROCESSING_FAILED` state + `Test 2 (Section 38)` |
| 9 | Oversized video protection (`MAX_SYNC_PROCESSING_BYTES`) | **PASS** | `VideoProcessingService.checkSyncProcessingEnvelope` + `Test 2 (Section 38)` |
| 10 | Cloud Run explicit concurrency (`concurrency = 1`) | **PASS** | Live service `vqc-app` verified with `containerConcurrency: 1` |
| 11 | Secure media playback without query token (`?token=`) | **PASS** | V4 Signed URLs (`/api/snaps/:id/media-urls`) + Blob fallback; `0` `?token=` URLs |
| 12 | Idempotent snap creation | **PASS** | Transactional `ensureInitialSnapForClip` (`SNAP-${clipId}`) + `Test 3 (Section 39)` |
| 13 | Centralized game counters | **PASS** | `calculateGameCountsFromRecords` + `Test 4 (Section 40)` & `Test 19` |
| 14 | Clamped 12-frame extraction | **PASS** | `computeClampedFrameSpecs` clamped to `[clipStartSeconds, clipEndSeconds]` + `Test 5 (Section 41)` |
| 15 | Storage cleanup on delete | **PASS** | `StorageCleanupService` + `FirestoreRepository.deleteSnapChildArtifacts` wired into Clip/Snap delete routes |
| 16 | Vertex AI multimodal `gs://` execution | **PASS** | Verified on live Vertex AI Gemini (`gemini-2.5-flash` & `gemini-2.5-pro`) in Browser E2E Step 7 |
| 17 | Film Tagger prompt de-biasing | **PASS** | Removed literal `"UNKNOWN"` from prompt example JSON (`Test 10` + E2E Step 7) |
| 18 | Semantic football validation | **PASS** | `SemanticValidator.validateSnapClassifications` (`Test 6` & `Test 10`) |
| 19 | Field-level evidence & confidence (15 dimensions) | **PASS** | `classificationEvidence` on `SnapMaster` + Film Room Inspector (`Test 1`) |
| 20 | Field-aware analytics eligibility | **PASS** | `TendencyEngine.getFieldEligibilityWeight` (`Test 6 (Section 42)`) |
| 21 | Weighted tendencies (`1.0` HIGH, `0.5` MEDIUM) | **PASS** | `weightedNumerator` / `weightedDenominator` (`Test 7 (Section 43)`) |
| 22 | Consistent conditional vs baseline filter | **PASS** | Identical eligibility filter for conditional and baseline rates (`Test 7`) |
| 23 | Honest vulnerability scoring (`PROVISIONAL VPS` cap) | **PASS** | `VulnerabilityEngine.computeVulnerabilities` (`Test 8 (Section 44)`) |
| 24 | Claim-validated game plan output (no fake YPC/rates) | **PASS** | `GamePlanEngine` + `ClaimValidator` (`Test 9 (Section 45)`) |
| 25 | V4 / V5 export integrity (`12` & `18` sheets + `FIELD_CONFIDENCE`) | **PASS** | `ExcelExportService` (`Test 12 (Section 33)` & `Test 21`) |

---

## 11. VQC v6.2.1 — Evidence-Verified Audit Completion & Post-Update Validation Fixes

### 11.1 Root Cause Resolved (`GAME-1791247036794`)
Previously, `Games.tsx` conflated **Terminal Audit Completion** (`auditedSnaps`) with **Full-Weight Validated** (`validatedSnaps`), displaying `validatedSnaps of totalSnaps` under "Audit Completion". On `GAME-1791247036794` (`Locomotiva`), all `26` unique snaps (after removing 1 legacy duplicate snap) completed all 4 pipeline stages (`Media`, `Film Tagger`, `Tactical Analyst`, `QC Validator`), with `11` receiving `VALIDATED` (`1.0` weight), `14` receiving `LIMITED` (`0.5` weight), and `1` receiving `CONTESTED`.

---

## 12. VQC v6.2.2 — Post-Update Deep Audit Remediation & 6-Gate Final Certification

| Gate | Finding ID | Defect Identified in Audit | Remediation Implemented | Verification |
|---|---|---|---|---|
| **Gate A: Security & Tenant Isolation** | `P0-SEC-01` | Service Account private key (`3a90ec2a57c6f5769f73dd2e86ad682e004940b0`) and `.env` / `data/vqc_db.json` / `server.js` included in release `.zip` | Permanently revoked & deleted key `3a90ec2a57c6f5769f73dd2e86ad682e004940b0` in Google Cloud IAM (`0` user-managed keys remain); stripped secrets from local `.env`; created allowlisted release packager `scripts/package-release.ts` with automated secret & prohibited-file scanner | IAM API verified (`0` user keys) + `npm run package:release` |
| **Gate A** | `P0-SEC-02` | Static E2E credentials & user GCS path in `scripts/e2e-browser-milestone1.ts` | Replaced with ephemeral random email (`e2e-ephemeral-<uuid>@vqc-football.app`) and random cryptographic password deleted in `finally`; deleted legacy static Firebase user; replaced user GCS prefix with `vqc-e2e-fixtures/` + synthetic `ffmpeg testsrc` fallback | `scripts/e2e-browser-milestone1.ts` + `npm run package:release` |
| **Gate A** | `P0-SEC-03` | `firestore.rules` allowed document takeover via `request.resource.data.ownerId == request.auth.uid` on `update` | Separated `read`, `create`, `update`, `delete` rules across all collections (`games`, `clips`, `snaps`, `observations`, `tacticalAnalyses`, `qcReviews`, `revisions`, `players`, `tendencies`, `vulnerabilities`, `stSnaps`, `ruleLibrary`, `engineConfig`, `gameAuditJobs`, `analysisRuns`) enforcing `isValidOwnerUpdate()` (`request.resource.data.ownerId == resource.data.ownerId`) | `firestore.rules` |
| **Gate A** | `P0-SEC-04` & `P0-INT-06` | `getGameAuditJob` lacked `ownerId` check; `.set()` on client-supplied IDs could overwrite cross-tenant docs; lock ID was global `LOCK_${gameId}` | Added strict `data.ownerId !== ownerId` check on `getGameAuditJob`, added `assertCanWriteDoc` before `.set()` across all collections, and scoped audit job lock ID to `LOCK_${ownerId}_${gameId}` | `server/db/firestoreRepository.ts` |
| **Gate A & Gate B** | `P0-INT-01` | `POST /snaps`, `PATCH /snaps/:id`, `POST /games`, `PATCH /games/:id`, `POST /observations` accepted raw `req.body` | Created strict `.strict()` Zod DTO schemas (`server/schemas/mutationDtoSchemas.ts`) rejecting any client attempt to inject server-owned fields (`ownerId`, `qcStatus`, `auditVerified`, `useInAnalytics`, `analyticsWeight`, `classificationEvidence`, `aiLineage`, counters, or `source: 'AI_FILM_TAGGER'`) | `Test 20` in `tests/vqc-v62-hardening.test.ts` |
| **Gate B: Stage & Lineage Integrity** | `P0-INT-02` | Manual `POST /api/observations` could satisfy `filmTaggerComplete = observations.length > 0` | Added explicit `source: 'AI_FILM_TAGGER' \| 'COACH_OBSERVATION'`; `evaluateSnapAuditState` requires `source === 'AI_FILM_TAGGER'` to satisfy Stage 2 | `Test 20` in `tests/vqc-v62-hardening.test.ts` |
| **Gate B** | `P0-INT-03` | Editing `clipStartSeconds`, `snapMomentSeconds`, or `clipEndSeconds` left stale stage artifacts valid | Added `evidenceVersion` on `SnapMaster` and all stage artifacts; changing the clip window increments `evidenceVersion`, invalidates downstream audit state, and requires fresh media & AI execution | `Test 20` in `tests/vqc-v62-hardening.test.ts` |
| **Gate B** | `P0-INT-04` & `P0-INT-05` | Stage endpoints didn't enforce matching `analysisRunId` / `upstreamAnalysisId`; `resumeSnapFromFirstMissingStage` had `TAC-FALLBACK-...` | Added `currentAnalysisRunId` on `SnapMaster`, `analysisRunId` on `RawObservation`/`TacticalAnalysis`/`QCReview`, `upstreamAnalysisId` on `QCReview`, persisted `AnalysisRunRecord` collection (`analysisRuns`), and replaced `TAC-FALLBACK-...` with hard error if upstream tactical analysis is missing | `Test 20` in `tests/vqc-v62-hardening.test.ts` |
| **Gate C: Media & Upload Reliability** | `P1-03`..`P1-06` | `queryGcsOffset` resolved to `uploadedBytes \|\| 0` on error; `localStorage` session key omitted `lastModified`; deleting snap left child Firestore docs | Updated `queryGcsOffset` to reject on network/status error and transition `resume()` to `FAILED`; moved session metadata to `sessionStorage` with `lastModified` + 4h TTL; added `deleteSnapChildArtifacts` cascade deletion on `deleteSnap` and `deleteClip` | `src/services/resumableUploader.ts`, `server/db/firestoreRepository.ts` |
| **Gate D: Football Analytics Integrity** | `P0-GP-01`..`04`, `P1-TEN-01`..`03`, `P1-VUL-01`..`02` | `isSnapSuccessful` used `distance ?? 10`; `TendencyEngine` used falsy check `!snap[f]`; Pattern Lab lacked dimension whitelist; `VulnerabilityEngine` wasn't unit-aware | `isSnapSuccessful` returns `null` when `distance` is unknown and excludes `null` from success-rate denominator; weighted situational counts by `analyticsWeight`; preserved `0`/`false` in `TendencyEngine`; added `ALLOWED_PATTERN_LAB_DIMENSIONS` whitelist; made `isUnitBreakdownOrExploit` unit-aware (`OFFENSE` vs `DEFENSE`) | `Test 21` in `tests/vqc-v62-hardening.test.ts` |
| **Gate E: Export Integrity** | `P0-EXP-01`..`04` | Missing statuses defaulted to `'VALIDATED'`/`'AI_READY'`; `DASHBOARD` conflated audited vs full-weight validated; `CUSTOM_PATTERN_LAB` had hardcoded `'TRIPS' -> 'COVER 3 SKY'`; `AUTO_GAME_PLAN` used `frequency1to5 * 18` | Changed missing status fallback to `'UNKNOWN'`; separated `Audited Snaps (All Terminal Outcomes)` and `Full-Weight Validated Snaps` in `DASHBOARD`; removed hardcoded `'TRIPS'` row in `CUSTOM_PATTERN_LAB`; replaced fake rates/lift in `AUTO_GAME_PLAN` with real linked tendency rate & lift | `Test 21` in `tests/vqc-v62-hardening.test.ts` |
| **Gate F: Packaging & Release Hygiene** | `P1-MIG-01`..`03`, `P1-07`..`08` | `MigrationService` defaulted `dryRun=false` and inferred `AI_READY` from `qcStatus`; `/api/health` exposed internal details publicly | Defaulted `MigrationService.runFirestoreMigration` to `dryRun = true` and required all 4 stage artifacts before `AI_READY`; sanitized public `/api/health` and moved detailed diagnostics behind authenticated `/api/health/diagnostics`; added per-UID rate/concurrency guard on expensive AI/media endpoints | `28/28` unit tests passing + `npm run package:release` |

---

## 13. VQC v6.2.3 — Reliability & Evidence Integrity Certification (Gates 1–6)

| Gate | Finding ID | Defect Identified in Post-Update Audit | Remediation Implemented | Verification |
|---|---|---|---|---|
| **Gate 1: 100% Buildable Source & AI Runtime Contract** | `P0-01` & `P0-05` | 30 TypeScript diagnostics across `server/` and `src/`; `runFilmTagger`, `runTacticalAnalyst`, and `runQCValidator` received `{ modelOverride, analysisRunId }` options objects at 9 call sites while `resolveVertexModel(requestedModel?: string)` called `requestedModel.startsWith(...)`, causing runtime `TypeError` | Updated `GeminiAIService.resolveVertexModel`, `runFilmTagger`, `runTacticalAnalyst`, and `runQCValidator` (`server/ai/geminiClient.ts`) to accept `string \| { modelOverride?: string; analysisRunId?: string }`; resolved all 30 TypeScript errors across `server/` and `src/` | `npm run lint` (`tsc --noEmit` → `0` errors) + `Test 22` in `tests/vqc-v62-hardening.test.ts` |
| **Gate 2: Evidence Integrity & Confidence Discipline** | `P0-03`, `P0-04`, `P1-01`, `P1-02` | `MigrationService` generated synthetic `RUN-V622-*` IDs for legacy records; `evaluateSnapAuditState` accepted missing `analysisRunId`; `getFieldConfidence` auto-promoted `HIGH -> CONFIRMED` on `VALIDATED` snaps; `buildClassificationEvidenceMap` defaulted unbacked legacy fields to `MEDIUM` | Removed synthetic `RUN-V622-*` generation and stamped legacy records without run lineage as `LEGACY_UNVERIFIED` (`auditVerified = false`); required exact `artifact.analysisRunId === snap.currentAnalysisRunId` and `upstreamAnalysisId` matching in `evaluateSnapAuditState`; capped AI confidence at `HIGH` (requiring explicit `COACH_OVERRIDE` for `CONFIRMED`); capped `BACKFILLED`/`LEGACY_UNVERIFIED`/missing field evidence at `LOW` | `Test 22` in `tests/vqc-v62-hardening.test.ts` |
| **Gate 3: Security & Mutation Authority** | `P0-02` | `firestore.rules` still allowed authenticated clients to write directly to server-owned collections (`snaps`, `observations`, `tacticalAnalyses`, `qcReviews`, `gameAuditJobs`, `analysisRuns`, etc.) | Locked all 16 server-owned collections in `firestore.rules` to `allow create, update, delete: if false;` while preserving owner-scoped read access (`isOwner(resource.data)`), and deployed active ruleset to `projects/analise-de-videos-vqc/releases/cloud.firestore` | `scripts/verify-cors-and-infra.ts` + Firebase Rules API |
| **Gate 4: Deployment Reliability & Release Provenance** | `Section 2`, `P1-07`, `P1-08`, `P1-09` | `cors.json` was missing from the release archive; `Dockerfile` used `npm install` without running `npm run lint && npm test`; `Dockerfile` had non-parameterized Firebase env vars; `package-release.ts` wrote duplicate `vqc-v6.2.1`/`vqc-v6.2.2` ZIP aliases without a release manifest | Added `cors.json` to repo root and `ALLOWLIST_ROOT_FILES`; switched `Dockerfile` to `npm ci` with `RUN npm run lint && npm test && npm run build` and parameterized `ARG VITE_FIREBASE_*`; updated `scripts/package-release.ts` to emit a single immutable `vqc-v6.2.3-complete-source.zip` with embedded `RELEASE_MANIFEST.json` | `Dockerfile`, `cloudbuild.yaml`, `RELEASE_MANIFEST.json`, `npm run package:release` |
| **Gate 5: Functional Correctness & Export Alignment** | `P1-03`..`P1-06`, `P1-10`..`P1-12`, `P2-01`..`P2-02` | Pattern Lab & VulnerabilityEngine referenced removed `SnapMaster` keys; `POST /api/st-snaps` used legacy schema; UI said `"Queued for async worker"` when no async worker exists; `FilmPlayer.tsx` fell back to downloading full video as `Blob`; Excel `DASHBOARD` lacked explicit `AI Evidence-Verified Snaps` / `Coach Manual Overrides` / `Legacy Unverified Snaps` breakdown; `ClaimValidator` only scanned 2 fields; `server/db/store.ts` was dead code | Fixed Pattern Lab & VulnerabilityEngine keys; aligned `POST /api/st-snaps` with `STSnapRecord`; updated UI to state the `250 MiB / 600s` synchronous Cloud Run limit honestly; removed full-video Blob fallback in `FilmPlayer.tsx`; added 4-way audit provenance breakdown to Excel `DASHBOARD`; expanded `ClaimValidator` to all user-visible card fields and verified individual `%`/`ypc`/`lift` claims against `metricLineage`; removed `DEV_LOCAL_STORAGE` wording in `VideoUploadZone.tsx`; deleted `server/db/store.ts` | `29/29` unit tests passing (`tests/milestone1.test.ts` + `tests/vqc-v62-hardening.test.ts`) |
| **Gate 6: Live Cloud Run Deployment & Real Browser E2E Certification** | `Section 12` | Deployed container had to be built from the exact type-checked (`0` errors) and unit-tested (`30/30`) source tree and verified end-to-end via `/api/snaps/:id/full-pipeline` | Built & deployed `vqc-app-00008-w8c` (`sha256:8c4ae73bb9de575c432f6fb3f34df9c4ebd06aeb75e1fc370bc5971ed9b5f344`, Cloud Build `a15e6bd0-6e90-4c6e-846e-e819032f9c4e`); executed real Chromium E2E (`scripts/e2e-browser-milestone1.ts`): 6 chunked PUTs (`34.89 MiB`, Pause/Resume=`true`), `0` CORS errors, `0` `?token=` leaks, 3/3 Vertex AI agents (`Film Tagger` → `Tactical Analyst` → `QC Validator`, `12` observations, `COVER 2` `HIGH`, `VALIDATED`), and V4 (`12` sheets) + V5 (`18` sheets) Excel exports | Live Cloud Run `vqc-app-00008-w8c` + `scripts/e2e-browser-milestone1.ts` (`PASS 100%`) |

---

## 14. VQC v7.0.0 — Reliability, Evidence Integrity & 27-Clip Acceptance Certification

| Area | Specification Requirement | Implementation in VQC v7.0.0 | Verification |
|---|---|---|---|
| **Typed AI Execution Contract** | Export `AIExecutionOptions` (`{ modelOverride?: string; analysisRunId?: string }`) accepted by `runFilmTagger`, `runTacticalAnalyst`, `runQCValidator`, and `resolveVertexModel` | Exported `AIExecutionOptions` in `server/ai/geminiClient.ts` and normalized options/string resolution across all 3 Vertex AI agents | `npm run lint` (`0` errors) + `Test 22` in `tests/vqc-v62-hardening.test.ts` |
| **Strict Run-Bound Evidence & Legacy Provenance** | Require active `currentAnalysisRunId` + `evidenceVersion` + Stage 2/Stage 3 lineage IDs for `isEvidenceVerifiedAudited`; mark historical records without run lineage `legacyEvidenceUnverified = true` and `LEGACY_UNVERIFIED` | Added `legacyEvidenceUnverified` on `SnapMaster` & `SnapStageVerification`; updated `evaluateSnapAuditState` and `MigrationService.backfillSnapRecord` | `Test 22` & `Test 23` in `tests/vqc-v62-hardening.test.ts` |
| **Field-Level Confidence Discipline** | Never auto-promote `HIGH -> CONFIRMED` without `COACH_OVERRIDE`; return `'UNKNOWN'` when a mapped tactical dimension lacks `classificationEvidence` | Updated `getFieldConfidence()` in `server/types/football.ts` to return `'UNKNOWN'` when field evidence is absent and cap `BACKFILLED`/`LEGACY_UNVERIFIED` at `'LOW'` | `Test 22` in `tests/vqc-v62-hardening.test.ts` |
| **Game Plan AI-Evidence-Verified Gating** | `GamePlanEngine` must only derive cards from AI Evidence-Verified snaps (excluding `COACH_VALIDATED_MANUAL`, `LEGACY_UNVERIFIED`, and `auditVerified === false`) | Updated `GamePlanEngine.isEligibleAuditedSnap()` in `server/analytics/gamePlanEngine.ts` | `Test 23` in `tests/vqc-v62-hardening.test.ts` |
| **27-Clip Complete Audit & Exact Accounting Partition** | Every clip maps to a snap (`mappedClips = 27`, `unmappedClips = 0`), failed snaps never block subsequent pending snaps in `selectNextBatchTargets`, and `verified + manual + failed + pending === totalSnaps` | Updated `isPendingAuditSnapRecord()`, `computeGameAuditSummary()`, and `selectNextBatchTargets()` so `auditedSnaps + manualOverrideSnaps + failedSnaps + pendingQCSnaps === totalSnaps` with zero disappearing snaps | `Test 23 (VQC v7.0.0)` in `tests/vqc-v62-hardening.test.ts` (`30/30` tests passing) |
| **Single Canonical Release Package** | Produce only `vqc-v7.1.1-complete-source.zip` with embedded `RELEASE_MANIFEST.json` and remove older release zip aliases | Updated `package.json` (`"version": "7.1.1"`), `/api/health` (`"7.1.1"`), and `scripts/package-release.ts` | `npm run package:release` (`vqc-v7.1.1-complete-source.zip`) |

---

## 15. VQC v7.1.1 — Foundational Football Memory Expansion & Dynamic Site Version

| Module / Component | Summary | Verification |
|---|---|---|
| `server/prompts/footballFoundationalReference.ts` | Paraphrased, compact foundational football memory blocks (`VQC_BOOK_FOUNDATION_CORE`, `VQC_BOOK_FORMATION_MEMORY`, `VQC_BOOK_OFFENSE_MEMORY`, `VQC_BOOK_DEFENSE_MEMORY`, `VQC_BOOK_SPECIAL_TEAMS_MEMORY`, `VQC_BOOK_QC_MEMORY`, `VQC_BOOK_SCOUT_MEMORY`) distilled from *Football For Dummies, 7th Edition* (Howie Long with John Czarnecki, 2023) with strict 4-tier evidence precedence | `tests/vqc-v711-book-foundation.test.ts` (`5/5` passing) |
| `server/prompts/formationVerifier.ts` & `server/ai/semanticValidator.ts` | Deterministic receiver census (`3x1`/`1x3` Trips, `Trips Bunch`, `Trips Stack`, `2x2` Doubles, `Empty 3x2`) and backfield geometry (`Pistol` vs `Offset Shotgun`) ensuring `3x1` never collapses into generic `Spread` / `2x2 Spread` | `tests/vqc-v711-book-foundation.test.ts` |
| `filmTagger.ts`, `tacticalAnalyst.ts`, `qcValidator.ts`, `advanceScout.ts` | All 6 VQC agents receive their scoped foundational memory blocks while preserving visual-observations-first and data-first non-fabrication discipline | `tests/vqc-v711-book-foundation.test.ts` (`35/35` total tests passing) |
| `index.html`, `Navigation.tsx`, `LoginView.tsx`, `Dashboard.tsx`, `App.tsx` | Unified `APP_VERSION = '7.2.0'` displayed in the browser site title (`VQC v7.2.0 — Virtual Quality Control & Advance Scout`), Sidebar (`VQC v7.2.0`), Login Screen (`VQC v7.2.0 — Command Center`), Dashboard header (`VQC v7.2.0 Command Center`), and `/api/health` | Verified on live Cloud Run revision `vqc-app-00010-nlz` |

---

## 16. VQC v7.2.0 — External Football Curriculum & Multisource Benchmark Memory

| Hard Gate / Module | Implementation Summary | Verification |
|---|---|---|
| `server/prompts/externalFootballCurriculum.ts` | Registers all 6 external sources (`NFL_BIG_DATA_BOWL_2025`, `FOOTBALL_PLAYER_TRACKING_DATASET`, `MUVY`, `VIDEONET`, `SPORTR`, `SPORTS_1M`) with reliability tier, licensing policy, `rawMediaBundled: false`, 5-tier global precedence (`VQC_EXTERNAL_CURRICULUM_PRECEDENCE`), and Big Data Bowl 2025 field-to-VQC mapper (`mapBigDataBowlPlayToVqcCurriculumPrior`) | `tests/vqc-v720-external-curriculum.test.ts` (Hard Gates 5–8) |
| `server/prompts/formationVerifier.ts` & `server/ai/semanticValidator.ts` | Enforces 8-scenario non-regression rules: `3x1=Trips`, `2x2=Doubles`, `Empty 3x2`, `Bunch`, `Stack`, `motion-changing-distribution` (with motion double-count deduplication), `occlusion/crop` confidence gating, and `ENDZONE` film protection | `tests/vqc-v720-external-curriculum.test.ts` (Hard Gates 9–10, `39/39` total tests passing) |
| `scripts/build-external-curriculum.ts` (`npm run curriculum:build`) | Local external-curriculum inventory and provenance manifest builder (`rawThirdPartyMediaBundled: false`, `userAnalyzedVqcFilmExcluded: true`) without downloading or redistributing third-party media | `npm run curriculum:build` + `tests/vqc-v720-external-curriculum.test.ts` |
| `docs/VQC_V7_2_0_EXTERNAL_CURRICULUM.md` & `docs/VQC_V7_2_0_SOURCE_ACQUISITION_AND_RIGHTS.md` | Full source curriculum, cross-source fusion architecture, and licensing/rights documentation | Included in `vqc-v7.2.0-complete-source.zip` |
