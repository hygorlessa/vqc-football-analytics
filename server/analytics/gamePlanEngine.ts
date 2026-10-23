import {
  SnapMaster,
  TendencyRecord,
  VulnerabilityRecord
} from '../types/football';
import { ClaimValidator, MetricLineage } from '../ai/claimValidator';

export interface GamePlanLayers {
  observed: string;
  calculated: string;
  tacticalInterpretation: string;
  genericFootballCounter: string;
  vqcRecommendation: string;
}

export interface GamePlanCard {
  cardId: string;
  category: 'ATTACK' | 'ALERT' | 'AVOID';
  title: string;
  situation: string;
  triggerContext: string;
  detectedBehavior: string;
  conflict: string;
  sampleEvidence: string;
  rateAndLift: string;
  score: number;
  isProvisional?: boolean;
  // Mandatory Counter-Counter Pattern
  ourAttack: string;
  expectedDefensiveAnswer: string;
  ourCounter: string;
  supportingSnapIds: string[];
  metricLineage: MetricLineage[];
  layers: GamePlanLayers;
}

export interface SituationalSection {
  situationKey: string;
  title: string;
  snapsCount: number;
  baseCoverage: string;
  baseFront: string;
  pressureRate: string;
  callSheetRecommendations: {
    primaryPlay: string;
    concept: string;
    targetDefender: string;
    coachingPoint: string;
    counterCheck: string;
  }[];
}

export class GamePlanEngine {
  /**
   * Deterministically evaluate whether a snap was an offensive success when yardsGained AND distance are known.
   * P0-GP-01: Never fabricates distance=10 when snap.distance is null/unknown; returns null instead.
   */
  public static isSnapSuccessful(snap: SnapMaster): boolean | null {
    if (typeof snap.success === 'boolean') return snap.success;
    if (typeof snap.yardsGained !== 'number') return null;
    if (typeof snap.distance !== 'number' || snap.distance <= 0) return null;

    const dist = snap.distance;
    if (snap.down === 1 || snap.downBucket === '1ST') {
      return snap.yardsGained >= Math.max(4, dist * 0.4);
    }
    if (snap.down === 2 || snap.downBucket === '2ND') {
      return snap.yardsGained >= dist * 0.6;
    }
    if (snap.down === 3 || snap.down === 4 || snap.downBucket === '3RD' || snap.downBucket === '4TH') {
      return snap.yardsGained >= dist;
    }
    return null;
  }

  private static isEligibleAuditedSnap(s: SnapMaster): boolean {
    if (s.useInAnalytics === 'NO') return false;
    if (s.qcStatus === 'REVIEW_REQUIRED') return false;
    if (
      s.auditVerified === false ||
      s.legacyEvidenceUnverified === true ||
      s.auditCompletionSource === 'LEGACY_UNVERIFIED' ||
      s.auditCompletionSource === 'COACH_VALIDATED_MANUAL' ||
      s.auditCompletionSource === 'INCOMPLETE'
    ) {
      return false;
    }
    return (
      s.qcStatus === 'VALIDATED' ||
      s.qcStatus === 'RECLASSIFIED' ||
      s.qcStatus === 'LIMITED' ||
      s.qcStatus === 'CONTESTED'
    );
  }

  public static generateGamePlan(
    snaps: SnapMaster[],
    tendencies: TendencyRecord[],
    vulnerabilities: VulnerabilityRecord[],
    opponentName?: string
  ): {
    attackCards: GamePlanCard[];
    alertCards: GamePlanCard[];
    avoidCards: GamePlanCard[];
    situationalSections: SituationalSection[];
  } {
    const filteredSnaps = opponentName
      ? snaps.filter((s) => s.opponent === opponentName)
      : snaps;

    const attackCards: GamePlanCard[] = [];
    const alertCards: GamePlanCard[] = [];
    const avoidCards: GamePlanCard[] = [];

    let cardIdCounter = 1;

    // 1. Process Vulnerabilities into ATTACK cards (Section 26 & 28: Separate Observed vs Provisional)
    for (const vuln of vulnerabilities) {
      if (
        vuln.priority === 'PRIMARY GAME PLAN TARGET' ||
        vuln.priority === 'STRONG TARGET' ||
        vuln.priority === 'PROVISIONAL VPS'
      ) {
        const eligibleSnaps = filteredSnaps.filter((s) => GamePlanEngine.isEligibleAuditedSnap(s));
        const eligibleSnapIdSet = new Set(eligibleSnaps.map((s) => s.snapId));
        const explicitSupporting = (vuln.supportingSnapIds || []).filter((id) => eligibleSnapIdSet.has(id));
        const snapIds =
          explicitSupporting.length > 0
            ? explicitSupporting
            : eligibleSnaps
                .filter(
                  (s) =>
                    s.coverage === vuln.playerOrStructure ||
                    s.front === vuln.playerOrStructure ||
                    s.pressureType === vuln.playerOrStructure
                )
                .map((s) => s.snapId);

        if (snapIds.length === 0) continue;

        const cardId = `GP-ATTACK-${String(cardIdCounter++).padStart(3, '0')}`;

        const metricLineage: MetricLineage[] = [
          {
            metricId: `${cardId}-VPS`,
            metricName: 'Vulnerability Priority Score',
            numerator: vuln.vps,
            denominator: 20,
            computedValue: vuln.vps,
            unit: 'VPS',
            supportingSnapIds: snapIds
          }
        ];

        const observedText = `Opponent showed ${vuln.playerOrStructure} in ${vuln.triggerContext} (${vuln.observedBehavior}).`;
        const calculatedText = `Sample: ${vuln.sampleN} | VPS: ${vuln.vps}/20 (${vuln.priority}) | Supporting Snaps: ${snapIds.join(', ')}`;
        const tacticalText = vuln.conflictCreated;
        const genericRuleText = vuln.ruleLibrarySuggestion
          ? `Rule ${vuln.ruleLibrarySuggestion.ruleId}: ${vuln.ruleLibrarySuggestion.primaryAttack} (Counter: ${vuln.ruleLibrarySuggestion.counter})`
          : `Standard Conceptual Counter: ${vuln.primaryAttack}`;
        const vqcRecText = vuln.isProvisional
          ? `[PROVISIONAL — Test Early] Induce via ${vuln.inductionMethod}; call ${vuln.primaryAttack}. If ${vuln.expectedDefensiveAnswer}, check to ${vuln.counter}.`
          : `[VALIDATED TARGET] Induce via ${vuln.inductionMethod}; attack with ${vuln.primaryAttack}. Counter adjustment with ${vuln.counter}.`;

        const candidateCard: GamePlanCard = {
          cardId,
          category: 'ATTACK',
          title: vuln.isProvisional
            ? `Attack Candidate (Provisional): ${vuln.playerOrStructure}`
            : `Attack ${vuln.playerOrStructure}`,
          situation: vuln.triggerContext,
          triggerContext: vuln.inductionMethod,
          detectedBehavior: vuln.observedBehavior,
          conflict: vuln.conflictCreated,
          sampleEvidence: vuln.sampleN,
          rateAndLift: `VPS: ${vuln.vps}/20 (${vuln.priority})`,
          score: vuln.vps * 5,
          isProvisional: vuln.isProvisional ?? false,
          ourAttack: vuln.primaryAttack,
          expectedDefensiveAnswer: vuln.expectedDefensiveAnswer,
          ourCounter: vuln.counter,
          supportingSnapIds: snapIds,
          metricLineage,
          layers: {
            observed: observedText,
            calculated: calculatedText,
            tacticalInterpretation: tacticalText,
            genericFootballCounter: genericRuleText,
            vqcRecommendation: vqcRecText
          }
        };

        if (ClaimValidator.validateCardClaims(candidateCard, filteredSnaps, tendencies).valid) {
          attackCards.push(candidateCard);
        }
      }
    }

    // 2. Process High Pressure / Blitz tendencies into ALERT cards
    const blitzTendencies = tendencies.filter(
      (t) =>
        (t.primaryValue === '5-MAN' ||
          t.primaryValue === '6+' ||
          t.primaryValue === 'CREEPER' ||
          t.primaryValue === 'SIMULATED PRESSURE') &&
        t.actionable === 'YES'
    );

    for (const blitz of blitzTendencies) {
      const cardId = `GP-ALERT-${String(cardIdCounter++).padStart(3, '0')}`;
      const eligibleSnaps = filteredSnaps.filter((s) => GamePlanEngine.isEligibleAuditedSnap(s));
      const eligibleSnapIdSet = new Set(eligibleSnaps.map((s) => s.snapId));
      const explicitSupporting = (blitz.supportingSnapIds || []).filter((id) =>
        eligibleSnapIdSet.has(id)
      );
      const snapIds =
        explicitSupporting.length > 0
          ? explicitSupporting
          : eligibleSnaps
              .filter((s) => s.pressureType === blitz.primaryValue)
              .map((s) => s.snapId);

      if (snapIds.length === 0) continue;

      const metricLineage: MetricLineage[] = [
        {
          metricId: `${cardId}-RATE`,
          metricName: 'Conditional Pressure Rate',
          numerator: blitz.numeratorN,
          denominator: blitz.denominatorN,
          computedValue: blitz.rate,
          unit: 'RATE',
          supportingSnapIds: snapIds
        },
        {
          metricId: `${cardId}-LIFT`,
          metricName: 'Pressure Lift vs Baseline',
          numerator: blitz.numeratorN,
          denominator: blitz.denominatorN,
          conditionalRate: blitz.rate,
          baselineRate: blitz.baselineRate || 1,
          computedValue: blitz.lift,
          unit: 'LIFT',
          supportingSnapIds: snapIds
        }
      ];

      const situationStr = `${blitz.condition1}: ${blitz.condition1Value}${
        blitz.condition2 ? ` + ${blitz.condition2Value}` : ''
      }`;
      const sampleEvidence = `${blitz.numeratorN} / ${blitz.denominatorN} reps (${(
        blitz.rate * 100
      ).toFixed(1)}%)`;
      const rateAndLift = `Lift: ${blitz.lift}x | Score: ${blitz.score}`;

      const candidateCard: GamePlanCard = {
        cardId,
        category: 'ALERT',
        title: `Blitz Alert: ${blitz.primaryValue}`,
        situation: situationStr,
        triggerContext: `Pre-snap alignment / ${situationStr}`,
        detectedBehavior: blitz.scoutStatement,
        conflict: `Pressure stresses protection slide count; blitz vacates intermediate hot window.`,
        sampleEvidence,
        rateAndLift,
        score: blitz.score,
        ourAttack:
          blitz.primaryAttack || 'Set protection slide to pressure indicator; throw hot slant/stick on rhythm.',
        expectedDefensiveAnswer: 'Defense brings secondary rusher unblocked or drops edge into hot window.',
        ourCounter: blitz.counter || 'RB check-release or screen opposite the pressure side.',
        supportingSnapIds: snapIds,
        metricLineage,
        layers: {
          observed: `Observed ${blitz.primaryValue} in ${situationStr} on snaps ${snapIds.join(', ')}.`,
          calculated: `${sampleEvidence}, Baseline ${(blitz.baselineRate * 100).toFixed(1)}%, ${rateAndLift}.`,
          tacticalInterpretation: `Elevated pressure rate (${blitz.lift}x baseline) creates protection numbers conflict.`,
          genericFootballCounter:
            blitz.primaryAttack || '6-man slide protection + sight-adjust hot route into vacated zone.',
          vqcRecommendation: `Alert QB & C on ${situationStr}: ID pressure indicator and keep RB in check-release.`
        }
      };

      if (ClaimValidator.validateCardClaims(candidateCard, filteredSnaps, tendencies).valid) {
        alertCards.push(candidateCard);
      }
    }

    // 3. Process Defensive Strengths to AVOID — Deterministically computed from actual yardsGained & success!
    // Never hardcode "under 2.0 ypc" or "0% Success Rate observed on film" (Section 27).
    // P0-GP-01: Exclude snaps where success is null from the success-rate denominator!
    const frontRunGroups = new Map<string, { front: string; runFamily: string; snaps: SnapMaster[] }>();
    for (const s of filteredSnaps) {
      if (!GamePlanEngine.isEligibleAuditedSnap(s)) continue;
      if (
        s.front &&
        s.front !== 'UNKNOWN' &&
        s.runFamily &&
        s.runFamily !== 'NONE' &&
        s.runFamily !== 'UNKNOWN' &&
        typeof s.yardsGained === 'number'
      ) {
        const key = `${s.front}::${s.runFamily}`;
        if (!frontRunGroups.has(key)) {
          frontRunGroups.set(key, { front: s.front, runFamily: s.runFamily, snaps: [] });
        }
        frontRunGroups.get(key)!.snaps.push(s);
      }
    }

    for (const [, group] of frontRunGroups.entries()) {
      if (group.snaps.length < 2) continue;

      const totalYards = group.snaps.reduce((sum, s) => sum + (s.yardsGained || 0), 0);
      const avgYpc = Number((totalYards / group.snaps.length).toFixed(2));
      const evaluableSuccessSnaps = group.snaps.filter(
        (s) => GamePlanEngine.isSnapSuccessful(s) !== null
      );
      const successCount = evaluableSuccessSnaps.filter(
        (s) => GamePlanEngine.isSnapSuccessful(s) === true
      ).length;
      const successDenominator = evaluableSuccessSnaps.length;
      const successRate =
        successDenominator > 0 ? Number((successCount / successDenominator).toFixed(3)) : null;

      // Only generate an AVOID card if the opponent genuinely stopped this run concept on film (<= 2.5 ypc or <= 25% known success rate)
      if (avgYpc <= 2.5 || (successRate !== null && successRate <= 0.25)) {
        const cardId = `GP-AVOID-${String(cardIdCounter++).padStart(3, '0')}`;
        const snapIds = group.snaps.map((s) => s.snapId);

        const metricLineage: MetricLineage[] = [
          {
            metricId: `${cardId}-YPC`,
            metricName: 'Yards Per Carry',
            numerator: totalYards,
            denominator: group.snaps.length,
            computedValue: avgYpc,
            unit: 'YARDS_PER_PLAY',
            supportingSnapIds: snapIds
          }
        ];

        if (successRate !== null && successDenominator > 0) {
          metricLineage.push({
            metricId: `${cardId}-SR`,
            metricName: 'Run Success Rate',
            numerator: successCount,
            denominator: successDenominator,
            computedValue: successRate,
            unit: 'RATE',
            supportingSnapIds: evaluableSuccessSnaps.map((s) => s.snapId)
          });
        }

        const sampleEvidence = `${group.snaps.length} observed reps averaged ${avgYpc.toFixed(1)} ypc (${totalYards} total yds)`;
        const rateAndLift =
          successRate !== null
            ? `${(successRate * 100).toFixed(0)}% Success Rate (${successCount}/${successDenominator}) observed on film`
            : `Success Rate UNKNOWN (down/distance not identifiable on film)`;

        const candidateCard: GamePlanCard = {
          cardId,
          category: 'AVOID',
          title: `AVOID: ${group.runFamily} vs ${group.front} Front`,
          situation: `Run game vs ${group.front} Front`,
          triggerContext: `When defense aligns in ${group.front} front`,
          detectedBehavior: `Opponent ${group.front} front held ${group.runFamily} to ${avgYpc.toFixed(1)} ypc across ${group.snaps.length} reps.`,
          conflict:
            successRate !== null
              ? `${group.runFamily} into ${group.front} front produced unfavorable box leverage (${(successRate * 100).toFixed(0)}% success).`
              : `${group.runFamily} into ${group.front} front averaged ${avgYpc.toFixed(1)} ypc.`,
          sampleEvidence,
          rateAndLift,
          score: Math.min(95, Math.round(70 + (2.5 - Math.min(2.5, avgYpc)) * 10)),
          ourAttack: `Check out of ${group.runFamily} into perimeter run, RPO access, or play-action when ${group.front} is shown.`,
          expectedDefensiveAnswer: `Linebackers trigger downhill to fit ${group.runFamily} primary gaps.`,
          ourCounter: `Attack perimeter or second-level void vacated by downhill run fit.`,
          supportingSnapIds: snapIds,
          metricLineage,
          layers: {
            observed: `Opponent aligned in ${group.front} against ${group.runFamily} on snaps ${snapIds.join(', ')}.`,
            calculated: `${sampleEvidence} | ${rateAndLift}.`,
            tacticalInterpretation: `Interior/box fit consistently plugged primary ${group.runFamily} aiming points.`,
            genericFootballCounter: `Perimeter scheme (Pin & Pull / Outside Zone) or RPO conflict read.`,
            vqcRecommendation: `Package ${group.runFamily} with an automatic alert check when QB IDs ${group.front} pre-snap.`
          }
        };

        if (ClaimValidator.validateCardClaims(candidateCard, filteredSnaps, tendencies).valid) {
          avoidCards.push(candidateCard);
        }
      }
    }

    // 4. Generate Situational Call Sheet Sections using strictly identifiable weighted denominators (Section 55, P1-GP-02..04)
    const situations = [
      { key: '1ST', title: 'Early Down (1st & 10)' },
      { key: '2ND MEDIUM (3-6)', title: '2nd & Medium (3-6)' },
      { key: '2ND LONG (7-10)', title: '2nd & Long (7-10)' },
      { key: '3RD SHORT (1-2)', title: '3rd & Short (1-2)' },
      { key: '3RD MEDIUM (3-6)', title: '3rd & Medium (3-6)' },
      { key: '3RD LONG (7-10)', title: '3rd & Long (7-10)' },
      { key: 'RED ZONE', title: 'Red Zone (< 20 yd)' },
      { key: 'GOAL LINE', title: 'Goal Line (< 5 yd)' }
    ];

    const situationalSections: SituationalSection[] = [];

    for (const sit of situations) {
      const sitSnaps = filteredSnaps.filter((s) => {
        if (!GamePlanEngine.isEligibleAuditedSnap(s)) return false;
        if (sit.key === 'RED ZONE') return s.fieldZone === 'RED ZONE';
        if (sit.key === 'GOAL LINE') return s.fieldZone === 'GOAL LINE' || (s.yardLine !== null && s.yardLine <= 5);
        if (sit.key === '1ST') return s.downBucket === '1ST';
        return s.situationBucket === sit.key;
      });

      if (sitSnaps.length === 0) continue;

      // Identify top coverage & front using strictly identifiable weighted denominators!
      const covCounts = new Map<string, number>();
      let identifiableCovTotal = 0;
      const frontCounts = new Map<string, number>();
      let identifiableFrontTotal = 0;
      let blitzCount = 0;
      let identifiablePressureTotal = 0;

      for (const s of sitSnaps) {
        const w =
          typeof s.analyticsWeight === 'number' && s.analyticsWeight > 0 ? s.analyticsWeight : 1.0;
        if (s.coverage && s.coverage !== 'UNKNOWN') {
          covCounts.set(s.coverage, Number(((covCounts.get(s.coverage) || 0) + w).toFixed(2)));
          identifiableCovTotal = Number((identifiableCovTotal + w).toFixed(2));
        }
        if (s.front && s.front !== 'UNKNOWN') {
          frontCounts.set(s.front, Number(((frontCounts.get(s.front) || 0) + w).toFixed(2)));
          identifiableFrontTotal = Number((identifiableFrontTotal + w).toFixed(2));
        }
        if (s.pressureType && s.pressureType !== 'UNKNOWN') {
          identifiablePressureTotal = Number((identifiablePressureTotal + w).toFixed(2));
          if (s.pressureType !== 'NONE' && s.pressureType !== '4-MAN') {
            blitzCount = Number((blitzCount + w).toFixed(2));
          }
        }
      }

      let topCov = 'UNKNOWN (0 identifiable)';
      let maxCovCount = 0;
      for (const [c, n] of covCounts.entries()) {
        if (n > maxCovCount && identifiableCovTotal > 0) {
          maxCovCount = n;
          topCov = `${c} (${n}/${identifiableCovTotal}, ${((n / identifiableCovTotal) * 100).toFixed(0)}%)`;
        }
      }

      let topFront = 'UNKNOWN (0 identifiable)';
      let maxFrontCount = 0;
      for (const [f, n] of frontCounts.entries()) {
        if (n > maxFrontCount && identifiableFrontTotal > 0) {
          maxFrontCount = n;
          topFront = `${f} (${n}/${identifiableFrontTotal}, ${((n / identifiableFrontTotal) * 100).toFixed(0)}%)`;
        }
      }

      const blitzRateStr =
        identifiablePressureTotal > 0
          ? `${((blitzCount / identifiablePressureTotal) * 100).toFixed(0)}% (${blitzCount}/${identifiablePressureTotal})`
          : 'UNKNOWN (0 identifiable)';

      // Call sheet recommendation: clearly labeled as generic conceptual counter unless backed by a validated tendency
      const calls: SituationalSection['callSheetRecommendations'] = [];
      if (topCov.includes('COVER 3')) {
        calls.push({
          primaryPlay: '11P Flood / Sail Concept',
          concept: 'FLOOD / SAIL',
          targetDefender: 'Flat / Curl-Flat Defender',
          coachingPoint: `[Generic Football Concept vs ${topCov.split(' (')[0]}]: High-low the flat defender with a 3-level boundary/field flood.`,
          counterCheck: 'If flat defender carries intermediate out, take quick flat immediately.'
        });
        calls.push({
          primaryPlay: '11P 2x2 Dagger Concept',
          concept: 'DAGGER',
          targetDefender: 'Hook-to-Curl Defender',
          coachingPoint: `[Generic Football Concept vs ${topCov.split(' (')[0]}]: Clear-out seam vacates intermediate dig window.`,
          counterCheck: 'Underneath checkdown to RB check-release.'
        });
      } else if (topCov.includes('COVER 4') || topCov.includes('COVER 6')) {
        calls.push({
          primaryPlay: '11P Mills Post-Dig Concept',
          concept: 'MILLS',
          targetDefender: 'Quarters Safety',
          coachingPoint: `[Generic Football Concept vs ${topCov.split(' (')[0]}]: High-low the quarters safety reading #2 to #1.`,
          counterCheck: 'Take underneath dig or flat checkdown if safety stays deep.'
        });
      } else if (topCov.includes('COVER 0') || sit.key === 'GOAL LINE') {
        calls.push({
          primaryPlay: 'Heavy / Gap Scheme or Rub Concept',
          concept: 'GAP / RUB',
          targetDefender: 'Box Fit / Man Coverage Leverage',
          coachingPoint: '[Generic Football Concept]: Use gap-scheme angles or man-beater rub releases in tight territory.',
          counterCheck: 'Alert hot throw if unblocked edge pressure is shown.'
        });
      } else {
        calls.push({
          primaryPlay: '11P Spread Mesh / Spacing',
          concept: 'MESH',
          targetDefender: 'Underneath Coverage Defender',
          coachingPoint: `[Generic Football Concept — Base Coverage ${topCov}]: Horizontal stretch with high-percentage underneath reads.`,
          counterCheck: 'Throw shallow crosser or sit route vs zone.'
        });
      }

      situationalSections.push({
        situationKey: sit.key,
        title: sit.title,
        snapsCount: sitSnaps.length,
        baseCoverage: topCov,
        baseFront: topFront,
        pressureRate: blitzRateStr,
        callSheetRecommendations: calls
      });
    }

    return {
      attackCards,
      alertCards,
      avoidCards,
      situationalSections
    };
  }
}
