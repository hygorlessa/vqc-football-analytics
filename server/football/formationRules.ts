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

const normalizeDistribution = (value?: string | null): ReceiverDistribution => {
  const raw = String(value || 'UNKNOWN').toUpperCase().replace(/\s+/g, '');
  const allowed = new Set<ReceiverDistribution>([
    '0X4', '4X0', '0X5', '5X0', '1X1', '1X2', '2X1', '1X3', '3X1',
    '2X2', '2X3', '3X2', '1X4', '4X1', 'UNKNOWN'
  ]);
  return allowed.has(raw as ReceiverDistribution) ? (raw as ReceiverDistribution) : 'UNKNOWN';
};

export function canonicalFormationFamilyFromGeometry(geometry?: FormationGeometry | null): string {
  if (!geometry) return 'UNKNOWN';
  const distribution = normalizeDistribution(geometry.atSnapDistribution);
  if (geometry.emptyBackfield === true) {
    if (distribution === 'UNKNOWN') return 'EMPTY';
    return 'EMPTY';
  }
  if (distribution === '3X1' || distribution === '1X3') return 'TRIPS';
  if (distribution === '2X2') return 'DOUBLES / 2x2';
  if (distribution === '2X1' || distribution === '1X2') return '2x1 / 1x2';
  if (distribution === '1X1') return 'BALANCED / 1x1';
  if (
    distribution === '4X0' || distribution === '0X4' ||
    distribution === '4X1' || distribution === '1X4'
  ) return 'QUADS / 4x1';
  return 'UNKNOWN';
}

export function canonicalFormationNameFromGeometry(geometry?: FormationGeometry | null): string {
  if (!geometry) return 'UNKNOWN';
  const family = canonicalFormationFamilyFromGeometry(geometry);
  const distribution = normalizeDistribution(geometry.atSnapDistribution);
  const presentation = geometry.presentation && geometry.presentation !== 'UNKNOWN' && geometry.presentation !== 'NORMAL'
    ? ` — ${geometry.presentation}`
    : '';

  if (family === 'TRIPS') {
    const side = distribution === '3X1' ? 'LEFT' : distribution === '1X3' ? 'RIGHT' : geometry.tripsSide;
    return side && side !== 'NONE' && side !== 'UNKNOWN'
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
  return v.includes('TRIPS') || v.includes('3X1') || v.includes('3 x 1');
}

function containsDoublesLabel(value?: string | null): boolean {
  const v = String(value || '').toUpperCase();
  return v.includes('2X2') || v.includes('2 x 2') || v.includes('DOUBLES');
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
        // Spread is explicitly invalid as a numeric family; other naming differences are warnings only.
        if (normalizedClaim.includes('SPREAD')) {
          conflict = true;
          warnings.push(`FORMATION_FAMILY_NORMALIZED: "${claimedFamily}" replaced by geometry-derived "${canonicalFamily}".`);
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
