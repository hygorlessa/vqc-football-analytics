import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it } from 'node:test';
import { TacticalFieldSvg } from '../src/components/playbook/TacticalFieldSvg';
import { getFormationReferenceTemplates } from '../src/components/playbook/formationReferenceTemplates';
import { PlayDiagramEditor } from '../src/components/playbook/PlayDiagramEditor';
import { LocaleProvider } from '../src/i18n/LocaleContext';
import { appendRoutePoint, beginRouteDraft, beginRouteDraftFromPlayerClick, buildZigzagPoints, completeRouteDraft, duplicateRouteForPlayer, resolvePlayEditorShortcut } from '../src/components/playbook/playDiagramTools';
import { buildPassingConceptRoutes, buildPredefinedRoute, isEligibleRouteReceiver, PASSING_CONCEPTS, ROUTE_PRESETS } from '../src/components/playbook/playDiagramRoutes';
import { createEmptyPlay, playDiagramReducer } from '../src/components/playbook/playDiagramState';

describe('playbook route tools', () => {
  it('starts the route at the selected positioned player and allows the coach to shape it', () => {
    const player = { playerId: 'wr-x', label: 'X', position: 'WR', x: 0.12, y: 0.5 };
    const draft = beginRouteDraft('own', player, 'ROUTE');
    assert.deepEqual(draft?.points, [{ x: 0.12, y: 0.5 }]);
    const shaped = appendRoutePoint(appendRoutePoint(draft!, 0.12, 0.35), 0.2, 0.28);
    assert.deepEqual(shaped.points, [{ x: 0.12, y: 0.5 }, { x: 0.12, y: 0.35 }, { x: 0.2, y: 0.28 }]);
    assert.equal(completeRouteDraft(shaped, 'r-1')?.routeId, 'r-1');
  });

  it('requires a placed player and a distinct endpoint before finishing', () => {
    assert.equal(beginRouteDraft('own', { playerId: 'x', label: 'X', position: 'WR', x: null, y: null }, 'ROUTE'), null);
    const draft = beginRouteDraft('opponent', { playerId: 'cb', label: 'CB', position: 'CB', x: 0.8, y: 0.5 }, 'MOTION');
    assert.equal(completeRouteDraft(draft!, 'r-2'), null);
    assert.equal(completeRouteDraft(appendRoutePoint(draft!, 0.8, 0.4), 'r-2')?.style, 'MOTION');
  });

  it('keeps Hudl-style line pattern and endpoint choices on the completed route', () => {
    const draft = beginRouteDraft('own', { playerId: 'wr-x', label: 'X', position: 'WR', x: 0.12, y: 0.5 }, 'ROUTE', 'DASHED', 'NONE');
    const route = completeRouteDraft(appendRoutePoint(draft!, 0.3, 0.3), 'r-dashed');
    assert.equal(route?.linePattern, 'DASHED');
    assert.equal(route?.lineEnd, 'NONE');
  });

  it('builds visible zigzags while preserving the route endpoints', () => {
    const points = buildZigzagPoints([{ x: 0, y: 20 }, { x: 120, y: 20 }], 24, 5);
    assert.deepEqual(points[0], { x: 0, y: 20 });
    assert.deepEqual(points.at(-1), { x: 120, y: 20 });
    assert.ok(points.length > 2);
    assert.ok(points.some((point) => point.y !== 20));
  });

  it('starts from a clicked player only while route mode is active', () => {
    const player = { playerId: 'wr-x', label: 'X', position: 'WR', x: 0.12, y: 0.5 };
    assert.deepEqual(beginRouteDraftFromPlayerClick(true, 'own', player, 'ROUTE')?.points, [{ x: 0.12, y: 0.5 }]);
    assert.equal(beginRouteDraftFromPlayerClick(false, 'own', player, 'ROUTE'), null);
  });

  it('creates the selected preset at the receiver and mirrors its break to the field interior', () => {
    const route = buildPredefinedRoute('slant', { playerId: 'wr-x', label: 'X', position: 'WR', x: 0.1, y: 0.5 }, 'route-1');
    assert.deepEqual(route?.points.map(({ x, y }) => [Number(x.toFixed(4)), Number(y.toFixed(4))]), [
      [0.1, 0.5], [0.1, 0.42], [0.175, 0.26]
    ]);
    assert.equal(route?.style, 'ROUTE');
    assert.equal(route?.lineEnd, 'ARROW');
  });

  it('keeps preset offense routes moving upfield even when the offense is the opponent', () => {
    const route = buildPredefinedRoute('fade', { playerId: 'wr-z', label: 'Z', position: 'WR', x: 0.9, y: 0.5 }, 'route-opponent');
    assert.equal(Number(route?.points.at(-1)?.y?.toFixed(2)), 0.02);
  });

  it('includes double-break concepts and points Circus downfield before flattening', () => {
    assert.ok(ROUTE_PRESETS.some(({ id }) => id === 'sluggo'));
    assert.ok(ROUTE_PRESETS.some(({ id }) => id === 'stop-and-go'));
    const route = buildPredefinedRoute('circus', { playerId: 'h', label: 'H', position: 'H', x: 0.5, y: 0.5 }, 'route-circus');
    assert.deepEqual(route?.points.map(({ x, y }) => [Number(x.toFixed(4)), Number(y.toFixed(4))]), [
      [0.5, 0.5], [0.5, 0.42], [0.4625, 0.34], [0.4625, 0.02], [0.5375, 0.02]
    ]);
  });

  it('draws the return leg of hitch and comeback beside the upfield stem', () => {
    const receiver = { playerId: 'wr-x', label: 'X', position: 'WR', x: 0.1, y: 0.5 };
    const hitch = buildPredefinedRoute('hitch', receiver, 'route-hitch')!;
    assert.ok(hitch.points[2].x < hitch.points[1].x);
    assert.ok(hitch.points[2].y > hitch.points[1].y);

    const comeback = buildPredefinedRoute('comeback', receiver, 'route-comeback')!;
    assert.ok(comeback.points.at(-1)!.x > comeback.points.at(-2)!.x);
    assert.ok(comeback.points.at(-1)!.y > comeback.points.at(-2)!.y);
  });

  it('finishes the Whip toward the nearest sideline from either side of the formation', () => {
    const left = buildPredefinedRoute('whip', { playerId: 'left-h', label: 'H', position: 'H', x: 0.1, y: 0.5 }, 'whip-left')!;
    const right = buildPredefinedRoute('whip', { playerId: 'right-y', label: 'Y', position: 'Y', x: 0.9, y: 0.5 }, 'whip-right')!;
    assert.ok(left.points.at(-1)!.x < left.points[0].x);
    assert.ok(right.points.at(-1)!.x > right.points[0].x);
  });

  it('generates every VQC passing concept for the positioned X, H, Y, Z and RB roles', () => {
    const players = [
      { playerId: 'x', label: 'X', position: 'X', x: 0.08, y: 0.5 },
      { playerId: 'h', label: 'H', position: 'H', x: 0.32, y: 0.46 },
      { playerId: 'y', label: 'Y', position: 'Y', x: 0.68, y: 0.46 },
      { playerId: 'z', label: 'Z', position: 'Z', x: 0.92, y: 0.5 },
      { playerId: 'rb', label: 'RB', position: 'RB', x: 0.5, y: 0.6 }
    ];

    assert.deepEqual(PASSING_CONCEPTS.map(({ id }) => id), [
      'mesh', 'dagger', 'smash', 'flood-sail', 'y-cross', 'spacing', 'drive', 'mills', 'verticals',
      'stick', 'snag', 'levels', 'shallow', 'spot', 'curl-flat'
    ]);
    assert.deepEqual(buildPassingConceptRoutes('unknown', players, () => 'unused'), { routes: [], missingRoles: [] });
    for (const concept of PASSING_CONCEPTS) {
      const result = buildPassingConceptRoutes(concept.id, players, (role) => `${concept.id}-${role}`);
      assert.equal(result.routes.length, 5, concept.name);
      assert.deepEqual(result.routes.map((route) => route.playerId), players.map((player) => player.playerId), concept.name);
      for (const route of result.routes) assert.deepEqual(route.points[0], players.find((player) => player.playerId === route.playerId) && { x: players.find((player) => player.playerId === route.playerId)!.x!, y: players.find((player) => player.playerId === route.playerId)!.y! });
    }
  });

  it('builds passing concepts from player geometry across the VQC reference formations', () => {
    const references = getFormationReferenceTemplates('OFFENSE').filter((template) =>
      ['vqc-doubles-2x2', 'vqc-trips-right', 'vqc-empty-3x2', 'vqc-i-form-pro'].includes(template.templateId)
    );
    assert.equal(references.length, 4);
    for (const template of references) {
      const result = buildPassingConceptRoutes('mesh', template.side.players, (role) => `${template.templateId}-${role}`);
      assert.equal(result.routes.length, template.templateId === 'vqc-i-form-pro' ? 4 : 5, template.name);
      for (const route of result.routes) {
        const player = template.side.players.find(({ playerId }) => playerId === route.playerId)!;
        assert.deepEqual(route.points[0], { x: player.x, y: player.y }, template.name);
      }
    }
  });

  it('shows the passing concept generator for any selected offensive formation', () => {
    const references = getFormationReferenceTemplates('OFFENSE');
    for (const template of references) {
      let state = createEmptyPlay('team-1', 'OFFENSE');
      state = playDiagramReducer(state, { type: 'REPLACE_SIDE', side: 'own', value: template.side });
      const markup = renderToStaticMarkup(React.createElement(LocaleProvider, { fixedInitialLocale: 'pt-BR' }, React.createElement(PlayDiagramEditor, {
        state, dispatch: () => undefined, templates: [], saving: false,
        onSave: () => undefined, onSaveDraft: () => undefined, onSaveTemplate: async () => undefined,
        onExport: () => undefined, onBack: () => undefined
      })));
      assert.match(markup, /aria-label="Passing concepts"/i, template.name);
      assert.match(markup, /Flood \/ Sail/, template.name);
      assert.match(markup, /Curl-Flat/, template.name);
    }
  });

  it('offers the preset catalog only to offensive eligible positions', () => {
    const player = { playerId: 'rb', label: 'RB', position: '', x: 0.6, y: 0.5 };
    assert.equal(isEligibleRouteReceiver(player, 'OFFENSE', 'own'), true);
    assert.equal(isEligibleRouteReceiver(player, 'DEFENSE', 'opponent'), true);
    assert.equal(isEligibleRouteReceiver(player, 'DEFENSE', 'own'), false);
    assert.equal(isEligibleRouteReceiver({ ...player, label: 'LT', position: 'LT' }, 'OFFENSE', 'own'), false);
  });

  it('maps the Hudl undo, redo, draw, select and cancel shortcuts', () => {
    assert.equal(resolvePlayEditorShortcut({ key: 'z', ctrlKey: true }), 'UNDO');
    assert.equal(resolvePlayEditorShortcut({ key: 'y', ctrlKey: true }), 'REDO');
    assert.equal(resolvePlayEditorShortcut({ key: 'z', metaKey: true, shiftKey: true }), 'REDO');
    assert.equal(resolvePlayEditorShortcut({ key: 'd', ctrlKey: true }), 'DRAW');
    assert.equal(resolvePlayEditorShortcut({ key: 's', ctrlKey: true }), 'SELECT');
    assert.equal(resolvePlayEditorShortcut({ key: 'Escape' }), 'CANCEL');
  });

  it('maps Delete to deleting a selected route without intercepting editable fields', () => {
    assert.equal(resolvePlayEditorShortcut({ key: 'Delete' }), 'DELETE');
    assert.equal(resolvePlayEditorShortcut({ key: 'Delete', editableTarget: true }), null);
  });

  it('shows field-zone context and an enlarge control in the play editor', () => {
    const state = createEmptyPlay('team-1', 'OFFENSE');
    const markup = renderToStaticMarkup(React.createElement(LocaleProvider, { fixedInitialLocale: 'pt-BR' }, React.createElement(PlayDiagramEditor, {
      state, dispatch: () => undefined, templates: [], saving: false,
      onSave: () => undefined, onSaveDraft: () => undefined, onSaveTemplate: async () => undefined,
      onExport: () => undefined, onBack: () => undefined
    })));
    assert.match(markup, /aria-label="Região do campo"/);
    assert.match(markup, /Jarda da bola/);
    assert.match(markup, /Padrão das hashes/);
    assert.match(markup, /marcações por jarda/);
    assert.match(markup, /linhas cheias a cada 5 jardas/);
    assert.match(markup, /High Red Zone/);
    assert.match(markup, /Ampliar campo/);
  });

  it('duplicates a route relative to another positioned player and keeps its styling', () => {
    const original = {
      routeId: 'r-1', playerId: 'x', style: 'ROUTE' as const, linePattern: 'DASHED' as const, lineEnd: 'NONE' as const,
      points: [{ x: 0.2, y: 0.5 }, { x: 0.32, y: 0.4 }, { x: 0.45, y: 0.25 }]
    };
    assert.deepEqual(duplicateRouteForPlayer(original, { playerId: 'z', label: 'Z', position: 'WR', x: 0.6, y: 0.55 }, 'r-2'), {
      routeId: 'r-2', playerId: 'z', style: 'ROUTE', linePattern: 'DASHED', lineEnd: 'NONE',
      points: [{ x: 0.6, y: 0.55 }, { x: 0.72, y: 0.45 }, { x: 0.85, y: 0.3 }]
    });
  });

  it('adds a duplicated route as one undoable edit while preserving the source route', () => {
    let state = createEmptyPlay('team-1', 'OFFENSE');
    state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: { playerId: 'x', label: 'X', position: 'WR', x: 0.2, y: 0.5 } });
    state = playDiagramReducer(state, { type: 'ADD_PLAYER', side: 'own', player: { playerId: 'z', label: 'Z', position: 'WR', x: 0.6, y: 0.55 } });
    const source = { routeId: 'r-1', playerId: 'x', style: 'ROUTE' as const, points: [{ x: 0.2, y: 0.5 }, { x: 0.32, y: 0.4 }] };
    state = playDiagramReducer(state, { type: 'ADD_ROUTE', route: source });

    const copy = duplicateRouteForPlayer(source, state.diagram.own.players[1], 'r-2');
    const duplicated = playDiagramReducer(state, { type: 'ADD_ROUTE', route: copy! });
    assert.deepEqual(duplicated.diagram.routes.map(({ routeId }) => routeId), ['r-1', 'r-2']);
    assert.deepEqual(playDiagramReducer(duplicated, { type: 'UNDO' }).diagram.routes, [source]);
  });

  it('refuses route duplication when the target is unplaced, is the source, or moves points off field', () => {
    const original = { routeId: 'r-1', playerId: 'x', style: 'ROUTE' as const, points: [{ x: 0.2, y: 0.5 }, { x: 0.4, y: 0.3 }] };
    assert.equal(duplicateRouteForPlayer(original, { playerId: 'z', label: 'Z', position: 'WR', x: null, y: null }, 'r-2'), null);
    assert.equal(duplicateRouteForPlayer(original, { playerId: 'x', label: 'X', position: 'WR', x: 0.6, y: 0.55 }, 'r-2'), null);
    assert.equal(duplicateRouteForPlayer(original, { playerId: 'z', label: 'Z', position: 'WR', x: 0.9, y: 0.5 }, 'r-2'), null);
  });

  it('leaves native undo behavior alone while an editable field has focus', () => {
    assert.equal(resolvePlayEditorShortcut({ key: 'z', ctrlKey: true, editableTarget: true }), null);
  });

  it('renders route arrowheads at a fixed field size instead of scaling them by line width', () => {
    const diagram = createEmptyPlay('team-1', 'OFFENSE').diagram;
    const markup = renderToStaticMarkup(React.createElement(TacticalFieldSvg, { diagram, dispatch: () => undefined }));
    assert.match(markup, /markerWidth="16" markerHeight="16" refX="13" refY="8" orient="auto" markerUnits="userSpaceOnUse"/);
  });

  it('marks the exported field and colors a correctly positioned end zone with the team identity', () => {
    const diagram = createEmptyPlay('team-1', 'OFFENSE').diagram;
    diagram.fieldPosition = { side: 'DEFENSE', yardline: 20 };
    const markup = renderToStaticMarkup(React.createElement(TacticalFieldSvg, {
      diagram, teamColor: '#123456', dispatch: () => undefined
    }));
    assert.match(markup, /data-playbook-field="true"/);
    assert.match(markup, /data-end-zone="true"/);
    assert.match(markup, /fill="#123456"/);
    assert.match(markup, /END ZONE/);
  });

  it('does not invent an end zone when the ball position is unknown', () => {
    const markup = renderToStaticMarkup(React.createElement(TacticalFieldSvg, {
      diagram: createEmptyPlay('team-1', 'OFFENSE').diagram, teamColor: '#123456', dispatch: () => undefined
    }));
    assert.doesNotMatch(markup, /data-end-zone="true"/);
    assert.match(markup, /data-playbook-field="true"/);
  });

  it('does not draw an end zone or yard numbers for a zone alone: a red-zone play with no yard stays unplaced', () => {
    for (const fieldZone of ['RED ZONE', 'GOAL LINE', 'BACKED UP', 'LOW RED ZONE'] as const) {
      const diagram = createEmptyPlay('team-1', 'OFFENSE').diagram;
      diagram.fieldZone = fieldZone;
      diagram.fieldPosition = null;
      const markup = renderToStaticMarkup(React.createElement(TacticalFieldSvg, { diagram, teamColor: '#123456', dispatch: () => undefined }));
      assert.doesNotMatch(markup, /data-end-zone="true"/, fieldZone);
    }
    const placed = createEmptyPlay('team-1', 'OFFENSE').diagram;
    placed.fieldZone = 'RED ZONE';
    placed.fieldPosition = { side: 'DEFENSE', yardline: 15 };
    assert.match(renderToStaticMarkup(React.createElement(TacticalFieldSvg, { diagram: placed, teamColor: '#123456', dispatch: () => undefined })), /data-end-zone="true"/);
  });

  it('labels the offense at the bottom and the defense at the top for either play unit', () => {
    const offenseMarkup = renderToStaticMarkup(React.createElement(TacticalFieldSvg, { diagram: createEmptyPlay('team-1', 'OFFENSE').diagram, dispatch: () => undefined }));
    const defenseMarkup = renderToStaticMarkup(React.createElement(TacticalFieldSvg, { diagram: createEmptyPlay('team-1', 'DEFENSE').diagram, dispatch: () => undefined }));
    assert.match(offenseMarkup, /DEFESA · ADVERSÁRIO/);
    assert.match(offenseMarkup, /ATAQUE · NOSSA EQUIPE/);
    assert.match(defenseMarkup, /DEFESA · NOSSA EQUIPE/);
    assert.match(defenseMarkup, /ATAQUE · ADVERSÁRIO/);
  });

  it('renders dashed lines with the selected blocking cap', () => {
    const diagram = createEmptyPlay('team-1', 'OFFENSE').diagram;
    diagram.own.players = [{ playerId: 'wr-x', label: 'X', position: 'WR', x: 0.1, y: 0.5 }];
    diagram.routes = [{
      routeId: 'r-1', playerId: 'wr-x', style: 'ROUTE', linePattern: 'DASHED', lineEnd: 'BLOCK',
      points: [{ x: 0.1, y: 0.5 }, { x: 0.3, y: 0.3 }]
    }];
    const markup = renderToStaticMarkup(React.createElement(TacticalFieldSvg, { diagram, dispatch: () => undefined }));
    assert.match(markup, /stroke-dasharray="14 10"/);
    assert.match(markup, /marker-end="url\(#block-cap-own\)"/);
  });
});
