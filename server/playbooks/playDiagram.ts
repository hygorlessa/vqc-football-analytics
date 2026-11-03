import type { ReceiverDistribution } from '../types/football';

export type PlayUnit = 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS';
export type PlayStatus = 'DRAFT' | 'READY' | 'ARCHIVED';
export const PLAY_FIELD_ZONES = [
  'UNKNOWN', 'BACKED UP', 'OWN', 'MIDFIELD', 'PLUS TERRITORY', 'FRINGE ZONE',
  'RED ZONE', 'HIGH RED ZONE', 'LOW RED ZONE', 'GOAL LINE'
] as const;
export type PlayFieldZone = typeof PLAY_FIELD_ZONES[number];
export const PLAY_FIELD_HASH_PROFILES = ['NFL', 'NCAA', 'NFHS'] as const;
export type PlayFieldHashProfile = typeof PLAY_FIELD_HASH_PROFILES[number];
export interface PlayFieldPosition {
  side: 'ATTACK' | 'DEFENSE';
  yardline: number;
}

export interface PlayPlayer {
  playerId: string;
  label: string;
  position: string;
  x: number | null;
  y: number | null;
}

export interface PlayClassificationEvidence {
  source: 'COACH_AUTHORED' | 'VQC_ANALYTICS' | 'VQC_REFERENCE';
  status: 'REVIEW_REQUIRED' | 'COACH_REVIEWED' | 'UNKNOWN';
  snapId?: string;
  note?: string;
}

export interface PlaySide {
  players: PlayPlayer[];
  formationName: string | null;
  receiverDistribution: ReceiverDistribution | null;
  classificationEvidence: PlayClassificationEvidence;
}

export type PlayRoutePattern = 'SOLID' | 'DASHED' | 'ZIGZAG';
export type PlayRouteEnd = 'ARROW' | 'BLOCK' | 'NONE';

export interface PlayRoute {
  routeId: string;
  playerId: string;
  points: Array<{ x: number; y: number }>;
  style: 'ROUTE' | 'BLOCK' | 'MOTION';
  linePattern?: PlayRoutePattern;
  lineEnd?: PlayRouteEnd;
}

export interface PlayDiagram {
  diagramId: string;
  teamId: string;
  unit: PlayUnit;
  name: string;
  tags: string[];
  notes: string;
  fieldZone?: PlayFieldZone;
  fieldHashProfile?: PlayFieldHashProfile;
  fieldPosition?: PlayFieldPosition | null;
  own: PlaySide;
  opponent: PlaySide;
  routes: PlayRoute[];
  status: PlayStatus;
  revision: number;
  createdAt?: string;
  updatedAt?: string;
  authorId?: string;
}

export interface FormationTemplate {
  templateId: string;
  teamId: string;
  unit: PlayUnit;
  name: string;
  orientation: 'NORMAL' | 'MIRRORED';
  side: PlaySide;
  source: string;
  status: 'DRAFT' | 'COACH_REVIEWED';
  revision: number;
  createdAt?: string;
  updatedAt?: string;
  authorId?: string;
}

export interface PlayInstall {
  installId: string;
  teamId: string;
  name: string;
  description: string;
  sections: Array<{ sectionId: string; name: string }>;
  items: Array<{
    itemId: string;
    diagramId: string;
    diagramRevision: number;
    sectionId: string;
    position: number;
  }>;
  status: PlayStatus;
  revision: number;
  createdAt?: string;
  updatedAt?: string;
  authorId?: string;
}

export type PlayDiagramReadinessIssue =
  | 'PLAYER_COUNT'
  | 'DUPLICATE_PLAYER_ID'
  | 'MISSING_PLAYER_LABEL'
  | 'MISSING_POSITION'
  | 'INVALID_COORDINATE';

export interface PlayDiagramReadiness {
  ready: boolean;
  ownCount: number;
  opponentCount: number;
  issues: PlayDiagramReadinessIssue[];
}

export function assessPlayDiagramReadiness(diagram: PlayDiagram): PlayDiagramReadiness {
  const issues = new Set<PlayDiagramReadinessIssue>();
  const allIds: string[] = [];

  for (const side of [diagram.own, diagram.opponent]) {
    if (side.players.length !== 11) issues.add('PLAYER_COUNT');
    for (const player of side.players) {
      allIds.push(player.playerId);
      if (!player.label.trim()) issues.add('MISSING_PLAYER_LABEL');
      if (!player.position.trim()) issues.add('MISSING_POSITION');
      if (player.x === null || player.y === null ||
          !Number.isFinite(player.x) || !Number.isFinite(player.y) ||
          player.x < 0 || player.x > 1 || player.y < 0 || player.y > 1) {
        issues.add('INVALID_COORDINATE');
      }
    }
  }

  if (new Set(allIds).size !== allIds.length) issues.add('DUPLICATE_PLAYER_ID');

  return {
    ready: issues.size === 0,
    ownCount: diagram.own.players.length,
    opponentCount: diagram.opponent.players.length,
    issues: [...issues]
  };
}

