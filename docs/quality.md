# VQC Football Intelligence — Quality Gates & Verification

## Automated Quality Commands

- **Typecheck & Linter**: `npm run lint` (`tsc --noEmit`)
  - Ensures 100% strict TypeScript typing across all frontend and backend modules with 0 type errors.
- **Automated Test Suite**: `npm test` (`tsx --test tests/*.test.ts`)
  - Runs all 5 comprehensive test suites (46 unit, integration, and mathematical correctness tests).
- **Milestone Smoke Check**: `npm run smoke:milestone1`
- **Full Foundation Verification**:
  ```bash
  npm run lint && npm test
  ```

## Baseline Architectural Invariants

1. **Zero-Fabrication Guard**:
   - Every snap created begins unanalyzed with 15 dimension fields initialized strictly to `UNKNOWN` or `null`.
2. **Boundary Clamping & Frame Deduplication**:
   - All extracted video frames are mathematically clamped to `[clipStartSeconds, clipEndSeconds]`. Boundary collisions are deduplicated with lineage markers.
3. **Deterministic Tendency Weighting**:
   - `CONFIRMED` / `HIGH` confidence = `1.0` weight.
   - `MEDIUM` / `LIMITED` exploratory evidence = `0.5` weight.
   - `LOW` / `UNKNOWN` = `0.0` (excluded from denominators).
4. **Claim Validation**:
   - `ClaimValidator` strictly scans Game Plan and Vulnerability output to prevent AI-invented statistical claims.
5. **No URL Token Leakage**:
   - Query parameter authentication is forbidden; only `Authorization: Bearer` headers or V4 Signed URLs are valid.
