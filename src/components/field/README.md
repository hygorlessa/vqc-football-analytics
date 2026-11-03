# Tactical Field 2D Component

## Overview
2D tactical field whiteboard visualization with 8-gap box advantage matrix calculations, run fits, and verified team rosters.

## Interface
- `[TacticalField2D.tsx:TacticalField2D]`: React functional component for 2D field whiteboard, player tracking, and box ratio analysis.
- `[TacticalField2D.tsx:TacticalField2DProps]`: Configuration props for play type, fronts, coverages, personnel, and tracking phases.
- `[tacticalRosters.ts:GEORGIA_TECH_ROSTER]`: Verified roster profiles and identifiable trait records for Georgia Tech.
- `[tacticalRosters.ts:getRosterForTeam]`: Retrieves verified player profile array for a requested opponent team name.
- `[tacticalRosters.ts:mapPositionsToRoster]`: Maps standard offensive and defensive position codes (QB, RB, CB1, MIKE, 3T) to specific roster profiles.

## Invariants
- Hat-on-a-hat box ratio is computed as offense blockers minus box defenders (`'LIGHT_BOX'` if >0, `'LOADED_BOX'` if <0, `'NEUTRAL_BOX'` if 0) `[TacticalField2D.tsx:boxRatio]`.
- Player profiles enforce zero-fabrication; unverified traits or unconfirmed snaps must never invent jersey assignments `[tacticalRosters.ts:PlayerProfile]`.

## Side Effects
- Reads and writes custom play designs to `localStorage` scoped per signed-in user and team (`vqc_custom_play_designs.v2:<uid>:<teamId>`, see `playbook/customPlayStore.ts`); without a user and an active team nothing is persisted. The legacy shared key `vqc_custom_play_designs` is never written, only read by the "Importar antigas" flow in Playbook Studio `[TacticalField2D.tsx:designsKey]`.
- Dispatches custom DOM event `vqc:play-design-saved` on play save `[TacticalField2D.tsx:window.dispatchEvent]`.

## Verification
- Run: `npm test`
