# VQC P8.2 — Mobile continuity across the scouting workspace

Status: **draft / not deployed**. This patch is stacked on P8.1 (PR #50). It contains presentation-only changes to four existing real, authenticated React modules; it does not create demo replacement screens.

## Observed risk

The first Android screenshots revealed QC and Film Room width overflow and scroll trapping. P8.1 corrected those. A follow-up audit found the **same responsive anti-patterns** in other screens:

- `GamePlanBoard`: always three equal-width columns even at 390 CSS pixels, creating small, nearly illegible scouting cards.
- `TacticalIntelligence`: independently scrolling full-height pane under an already scrolling mobile app frame.
- `BenchmarkCenter`: nested full-height scrolling and a multi-column comparison table requiring room larger than the device.
- `CoachSnapSituationEditor`: optional Down & Distance metadata forced into two small inputs, with sub-44 px controls.

## Changes

- The authenticated app's main element remains the **single vertical scroll owner** below Tailwind `lg` (1024 CSS px); four screens now use content-driven height and only restore their own inner scroll on larger screens.
- `GamePlanBoard` shows one legible scouting-card column below 1024 px; only desktop restores three columns. Long scouting findings wrap.
- `TacticalIntelligence` shows single-column cards, bounded selectors and safe wrapped findings on phones.
- `BenchmarkCenter` keeps its **table** in an explicit `overflow-x-auto` element. This deliberately allows table scrolling sideways without horizontally scrolling the whole page. The table retains enough intrinsic width to remain readable.
- The optional `Down & Distance` editor uses one column on small screens; the inputs use 16px mobile text (avoiding mobile Safari focus zoom) and touch-friendly buttons. Existing optional behavior and AI admission remain unchanged.

## Landscape viewport height and safe area

On phones/tablets in landscape with viewport height 500 CSS px or less,
the shell uses **48px header** and **52px bottom navigation** instead
of 56/64px. The `src/index.css` variables are reused by navigation
height **and** the main element's bottom scroll padding, so content
remains reachable above the bar. This does not shrink the icon buttons
below their intended touch areas. Desktop behavior is unchanged.

## Verification and caveats

`tests/vqc-p8-mobile-secondary-modules.test.ts` provides code-level regression coverage for overflow rules, narrow breakpoints, controls and preserved API behavior. The standard CI must still pass TypeScript, Node tests, build and browser regressions.

The existing Playwright mobile demonstration is **offline and synthetic**; it does not validate authenticated Firestore rendering. Coaches should test these real components against their already available DEVELOPMENT records in Chrome on Android at 390×844 (portrait) and ~844×390 (landscape), then at desktop >=1024px. Verify vertical scrolling and readable controls, and watch for any sideways drift of the entire page.

Do not use Full 4-Agent Audit, paid inference, upload, QC reclassification, or any production mutation just to test CSS. No app secrets, GOLD/HOLDOUT files or financial settings are touched.
