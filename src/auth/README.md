# Client Authentication & Session Management

## Overview
Firebase Authentication client and session management context providing email/password and Google sign-in with media cache cleanup on logout.

## Interface
- `[AuthContext.tsx:AuthProvider]`: React context provider wrapping user session, auth state listeners, and login/logout handlers.
- `[AuthContext.tsx:useAuth]`: Hook exposing `user`, `loading`, `isConfigured`, `missingVars`, `signInWithEmail`, `signUpWithEmail`, `signInWithGoogle`, `signOut`.
- `[AuthContext.tsx:executeSignOutWithMediaCleanup]`: Orchestrates remote session revocation, local blob revocation, and Firebase sign-out.
- `[AuthContext.tsx:SignOutExecutionResult]`: Return signature detailing sign-out, revocation, and persistence statuses.
- `[firebaseClient.ts:initFirebaseAuth]`: Lazy initializer returning Firebase Auth instance or null if configuration is incomplete.
- `[firebaseClient.ts:getCurrentIdToken]`: Retrieves current user ID token with optional force-refresh flag.
- `[firebaseClient.ts:getMissingFirebaseVars]`: Returns array of missing Firebase environment variable keys.

## Invariants
- Guaranteed cleanup: local media cache and Firebase sign-out always execute in `finally`, even if backend logout fails `[AuthContext.tsx:executeSignOutWithMediaCleanup]`.
- Tokens are transmitted exclusively through `Authorization: Bearer` headers; query parameter token exposure is forbidden `[firebaseClient.ts:getCurrentIdToken]`.

## Side Effects
- Initializes Firebase Web App SDK with Google Identity endpoints `[firebaseClient.ts:initializeApp]`.
- Queries `/api/public/firebase-config` if local environment variables are absent `[firebaseClient.ts:fetch]`.
- Calls `/api/auth/logout` to terminate server-side media streaming session cookies `[AuthContext.tsx:api.logoutMediaSession]`.
- Revokes object URLs via `URL.revokeObjectURL` `[AuthContext.tsx:clearMediaBlobCache]`.

## Verification
- Run: `npm test`

