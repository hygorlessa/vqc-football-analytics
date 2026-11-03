# Backend Media & Core Services

## Overview
Core backend services for direct Google Cloud Storage media operations, ffmpeg video processing, audit verification, and token metering.

## Interface
- `[cloudStorageService.ts:CloudStorageService]`: Resumable upload session generation, V4 signed URLs, byte-range streaming, object deletion.
- `[videoProcessingService.ts:VideoProcessingService]`: `checkAvailability()`, `processSnapMedia()`, `probeVideoMetadata()`, `extractSnapFrames()`.
- `[videoProcessingService.ts:CANONICAL_SNAP_FRAME_OFFSETS]`: 12-frame high-density timestamp specifications around snap moment.
- `[auditVerificationService.ts:AuditVerificationService]`: `verifyGameSnapsAudit()`, `runGameBatchAudit()`.
- `[storageCleanupService.ts:StorageCleanupService]`: Deletion of orphaned clips and extracted frame files.
- `[aiUsageMeter.ts:meteredVertexCall]`: Token usage metering and latency instrumentation.

## Invariants
- `[cloudStorageService.ts:createResumableUploadSession]`: Large video uploads bypass Cloud Run HTTP 32MB payload limit via direct GCS resumable sessions.
- `[videoProcessingService.ts:processSnapMedia]`: Slices exactly 12 JPEG frames corresponding to canonical coaching offsets; fails isolated snap without killing pipeline.

## Side Effects
- `[videoProcessingService.ts:execFileAsync]`: Spawns local ffmpeg and ffprobe OS processes.
- `[cloudStorageService.ts:Storage]`: Network requests to Google Cloud Storage (resumable session URLs, signed URLs, uploads, deletes).
- Reads and writes temporary video sub-clips and frame images in local OS temporary directory.

## Verification
- Run: `npm test`

