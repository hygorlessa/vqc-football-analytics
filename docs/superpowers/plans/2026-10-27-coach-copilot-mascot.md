# Coach Copilot & Pixel Football Mascot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the conversational "Coach Copilot" tactical assistant inside the Advance Scout dossier, featuring an animated pixel-art American football mascot with coach headset, grounded tendency synthesis, and clickable snap evidence citations.

**Architecture:** 
1. `CopilotEngine` on the backend provides evidence-first tactical question answering against verified opponent snaps, tendencies, and vulnerabilities with zero fabricated stats.
2. A new authenticated API endpoint `POST /api/scout/copilot` handles queries and returns structured answers with supporting snap IDs.
3. An animated CSS/SVG pixel-art mascot (`PixelFootballMascot`) brings a retro cyber-coach identity with idle bobbing, headset mic LED, blinking, and speaking states.
4. A glassmorphic frontend drawer (`CoachCopilotDrawer`) inside Advance Scout enables real-time tactical chat with interactive snap citation chips.

**Tech Stack:** React 19, TypeScript 5.8+, Tailwind CSS v4, Express 4, Lucide Icons.

---

### Task 1: Tactical Copilot Engine (`server/analytics/copilotEngine.ts`)

**Files:**
- Create: `server/analytics/copilotEngine.ts`
- Test: `tests/vqc-copilot-engine.test.ts`

- [ ] Define `CopilotResponse`, `KeyMetric`, and query intent parser.
- [ ] Implement handlers for:
  - General tendencies ("principais tendências", "identidade", "resumo")
  - Down & distance ("3ª descida", "3rd down", "longa", "curta")
  - Coverages & shells ("cobertura", "cover 3", "safeties", "rotação")
  - Pressure & blitz ("pressão", "blitz", "rush")
  - Formations ("trips", "11p", "empty", "bunch")
  - Vulnerabilities & game plan attacks ("vulnerabilidade", "onde atacar", "fraqueza")
- [ ] Enforce Zero-Fabrication Invariant (all cited snap IDs must exist in input snaps).
- [ ] Write unit tests in `tests/vqc-copilot-engine.test.ts` and verify.

---

### Task 2: Backend API Route (`server/routes/api.ts`)

**Files:**
- Modify: `server/routes/api.ts`
- Modify: `src/api/client.ts`

- [ ] Add `POST /api/scout/copilot` endpoint accepting `{ query, opponent, snaps, tendencies, vulnerabilities }`.
- [ ] Expose `api.askCopilot(query, opponent, options)` in `src/api/client.ts`.
- [ ] Validate route with curl/Invoke-RestMethod or automated test.

---

### Task 3: Animated Pixel Art Football Mascot (`src/components/copilot/PixelFootballMascot.tsx`)

**Files:**
- Create: `src/components/copilot/PixelFootballMascot.tsx`

- [ ] Construct authentic pixel-art American football (brown leather grid, white tip stripes, stitched white laces).
- [ ] Add coach headset with earpiece, headband, adjustable mic, and pulsing cyan LED.
- [ ] Implement state-based CSS micro-animations:
  - `idle`: Gentle floating bob + natural blink every 3.5s.
  - `thinking`: Antenna pulse and glowing eye focus.
  - `talking`: Micro mouth movement during response.
  - `celebrating`: Playful bounce when actionable tendencies are found.
- [ ] Ensure crisp rendering with `image-rendering: pixelated` and zero external asset dependencies.

---

### Task 4: Interactive Copilot Drawer UI (`src/components/copilot/CoachCopilotDrawer.tsx`)

**Files:**
- Create: `src/components/copilot/CoachCopilotDrawer.tsx`
- Modify: `src/pages/AdvanceScout.tsx`

- [ ] Build floating launcher button in bottom-right corner with the animated mascot and pulsing prompt badge.
- [ ] Build slide-out glassmorphic chat drawer with:
  - Header with mascot, title ("Coach Pigskin — Tactical Copilot"), and active opponent badge.
  - Quick-prompt suggestion chips for single-click scouting queries.
  - Message history displaying user queries and Copilot tactical briefings.
  - Key Metric highlight badge (`taxa`, `lift`, `amostra`).
  - Interactive Snap ID chips (`GT-S001`, `GT-S002`, etc.) that allow the coach to jump to the snap.
  - Message input with enter key submission and auto-scroll.
- [ ] Embed `CoachCopilotDrawer` into `src/pages/AdvanceScout.tsx`.

---

### Task 5: End-to-End Verification

- [ ] Run `npm run lint` (`tsc --noEmit`) to verify 0 TypeScript errors.
- [ ] Run `npm test` to verify all 46 existing tests + new Copilot tests pass.
- [ ] Verify live dev server at `http://localhost:3000` with the new mascot and chat flow.
