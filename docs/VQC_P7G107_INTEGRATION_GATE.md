# VQC P7-G10.7 — Audit of ordered integration: PR #1 → #5

**Outcome:** technical ancestry/CI integrity PASS; *staging activation and production integration NOT approved*.
**Reviewed cumulative head:** `b80204e43c727d2858c44f83220c39fcedb8efe0`.
**Audit branch:** `feature/p7g107-integration-safety-gate`, stacked on #5, deliberately DRAFT.

## Immutable Git ancestry

The exact PR chain is linear and non-divergent relative to each immediate base:
- #1: `main` → `feature/vqc-7.3-multimodal-tactical-intelligence` (151 commits, 0 behind).
- #2: #1 → `feature/p7g10-formation-ontology-v01` (+31, 0 behind).
- #3: #2 → `feature/p7g105-fieldwise-formation-benchmark` (+4, 0 behind).
- #4: #3 → `feature/p7g106-coach-ui-e2e-emulator` (+9, 0 behind).
- #5: #4 → `feature/p7g106-audit-fix-provenance` (+15, 0 behind).

The last head was 210 commits ahead / 0 behind `main`. All five remain DRAFT and unmerged. Avoid merging child PRs out of order; do not conflate GitHub `mergeable=true` with release approval.

## Exact-SHA hosted CI verification

PR heads #1–#5 have successful GitHub-hosted `VQC Branch Verification` workflows. The full, additive #5 head passed:
- [#40250912611](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40250912611): lint, npm audit, FFmpeg/FFprobe, Node 439 total / 427 PASS / 0 FAIL / 12 SKIP, Python 70 PASS, Chromium 22 PASS, application and staging builds plus S1 browser smoke.
- [#40250912474](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40250912474): real localhost browser → Firebase Auth Emulator → Express API → Firestore Emulator E2E PASS.
- [#40250912523](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40250912523) and [#40250912565](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40250912565): S1/S2 PASS.

All checks are synthetic or offline and provide **no evidence of football film recognition accuracy**. The Windows self-hosted FFmpeg job is an unrelated historical failure, not a prerequisite for the hosted CI suite.

## Integration protections and amendments in this audit branch

1. The detailed DEVELOPMENT coach editor was mounted unconditionally in the existing coach form. It now requires **both** `VITE_VQC_ENVIRONMENT=staging` and `VITE_P7G104_ENABLE_EDITOR=true` to render. Neither flag is enabled by Cloud Build; enabling UI is independent of server writer authorization.
2. The existing legacy coach reference form lets the user *declare* HOLDOUT. That is metadata, **not a trusted blind holdout certification**; added a visible disclaimer while keeping legacy references and analytics unchanged.
3. Test real Firestore security rules with both authorized snap owner and unrelated user attempting direct read/write of `formationDatasetAttestations`. Both must be rejected.
4. Add static regression guards that the staging and production build cannot inadvertently opt into the experimental UI/writer and the cross-branch dataset/lineage contracts stay intact.

## Release blockers and decisions outside this audit

- **Independent dataset admission:** there is no real trusted provisioning service for `formationDatasetAttestations`. Missing record means writes remain fail-closed. Do not backfill automatically, or treat a user-selected legacy `HOLDOUT` label as a trusted partition.
- **Real film accuracy:** independent annotated DEVELOPMENT clips and same-run original AI outputs are needed before claiming tactical accuracy; do not read or alter frozen GOLD/HOLDOUT materials as part of CI.
- **Benchmark counting:** the pure `summarizeFormationAxes()` aggregator counts each supplied comparison, and presently has no snap/reviewer de-duplication. Upstream benchmarking must enforce one pre-registered unique observation per identity/version/frame to avoid inflated counts.
- **Production release review:** #1 alone contains 151 commits. Review its breaking changes, migrations, runtime environment, ownership, cost and rollback independently. Do not rely on the first 300 files of GitHub compare output as exhaustive release review.
- **Branch enforcement:** an attempt to retrieve branch-protection information returned HTTP 403 from this GitHub App. Repository rulesets returned a plan-related 403; do not assume required checks are enforced by GitHub. Follow a documented manual exact-SHA release signoff unless enforceable branch rules are independently confirmed.
- **UI smoke on production-shaped build:** normal E2E mounts the development editor directly, so the new parent-level default-off gate is tested statically; a future production-shaped browser smoke should confirm absence before release.

No merge, deploy, live Firestore, paid inference, source media or historical GOLD/HOLDOUT mutation is part of this audit.
