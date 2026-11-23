import {
  SnapMaster,
  TendencyRecord,
  EngineConfig,
  RuleLibraryEntry,
  ConfidenceLevel,
  PlayerProfile,
  RawObservation,
  getFieldConfidence,
  mapSnapFieldToDimensionKey
} from '../types/football';
import { shellExcludedFromDefinitiveUse, reconciledShellForSnap } from './shellReconciliation';

function analyticalValue(snap: SnapMaster, field: keyof SnapMaster): unknown {
  return field === 'shellPre' ? reconciledShellForSnap(snap)?.label ?? snap.shellPre : snap[field];
}

export interface PatternDefinition {
  patternId: string;
  name: string;
  unit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
  condition1Field: keyof SnapMaster;
  condition1Label: string;
  condition2Field?: keyof SnapMaster;
  condition2Label?: string;
  outcomeField: keyof SnapMaster;
  outcomeLabel: string;
}

export const CANONICAL_PATTERNS: PatternDefinition[] = [
  {
    patternId: 'PAT-PERS-COV',
    name: 'Personnel → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'offensivePersonnel',
    condition1Label: 'Personnel',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-PERS-FRONT',
    name: 'Personnel → Front',
    unit: 'DEFENSE',
    condition1Field: 'offensivePersonnel',
    condition1Label: 'Personnel',
    outcomeField: 'front',
    outcomeLabel: 'Front'
  },
  {
    patternId: 'PAT-DOWN-COV',
    name: 'Down → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'downBucket',
    condition1Label: 'Down',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-DOWN-PRESS',
    name: 'Down → Pressure',
    unit: 'DEFENSE',
    condition1Field: 'downBucket',
    condition1Label: 'Down',
    outcomeField: 'pressureType',
    outcomeLabel: 'Pressure'
  },
  {
    patternId: 'PAT-DIST-COV',
    name: 'Distance → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'distanceBucket',
    condition1Label: 'Distance',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-DIST-PRESS',
    name: 'Distance → Pressure',
    unit: 'DEFENSE',
    condition1Field: 'distanceBucket',
    condition1Label: 'Distance',
    outcomeField: 'pressureType',
    outcomeLabel: 'Pressure'
  },
  {
    patternId: 'PAT-ZONE-COV',
    name: 'Field Zone → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'fieldZone',
    condition1Label: 'Field Zone',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-ZONE-PRESS',
    name: 'Field Zone → Pressure',
    unit: 'DEFENSE',
    condition1Field: 'fieldZone',
    condition1Label: 'Field Zone',
    outcomeField: 'pressureType',
    outcomeLabel: 'Pressure'
  },
  {
    patternId: 'PAT-HASH-COV',
    name: 'Hash → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'hash',
    condition1Label: 'Hash',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-PLAY-FRONT',
    name: 'Play Type → Front',
    unit: 'DEFENSE',
    condition1Field: 'playType',
    condition1Label: 'Play Type',
    outcomeField: 'front',
    outcomeLabel: 'Front'
  },
  {
    patternId: 'PAT-PLAY-COV',
    name: 'Play Type → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'playType',
    condition1Label: 'Play Type',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-PERS-DOWN-COV',
    name: 'Personnel + Down → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'offensivePersonnel',
    condition1Label: 'Personnel',
    condition2Field: 'downBucket',
    condition2Label: 'Down',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-DOWN-DIST-PRESS',
    name: 'Down + Distance → Pressure',
    unit: 'DEFENSE',
    condition1Field: 'downBucket',
    condition1Label: 'Down',
    condition2Field: 'distanceBucket',
    condition2Label: 'Distance',
    outcomeField: 'pressureType',
    outcomeLabel: 'Pressure'
  },
  {
    patternId: 'PAT-PERS-ZONE-COV',
    name: 'Personnel + Field Zone → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'offensivePersonnel',
    condition1Label: 'Personnel',
    condition2Field: 'fieldZone',
    condition2Label: 'Field Zone',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-SIT-COV',
    name: 'Situation → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'situationBucket',
    condition1Label: 'Situation',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-SIT-PERS-COV',
    name: 'Situation + Personnel → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'situationBucket',
    condition1Label: 'Situation',
    condition2Field: 'offensivePersonnel',
    condition2Label: 'Personnel',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-MOTION-COV',
    name: 'Motion → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'motion',
    condition1Label: 'Motion',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  },
  {
    patternId: 'PAT-FORM-COV',
    name: 'Formation Family → Coverage',
    unit: 'DEFENSE',
    condition1Field: 'formationFamily',
    condition1Label: 'Formation Family',
    outcomeField: 'coverage',
    outcomeLabel: 'Coverage'
  }
];

export class TendencyEngine {
  /**
   * Calculate V5 Pattern Score:
   * Score = MIN(100, MIN(40, Comparable_N * 5) + MIN(35, Conditional_Rate * 50) + MIN(25, MAX(0, (Lift - 1) * 50)))
   */
  public static calculatePatternScore(comparableN: number, conditionalRate: number, lift: number): number {
    const sampleComponent = Math.min(40, comparableN * 5);
    const rateComponent = Math.min(35, conditionalRate * 50);
    const liftComponent = Math.min(25, Math.max(0, (lift - 1) * 50));
    return Math.round(Math.min(100, sampleComponent + rateComponent + liftComponent));
  }

  /**
   * Determine Tendency Strength based on configurable thresholds
   */
  public static determineStrength(
    comparableN: number,
    rate: number,
    lift: number,
    config: EngineConfig
  ): 'STRONG TENDENCY' | 'TENDENCY CANDIDATE' | 'CONTEXT / BASELINE' | 'INSUFFICIENT' {
    if (comparableN < config.minComparableSample) {
      return 'INSUFFICIENT';
    }
    if (
      comparableN >= config.strongTendencySample &&
      rate >= config.strongMinRate &&
      lift >= config.strongMinLift
    ) {
      return 'STRONG TENDENCY';
    }
    if (rate >= config.candidateMinRate && lift >= config.candidateMinLift) {
      return 'TENDENCY CANDIDATE';
    }
    return 'CONTEXT / BASELINE';
  }

  /**
   * Section 22 & 23: Evaluate field-level weight (1.0 for HIGH, 0.5 for MEDIUM when exploratory/limited is enabled, 0.0 for LOW/UNKNOWN).
   * Situational fields (downBucket, distanceBucket, fieldZone, hash, situationBucket) are eligible if identifiable.
   * P1-TEN-01: Preserves numeric 0 and boolean false values (never rejects via !rawVal).
   * P1-TEN-02: Requires a terminal audited QC status (excludes UPLOADED, TAGGED, REVIEW, DISPUTED, EXCLUDED, FAILED).
   */
  public static getFieldEligibilityWeight(
    snap: SnapMaster,
    field: keyof SnapMaster,
    includeLimited: boolean
  ): number {
    if (field === 'shellPre' && shellExcludedFromDefinitiveUse(snap)) return 0;
    if (
      snap.qcStatus === 'DISPUTED' ||
      snap.qcStatus === 'EXCLUDED' ||
      snap.qcStatus === 'FAILED' ||
      snap.qcStatus === 'UPLOADED' ||
      snap.qcStatus === 'SEGMENTED' ||
      snap.qcStatus === 'TAGGED' ||
      snap.qcStatus === 'TACTICAL_ANALYSIS_COMPLETE' ||
      snap.qcStatus === 'REVIEW_REQUIRED' ||
      snap.qcStatus === 'REVIEW'
    ) {
      return 0;
    }

    const rawVal = analyticalValue(snap, field);
    if (
      rawVal === null ||
      rawVal === undefined ||
      rawVal === '' ||
      rawVal === 'UNKNOWN' ||
      rawVal === 'NONE'
    ) {
      return 0;
    }

    const dimKey = mapSnapFieldToDimensionKey(field as string);
    // If situational field (not one of the 15 tactical classification dimensions), treat as 1.0 if identifiable
    if (!dimKey) {
      return 1.0;
    }

    const fieldConf = field === 'shellPre' && reconciledShellForSnap(snap)?.state === 'HUMAN_RESOLVED' ? 'CONFIRMED' : getFieldConfidence(snap, field as string);
    if (fieldConf === 'LOW' || fieldConf === 'UNKNOWN') {
      return 0;
    }

    if (snap.analyticsWeight === 0.5) {
      return includeLimited ? 0.5 : 0;
    }

    if (fieldConf === 'HIGH' || fieldConf === 'CONFIRMED') {
      // Allow HIGH/CONFIRMED confidence fields even if another field (e.g., coverage on ENDZONE film) caused global useInAnalytics to be LIMITED,
      // unless the coach explicitly excluded the entire snap with useInAnalytics === 'NO' AND no classificationEvidence override exists.
      if (snap.useInAnalytics === 'NO' && !snap.classificationEvidence?.[dimKey]) {
        return 0;
      }
      return 1.0;
    }

    if (fieldConf === 'MEDIUM' || snap.useInAnalytics === 'LIMITED') {
      return includeLimited ? 0.5 : 0;
    }

    return 0;
  }

  /**
   * Compute combined weight for a pattern (outcome + condition1 + optional condition2).
   * Uses the minimum positive weight across the required fields of the pattern.
   */
  public static getPatternEligibilityWeight(
    snap: SnapMaster,
    pat: PatternDefinition,
    includeLimited: boolean
  ): number {
    if ([pat.outcomeField, pat.condition1Field, pat.condition2Field].some((field) => field === 'shellPre') && shellExcludedFromDefinitiveUse(snap)) return 0;
    const outWeight = TendencyEngine.getFieldEligibilityWeight(snap, pat.outcomeField, includeLimited);
    if (outWeight === 0) return 0;

    const c1Weight = TendencyEngine.getFieldEligibilityWeight(snap, pat.condition1Field, includeLimited);
    if (c1Weight === 0) return 0;

    let minWeight = Math.min(outWeight, c1Weight);

    if (pat.condition2Field) {
      const c2Weight = TendencyEngine.getFieldEligibilityWeight(snap, pat.condition2Field, includeLimited);
      if (c2Weight === 0) return 0;
      minWeight = Math.min(minWeight, c2Weight);
    }

    return minWeight;
  }

  /**
   * Section 25: Dynamically derive evidenceConfidence and contextStable from supporting snaps.
   */
  public static computeEvidenceQuality(
    matchingSnaps: Array<{ snap: SnapMaster; weight: number }>,
    weightedComparableN: number,
    config: EngineConfig
  ): {
    evidenceConfidence: ConfidenceLevel;
    contextStable: boolean;
    qcStatus: 'VALIDATED' | 'REVIEW_REQUIRED';
  } {
    if (matchingSnaps.length === 0) {
      return { evidenceConfidence: 'UNKNOWN', contextStable: false, qcStatus: 'REVIEW_REQUIRED' };
    }

    const highCount = matchingSnaps.filter((m) => m.weight >= 1.0).length;
    const highRatio = highCount / matchingSnaps.length;

    let evidenceConfidence: ConfidenceLevel = 'LOW';
    if (highRatio === 1.0 && weightedComparableN >= config.minComparableSample) {
      evidenceConfidence = 'HIGH';
    } else if (highRatio >= 0.5 || matchingSnaps.length >= config.minComparableSample) {
      evidenceConfidence = 'MEDIUM';
    }

    // Context stability: requires at least 2 supporting snaps AND either multiple quarters, multiple field zones, or >= 3 snaps
    const quarters = new Set(matchingSnaps.map((m) => m.snap.quarter).filter((q) => q !== null && q !== undefined));
    const zones = new Set(matchingSnaps.map((m) => m.snap.fieldZone).filter((z) => z && z !== 'UNKNOWN'));
    const contextStable =
      matchingSnaps.length >= 2 && (quarters.size >= 2 || zones.size >= 2 || matchingSnaps.length >= 3);

    const allValidated = matchingSnaps.every(
      (m) => m.snap.qcStatus === 'VALIDATED' || m.snap.qcStatus === 'RECLASSIFIED'
    );

    return {
      evidenceConfidence,
      contextStable,
      qcStatus: allValidated ? 'VALIDATED' : 'REVIEW_REQUIRED'
    };
  }

  /**
   * Compute comprehensive tendencies from a list of snaps
   * Enforces:
   * - Section 22: Field-level eligibility (ENDZONE front=HIGH included in front tendencies, coverage=UNKNOWN excluded)
   * - Section 23: True 0.5 weighting for MEDIUM / LIMITED snaps
   * - Section 24: Identical eligibility filter for conditional rate and baseline/lift
   * - Section 25: Dynamic evidenceConfidence & contextStable
   */
  public static computeTendencies(
    snaps: SnapMaster[],
    ruleLibrary: RuleLibraryEntry[],
    config: EngineConfig,
    filterOpponent?: string,
    includeLimited: boolean = false
  ): TendencyRecord[] {
    const opponentFilteredSnaps = filterOpponent
      ? snaps.filter((s) => s.opponent === filterOpponent)
      : snaps;

    if (opponentFilteredSnaps.length === 0) return [];

    const tendencies: TendencyRecord[] = [];
    let counter = 1;

    // Helper map for rule lookups
    const ruleMap = new Map<string, RuleLibraryEntry>();
    for (const rule of ruleLibrary) {
      ruleMap.set(`${rule.outcomeField}::${rule.outcomeValue}`, rule);
    }

    for (const pat of CANONICAL_PATTERNS) {
      // Section 24: Use the exact same pattern eligibility filter for both baseline and conditional groups!
      const patternEligible: Array<{ snap: SnapMaster; weight: number }> = [];
      for (const s of opponentFilteredSnaps) {
        const weight = TendencyEngine.getPatternEligibilityWeight(s, pat, includeLimited);
        if (weight > 0) {
          patternEligible.push({ snap: s, weight });
        }
      }

      const baselineWeightedTotal = patternEligible.reduce((acc, item) => acc + item.weight, 0);
      if (baselineWeightedTotal < config.minComparableSample) continue;

      // Calculate weighted baseline counts for each outcome value
      const outcomeBaselineWeightedCounts = new Map<string, number>();
      for (const { snap: s, weight } of patternEligible) {
        const val = String(analyticalValue(s, pat.outcomeField));
        outcomeBaselineWeightedCounts.set(val, (outcomeBaselineWeightedCounts.get(val) || 0) + weight);
      }

      // Group pattern-eligible snaps by condition key
      const conditionGroups = new Map<
        string,
        { c1Val: string; c2Val?: string; items: Array<{ snap: SnapMaster; weight: number }> }
      >();

      for (const item of patternEligible) {
        const s = item.snap;
        const c1 = String(analyticalValue(s, pat.condition1Field));
        let key = `${pat.condition1Label}=${c1}`;
        let c2Val: string | undefined = undefined;

        if (pat.condition2Field) {
          const c2 = String(analyticalValue(s, pat.condition2Field));
          key += ` & ${pat.condition2Label}=${c2}`;
          c2Val = c2;
        }

        if (!conditionGroups.has(key)) {
          conditionGroups.set(key, {
            c1Val: c1,
            c2Val,
            items: []
          });
        }
        conditionGroups.get(key)!.items.push(item);
      }

      // For each condition group, evaluate outcomes with true weighting
      for (const [, group] of conditionGroups.entries()) {
        const rawDenominatorN = group.items.length;
        const weightedDenominator = Number(
          group.items.reduce((acc, item) => acc + item.weight, 0).toFixed(2)
        );
        if (weightedDenominator < config.minComparableSample) continue;

        // Group by outcome value within this condition
        const localOutcomes = new Map<string, Array<{ snap: SnapMaster; weight: number }>>();
        for (const item of group.items) {
          const outVal = String(analyticalValue(item.snap, pat.outcomeField));
          if (!localOutcomes.has(outVal)) {
            localOutcomes.set(outVal, []);
          }
          localOutcomes.get(outVal)!.push(item);
        }

        for (const [outVal, matchingItems] of localOutcomes.entries()) {
          const rawNumeratorN = matchingItems.length;
          const weightedNumerator = Number(
            matchingItems.reduce((acc, item) => acc + item.weight, 0).toFixed(2)
          );

          const conditionalRate = weightedNumerator / weightedDenominator;
          const baselineWeightedN = Number((outcomeBaselineWeightedCounts.get(outVal) || 0).toFixed(2));
          const baselineRate = baselineWeightedN / baselineWeightedTotal;
          const lift = baselineRate > 0 ? Number((conditionalRate / baselineRate).toFixed(2)) : 1.0;

          const strength = TendencyEngine.determineStrength(weightedDenominator, conditionalRate, lift, config);
          const actionable =
            strength === 'STRONG TENDENCY' || strength === 'TENDENCY CANDIDATE' ? 'YES' : 'NO';
          const score = TendencyEngine.calculatePatternScore(weightedDenominator, conditionalRate, lift);

          const { evidenceConfidence, contextStable, qcStatus } = TendencyEngine.computeEvidenceQuality(
            matchingItems,
            weightedDenominator,
            config
          );

          // Find associated rule in Rule Library
          const matchedRule = ruleMap.get(`${String(pat.outcomeField)}::${outVal}`);

          const conditionDesc = group.c2Val ? `${group.c1Val} + ${group.c2Val}` : group.c1Val;
          const weightSuffix =
            weightedNumerator !== rawNumeratorN || weightedDenominator !== rawDenominatorN
              ? ` [weighted ${weightedNumerator}/${weightedDenominator}, raw ${rawNumeratorN}/${rawDenominatorN}]`
              : ` (${ weightedNumerator}/${weightedDenominator})`;

          const scoutStatement = `${conditionDesc} → ${outVal}${weightSuffix}, ${(conditionalRate * 100).toFixed(1)}%, ${lift.toFixed(2)}x lift`;

          tendencies.push({
            tendencyId: `TEND-${String(counter++).padStart(4, '0')}`,
            unit: pat.unit,
            primaryDimension: pat.name,
            primaryValue: outVal,
            condition1: pat.condition1Label,
            condition1Value: group.c1Val,
            condition2: pat.condition2Label,
            condition2Value: group.c2Val,
            numeratorN: weightedNumerator,
            denominatorN: weightedDenominator,
            weightedNumerator,
            weightedDenominator,
            rawNumeratorN,
            rawDenominatorN,
            rate: Number(conditionalRate.toFixed(3)),
            baselineN: baselineWeightedN,
            baselineTotal: Number(baselineWeightedTotal.toFixed(2)),
            baselineRate: Number(baselineRate.toFixed(3)),
            lift,
            score,
            strength,
            actionable,
            evidenceConfidence,
            repeatable: weightedDenominator >= 3 && conditionalRate >= 0.5,
            contextStable,
            qcStatus,
            supportingSnapIds: matchingItems.map((m) => m.snap.snapId),
            scoutStatement,
            gamePlanImplication: matchedRule ? matchedRule.likelyConflict : 'Monitor situational call.',
            primaryAttack: matchedRule?.primaryAttack,
            counter: matchedRule?.counter
          });
        }
      }
    }

    // Sort by actionable (YES first), then score descending, then comparable N descending
    return tendencies.sort((a, b) => {
      if (a.actionable !== b.actionable) {
        return a.actionable === 'YES' ? -1 : 1;
      }
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return b.denominatorN - a.denominatorN;
    });
  }

  /**
   * P1-TEN-03: Whitelist of football analytics dimensions allowed in Custom Pattern Lab.
   * Rejects internal metadata fields (ownerId, gcsUri, aiLineage, etc.).
   */
  public static readonly ALLOWED_PATTERN_LAB_DIMENSIONS: ReadonlyArray<keyof SnapMaster> = [
    'offensivePersonnel',
    'formationFamily',
    'formation',
    'strength',
    'backfield',
    'motion',
    'playType',
    'runFamily',
    'passConcept',
    'protection',
    'defensivePersonnel',
    'front',
    'boxCount',
    'shellPre',
    'rotation',
    'coverageFamily',
    'coverage',
    'pressureType',
    'pressureCount',
    'resultType',
    'breakdownType',
    'down',
    'downBucket',
    'distance',
    'distanceBucket',
    'situationBucket',
    'fieldZone',
    'hash',
    'quarter',
    'yardsGained',
    'success',
    'explosive',
    'turnover',
    'penalty'
  ];

  public static isAllowedPatternLabDimension(field: string): field is keyof SnapMaster {
    return (TendencyEngine.ALLOWED_PATTERN_LAB_DIMENSIONS as string[]).includes(field);
  }

  /**
   * Custom Pattern Lab: dynamically evaluate user selected condition & outcome
   * Uses the same field-level eligibility & consistent baseline filter (Section 24).
   */
  public static evaluateCustomPattern(
    snaps: SnapMaster[],
    conditionField: keyof SnapMaster,
    conditionValue: string,
    outcomeField: keyof SnapMaster,
    outcomeValue: string,
    ruleLibrary: RuleLibraryEntry[],
    config: EngineConfig,
    includeLimited: boolean = false
  ) {
    if (
      !TendencyEngine.ALLOWED_PATTERN_LAB_DIMENSIONS.includes(conditionField) ||
      !TendencyEngine.ALLOWED_PATTERN_LAB_DIMENSIONS.includes(outcomeField)
    ) {
      throw new Error(
        `Invalid Pattern Lab dimension: "${String(conditionField)}" or "${String(outcomeField)}" is not an allowed football analytics dimension.`
      );
    }

    const customPat: PatternDefinition = {
      patternId: 'PAT-CUSTOM',
      name: `${String(conditionField)} → ${String(outcomeField)}`,
      unit: 'DEFENSE',
      condition1Field: conditionField,
      condition1Label: String(conditionField),
      outcomeField,
      outcomeLabel: String(outcomeField)
    };

    const patternEligible = snaps
      .map((snap) => ({
        snap,
        weight: TendencyEngine.getPatternEligibilityWeight(snap, customPat, includeLimited)
      }))
      .filter((item) => item.weight > 0);

    const baselineTotal = Number(
      patternEligible.reduce((acc, item) => acc + item.weight, 0).toFixed(2)
    );
    const baselineMatching = Number(
      patternEligible
        .filter((item) => String(analyticalValue(item.snap, outcomeField)) === outcomeValue)
        .reduce((acc, item) => acc + item.weight, 0)
        .toFixed(2)
    );
    const baselineRate = baselineTotal > 0 ? baselineMatching / baselineTotal : 0;

    const conditionMatchingItems = patternEligible.filter(
      (item) => String(analyticalValue(item.snap, conditionField)) === conditionValue
    );
    const comparableN = Number(
      conditionMatchingItems.reduce((acc, item) => acc + item.weight, 0).toFixed(2)
    );
    const matchingItems = conditionMatchingItems.filter(
      (item) => String(analyticalValue(item.snap, outcomeField)) === outcomeValue
    );
    const matchingN = Number(
      matchingItems.reduce((acc, item) => acc + item.weight, 0).toFixed(2)
    );
    const rate = comparableN > 0 ? matchingN / comparableN : 0;
    const lift = baselineRate > 0 ? Number((rate / baselineRate).toFixed(2)) : 1.0;

    const strength = TendencyEngine.determineStrength(comparableN, rate, lift, config);
    const actionable =
      strength === 'STRONG TENDENCY' || strength === 'TENDENCY CANDIDATE' ? 'YES' : 'NO';
    const score = TendencyEngine.calculatePatternScore(comparableN, rate, lift);

    const rule = ruleLibrary.find(
      (r) => r.outcomeField === String(outcomeField) && r.outcomeValue === outcomeValue
    );

    return {
      conditionField,
      conditionValue,
      outcomeField,
      outcomeValue,
      comparableN,
      matchingN,
      rawDenominatorN: conditionMatchingItems.length,
      rawNumeratorN: matchingItems.length,
      rate: Number(rate.toFixed(3)),
      baselineN: baselineMatching,
      baselineTotal,
      baselineRate: Number(baselineRate.toFixed(3)),
      lift,
      score,
      strength,
      actionable,
      primaryAttack: rule?.primaryAttack || 'Attack conflict on rhythm.',
      counter: rule?.counter || 'Check protection or audible.',
      scoutNote: `${conditionValue} produced ${outcomeValue} at ${(rate * 100).toFixed(1)}% (${matchingN}/${comparableN}, ${lift}x lift).`
    };
  }

  /**
   * Section 30: Player Denominators Must Be Honest.
   * Never divide player-specific behavior counts by total team snaps.
   * Computes player-specific identifiableCoverageSnaps, identifiablePassRushSnaps, and identifiableRunFitSnaps.
   */
  public static computePlayerDenominators(
    player: PlayerProfile,
    snaps: SnapMaster[],
    observations: RawObservation[]
  ): PlayerProfile {
    const snapMap = new Map<string, SnapMaster>();
    for (const s of snaps) {
      snapMap.set(s.snapId, s);
    }

    // An observation counts for a player only when it is explicitly linked to that player's key. The jersey number is
    // never read out of the observation text or the playerId: that would infer identity from a number.
    const playerObs = observations.filter((o) => o.confidence !== 'UNKNOWN' && o.playerId === player.playerKey);

    const observedSnapIds = Array.from(new Set(playerObs.map((o) => o.snapId)));

    // Coverage identifiable snaps: snaps where player was observed AND coverage/alignment is identifiable
    let identifiableCoverageSnaps = observedSnapIds.filter((sid) => {
      const s = snapMap.get(sid);
      return s && (s.playType === 'PASS' || s.coverage !== 'UNKNOWN');
    }).length;
    if (identifiableCoverageSnaps === 0) {
      identifiableCoverageSnaps = Math.max(
        (player.pressSnaps || 0) + (player.offSnaps || 0),
        (player.insideLeverage || 0) + (player.outsideLeverage || 0)
      );
    }

    // Pass rush identifiable snaps: snaps where player was observed on a pass play
    let identifiablePassRushSnaps = observedSnapIds.filter((sid) => {
      const s = snapMap.get(sid);
      return s && s.playType === 'PASS';
    }).length;
    if (identifiablePassRushSnaps === 0 && (player.pressures > 0 || player.sacks > 0)) {
      identifiablePassRushSnaps = Math.max(
        player.identifiablePassRushSnaps || 0,
        player.pressures + player.sacks
      );
    }

    // Run fit identifiable snaps: snaps where player was observed on a run play
    const identifiableRunFitSnaps = observedSnapIds.filter((sid) => {
      const s = snapMap.get(sid);
      return s && s.playType === 'RUN';
    }).length;

    const totalIdentifiablePlayerSnaps =
      observedSnapIds.length > 0
        ? observedSnapIds.length
        : Math.max(
            player.identifiableSnaps || 0,
            identifiableCoverageSnaps + identifiablePassRushSnaps + identifiableRunFitSnaps
          );

    return {
      ...player,
      identifiableSnaps: totalIdentifiablePlayerSnaps,
      identifiableCoverageSnaps,
      identifiablePassRushSnaps,
      identifiableRunFitSnaps,
      supportingSnapIds: observedSnapIds.length > 0 ? observedSnapIds : player.supportingSnapIds || []
    };
  }
}
