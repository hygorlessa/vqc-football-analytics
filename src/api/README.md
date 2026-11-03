# Frontend API Client

## Overview
Strongly-typed HTTP client wrapping all VQC REST endpoints with Bearer token authentication and forbidden query parameter guards.

## Interface
- `[client.ts:api]`: API client singleton exporting comprehensive methods for games, clips, snaps, QC reviews, tendencies, vulnerabilities, benchmarks, and costs.
- `[client.ts:getAuthHeaders]`: Constructs Request Headers populated with Firebase `Authorization: Bearer <token>`.
- `[client.ts:buildAuthenticatedMediaUrl]`: Translates media endpoints into authenticated local object URLs via blob fetch.
- `[client.ts:clearMediaBlobCache]`: Revokes all cached object URLs and purges in-memory media blob map.
- `[client.ts:MediaPlaybackStatus]`: Union type (`'PLAYABLE' | 'NEEDS_CONVERSION' | 'STILL_EXTRACTING' | 'ERROR_UNSUPPORTED' | 'NOT_FOUND'`).
- `[client.ts:SnapMediaUrlsResponse]`: Response interface containing primary clip, subclip, and 12 extracted frame URLs.

## Invariants
- Outbound URLs are verified to prevent leaking access tokens, API keys, or private keys in query parameters `[client.ts:FORBIDDEN_CREDENTIAL_QUERY_PATTERN]`.
- Polling loops for video finalization cap at 30 attempts with exponential backoff `[client.ts:api.finalizeUpload]`.

## Side Effects
- Dispatches HTTP GET, POST, PUT, DELETE requests to `/api/*` endpoints `[client.ts:fetch]`.
- Allocates browser blob URLs for video streams and extracted JPEG frames in `mediaBlobUrlCache` `[client.ts:URL.createObjectURL]`.

## Verification
- Run: `npm test`

