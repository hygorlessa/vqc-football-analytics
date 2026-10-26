# VQC P7-G10.8 — Integration Readiness (DRAFT)

**Scope:** preparatory security/statistics/UI work stacked on PR #6. No merge, deploy, cloud inference, staged Firestore write, dataset migration, or access to private GOLD/HOLDOUT.

## 1. Original 151-commit base (#1): focused release audit, not blanket approval

Review was source-only, comparing `main` to `feature/vqc-7.3-multimodal-tactical-intelligence`:

| Area | Observed delta / risk | Required release gate |
|---|---|---|
| Auth and media sessions | `authMiddleware.ts` expands from roughly 2.6 KB to 42 KB; media-token/session revocation, cookies and multiple authenticated flows introduce a broad new boundary | Two-user emulator adversarial tests, session expiry and revocation race testing, external security review, production session revocation procedure |
| Firestore | Repository grows ~48 KB to ~55 KB before ontology additions; new cost and audit collections, transactional owners, and application read paths | Live project read-only schema/index inventory before deployment; migration/backward-compatibility tests; read/write scope review |
| User document rules | `/users/{uid}` client create/update/delete switches from owner-allowed to denied | Verify account bootstrap is fully server-administered; test brand-new user onboarding and existing-user profile updates; no silent downtime |
| Deployment | Cloud Build adds explicit environment identity, paid-deploy and production-deploy approvals; missing substitutions are now fail-closed | Environment-specific deploy dry-run with exact project IDs; rollback to pinned image digest, not moving `latest` |
| Cloud Run perimeter | `--allow-unauthenticated` remains; HTTP authorization depends on API route middleware and public allowlist | Audit all public routes and rate limiting; verify auth at routes handling user/media/cost operations |
| AI costs | `costIntelligence.ts` adds estimated usage, default budget profiles; missing usage and unpriced models are tracked separately | Reconcile against actual Vertex billing before trusting totals; explicitly approve quota/spend ceiling |
| External paid services | Build values still contain model defaults; no paid model execution is needed for this gate | Verify configured deployed model names/prices region availability at release; do not auto-upgrade/enable |

**Key limitation:** these targeted findings are NOT an exhaustive independent review of all 151 commits. The branch includes 429 changed files per the full PR patch response; an eventual release requires coverage of high-risk files and a signed rollback plan. GitHub App branch-protection read returned 403 in the preceding gate; required check enforcement cannot be assumed.

## 2. Dataset admission — offline triage, NO provisioning

`server/football/offlineDevelopmentAdmissionP7G108.ts` screens a proposed packet only and returns either `REJECTED` or `PENDING_TRUSTED_PROVISIONING`. It NEVER constructs an `APPROVED` server attestation, calls Firestore, signs anything, reads film or invokes a model.

Minimum audit packet fields: snap/game/owner, exact version and run, reviewer UID, source media SHA-256, hash of a sealed inventory snapshot, proposed classification, training-exposure decision, two reviewers independent of the coach. HOLDOUT, reserved evaluation, unknown source and duplicated or self-reviewing signoffs are rejected.

Before any trusted registry document is legitimately created, a separately approved operator must independently reconcile the source media digest against a sealed inventory (including HOLDOUT/GOLD exclusions), verify identities and signer authority, register immutable admission and revocation audit records, pin the run/frames, enforce once-only transaction semantics, and test replay/rollback. None of those provisioning rights exist in this PR. Thus `VQC_P7G104_DEVELOPMENT_WRITES` remains OFF and unadmitted real snaps remain nonwritable.

## 3. Benchmark evidence sample uniqueness

`summarizeFormationAxes` now accepts **only** `FormationBenchmarkObservation` envelopes with a complete traceable sample identity. The sample unit is original `ownerId+gameId+snapId`, even if:
- another reviewer submits the same footage,
- annotation ID or SNAP frame changes,
- analysis run or evidence version changes.

Multiple appearances of the same original snap in one aggregate cause an explicit `DUPLICATE_BENCHMARK_SNAP` error; malformed identities are also rejected rather than silently excluded. Aggregates still exclude CONTESTED, UNKNOWN, and NOT_COMPARABLE from scored denominators.

**Residual risk:** copied video under two different snap IDs cannot be detected here without a trusted canonical media identity and recording-session inventory. No accuracy/independence claim beyond snap-ID uniqueness is permitted. Separate longitudinal model comparisons must build separate cohorts; do not pool reprocessed instances as new samples.

## 4. Production-shaped editor smoke without real credentials

A dedicated synthetic UI harness mounts the **parent** coach panel under `VITE_VQC_ENVIRONMENT=production` while the editor opt-in is deliberately set to `true`. Browser assertions verify legacy UI renders but detailed editor does **not** mount. It runs with disabled external navigation and no sign-in, Firestore access or production identity.

This is a UI-condition regression only, NOT a full production Firebase configuration test. Actual production identity checks in `assertVqcWebIsolation` stay enabled and are never bypassed. The existing emulator E2E remains a separate workflow step with `demo-vqc-offline-runner` identity.

## 5. Release decision record

**PR #7 stays draft** until CI on the exact SHA passes. The gates after this PR are:
1. Broad security/operational review of PR #1 and associated rollback;
2. A real sealed inventory and independent human approval process with authorization (separate proposal);
3. No duplicated media across snap IDs, game/recording-session leakage audit, pre-registered DEVELOPMENT evaluation protocol;
4. Paid cost envelope, owner and rollback signoff;
5. Explicit approval for integration; staging writer activation and production deploy require **separate** authorization.

Existing GOLDs and HOLDOUT remain frozen and are never modified or used for prompt tuning.


## 6. Hosted GitHub media prerequisite remediation — PINNED CI ONLY

A GitHub Ubuntu runner repeatedly lacked both `ffmpeg` and `ffprobe`; `sudo apt-get update -qq` timed out after 180 seconds (exit 124) before the regression suite. The deterministic remedy eliminates `apt-get` from the **hosted CI verification workflow**, not from deployment infrastructure:

- `tools/vqc-ci-media/package.json` and its dedicated `package-lock.json` pin exactly `@ffmpeg-installer/linux-x64@4.1.0` and `@ffprobe-installer/linux-x64@5.2.0`, registry tarball URLs and cryptographic SHA-512 SRI.
- `scripts/vqc-verify-ci-media.cjs` rejects unexpected dependency names, version/URL/integrity drift, packages in the application's main dependency tree, incompatible architecture and binaries that cannot run. It invokes no network or video processing.
- Workflow checks the lock **before** fetching and uses `npm ci --prefix tools/vqc-ci-media --ignore-scripts`; npm verifies the pinned SRI. The workflow then verifies the installed binary packages, grants executable permissions without postinstall scripts and exposes them to subsequent real-media tests through a bounded runner-local `GITHUB_PATH`.
- These older, GPL-licensed static binaries are **CI-only for synthetic/offline tests**, not production tools, not part of the Docker build or deployed runtime, and not eligible for redistribution in VQC artifacts. A separate future update may raise toolchain versions with media-compatibility tests.
- Actual deployed `Dockerfile` FFmpeg provisioning still uses a separate apt-controlled image build and is **not** changed or certified by this patch.

**Fail-closed:** if the npm download, SHA-512 check, file check or version command fails, the workflow fails; it cannot skip real-media tests. Full exact-SHA CI reapproval and distinct S1/S2 checks remain release requirements. No deployment, GOLD/HOLDOUT access, media ingestion, paid model invocation or staging writer activation occurred during this change.
