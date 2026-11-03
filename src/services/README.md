# Frontend Upload & Streaming Services

## Overview
Client-side video streaming and chunked direct Google Cloud Storage resumable upload service with session recovery.

## Interface
- `[resumableUploader.ts:DirectResumableUploader]`: Resumable upload coordinator sending chunked HTTP PUT requests directly to GCS.
- `[resumableUploader.ts:DEFAULT_RESUMABLE_CHUNK_BYTES]`: Standard 8 MiB chunk size constant (`32 * 256 KiB`).
- `[resumableUploader.ts:UploadPhase]`: Union of upload lifecycle phases (`'SELECTING' | 'READY' | 'INITIATING' | 'UPLOADING' | 'PAUSED' | 'UPLOAD_COMPLETE' | 'PREPARING_AI' | 'READY_FOR_ANALYSIS' | 'REQUIRES_ASYNC_WORKER' | 'FAILED'`).
- `[resumableUploader.ts:UploadProgressState]`: Progress state descriptor containing byte counts, speed Mbps, ETA, and error metadata.
- `[resumableUploader.ts:ResumableUploaderCallbacks]`: Callback signature interface (`onProgress`, `onSuccess`, `onError`).

## Invariants
- GCS chunk sizes must be exact multiples of 256 KiB (262,144 bytes) except for final chunk `[resumableUploader.ts:DirectResumableUploader.chunkSizeBytes]`.
- Persisted resumable upload session URLs expire after 4 hours `[resumableUploader.ts:loadPersistedSession]`.
- Offset queries reject immediately on network errors or unexpected status codes without silent zero-byte fallbacks `[resumableUploader.ts:queryGcsOffset]`.

## Side Effects
- Sends binary video chunks via HTTP PUT directly to Google Cloud Storage signed upload URLs `[resumableUploader.ts:XMLHttpRequest.send]`.
- Calls `/api/uploads/resumable/initiate` to mint GCS upload sessions `[resumableUploader.ts:api.initiateResumableUpload]`.
- Calls `/api/uploads/resumable/finalize` to trigger ffprobe and 12-frame extraction `[resumableUploader.ts:api.finalizeUpload]`.
- Caches active upload session metadata under `vqc_resumable_${gameId}_...` `[resumableUploader.ts:sessionStorage]`.

## Verification
- Run: `npm test`

