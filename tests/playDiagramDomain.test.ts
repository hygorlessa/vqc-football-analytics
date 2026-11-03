import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assessPlayDiagramReadiness,
  type PlayDiagram,
  type PlaySide
} from '../server/playbooks/playDiagram';
import { assessAuthoredFormationCompatibility } from '../server/playbooks/formationCompatibility';

function side(prefix: string, count = 11): PlaySide {
  return {
    players: Array.from({ length: count }, (_, index) => ({
      playerId: `${prefix}-${index + 1}`,
      label: `P${index + 1}`,
      position: index === 0 ? 'QB' : `P${index + 1}`,
      x: 0.1 + (index % 9) * 0.1,
      y: 0.2 + Math.floor(index / 9) * 0.2
    })),
    formationName: '2 SPREAD',
    receiverDistribution: '2X2',
    classificationEvidence: { source: 'COACH_AUTHORED', status: 'REVIEW_REQUIRED' }
  };
}

function diagram(own = side('o'), opponent = side('d')): PlayDiagram {
  return {
    diagramId: 'play-1',
    teamId: 'team-1',
    unit: 'OFFENSE',
    name: '2 SPREAD',
    tags: [],
    notes: '',
    own,
    opponent,
    routes: [],
    status: 'DRAFT',
    revision: 1
  };
}

function offensiveSide(distribution: '2X2' | '3X1' = '2X2'): PlaySide {
  const eligible = distribution === '2X2'
    ? [['X', 0.08], ['H', 0.32], ['Y', 0.68], ['Z', 0.92]]
    : [['X', 0.08], ['H', 0.25], ['Y', 0.37], ['Z', 0.92]];
  return {
    players: [
      { playerId: 'lt', label: 'LT', position: 'LT', x: 0.38, y: 0.5 },
      { playerId: 'lg', label: 'LG', position: 'LG', x: 0.44, y: 0.5 },
      { playerId: 'c', label: 'C', position: 'C', x: 0.5, y: 0.5 },
      { playerId: 'rg', label: 'RG', position: 'RG', x: 0.56, y: 0.5 },
      { playerId: 'rt', label: 'RT', position: 'RT', x: 0.62, y: 0.5 },
      { playerId: 'qb', label: 'QB', position: 'QB', x: 0.5, y: 0.72 },
      ...eligible.map(([position, x], index) => ({ playerId: `e-${index}`, label: String(position), position: String(position), x: Number(x), y: 0.5 })),
      { playerId: 'rb', label: 'RB', position: 'RB', x: 0.5, y: 0.68 }
    ],
    formationName: distribution === '2X2' ? '2 SPREAD' : 'DOUBLES',
    receiverDistribution: null,
    classificationEvidence: { source: 'COACH_AUTHORED', status: 'REVIEW_REQUIRED' }
  };
}

describe('play diagram readiness', () => {
  it('allows an incomplete draft but requires exactly eleven named players on both sides to be ready', () => {
    const incomplete = diagram(side('o', 10), side('d', 11));
    assert.equal(assessPlayDiagramReadiness(incomplete).ready, false);
    assert.equal(assessPlayDiagramReadiness(diagram()).ready, true);
  });

  it('rejects a twelfth player, duplicate identities, blank labels, and coordinates outside the field', () => {
    const overfull = side('o', 12);
    assert.ok(assessPlayDiagramReadiness(diagram(overfull, side('d'))).issues.includes('PLAYER_COUNT'));

    const duplicate = side('o');
    duplicate.players[1].playerId = duplicate.players[0].playerId;
    assert.ok(assessPlayDiagramReadiness(diagram(duplicate, side('d'))).issues.includes('DUPLICATE_PLAYER_ID'));

    const blank = side('o');
    blank.players[0].label = ' ';
    assert.ok(assessPlayDiagramReadiness(diagram(blank, side('d'))).issues.includes('MISSING_PLAYER_LABEL'));

    const outside = side('o');
    outside.players[0].x = Number.POSITIVE_INFINITY;
    assert.ok(assessPlayDiagramReadiness(diagram(outside, side('d'))).issues.includes('INVALID_COORDINATE'));

    const unplaced = side('o');
    unplaced.players[0].x = null;
    unplaced.players[0].y = null;
    assert.equal(assessPlayDiagramReadiness(diagram(unplaced, side('d'))).ready, false);
  });
});

describe('coach-authored offensive formation compatibility', () => {
  it('recognizes spread/doubles as compatible with the declared 2x2 distribution', () => {
    const result = assessAuthoredFormationCompatibility({
      unit: 'OFFENSE',
      formationName: '2 SPREAD',
      receiverDistribution: null,
      side: offensiveSide('2X2')
    });
    assert.equal(result.status, 'MATCH');
    assert.equal(result.canonicalFamily, 'DOUBLES / 2x2');
    assert.equal(result.derivedDistribution, '2X2');
  });

  it('flags a doubles name when the drawn receiver alignment is 3x1 without changing the authored name', () => {
    const result = assessAuthoredFormationCompatibility({
      unit: 'OFFENSE',
      formationName: 'DOUBLES',
      receiverDistribution: null,
      side: offensiveSide('3X1')
    });
    assert.equal(result.status, 'CONFLICT');
    assert.equal(result.authoredName, 'DOUBLES');
    assert.equal(result.derivedDistribution, '3X1');
  });

  it('keeps unknown geometry unknown and does not infer defense or special teams formations', () => {
    assert.equal(assessAuthoredFormationCompatibility({
      unit: 'OFFENSE', formationName: 'Spread', receiverDistribution: null, side: side('u')
    }).status, 'UNKNOWN');
    assert.equal(assessAuthoredFormationCompatibility({
      unit: 'DEFENSE', formationName: '2 SPREAD', receiverDistribution: null, side: offensiveSide()
    }).status, 'MATCH');
    assert.equal(assessAuthoredFormationCompatibility({
      unit: 'SPECIAL_TEAMS', formationName: 'Unreviewed', receiverDistribution: '2X2', side: offensiveSide()
    }).status, 'NOT_APPLICABLE');
  });

  it('flags a coach-entered distribution that disagrees with the drawn alignment', () => {
    const result = assessAuthoredFormationCompatibility({
      unit: 'OFFENSE', formationName: '2 SPREAD', receiverDistribution: '3X1', side: offensiveSide('2X2')
    });
    assert.equal(result.status, 'CONFLICT');
    assert.equal(result.derivedDistribution, '2X2');
  });
});
