import assert from 'node:assert/strict';
import test from 'node:test';
import { getFieldHashPositions, getFieldNumberLabel, getFieldZoneTerritory, getYardLineOffsets, isFieldPositionCompatibleWithZone, isMajorYardLine } from '../src/components/playbook/playFieldMarkings';

test('play field markings follow the one-yard grid and configurable hashes', () => {
  assert.deepEqual(getYardLineOffsets(), Array.from({ length: 27 }, (_, index) => index - 13));
  assert.deepEqual(getYardLineOffsets().filter(isMajorYardLine), [-10, -5, 0, 5, 10]);
  assert.deepEqual(getFieldHashPositions('NFL'), [0.4421875, 0.5578125]);
  assert.deepEqual(getFieldHashPositions('NCAA'), [0.375, 0.625]);
  const nfhs = getFieldHashPositions('NFHS');
  assert.ok(Math.abs(nfhs[0] - 1 / 3) < 1e-12);
  assert.ok(Math.abs(nfhs[1] - 2 / 3) < 1e-12);
});

test('play field hides absolute yard numbers until an exact ball spot is supplied', () => {
  assert.equal(getFieldNumberLabel(null, 0), null);
  assert.equal(getFieldNumberLabel(null, 10), null);
  assert.equal(getFieldNumberLabel(null, -10), null);
  assert.equal(getFieldNumberLabel(null, 5), null);
  assert.equal(getFieldNumberLabel({ side: 'ATTACK', yardline: 30 }, 10), '40');
  assert.equal(getFieldNumberLabel({ side: 'DEFENSE', yardline: 30 }, 10), '20');
  assert.equal(getFieldNumberLabel({ side: 'ATTACK', yardline: 50 }, 0), '50');
  assert.equal(getFieldNumberLabel({ side: 'ATTACK', yardline: 30 }, 0, 'RED ZONE'), null);
  assert.equal(getFieldNumberLabel({ side: 'DEFENSE', yardline: 25 }, 0, 'RED ZONE'), null);
  assert.equal(isFieldPositionCompatibleWithZone('GOAL LINE', { side: 'DEFENSE', yardline: 5 }), true);
  assert.equal(isFieldPositionCompatibleWithZone('GOAL LINE', { side: 'DEFENSE', yardline: 6 }), false);
});

test('field yard numbers advance from the offense at the bottom toward the opponent at the top', () => {
  assert.equal(getFieldNumberLabel({ side: 'ATTACK', yardline: 20 }, 10), '30');
  assert.equal(getFieldNumberLabel({ side: 'ATTACK', yardline: 20 }, -10), '10');
  assert.equal(getFieldNumberLabel({ side: 'DEFENSE', yardline: 20 }, 10), '10');
  assert.equal(getFieldNumberLabel({ side: 'DEFENSE', yardline: 20 }, -10), '30');
});

test('selected field regions determine which side contains the ball without inventing yardage', () => {
  assert.equal(getFieldZoneTerritory('BACKED UP'), 'ATTACK');
  assert.equal(getFieldZoneTerritory('OWN'), 'ATTACK');
  assert.equal(getFieldZoneTerritory('MIDFIELD'), null);
  assert.equal(getFieldZoneTerritory('PLUS TERRITORY'), 'DEFENSE');
  assert.equal(getFieldZoneTerritory('FRINGE ZONE'), 'DEFENSE');
  assert.equal(getFieldZoneTerritory('RED ZONE'), 'DEFENSE');
  assert.equal(getFieldZoneTerritory('HIGH RED ZONE'), 'DEFENSE');
  assert.equal(getFieldZoneTerritory('LOW RED ZONE'), 'DEFENSE');
  assert.equal(getFieldZoneTerritory('GOAL LINE'), 'DEFENSE');
  assert.equal(getFieldZoneTerritory('UNKNOWN'), null);
});
