# VQC Remote Runner — controlled operations (pilot)

Control branch: `ops/vqc-remote-control`. Runner label: `vqc-windows-local`.
This branch is isolated from `main` and the VQC feature branch. Do not merge it without review.

## Remote request contract
Updating **only** `.vqc-remote/request.json` triggers the workflow.
Schema: `{"version":1,"request_id":"alphanumeric-id","task":"health|local-audit|lint|verify|build|core","source_sha":null|"40-hex immutable SHA"}`.

- `health`: read tool versions, no checkout of VQC source, no build or deployment, `source_sha: null`.
- `local-audit`: read only the known consolidation CSV for status totals; check two known clone locations for directory/`.git` markers and `docs/superpowers` presence; search for `graph.html` by filename under two fixed Downloads roots, depth 5 and a 50,000-entry cap. It never prints paths, filenames, hashes, row contents, or file contents. It skips hidden directories, `_centralizado`, `_consolidacao`, `node_modules`, and directories whose names indicate media, video, film, GOLD, HOLDOUT, raw footage, recordings, or drone footage. It does not read VQC source or media. `source_sha: null`.
- `lint`: download and extract the exact reviewed source commit SHA into the runner temporary directory without needing Git, install locked dependencies with lifecycle scripts disabled, execute `npm run lint`.
- `verify`: same approved immutable snapshot and locked install, then `npm run lint`, `npm test`, and `npm run build`; no deploys or paid services. These tests do not validate private footage or tactical accuracy.
- `build`: same reviewed source and locked install, then `npm run build` only, with no deployment.
- `core`: execute a fixed offline subset of S0/S2 environment isolation and contract tests (`vqc-staging-isolation`, `vqc-s2-contract`, and `vqc-s2-readonly`), without FFmpeg or credentials. It is not a substitute for the full test suite.

Permitted source commit hashes are explicitly listed in `.vqc-remote/validate-request.cjs` and require separate code review before addition. No arbitrary user-provided commands; no production environment, Gemini, GCP/GCS operations, Firebase credentials, media, GOLD, HOLDOUT, privileged Windows operations, installations outside the workspace, or writes to the VQC source branch. Never put credentials or private file paths into the request.

For future tasks, review the static workflow and extend its explicit allowlist. The local audit is a fixed read-only exception with aggregate-only logs; it does not add arbitrary path or command input. Keep `shell: cmd` while PowerShell execution policy blocks script files. Logs are visible to repository collaborators through GitHub Actions.

## Security boundary
Self-hosted GitHub runners execute repository workflow code on a personal machine. This pilot is **not a security sandbox**. Only trusted repository collaborators should have workflow write access. Do not run untrusted pull requests on this runner. For broad development workloads, move the runner to a dedicated VM or machine and use a dedicated restricted account; keep credentials, GOLD and HOLDOUT outside the runner's reach. Do not add the runner label to other workflows without a separate safety review.

If the runner is not needed, stop its Windows service or remove the runner from GitHub settings.

## Evidence
Every request is tied to a unique ID and (for `lint`) a full commit SHA; the workflow produces a GitHub Actions run log. The runner's connectivity and correctness of the local environment are distinct from tactical accuracy or validation on private video.

## Recovering an unassigned VQC Windows runner job (operator only)

If a `vqc-windows-local` job stays **queued with no assigned runner**, GitHub cannot execute any remote recovery script on the unavailable PC. Do not change the queued job to arbitrary shell or use another remote-control channel to bypass this boundary.

The reviewed `.vqc-remote/recover-vqc-runner.ps1` is **NOT** wired into CI. It may be executed *manually* in an elevated PowerShell session on the Windows computer:
1. Read-only diagnosis: `powershell -NoProfile -File .vqc-remote/recover-vqc-runner.ps1`
2. If the exact VQC service is **Stopped**, `powershell -NoProfile -File .vqc-remote/recover-vqc-runner.ps1 -RecoverStopped -Confirm`
3. If it reports **Running** but GitHub has an unassigned queued job, first verify **no VQC job is active** in the Actions UI and inspect the service logs, then `powershell -NoProfile -File .vqc-remote/recover-vqc-runner.ps1 -RestartStale -Confirm`

The script must identify **exactly one** runner service by `VQC-WINDOWS-LOCAL`; otherwise it fails without changes. It does not read project artifacts or change the computer's power settings, firewall, Git, environment variables or credentials. Administrative rights are required to start/restart the Windows service. The operator must confirm changes interactively; nothing here authorizes an unattended service restart.

Follow up with GitHub Settings -> Actions -> Runners and the queued workflow log. Do not claim FFmpeg remediated until its pinned SHA job completes with no media-test failures. The GitHub Actions queue does not guarantee this while the service is unreachable.

## Portable FFmpeg for offline verify (2026-10-25)

The fixed `verify` job now temporarily provides `ffmpeg.exe` and `ffprobe.exe` to its own PATH.
It uses a Windows 64-bit **version-pinned** ZIP from the [gyan.dev builds](https://www.gyan.dev/ffmpeg/builds/) linked by [FFmpeg upstream](https://www.ffmpeg.org/download.html):
- Archive: `ffmpeg-9.0.2-essentials_build.zip`
- SHA-256: `60f467265b1e312373dbcd92200c2618a74850f98d3d078e94296bb3fa2047ba`
- Download allowlist: `www.gyan.dev/ffmpeg/builds/packages/` via HTTPS
- Limit: 140 MiB, fixed ZIP root and relative paths validated before extraction
- Destination: a single known subdirectory of `RUNNER_TEMP`, removed after the job
- Environment: `GITHUB_PATH` for subsequent steps in the **same job only**
- Scripts: `.vqc-remote/prepare-ffmpeg.cjs` and `.vqc-remote/cleanup-ffmpeg.cjs`

This is **not** a permanent install or a change to system PATH, Windows configuration, or the user's personal FFmpeg installation. It does execute pinned third-party binaries in the self-hosted service account; pinning and checksums reduce accidental version drift but do not provide sandbox isolation. No untrusted PR or arbitrary binary URL is permitted. Fail closed if checksum, path, location, version or tool health disagrees.

The previous five `ffmpeg ENOENT` failures are kept as historical evidence. Only an **exact-source-SHA remote run** can establish whether they are now fixed. If temporary preparation fails, do not downgrade or skip media tests; retain the failure.

## Windows-specific note
The runner service currently does not expose Git in its PATH. `actions/checkout@v4` can load the small control branch through the GitHub API; the full VQC development tree is fetched through `.vqc-remote/fetch-immutable.cjs` as an authenticated, bounded source archive and extracted with Windows `tar.exe` under `RUNNER_TEMP`. No changes to the machine-wide Git installation are required. This source checkout is isolated from local development material and is **not** an approval to read GOLD/HOLDOUT files.
