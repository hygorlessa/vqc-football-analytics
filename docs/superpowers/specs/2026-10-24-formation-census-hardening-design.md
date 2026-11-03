# VQC Formation Census Hardening Design

**Objective:** Prevent personnel labels and roster roles from corrupting at-snap formation geometry, especially the observed Trips-versus-TE/two-RB failure.

**Active writer:** Codex local on `feature/vqc-7.3-multimodal-tactical-intelligence`.

## Verified gap

The prompts already say that 3x1 is Trips and that attached tight ends and flexed backs count as formation threats. The deterministic gates are weaker than that instruction: geometry can currently be accepted with a missing backfield census, and four outside threats plus two backfield eligibles can still produce a Trips label even though the same player inventory has been over-counted.

## Domain model

- **Personnel** describes the roster-position grouping: for example, 21P means two backs and one tight end in the package. It does not say where those players align at the snap.
- **Receiver distribution** counts non-QB eligible threats outside the backfield on offense-left and offense-right at confirmed T=0. It is role-agnostic: an attached eligible TE and a flexed RB count on their actual side.
- **Backfield eligible count** counts non-QB eligibles who remain in the backfield at T=0. It is not the first digit of the personnel label.
- **Complete eligible census** accounts for the five non-QB skill eligibles exactly once across left, right, and backfield buckets. The QB and five-player OL core are excluded.
- **Presentation** (Bunch, Stack, Condensed, Tight, Nub) modifies geometry; it never replaces 3x1/3x0/2x2.

## Behavioral decision

Add one deterministic geometry assessment used by Semantic Validator, Formation Verifier, QC, and coach comparison. A formation is classifiable only when:

1. the classification moment is the snap and at least one evidence frame is cited;
2. left/right counts exist and agree with the declared distribution;
3. the backfield eligible count and empty-backfield state exist and agree;
4. left + right + backfield equals five;
5. attached + detached subtotals agree with a side whenever both are supplied;
6. an explicit Trips side, when supplied, agrees with 3x1/1x3 or 3x0/0x3.

Missing or contradictory critical census data yields `UNKNOWN`/`CONTESTED`; it is never repaired from personnel. Valid 21P Trips remains Trips when one back is flexed and one remains in the backfield (`3x1/1x3`). With both backs still in the backfield, three outside threats may be `2x1/1x2` or a one-sided `3x0/0x3` Trips surface; the observed side counts decide, never the personnel label.

## Test strategy

Use a table of synthetic, hand-derived hard negatives: 21P and 20P Trips, 21P two-back 2x1 and 3x0/0x3, 12P attached-TE Trips, Empty with displaced backs, six-player double counts, missing backfield census, attached/detached double counts, contradictory Empty state, side conflicts, malformed components/frame citations, and absent frame citations. Test the production validator and exact verifier/QC decision functions, not a duplicate implementation.

These tests establish contract and reasoning-gate behavior only. Actual visual classification accuracy still requires authorized DEVELOPMENT film, blinded coach labels, current-run raw outputs, and the existing formation benchmark. No HOLDOUT, Vertex call, cloud write, private media, or deployment is part of this change.
