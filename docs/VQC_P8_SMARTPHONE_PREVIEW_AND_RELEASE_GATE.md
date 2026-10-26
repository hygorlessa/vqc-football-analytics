# VQC P8 — Smartphone Preview / RESPONSIVE REVIEW

**Type:** reviewable, experimental user-experience branch stacked on the
development PRs. **Not a production release or verified live staging
service.** Do not merge this branch en masse into production while
issue #11 and the earlier stacked PRs are still open.

## Real app changes (React)

- Mobile navigation now provides a visible header, four touch-friendly
  quick tabs and a scrollable all-sections drawer. Desktop keeps a
  permanently visible full sidebar. Touch controls are at least 44 CSS
  pixels; menu exposes accessible names and current tab.
- Dashboard summary cards switch from four desktop columns to a
  single/two-column layout; game listings and coach scout grids reflow.
- Film Room stacks its snap/video pane before the analysis pane on
  narrow screens; wide monitors retain the existing 52/48 split.
  Internal tab rows scroll horizontally rather than widening the phone.
- Login supports dynamic viewport height and safe-area scrolling.
- Main app respects phone viewport/safe-area and reserves space for
  bottom navigation. User text selection is not globally disabled.
- Original API authentication and backend rules remain unchanged.

## Independent, completely offline smartphone tour

`preview/mobile/index.html` is a single static file that contains
HTML/CSS/JS only. It has **no network calls, no credentials, no
Firebase, no backend and no private film**. All four schematic snaps
and all numerical metrics are explicitly **FICTIONAL**.

A coach can touch the Home/Games/Film/Scout/More tabs; open the section
drawer; change snap examples; see provisional formation fields; and
toggle QC status locally without Firestore persistence.

The workflow packages only this static HTML file into a private
GitHub Actions artifact, named `vqc-mobile-offline-preview-<SHA>`,
retained for 14 days. A logged-in repository collaborator can
download it, extract the ZIP, and open `index.html` in a mobile
browser, where device policy allows local HTML. It does not require
installing VQC or the GitHub desktop software.

**A downloadable HTML demonstration is not an internet-hosted
staging application.** Never share a made-up Pages/Cloud Run URL.
Do not publish the source repository or disable its authentication
to make the preview publicly accessible.

## Test scope

Full GitHub Branch Verification runs the standard TypeScript checks,
Node tests, build and Chromium tests. An extra browser test visits
the static offline preview using 360, 390, 768 and 1280-pixel
viewports, confirms no horizontal overflow and exercises navigation,
menu closing and snap switching. This browser smoke checks the
**synthetic preview**, not every authenticated real page.

## Requirements before full live smartphone testing

1. Independent, restricted staging Cloud Run account with verified
   read permissions, authenticated Firebase staging Web identity and
   approved test coach.
2. Real Cloud Run staging build and deployment only with explicit
   cost approval and an independently authorized cloud operator.
3. Protected data scopes and paid Vertex admission must remain
   disabled during the first UI-only smoke.
4. Test mobile Firebase login + session persistence + upload
   flow against synthetic/approved DEVELOPMENT-only clips.
5. Independently verify down/distance editing, camera-angle upload
   hints, Advance Scout preview and navigation using real devices.
6. Confirm service URL and TLS accessibility; then share the
   **actual** link, not an inferred `.run.app` endpoint.

The existing `cloudbuild.yaml` is a paid deploy pipeline and
requires explicit target controls. It has NOT been invoked.
This PR does not modify IAM, environment secrets, Firestore,
GCS, Vertex, GOLD/HOLDOUT, datasets or financial balances.
