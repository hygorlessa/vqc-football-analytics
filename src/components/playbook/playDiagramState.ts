import {
  assessPlayDiagramReadiness,
  type PlayDiagram,
  type PlayPlayer,
  type PlayRoute,
  type PlayRouteEnd,
  type PlayRoutePattern,
  type PlayFieldZone,
  type PlayFieldHashProfile,
  type PlayFieldPosition,
  type PlaySide,
  type PlayUnit
} from '../../../server/playbooks/playDiagram';
import { getZoneAnchoredFieldPosition, getFieldZoneTerritory } from './playFieldMarkings';

export interface PlayEditorState {
  diagram: PlayDiagram;
  past: PlayDiagram[];
  future: PlayDiagram[];
}

export type PlayEditorAction =
  | { type: 'ADD_PLAYER'; side: 'own' | 'opponent'; player: PlayPlayer }
  | { type: 'REMOVE_PLAYER'; side: 'own' | 'opponent'; playerId: string }
  | { type: 'MOVE_PLAYER'; side: 'own' | 'opponent'; playerId: string; x: number; y: number }
  | { type: 'RENAME_PLAYER'; side: 'own' | 'opponent'; playerId: string; label: string; position: string }
  | { type: 'SET_FORMATION'; side: 'own' | 'opponent'; formationName: string | null; receiverDistribution: PlaySide['receiverDistribution'] }
  | { type: 'SET_NAME'; name: string }
  | { type: 'SET_NOTES'; notes: string }
  | { type: 'SET_FIELD_ZONE'; fieldZone: PlayFieldZone }
  | { type: 'SET_FIELD_HASH_PROFILE'; profile: PlayFieldHashProfile }
  | { type: 'SET_FIELD_POSITION'; fieldPosition: PlayFieldPosition | null }
  | { type: 'REPLACE_SIDE'; side: 'own' | 'opponent'; value: PlaySide }
  | { type: 'ADD_ROUTE'; route: PlayRoute }
  | { type: 'REPLACE_PLAYER_ROUTES'; playerIds: string[]; routes: PlayRoute[] }
  | { type: 'SET_ROUTE_APPEARANCE'; routeId: string; style?: PlayRoute['style']; linePattern?: PlayRoutePattern; lineEnd?: PlayRouteEnd }
  | { type: 'MOVE_ROUTE_POINT'; routeId: string; pointIndex: number; x: number; y: number }
  | { type: 'REMOVE_ROUTE'; routeId: string }
  | { type: 'MIRROR' }
  | { type: 'SET_STATUS'; status: PlayDiagram['status'] }
  | { type: 'UNDO' }
  | { type: 'REDO' };

export function createEmptyPlay(teamId: string, unit: PlayUnit, name = ''): PlayEditorState {
  const blankSide = (): PlaySide => ({
    players: [],
    formationName: null,
    receiverDistribution: null,
    classificationEvidence: { source: 'COACH_AUTHORED', status: 'UNKNOWN' }
  });
  return {
    diagram: {
      diagramId: '',
      teamId,
      unit,
      name,
      tags: [],
      notes: '',
      fieldZone: 'UNKNOWN',
      fieldHashProfile: 'NCAA',
      fieldPosition: null,
      own: blankSide(),
      opponent: blankSide(),
      routes: [],
      status: 'DRAFT',
      revision: 0
    },
    past: [],
    future: []
  };
}

function record(state: PlayEditorState, diagram: PlayDiagram): PlayEditorState {
  if (diagram === state.diagram) return state;
  return { diagram, past: [...state.past, state.diagram], future: [] };
}

function validPoint(x: number, y: number): boolean {
  return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1;
}

function validPlayerLocation(player: PlayPlayer): boolean {
  return player.x === null && player.y === null ||
    player.x !== null && player.y !== null && validPoint(player.x, player.y);
}

export function playDiagramReducer(state: PlayEditorState, action: PlayEditorAction): PlayEditorState {
  if (action.type === 'UNDO') {
    const previous = state.past.at(-1);
    return previous
      ? { diagram: previous, past: state.past.slice(0, -1), future: [state.diagram, ...state.future] }
      : state;
  }
  if (action.type === 'REDO') {
    const next = state.future[0];
    return next
      ? { diagram: next, past: [...state.past, state.diagram], future: state.future.slice(1) }
      : state;
  }
  if (action.type === 'MIRROR') {
    const mirrorSide = (side: PlaySide): PlaySide => ({
      ...side,
      players: side.players.map((player) => ({ ...player, x: player.x === null ? null : 1 - player.x }))
    });
    return record(state, {
      ...state.diagram,
      own: mirrorSide(state.diagram.own),
      opponent: mirrorSide(state.diagram.opponent),
      routes: state.diagram.routes.map((route) => ({
        ...route,
        points: route.points.map((point) => ({ ...point, x: 1 - point.x }))
      }))
    });
  }
  if (action.type === 'SET_STATUS') {
    if (action.status === 'READY' && !assessPlayDiagramReadiness(state.diagram).ready) return state;
    return record(state, { ...state.diagram, status: action.status });
  }
  if (action.type === 'SET_FIELD_ZONE') {
    if (state.diagram.fieldZone === action.fieldZone) return state;
    const territory = getFieldZoneTerritory(action.fieldZone);
    const fieldPosition = state.diagram.fieldPosition
      ? territory
        ? { ...state.diagram.fieldPosition, side: territory }
        : state.diagram.fieldPosition
      : getZoneAnchoredFieldPosition(action.fieldZone);
    return record(state, { ...state.diagram, fieldZone: action.fieldZone, fieldPosition });
  }
  if (action.type === 'SET_FIELD_HASH_PROFILE') {
    if (state.diagram.fieldHashProfile === action.profile) return state;
    return record(state, { ...state.diagram, fieldHashProfile: action.profile });
  }
  if (action.type === 'SET_FIELD_POSITION') {
    const current = state.diagram.fieldPosition ?? null;
    const territory = getFieldZoneTerritory(state.diagram.fieldZone ?? 'UNKNOWN');
    const fieldPosition = action.fieldPosition && territory
      ? { ...action.fieldPosition, side: territory }
      : action.fieldPosition;
    if (current?.side === fieldPosition?.side && current?.yardline === fieldPosition?.yardline) return state;
    return record(state, { ...state.diagram, fieldPosition });
  }

  if (action.type === 'ADD_ROUTE') {
    const ids = [...state.diagram.own.players, ...state.diagram.opponent.players].map((player) => player.playerId);
    if (!ids.includes(action.route.playerId) || state.diagram.routes.some((route) => route.routeId === action.route.routeId) ||
        action.route.points.length < 2 || action.route.points.some((point) => !validPoint(point.x, point.y))) return state;
    return record(state, { ...state.diagram, routes: [...state.diagram.routes, action.route] });
  }
  if (action.type === 'REPLACE_PLAYER_ROUTES') {
    const targets = new Set(action.playerIds);
    const playerIds = new Set([...state.diagram.own.players, ...state.diagram.opponent.players].map(({ playerId }) => playerId));
    const routePlayerIds = new Set(action.routes.map(({ playerId }) => playerId));
    const newRouteIds = new Set(action.routes.map(({ routeId }) => routeId));
    const preservedRoutes = state.diagram.routes.filter((route) => !targets.has(route.playerId));
    const routeIds = new Set(preservedRoutes.map(({ routeId }) => routeId));
    if (!targets.size || targets.size !== action.playerIds.length ||
        [...targets].some((playerId) => !playerIds.has(playerId)) ||
        action.routes.length !== targets.size || routePlayerIds.size !== targets.size ||
        newRouteIds.size !== action.routes.length ||
        [...routePlayerIds].some((playerId) => !targets.has(playerId)) ||
        action.routes.some((route) => routeIds.has(route.routeId) || route.points.length < 2 ||
          route.points.some((point) => !validPoint(point.x, point.y)))) return state;
    return record(state, { ...state.diagram, routes: [...preservedRoutes, ...action.routes] });
  }
  if (action.type === 'MOVE_ROUTE_POINT') {
    if (!validPoint(action.x, action.y)) return state;
    const route = state.diagram.routes.find((item) => item.routeId === action.routeId);
    if (!route || !Number.isInteger(action.pointIndex) || action.pointIndex < 0 || action.pointIndex >= route.points.length) return state;
    const routes = state.diagram.routes.map((item) => item.routeId === action.routeId
      ? { ...item, points: item.points.map((point, index) => index === action.pointIndex ? { x: action.x, y: action.y } : point) }
      : item);
    return record(state, { ...state.diagram, routes });
  }
  if (action.type === 'SET_ROUTE_APPEARANCE') {
    const route = state.diagram.routes.find((item) => item.routeId === action.routeId);
    if (!route) return state;
    const updated = {
      ...route,
      ...(action.style !== undefined ? { style: action.style } : {}),
      ...(action.linePattern !== undefined ? { linePattern: action.linePattern } : {}),
      ...(action.lineEnd !== undefined ? { lineEnd: action.lineEnd } : {})
    };
    if (updated.style === route.style && updated.linePattern === route.linePattern && updated.lineEnd === route.lineEnd) return state;
    return record(state, {
      ...state.diagram,
      routes: state.diagram.routes.map((item) => item.routeId === action.routeId ? updated : item)
    });
  }
  if (action.type === 'REMOVE_ROUTE') {
    const routes = state.diagram.routes.filter((route) => route.routeId !== action.routeId);
    return routes.length === state.diagram.routes.length ? state : record(state, { ...state.diagram, routes });
  }

  if (action.type === 'SET_NAME') {
    return record(state, { ...state.diagram, name: action.name });
  }
  if (action.type === 'SET_NOTES') {
    return record(state, { ...state.diagram, notes: action.notes });
  }

  if (action.type === 'REPLACE_SIDE') {
    if (action.value.players.length > 11) return state;
    const replacedIds = new Set(state.diagram[action.side].players.map((player) => player.playerId));
    const other = state.diagram[action.side === 'own' ? 'opponent' : 'own'];
    const ids = new Set(other.players.map((player) => player.playerId));
    if (action.value.players.some((player) => ids.has(player.playerId))) return state;
    return record(state, {
      ...state.diagram,
      [action.side]: action.value,
      routes: state.diagram.routes.filter((route) => !replacedIds.has(route.playerId))
    });
  }

  const side = state.diagram[action.side];
  let updatedSide: PlaySide;
  if (action.type === 'ADD_PLAYER') {
    if (side.players.length >= 11 ||
        [...state.diagram.own.players, ...state.diagram.opponent.players].some((player) => player.playerId === action.player.playerId) ||
        !validPlayerLocation(action.player)) return state;
    updatedSide = { ...side, players: [...side.players, action.player] };
  } else if (action.type === 'REMOVE_PLAYER') {
    updatedSide = { ...side, players: side.players.filter((player) => player.playerId !== action.playerId) };
    if (updatedSide.players.length === side.players.length) return state;
  } else if (action.type === 'MOVE_PLAYER') {
    if (!validPoint(action.x, action.y)) return state;
    updatedSide = {
      ...side,
      players: side.players.map((player) => player.playerId === action.playerId ? { ...player, x: action.x, y: action.y } : player)
    };
    if (updatedSide.players.every((player, index) => player === side.players[index])) return state;
    const routes = state.diagram.routes.map((route) => route.playerId === action.playerId
      ? { ...route, points: route.points.map((point, index) => index === 0 ? { x: action.x, y: action.y } : point) }
      : route);
    return record(state, { ...state.diagram, [action.side]: updatedSide, routes });
  } else if (action.type === 'RENAME_PLAYER') {
    updatedSide = {
      ...side,
      players: side.players.map((player) => player.playerId === action.playerId
        ? { ...player, label: action.label, position: action.position }
        : player)
    };
    if (updatedSide.players.every((player, index) => player === side.players[index])) return state;
  } else {
    updatedSide = {
      ...side,
      formationName: action.formationName,
      receiverDistribution: action.receiverDistribution,
      classificationEvidence: {
        ...side.classificationEvidence,
        source: 'COACH_AUTHORED',
        status: action.formationName && action.receiverDistribution ? 'REVIEW_REQUIRED' : 'UNKNOWN'
      }
    };
  }
  const nextDiagram = { ...state.diagram, [action.side]: updatedSide };
  if (action.type === 'REMOVE_PLAYER') {
    nextDiagram.routes = nextDiagram.routes.filter((route) => route.playerId !== action.playerId);
  }
  return record(state, nextDiagram);
}
