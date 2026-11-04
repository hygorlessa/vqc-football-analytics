# Database Persistence & Migrations

## Overview
Firestore persistence repository, database migrations, default engine configuration, and seed data.

## Interface
- `[firestoreRepository.ts:FirestoreRepository]`: Multi-tenant CRUD operations for Games, Clips, Snaps, Observations, Tactical Analyses, QC Reviews, and Revisions.
- `[migrationService.ts:MigrationService]`: Schema migration runner and verification.
- `[ruleLibrarySeed.ts:INITIAL_RULE_LIBRARY]`: Canonical football tactical rules for tendency and vulnerability induction.
- `[engineConfig.ts:DEFAULT_ENGINE_CONFIG]`: Default engine thresholds and model names. The application ships no example data; synthetic fixtures for tests live in `tests/fixtures/demoSeedData.ts`.

## Invariants
- `[firestoreRepository.ts:snapCreationLocks]`: In-memory mutex map guarantees atomic snap creation and prevents race conditions on `snapId`.
- `[firestoreRepository.ts:createUnanalyzedSnap]`: Unanalyzed snaps strictly initialize with `UNKNOWN` football values and `null` box count.
- `[firestoreRepository.ts:assertCanWriteDoc]`: Multi-tenant partition: prevents cross-tenant document overwrites by validating `ownerId`.

## Side Effects
- `[firestoreRepository.ts:Firestore]`: Read, write, update, and batch transaction network operations against Google Cloud Firestore.

## Verification
- Run: `npm test`
