# Frontend Subsystem Blueprint

## Overview
Root of the frontend React 19 application containing main bootstrapping, global stylesheet, authentication context shell, and top-level tab layout.

## Subdirectories & Boundaries
- [api](./api/README.md): Strongly-typed REST client for VQC backend endpoints.
- [auth](./auth/README.md): Firebase authentication and session lifecycle management.
- [components](./components/README.md): Specialized UI components for film room, field diagrams, and upload widgets.
- [i18n](./i18n/README.md): Internationalization context and pt-BR/en-US translation dictionaries.
- [pages](./pages/README.md): Application route views for scouting, film review, and QC queue.
- [services](./services/README.md): Resumable Google Cloud Storage upload and video streaming service.
- [utils](./utils/README.md): Pure helpers for video recovery, timeline translation, and payload building.

## Local Interface & Invariants
- `[main.tsx:createRoot]`: Application entry point mounting React root into `#root` DOM element.
- `[App.tsx:App]`: Root React component wrapping providers (`LocaleProvider`, `AuthProvider`) and rendering `AuthenticatedWorkspace`.
- Invariant: the product name shown to users, including the document title, is just "VQC"; the version is never shown in the UI (it stays in `/health`).
- Invariant: Unauthenticated sessions unconditionally render `LoginView` without leaking coaching data `[App.tsx:AuthenticatedWorkspace]`.

## Global Side Effects
- Mutates host DOM by rendering React element hierarchy into `document.getElementById('root')` `[main.tsx:createRoot]`.
- Sets browser window document title `[App.tsx:document.title]`.

## Verification
- Run: `npm test`

