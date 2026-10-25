# VQC Remote Runner — validated status (2026-10-25)

> **2026-10-25 P7-G10.3 media-check remediation — VALIDATION PENDING:** A controlled `verify` workflow now has a version-pinned, SHA-256-checked FFmpeg 9.0.2 ZIP prepared only under RUNNER_TEMP with GITHUB_PATH scoped to the job, followed by cleanup. No machine-wide FFmpeg installation, user-media access, deploy, cloud inference or GOLD/HOLDOUT use. The pinned source to test is `21302006d90eb18d8abeb7d33ba0e7d19bea68f3`. Official distribution SHA-256 confirmed against https://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.0.2-essentials_build.zip.sha256. The verification run [40211503802](https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40211503802) was **queued without a runner assignment** when last checked. Do not claim the five FFmpeg failures resolved until the run finishes with confirmed log evidence. Keep prior failing runs as historical evidence.

**Offline runner recovery:** a safe Windows operator script is committed at `.vqc-remote/recover-vqc-runner.ps1` and documented in `.vqc-remote/README.md`. It is intentionally NOT invoked by GitHub Actions, because an unassigned self-hosted job cannot run code on the PC. Its read-only default requires explicit local confirmation for service start/restart. Verification of FFmpeg remains PENDING.

## Scope
- Runner label: `vqc-windows-local`, repository: `hygorlessa/vqc-football-analytics`.
- Control branch: `ops/vqc-remote-control`. Verified source revision (immutable): `3a29f8146434c2d31596883b0ed6e54ec5a81a02`.
- Never confuse these synthetic/offline build checks with football tactical accuracy or GOLD/HOLDOUT validation.
- No deployments, cloud/Vertex/Gemini calls, or access to the user's personal film assets were authorized or used.

## Evidence (exact source SHA above)
| Operation | Result | Evidence |
| --- | --- | --- |
| Runner health | PASS | https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40202145843 |
| Offline TypeScript lint | PASS | https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40203743772 |
| All npm tests (service lacks FFmpeg executables) | 314 total, 297 PASS, 5 FAIL (ffmpeg ENOENT), 12 SKIP; build skipped due to fail | https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40204184778 |
| No-deploy application build | PASS | https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40204842948 |
| Fixed offline S0/S2 core contract tests | PASS, 15/15, 0 fail | https://github.com/hygorlessa/vqc-football-analytics/actions/runs/40205110466 |

## Known limitations and next safe actions
1. FFmpeg and FFprobe are not in the Windows runner service PATH, so five media-dependent tests could not execute correctly. Do not suppress those failures or report the full suite as green. Installing binaries on the personal PC is a separate security decision.
2. The service account does not find the Git executable. The controlled workflow uses a bounded, authenticated ZIP download at the exact approved SHA instead.
3. The service is not an interactive or general-purpose remote PowerShell terminal; only the explicit tasks listed in `validate-request.cjs` and the workflow are allowed.
4. This GitHub self-hosted runner is on a personal Windows machine, **not an isolated sandbox**. All repository workflow writers must be trusted; a dedicated, locked-down VM is preferable for broader automation.
5. The source under test is the published GitHub commit only; uncommitted Antigravity/local files and private GOLD/HOLDOUT materials are outside this remote workflow.

## Phone usage
In a ChatGPT conversation, ask to run the controlled `health`, `lint`, `core`, `build`, or `verify` task against a reviewed source SHA. The request file on the control branch is updated, which triggers GitHub Actions. Read exact job logs before stating success. For a new source SHA, review the code and explicitly extend the allowlist first.
