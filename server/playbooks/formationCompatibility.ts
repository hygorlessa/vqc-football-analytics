import { canonicalFormationFamilyFromGeometry, isCompatibleFormationNomenclature } from '../football/formationRules';
import type { ReceiverDistribution } from '../types/football';
import type { PlaySide, PlayUnit } from './playDiagram';

export type FormationCompatibilityStatus = 'MATCH' | 'CONFLICT' | 'UNKNOWN' | 'NOT_APPLICABLE';

export interface FormationCompatibilityInput {
  unit: PlayUnit;
  formationName: string | null;
  receiverDistribution: ReceiverDistribution | null;
  side: PlaySide;
}

export interface FormationCompatibility {
  status: FormationCompatibilityStatus;
  authoredName: string | null;
  canonicalFamily: string;
  derivedDistribution: ReceiverDistribution | null;
}

const OFFENSIVE_LINE_ROLES = new Set([
  'LT', 'LEFTTACKLE', 'LG', 'LEFTGUARD', 'C', 'CENTER', 'RG', 'RIGHTGUARD', 'RT', 'RIGHTTACKLE'
]);
const QUARTERBACK_ROLES = new Set(['QB', 'QUARTERBACK']);
const BACKFIELD_ROLES = new Set(['RB', 'HB', 'FB', 'TB', 'TAILBACK', 'FULLBACK', 'HALFBACK']);
const ELIGIBLE_ROLES = new Set(['WR', 'X', 'Y', 'Z', 'H', 'SLOT', 'TE', 'SE', 'FL', 'WB', ...BACKFIELD_ROLES]);
const KNOWN_DISTRIBUTIONS = new Set<ReceiverDistribution>([
  '0X3', '3X0', '0X4', '4X0', '0X5', '5X0', '1X1', '1X2', '2X1',
  '1X3', '3X1', '2X2', '2X3', '3X2', '1X4', '4X1'
]);

function normalizePosition(position: string): string {
  return position.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Classifies drawn offensive census only when eleven roles and their coordinates prove it. */
function distributionFromDiagram(side: PlaySide): ReceiverDistribution | null {
  if (side.players.length !== 11 || side.players.some((player) => player.x === null || player.y === null)) return null;
  const roles = side.players.map((player) => normalizePosition(player.position));
  const line = side.players.filter((_, index) => OFFENSIVE_LINE_ROLES.has(roles[index]));
  const centers = side.players.filter((_, index) => roles[index] === 'C' || roles[index] === 'CENTER');
  const quarterbacks = side.players.filter((_, index) => QUARTERBACK_ROLES.has(roles[index]));
  const eligible = side.players.filter((_, index) => ELIGIBLE_ROLES.has(roles[index]));
  if (line.length !== 5 || centers.length !== 1 || quarterbacks.length !== 1 || eligible.length !== 5) return null;
  const lineY = line.reduce((total, player) => total + (player.y as number), 0) / line.length;
  if (line.some((player) => Math.abs((player.y as number) - lineY) > 0.08)) return null;
  const centerX = centers[0].x as number;
  const depthDirection = Math.sign((quarterbacks[0].y as number) - lineY);
  if (Math.abs((quarterbacks[0].y as number) - lineY) < 0.08 || depthDirection === 0) return null;

  let left = 0;
  let right = 0;
  let backfield = 0;
  for (const player of eligible) {
    if (((player.y as number) - lineY) * depthDirection > 0.1) {
      backfield++;
      continue;
    }
    if ((player.x as number) < centerX - 0.04) left++;
    else if ((player.x as number) > centerX + 0.04) right++;
    else return null;
  }
  const distribution = `${left}X${right}` as ReceiverDistribution;
  return KNOWN_DISTRIBUTIONS.has(distribution) && left + right + backfield === 5 ? distribution : null;
}

export function assessAuthoredFormationCompatibility(
  input: FormationCompatibilityInput
): FormationCompatibility {
  const base = { authoredName: input.formationName, canonicalFamily: 'UNKNOWN', derivedDistribution: null };
  if (input.unit === 'SPECIAL_TEAMS') return { ...base, status: 'NOT_APPLICABLE' };
  const derivedDistribution = distributionFromDiagram(input.side);
  if (!derivedDistribution) return { ...base, status: 'UNKNOWN' };

  const [leftEligible, rightEligible] = derivedDistribution.split('X').map(Number);
  const canonicalFamily = canonicalFormationFamilyFromGeometry({
    atSnapDistribution: derivedDistribution,
    emptyBackfield: leftEligible + rightEligible === 5
  });
  if (!input.formationName?.trim()) {
    return { authoredName: input.formationName, canonicalFamily, derivedDistribution, status: 'UNKNOWN' };
  }
  const declaredDistributionMatches = !input.receiverDistribution || input.receiverDistribution === 'UNKNOWN' ||
    input.receiverDistribution === derivedDistribution;
  const compatible = isCompatibleFormationNomenclature(
    input.formationName, canonicalFamily, derivedDistribution
  );
  return {
    authoredName: input.formationName,
    canonicalFamily,
    derivedDistribution,
    status: compatible && declaredDistributionMatches ? 'MATCH' : 'CONFLICT'
  };
}
