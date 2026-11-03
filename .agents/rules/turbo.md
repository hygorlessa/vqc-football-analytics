# Turbo Mode / Safe Autonomous Execution Rules

- **Precedence:** `AGENTS.md` and explicit user instructions always override this file and every autonomous-execution rule.
- **Local Safe Autonomy:** Proceed without repeated approval for read-only inspection, reversible local edits inside the explicitly authorized scope, and local lint, test, and build commands that do not access paid services.
- **Authorized DEVELOPMENT Media:** Access previously authorized DEVELOPMENT videos and frames only for the approved task. Keep them local and private; never upload them to cloud services or add them to Git.
- **HOLDOUT Isolation:** Never use HOLDOUT videos, frames, labels, annotations, outputs, or metrics for development, tuning, training, model selection, examples, tests, or debugging. A final independent evaluation requires a separate approved protocol.
- **Explicit Approval Boundaries:** Obtain explicit authorization before paid AI calls, deploys, external-service changes, destructive operations, credential access, commits, pushes, pull requests, or releases.
- **Scope and Preservation:** Preserve tracked and untracked work, do not expand the approved scope, and do not fix unrelated issues without authorization.
- **Transparent Reporting:** Report material risks, approval blockers, files changed, validations executed, and remaining limitations. Do not claim CI, deployment, publication, or tactical accuracy without evidence from the exact commit and applicable real-world validation.
