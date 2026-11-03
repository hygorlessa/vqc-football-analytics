# Football Domain Types & Models

## Overview
Authoritative TypeScript type definitions, domain interfaces, and helper factory functions for the VQC football intelligence platform.

## Interface
- `[football.ts:SnapMaster]`: Comprehensive data model for audited football snaps.
- `[football.ts:ClipRecord, GameRecord, RawObservation, TacticalAnalysis, QCReview, STSnapRecord, RevisionLogEntry, PlayerProfile]`
- `[football.ts:FormationGeometry, FormationVerificationRecord, ReceiverDistribution]`
- `[football.ts:ClassificationEvidenceMap, ConfidenceLevel, CONFIDENCE_VALUES]`
- `[football.ts:createUnanalyzedSnap, buildClassificationEvidenceMap, getFieldConfidence, mapSnapFieldToDimensionKey]`

## Invariants
- `[football.ts:createUnanalyzedSnap]`: Unanalyzed snaps strictly initialize with `UNKNOWN` football values and `null` box count.
- `[football.ts:CONFIDENCE_VALUES]`: Ordinal confidence hierarchy: `CONFIRMED = 5`, `HIGH = 4`, `MEDIUM = 3`, `LOW = 1`, `UNKNOWN = 0`.

## Side Effects
- None

## Verification
- Run: `npm test`

