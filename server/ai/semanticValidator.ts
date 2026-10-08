/**
 * VQC v6.2 — Deterministic American Football Semantic Validator
 * Audits AI and Snap classifications for football taxonomy contradictions,
 * camera-angle impossibility, and confidence inflation.
 */

import {
  ClassificationEvidenceMap,
  ConfidenceLevel,
  CoverageCall,
  FilmAngle,
  PassConcept,
  RunFamily,
  SafetyShell,
  SnapMaster
} from '../types/football';
import {
  canonicalFormationFamilyFromGeometry,
  canonicalFormationNameFromGeometry,
  geometryCountsMatchDistribution,
  reconcileFormationClassification
} from '../football/formationRules';

export interface SemanticValidationResult {
  isValid: boolean;
  warnings: string[];
  normalizedUpdates: Partial<SnapMaster>;
  adjustedEvidence?: ClassificationEvidenceMap;
}

const SPLIT_SAFETY_COVERAGES = new Set<CoverageCall>([
  'COVER 2',
  'TAMPA 2',
  'COVER 4 QUARTERS',
  'COVER 4 MOD',
  'COVER 4 MEG',
  '2-READ / PALMS',
  'COVER 6 / QQH'
]);

const DEEP_SECONDARY_COVERAGES = new Set<CoverageCall>([
  'COVER 2',
  'TAMPA 2',
  'COVER 3 SKY',
  'COVER 3 CLOUD',
  'COVER 3 BUZZ',
  'COVER 3 MATCH / RIP-LIZ',
  'COVER 4 QUARTERS',
  'COVER 4 MOD',
  'COVER 4 MEG',
  '2-READ / PALMS',
  'COVER 6 / QQH'
]);

export class SemanticValidator {
  /**
   * Validates football semantic consistency across playType, runFamily, passConcept,
   * shellPre, rotation, coverage, and filmAngle.
   */
  public static validateSnapClassifications(
    candidate: Partial<SnapMaster>,
    evidenceMap?: ClassificationEvidenceMap
  ): SemanticValidationResult {
    const warnings: string[] = [];
    const normalizedUpdates: Partial<SnapMaster> = {};
    const nextEvidence: ClassificationEvidenceMap | undefined = evidenceMap
      ? { ...evidenceMap }
      : undefined;

    const playType = candidate.playType || 'UNKNOWN';
    const runFamily = (candidate.runFamily || 'UNKNOWN') as RunFamily;
    const passConcept = (candidate.passConcept || 'UNKNOWN') as PassConcept;
    const shellPre = (candidate.shellPre || 'UNKNOWN') as SafetyShell;
    const rotation = (candidate.rotation || 'UNKNOWN').toUpperCase();
    const coverage = (candidate.coverage || 'UNKNOWN') as CoverageCall;
    const filmAngle = (candidate.filmAngle || 'UNKNOWN') as FilmAngle;

    // 0. VQC 7.1 Formation Geometry Gate — numeric alignment outranks descriptive labels.
    if (candidate.formationGeometry) {
      const geometry = candidate.formationGeometry;
      const countsKnown = geometry.eligibleLeft !== null && geometry.eligibleRight !== null;
      if (countsKnown && !geometryCountsMatchDistribution(geometry)) {
        warnings.push(
          `FORMATION_GEOMETRY_INVALID: eligible counts ${geometry.eligibleLeft}x${geometry.eligibleRight} do not match atSnapDistribution "${geometry.atSnapDistribution}". Formation normalized to UNKNOWN until recounted.`
        );
        normalizedUpdates.formationFamily = 'UNKNOWN';
        normalizedUpdates.formation = 'UNKNOWN';
        if (nextEvidence?.formationFamily) {
          nextEvidence.formationFamily = {
            ...nextEvidence.formationFamily,
            value: 'UNKNOWN',
            confidence: 'UNKNOWN',
            uncertaintyReason: 'Formation geometry count/distribution mismatch'
          };
        }
        if (nextEvidence?.formation) {
          nextEvidence.formation = {
            ...nextEvidence.formation,
            value: 'UNKNOWN',
            confidence: 'UNKNOWN',
            uncertaintyReason: 'Formation geometry count/distribution mismatch'
          };
        }
      } else {
        const formationCheck = reconcileFormationClassification({
          geometry,
          claimedFamily: candidate.formationFamily,
          claimedFormation: candidate.formation,
          claimedConfidence: nextEvidence?.formation?.confidence
        });
        warnings.push(...formationCheck.warnings);
        const canonicalFamily = canonicalFormationFamilyFromGeometry(geometry);
        const canonicalFormation = canonicalFormationNameFromGeometry(geometry);
        if (canonicalFamily !== 'UNKNOWN') {
          normalizedUpdates.formationFamily = canonicalFamily;
          if (canonicalFormation !== 'UNKNOWN') normalizedUpdates.formation = canonicalFormation;
          if (nextEvidence?.formationFamily) {
            nextEvidence.formationFamily = {
              ...nextEvidence.formationFamily,
              value: canonicalFamily,
              confidence: formationCheck.confidence,
              uncertaintyReason: formationCheck.conflict
                ? 'Normalized from at-snap numeric formation geometry'
                : nextEvidence.formationFamily.uncertaintyReason
            };
          }
          if (nextEvidence?.formation) {
            nextEvidence.formation = {
              ...nextEvidence.formation,
              value: canonicalFormation,
              confidence: formationCheck.confidence,
              uncertaintyReason: formationCheck.conflict
                ? 'Normalized from at-snap numeric formation geometry'
                : nextEvidence.formation.uncertaintyReason
            };
          }
        }
      }
    }

    // 0b. EMPTY is a backfield alignment, not a personnel package.
    if (candidate.offensivePersonnel === 'EMPTY') {
      warnings.push('PERSONNEL_TAXONOMY_CONFLICT: EMPTY describes backfield occupancy, not offensive personnel. Personnel normalized to UNKNOWN.');
      normalizedUpdates.offensivePersonnel = 'UNKNOWN';
      if (nextEvidence?.offensivePersonnel) {
        nextEvidence.offensivePersonnel = {
          ...nextEvidence.offensivePersonnel,
          value: 'UNKNOWN',
          confidence: 'UNKNOWN',
          uncertaintyReason: 'EMPTY is not a personnel grouping'
        };
      }
    }
    if (candidate.formationGeometry?.emptyBackfield === true && candidate.backfield !== 'EMPTY') {
      normalizedUpdates.backfield = 'EMPTY';
      warnings.push('BACKFIELD_NORMALIZATION: formation geometry shows no eligible back in the backfield; backfield normalized to EMPTY.');
    }

    // 1. RUN playType cannot have a specific PassConcept (e.g. DAGGER)
    if (playType === 'RUN' && passConcept !== 'UNKNOWN') {
      warnings.push(
        `SEMANTIC_CONFLICT: playType is RUN but passConcept was "${passConcept}". Normalized passConcept to UNKNOWN.`
      );
      normalizedUpdates.passConcept = 'UNKNOWN';
      if (nextEvidence?.passConcept) {
        nextEvidence.passConcept = {
          ...nextEvidence.passConcept,
          value: 'UNKNOWN',
          confidence: 'UNKNOWN',
          uncertaintyReason: 'Normalized to UNKNOWN because playType is RUN'
        };
      }
    }

    if (playType === 'RUN' && candidate.protection && candidate.protection !== 'UNKNOWN') {
      warnings.push(`SEMANTIC_CONFLICT: playType is RUN but pass protection was "${candidate.protection}". Normalized protection to UNKNOWN.`);
      normalizedUpdates.protection = 'UNKNOWN';
      if (nextEvidence?.protection) {
        nextEvidence.protection = {
          ...nextEvidence.protection,
          value: 'UNKNOWN',
          confidence: 'UNKNOWN',
          uncertaintyReason: 'Pass-protection classification is not applicable to pure RUN playType'
        };
      }
    }

    // 2. Pure PASS playType cannot have a specific RunFamily (unless RPO)
    if (playType === 'PASS' && runFamily !== 'UNKNOWN') {
      warnings.push(
        `SEMANTIC_CONFLICT: playType is PASS but runFamily was "${runFamily}". Normalized runFamily to UNKNOWN.`
      );
      normalizedUpdates.runFamily = 'UNKNOWN';
      if (nextEvidence?.runConcept) {
        nextEvidence.runConcept = {
          ...nextEvidence.runConcept,
          value: 'UNKNOWN',
          confidence: 'UNKNOWN',
          uncertaintyReason: 'Normalized to UNKNOWN because playType is PASS'
        };
      }
    }

    // 3. Split-safety / 2-High coverage (e.g. COVER 6 / QQH, COVER 4, COVER 2) with 0-HIGH pre-snap shell and no rotation
    const hasPostSnapRotation =
      rotation !== 'UNKNOWN' &&
      rotation !== 'NONE' &&
      rotation !== 'STATIC' &&
      rotation.trim().length > 0;

    if (SPLIT_SAFETY_COVERAGES.has(coverage) && shellPre === '0-HIGH' && !hasPostSnapRotation) {
      warnings.push(
        `SEMANTIC_CONFLICT: Split-safety coverage "${coverage}" claimed with 0-HIGH pre-snap shell and no post-snap rotation ("${candidate.rotation || 'NONE'}"). Lowering coverage confidence.`
      );
      if (
        candidate.tacticalConfidence === 'CONFIRMED' ||
        candidate.tacticalConfidence === 'HIGH' ||
        candidate.tacticalConfidence === 'MEDIUM'
      ) {
        normalizedUpdates.tacticalConfidence = 'LOW';
      }
      if (nextEvidence?.coverage) {
        nextEvidence.coverage = {
          ...nextEvidence.coverage,
          confidence: 'LOW',
          uncertaintyReason: `0-HIGH pre-snap shell without rotation conflicts with ${coverage}`
        };
      }
    }

    // 4. Cover 0 claimed from 2-HIGH pre-snap shell without rotation
    if (coverage === 'COVER 0' && shellPre === '2-HIGH' && !hasPostSnapRotation) {
      warnings.push(
        `SEMANTIC_CONFLICT: "COVER 0" claimed from 2-HIGH pre-snap shell without post-snap safety rotation. Lowering coverage confidence.`
      );
      normalizedUpdates.tacticalConfidence = 'LOW';
      if (nextEvidence?.coverage) {
        nextEvidence.coverage = {
          ...nextEvidence.coverage,
          confidence: 'LOW',
          uncertaintyReason: '2-HIGH pre-snap shell without rotation conflicts with COVER 0'
        };
      }
    }

    // 5. Camera limitation check: ENDZONE or CROPPED angle claiming HIGH/CONFIRMED deep secondary coverage
    if (
      (filmAngle === 'ENDZONE' || filmAngle === 'CROPPED') &&
      DEEP_SECONDARY_COVERAGES.has(coverage)
    ) {
      const covConf =
        nextEvidence?.coverage?.confidence ||
        candidate.tacticalConfidence ||
        candidate.finalConfidence ||
        'UNKNOWN';
      if (covConf === 'CONFIRMED' || covConf === 'HIGH') {
        warnings.push(
          `CAMERA_LIMITATION: Deep coverage "${coverage}" cannot be "${covConf}" from ${filmAngle} angle. Capped coverage confidence at LOW.`
        );
        normalizedUpdates.tacticalConfidence = 'LOW';
        if (nextEvidence?.coverage) {
          nextEvidence.coverage = {
            ...nextEvidence.coverage,
            confidence: 'LOW',
            uncertaintyReason: `Capped due to ${filmAngle} camera angle`
          };
        }
      }
    }

    // 6. Front/technique sanity checks — lower confidence instead of inventing a front.
    const techString = String(candidate.dlTechniques || '').toLowerCase();
    if (candidate.front === 'TITE' && techString && techString !== 'unknown') {
      const has4i = techString.includes('4i');
      const hasZero = /(^|[^0-9])0([^0-9]|$)/.test(techString);
      if (!has4i || !hasZero) {
        warnings.push(
          `FRONT_TECHNIQUE_CONFLICT: TITE front claimed but DL techniques "${candidate.dlTechniques}" do not visibly support a 4i-0-4i-type interior structure.`
        );
        if (nextEvidence?.front) {
          nextEvidence.front = {
            ...nextEvidence.front,
            confidence: 'LOW',
            uncertaintyReason: 'Tite label conflicts with recorded DL techniques'
          };
        }
      }
    }

    if ((candidate.front === 'OVER' || candidate.front === 'UNDER') && (!candidate.strength || candidate.strength === 'UNKNOWN')) {
      const frontConf = nextEvidence?.front?.confidence;
      if (frontConf === 'CONFIRMED' || frontConf === 'HIGH') {
        warnings.push(
          `FRONT_STRENGTH_LIMITATION: ${candidate.front} requires an offensive strength reference; strength is UNKNOWN, so front confidence is capped at MEDIUM.`
        );
        if (nextEvidence?.front) {
          nextEvidence.front = {
            ...nextEvidence.front,
            confidence: 'MEDIUM',
            uncertaintyReason: 'Offensive strength not established for Over/Under label'
          };
        }
      }
    }

    // 7. Actual rusher-count sanity. CREEPER/SIM PRESSURE are structural labels and are not overwritten by count alone.
    if (typeof candidate.pressureCount === 'number') {
      if (candidate.pressureType === '4-MAN' && candidate.pressureCount !== 4) {
        warnings.push(`PRESSURE_COUNT_CONFLICT: pressureType=4-MAN but ${candidate.pressureCount} actual rushers recorded.`);
        if (nextEvidence?.pressure) nextEvidence.pressure = { ...nextEvidence.pressure, confidence: 'LOW', uncertaintyReason: 'Pressure type/rusher count conflict' };
      }
      if (candidate.pressureType === '5-MAN' && candidate.pressureCount !== 5) {
        warnings.push(`PRESSURE_COUNT_CONFLICT: pressureType=5-MAN but ${candidate.pressureCount} actual rushers recorded.`);
        if (nextEvidence?.pressure) nextEvidence.pressure = { ...nextEvidence.pressure, confidence: 'LOW', uncertaintyReason: 'Pressure type/rusher count conflict' };
      }
      if (candidate.pressureType === '6+' && candidate.pressureCount < 6) {
        warnings.push(`PRESSURE_COUNT_CONFLICT: pressureType=6+ but only ${candidate.pressureCount} actual rushers recorded.`);
        if (nextEvidence?.pressure) nextEvidence.pressure = { ...nextEvidence.pressure, confidence: 'LOW', uncertaintyReason: 'Pressure type/rusher count conflict' };
      }
    }

    // 8. Formation-verifier contested state is a hard confidence cap for formation dimensions.
    if (candidate.formationVerification?.status === 'CONTESTED' || candidate.formationVerification?.status === 'UNVERIFIED') {
      normalizedUpdates.formationFamily = 'UNKNOWN';
      normalizedUpdates.formation = 'UNKNOWN';
      warnings.push('FORMATION_VERIFICATION_UNRESOLVED: independent Formation Verifier did not confirm the formation; formation fields normalized to UNKNOWN.');
      if (nextEvidence?.formationFamily) nextEvidence.formationFamily = { ...nextEvidence.formationFamily, value: 'UNKNOWN', confidence: 'UNKNOWN', uncertaintyReason: 'Independent formation verification unresolved' };
      if (nextEvidence?.formation) nextEvidence.formation = { ...nextEvidence.formation, value: 'UNKNOWN', confidence: 'UNKNOWN', uncertaintyReason: 'Independent formation verification unresolved' };
    }

    // 9. Normalize coverage family from a supported specific coverage call.
    if (coverage !== 'UNKNOWN') {
      let family = 'UNKNOWN';
      if (coverage.startsWith('COVER 0')) family = 'COVER 0';
      else if (coverage.startsWith('COVER 1')) family = 'COVER 1';
      else if (coverage === 'COVER 2' || coverage === 'TAMPA 2') family = 'COVER 2';
      else if (coverage.startsWith('COVER 3')) family = 'COVER 3';
      else if (coverage.startsWith('COVER 4') || coverage === '2-READ / PALMS') family = 'COVER 4 / MATCH';
      else if (coverage === 'COVER 6 / QQH') family = 'COVER 6';
      if (family !== 'UNKNOWN') normalizedUpdates.coverageFamily = family;
    }

    // 10. Enforce that any UNKNOWN value in classificationEvidence has confidence = UNKNOWN
    if (nextEvidence) {
      for (const [key, fieldEv] of Object.entries(nextEvidence)) {
        if (
          fieldEv &&
          (!fieldEv.value || fieldEv.value.toUpperCase() === 'UNKNOWN') &&
          fieldEv.confidence !== 'UNKNOWN'
        ) {
          warnings.push(
            `CONFIDENCE_NORMALIZATION: Field "${key}" has value UNKNOWN; normalized confidence from ${fieldEv.confidence} to UNKNOWN.`
          );
          (nextEvidence as any)[key] = {
            ...fieldEv,
            value: 'UNKNOWN',
            confidence: 'UNKNOWN' as ConfidenceLevel
          };
        }
      }
    }

    return {
      isValid: warnings.length === 0,
      warnings,
      normalizedUpdates,
      adjustedEvidence: nextEvidence
    };
  }
}
