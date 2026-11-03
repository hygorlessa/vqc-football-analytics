# Server API Routes

## Overview
Express API router implementing RESTful endpoints for games, clips, snaps, media streaming, AI pipeline orchestration, analytics, and exports.

## Interface
- `[api.ts:router]`: Express router mounting endpoints for `/games`, `/clips`, `/snaps`, `/tendencies`, `/vulnerabilities`, `/game-plan`, `/copilot`, `/exports`.
- `[api.ts:acquireExpensiveRouteSlot]`: Per-UID concurrency and rate limiter for media and AI execution routes.

## Invariants
- `[api.ts:acquireExpensiveRouteSlot]`: Limits expensive AI and media routes to max 4 concurrent requests and 90 requests per 5-minute window per UID.
- `[api.ts:requireAuth]`: All mutation and retrieval endpoints require authenticated user context and isolate tenant resources.

## Side Effects
- Express request handling and response streaming.
- Invokes Firestore repository, Google Cloud Storage, Vertex AI, and local ffmpeg processing services.

## Verification
- Run: `npm test`

