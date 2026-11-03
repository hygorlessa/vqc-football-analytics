# Server Middleware & Auth

## Overview
Authentication, authorization, HTTP-only media session cookie management, and cryptographic token revocation.

## Interface
- `[authMiddleware.ts:requireAuth]`: Express authentication middleware for Firebase JWT bearer tokens and media session cookies.
- `[authMiddleware.ts:MEDIA_SESSION_COOKIE_NAME, MEDIA_SESSION_TTL_SECONDS]`: Constants for media session cookie lifecycle.
- `[authMiddleware.ts:hasVerifiableMediaSessionCookie]`: Validates presence and signature of media session cookie.
- `[authMiddleware.ts:revokeMediaSessionForUserAsync]`: Monotonically revokes media session tokens for a user.
- `[authMiddleware.ts:getMediaSessionSecurityDiagnostics]`: Inspects active revocation state.

## Invariants
- `[authMiddleware.ts:requireAuth]`: Authentication credentials accepted via `Authorization` header or HTTP-only cookie; never via URL query parameters.
- `[authMiddleware.ts:MediaRevocationState]`: Monotonic revocation cutoff per user: any token with `iat <= revokedUsers[uid]` is rejected.

## Side Effects
- `[authMiddleware.ts:getAuth().verifyIdToken]`: Network verification with Firebase Admin Auth service.
- `[authMiddleware.ts:Firestore]`: Reads and writes token revocation state in `media_session_revocations` collection.
- `[authMiddleware.ts:requireAuth]`: Rejects unauthorized requests with HTTP 401/403.

## Verification
- Run: `npm test`

