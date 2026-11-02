# Domain Schemas & DTO Validation

## Overview
Zod validation schemas and Google GenAI structured output definitions for football domain entities and client mutation DTOs.

## Interface
- `[footballSchemas.ts:FilmTaggerResponseSchema, FilmTaggerVertexResponseSchema]`: Structured schema for Film Tagger responses.
- `[footballSchemas.ts:FormationVerifierResponseSchema, FormationVerifierVertexResponseSchema]`: Schema for Formation Verifier responses.
- `[footballSchemas.ts:TacticalAnalystResponseSchema, TacticalAnalystVertexResponseSchema]`: Schema for Tactical Analyst responses.
- `[footballSchemas.ts:QCValidatorResponseSchema, QCValidatorVertexResponseSchema]`: Schema for QC Validator responses.
- `[footballSchemas.ts:OffensivePersonnelSchema, CoverageCallSchema, SCHEMA_VERSION]`: Football taxonomy enums and version constant.
- `[mutationDtoSchemas.ts:CreateGameCoachInputSchema, CreateSnapCoachInputSchema, UpdateSnapCoachInputSchema]`: Client mutation DTO validators.

## Invariants
- `[footballSchemas.ts:ConfidenceLevelSchema]`: Unknown or unparseable enum values fall back cleanly to `'UNKNOWN'` via `catch('UNKNOWN')`.
- `[footballSchemas.ts:SCHEMA_VERSION]`: Contract schema version pinned to `'7.1.0'`.

## Side Effects
- None

## Verification
- Run: `npm test`

