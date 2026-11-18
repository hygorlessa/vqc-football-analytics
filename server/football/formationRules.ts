import type {
  ConfidenceLevel,
  FormationGeometry,
  FormationVerificationStatus,
  ReceiverDistribution
} from '../types/football';

export interface FormationReconciliation {
  canonicalFamily: string;
  canonicalFormation: string;
  conflict: boolean;
  warnings: string[];
  status: FormationVerificationStatus;
  confidence: ConfidenceLevel;
}

export type FormationGeometryIssueCode =
  | 'MISSING_GEOMETRY'
  | 'INVALID_CLASSIFICATION_MOMENT'
  | 'MISSING_DISTRIBUTION'
  | 'MISSING_ELIGIBLE_COUNTS'
  | 'DISTRIBUTION_COUNT_MISMATCH'
  | 'MISSING_BACKFIELD_COUNT'
  | 'ELIGIBLE_TOTAL_MISMATCH'
  | 'MISSING_BACKFIELD_STATE'
  | 'EMPTY_BACKFIELD_CONFLICT'
  | 'INVALID_SIDE_COMPONENT'
  | 'SIDE_COMPONENT_MISMATCH'
  | 'TRIPS_SIDE_MISMATCH'
  | 'MISSING_FRAME_EVIDENCE'
  | 'INVALID_FRAME_EVIDENCE';

export interface FormationGeometryAssessment {
  classifiable: boolean;
  issues: FormationGeometryIssueCode[];
  outsideEligibleCount: number | null;
  totalNonQbEligibles: number | null;
}

const normalizeDistribution = (value?: string | null): ReceiverDistribution => {
  const raw = String(value || 'UNKNOWN').toUpperCase().replace(/\s+/g, '');
  const allowed = new Set<ReceiverDistribution>([
    '0X3', '3X0', '0X4', '4X0', '0X5', '5X0', '1X1', '1X2', '2X1', '1X3', '3X1',
    '2X2', '2X3', '3X2', '1X4', '4X1', 'UNKNOWN'
  ]);
  return allowed.has(raw as ReceiverDistribution) ? (raw as ReceiverDistribution) : 'UNKNOWN';
};

const knownCount = (value: unknown, maximum: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= maximum;

/**
 * Audits the at-snap census without using personnel as an alignment shortcut.
 * The five non-QB skill eligibles must be accounted for exactly once across
 * offense-left, offense-right, and the backfield.
 */
export function assessFormationGeometry(
  geometry?: Partial<FormationGeometry> | null
): FormationGeometryAssessment {
  if (!geometry) {
    return {
      classifiable: false,
      issues: ['MISSING_GEOMETRY'],
      outsideEligibleCount: null,
      totalNonQbEligibles: null
    };
  }

  const issues: FormationGeometryIssueCode[] = [];
  const distribution = normalizeDistribution(geometry.atSnapDistribution);
  const leftKnown = knownCount(geometry.eligibleLeft, 5);
  const rightKnown = knownCount(geometry.eligibleRight, 5);
  const backfieldKnown = knownCount(geometry.backfieldEligibleCount, 3);

  if (geometry.classificationMoment !== 'AT_SNAP') issues.push('INVALID_CLASSIFICATION_MOMENT');
  if (distribution === 'UNKNOWN') issues.push('MISSING_DISTRIBUTION');
  if (!leftKnown || !rightKnown) issues.push('MISSING_ELIGIBLE_COUNTS');

  const outsideEligibleCount = leftKnown && rightKnown
    ? geometry.eligibleLeft! + geometry.eligibleRight!
    : null;
  if (
    outsideEligibleCount !== null &&
    distribution !== 'UNKNOWN' &&
    distribution !== `${geometry.eligibleLeft}X${geometry.eligibleRight}`
  ) {
    issues.push('DISTRIBUTION_COUNT_MISMATCH');
  }

  if (!backfieldKnown) issues.push('MISSING_BACKFIELD_COUNT');
  const totalNonQbEligibles = outsideEligibleCount !== null && backfieldKnown
    ? outsideEligibleCount + geometry.backfieldEligibleCount!
    : null;
  if (totalNonQbEligibles !== null && totalNonQbEligibles !== 5) {
    issues.push('ELIGIBLE_TOTAL_MISMATCH');
  }

  if (typeof geometry.emptyBackfield !== 'boolean') {
    issues.push('MISSING_BACKFIELD_STATE');
  } else if (
    backfieldKnown &&
    ((geometry.emptyBackfield && geometry.backfieldEligibleCount !== 0) ||
      (!geometry.emptyBackfield && geometry.backfieldEligibleCount === 0))
  ) {
    issues.push('EMPTY_BACKFIELD_CONFLICT');
  }

  const sideComponents: Array<[unknown, number, unknown, number, number | null]> = [
    [geometry.attachedEligibleLeft, 3, geometry.detachedEligibleLeft, 5, leftKnown ? geometry.eligibleLeft! : null],
    [geometry.attachedEligibleRight, 3, geometry.detachedEligibleRight, 5, rightKnown ? geometry.eligibleRight! : null]
  ];
  if (sideComponents.some(([attached, attachedMax, detached, detachedMax]) =>
    (attached !== undefined && attached !== null && !knownCount(attached, attachedMax)) ||
    (detached !== undefined && detached !== null && !knownCount(detached, detachedMax))
  )) {
    issues.push('INVALID_SIDE_COMPONENT');
  }
  if (sideComponents.some(([attached, attachedMax, detached, detachedMax, sideTotal]) =>
    knownCount(attached, attachedMax) && knownCount(detached, detachedMax) && sideTotal !== null && attached + detached !== sideTotal
  )) {
    issues.push('SIDE_COMPONENT_MISMATCH');
  }

  const expectedTripsSide = distribution === '3X1' || distribution === '3X0'
    ? 'LEFT'
    : distribution === '1X3' || distribution === '0X3'
    ? 'RIGHT'
    : null;
  if (
    expectedTripsSide &&
    geometry.tripsSide !== undefined &&
    geometry.tripsSide !== 'UNKNOWN' &&
    geometry.tripsSide !== expectedTripsSide
  ) {
    issues.push('TRIPS_SIDE_MISMATCH');
  } else if (
    !expectedTripsSide &&
    (geometry.tripsSide === 'LEFT' || geometry.tripsSide === 'RIGHT')
  ) {
    issues.push('TRIPS_SIDE_MISMATCH');
  }

  if (!Array.isArray(geometry.evidenceFrameIndices) || geometry.evidenceFrameIndices.length === 0) {
    issues.push('MISSING_FRAME_EVIDENCE');
  } else if (!geometry.evidenceFrameIndices.every((index) =>
    Number.isInteger(index) && index >= 0 && index <= 20
  )) {
    issues.push('INVALID_FRAME_EVIDENCE');
  }

  return {
    classifiable: issues.length === 0,
    issues,
    outsideEligibleCount,
    totalNonQbEligibles
  };
}

export function canonicalFormationFamilyFromGeometry(geometry?: Partial<FormationGeometry> | null): string {
  if (!geometry) return 'UNKNOWN';
  const distribution = normalizeDistribution(geometry.atSnapDistribution);
  if (geometry.emptyBackfield === true) {
    if (distribution === 'UNKNOWN') return 'EMPTY';
    return 'EMPTY';
  }
  if (distribution === '3X1' || distribution === '1X3' || distribution === '3X0' || distribution === '0X3') return 'TRIPS';
  if (distribution === '2X2') return 'DOUBLES / 2x2';
  if (distribution === '2X1' || distribution === '1X2') return '2x1 / 1x2';
  if (distribution === '1X1') return 'BALANCED / 1x1';
  if (
    distribution === '4X0' || distribution === '0X4' ||
    distribution === '4X1' || distribution === '1X4'
  ) return 'QUADS / 4x1';
  return 'UNKNOWN';
}

export function canonicalFormationNameFromGeometry(geometry?: Partial<FormationGeometry> | null): string {
  if (!geometry) return 'UNKNOWN';
  const family = canonicalFormationFamilyFromGeometry(geometry);
  const distribution = normalizeDistribution(geometry.atSnapDistribution);
  const presentation = geometry.presentation && geometry.presentation !== 'UNKNOWN' && geometry.presentation !== 'NORMAL'
    ? ` — ${geometry.presentation}`
    : '';

  if (family === 'TRIPS') {
    const expectedSide = distribution === '3X1' || distribution === '3X0'
      ? 'LEFT'
      : distribution === '1X3' || distribution === '0X3'
      ? 'RIGHT'
      : null;
    const side = geometry.tripsSide === expectedSide ? geometry.tripsSide : 'UNKNOWN';
    return side !== 'UNKNOWN'
      ? `TRIPS ${side}${presentation}`
      : `TRIPS${presentation}`;
  }
  if (family === 'DOUBLES / 2x2') return `DOUBLES / 2x2${presentation}`;
  if (family === '2x1 / 1x2') return `${distribution.replace('X', 'x')}${presentation}`;
  if (family === 'BALANCED / 1x1') return `BALANCED / 1x1${presentation}`;
  if (family === 'EMPTY') {
    if (distribution !== 'UNKNOWN') {
      const overloadedSide = ['3X2', '4X1', '5X0'].includes(distribution) ? 'LEFT' : ['2X3', '1X4', '0X5'].includes(distribution) ? 'RIGHT' : '';
      return `EMPTY ${distribution.replace('X', 'x')}${overloadedSide ? ` ${overloadedSide}` : ''}${presentation}`;
    }
    return `EMPTY${presentation}`;
  }
  if (family === 'QUADS / 4x1') {
    const side = ['4X0', '4X1'].includes(distribution) ? 'LEFT' : ['0X4', '1X4'].includes(distribution) ? 'RIGHT' : '';
    return side ? `QUADS ${side}${presentation}` : `QUADS${presentation}`;
  }
  return 'UNKNOWN';
}

function containsTripsLabel(value?: string | null): boolean {
  const v = String(value || '').toUpperCase();
  return v.includes('TRIPS') || v.includes('3X1') || v.includes('3 x 1') ||
    v.includes('3X0') || v.includes('3 x 0') || v.includes('0X3') || v.includes('0 x 3');
}

function containsDoublesLabel(value?: string | null): boolean {
  const v = String(value || '').toUpperCase();
  return v.includes('2X2') || v.includes('2 x 2') || v.includes('DOUBLES');
}

export function isCompatibleFormationNomenclature(
  claimedFamily: string | null | undefined,
  canonicalFamily: string,
  distribution: string
): boolean {
  if (!claimedFamily) return false;
  const c = claimedFamily.toUpperCase().trim();
  const fam = canonicalFamily.toUpperCase().trim();
  if (c === fam || c.includes(fam) || fam.includes(c)) return true;

  // 2x2 Geometry allows SPREAD, DOUBLES, 2x2, ACE (12P), SLOT
  if (distribution === '2X2' || fam.includes('DOUBLES')) {
    if (
      c === 'SPREAD' || c.startsWith('SPREAD') || c === '2 SPREAD' ||
      c.startsWith('2 SPREAD ') || c.includes('2X2') || c === 'ACE' || c === 'SLOT'
    ) {
      return true;
    }
  }

  // 3x1 Geometry allows TRIPS, TREY (Y-Trips), TRIO, BUNCH, STACK
  if (distribution === '3X1' || distribution === '1X3' || fam.includes('TRIPS')) {
    if (c.includes('TRIPS') || c === 'TREY' || c === 'TRIO' || c === 'BUNCH' || c === 'STACK' || c === 'Y-TRIPS') {
      return true;
    }
  }

  // Empty Backfield allows EMPTY, 5-WIDE
  if (fam.includes('EMPTY')) {
    if (c.includes('EMPTY') || c.includes('5-WIDE')) {
      return true;
    }
  }

  // Heavy / 2-Back allows HEAVY, I-FORMATION, PRO, SPLIT-BACKS
  if (fam.includes('HEAVY') || fam.includes('2-BACK') || fam.includes('BALANCED')) {
    if (c.includes('I-FORM') || c.includes('PRO') || c.includes('HEAVY') || c.includes('SPLIT')) {
      return true;
    }
  }

  return false;
}

export function reconcileFormationClassification(params: {
  geometry?: FormationGeometry | null;
  claimedFamily?: string | null;
  claimedFormation?: string | null;
  claimedConfidence?: ConfidenceLevel;
}): FormationReconciliation {
  const { geometry, claimedFamily, claimedFormation } = params;
  const warnings: string[] = [];
  const canonicalFamily = canonicalFormationFamilyFromGeometry(geometry);
  const canonicalFormation = canonicalFormationNameFromGeometry(geometry);
  const distribution = normalizeDistribution(geometry?.atSnapDistribution);
  const claimedText = `${claimedFamily || ''} ${claimedFormation || ''}`.toUpperCase();

  let conflict = false;
  if (canonicalFamily !== 'UNKNOWN') {
    if (canonicalFamily === 'TRIPS' && (containsDoublesLabel(claimedText) || claimedText.includes('SPREAD'))) {
      conflict = true;
      warnings.push(`FORMATION_GEOMETRY_CONFLICT: ${distribution.replace('X', 'x')} geometry is TRIPS, not Spread/2x2.`);
    } else if (canonicalFamily === 'DOUBLES / 2x2' && containsTripsLabel(claimedText)) {
      conflict = true;
      warnings.push('FORMATION_GEOMETRY_CONFLICT: 2x2 geometry is DOUBLES / 2x2, not Trips.');
    } else if ((canonicalFamily === '2x1 / 1x2' || canonicalFamily === 'BALANCED / 1x1') && (containsTripsLabel(claimedText) || containsDoublesLabel(claimedText))) {
      conflict = true;
      warnings.push(`FORMATION_GEOMETRY_CONFLICT: ${distribution.replace('X', 'x')} geometry does not support the claimed Trips/2x2 family.`);
    } else if (claimedFamily && claimedFamily !== 'UNKNOWN') {
      const normalizedClaim = claimedFamily.toUpperCase();
      const canonicalUpper = canonicalFamily.toUpperCase();
      if (!canonicalUpper.includes(normalizedClaim) && !normalizedClaim.includes(canonicalUpper)) {
        if (!isCompatibleFormationNomenclature(claimedFamily, canonicalFamily, distribution)) {
          // Spread is explicitly invalid when claimed on non-2x2 geometry (e.g. 3x1 or 2x1)
          if (normalizedClaim.includes('SPREAD')) {
            conflict = true;
            warnings.push(`FORMATION_FAMILY_NORMALIZED: "${claimedFamily}" replaced by geometry-derived "${canonicalFamily}".`);
          }
        }
      }
    }
  }

  const geometryConfidence = geometry?.confidence || 'UNKNOWN';
  const confidence: ConfidenceLevel = canonicalFamily === 'UNKNOWN'
    ? 'UNKNOWN'
    : geometryConfidence === 'CONFIRMED'
    ? 'HIGH'
    : geometryConfidence;

  const status: FormationVerificationStatus = canonicalFamily === 'UNKNOWN'
    ? 'CONTESTED'
    : conflict
    ? 'CORRECTED'
    : 'VERIFIED';

  return {
    canonicalFamily: canonicalFamily !== 'UNKNOWN' ? canonicalFamily : String(claimedFamily || 'UNKNOWN'),
    canonicalFormation: canonicalFormation !== 'UNKNOWN' ? canonicalFormation : String(claimedFormation || 'UNKNOWN'),
    conflict,
    warnings,
    status,
    confidence
  };
}

export function geometryCountsMatchDistribution(geometry?: FormationGeometry | null): boolean {
  if (!geometry) return false;
  if (geometry.eligibleLeft === null || geometry.eligibleRight === null) return false;
  const expected = `${geometry.eligibleLeft}X${geometry.eligibleRight}` as ReceiverDistribution;
  return normalizeDistribution(geometry.atSnapDistribution) === expected;
}

export type FormationGeometryComparisonStatus = 'AGREE' | 'DISAGREE' | 'INDETERMINATE';

export interface FormationGeometryComparison {
  status: FormationGeometryComparisonStatus;
  reasons: string[];
}

const isTripsDistribution = (distribution: ReceiverDistribution): boolean =>
  distribution === '3X1' || distribution === '1X3' ||
  distribution === '3X0' || distribution === '0X3';

/** Compares independent at-snap censuses, including orientation within a family. */
export function compareFormationGeometries(
  left?: FormationGeometry | null,
  right?: FormationGeometry | null
): FormationGeometryComparison {
  const leftAssessment = assessFormationGeometry(left);
  const rightAssessment = assessFormationGeometry(right);
  if (!leftAssessment.classifiable || !rightAssessment.classifiable || !left || !right) {
    return {
      status: 'INDETERMINATE',
      reasons: [
        ...leftAssessment.issues.map((issue) => `LEFT_${issue}`),
        ...rightAssessment.issues.map((issue) => `RIGHT_${issue}`)
      ]
    };
  }

  const leftDistribution = normalizeDistribution(left.atSnapDistribution);
  const rightDistribution = normalizeDistribution(right.atSnapDistribution);
  const disagreements: string[] = [];
  if (leftDistribution !== rightDistribution) disagreements.push('DISTRIBUTION_MISMATCH');
  if (left.backfieldEligibleCount !== right.backfieldEligibleCount) disagreements.push('BACKFIELD_COUNT_MISMATCH');
  if (left.emptyBackfield !== right.emptyBackfield) disagreements.push('EMPTY_STATE_MISMATCH');

  for (const field of [
    'attachedEligibleLeft',
    'attachedEligibleRight',
    'detachedEligibleLeft',
    'detachedEligibleRight'
  ] as const) {
    const leftValue = left[field];
    const rightValue = right[field];
    if (leftValue !== null && rightValue !== null && leftValue !== rightValue) {
      disagreements.push(`${field.toUpperCase()}_MISMATCH`);
    }
  }

  if (disagreements.length > 0) return { status: 'DISAGREE', reasons: disagreements };

  if (isTripsDistribution(leftDistribution)) {
    if (
      (left.tripsSide !== 'LEFT' && left.tripsSide !== 'RIGHT') ||
      (right.tripsSide !== 'LEFT' && right.tripsSide !== 'RIGHT')
    ) {
      return { status: 'INDETERMINATE', reasons: ['TRIPS_SIDE_UNRESOLVED'] };
    }
    if (left.tripsSide !== right.tripsSide) {
      return { status: 'DISAGREE', reasons: ['TRIPS_SIDE_MISMATCH'] };
    }
  }

  return { status: 'AGREE', reasons: [] };
}

export interface FormationVerificationDecision {
  status: FormationVerificationStatus;
  canonicalFamily: string;
  canonicalFormation: string;
  agreesWithTagger: boolean;
  comparison: FormationGeometryComparison;
  issues: string[];
}

const isAttachmentSplitReason = (reason: string): boolean => /^(ATTACHED|DETACHED)ELIGIBLE(LEFT|RIGHT)_MISMATCH$/.test(reason);

/** Deterministic verifier decision shared by runtime integration and tests. */
export function decideFormationVerification(params: {
  verifierGeometry: FormationGeometry;
  taggerGeometry?: FormationGeometry | null;
  modelStatus: FormationVerificationStatus;
}): FormationVerificationDecision {
  const verifierAssessment = assessFormationGeometry(params.verifierGeometry);
  const taggerAssessment = assessFormationGeometry(params.taggerGeometry);
  const canonicalFamily = verifierAssessment.classifiable
    ? canonicalFormationFamilyFromGeometry(params.verifierGeometry)
    : 'UNKNOWN';
  const canonicalFormation = verifierAssessment.classifiable
    ? canonicalFormationNameFromGeometry(params.verifierGeometry)
    : 'UNKNOWN';
  const comparison = compareFormationGeometries(params.verifierGeometry, params.taggerGeometry);
  const issues = verifierAssessment.issues.map((issue) => `VERIFIER_${issue}`);
  let status = params.modelStatus;

  if (
    !verifierAssessment.classifiable ||
    canonicalFamily === 'UNKNOWN' ||
    params.verifierGeometry.confidence === 'LOW' ||
    params.verifierGeometry.confidence === 'UNKNOWN'
  ) {
    status = 'CONTESTED';
  } else if (!taggerAssessment.classifiable) {
    status = params.verifierGeometry.confidence === 'HIGH' || params.verifierGeometry.confidence === 'CONFIRMED'
      ? 'CORRECTED'
      : 'CONTESTED';
    issues.push(...taggerAssessment.issues.map((issue) => `TAGGER_${issue}`));
  } else if (comparison.status === 'DISAGREE' && comparison.reasons.every(isAttachmentSplitReason)) {
    // Same distribution, backfield, trips side and family; the readers only differ on whether one receiver is attached to
    // the line or split just off it. That changes a coach's nomenclature at most, not the formation, so it is noted and
    // does not contest the formation.
    status = status === 'UNVERIFIED' ? 'VERIFIED' : status;
    issues.push(`MINOR_ATTACHMENT_SPLIT_DIFFERENCE: ${comparison.reasons.join(', ')} (formation structure agrees).`);
  } else if (comparison.status === 'DISAGREE') {
    // Two independent AI censuses that disagree are two hypotheses, not a correction: neither one overrides the
    // other. A coach decides (confirmation or T=0 marking); the Film Tagger's labels stay until then.
    status = 'CONTESTED';
    issues.push(...comparison.reasons);
  } else if (status === 'UNVERIFIED') {
    status = 'VERIFIED';
  }

  const structurallyAgrees = comparison.status === 'AGREE' ||
    (comparison.status === 'DISAGREE' && comparison.reasons.every(isAttachmentSplitReason));
  return {
    status,
    canonicalFamily,
    canonicalFormation,
    agreesWithTagger: status === 'VERIFIED' && structurallyAgrees,
    comparison,
    issues
  };
}

export interface QcFormationRecountAssessment {
  validatedAgreement: boolean;
  comparison: FormationGeometryComparison;
  qcCanonicalFamily: string;
  verifiedCanonicalFamily: string;
  issues: string[];
}

/** Deterministic QC gate: family equality alone never proves census agreement. */
export function assessQcFormationRecount(
  qcGeometry: FormationGeometry,
  verifiedGeometry?: FormationGeometry | null
): QcFormationRecountAssessment {
  const qcAssessment = assessFormationGeometry(qcGeometry);
  const verifiedAssessment = assessFormationGeometry(verifiedGeometry);
  const comparison = compareFormationGeometries(qcGeometry, verifiedGeometry);
  const qcCanonicalFamily = qcAssessment.classifiable
    ? canonicalFormationFamilyFromGeometry(qcGeometry)
    : 'UNKNOWN';
  const verifiedCanonicalFamily = verifiedAssessment.classifiable && verifiedGeometry
    ? canonicalFormationFamilyFromGeometry(verifiedGeometry)
    : 'UNKNOWN';
  const confidenceUsable = qcGeometry.confidence !== 'LOW' && qcGeometry.confidence !== 'UNKNOWN';

  return {
    validatedAgreement:
      qcAssessment.classifiable &&
      verifiedAssessment.classifiable &&
      qcCanonicalFamily !== 'UNKNOWN' &&
      verifiedCanonicalFamily !== 'UNKNOWN' &&
      confidenceUsable &&
      comparison.status === 'AGREE',
    comparison,
    qcCanonicalFamily,
    verifiedCanonicalFamily,
    issues: [
      ...qcAssessment.issues.map((issue) => `QC_${issue}`),
      ...verifiedAssessment.issues.map((issue) => `VERIFIED_${issue}`),
      ...comparison.reasons
    ]
  };
}
