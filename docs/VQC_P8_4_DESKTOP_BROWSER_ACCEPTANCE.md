# VQC P8.4 — Desktop Chromium interaction gate (synthetic only)

**Scope:** verification of the real `FilmRoom`/`FilmPlayer` React modules on a desktop computer.
**Parent:** P8.3 draft PR #52, SHA `b8d2d0e8fa41edb2df5ccc44d747084758f0fb3d`.
**Status:** DEVELOPMENT test gate, not production/Android certification.

## Rationale

The P8.3 suite verifies pure zoom geometry and code structure, while the P8 browser
smoke only visits a separate standalone synthetic preview. Neither exercises real
mouse/pointer gestures and window-mode transitions in the mounted React Film Room.
P8.4 adds this narrow, offline acceptance gate without changing football logic.

## Implementation

- `tools/p8-desktop-test/`: test-only Vite HTML mounting the **real**
  `src/pages/FilmRoom.tsx` and `src/components/FilmPlayer.tsx` with a canonical
  `createUnanalyzedSnap` synthetic record and in-memory API fakes.
- `tests/vqc-p84-desktop-filmroom-browser.test.ts`: opt-in desktop Playwright/Chromium
  test. FFmpeg generates a **solid-black color-only local MP4**, injected as data
  URL. No real player, coach, scouting record, frame, GOLD or HOLDOUT is used.
- The test asserts actual browser decoding (not only metadata), wheel zoom,
  pointer drag, UI zoom reset and double-click reset; desktop Normal/Teatro/Foco
  widths and state; same mounted video element; paused playback time and rate;
  no HTTP `/api/` traffic, with mutations rejected by the fixture.
- CI executes the new gate after the previously existing mobile synthetic
  preview Chromium smoke and before builds.

## Explicit limitations

This does **not** impersonate an authenticated Firebase user and cannot establish
real GCS streaming, signed-media refresh, Firestore permissions or real-footage
replay correctness. The simulated API keeps the test safe and hermetic. It does
not measure tactical AI, athletes, camera quality, tracking, or scouting labels.
Android device acceptance from P8.3 remains **PENDING** and is not necessary to
exercise this desktop-only gate.

## Local opt-in

With dependencies, pinned FFmpeg and Playwright Chromium already installed:

```powershell
$env:VQC_RUN_DESKTOP_BROWSER_TESTS='1'
npx tsx --test tests/vqc-p84-desktop-filmroom-browser.test.ts
Remove-Item Env:\VQC_RUN_DESKTOP_BROWSER_TESTS
```

Normal `npm test` skips the browser execution; GitHub branch CI runs it
explicitly. Report only the actual result from the exact branch HEAD.
No backend schema, cloud deployments, billing, production main, GOLD/HOLDOUT,
or real data artifacts were changed.
