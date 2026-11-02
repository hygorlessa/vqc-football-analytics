import type { PlayFieldHashProfile, PlayFieldPosition, PlayFieldZone } from '../../../server/playbooks/playDiagram';

const HASH_POSITIONS: Record<PlayFieldHashProfile, readonly [number, number]> = {
  NFL: [70.75 / 160, 1 - 70.75 / 160],
  NCAA: [60 / 160, 1 - 60 / 160],
  NFHS: [(53 + 4 / 12) / 160, 1 - (53 + 4 / 12) / 160]
};

export function getFieldHashPositions(profile: PlayFieldHashProfile): readonly [number, number] {
  return HASH_POSITIONS[profile];
}

export function getYardLineOffsets(topDepthYards = 13, bottomDepthYards = 13): number[] {
  return Array.from({ length: topDepthYards + bottomDepthYards + 1 }, (_, index) => index - bottomDepthYards);
}

export function isMajorYardLine(offset: number): boolean {
  return offset % 5 === 0;
}

export function getFieldZoneTerritory(zone: PlayFieldZone): PlayFieldPosition['side'] | null {
  if (zone === 'BACKED UP' || zone === 'OWN') return 'ATTACK';
  if (zone === 'PLUS TERRITORY' || zone === 'FRINGE ZONE' || zone === 'RED ZONE' ||
      zone === 'HIGH RED ZONE' || zone === 'LOW RED ZONE' || zone === 'GOAL LINE') return 'DEFENSE';
  return null;
}

const DEFAULT_FIELD_POSITIONS: Partial<Record<PlayFieldZone, PlayFieldPosition>> = {
  'BACKED UP': { side: 'ATTACK', yardline: 5 },
  OWN: { side: 'ATTACK', yardline: 25 },
  MIDFIELD: { side: 'ATTACK', yardline: 50 },
  'PLUS TERRITORY': { side: 'DEFENSE', yardline: 45 },
  'FRINGE ZONE': { side: 'DEFENSE', yardline: 25 },
  'RED ZONE': { side: 'DEFENSE', yardline: 15 },
  'HIGH RED ZONE': { side: 'DEFENSE', yardline: 15 },
  'LOW RED ZONE': { side: 'DEFENSE', yardline: 5 },
  'GOAL LINE': { side: 'DEFENSE', yardline: 1 }
};

export function getDefaultFieldPosition(zone: PlayFieldZone): PlayFieldPosition | null {
  const position = DEFAULT_FIELD_POSITIONS[zone];
  return position ? { ...position } : null;
}

export function isFieldPositionCompatibleWithZone(zone: PlayFieldZone, position: PlayFieldPosition): boolean {
  const territory = getFieldZoneTerritory(zone);
  if (territory && position.side !== territory) return false;
  if (zone === 'MIDFIELD') return position.yardline === 50;
  if (zone === 'RED ZONE') return position.yardline < 20;
  if (zone === 'GOAL LINE') return position.yardline <= 5;
  return true;
}

export function getFieldNumberLabel(position: PlayFieldPosition | null, offsetTowardOpponent: number, zone: PlayFieldZone = 'UNKNOWN'): string | null {
  if (!Number.isInteger(offsetTowardOpponent)) return null;
  if (!position) return null;
  if (!isFieldPositionCompatibleWithZone(zone, position)) return null;

  // Positive offsets draw toward the opponent: top of the field. The offense remains at the bottom.
  const ballSpot = position.side === 'ATTACK' ? position.yardline : 100 - position.yardline;
  const absoluteYard = ballSpot + offsetTowardOpponent;
  if (absoluteYard < 0 || absoluteYard > 100) return null;
  const nearestGoalLineYard = absoluteYard <= 50 ? absoluteYard : 100 - absoluteYard;
  return nearestGoalLineYard > 0 && nearestGoalLineYard % 10 === 0 ? String(nearestGoalLineYard) : null;
}
