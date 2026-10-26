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
