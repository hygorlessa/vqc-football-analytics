import type { PlayPlayer, PlayRoute, PlayRouteEnd, PlayRoutePattern } from '../../../server/playbooks/playDiagram';

export interface RouteDraft {
  side: 'own' | 'opponent';
  playerId: string;
  style: PlayRoute['style'];
  linePattern: PlayRoutePattern;
  lineEnd: PlayRouteEnd;
  points: Array<{ x: number; y: number }>;
}

export type PlayEditorShortcut = 'UNDO' | 'REDO' | 'DRAW' | 'SELECT' | 'DELETE' | 'CANCEL';

export function resolvePlayEditorShortcut(input: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  editableTarget?: boolean;
}): PlayEditorShortcut | null {
  if (input.editableTarget || input.altKey) return null;
  const key = input.key.toLowerCase();
  const modifier = Boolean(input.ctrlKey || input.metaKey);
  if (key === 'escape' && !modifier && !input.shiftKey) return 'CANCEL';
  if (key === 'delete' && !modifier && !input.shiftKey) return 'DELETE';
  if (!modifier) return null;
  if (key === 'z') return input.shiftKey ? 'REDO' : 'UNDO';
  if (key === 'y' && !input.shiftKey) return 'REDO';
  if (key === 'd' && !input.shiftKey) return 'DRAW';
  if (key === 's' && !input.shiftKey) return 'SELECT';
  return null;
}

export function beginRouteDraft(
  side: RouteDraft['side'],
  player: PlayPlayer,
  style: PlayRoute['style'],
  linePattern: PlayRoutePattern = style === 'MOTION' ? 'DASHED' : 'SOLID',
  lineEnd: PlayRouteEnd = style === 'BLOCK' ? 'BLOCK' : 'ARROW'
): RouteDraft | null {
  if (player.x === null || player.y === null || !Number.isFinite(player.x) || !Number.isFinite(player.y)) return null;
  return { side, playerId: player.playerId, style, linePattern, lineEnd, points: [{ x: player.x, y: player.y }] };
}

export function beginRouteDraftFromPlayerClick(
  routeModeActive: boolean,
  side: RouteDraft['side'],
  player: PlayPlayer,
  style: PlayRoute['style'],
  linePattern?: PlayRoutePattern,
  lineEnd?: PlayRouteEnd
): RouteDraft | null {
  return routeModeActive ? beginRouteDraft(side, player, style, linePattern, lineEnd) : null;
}

export function appendRoutePoint(draft: RouteDraft, x: number, y: number): RouteDraft {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return draft;
  const previous = draft.points.at(-1);
  if (previous && Math.hypot(previous.x - x, previous.y - y) < 0.005) return draft;
  return { ...draft, points: [...draft.points, { x, y }] };
}

export function completeRouteDraft(draft: RouteDraft, routeId: string): PlayRoute | null {
  if (draft.points.length < 2) return null;
  return {
    routeId, playerId: draft.playerId, points: draft.points, style: draft.style,
    linePattern: draft.linePattern, lineEnd: draft.lineEnd
  };
}

export function duplicateRouteForPlayer(route: PlayRoute, target: PlayPlayer, routeId: string): PlayRoute | null {
  const start = route.points[0];
  const targetX = target.x;
  const targetY = target.y;
  if (!start || route.points.length < 2 || target.playerId === route.playerId ||
      targetX === null || targetY === null || !routeId || routeId === route.routeId) return null;
  const points = route.points.map((point) => ({
    x: Math.round((targetX + point.x - start.x) * 1_000_000) / 1_000_000,
    y: Math.round((targetY + point.y - start.y) * 1_000_000) / 1_000_000
  }));
  if (points.some(({ x, y }) => x < 0 || x > 1 || y < 0 || y > 1 || !Number.isFinite(x) || !Number.isFinite(y))) return null;
  return { ...route, routeId, playerId: target.playerId, points };
}

export function buildZigzagPoints(
  points: Array<{ x: number; y: number }>,
  wavelength = 24,
  amplitude = 5
): Array<{ x: number; y: number }> {
  if (points.length < 2) return points;
  const zigzag: Array<{ x: number; y: number }> = [points[0]];
  for (let index = 1; index < points.length; index += 1) {
    const start = points[index - 1];
    const end = points[index];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (!length) continue;
    const steps = Math.max(2, Math.ceil(length / wavelength));
    const normalX = -dy / length;
    const normalY = dx / length;
    for (let step = 1; step <= steps; step += 1) {
      const progress = step / steps;
      const offset = step === steps ? 0 : (step % 2 ? amplitude : -amplitude);
      zigzag.push({
        x: start.x + dx * progress + normalX * offset,
        y: start.y + dy * progress + normalY * offset
      });
    }
  }
  return zigzag;
}
