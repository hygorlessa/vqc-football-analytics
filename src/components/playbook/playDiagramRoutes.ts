import type { PlayPlayer, PlayRoute } from '../../../server/playbooks/playDiagram';

export interface RoutePreset {
  id: string;
  name: string;
  group: 'Árvore de rotas' | 'Quebras duplas';
  segments: Array<{ direction: 'inside' | 'outside' | 'straight' | 'left' | 'right' | 'across'; xYards: number; yYards: number }>;
}

const route = (id: string, name: string, group: RoutePreset['group'], ...segments: RoutePreset['segments']): RoutePreset => ({ id, name, group, segments });
const segment = (direction: RoutePreset['segments'][number]['direction'], xYards: number, yYards: number): RoutePreset['segments'][number] => ({ direction, xYards, yYards });

export const ROUTE_PRESETS: RoutePreset[] = [
  route('flat', 'Flat (1)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 1 }, { direction: 'outside', xYards: 3, yYards: 0 }),
  route('slant', 'Slant (2)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 2 }, { direction: 'inside', xYards: 4, yYards: 4 }),
  route('comeback', 'Comeback (3)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 10 }, { direction: 'outside', xYards: 4, yYards: 4 }, { direction: 'inside', xYards: 1, yYards: -2 }),
  route('curl', 'Curl (4)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 8 }, { direction: 'outside', xYards: 1, yYards: -2 }),
  route('out', 'Out (5)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 5 }, { direction: 'outside', xYards: 5, yYards: 0 }),
  route('dig', 'Dig (6)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 5 }, { direction: 'inside', xYards: 5, yYards: 0 }),
  route('corner', 'Corner (7)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 7 }, { direction: 'outside', xYards: 5, yYards: 4 }),
  route('post', 'Post (8)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 7 }, { direction: 'inside', xYards: 5, yYards: 4 }),
  route('fade', 'Fade / Go (9)', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 12 }),
  route('hitch', 'Hitch', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 5 }, { direction: 'outside', xYards: 1, yYards: -1 }),
  route('seam', 'Seam', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 9 }),
  route('speed-out', 'Speed out', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 3 }, { direction: 'outside', xYards: 4, yYards: 1 }),
  route('whip', 'Whip · quebra para fora', 'Árvore de rotas', { direction: 'straight', xYards: 0, yYards: 4 }, { direction: 'inside', xYards: 2, yYards: 1 }, { direction: 'outside', xYards: 4, yYards: 0 }),
  route('sluggo', 'Sluggo (slant-and-go)', 'Quebras duplas', { direction: 'straight', xYards: 0, yYards: 2 }, { direction: 'inside', xYards: 2, yYards: 2 }, { direction: 'straight', xYards: 0, yYards: 6 }),
  route('stop-and-go', 'Stop-and-Go', 'Quebras duplas', { direction: 'straight', xYards: 0, yYards: 5 }, { direction: 'outside', xYards: 1, yYards: -1 }, { direction: 'straight', xYards: 0, yYards: 6 }),
  route('hitch-and-go', 'Hitch-and-Go', 'Quebras duplas', { direction: 'straight', xYards: 0, yYards: 5 }, { direction: 'outside', xYards: 1, yYards: -1 }, { direction: 'straight', xYards: 0, yYards: 7 }),
  route('circus', 'Circus · stem interno e flatten', 'Quebras duplas', { direction: 'straight', xYards: 0, yYards: 2 }, { direction: 'inside', xYards: 2, yYards: 2 }, { direction: 'straight', xYards: 0, yYards: 8 }, { direction: 'outside', xYards: 4, yYards: 0 })
];

export type PassingRole = 'X' | 'H' | 'Y' | 'Z' | 'RB';

export interface PassingConceptPreset {
  id: string;
  name: string;
  assignments: Record<PassingRole, string>;
}

const PASSING_ROUTE_SHAPES: Record<string, RoutePreset['segments']> = {
  'shallow-cross': [segment('straight', 0, 4), segment('across', 18, 0)],
  'shallow-cross-left': [segment('straight', 0, 4), segment('left', 18, 0)],
  'shallow-cross-right': [segment('straight', 0, 4), segment('right', 18, 0)],
  'deep-cross': [segment('straight', 0, 8), segment('across', 18, 4)],
  sail: [segment('straight', 0, 6), segment('outside', 6, 3)],
  wheel: [segment('straight', 0, 2), segment('outside', 4, 0), segment('straight', 0, 7)],
  stick: [segment('straight', 0, 4), segment('inside', 2, 0)],
  snag: [segment('straight', 0, 3), segment('inside', 2, 1)],
  spot: [segment('straight', 0, 5), segment('inside', 2, 0)],
  sit: [segment('straight', 0, 5), segment('outside', 1, -1)]
};

const assignments = (X: string, H: string, Y: string, Z: string, RB: string): PassingConceptPreset['assignments'] => ({ X, H, Y, Z, RB });

// Coach-editable starting assignments use the VQC passing-concept curriculum; no defense-specific read is inferred.
export const PASSING_CONCEPTS: PassingConceptPreset[] = [
  { id: 'mesh', name: 'Mesh', assignments: assignments('fade', 'shallow-cross', 'shallow-cross', 'fade', 'wheel') },
  { id: 'dagger', name: 'Dagger', assignments: assignments('dig', 'seam', 'seam', 'dig', 'flat') },
  { id: 'smash', name: 'Smash', assignments: assignments('hitch', 'corner', 'corner', 'hitch', 'flat') },
  { id: 'flood-sail', name: 'Flood / Sail', assignments: assignments('fade', 'sail', 'sail', 'fade', 'flat') },
  { id: 'y-cross', name: 'Y-Cross', assignments: assignments('fade', 'dig', 'deep-cross', 'dig', 'flat') },
  { id: 'spacing', name: 'Spacing', assignments: assignments('hitch', 'stick', 'flat', 'out', 'flat') },
  { id: 'drive', name: 'Drive', assignments: assignments('fade', 'shallow-cross', 'dig', 'curl', 'flat') },
  { id: 'mills', name: 'Mills', assignments: assignments('post', 'dig', 'dig', 'post', 'flat') },
  { id: 'verticals', name: 'Verticals (4 Verticals)', assignments: assignments('fade', 'seam', 'seam', 'fade', 'flat') },
  { id: 'stick', name: 'Stick', assignments: assignments('fade', 'stick', 'stick', 'fade', 'flat') },
  { id: 'snag', name: 'Snag', assignments: assignments('corner', 'snag', 'flat', 'corner', 'flat') },
  { id: 'levels', name: 'Levels', assignments: assignments('fade', 'dig', 'shallow-cross', 'curl', 'flat') },
  { id: 'shallow', name: 'Shallow Cross', assignments: assignments('post', 'shallow-cross', 'dig', 'fade', 'flat') },
  { id: 'spot', name: 'Spot', assignments: assignments('corner', 'spot', 'flat', 'corner', 'flat') },
  { id: 'curl-flat', name: 'Curl-Flat', assignments: assignments('curl', 'flat', 'curl', 'flat', 'flat') }
];

const ELIGIBLE_ROUTE_ROLES = new Set(['X', 'H', 'Y', 'Z', 'WR', 'RB', 'HB', 'TB', 'FB', 'TE', 'SLOT', 'SE', 'FL', 'WB']);
const YARDS_PER_FIELD_WIDTH = 53.3;
const VISIBLE_FIELD_DEPTH_YARDS = 25;

function normalizeRole(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isEligibleRouteReceiver(player: PlayPlayer, unit: 'OFFENSE' | 'DEFENSE' | 'SPECIAL_TEAMS', side: 'own' | 'opponent'): boolean {
  const offensiveSide = unit === 'OFFENSE' ? 'own' : unit === 'DEFENSE' ? 'opponent' : null;
  return side === offensiveSide && [player.position, player.label].some((value) => ELIGIBLE_ROUTE_ROLES.has(normalizeRole(value)));
}

export function buildPredefinedRoute(
  presetId: string,
  player: PlayPlayer,
  routeId: string
): PlayRoute | null {
  const preset = ROUTE_PRESETS.find(({ id }) => id === presetId);
  if (!preset) return null;
  return buildRouteFromSegments(preset.segments, player, routeId);
}

function buildRouteFromSegments(
  segments: RoutePreset['segments'],
  player: PlayPlayer,
  routeId: string
): PlayRoute | null {
  if (player.x === null || player.y === null || !Number.isFinite(player.x) || !Number.isFinite(player.y)) return null;

  const insideDirection = player.x < 0.5 ? 1 : -1;
  const points: Array<{ x: number; y: number }> = [{ x: player.x, y: player.y }];
  for (const segment of segments) {
    const horizontalDirection = segment.direction === 'straight' ? 0
      : segment.direction === 'inside' ? insideDirection
        : segment.direction === 'outside' ? -insideDirection
          : segment.direction === 'left' ? -1
            : segment.direction === 'right' ? 1
              : insideDirection;
    const previous = points.at(-1)!;
    points.push({
      x: Math.max(0.02, Math.min(0.98, previous.x + horizontalDirection * segment.xYards / YARDS_PER_FIELD_WIDTH)),
      y: Math.max(0.02, Math.min(0.98, previous.y - segment.yYards / VISIBLE_FIELD_DEPTH_YARDS))
    });
  }
  return { routeId, playerId: player.playerId, points, style: 'ROUTE', linePattern: 'SOLID', lineEnd: 'ARROW' };
}

export interface PassingConceptBuildResult {
  routes: PlayRoute[];
  missingRoles: PassingRole[];
}

export function buildPassingConceptRoutes(
  conceptId: string,
  players: PlayPlayer[],
  routeIdForRole: (role: PassingRole) => string
): PassingConceptBuildResult {
  const concept = PASSING_CONCEPTS.find(({ id }) => id === conceptId);
  if (!concept) return { routes: [], missingRoles: [] };

  const rolePlayers = new Map<PassingRole, PlayPlayer>();
  for (const player of players) {
    const values = [player.position, player.label].map(normalizeRole);
    const role = (['X', 'H', 'Y', 'Z', 'RB'] as const).find((candidate) => values.includes(candidate));
    if (role && !rolePlayers.has(role)) rolePlayers.set(role, player);
  }

  const conceptAssignments = { ...concept.assignments };
  if (concept.id === 'mesh' && rolePlayers.has('H') && rolePlayers.has('Y')) {
    const h = rolePlayers.get('H')!;
    const y = rolePlayers.get('Y')!;
    const hStartsLeft = (h.x ?? 0.5) <= (y.x ?? 0.5);
    conceptAssignments.H = hStartsLeft ? 'shallow-cross-right' : 'shallow-cross-left';
    conceptAssignments.Y = hStartsLeft ? 'shallow-cross-left' : 'shallow-cross-right';
  }

  const routes: PlayRoute[] = [];
  const missingRoles: PassingRole[] = [];
  for (const role of ['X', 'H', 'Y', 'Z', 'RB'] as const) {
    const player = rolePlayers.get(role);
    if (!player || player.x === null || player.y === null) {
      missingRoles.push(role);
      continue;
    }
    const routeId = conceptAssignments[role];
    const preset = ROUTE_PRESETS.find(({ id }) => id === routeId);
    const segments = preset?.segments ?? PASSING_ROUTE_SHAPES[routeId];
    if (!segments) continue;
    const built = buildRouteFromSegments(segments, player, routeIdForRole(role));
    if (built) routes.push(built);
  }
  return { routes, missingRoles };
}
