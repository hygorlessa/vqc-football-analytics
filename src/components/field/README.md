# Tactical Field 2D Component

## Overview
2D tactical field whiteboard visualization with 8-gap box advantage matrix calculations and run fits. It ships no athletes: names and jerseys on the field come only from the coach.

## Interface
- `[TacticalField2D.tsx:TacticalField2D]`: React functional component for 2D field whiteboard, player tracking, and box ratio analysis.
- `[TacticalField2D.tsx:TacticalField2DProps]`: Configuration props for play type, fronts, coverages, personnel, and tracking phases.
- `[tacticalRosters.ts:findProfileForCoachJersey]`: Returns the real profile (from the `customRoster` prop) that belongs to the given team and is the only one wearing the jersey the coach typed for a field spot; otherwise undefined. There is no built-in roster and no position-to-athlete mapping.

## Invariants
- Hat-on-a-hat box ratio is computed as offense blockers minus box defenders (`'LIGHT_BOX'` if >0, `'LOADED_BOX'` if <0, `'NEUTRAL_BOX'` if 0) `[TacticalField2D.tsx:boxRatio]`.
- Zero-fabrication of identity: no athlete name, jersey or trait is shipped with the code or inferred from a position; only a coach-typed jersey can attach a real profile `[tacticalRosters.ts:findProfileForCoachJersey]`. No default team name is invented when a snap has none.

## Side Effects
- Reads and writes custom play designs to `localStorage` scoped per signed-in user and team (`vqc_custom_play_designs.v2:<uid>:<teamId>`, see `playbook/customPlayStore.ts`); without a user and an active team nothing is persisted. The legacy shared key `vqc_custom_play_designs` is never written, only read by the "Importar antigas" flow in Playbook Studio `[TacticalField2D.tsx:designsKey]`.
- Dispatches custom DOM event `vqc:play-design-saved` on play save `[TacticalField2D.tsx:window.dispatchEvent]`.

## Verification
- Run: `npm test`
