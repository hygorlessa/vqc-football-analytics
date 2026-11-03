# UI Components

## Overview
Specialized UI components for film player controls, coach situation and formation annotation, quality confidence badges, and clip ingestion.

## Interface
- `[FilmPlayer.tsx:FilmPlayer]`: Video player component with frame-by-frame navigation, playback speed controls, and timestamp bookmarking.
- `[FilmPlayer.tsx:describeMediaPlaybackState]`: Helper mapping media status codes to UI badge tones, recovery hints, and action permissions.
- `[Navigation.tsx:Navigation]`: Collapsible sidebar navigation component with tab indicators and pending QC badge counters.
- `[Navigation.tsx:AppTab]`: Union of valid navigation route tab keys.
- `[LoginView.tsx:LoginView]`: Authentication form supporting email/password sign-in, account creation, and Google OAuth.
- `[ConfidenceBadge.tsx:ConfidenceBadge]`: Visual badge rendering confidence indicators (`CONFIRMED`, `HIGH`, `MEDIUM`, `LOW`, `UNKNOWN`).
- `[VideoUploadZone.tsx:VideoUploadZone]`: Drag-and-drop video upload widget with camera angle and jersey color configuration.
- `[CoachSnapSituationEditor.tsx:CoachSnapSituationEditor]`: Down and distance metadata editor preserving AI tactical analysis.
- `[CoachFormationReferencePanel.tsx:CoachFormationReferencePanel]`: Human formation ground-truth reference recorder for benchmark calibration.
- `[SingleFrameBenchmarkPanel.tsx:SingleFrameBenchmarkPanel]`: Single-frame Gemini 3.1 Pro visual benchmark evaluation panel.

## Subdirectories & Boundaries
- [copilot](./copilot/README.md): Interactive AI coaching copilot drawer and animated retro pixel mascot.
- [field](./field/README.md): 2D tactical field whiteboard visualization and 8-gap box advantage matrix.

## Invariants
- Coach reference registration is enabled only when snap segmentation status is `COACH_CONFIRMED` `[CoachFormationReferencePanel.tsx:snap.segmentationStatus]`.
- Updating down and distance metadata never resets or overwrites AI tactical stage results `[CoachSnapSituationEditor.tsx:CoachSnapSituationEditor]`.
- Blind visual test provides only raw image frame without passing coach reference formation to model `[SingleFrameBenchmarkPanel.tsx:SingleFrameBenchmarkPanel]`.

## Side Effects
- Manipulates native HTML5 video playback state, `currentTime`, and `playbackRate` `[FilmPlayer.tsx:HTMLVideoElement]`.
- Persists sidebar collapsed state under `vqc_sidebar_collapsed` `[Navigation.tsx:localStorage]`.
- Initiates GCS upload sessions and posts file chunks `[VideoUploadZone.tsx:DirectResumableUploader]`.

## Verification
- Run: `npm test`

