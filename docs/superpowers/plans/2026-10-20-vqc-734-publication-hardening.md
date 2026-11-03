# VQC 7.3.4 Publication Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prepare the VQC 7.3.3 fixes and the offline experimental VQC 7.3.4 tracking infrastructure for separate, reviewable publication without publishing private evidence or changing tracking algorithms.

**Architecture:** Keep the 7.3.3 annotation fix isolated from the 7.3.4 contracts, tools and tests. Make supervisor policy selection explicit, fail closed when private artifacts target the repository, run a paired V1/V2 decision replay from frozen local predictions, and document 7.3.4 as quarantined offline infrastructure.

**Tech Stack:** Python 3.11, TypeScript/Node 22, Zod, Node test runner, GitHub Actions, local Chromium/Edge browser tests.

**Spec:** `AGENTS.md`, `docs/VQC_COLLABORATION.md`, and the user-approved seven-step publication strategy in the 2026-10-20 session.

## Global Constraints

- Do not change tracking, detection, association or tactical-classification algorithms.
- Do not access HOLDOUT, Vertex, paid cloud services, deploy, upload media, train or download weights.
- Do not add media, GOLD, local reports, ledgers, private hashes or absolute operator paths to Git.
- Preserve all pre-existing local changes and `scripts/track-player-interactive.py`; never stage that file.
- Do not modify release manifests or claim sports validation.
- Do not commit or push without a new explicit authorization after staged-diff review.

## Review Focus

- Direct Python calls, builders and CLIs must not silently select different supervisor policies.
- Intake, draft, final annotation, ledger and report paths inside the repository must fail before writing.
- Documentation and fixtures must contain only synthetic placeholders, not operational paths or hashes.
- Browser gates must run serially and must not be silently skipped in CI.
- V1/V2 comparisons must use the same frozen predictions and remain descriptive DEVELOPMENT evidence.

---

### Task 1: Publication partitions and privacy boundary

**Files:**
- Modify: `scripts/multiclip_tracking_dataset.py`
- Modify: `scripts/annotate-tracking-clip-anchor-offline.py`
- Modify: applicable offline annotators/evaluators that accept private output paths
- Test: `tests/test_offline_multiclip_tracking_dataset.py`
- Test: applicable existing offline tests

**Interfaces:**
- Consumes: canonical local paths and `REPOSITORY_ROOT`.
- Produces: one reusable fail-closed output-boundary check used before any write.

- [x] Add failing tests proving private outputs inside the repository are rejected and inputs remain unchanged.
- [x] Run the focused tests and confirm the expected failures.
- [x] Add the minimum shared path guard and apply it at write entry points.
- [x] Run focused tests and the complete Python offline suite.

### Task 2: Explicit supervisor policy and paired replay

**Files:**
- Modify: `scripts/supervise-multiathlete-tracking-offline.py`
- Modify: `scripts/diagnose-multiclip-supervisor-risk-offline.py`
- Modify: `tests/test_offline_multiathlete_supervisor.py`
- Modify: `tests/test_offline_supervisor_risk_diagnostic.py`
- Create outside Git: paired V1/V2 DEVELOPMENT replay reports.

**Interfaces:**
- Consumes: explicit `CONFIG_VERSION` or `RISK_CONFIG_VERSION` and frozen MIL/Flow predictions.
- Produces: supervisor artifacts whose recorded configuration always matches the caller-selected policy.

- [x] Add failing tests for omitted policy selection at Python and CLI boundaries.
- [x] Run focused tests and confirm omission currently selects a default.
- [x] Require an explicit policy at every callable/CLI boundary while retaining explicit historical V1 replay.
- [x] Run focused tests and the complete Python offline suite.
- [x] Replay both policies on identical frozen D02-D06 inputs and save descriptive reports outside Git.

### Task 3: CI browser gate

**Files:**
- Modify: `.github/workflows/vqc-verify.yml`

**Interfaces:**
- Consumes: the existing opt-in real-browser tests and an installed Chromium executable.
- Produces: a serial CI job that sets `VQC_RUN_LOCAL_BROWSER_TESTS=1` and fails on browser regressions.

- [x] Validate the existing browser command locally with serial concurrency.
- [x] Add a Linux Chromium setup and serial browser-test step without changing workflow triggers.
- [x] Validate workflow structure and rerun the browser command locally.

### Task 4: Sanitized and current documentation

**Files:**
- Modify: `docs/VQC_7_3_4_TRAJECTORY_GOLD_SPEC.md`
- Modify: `docs/VQC_7_3_4_TRACKING_BENCHMARK.md`
- Modify: `docs/VQC_7_3_4_MULTIATHLETE_SUPERVISOR.md`
- Modify: `docs/VQC_7_3_4_MULTICLIP_DATASET.md`
- Modify: `docs/VQC_STATUS.md`
- Modify: `docs/VQC_ARCHITECTURE.md`
- Modify: `README.md`

**Interfaces:**
- Consumes: implemented code and verified test evidence.
- Produces: public documentation with synthetic examples and explicit experimental/quarantined status.

- [x] Replace operational paths, clip names and real hashes with synthetic placeholders.
- [x] Document explicit V1/V2 selection, paired-comparison limits and the version-manifest mismatch.
- [x] Update the architecture/status/index without claiming sports accuracy or production release.
- [x] Run a repository privacy scan and `git diff --check`.

### Task 5: Verification and staged review

**Files:**
- Review only: the entire working tree and Git index.

**Interfaces:**
- Consumes: Tasks 1-4.
- Produces: two exact publication sets: 7.3.3 fix and 7.3.4 experimental infrastructure.

- [x] Run `npm ci`, `npm run lint`, `npm test`, Python offline tests, serial browser tests and `npm run build`.
- [x] Run `git diff --check`, scan staged candidates for media/private artifacts and inspect every path.
- [x] Stage only the first publication set for review; leave `track-player-interactive.py` and local artifacts unstaged.
- [x] Stop before commit, push, PR, release or deploy and report the exact staged/unstaged state.
