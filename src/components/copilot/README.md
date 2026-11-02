# Coach Copilot Component

## Overview
Interactive AI coaching copilot drawer and animated retro pixel mascot providing grounded tactical Q&A and verified snap citations.

## Interface
- `[CoachCopilotDrawer.tsx:CoachCopilotDrawer]`: React functional component rendering sliding copilot drawer for opponent scouting Q&A.
- `[CoachCopilotDrawer.tsx:ChatMessage]`: Interface representing user and copilot messages with optional `CopilotResponse` payload.
- `[PixelFootballMascot.tsx:PixelFootballMascot]`: React functional component rendering 24x24 pixel-grid SVG football mascot.
- `[PixelFootballMascot.tsx:MascotMood]`: Type definition for mascot animation states (`'idle' | 'thinking' | 'talking' | 'celebrating'`).

## Invariants
- Mascot mood transitions strictly between idle, thinking during `api.askCopilot`, and celebrating/talking upon response receipt `[CoachCopilotDrawer.tsx:setMascotMood]`.
- Snap citations in copilot breakdown trigger parent snap selection only for existing snaps `[CoachCopilotDrawer.tsx:onSelectSnap]`.

## Side Effects
- Sends POST request to `/api/copilot/ask` with question, opponent, snaps, and tendencies `[CoachCopilotDrawer.tsx:api.askCopilot]`.
- Manipulates DOM scroll position to keep chat view pinned to latest message `[CoachCopilotDrawer.tsx:chatEndRef.current.scrollIntoView]`.

## Verification
- Run: `npm test`

