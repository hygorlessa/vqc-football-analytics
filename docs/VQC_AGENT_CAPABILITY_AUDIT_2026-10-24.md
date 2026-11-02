# VQC Football Agent Capability Audit — 2026-10-24

## Result

The formation pipeline is materially stronger at the contract and decision layers. It now separates personnel from alignment, represents two-back Trips surfaces, rejects malformed or incomplete censuses, and requires exact distribution/orientation agreement between independent agents. This closes the known TE/two-RB failure class in deterministic software.

It does **not** prove elite visual recognition on real film. No Vertex call, private media, DEVELOPMENT benchmark, GOLD, or HOLDOUT data was used in this change.

## Agent assessment

| Agent | Proven behavior | Remaining uncertainty |
| --- | --- | --- |
| Film Tagger | Must inventory five non-QB eligibles at T=0; attached TE and flexed RB follow alignment; `3X0/0X3` is representable | Whether the vision model consistently detects every eligible player under crop, blur, occlusion, motion, or mirrored views |
| Formation Verifier | Performs an independent recount; exact distribution/backfield/side comparison prevents `3X1 LEFT` and `1X3 RIGHT` from being treated as agreement merely because both are Trips | Independence is procedural; correlated model errors remain possible |
| Tactical Analyst | Receives explicit personnel/alignment separation and must abstain from formation-dependent conclusions when verification is unresolved | Coverage, run/pass concept, protection, and assignment quality were not re-benchmarked in this formation-focused change |
| QC Validator | A valid recount now requires agreement with verifier geometry, not only the broad family name; invalid or ambiguous geometry blocks automatic validation | A third model opinion is not human truth and may share upstream visual blind spots |
| Coach/one-frame benchmark | Supports distinct `3X1`, `1X3`, `3X0`, `0X3`, `2X2`, and `UNKNOWN` labels without rewriting stored QC | Accuracy rates require authorized, blinded, current-version real-film samples |

## Synthetic capability matrix

Covered positives:

- 21P Trips with an attached TE and displaced RB;
- 20P Trips with a flexed RB;
- 21P two-back `2X1/1X2`;
- 21P two-back Trips `3X0/0X3`;
- 12P Trips with attached TEs;
- Empty with displaced backs.

Covered hard negatives:

- six-player double count caused by copying the personnel digit into the backfield;
- missing geometry or backfield census;
- distribution/count, attached/detached subtotal, Empty-state, and Trips-side conflicts;
- `PRE_SNAP` input silently presented as `AT_SNAP`;
- nonnumeric/out-of-range components and invalid frame indices;
- same-family but opposite-orientation verifier/QC disagreement;
- unsupported special-eligibility/jumbo totals, which remain fail-closed.

## Highest-value next validation

Use an authorized DEVELOPMENT-only, blinded coach set stratified by:

1. `3X1`, `1X3`, `3X0`, `0X3`, `2X1`, `1X2`, `2X2`, Empty, and UNKNOWN;
2. 20P/21P/12P with attached TE, wing/H-back, flexed RB, and both backs retained;
3. sideline/end-zone/reversed views, crop, occlusion, blur, compressed frames, and late motion;
4. exact-distribution accuracy, side accuracy, false-confidence rate, abstention rate, and per-agent disagreement;
5. error review against the untouched baseline prompt cohort.

Freeze labels and acceptance criteria before running models. Keep HOLDOUT sealed until the candidate is selected. Real inference can incur Vertex and storage/egress costs and requires explicit operator authorization.

## Residual risks

- Playbook terminology varies; VQC deliberately stores observable numeric geometry before team-specific names.
- Declared-ineligible linemen, unusual unbalanced lines, and other jumbo/special eligibility surfaces are not modeled by the standard five-skill contract.
- A correct census does not prove personnel identity, motion, route concept, coverage, blocking assignment, or player intent.
- Synthetic green tests prove deterministic behavior, not visual perception or opponent-specific football insight.
