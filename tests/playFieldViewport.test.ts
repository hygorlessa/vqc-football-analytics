import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTacticalFieldViewport, getTeamColorText, projectPlayY, transformClientPoint, unprojectPlayY } from '../src/components/playbook/playFieldViewport';

test('opponent end zone includes ten yards beyond the goal line at DEFENSE 20', () => {
  const viewport = getTacticalFieldViewport({ side: 'DEFENSE', yardline: 20 });
  assert.ok(viewport.topDepthYards >= 30);
  assert.deepEqual(viewport.endZones[0], { startOffset: 20, endOffset: 30 });
});

test('own end zone includes ten yards behind the goal line at ATTACK 13', () => {
  const viewport = getTacticalFieldViewport({ side: 'ATTACK', yardline: 13 });
  assert.ok(viewport.bottomDepthYards >= 23);
  assert.deepEqual(viewport.endZones[0], { startOffset: -23, endOffset: -13 });
});

test('unknown and distant ball positions keep the 26-yard viewport', () => {
  for (const position of [null, { side: 'DEFENSE' as const, yardline: 21 }, { side: 'ATTACK' as const, yardline: 14 }]) {
    const viewport = getTacticalFieldViewport(position);
    assert.equal(viewport.topDepthYards, 13);
    assert.equal(viewport.bottomDepthYards, 13);
    assert.equal(viewport.endZones.length, 0);
  }
});

test('Y projection and inverse round-trip LOS and endpoints without changing relative yards', () => {
  const base = getTacticalFieldViewport(null);
  const expanded = getTacticalFieldViewport({ side: 'DEFENSE', yardline: 20 });
  for (const normalizedY of [0, 0.1, 0.5, 0.75, 1]) {
    const baseY = projectPlayY(normalizedY, base);
    const expandedY = projectPlayY(normalizedY, expanded);
    assert.ok(Math.abs(unprojectPlayY(baseY, base) - normalizedY) < 1e-10);
    assert.ok(Math.abs(unprojectPlayY(expandedY, expanded) - normalizedY) < 1e-10);
    const baseDepth = (base.losY - baseY) / base.pixelsPerYard;
    const expandedDepth = (expanded.losY - expandedY) / expanded.pixelsPerYard;
    assert.ok(Math.abs(baseDepth - expandedDepth) < 1e-10);
  }
});

test('team labels choose the higher-contrast black or white', () => {
  assert.equal(getTeamColorText('#000000'), '#FFFFFF');
  assert.equal(getTeamColorText('#FFFFFF'), '#07111F');
});

test('pointer coordinates use the SVG screen transform when the field is letterboxed or enlarged', () => {
  const point = transformClientPoint(220, 180, { a: 0.5, b: 0, c: 0, d: 0.5, e: -10, f: -20 });
  assert.deepEqual(point, { x: 100, y: 70 });
});
