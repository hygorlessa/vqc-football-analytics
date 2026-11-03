# Football Formation Rules & Geometry

## Overview
Football formation geometry rules, at-snap receiver distribution validation, and read-only scout presentation provenance.

## Interface
- `[formationRules.ts:assessFormationGeometry]`: Validates 5 non-QB eligible receivers across left, right, and backfield.
- `[formationRules.ts:reconcileFormationClassification]`: Reconciles observed receiver geometry with named formation family.
- `[formationRules.ts:decideFormationVerification]`: Compares Film Tagger and Formation Verifier geometries.
- `[formationRules.ts:assessQcFormationRecount]`: Validates QC recount alignment.
- `[scoutPresentationProvenanceP7G1041.ts:projectScoutPresentationP7G1041]`: Read-only scout presentation sidecar converting current-run geometry.

## Invariants
- `[formationRules.ts:assessFormationGeometry]`: The 5 non-QB skill eligibles must be accounted for exactly once across left, right, and backfield.
- `[scoutPresentationProvenanceP7G1041.ts]`: Read-only sidecar invariant: never mutates `SnapMaster` or claims coach-confirmed ground truth.

## Side Effects
- None

## Verification
- Run: `npm test`
