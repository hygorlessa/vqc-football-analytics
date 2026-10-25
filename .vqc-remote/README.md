# VQC Remote Runner — controlled operations (pilot)

Control branch: `ops/vqc-remote-control`. Runner label: `vqc-windows-local`.
This branch is isolated from `main` and the VQC feature branch. Do not merge it without review.

## Remote request contract
Updating **only** `.vqc-remote/request.json` triggers the workflow.
Schema: `{"version":1,"request_id":"alphanumeric-id","task":"health|lint|verify|build|core","source_sha":null|"40-hex immutable SHA"}`.

- `health`: read tool versions, no checkout of VQC source, no build or deployment, `source_sha: null`.
- `lint`: download and extract the exact reviewed source commit SHA into the runner temporary directory without needing Git, install locked dependencies with lifecycle scripts disabled, execute `npm run lint`.
- `verify`: same approved immutable snapshot and locked install, then `npm run lint`, `npm test`, and `npm run build`; no deploys or paid services. These tests do not validate private footage or tactical accuracy.
- `build`: same reviewed source and locked install, then `npm run build` only, with no deployment.
- `core`: execute a fixed offline subset of S0/S2 environment isolation and contract tests (`vqc-staging-isolation`, `vqc-s2-contract`, and `vqc-s2-readonly`), without FFmpeg or credentials. It is not a substitute for the full test suite.

Permitted source commit hashes are explicitly listed in `.vqc-remote/validate-request.cjs` and require separate code review before addition. No arbitrary user-provided commands; no production environment, Gemini, GCP/GCS operations, Firebase credentials, media, GOLD, HOLDOUT, privileged Windows operations, installations outside the workspace, or writes to the VQC source branch. Never put credentials or private file paths into the request.

For future tasks, review the static workflow and extend its explicit allowlist. Keep `shell: cmd` while PowerShell execution policy blocks script files. Logs are visible to repository collaborators through GitHub Actions.

## Security boundary
Self-hosted GitHub runners execute repository workflow code on a personal machine. This pilot is **not a security sandbox**. Only trusted repository collaborators should have workflow write access. Do not run untrusted pull requests on this runner. For broad development workloads, move the runner to a dedicated VM or machine and use a dedicated restricted account; keep credentials, GOLD and HOLDOUT outside the runner's reach. Do not add the runner label to other workflows without a separate safety review.

If the runner is not needed, stop its Windows service or remove the runner from GitHub settings.

## Evidence
Every request is tied to a unique ID and (for `lint`) a full commit SHA; the workflow produces a GitHub Actions run log. The runner's connectivity and correctness of the local environment are distinct from tactical accuracy or validation on private video.

## Windows-specific note
The runner service currently does not expose Git in its PATH. `actions/checkout@v4` can load the small control branch through the GitHub API; the full VQC development tree is fetched through `.vqc-remote/fetch-immutable.cjs` as an authenticated, bounded source archive and extracted with Windows `tar.exe` under `RUNNER_TEMP`. No changes to the machine-wide Git installation are required. This source checkout is isolated from local development material and is **not** an approval to read GOLD/HOLDOUT files.
