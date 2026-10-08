import { SnapMaster, TendencyRecord } from '../types/football';

export interface MetricLineage {
  metricId: string;
  metricName: string;
  numerator: number;
  denominator: number;
  conditionalRate?: number;
  baselineRate?: number;
  computedValue: number;
  unit: 'RATE' | 'YARDS_PER_PLAY' | 'VPS' | 'LIFT';
  supportingSnapIds: string[];
}

export interface ClaimValidationResult {
  valid: boolean;
  cardId: string;
  errors: string[];
}

const NUMERIC_CLAIM_REGEX = /(\d+(\.\d+)?\s*(%|ypc|yds\/play|x\s*lift|x\s*baseline|\/\s*\d+))/i;

/**
 * Section 29 & P1-12: ClaimValidator ensures no GamePlanCard or narrative statement
 * in any user-visible card field emits a numeric opponent-specific statistic
 * (rate, lift, ypc, success rate, sample ratio) without deterministic MetricLineage and supportingSnapIds.
 */
export class ClaimValidator {
  public static validateCardClaims(
    card: {
      cardId: string;
      title?: string;
      situation?: string;
      triggerContext?: string;
      detectedBehavior?: string;
      conflict?: string;
      sampleEvidence: string;
      rateAndLift: string;
      ourAttack?: string;
      expectedDefensiveAnswer?: string;
      ourCounter?: string;
      layers?: {
        observed?: string;
        calculated?: string;
        tacticalInterpretation?: string;
        genericFootballCounter?: string;
        vqcRecommendation?: string;
      };
      supportingSnapIds: string[];
      metricLineage?: MetricLineage[];
    },
    snaps?: SnapMaster[],
    _tendencies?: TendencyRecord[]
  ): ClaimValidationResult {
    const errors: string[] = [];
    const visibleStrings = [
      card.title,
      card.situation,
      card.triggerContext,
      card.detectedBehavior,
      card.conflict,
      card.sampleEvidence,
      card.rateAndLift,
      card.ourAttack,
      card.expectedDefensiveAnswer,
      card.ourCounter,
      card.layers?.observed,
      card.layers?.calculated,
      card.layers?.tacticalInterpretation,
      card.layers?.genericFootballCounter,
      card.layers?.vqcRecommendation
    ].filter(Boolean);

    const combinedText = visibleStrings.join(' ');
    const hasNumericClaim = NUMERIC_CLAIM_REGEX.test(combinedText);

    if (hasNumericClaim) {
      if (!card.supportingSnapIds || card.supportingSnapIds.length === 0) {
        errors.push(
          `Card ${card.cardId} contains numeric claim ("${combinedText.trim()}") without supportingSnapIds.`
        );
      }

      if (!card.metricLineage || card.metricLineage.length === 0) {
        errors.push(
          `Card ${card.cardId} contains numeric claim ("${combinedText.trim()}") without deterministic metricLineage.`
        );
      } else {
        for (const m of card.metricLineage) {
          if (m.denominator <= 0) {
            errors.push(`Metric ${m.metricId} on card ${card.cardId} has non-positive denominator (${m.denominator}).`);
          }
          if (!m.supportingSnapIds || m.supportingSnapIds.length === 0) {
            errors.push(`Metric ${m.metricId} on card ${card.cardId} has empty supportingSnapIds.`);
          }
          if (m.unit === 'LIFT') {
            if (typeof m.conditionalRate !== 'number' || typeof m.baselineRate !== 'number' || m.baselineRate <= 0) {
              errors.push(
                `Metric ${m.metricId} on card ${card.cardId} has unit=LIFT without valid conditionalRate/baselineRate.`
              );
            } else {
              const expectedLift = Number((m.conditionalRate / m.baselineRate).toFixed(2));
              if (Math.abs(expectedLift - m.computedValue) > 0.15) {
                errors.push(
                  `Metric ${m.metricId} on card ${card.cardId} claims lift=${m.computedValue} but conditionalRate/baselineRate=${expectedLift}.`
                );
              }
            }
          }
          if (m.unit === 'YARDS_PER_PLAY' && snaps && snaps.length > 0) {
            const matchedSnaps = snaps.filter(
              (s) => m.supportingSnapIds.includes(s.snapId) && typeof s.yardsGained === 'number'
            );
            if (matchedSnaps.length === 0) {
              errors.push(
                `Metric ${m.metricId} on card ${card.cardId} claims YARDS_PER_PLAY=${m.computedValue} but 0 supporting snaps have numeric yardsGained.`
              );
            } else {
              const actualTotalYards = matchedSnaps.reduce((sum, s) => sum + (s.yardsGained || 0), 0);
              const actualYpp = Number((actualTotalYards / matchedSnaps.length).toFixed(2));
              if (Math.abs(actualYpp - m.computedValue) > 0.15) {
                errors.push(
                  `Metric ${m.metricId} on card ${card.cardId} claims ${m.computedValue} ypc but deterministic calculation is ${actualYpp} ypc.`
                );
              }
            }
          }
        }

        // Verify every individual percentage, YPC, and lift claim in combinedText is backed by metricLineage (P1-12)
        const pctMatches = [...combinedText.matchAll(/(\d+(?:\.\d+)?)\s*%/gi)];
        for (const match of pctMatches) {
          const claimedPct = Number(match[1]);
          const backedByLineage = card.metricLineage.some((m) => {
            if (m.unit === 'RATE') {
              const rateAsPct = m.computedValue <= 1 ? m.computedValue * 100 : m.computedValue;
              return Math.abs(rateAsPct - claimedPct) <= 1.5;
            }
            if (m.unit === 'LIFT') {
              const condPct = typeof m.conditionalRate === 'number' ? m.conditionalRate * 100 : -999;
              const basePct = typeof m.baselineRate === 'number' ? m.baselineRate * 100 : -999;
              return Math.abs(condPct - claimedPct) <= 1.5 || Math.abs(basePct - claimedPct) <= 1.5;
            }
            return false;
          });
          if (!backedByLineage) {
            errors.push(
              `Card ${card.cardId} claims ${claimedPct}% in visible text without a matching RATE/LIFT entry in metricLineage.`
            );
          }
        }

        const ypcMatches = [...combinedText.matchAll(/(\d+(?:\.\d+)?)\s*(?:ypc|yds\/play)/gi)];
        for (const match of ypcMatches) {
          const claimedYpc = Number(match[1]);
          const backedByLineage = card.metricLineage.some(
            (m) => m.unit === 'YARDS_PER_PLAY' && Math.abs(m.computedValue - claimedYpc) <= 0.15
          );
          if (!backedByLineage) {
            errors.push(
              `Card ${card.cardId} claims ${claimedYpc} ypc in visible text without a matching YARDS_PER_PLAY entry in metricLineage.`
            );
          }
        }

        const liftMatches = [...combinedText.matchAll(/(\d+(?:\.\d+)?)\s*x\s*(?:lift|baseline)/gi)];
        for (const match of liftMatches) {
          const claimedLift = Number(match[1]);
          const backedByLineage = card.metricLineage.some(
            (m) => m.unit === 'LIFT' && Math.abs(m.computedValue - claimedLift) <= 0.15
          );
          if (!backedByLineage) {
            errors.push(
              `Card ${card.cardId} claims ${claimedLift}x lift in visible text without a matching LIFT entry in metricLineage.`
            );
          }
        }
      }
    }

    return {
      valid: errors.length === 0,
      cardId: card.cardId,
      errors
    };
  }
}
