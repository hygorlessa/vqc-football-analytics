import test from 'node:test';
import assert from 'node:assert/strict';
import { pointInPolygon, selectFieldProposals, type ProposedBox } from '../src/components/field/playerProposalLogic';

const quad = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }];
const box = (x: number, y: number, group: number, score = 0.9): ProposedBox => ({ score, foot: { x, y }, group });

test('point in polygon', () => {
  assert.equal(pointInPolygon({ x: 0.5, y: 0.5 }, quad), true);
  assert.equal(pointInPolygon({ x: 0.1, y: 0.5 }, quad), false);
});

test('only feet inside the calibrated quad are kept; the chosen colour group is the offence', () => {
  const r = selectFieldProposals([
    box(0.4, 0.5, 0), box(0.3, 0.5, 0), box(0.6, 0.5, 1), box(0.05, 0.5, 0), box(0.5, 0.5, -1)
  ], quad, 0);
  assert.deepEqual(r.players.map(p => [p.id, p.side]), [['O1', 'OFFENSE'], ['O2', 'OFFENSE'], ['D1', 'DEFENSE']]);
  assert.equal(r.players[0].image.x, 0.3); // left to right
  assert.deepEqual(r.counts, { offense: 2, defense: 1, outsideField: 1, unknownColour: 1, overCap: 0 });
  const flipped = selectFieldProposals([box(0.4, 0.5, 0), box(0.6, 0.5, 1)], quad, 1);
  assert.deepEqual(flipped.players.map(p => [p.id, p.side]), [['O1', 'OFFENSE'], ['D1', 'DEFENSE']]);
  assert.equal(flipped.players[0].image.x, 0.6); // group 1 is now the offence
});

test('a foot slightly outside the quad (on the painted line) still counts, far outside does not', () => {
  const r = selectFieldProposals([box(0.195, 0.5, 0), box(0.15, 0.5, 0)], quad, 0);
  assert.equal(r.players.length, 1);
  assert.equal(r.counts.outsideField, 1);
});

test('at most 11 per side, keeping the highest scores, and the overflow is reported', () => {
  const many = Array.from({ length: 14 }, (_, i) => box(0.25 + i * 0.03, 0.5, 0, 0.5 + i * 0.01));
  const r = selectFieldProposals(many, quad, 0);
  assert.equal(r.players.length, 11);
  assert.equal(r.counts.overCap, 3);
  assert.ok(!r.players.some(p => p.image.x === 0.25)); // the three lowest-scoring (leftmost here) were dropped
});
