# VQC P8.1 — Film Room + QC Queue mobile layout and landscape scroll repair

**Source:** Android Chrome screenshots at the development server `192.168.15.9:3000`, showing left-clipped Snap metadata, two small QC panels side by side, film controls outside the phone width, and the page frozen on landscape while an inner video region scrolled.

## Root cause / remediation

1. **Mobile scroll ownership:** the authenticated app `<main>` remains the only vertical viewport scroller on phones/tablets below Tailwind's `lg` breakpoint. The Film Room and QC Queue main wrappers now use `overflow-visible` and content-driven height on mobile. Only desktop `lg` restores the independent Film/analysis and QC scrollers. This allows portrait and landscape users to scroll the entire page without losing the bottom navigation.
2. **Film Room:** the snap identity/status bar and multi-agent execution controls wrap; the 4-stage artifact strip wraps instead of demanding a large minimum width. Split pane becomes a stacked single column below `lg`; the video fills the available width, tactical tabs alone retain intentional local **horizontal** scrolling, and audit cards move to a single column when narrow. Modal bodies use viewport-limited height with vertical scrolling.
3. **FilmPlayer:** video container explicitly has `w-full min-w-0`, the timeline/actions/speed controls wrap rather than forcing a wide horizontal strip, buttons get larger mobile touch targets, and extracted-frame thumbnails preserve a bounded horizontal scroller. Real media URLs, playback recovery, timing, frame evidence and mutations remain unchanged.
4. **QC Queue:** snap IDs may wrap, metadata and action rows wrap, audit assessment panels become a single column on phones, long text wraps rather than forcing the viewport to pan sideways, and reclassification modal can scroll in landscape. Review handlers, audit weights, statuses and ownership checks are unmodified.
5. **Root:** retains safe-area spacing for the bottom toolbar and makes the common scroll owner explicitly overscroll-contained.

## Tests

`tests/vqc-p8-mobile-landscape-scroll.test.ts` locks the mobile scroll-owner and wrapping contracts and verifies that desktop split panes and existing review/media action handlers remain present. Standard branch TypeScript/Node/build/Chromium CI should pass before recommending any testing on private video. These are **code-level tests**, not proof of every possible Android browser/landscape orientation or a complete signed-in E2E flow.

## Manual Android acceptance checklist

After updating the local branch and restarting `npm run dev`:

- **390 × 844 portrait:** open QC; verify the full Snap ID and QC audit text can be read by **vertical** page scrolling. No sideways page drift; review buttons wrap rather than pushing offscreen.
- **844 × 390 landscape:** rotate while QC is open; swipe vertically beginning on the assessment card to reach the actions and next snap; confirm the bottom navigation is present.
- **Film Room portrait:** video fits phone width; video timestamps, extracted JPEG frames, play/step buttons and speed selection remain reachable. The extracted frames and analysis tabs can scroll horizontally *within their own strips*, but the **page** must scroll vertically.
- **Film Room landscape:** swipe vertically over the video/adjacent content, ensuring access to the timeline, controls, frame list, situational brief, analysis tabs and report. Check that player controls wrap and don't overflow horizontally.
- **Desktop:** at `>=1024px` confirm the classic split video and analysis panels still scroll independently.

**Do not** run Full 4-Agent Audit, reclassification, reset-demo, uploads or paid processing solely as a layout test. These controls remain active against the signed-in workspace and some can change data or consume quota.

**Status:** draft on P8 #48; not merged, deployed or accessed with Google Cloud credentials. No changes to GOLD/HOLDOUT or Firestore schema.
