# Coach Copilot Component

## Overview
Interactive AI coaching copilot drawer and animated retro pixel mascot providing grounded tactical Q&A and verified snap citations.

## Interface
- `[CoachCopilotDrawer.tsx:CoachCopilotDrawer]`: React functional component rendering sliding copilot drawer for opponent scouting Q&A.
- `[CoachCopilotDrawer.tsx:ChatMessage]`: Interface representing user and copilot messages with optional `CopilotResponse` payload.
- `[PixelFootballMascot.tsx:PixelFootballMascot]`: React functional component rendering 24x24 pixel-grid SVG football mascot.
- `[PixelFootballMascot.tsx:MascotMood]`: Type definition for mascot animation states (`'idle' | 'thinking' | 'talking' | 'celebrating' | 'puzzled'`; `puzzled` is used when the question could not be linked to a supported topic; animations stop under `prefers-reduced-motion`).

## Invariants
- Mascot mood transitions strictly between idle, thinking during `api.askCopilot`, and celebrating/talking upon response receipt `[CoachCopilotDrawer.tsx:setMascotMood]`.
- Snap citations in copilot breakdown trigger parent snap selection only for existing snaps `[CoachCopilotDrawer.tsx:onSelectSnap]`.

## Side Effects
- Sends POST request to `/api/copilot/ask` with question, opponent, snaps, and tendencies `[CoachCopilotDrawer.tsx:api.askCopilot]`.
- When the response carries `cvEvidence` (client-supplied computer-vision candidates, see `docs/VQC_CV_CANDIDATE_CONTRACT.md`) it renders them in an amber block labelled "não confirmados"; they never change the statistics shown `[CoachCopilotDrawer.tsx:cvEvidence]`.
- Manipulates DOM scroll position to keep chat view pinned to latest message `[CoachCopilotDrawer.tsx:chatEndRef.current.scrollIntoView]`.

## Verification
- Run: `npm test`


- `[CoachTip.tsx:CoachTip]` / `[coachTips.ts]`: dismissible contextual hints from Coach Pigskin per page (Games). Pure data, no AI; dismissals live in this browser's localStorage only.

- Question understanding lives in `server/analytics/copilotLanguage.ts` (pure): typo-tolerant topics, short follow-ups that only change the film-room scope, opponent inference, and film-room scope (all games by default, last/first/date/last N, or the film rooms picked in the drawer). The engine reads several film rooms of the same opponent at once and discloses the scope; `compare` questions answer game by game with each sample size.

- `server/analytics/copilotGlossary.ts`: glossary built at load time from the VQC pro coaching curriculum (TERM: definition lines; agent-method lines excluded). Questions like o que e X or explique X answer with the library wording plus how often the term is a label in the opponent's validated snaps. `server/analytics/copilotAnswers.ts`: run/pass, personnel, results and concepts answers, each with its own denominator and a small-sample warning. Mascot moods: `writing` (clipboard) while an answer is prepared; pupils look around when idle.

- `server/analytics/copilotText.ts`: every sentence the Copilot says, in pt-BR, en-US and es-MX (same keys and placeholders, enforced by the compiler and a test). `copilotLanguage.ts` understands English and Spanish wording (topics, down and distance, film-room scope, follow-ups); the interface language travels in the request as locale and also drives the quick questions. Football terms stay as used on the field.
