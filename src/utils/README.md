# Frontend Utility Functions

## Overview
Pure frontend utility functions for video playback recovery, snap timeline coordinate translation, game creation payloads, and QC review partitioning.

## Interface
- `[auditPresentation.ts:partitionQCReviews]`: Partitions QC reviews into current run reviews vs historical reviews sorted descending by date.
- `[gameCreationPayload.ts:buildCreateGamePayload]`: Extracts coach-owned game creation inputs, stripping server-managed counters.
- `[gameCreationPayload.ts:GameCreationFormValues]`: Interface for new game form parameters.
- `[mediaPlaybackRecovery.ts:decideVideoStartupRecovery]`: Determines whether video element should proceed, fallback to snap subclip, or show diagnostics.
- `[mediaPlaybackRecovery.ts:VIDEO_STARTUP_TIMEOUT_MS]`: 12-second timeout constant for video startup recovery.
- `[snapMomentPlaybackIsolation.ts:shouldRefreshVideoForSnapChange]`: Determines if changing snaps requires re-mounting video player.
- `[snapMomentPlaybackIsolation.ts:versionedEvidenceFrameUrl]`: Appends `evidenceVersion` query parameter to authenticated local API JPEG frame paths.
- `[snapMomentPlaybackIsolation.ts:timelineToPlayerSeconds]`: Converts game timeline seconds to subclip offset seconds.
- `[snapMomentPlaybackIsolation.ts:playerToTimelineSeconds]`: Converts subclip player seconds to absolute game timeline seconds.

## Invariants
- Server-owned counters (`gamesCount`, `totalSnaps`, `pendingAudits`) are strictly excluded from client submission `[gameCreationPayload.ts:buildCreateGamePayload]`.
- Query parameter cache-busting applies exclusively to `/api/` paths and never mutates GCS signed URLs `[snapMomentPlaybackIsolation.ts:versionedEvidenceFrameUrl]`.
- Subclip player seconds are clamped to non-negative numbers `[snapMomentPlaybackIsolation.ts:timelineToPlayerSeconds]`.

## Side Effects
- None

## Verification
- Run: `npm test`

