# VQC 7.3.0 — Tactical Intelligence and Multimodal Evidence

## Delivered scope

- `GET /api/snaps/:id/multimodal-review` (Firebase-authenticated): **read-only** current-run lineage audit by extracted frame index and temporal phase; rejects wrong evidence versions, foreign snap/game/owner observations, missing frames, untraceable analyses, and divergent independent formation counts. Emits `READY_FOR_COACH_REVIEW`, `CONTESTED`, `LIMITED`, or `INSUFFICIENT_MEDIA`. These are review states, **not ground-truth football labels**.
- `GET /api/agents/tactical-intelligence/scout?opponent=Eagles[&gameId=...][&targetUnit=...]` (Firebase-authenticated): opponent-scoped, audited-only descriptive distributions and down/distance/field-zone slices; explicit known/unknown denominators, unique snap IDs and Wilson 95% intervals. No tendency labels for samples under five. Does not mix opponents, owners, disputed snaps, or external reference records.
- `npm run film:validate -- --manifest /authorized/offline/evidence-manifest.json`: offline checksum and timeline verification for extracted images, with path traversal protection. **This does not analyze the pixels** and does not upload footage. For actual tactical predictions the existing GCP Vertex multimodal pipeline must be configured and run on authorized video with human reference labels.

## Multimodal protocol

1. Film source and precise snap timestamp are reviewed by coach. At-snap receiver census sets formation distribution; camera limitations remain explicit.
2. Preserve at least pre-snap, snap and post-snap temporal image phases and `evidenceVersion` lineage.
3. The Film Tagger's observations each cite frame indices; phase-contradictory, stale or invented references fail validation.
4. Formation Verifier performs independent at-snap count, QC performs final count when possible. Disagreement yields **CONTESTED**, never consensus manufactured by majority vote.
5. Tactical Analyst may claim a hypothesis only with supporting current-run observation IDs; high confidence never compensates for missing evidence.
6. QC and existing `AuditVerificationService` remain authoritative for persistence and analytics eligibility; new routes **do not mutate snap statuses**.
7. A scout percentage is a descriptive statistic with a denominator and a list of audited snap IDs, not a model-predicted truth, guaranteed outcome or causal game-plan insight.

## Safety and testing boundaries

Synthetic fixtures test schemas and chronology but **cannot establish classification accuracy**. A genuine release gate still requires reviewed game film (angles: sideline/end-zone when available), ground truth on each snap, repeat-runs, classification metrics per coverage/front/run-concept, conflict resolution, precision/recall and calibration, and independent staff review. Rights to external videos and datasets must be established before import or publication. The external curriculum is contextual reference only and never counted as an opponent observation. No offline video or private footage is committed to the repository.

## Rollout steps

1. Update local branch and run `npm ci`, `npm run lint`, `npm test`, `npm run build`.
2. With authenticated Firebase session, call `/api/snaps/<id>/multimodal-review`. If status is `LIMITED` or `CONTESTED`, inspect `findings` and `warnings` before re-analysis.
3. Run the tactical scout endpoint specifying a precise opponent (and ideally game). Do not interpret small sample rates as definitive tendencies.
4. For local footage: `npm run film:offline -- --video FILE --snap-at 2.5,9.0 --out PRIVATE_DIR`, then `npm run film:validate -- --manifest PRIVATE_DIR/evidence-manifest.json`.
5. Compare model predictions to annotated human-reviewed snaps using the 7.2.1 benchmark tool before enabling any autonomous decisions.

Note: 7.3.0 is an evidence adjudication + tactical data foundation, **not** a new vision model or any proof of improved tactical accuracy.
