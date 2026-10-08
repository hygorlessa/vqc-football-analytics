# VQC V4 & V5 Spreadsheet Reference Schemas (`docs/reference/`)

## 1. V4 Universal Scout Schema (`VQC_v4_Universal_Scout_Schema.xlsx` — 12 Canonical Sheets)

1. **`VOCAB`**: Controlled vocabulary enums (`Film Angle`, `Film Quality`, `Confidence`, `Offensive Personnel`, `Defensive Personnel`, `Defensive Front`, `DL Technique`, `Safety Shell`, `Coverage Call`, `Pass Protection`, `Run Family`, `Pass Concept`, `Pressure Type`, `Breakdown Point`).
2. **`README`**: Evidence hierarchy (`EVIDENCE → INTERPRETATION → QC → VALIDATED DATA → TENDENCY → VULNERABILITY → GAME PLAN`) and Identifiable Denominator rules.
3. **`SNAPS_MASTER`**: Canonical 1-row-per-snap table with situational fields, offensive structure, defensive structure, play result, confidence levels, `qcStatus`, `useInAnalytics`, `analyticsWeight`, video clip/snap timestamps, and `gs://` lineage.
4. **`RAW_OBSERVATIONS`**: Phase-tagged (`PRE-SNAP`, `SNAP / INITIAL KEYS`, `POST-SNAP DEVELOPMENT`, `BREAKDOWN POINT`) physical observations linked to `snapId` and timestamp windows.
5. **`TACTICAL_ANALYSIS`**: Primary and alternative tactical hypotheses, uncertainty reasons, supporting observation IDs, scheme/execution/error flags, and breakdown point analysis.
6. **`REVISION_LOG`**: Immutable audit trail of all human or QC reclassifications (`snapId`, `fieldName`, `oldValue`, `newValue`, `oldConfidence`, `newConfidence`, `reason`, `reviewer`, `revisionDate`).
7. **`PLAYERS`**: Jersey-verified player tendency tracking (`playerKey = team_jersey`, `identifiableSnaps`, `pressSnaps`, `offSnaps`, `insideLeverage`, `outsideLeverage`, `earlyHipOpenings`, `primaryTendency`, `exploitNote`, `doNotAssume`).
8. **`TENDENCIES`**: Quantified conditional patterns with `numeratorN`, `denominatorN` (identifiable snaps only), `rate`, `baselineN`, `baselineTotal`, `baselineRate`, `lift`, `score`, and `strength`.
9. **`VULNERABILITIES`**: Exploitable targets scored by `VPS (0-20)` (`frequency1to5 + confidence1to5 + inducibility1to5 + exploitability1to5`) with mandatory Counter-Counter fields (`inductionMethod`, `primaryAttack`, `expectedDefensiveAnswer`, `counter`).
10. **`ST_SNAPS`**: Special Teams phase records (`PUNT`, `PUNT_RETURN`, `KICKOFF`, `KICK_RETURN`, `FIELD_GOAL`, `FG_BLOCK`, `PAT`, `PAT_BLOCK`) tracking hang time, operation time, lane discipline, and contain.
11. **`DATA_DICTIONARY`**: Field-by-field type and nullability specification.
12. **`DASHBOARD`**: High-level KPI summary and identifiable-rate data quality metrics.

---

## 2. V5 Automated Tendency & Game Plan Engine (`VQC_v5_Automated_Tendency_GamePlan_Engine.xlsx` — 17 Canonical Sheets)

Includes all 12 sheets from V4 plus 5 automated engine sheets:

13. **`ENGINE_CONFIG`**: Statistical threshold parameters (`minComparableSample = 3`, `strongTendencySample = 6`, `candidateMinRate = 0.50`, `strongMinRate = 0.65`, `candidateMinLift = 1.20`, `strongMinLift = 1.35`, `topGamePlanPatterns = 15`, model routing config).
14. **`RULE_LIBRARY`**: Tactical rule knowledge base mapping defensive outcomes (`COVER 0`, `COVER 1`, `COVER 2`, `TAMPA 2`, `COVER 3 SKY`, `COVER 3 CLOUD`, `COVER 3 BUZZ`, `COVER 4 QUARTERS`, `2-READ / PALMS`, `COVER 6 / QQH`, `5-MAN`, `6+`, `CREEPER`, `SIMULATED PRESSURE`, `TITE`, `BEAR`, `OVER`, `UNDER`) to conflicts, induction methods, primary attacks, expected adjustments, and counters.
15. **`AUTO_TENDENCY_ENGINE`**: Full evaluation of the 18 canonical 1-way and 2-way situational/structural patterns using the V5 Pattern Score formula:
    $$\text{Score} = \min\Big(100,\ \min(40, N_{\text{comp}} \times 5) + \min(35, \text{Rate} \times 50) + \min(25, \max(0, (\text{Lift} - 1) \times 50))\Big)$$
16. **`CUSTOM_PATTERN_LAB`**: Ad-hoc coach hypothesis testing across any condition dimension and outcome dimension.
17. **`AUTO_GAME_PLAN`**: Prioritized call-sheet synthesis ranking `ATTACK`, `ALERT`, and `AVOID` cards by VPS and Pattern Score.
