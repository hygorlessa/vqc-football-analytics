import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FormationTemplateMutationSchema,
  PlayDiagramMutationSchema,
  PlayInstallMutationSchema
} from '../server/playbooks/playbookSchemas';
import type { PlayDiagramInput } from '../server/playbooks/playbookSchemas';

function player(side: string, index: number) {
  return { playerId: `${side}-${index}`, label: `P${index}`, position: `POS${index}`, x: index / 12, y: 0.5 };
}

function playPayload(ownCount: number, opponentCount: number, status: 'DRAFT' | 'READY'): PlayDiagramInput {
  const side = (key: string, count: number) => ({
    players: Array.from({ length: count }, (_, index) => player(key, index + 1)),
    formationName: null,
    receiverDistribution: null,
    classificationEvidence: { source: 'COACH_AUTHORED' as const, status: 'UNKNOWN' as const }
  });
  return {
    teamId: 'team-1', unit: 'SPECIAL_TEAMS' as const, name: 'Punt', tags: [], notes: '',
    own: side('o', ownCount), opponent: side('d', opponentCount), routes: [], status,
    expectedRevision: 0
  };
}

describe('playbook studio mutation boundary', () => {
  it('permits incomplete drafts but rejects a ready play unless both sides have eleven players', () => {
    assert.equal(PlayDiagramMutationSchema.safeParse(playPayload(10, 11, 'DRAFT')).success, true);
    assert.equal(PlayDiagramMutationSchema.safeParse(playPayload(10, 11, 'READY')).success, false);
    assert.equal(PlayDiagramMutationSchema.safeParse(playPayload(11, 11, 'READY')).success, true);
    const unplaced = playPayload(11, 11, 'READY');
    unplaced.own.players[0].x = null;
    assert.equal(PlayDiagramMutationSchema.safeParse(unplaced).success, false);
    assert.equal(PlayDiagramMutationSchema.safeParse(playPayload(12, 11, 'DRAFT')).success, false);
  });

  it('rejects non-finite or out-of-range coordinates and unknown payload fields', () => {
    const bad = playPayload(1, 1, 'DRAFT');
    bad.own.players[0].x = Number.POSITIVE_INFINITY;
    assert.equal(PlayDiagramMutationSchema.safeParse(bad).success, false);
    const extra = { ...playPayload(0, 0, 'DRAFT'), ownerId: 'forged' };
    assert.equal(PlayDiagramMutationSchema.safeParse(extra).success, false);
  });

  it('accepts persisted Hudl line appearances while keeping old routes compatible', () => {
    const legacy = playPayload(1, 1, 'DRAFT');
    legacy.routes = [{ routeId: 'r-old', playerId: 'o-1', points: [{ x: 0.1, y: 0.5 }, { x: 0.4, y: 0.3 }], style: 'ROUTE' }];
    assert.equal(PlayDiagramMutationSchema.safeParse(legacy).success, true);
    const styled = { ...legacy, routes: [{ ...legacy.routes[0], linePattern: 'ZIGZAG', lineEnd: 'BLOCK' }] };
    assert.equal(PlayDiagramMutationSchema.safeParse(styled).success, true);
    assert.equal(PlayDiagramMutationSchema.safeParse({ ...legacy, routes: [{ ...legacy.routes[0], linePattern: 'WAVE' }] }).success, false);
  });

  it('accepts known play field zones and remains compatible with records that omit the optional zone', () => {
    const legacy = playPayload(0, 0, 'DRAFT');
    assert.equal(PlayDiagramMutationSchema.safeParse(legacy).success, true);
    assert.equal(PlayDiagramMutationSchema.safeParse({ ...legacy, fieldZone: 'HIGH RED ZONE' }).success, true);
    assert.equal(PlayDiagramMutationSchema.safeParse({ ...legacy, fieldZone: 'MY SECRET YARDLINE' }).success, false);
  });

  it('validates field hash profile and optional exact ball spot without breaking legacy plays', () => {
    const legacy = playPayload(0, 0, 'DRAFT');
    assert.equal(PlayDiagramMutationSchema.safeParse({ ...legacy, fieldHashProfile: 'NFL', fieldPosition: { side: 'ATTACK', yardline: 25 } }).success, true);
    assert.equal(PlayDiagramMutationSchema.safeParse(legacy).success, true);
    assert.equal(PlayDiagramMutationSchema.safeParse({ ...legacy, fieldHashProfile: 'PRO' }).success, false);
    assert.equal(PlayDiagramMutationSchema.safeParse({ ...legacy, fieldPosition: { side: 'ATTACK', yardline: 51 } }).success, false);
  });

  it('accepts a VQC reference origin while preserving the review-required evidence status', () => {
    const payload = playPayload(0, 0, 'DRAFT');
    payload.own.classificationEvidence = {
      source: 'VQC_REFERENCE' as const,
      status: 'REVIEW_REQUIRED' as const,
      note: 'Estrutura editável; requer revisão.'
    };
    assert.equal(PlayDiagramMutationSchema.safeParse(payload).success, true);
  });

  it('requires exactly eleven named players for a reusable template', () => {
    const side = {
      players: Array.from({ length: 10 }, (_, index) => player('o', index + 1)),
      formationName: '4-3',
      receiverDistribution: null,
      classificationEvidence: { source: 'COACH_AUTHORED' as const, status: 'COACH_REVIEWED' as const }
    };
    assert.equal(FormationTemplateMutationSchema.safeParse({
      teamId: 'team-1', unit: 'DEFENSE', name: '4-3', orientation: 'NORMAL',
      side, source: 'Equipe', status: 'COACH_REVIEWED', expectedRevision: 0
    }).success, false);
  });

  it('rejects duplicate install item IDs and references to missing sections', () => {
    const item = { itemId: 'item-1', diagramId: 'play-1', diagramRevision: 1, sectionId: 'open', position: 0 };
    const result = PlayInstallMutationSchema.safeParse({
      teamId: 'team-1', name: 'Install', description: '', status: 'DRAFT', expectedRevision: 0,
      sections: [{ sectionId: 'open', name: 'Openers' }],
      items: [item, { ...item, sectionId: 'missing' }]
    });
    assert.equal(result.success, false);
  });
});
