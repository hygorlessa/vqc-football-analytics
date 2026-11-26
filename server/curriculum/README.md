# Football Curriculum & Evidence Retrieval

## Overview
Football knowledge retrieval, advance scout reporting, and special teams brief generation based strictly on verified VQC evidence.

## Interface
- `[evidenceAgents.ts:buildAdvanceScoutBrief]`: Compiles down/distance/formation tendency bins from validated VQC snaps.
- `[evidenceAgents.ts:buildSpecialTeamsBrief]`: Aggregates kick hang-time and operation speed metrics across ST unit types.
- `[knowledgeRetrieval.ts:runtimeCurriculumContext]`: Supplies external football curriculum context to specialist reasoning agents.

## Invariants
- `[evidenceAgents.ts:usable]`: Snaps must have `useInAnalytics !== 'NO'`, `analyticsWeight > 0`, `qcStatus === 'VALIDATED'` or `'RECLASSIFIED'`, and `auditVerified === true`.
- `[evidenceAgents.ts:usableForShellTraining]`: Shell-targeted training batches must additionally exclude snaps whose current-run reconciliation sets `excludeFromDefinitiveMetrics`; generic scout summaries remain independent of shell disagreement.
- `[evidenceAgents.ts:buildAdvanceScoutBrief]`: External curriculum knowledge is never counted towards snap sample frequencies; minimum 5 snaps required for repeatable tendencies.

## Side Effects
- None

## Verification
- Run: `npm test`

