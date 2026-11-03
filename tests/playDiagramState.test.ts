import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createEmptyPlay, playDiagramReducer, type PlayEditorState } from '../src/components/playbook/playDiagramState';

function initial(): PlayEditorState {
  return createEmptyPlay('team-1', 'OFFENSE', 'Punt');
}

function player(playerId: string) {
  return { playerId, label: 'LT', position: 'LT', x: 0.2, y: 0.5 };
}

describe('play diagram editor state', () => {
  it('caps each side at eleven and keeps opponent changes isolated', () => {
    let state = initial();
    for (let index = 0; index < 11; index++) {
      state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: player(`o-${index}`) });
    }
    const atLimit = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: player('o-extra') });
    assert.equal(atLimit.diagram.own.players.length, 11);
    assert.equal(atLimit.diagram.opponent.players.length, 0);
    state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'opponent', player: player('d-1') });
    assert.equal(state.diagram.opponent.players.length, 1);
    assert.equal(state.diagram.own.players.length, 11);
  });

  it('stores a field zone as an undoable coach-authored play context', () => {
    let state = initial();
    assert.equal(state.diagram.fieldZone, 'UNKNOWN');
    state = playDiagramReducer(state, { type: 'SET_FIELD_ZONE', fieldZone: 'HIGH RED ZONE' });
    assert.equal(state.diagram.fieldZone, 'HIGH RED ZONE');
    assert.equal(playDiagramReducer(state, { type: 'UNDO' }).diagram.fieldZone, 'UNKNOWN');
  });

  it('orients exact ball spots to the selected field region while preserving the coach-entered yardline', () => {
    let state = initial();
    state = playDiagramReducer(state, { type: 'SET_FIELD_POSITION', fieldPosition: { side: 'ATTACK', yardline: 20 } });
    state = playDiagramReducer(state, { type: 'SET_FIELD_ZONE', fieldZone: 'RED ZONE' });
    assert.deepEqual(state.diagram.fieldPosition, { side: 'DEFENSE', yardline: 20 });
    assert.equal(state.diagram.fieldZone, 'RED ZONE');
  });

  it('anchors midfield to the exact 50-yard line when the coach selects Midfield', () => {
    let state = initial();
    state = playDiagramReducer(state, { type: 'SET_FIELD_ZONE', fieldZone: 'MIDFIELD' });
    assert.deepEqual(state.diagram.fieldPosition, { side: 'ATTACK', yardline: 50 });
  });

  it('never invents a yard line from a field zone: only Midfield (the 50) pins a position', () => {
    for (const fieldZone of ['BACKED UP', 'OWN', 'PLUS TERRITORY', 'FRINGE ZONE', 'RED ZONE', 'HIGH RED ZONE', 'LOW RED ZONE', 'GOAL LINE'] as const) {
      const state = playDiagramReducer(initial(), { type: 'SET_FIELD_ZONE', fieldZone });
      assert.equal(state.diagram.fieldZone, fieldZone);
      assert.equal(state.diagram.fieldPosition, null, `${fieldZone} must leave the ball position unset`);
    }
    const afterMidfield = playDiagramReducer(initial(), { type: 'SET_FIELD_ZONE', fieldZone: 'MIDFIELD' });
    assert.deepEqual(afterMidfield.diagram.fieldPosition, { side: 'ATTACK', yardline: 50 });
    // Leaving a zone keeps whatever the coach entered, and a coach-entered yard is never replaced by a zone guess.
    const entered = playDiagramReducer(initial(), { type: 'SET_FIELD_POSITION', fieldPosition: { side: 'DEFENSE', yardline: 12 } });
    assert.deepEqual(playDiagramReducer(entered, { type: 'SET_FIELD_ZONE', fieldZone: 'GOAL LINE' }).diagram.fieldPosition, { side: 'DEFENSE', yardline: 12 });
  });

  it('stores field hash profile and exact ball spot as undoable play context', () => {
    const initial = createEmptyPlay('team-test', 'OFFENSE');
    const withSpot = playDiagramReducer(initial, { type: 'SET_FIELD_POSITION', fieldPosition: { side: 'ATTACK', yardline: 25 } });
    assert.deepEqual(withSpot.diagram.fieldPosition, { side: 'ATTACK', yardline: 25 });
    const withProfile = playDiagramReducer(withSpot, { type: 'SET_FIELD_HASH_PROFILE', profile: 'NFL' });
    assert.equal(withProfile.diagram.fieldHashProfile, 'NFL');
    assert.deepEqual(playDiagramReducer(withProfile, { type: 'UNDO' }).diagram.fieldHashProfile, 'NCAA');
    const restored = playDiagramReducer(playDiagramReducer(withProfile, { type: 'UNDO' }), { type: 'UNDO' });
    assert.equal(restored.diagram.fieldPosition, null);
  });

  it('mirrors both lineups and routes, then undo restores the full authored geometry', () => {
    let state = initial();
    state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: player('o-1') });
    state = playDiagramReducer(state, {
      type: 'ADD_ROUTE',
      route: { routeId: 'r-1', playerId: 'o-1', points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.3 }], style: 'ROUTE' }
    });
    const mirrored = playDiagramReducer(state, { type: 'MIRROR' });
    assert.equal(mirrored.diagram.own.players[0].x, 0.8);
    assert.equal(mirrored.diagram.routes[0].points[0].x, 0.8);
    const restored = playDiagramReducer(mirrored, { type: 'UNDO' });
    assert.equal(restored.diagram.own.players[0].x, 0.2);
    assert.equal(restored.diagram.routes[0].points[0].x, 0.2);
    assert.equal(playDiagramReducer(restored, { type: 'REDO' }).diagram.routes[0].points[0].x, 0.8);
  });

  it('keeps moved players inside the normalized field and rejects duplicate identities', () => {
    let state = initial();
    state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: player('o-1') });
    assert.equal(playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'opponent', player: player('o-1') }).diagram.opponent.players.length, 0);
    state = playDiagramReducer(state, { type: 'MOVE_PLAYER', side: 'own', playerId: 'o-1', x: 1.2, y: 0.5 });
    assert.equal(state.diagram.own.players[0].x, 0.2);
  });

  it('keeps route starts attached to their players and lets coaches move route points', () => {
    let state = initial();
    state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: player('o-1') });
    state = playDiagramReducer(state, {
      type: 'ADD_ROUTE', route: { routeId: 'r-1', playerId: 'o-1', style: 'ROUTE', points: [{ x: 0.2, y: 0.5 }, { x: 0.2, y: 0.3 }] }
    });
    state = playDiagramReducer(state, { type: 'MOVE_ROUTE_POINT', routeId: 'r-1', pointIndex: 1, x: 0.35, y: 0.25 });
    assert.deepEqual(state.diagram.routes[0].points[1], { x: 0.35, y: 0.25 });
    state = playDiagramReducer(state, { type: 'MOVE_PLAYER', side: 'own', playerId: 'o-1', x: 0.3, y: 0.6 });
    assert.deepEqual(state.diagram.routes[0].points[0], { x: 0.3, y: 0.6 });
  });

  it('records and undoes route appearance edits independently of the tactical line type', () => {
    let state = initial();
    state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: player('o-1') });
    state = playDiagramReducer(state, {
      type: 'ADD_ROUTE', route: { routeId: 'r-1', playerId: 'o-1', style: 'ROUTE', points: [{ x: 0.2, y: 0.5 }, { x: 0.2, y: 0.3 }] }
    });
    state = playDiagramReducer(state, { type: 'SET_ROUTE_APPEARANCE', routeId: 'r-1', linePattern: 'ZIGZAG', lineEnd: 'BLOCK' });
    assert.equal(state.diagram.routes[0].style, 'ROUTE');
    assert.equal(state.diagram.routes[0].linePattern, 'ZIGZAG');
    assert.equal(state.diagram.routes[0].lineEnd, 'BLOCK');
    state = playDiagramReducer(state, { type: 'UNDO' });
    assert.equal(state.diagram.routes[0].linePattern, undefined);
    state = playDiagramReducer(state, { type: 'REDO' });
    assert.equal(state.diagram.routes[0].lineEnd, 'BLOCK');
  });

  it('removes one route and restores it with undo', () => {
    let state = initial();
    state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: player('o-1') });
    state = playDiagramReducer(state, { type: 'ADD_ROUTE', route: { routeId: 'r-1', playerId: 'o-1', points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.3 }], style: 'ROUTE' } });
    state = playDiagramReducer(state, { type: 'ADD_ROUTE', route: { routeId: 'r-2', playerId: 'o-1', points: [{ x: 0.2, y: 0.5 }, { x: 0.7, y: 0.2 }], style: 'MOTION' } });

    const deleted = playDiagramReducer(state, { type: 'REMOVE_ROUTE', routeId: 'r-1' });
    assert.deepEqual(deleted.diagram.routes.map(({ routeId }) => routeId), ['r-2']);
    assert.deepEqual(playDiagramReducer(deleted, { type: 'UNDO' }).diagram.routes, state.diagram.routes);
  });

  it('replaces a generated concept as one undoable edit and preserves routes for other players', () => {
    let state = initial();
    for (const playerId of ['x', 'h', 'y', 'cb']) {
      state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: playerId === 'cb' ? 'opponent' : 'own', player: { ...player(playerId), label: playerId.toUpperCase() } });
    }
    const oldRoutes = [
      { routeId: 'old-x', playerId: 'x', style: 'ROUTE' as const, points: [{ x: 0.2, y: 0.5 }, { x: 0.2, y: 0.3 }] },
      { routeId: 'keep-y', playerId: 'y', style: 'ROUTE' as const, points: [{ x: 0.2, y: 0.5 }, { x: 0.2, y: 0.3 }] },
      { routeId: 'keep-cb', playerId: 'cb', style: 'ROUTE' as const, points: [{ x: 0.2, y: 0.5 }, { x: 0.2, y: 0.3 }] }
    ];
    for (const route of oldRoutes) state = playDiagramReducer(state, { type: 'ADD_ROUTE', route });

    const applied = playDiagramReducer(state, {
      type: 'REPLACE_PLAYER_ROUTES', playerIds: ['x', 'h'],
      routes: [
        { routeId: 'concept-x', playerId: 'x', style: 'ROUTE', points: [{ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.3 }] },
        { routeId: 'concept-h', playerId: 'h', style: 'ROUTE', points: [{ x: 0.2, y: 0.5 }, { x: 0.6, y: 0.3 }] }
      ]
    });
    assert.deepEqual(applied.diagram.routes.map(({ routeId }) => routeId), ['keep-y', 'keep-cb', 'concept-x', 'concept-h']);
    assert.deepEqual(playDiagramReducer(applied, { type: 'UNDO' }).diagram.routes, oldRoutes);
  });
});
